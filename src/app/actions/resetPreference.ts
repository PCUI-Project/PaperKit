"use server";

import { db } from "@/db";
import { preferences } from "@/db/schema";
import { eq } from "drizzle-orm";
import { PreferenceProfile } from "@/schemas/preference";
import type { z } from "zod";

export async function resetPreference(
  category: string
): Promise<z.infer<typeof PreferenceProfile>> {
  await db.delete(preferences).where(eq(preferences.category, category));

  return PreferenceProfile.parse({
    category,
    acceptance_rate: 0.5,
    average_pal: 5,
    average_refinements: 0,
    spatial_preference: { panel_rate: 0.8, pin_to_panel_rate: 0 },
    complexity_preference: "neutral",
    proactive_tolerance: 0.5,
    temporal_patterns: { early_session: [], late_session: [] },
    low_threshold: 0.35,
    high_threshold: 0.7,
  });
}
