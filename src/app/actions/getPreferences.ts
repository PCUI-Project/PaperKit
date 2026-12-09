"use server";

import { db } from "@/db";
import { preferences } from "@/db/schema";
import { PreferenceProfile } from "@/schemas/preference";
import type { z } from "zod";

/**
 * Load all preference profiles from the DB.
 * Called on app mount to hydrate the workspaceStore preference cache.
 */
export async function getPreferences(): Promise<z.infer<typeof PreferenceProfile>[]> {
  const rows = db.select().from(preferences).all();
  return rows.map((r) =>
    PreferenceProfile.parse({
      category: r.category,
      acceptance_rate: r.acceptanceRate,
      average_pal: r.averagePal,
      average_refinements: r.averageRefinements,
      spatial_preference: JSON.parse(r.spatialPreference),
      complexity_preference: r.complexityPreference,
      proactive_tolerance: r.proactiveTolerance,
      temporal_patterns: JSON.parse(r.temporalPatterns),
      low_threshold: r.lowThreshold,
      high_threshold: r.highThreshold,
    })
  );
}
