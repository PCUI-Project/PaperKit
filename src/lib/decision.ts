/**
 * Stage 3 Decision Module — orchestrates accept, reject, refine, expire/ignore,
 * and PCUI modification/deletion proposals across all lifecycle transitions.
 */

import { useProposalStore } from "@/stores/proposalStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useDocumentStore } from "@/stores/documentStore";
import { useMetricsStore } from "@/stores/metricsStore";
import {
  commitWidget,
  updateCommittedWidget,
  removeWidget as dbRemoveWidget,
  restoreWidget as dbRestoreWidget,
} from "@/app/actions/commitWidget";
import {
  recordDecision,
  updateRejectionReason as dbUpdateRejectionReason,
} from "@/app/actions/recordDecision";
import { generateWidget } from "@/app/actions/generateWidget";
import { updatePreferences } from "@/lib/preference";
import { paperkitBus } from "@/lib/eventBus";
import type { WidgetSpec } from "@/schemas/widget";
import type { DecisionRecord } from "@/schemas/decision";

export interface DecisionContext {
  activePaperId: string;
  visibleSectionId?: string | null;
  scrollPosition?: number;
}

export type ConflictType = "functional" | "attentional" | "none";

export interface ConflictInfo {
  type: ConflictType;
  conflictingWidgetId?: string;
  queueFull?: boolean;
}

/**
 * Detect whether accepting an ADD proposal would conflict with an existing
 * committed widget of the same category & anchor region.
 * Modify/delete proposals target an existing widget intentionally so they never trigger this dialog.
 */
export function detectFunctionalConflict(spec: WidgetSpec): ConflictInfo {
  if (spec.operation === "modify" || spec.operation === "delete") {
    return { type: "none" };
  }
  const { widgets } = useWorkspaceStore.getState();
  for (const committed of Object.values(widgets)) {
    if (
      committed.category === spec.category &&
      committed.anchor.paper_id === spec.anchor.paper_id &&
      committed.anchor.region_id === spec.anchor.region_id &&
      committed.position.placement === spec.position.placement
    ) {
      return { type: "functional", conflictingWidgetId: committed.id };
    }
  }
  return { type: "none" };
}

function computePal(surfacedAt: string): number {
  return Math.max(0, (Date.now() - new Date(surfacedAt).getTime()) / 1000);
}

function buildReadingContext(
  context: DecisionContext,
  committedCount: number
) {
  const sessionStart = useWorkspaceStore.getState().sessionStartedAt;
  return {
    active_paper: context.activePaperId,
    visible_section: context.visibleSectionId ?? null,
    scroll_position: context.scrollPosition ?? 0,
    session_duration_seconds:
      (Date.now() - new Date(sessionStart).getTime()) / 1000,
    committed_widget_count: committedCount,
  };
}

function buildDecisionRecord(
  spec: WidgetSpec,
  decisionType: DecisionRecord["decision"],
  pal: number,
  context: DecisionContext,
  committedCount: number,
  extra?: {
    refinementDetail?: string | null;
    rejectionReason?: DecisionRecord["rejection_reason"];
  }
): DecisionRecord {
  const originalIntent = spec.provenance.original_intent as
    | {
        confidence?: number;
        intent_relevance?: number;
        behavioral_evidence?: number;
      }
    | null;

  return {
    widget_id: spec.target_widget_id ?? spec.id,
    decision: decisionType,
    timestamp: new Date().toISOString(),
    proposal_acceptance_latency: pal,
    intent_source: spec.provenance.source,
    intent_category: spec.category,
    confidence:
      spec.provenance.confidence ?? originalIntent?.confidence ?? 1.0,
    widget_type: spec.components[0]?.config.type ?? "unknown",
    operation: spec.operation ?? "add",
    complexity: spec.complexity ?? "medium",
    spatial_impact: spec.spatial_impact ?? "moderate",
    intent_relevance:
      spec.provenance.intent_relevance ?? originalIntent?.intent_relevance ?? null,
    behavioral_evidence:
      spec.provenance.behavioral_evidence ??
      originalIntent?.behavioral_evidence ??
      null,
    refinement_count: spec.provenance.refinement_chain.length,
    reading_context: buildReadingContext(context, committedCount),
    refinement_detail: extra?.refinementDetail ?? null,
    rejection_reason: extra?.rejectionReason ?? null,
  };
}

