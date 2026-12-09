import { z } from "zod";

export const WidgetCategory = z.enum([
  "annotation",
  "summary",
  "visualization",
  "cross-reference",
  "comparison",
  "quiz",
  "timer-progress",
  "glossary",
  "extraction",
  "canvas-synthesis",
  "code",
]);

export const ProposalOperation = z.enum(["add", "modify", "delete"]);
export const PresentationMode = z.enum(["nudge", "full_proposal"]);

export const IntentSpec = z.object({
  category: WidgetCategory,
  operation: ProposalOperation.default("add"),
  target_widget_id: z.string().optional(),
  scope: z.enum(["single-paper", "multi-paper", "session-level"]),
  target: z
    .object({
      paper_id: z.string(),
      region_type: z.enum(["page", "section", "paragraph", "sentence", "span"]),
      region_id: z.string(),
      selected_text: z.string().optional(),
      bbox: z
        .object({
          page: z.number().int(),
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        })
        .optional(),
    })
    .optional(),
  data_requirements: z.string().optional(),
  constraints: z.string().optional(),
  source: z.enum(["user", "system"]),
  /** Intent Relevance (r_i) in [0, 1] per Paper Section 4 Eq. 1 */
  intent_relevance: z.number().min(0).max(1).optional(),
  /** Behavioral Evidence (r_b) in [0, 1] per Paper Section 4 Eq. 1 */
  behavioral_evidence: z.number().min(0).max(1).optional(),
  /** Combined confidence score: c = 0.5 * r_i + 0.5 * r_b */
  confidence: z.number().min(0).max(1),
  /** Presentation mode selected by LLM independently of confidence (Paper Section 4) */
  presentation_mode: PresentationMode.optional(),
  /** True when LLM detects this AI-initiated intent is functionally redundant */
  is_redundant: z.boolean().optional(),
  /** One-line human-readable explanation of why this intent was triggered */
  trigger_reason: z.string().optional(),
  /** Optional raw user prompt text for downstream widget generation */
  raw_request: z.string().optional(),
  /** Additional sub-requests when a single prompt yields a multi-widget proposal set */
  sub_requests: z.array(z.string()).optional(),
  clarification_needed: z.boolean().optional(),
  clarification_options: z.array(z.string()).optional(),
});

export type IntentSpec = z.infer<typeof IntentSpec>;
export type WidgetCategory = z.infer<typeof WidgetCategory>;
export type ProposalOperation = z.infer<typeof ProposalOperation>;
export type PresentationMode = z.infer<typeof PresentationMode>;
