"use server";

import { db } from "@/db";
import { decisions, preferences, widgets } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { PreferenceProfile } from "@/schemas/preference";
import type { z } from "zod";

export interface DecisionAuditEntry {
  id: number;
  widget_id: string;
  decision: string;
  timestamp: string;
  pal_seconds: number;
  source: string;
  category: string;
  widget_type: string | null;
  operation: string;
  confidence: number;
  complexity: string;
  spatial_impact: string;
  refinement_detail: string | null;
  rejection_reason: string | null;
}

export interface DecisionAuditSummary {
  total_decisions: number;
  acceptance_rate: number;
  user_acceptance_rate: number | null;
  ai_acceptance_rate: number | null;
  median_pal_seconds: number | null;
  active_widgets: number;
  entries: DecisionAuditEntry[];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Fetch recent decision history and summary statistics for transparent
 * inspection inside the Preferences & Audit dialog (Paper Sections 3.4 & 7.2).
 */
export async function getDecisionAudit(limit = 50): Promise<DecisionAuditSummary> {
  const allDecisions = db
    .select()
    .from(decisions)
    .orderBy(desc(decisions.id))
    .all();

  const activeWidgets = db
    .select({ id: widgets.id })
    .from(widgets)
    .where(eq(widgets.status, "active"))
    .all().length;

  const total = allDecisions.length;
  const accepted = allDecisions.filter((d) => d.decision === "accepted").length;

  const userRows = allDecisions.filter((d) => d.intentSource === "user");
  const aiRows = allDecisions.filter((d) => d.intentSource === "system");

  const userAcc =
    userRows.length > 0
      ? userRows.filter((d) => d.decision === "accepted").length / userRows.length
      : null;
  const aiAcc =
    aiRows.length > 0
      ? aiRows.filter((d) => d.decision === "accepted").length / aiRows.length
      : null;

  const medPal = median(allDecisions.map((d) => d.proposalAcceptanceLatency));

  const entries: DecisionAuditEntry[] = allDecisions.slice(0, limit).map((d) => ({
    id: d.id,
    widget_id: d.widgetId,
    decision: d.decision,
    timestamp: d.timestamp,
    pal_seconds: d.proposalAcceptanceLatency,
    source: d.intentSource,
    category: d.intentCategory,
    widget_type: d.widgetType ?? null,
    operation: d.operation ?? "add",
    confidence: d.confidence,
    complexity: d.complexity ?? "medium",
    spatial_impact: d.spatialImpact ?? "moderate",
    refinement_detail: d.refinementDetail ?? null,
    rejection_reason: d.rejectionReason ?? null,
  }));

  return {
    total_decisions: total,
    acceptance_rate: total > 0 ? accepted / total : 0,
    user_acceptance_rate: userAcc,
    ai_acceptance_rate: aiAcc,
    median_pal_seconds: medPal,
    active_widgets: activeWidgets,
    entries,
  };
}

/**
 * Allow users to explicitly revise their inferred complexity preference per category
 * (Paper Section 7.2: "allow users to inspect and revise inferred preferences").
 */
export async function updateComplexityPreference(
  category: string,
  complexity: "concise" | "neutral" | "detailed"
): Promise<z.infer<typeof PreferenceProfile>> {
  const existing = db
    .select()
    .from(preferences)
    .where(eq(preferences.category, category))
    .get();

  if (existing) {
    await db
      .update(preferences)
      .set({ complexityPreference: complexity })
      .where(eq(preferences.category, category));
  } else {
    await db.insert(preferences).values({
      category,
      complexityPreference: complexity,
      lowThreshold: 0.35,
    });
  }

  const row = db
    .select()
    .from(preferences)
    .where(eq(preferences.category, category))
    .get()!;

  return PreferenceProfile.parse({
    category: row.category,
    acceptance_rate: row.acceptanceRate,
    average_pal: row.averagePal,
    average_refinements: row.averageRefinements,
    spatial_preference: JSON.parse(row.spatialPreference),
    complexity_preference: row.complexityPreference,
    proactive_tolerance: row.proactiveTolerance,
    temporal_patterns: JSON.parse(row.temporalPatterns),
    low_threshold: row.lowThreshold,
    high_threshold: row.highThreshold,
  });
}