// ---------------------------------------------------------------------------
// Accept (Handles ADD, MODIFY, and DELETE proposals per Paper Figure 1 & §3)
// ---------------------------------------------------------------------------

export async function accept(
  spec: WidgetSpec,
  surfacedAt: string,
  context: DecisionContext,
  replaceConflictId?: string
): Promise<WidgetSpec | null> {
  const { removeProposal } = useProposalStore.getState();
  const { addWidget, updateWidget, removeWidget, count } =
    useWorkspaceStore.getState();

  const pal = computePal(surfacedAt);
  const committedAt = new Date().toISOString();
  const op = spec.operation ?? "add";

  let resultSpec: WidgetSpec | null = null;

  const { studyModeActive, studyCondition, participantId } =
    useMetricsStore.getState();
  const eventMeta = {
    studyCondition: studyModeActive ? studyCondition : "paperkit",
    participantId,
  };

  if (op === "delete" && spec.target_widget_id) {
    // Proposed DELETION accepted: remove target committed widget
    removeProposal(spec.id);
    removeWidget(spec.target_widget_id);
    try {
      await dbRemoveWidget(spec.target_widget_id, eventMeta);
    } catch (err) {
      console.error("[decision.accept:delete] DB remove failed:", err);
    }
    paperkitBus.emit("widget:removed", {
      widgetId: spec.target_widget_id,
      reversible: true,
      timestamp: committedAt,
    });
  } else if (op === "modify" && spec.target_widget_id) {
    // Proposed MODIFICATION accepted: replace committed widget in-place
    const existing = useWorkspaceStore.getState().widgets[spec.target_widget_id];
    const mergedSpec: WidgetSpec = {
      ...spec,
      id: spec.target_widget_id,
      operation: "add",
      target_widget_id: null,
      change_summary: [],
      position: existing ? existing.position : spec.position,
      provenance: {
        ...spec.provenance,
        committed_at: committedAt,
      },
    };
    await updateCommittedWidget(mergedSpec);
    removeProposal(spec.id);
    updateWidget(mergedSpec);
    resultSpec = mergedSpec;
    paperkitBus.emit("widget:committed", {
      spec: mergedSpec,
      operation: "modify",
      timestamp: committedAt,
    });
  } else {
    // Proposed ADDITION accepted
    const committedSpec: WidgetSpec = {
      ...spec,
      operation: "add",
      target_widget_id: null,
      change_summary: [],
      provenance: { ...spec.provenance, committed_at: committedAt },
    };

    if (replaceConflictId) {
      removeWidget(replaceConflictId);
      try {
        await dbRemoveWidget(replaceConflictId, eventMeta);
      } catch (err) {
        console.error(
          "[decision.accept] failed to remove conflicting widget:",
          err
        );
      }
    }

    await commitWidget(committedSpec);
    removeProposal(spec.id);
    addWidget(committedSpec);
    resultSpec = committedSpec;
    paperkitBus.emit("widget:committed", {
      spec: committedSpec,
      operation: "add",
      timestamp: committedAt,
    });
  }

  const record = buildDecisionRecord(spec, "accepted", pal, context, count());
  paperkitBus.emit("proposal:decided", { record });

  try {
    const profile = await recordDecision(record);
    updatePreferences(profile);
  } catch (err) {
    console.error("[decision.accept] recordDecision failed:", err);
  }

  return resultSpec;
}

// ---------------------------------------------------------------------------
// Reject (For modify/delete, preserves committed widget completely untouched!)
// ---------------------------------------------------------------------------

export async function reject(
  spec: WidgetSpec,
  surfacedAt: string,
  context: DecisionContext,
  reason: DecisionRecord["rejection_reason"] = null
): Promise<void> {
  const { removeProposal, setRecentRejection } = useProposalStore.getState();
  const { count } = useWorkspaceStore.getState();

  const pal = computePal(surfacedAt);
  removeProposal(spec.id);

  // Surface lightweight non-blocking reason tagger (Paper Section 6.2)
  setRecentRejection({
    widgetId: spec.target_widget_id ?? spec.id,
    category: spec.category,
    timestamp: Date.now(),
  });

  const record = buildDecisionRecord(spec, "rejected", pal, context, count(), {
    rejectionReason: reason,
  });
  paperkitBus.emit("proposal:decided", { record });

  try {
    const profile = await recordDecision(record);
    updatePreferences(profile);
  } catch (err) {
    console.error("[decision.reject] recordDecision failed:", err);
  }
}

