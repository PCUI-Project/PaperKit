/**
 * Stage 12: Evaluation instrumentation.
 *
 * Computation utilities for widget survival rates and decision breakdowns.
 * These are pure functions used by exportData and the export pipeline.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SessionMetrics {
  session_start: string;
  session_duration_seconds: number;
  papers_opened: number;
  widgets_requested: number;
  widgets_committed: number;
  proactive_proposals_shown: number;
  focus_mode_activations: number;
  participant_id: string | null;
  study_mode_active: boolean;
  study_condition?: "paperkit" | "auto-genui" | "chat-pdf";
}

export interface WidgetSurvivalRates {
  total_committed: number;
  active: number;
  minimized: number;
  archived: number;
  removed: number;
  /** Fraction of committed widgets still in active status */
  survival_rate: number;
}

export interface CategoryBreakdown {
  total: number;
  accepted: number;
  rejected: number;
  refined: number;
  ignored: number;
  timeout: number;
  /** Average proposal acceptance latency in seconds */
  avg_pal_seconds: number;
  acceptance_rate: number;
}

export interface DecisionBreakdown {
  by_category: Record<string, CategoryBreakdown>;
  by_source: Record<string, CategoryBreakdown>;
}

// ---------------------------------------------------------------------------
// Computation
// ---------------------------------------------------------------------------

/**
 * Compute survival rates across all committed widget rows.
 * Called at export time (and can be called on session end for scheduled checks).
 */
export function computeWidgetSurvivalRates(
  widgetRows: Array<{ status: string }>
): WidgetSurvivalRates {
  const total = widgetRows.length;
  const active = widgetRows.filter((w) => w.status === "active").length;
  const minimized = widgetRows.filter((w) => w.status === "minimized").length;
  const archived = widgetRows.filter((w) => w.status === "archived").length;
  const removed = widgetRows.filter((w) => w.status === "removed").length;

  return {
    total_committed: total,
    active,
    minimized,
    archived,
    removed,
    survival_rate: total > 0 ? active / total : 0,
  };
}

/**
 * Break down decisions by intent category and by source (user vs system).
 * Computes acceptance rates and average PAL per bucket.
 */
export function computeDecisionBreakdown(
  decisionRows: Array<{
    decision: string;
    intent_category: string;
    intent_source: string;
    proposal_acceptance_latency: number;
  }>
): DecisionBreakdown {
  const byCategory: Record<string, CategoryBreakdown> = {};
  const bySource: Record<string, CategoryBreakdown> = {};

  function empty(): CategoryBreakdown {
    return {
      total: 0,
      accepted: 0,
      rejected: 0,
      refined: 0,
      ignored: 0,
      timeout: 0,
      avg_pal_seconds: 0,
      acceptance_rate: 0,
    };
  }

  for (const row of decisionRows) {
    const cat = row.intent_category;
    const src = row.intent_source;
    if (!byCategory[cat]) byCategory[cat] = empty();
    if (!bySource[src]) bySource[src] = empty();

    for (const bucket of [byCategory[cat], bySource[src]]) {
      bucket.total++;
      if (row.decision === "accepted") bucket.accepted++;
      else if (row.decision === "rejected") bucket.rejected++;
      else if (row.decision === "refined") bucket.refined++;
      else if (row.decision === "ignored") bucket.ignored++;
      else if (row.decision === "timeout") bucket.timeout++;
      // Accumulate PAL sum (seconds); divide after loop
      bucket.avg_pal_seconds += row.proposal_acceptance_latency;
    }
  }

  // Finalize averages and acceptance rates
  const allBuckets = [
    ...Object.values(byCategory),
    ...Object.values(bySource),
  ];
  for (const bucket of allBuckets) {
    if (bucket.total > 0) {
      bucket.avg_pal_seconds = bucket.avg_pal_seconds / bucket.total;
      bucket.acceptance_rate = bucket.accepted / bucket.total;
    }
  }

  return { by_category: byCategory, by_source: bySource };
}
