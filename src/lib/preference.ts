/**
 * Client-side preference model helpers.
 *
 * Paper Section 4: AI-initiated intents below the fixed 0.35 threshold are
 * discarded. Decision history is provided as context to Intent Resolution.
 */

import { useWorkspaceStore } from "@/stores/workspaceStore";
import type { PreferenceProfile } from "@/schemas/preference";

/** Fixed AI confidence discard floor per Paper Section 4 */
export const FIXED_DISCARD_THRESHOLD = 0.35;
export const DEFAULT_LOW_THRESHOLD = FIXED_DISCARD_THRESHOLD;
export const DEFAULT_HIGH_THRESHOLD = 0.7;

export function updatePreferences(profile: PreferenceProfile): void {
  useWorkspaceStore.getState().setPreference(profile);
}

export function getPreference(category: string): PreferenceProfile | null {
  return useWorkspaceStore.getState().preferences[category] ?? null;
}

export function getThresholds(category: string): {
  low: number;
  high: number;
} {
  const pref = getPreference(category);
  return {
    low: FIXED_DISCARD_THRESHOLD,
    high: pref?.high_threshold ?? DEFAULT_HIGH_THRESHOLD,
  };
}

export function getAllPreferences(): PreferenceProfile[] {
  return Object.values(useWorkspaceStore.getState().preferences);
}
