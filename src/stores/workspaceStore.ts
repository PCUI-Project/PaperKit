import { create } from "zustand";
import type { WidgetSpec } from "@/schemas/widget";
import type { PreferenceProfile } from "@/schemas/preference";

interface WorkspaceState {
  /** Map from widget id -> committed WidgetSpec */
  widgets: Record<string, WidgetSpec>;

  /** Most recently removed widget (for reversible Undo, Paper Figure 2c) */
  lastRemovedWidget: WidgetSpec | null;

  /** ISO timestamp when this session started (for PAL session_duration calc) */
  sessionStartedAt: string;

  /** Per-category preference profiles, keyed by category string */
  preferences: Record<string, PreferenceProfile>;

  /** Hydrate from persisted DB rows (called on app mount) */
  hydrate: (specs: WidgetSpec[]) => void;

  /** Add a newly committed widget */
  addWidget: (spec: WidgetSpec) => void;

  /** Replace/update an existing committed widget in-place */
  updateWidget: (spec: WidgetSpec) => void;

  /** Reorder panel widgets by ordered IDs */
  reorderPanelWidgets: (orderedIds: string[]) => void;

  /** Remove a widget (stores in lastRemovedWidget for undo) */
  removeWidget: (id: string) => void;

  /** Clear undo banner */
  clearLastRemoved: () => void;

  /** Count of currently committed widgets */
  count: () => number;

  /** Upsert a single preference profile (called after each decision) */
  setPreference: (profile: PreferenceProfile) => void;

  /** Bulk-set all preference profiles (called on app mount hydration) */
  hydratePreferences: (profiles: PreferenceProfile[]) => void;

  /** Reset a category back to defaults */
  resetPreference: (category: string) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  widgets: {},
  lastRemovedWidget: null,
  sessionStartedAt: new Date().toISOString(),
  preferences: {},

  hydrate: (specs) =>
    set({
      widgets: Object.fromEntries(specs.map((s) => [s.id, s])),
    }),

  addWidget: (spec) =>
    set((state) => ({
      widgets: { ...state.widgets, [spec.id]: spec },
    })),

  updateWidget: (spec) =>
    set((state) => ({
      widgets: { ...state.widgets, [spec.id]: spec },
    })),

  reorderPanelWidgets: (orderedIds) =>
    set((state) => {
      const next = { ...state.widgets };
      orderedIds.forEach((id, idx) => {
        const w = next[id];
        if (w && w.position.placement === "panel") {
          next[id] = { ...w, position: { ...w.position, order: idx } };
        }
      });
      return { widgets: next };
    }),

  removeWidget: (id) =>
    set((state) => {
      const removed = state.widgets[id] ?? null;
      const next = { ...state.widgets };
      delete next[id];
      return { widgets: next, lastRemovedWidget: removed };
    }),

  clearLastRemoved: () => set({ lastRemovedWidget: null }),

  count: () => Object.keys(get().widgets).length,

  setPreference: (profile) =>
    set((state) => ({
      preferences: { ...state.preferences, [profile.category]: profile },
    })),

  hydratePreferences: (profiles) =>
    set({
      preferences: Object.fromEntries(profiles.map((p) => [p.category, p])),
    }),

  resetPreference: (category) =>
    set((state) => {
      const next = { ...state.preferences };
      delete next[category];
      return { preferences: next };
    }),
}));
