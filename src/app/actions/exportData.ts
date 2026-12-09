"use server";

import { db } from "@/db";
import { widgets, widgetEvents, decisions, preferences } from "@/db/schema";
import {
  computeWidgetSurvivalRates,
  computeDecisionBreakdown,
  type SessionMetrics,
  type WidgetSurvivalRates,
  type DecisionBreakdown,
} from "@/lib/metrics";

export interface ExportData {
  exported_at: string;
  /** Participant ID, study mode flag, and Study 2 condition */
  participant_id: string | null;
  study_mode_active: boolean;
  study_condition: "paperkit" | "auto-genui" | "chat-pdf";
  session: SessionMetrics;
  widgets: {
    id: string;
    category: string;
    placement: string;
    status: string;
    created_at: string;
    committed_at: string | null;
    removed_at: string | null;
    last_interacted_at: string | null;
    provenance: unknown;
    anchor: unknown;
  }[];
  widget_events: {
    id: number;
    widget_id: string;
    event_type: string;
    study_condition: string | null;
    participant_id: string | null;
    timestamp: string;
  }[];
  decisions: {
    id: number;
    widget_id: string;
    decision: string;
    timestamp: string;
    proposal_acceptance_latency: number;
    intent_source: string;
    intent_category: string;
    confidence: number;
    widget_type: string | null;
    operation: string | null;
    complexity: string | null;
    spatial_impact: string | null;
    intent_relevance: number | null;
    behavioral_evidence: number | null;
    refinement_count: number | null;
    reading_context: unknown;
    refinement_detail: string | null;
    rejection_reason: string | null;
    /** Participant ID & study condition echoed on every decision record */
    participant_id: string | null;
    study_condition: "paperkit" | "auto-genui" | "chat-pdf";
  }[];
  preferences: {
    category: string;
    acceptance_rate: number;
    average_pal: number;
    average_refinements: number;
    proactive_tolerance: number;
    low_threshold: number;
    high_threshold: number;
    complexity_preference: string;
  }[];
  widget_survival: WidgetSurvivalRates;
  decision_breakdown: DecisionBreakdown;
  summary: {
    total_widgets: number;
    committed_widgets: number;
    total_decisions: number;
    acceptance_rate_overall: number;
    /** Acceptance rates split by user-initiated vs system-initiated */
    acceptance_rate_by_source: Record<string, number>;
    /** Acceptance rates per intent category */
    acceptance_rate_by_category: Record<string, number>;
  };
}

/**
 * Export the full widget registry, decision log, preference model, and session
 * metrics as a researcher-friendly JSON object.
 *
 * @param sessionMetrics - Client-side session counters (Zustand, not in DB).
 *   Pass `undefined` if calling from a context without session state.
 */
