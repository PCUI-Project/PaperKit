/**
 * Client-side generation orchestrator.
 *
 * Calls the generateWidget server action and routes the resulting WidgetSpec:
 * - In default PaperKit (PCUI) mode: ALWAYS pushes to proposalStore (ghost preview)
 *   so no generated change commits without explicit user consent.
 * - In Study Mode C2 (Auto-GenUI baseline): applies directly to workspaceStore
 *   and persists immediately (for comparative evaluation per Paper Section 5.2).
 */

import { generateWidget } from "@/app/actions/generateWidget";
import { resolveIntent } from "@/app/actions/resolveIntent";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { useDocumentStore } from "@/stores/documentStore";
import * as decision from "@/lib/decision";
import { paperkitBus } from "@/lib/eventBus";
import type { IntentSpec } from "@/schemas/intent";
import type { WidgetSpec } from "@/schemas/widget";

export interface GenerationContext {
  activePaperId: string;
  openPaperIds?: string[];
  visibleSectionId?: string | null;
  targetWidgetSpec?: WidgetSpec | null;
}

/**
 * Generates a widget from an intent and surfaces it as a ghost proposal
 * (or auto-applies only when Study Mode is explicitly set to C2 Auto-GenUI).
 */
export async function generateAndPropose(
  intent: IntentSpec,
  context: GenerationContext
): Promise<string> {
  const docState = useDocumentStore.getState();
  const propStore = useProposalStore.getState();

  // Progressive ghost-preview loading state (Paper Appendix A.5)
  const openIds = Array.from(
    new Set([context.activePaperId, ...(context.openPaperIds ?? [])].filter(Boolean))
  );
  const sourceTitles =
    intent.scope === "multi-paper" || intent.category === "comparison"
      ? openIds.map((id) => docState.openPapers[id]?.title ?? id)
      : [docState.openPapers[context.activePaperId]?.title ?? context.activePaperId];

  propStore.setGenerationProgress({
    label: intent.raw_request?.slice(0, 60) || `${intent.category} proposal`,
    sources: sourceTitles,
    stage:
      sourceTitles.length > 1
        ? `Resolving data across ${sourceTitles.length} papers…`
        : "Extracting structured widget data…",
  });

  let spec: WidgetSpec;
  try {
    spec = await generateWidget(intent, {
      activePaperId: context.activePaperId,
      openPaperIds: context.openPaperIds,
      visibleSectionId: context.visibleSectionId,
      targetWidgetSpec: context.targetWidgetSpec,
    });
  } finally {
    useProposalStore.getState().setGenerationProgress(null);
  }

  const { studyModeActive, studyCondition } = useMetricsStore.getState();

  // Study Mode Condition C2 (Auto-GenUI baseline): apply immediately without proposal gate
  if (studyModeActive && studyCondition === "auto-genui") {
    const ctx = {
      activePaperId: context.activePaperId,
      visibleSectionId: context.visibleSectionId ?? docState.visibleSectionId,
      scrollPosition: docState.scrollPosition,
    };
    await decision.accept(spec, new Date().toISOString(), ctx);
    return spec.id;
  }

  // Standard PCUI path: ALWAYS surface as a reviewable ghost proposal first
  useProposalStore.getState().addProposal(spec);
  paperkitBus.emit("proposal:surfaced", {
    spec,
    timestamp: new Date().toISOString(),
  });
  return spec.id;
}

/**
 * Generates multiple related widgets as a grouped ProposalSet (Paper Section 3.3).
 */
export async function generateAndProposeSet(
  subRequests: string[],
  label: string,
  context: GenerationContext
): Promise<string[]> {
  const setId = crypto.randomUUID();
  const ids: string[] = [];

  for (const req of subRequests.slice(0, 4)) {
    const { intent } = await resolveIntent(req, {
      activePaperId: context.activePaperId,
      openPaperIds: context.openPaperIds,
      visibleSectionId: context.visibleSectionId,
    });
    const id = await generateAndPropose(intent, context);
    ids.push(id);
  }

  const { studyModeActive, studyCondition } = useMetricsStore.getState();
  if (!(studyModeActive && studyCondition === "auto-genui") && ids.length >= 2) {
    useProposalStore.getState().addProposalSet({
      id: setId,
      label,
      ids,
    });
  }

  return ids;
}
