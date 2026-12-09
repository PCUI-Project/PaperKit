import { z } from "zod";

export const PreferenceProfile = z.object({
  category: z.string(),
  acceptance_rate: z.number().min(0).max(1).default(0.5),
  average_pal: z.number().default(5),
  average_refinements: z.number().default(0),
  spatial_preference: z
    .object({
      panel_rate: z.number().min(0).max(1).default(0.8),
      pin_to_panel_rate: z.number().min(0).max(1).default(0),
    })
    .default({ panel_rate: 0.8, pin_to_panel_rate: 0 }),
  complexity_preference: z
    .enum(["concise", "detailed", "neutral"])
    .default("neutral"),
  proactive_tolerance: z.number().min(0).max(1).default(0.5),
  temporal_patterns: z
    .object({
      early_session: z.array(z.string()).default([]),
      late_session: z.array(z.string()).default([]),
    })
    .default({ early_session: [], late_session: [] }),
  /** Fixed 0.35 AI discard floor per Paper Section 4 */
  low_threshold: z.number().default(0.35),
  high_threshold: z.number().default(0.7),
});

export type PreferenceProfile = z.infer<typeof PreferenceProfile>;