export async function exportData(
  sessionMetrics?: SessionMetrics
): Promise<ExportData> {
  const widgetRows = db.select().from(widgets).all();
  const widgetEventRows = db.select().from(widgetEvents).all();
  const decisionRows = db.select().from(decisions).all();
  const preferenceRows = db.select().from(preferences).all();

  const participantId = sessionMetrics?.participant_id ?? null;
  const studyCondition = sessionMetrics?.study_condition ?? "paperkit";

  // -------------------------------------------------------------------------
  // Widgets
  // -------------------------------------------------------------------------
  const widgetExport = widgetRows.map((row) => {
    let provenance: unknown = null;
    let anchor: unknown = null;
    try {
      provenance = JSON.parse(row.provenance);
    } catch {
      /* ignore */
    }
    try {
      anchor = JSON.parse(row.anchor);
    } catch {
      /* ignore */
    }
    return {
      id: row.id,
      category: row.category,
      placement: row.placement,
      status: row.status,
      created_at: row.createdAt,
      committed_at: row.committedAt ?? null,
      removed_at: row.removedAt ?? (row.status === "removed" ? (row.lastInteractedAt ?? null) : null),
      last_interacted_at: row.lastInteractedAt ?? null,
      provenance,
      anchor,
    };
  });

  const widgetEventExport = widgetEventRows.map((row) => ({
    id: row.id,
    widget_id: row.widgetId,
    event_type: row.eventType,
    study_condition: row.studyCondition ?? null,
    participant_id: row.participantId ?? participantId,
    timestamp: row.timestamp,
  }));

  // -------------------------------------------------------------------------
  // Decisions — echo participant_id & study_condition on every record
  // -------------------------------------------------------------------------
  const decisionExport = decisionRows.map((row) => {
    let readingContext: unknown = null;
    try {
      readingContext = JSON.parse(row.readingContext);
    } catch {
      /* ignore */
    }
    return {
      id: row.id,
      widget_id: row.widgetId,
      decision: row.decision,
      timestamp: row.timestamp,
      proposal_acceptance_latency: row.proposalAcceptanceLatency,
      intent_source: row.intentSource,
      intent_category: row.intentCategory,
      confidence: row.confidence,
      widget_type: row.widgetType ?? null,
      operation: row.operation ?? "add",
      complexity: row.complexity ?? "medium",
      spatial_impact: row.spatialImpact ?? "moderate",
      intent_relevance: row.intentRelevance ?? null,
      behavioral_evidence: row.behavioralEvidence ?? null,
      refinement_count: row.refinementCount ?? 0,
      reading_context: readingContext,
      refinement_detail: row.refinementDetail ?? null,
      rejection_reason: row.rejectionReason ?? null,
      participant_id: participantId,
      study_condition: studyCondition,
    };
  });

  // -------------------------------------------------------------------------
  // Preferences
  // -------------------------------------------------------------------------
  const preferenceExport = preferenceRows.map((row) => ({
    category: row.category,
    acceptance_rate: row.acceptanceRate,
    average_pal: row.averagePal,
    average_refinements: row.averageRefinements,
    proactive_tolerance: row.proactiveTolerance,
    low_threshold: row.lowThreshold,
    high_threshold: row.highThreshold,
    complexity_preference: row.complexityPreference,
  }));

  // -------------------------------------------------------------------------
  // Metrics computation
  // -------------------------------------------------------------------------
  const widgetSurvival = computeWidgetSurvivalRates(widgetRows);

  const decisionRowsForBreakdown = decisionRows.map((row) => ({
    decision: row.decision,
    intent_category: row.intentCategory,
    intent_source: row.intentSource,
    proposal_acceptance_latency: row.proposalAcceptanceLatency,
  }));
  const decisionBreakdown = computeDecisionBreakdown(decisionRowsForBreakdown);

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const committed = widgetRows.filter((w) => w.status === "active").length;
  const accepted = decisionRows.filter((d) => d.decision === "accepted").length;
  const total = decisionRows.length;

  const acceptanceBySource: Record<string, number> = {};
  for (const [src, bd] of Object.entries(decisionBreakdown.by_source)) {
    acceptanceBySource[src] = bd.acceptance_rate;
  }
  const acceptanceByCategory: Record<string, number> = {};
  for (const [cat, bd] of Object.entries(decisionBreakdown.by_category)) {
    acceptanceByCategory[cat] = bd.acceptance_rate;
  }

  // -------------------------------------------------------------------------
  // Session metrics: merge DB-computable fields with client-side counters
  // -------------------------------------------------------------------------
  const defaultSession: SessionMetrics = {
    session_start: new Date().toISOString(),
    session_duration_seconds: 0,
    papers_opened: 0,
    widgets_requested: 0,
    widgets_committed: committed,
    proactive_proposals_shown: 0,
    focus_mode_activations: 0,
    participant_id: null,
    study_mode_active: false,
    study_condition: "paperkit",
  };

  const session: SessionMetrics = sessionMetrics
    ? { ...sessionMetrics, widgets_committed: committed, study_condition: studyCondition }
    : { ...defaultSession, widgets_committed: committed };

  return {
    exported_at: new Date().toISOString(),
    participant_id: participantId,
    study_mode_active: session.study_mode_active,
    study_condition: studyCondition,
    session,
    widgets: widgetExport,
    widget_events: widgetEventExport,
    decisions: decisionExport,
    preferences: preferenceExport,
    widget_survival: widgetSurvival,
    decision_breakdown: decisionBreakdown,
    summary: {
      total_widgets: widgetRows.length,
      committed_widgets: committed,
      total_decisions: total,
      acceptance_rate_overall: total > 0 ? accepted / total : 0,
      acceptance_rate_by_source: acceptanceBySource,
      acceptance_rate_by_category: acceptanceByCategory,
    },
  };
}
