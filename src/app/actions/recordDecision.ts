"use server";

import { db } from "@/db";
import { decisions, preferences } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { DecisionRecord } from "@/schemas/decision";
import { PreferenceProfile } from "@/schemas/preference";
import type { z } from "zod";

/**
 * Paper Section 4: AI discard confidence threshold remains fixed at 0.35.
 */
const FIXED_DISCARD_THRESHOLD = 0.35;

/**
 * Log a decision event and update the running preference stats for that category.
 * Returns the updated PreferenceProfile for the affected category.
 */
export async function recordDecision(
  record: z.infer<typeof DecisionRecord>
): Promise<z.infer<typeof PreferenceProfile>> {
  // 1. Insert decision record with full Paper Section 4 & 5.3 metadata
  await db.insert(decisions).values({
    widgetId: record.widget_id,
    decision: record.decision,
    timestamp: record.timestamp,
    proposalAcceptanceLatency: record.proposal_acceptance_latency,
    intentSource: record.intent_source,
    intentCategory: record.intent_category,
    confidence: record.confidence,
    widgetType: record.widget_type ?? null,
    operation: record.operation ?? "add",
    complexity: record.complexity ?? "medium",
    spatialImpact: record.spatial_impact ?? "moderate",
    intentRelevance: record.intent_relevance ?? null,
    behavioralEvidence: record.behavioral_evidence ?? null,
    refinementCount: record.refinement_count ?? 0,
    readingContext: JSON.stringify(record.reading_context),
    refinementDetail: record.refinement_detail ?? null,
    rejectionReason: record.rejection_reason ?? null,
  });

  // 2. Recompute preference stats for this category
  const category = record.intent_category;

  const recentDecisions = db
    .select()
    .from(decisions)
    .where(eq(decisions.intentCategory, category))
    .all();

  const total = recentDecisions.length;
  const accepted = recentDecisions.filter((d) => d.decision === "accepted").length;
  const refined = recentDecisions.filter((d) => d.decision === "refined").length;

  const acceptanceRate = total > 0 ? accepted / total : 0.5;
  const averagePal =
    total > 0
      ? recentDecisions.reduce((sum, d) => sum + d.proposalAcceptanceLatency, 0) /
        total
      : 5;
  const averageRefinements = total > 0 ? refined / total : 0;

  // Adjust proactive tolerance based on accept rate (fed to LLM as context)
  const proactiveTolerance = Math.min(0.95, Math.max(0.1, acceptanceRate));

  // Paper Section 4: confidence discard floor remains fixed at 0.35
  const lowThreshold = FIXED_DISCARD_THRESHOLD;
  const rejectRate = total > 0 ? (total - accepted) / total : 0.5;
  const highThreshold = Math.min(0.95, Math.max(0.55, 0.7 + rejectRate * 0.15));

  // 3. Upsert preference row
  const existing = db
    .select()
    .from(preferences)
    .where(eq(preferences.category, category))
    .get();

  const spatialPref =
    existing?.spatialPreference ?? '{"panel_rate":0.8,"pin_to_panel_rate":0}';
  const complexityPref = existing?.complexityPreference ?? "neutral";
  const temporalPatterns =
    existing?.temporalPatterns ?? '{"early_session":[],"late_session":[]}';

  if (existing) {
    await db
      .update(preferences)
      .set({
        acceptanceRate,
        averagePal,
        averageRefinements,
        proactiveTolerance,
        lowThreshold,
        highThreshold,
      })
      .where(eq(preferences.category, category));
  } else {
    await db.insert(preferences).values({
      category,
      acceptanceRate,
      averagePal,
      averageRefinements,
      spatialPreference: spatialPref,
      complexityPreference: complexityPref,
      proactiveTolerance,
      temporalPatterns,
      lowThreshold,
      highThreshold,
    });
  }

  return PreferenceProfile.parse({
    category,
    acceptance_rate: acceptanceRate,
    average_pal: averagePal,
    average_refinements: averageRefinements,
    spatial_preference: JSON.parse(spatialPref),
    complexity_preference: complexityPref,
    proactive_tolerance: proactiveTolerance,
    temporal_patterns: JSON.parse(temporalPatterns),
    low_threshold: lowThreshold,
    high_threshold: highThreshold,
  });
}

/**
 * Update the rejection reason on the most recent rejected decision for a widget.
 * Supports non-blocking post-reject reason tagging (Paper Section 6.2).
 */
export async function updateRejectionReason(
  widgetId: string,
  reason: "not-what-i-meant" | "dont-need-now" | "too-cluttered" | "other"
): Promise<void> {
  const latest = db
    .select({ id: decisions.id })
    .from(decisions)
    .where(eq(decisions.widgetId, widgetId))
    .orderBy(desc(decisions.id))
    .limit(1)
    .get();

  if (!latest) return;
  await db
    .update(decisions)
    .set({ rejectionReason: reason })
    .where(eq(decisions.id, latest.id));
}

/**
 * Fetch recent decisions as context for subsequent intent generation (Paper Section 4).
 */
export async function getRecentDecisionSummary(limit = 20): Promise<string> {
  const rows = db
    .select({
      decision: decisions.decision,
      intentSource: decisions.intentSource,
      intentCategory: decisions.intentCategory,
      widgetType: decisions.widgetType,
      operation: decisions.operation,
      confidence: decisions.confidence,
      refinementDetail: decisions.refinementDetail,
      rejectionReason: decisions.rejectionReason,
    })
    .from(decisions)
    .orderBy(desc(decisions.id))
    .limit(limit)
    .all();

  if (rows.length === 0) return "No prior decisions recorded yet.";

  return rows
    .map((r) => {
      const parts = [
        `${r.intentSource}/${r.intentCategory}`,
        r.widgetType ? `(${r.widgetType})` : "",
        `[${r.operation ?? "add"}]`,
        `-> ${r.decision}`,
        `conf=${r.confidence.toFixed(2)}`,
      ];
      if (r.rejectionReason) parts.push(`reason=${r.rejectionReason}`);
      if (r.refinementDetail) parts.push(`refined="${r.refinementDetail}"`);
      return parts.filter(Boolean).join(" ");
    })
    .join("\n");
}