export async function tagRejectionReason(
  widgetId: string,
  reason: "not-what-i-meant" | "dont-need-now" | "too-cluttered" | "other"
): Promise<void> {
  useProposalStore.getState().setRecentRejection(null);
  try {
    await dbUpdateRejectionReason(widgetId, reason);
  } catch (err) {
    console.error("[decision.tagRejectionReason] failed:", err);
  }
}

// ---------------------------------------------------------------------------
// Refine (Routes proposal back through Stage 2 Generation)
// ---------------------------------------------------------------------------

export async function refine(
  spec: WidgetSpec,
  surfacedAt: string,
  refinementText: string,
  context: DecisionContext
): Promise<void> {
  const { setRegenerating, replaceProposal } = useProposalStore.getState();
  const { count } = useWorkspaceStore.getState();
  const openPaperIds = Object.keys(useDocumentStore.getState().openPapers);

  setRegenerating(spec.id, true);
  const pal = computePal(surfacedAt);

  try {
    const originalIntent =
      (spec.provenance.original_intent as Record<string, unknown> | null) ?? {};

    // Treat refining a proposal as modifying the current proposal spec with new constraints
    const refinedIntent = {
      category:
        (originalIntent.category as string) || spec.category || "summary",
      operation: spec.operation === "delete" ? "modify" : "modify",
      target_widget_id: spec.target_widget_id ?? spec.id,
      scope: (originalIntent.scope as string) || "single-paper",
      target: originalIntent.target,
      source: spec.provenance.source,
      constraints: refinementText,
      raw_request: refinementText,
      confidence: 1.0,
    };

    const newSpec = await generateWidget(
      refinedIntent as Parameters<typeof generateWidget>[0],
      {
        activePaperId: context.activePaperId,
        openPaperIds,
        visibleSectionId: context.visibleSectionId,
        targetWidgetSpec: spec,
        refinementText,
      }
    );

    const refinedSpec: WidgetSpec = {
      ...newSpec,
      id: spec.id,
      operation: spec.operation === "delete" ? "modify" : spec.operation,
      target_widget_id: spec.target_widget_id,
      position: spec.position,
      trigger_explanation:
        spec.operation === "add"
          ? spec.trigger_explanation
          : newSpec.trigger_explanation,
      provenance: {
        ...newSpec.provenance,
        source: spec.provenance.source,
        original_intent: spec.provenance.original_intent,
        refinement_chain: [
          ...spec.provenance.refinement_chain,
          { request: refinementText, timestamp: new Date().toISOString() },
        ],
      },
    };

    replaceProposal(refinedSpec);

    const record = buildDecisionRecord(
      refinedSpec,
      "refined",
      pal,
      context,
      count(),
      { refinementDetail: refinementText }
    );
    paperkitBus.emit("proposal:decided", { record });

    try {
      const profile = await recordDecision(record);
      updatePreferences(profile);
    } catch (err) {
      console.error("[decision.refine] recordDecision failed:", err);
    }
  } catch (err) {
    console.error("[decision.refine] regeneration failed:", err);
    setRegenerating(spec.id, false);
  }
}

// ---------------------------------------------------------------------------
// Expire / Ignored (Paper Section 4: AI-initiated proposals expire after 300s
// and are recorded as "ignored". User-initiated proposals never auto-expire.)
// ---------------------------------------------------------------------------

export async function expireAsIgnored(
  spec: WidgetSpec,
  surfacedAt: string,
  context: DecisionContext
): Promise<void> {
  const { removeProposal } = useProposalStore.getState();
  const { count } = useWorkspaceStore.getState();

  const pal = computePal(surfacedAt);
  removeProposal(spec.id);

  const record = buildDecisionRecord(spec, "ignored", pal, context, count());
  paperkitBus.emit("proposal:decided", { record });

  try {
    const profile = await recordDecision(record);
    updatePreferences(profile);
  } catch (err) {
    console.error("[decision.expireAsIgnored] recordDecision failed:", err);
  }
}

// Legacy alias kept for compatibility
export const timeout = expireAsIgnored;

// ---------------------------------------------------------------------------
// Accept set (multi-widget proposal sets)
// ---------------------------------------------------------------------------

