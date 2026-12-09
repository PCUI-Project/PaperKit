import { z } from "zod";

export const DecisionRecord = z.object({
  widget_id: z.string(),
  decision: z.enum(["accepted", "rejected", "refined", "ignored", "timeout"]),
  timestamp: z.string(),
  proposal_acceptance_latency: z.number(),
  intent_source: z.enum(["user", "system"]),
  intent_category: z.string(),
  confidence: z.number(),
  /** Paper Section 4 & 5.3 metadata */
  widget_type: z.string().optional(),
  operation: z.enum(["add", "modify", "delete"]).default("add"),
  complexity: z.enum(["low", "medium", "high"]).default("medium"),
  spatial_impact: z.enum(["minimal", "moderate", "major"]).default("moderate"),
  intent_relevance: z.number().min(0).max(1).nullable().default(null),
  behavioral_evidence: z.number().min(0).max(1).nullable().default(null),
  refinement_count: z.number().int().default(0),
  reading_context: z.object({
    active_paper: z.string(),
    visible_section: z.string().nullable(),
    scroll_position: z.number(),
    session_duration_seconds: z.number(),
    committed_widget_count: z.number().int(),
  }),
  refinement_detail: z.string().nullable().default(null),
  rejection_reason: z
    .enum(["not-what-i-meant", "dont-need-now", "too-cluttered", "other"])
    .nullable()
    .default(null),
});

export type DecisionRecord = z.infer<typeof DecisionRecord>;