export async function acceptSet(
  setId: string,
  surfacedAt: string,
  context: DecisionContext
): Promise<WidgetSpec[]> {
  const { proposals, removeProposalSet } = useProposalStore.getState();
  const proposalSet = useProposalStore.getState().proposalSets[setId];
  if (!proposalSet) return [];

  const results: WidgetSpec[] = [];
  for (const id of proposalSet.ids) {
    const proposal = proposals[id];
    if (!proposal) continue;
    try {
      const committed = await accept(proposal.spec, surfacedAt, context);
      if (committed) results.push(committed);
    } catch (err) {
      console.error(`[decision.acceptSet] failed to accept widget ${id}:`, err);
    }
  }
  removeProposalSet(setId);
  return results;
}

// ---------------------------------------------------------------------------
// Propose Modification / Deletion of an existing committed widget via PCUI
// ---------------------------------------------------------------------------

export async function proposeModifyCommitted(
  committedSpec: WidgetSpec,
  instruction: string,
  context: DecisionContext
): Promise<void> {
  const openPaperIds = Object.keys(useDocumentStore.getState().openPapers);
  const modifyIntent = {
    category: committedSpec.category as Parameters<typeof generateWidget>[0]["category"],
    operation: "modify" as const,
    target_widget_id: committedSpec.id,
    scope: "single-paper" as const,
    source: "user" as const,
    intent_relevance: 0.95,
    behavioral_evidence: 1.0,
    confidence: 0.975,
    constraints: instruction,
    raw_request: instruction,
    trigger_reason: `Modification request: "${instruction}"`,
  };

  const spec = await generateWidget(modifyIntent, {
    activePaperId: context.activePaperId,
    openPaperIds,
    visibleSectionId: context.visibleSectionId,
    targetWidgetSpec: committedSpec,
    refinementText: instruction,
  });

  // Study Mode C2 (Auto-GenUI baseline): apply modification directly without proposal gate
  const { studyModeActive, studyCondition } = useMetricsStore.getState();
  if (studyModeActive && studyCondition === "auto-genui") {
    await accept(spec, new Date().toISOString(), context);
    return;
  }

  useProposalStore.getState().addProposal(spec);
  paperkitBus.emit("proposal:surfaced", {
    spec,
    timestamp: new Date().toISOString(),
  });
}

export function proposeDeleteCommitted(
  committedSpec: WidgetSpec,
  reason?: string
): void {
  const { studyModeActive, studyCondition } = useMetricsStore.getState();
  if (studyModeActive && studyCondition === "auto-genui") {
    void removeCommitted(committedSpec.id);
    return;
  }

  const now = new Date().toISOString();
  const deleteProposal: WidgetSpec = {
    ...committedSpec,
    id: crypto.randomUUID(),
    operation: "delete",
    target_widget_id: committedSpec.id,
    change_summary: ["Propose removing this widget from committed workspace"],
    trigger_explanation: reason ?? "User initiated proposed deletion",
    provenance: {
      ...committedSpec.provenance,
      source: "user",
      created_at: now,
      committed_at: null,
    },
  };
  useProposalStore.getState().addProposal(deleteProposal);
  paperkitBus.emit("proposal:surfaced", {
    spec: deleteProposal,
    timestamp: now,
  });
}

// ---------------------------------------------------------------------------
// Manual Remove + Undo (reversible committed operation, Paper Figure 2c & §7.2)
// ---------------------------------------------------------------------------

export async function removeCommitted(id: string): Promise<void> {
  const { removeWidget } = useWorkspaceStore.getState();
  const { studyModeActive, studyCondition, participantId } =
    useMetricsStore.getState();
  removeWidget(id);
  paperkitBus.emit("widget:removed", {
    widgetId: id,
    reversible: true,
    timestamp: new Date().toISOString(),
  });
  try {
    await dbRemoveWidget(id, {
      studyCondition: studyModeActive ? studyCondition : "paperkit",
      participantId,
    });
  } catch (err) {
    console.error("[decision.removeCommitted] DB remove failed:", err);
  }
}

export async function undoRemoveCommitted(): Promise<void> {
  const { lastRemovedWidget, addWidget, clearLastRemoved } =
    useWorkspaceStore.getState();
  const { studyModeActive, studyCondition, participantId } =
    useMetricsStore.getState();
  if (!lastRemovedWidget) return;
  addWidget(lastRemovedWidget);
  clearLastRemoved();
  try {
    await dbRestoreWidget(lastRemovedWidget.id, {
      studyCondition: studyModeActive ? studyCondition : "paperkit",
      participantId,
    });
  } catch (err) {
    console.error("[decision.undoRemoveCommitted] DB restore failed:", err);
  }
}
