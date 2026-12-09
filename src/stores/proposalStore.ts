import { create } from "zustand";
import type { WidgetSpec } from "@/schemas/widget";
import { useMetricsStore } from "@/stores/metricsStore";

export interface Proposal {
  spec: WidgetSpec;
  /** ISO timestamp when this proposal was surfaced */
  surfaced_at: string;
  /** true while regeneration (refine) is in flight */
  is_regenerating: boolean;
}

/** A proposal set groups multiple specs from a single multi-widget request */
export interface ProposalSet {
  id: string;
  label: string;
  /** Ordered widget ids belonging to this set */
  ids: string[];
}

export interface RecentRejection {
  widgetId: string;
  category: string;
  timestamp: number;
}

export interface GenerationProgress {
  label: string;
  sources: string[];
  stage: string;
}

interface ProposalState {
  /** Map from widget id -> active ghost proposal */
  proposals: Record<string, Proposal>;

  /** Proposals explicitly deferred by the user for later review (Paper Section 7.4) */
  deferredProposals: WidgetSpec[];

  /** Currently keyboard-focused proposal ID for accessible review (Paper Section 7.5) */
  focusedProposalId: string | null;

  /** Proposals held in attentional queue when >=3 active (max 3 shown at once) */
  attentionalQueue: WidgetSpec[];

  /** Focus mode — when true, AI-initiated (source=system) proposals are queued */
  focusMode: boolean;
  /** Proposals queued while focus mode is active */
  focusQueue: WidgetSpec[];

  /** Proposal sets for multi-widget requests */
  proposalSets: Record<string, ProposalSet>;

  /** Non-blocking post-reject reason prompt (Paper Section 6.2) */
  recentRejection: RecentRejection | null;

  /** True while a generateWidget call is in-flight (drives loading skeleton) */
  isGenerating: boolean;
  /** Progressive resolution status for data-intensive / multi-paper proposals (Appendix A.5) */
  generationProgress: GenerationProgress | null;

  // --- Actions ---

  addProposal: (spec: WidgetSpec) => void;
  removeProposal: (id: string) => void;
  deferProposal: (id: string) => void;
  restoreDeferred: (id: string) => void;
  restoreAllDeferred: () => void;
  dismissDeferred: (id: string) => void;
  setFocusedProposalId: (id: string | null) => void;
  cycleFocusedProposal: (dir: 1 | -1) => void;
  setRegenerating: (id: string, regenerating: boolean) => void;
  replaceProposal: (spec: WidgetSpec) => void;

  dequeueAttentional: () => void;

  setFocusMode: (on: boolean) => void;
  dequeueFocusAll: () => WidgetSpec[];

  addProposalSet: (set: ProposalSet) => void;
  removeProposalSet: (setId: string) => void;

  setRecentRejection: (rej: RecentRejection | null) => void;

  setIsGenerating: (v: boolean) => void;
  setGenerationProgress: (progress: GenerationProgress | null) => void;
}

const MAX_ACTIVE_PROPOSALS = 3;

export const useProposalStore = create<ProposalState>((set, get) => ({
  proposals: {},
  deferredProposals: [],
  focusedProposalId: null,
  attentionalQueue: [],
  focusMode: false,
  focusQueue: [],
  proposalSets: {},
  recentRejection: null,
  isGenerating: false,
  generationProgress: null,

  addProposal: (spec) =>
    set((state) => {
      // Focus mode: queue AI-initiated proposals instead of surfacing them
      if (state.focusMode && spec.provenance.source === "system") {
        return { focusQueue: [...state.focusQueue, spec] };
      }

      // Attentional conflict: queue AI proposals if already 3+ active proposals
      const activeCount = Object.keys(state.proposals).length;
      if (activeCount >= MAX_ACTIVE_PROPOSALS && spec.provenance.source === "system") {
        return { attentionalQueue: [...state.attentionalQueue, spec] };
      }

      if (spec.provenance.source === "system") {
        useMetricsStore.getState().trackProactiveProposal();
      }

      return {
        proposals: {
          ...state.proposals,
          [spec.id]: {
            spec,
            surfaced_at: new Date().toISOString(),
            is_regenerating: false,
          },
        },
        focusedProposalId: spec.id,
      };
    }),

  removeProposal: (id) =>
    set((state) => {
      const next = { ...state.proposals };
      delete next[id];

      const nextSets = { ...state.proposalSets };
      for (const [sid, ps] of Object.entries(nextSets)) {
        const remainingIds = ps.ids.filter((pid) => pid !== id && Boolean(next[pid]));
        if (remainingIds.length === 0) {
          delete nextSets[sid];
        } else {
          nextSets[sid] = { ...ps, ids: remainingIds };
        }
      }

      let attentionalQueue = state.attentionalQueue;
      if (attentionalQueue.length > 0 && Object.keys(next).length < MAX_ACTIVE_PROPOSALS) {
        const [nextSpec, ...rest] = attentionalQueue;
        attentionalQueue = rest;
        next[nextSpec.id] = {
          spec: nextSpec,
          surfaced_at: new Date().toISOString(),
          is_regenerating: false,
        };
      }

      const remainingKeys = Object.keys(next);
      const nextFocused =
        state.focusedProposalId === id
          ? (remainingKeys[remainingKeys.length - 1] ?? null)
          : state.focusedProposalId;

      return {
        proposals: next,
        proposalSets: nextSets,
        attentionalQueue,
        focusedProposalId: nextFocused,
      };
    }),

  deferProposal: (id) =>
    set((state) => {
      const target = state.proposals[id];
      if (!target) return state;
      const next = { ...state.proposals };
      delete next[id];
      const remainingKeys = Object.keys(next);
      return {
        proposals: next,
        deferredProposals: [target.spec, ...state.deferredProposals],
        focusedProposalId:
          state.focusedProposalId === id
            ? (remainingKeys[remainingKeys.length - 1] ?? null)
            : state.focusedProposalId,
      };
    }),

  restoreDeferred: (id) =>
    set((state) => {
      const spec = state.deferredProposals.find((s) => s.id === id);
      if (!spec) return state;
      return {
        deferredProposals: state.deferredProposals.filter((s) => s.id !== id),
        proposals: {
          ...state.proposals,
          [spec.id]: {
            spec,
            surfaced_at: new Date().toISOString(),
            is_regenerating: false,
          },
        },
        focusedProposalId: spec.id,
      };
    }),

  restoreAllDeferred: () =>
    set((state) => {
      if (state.deferredProposals.length === 0) return state;
      const nextProposals = { ...state.proposals };
      let lastId = state.focusedProposalId;
      for (const spec of state.deferredProposals) {
        nextProposals[spec.id] = {
          spec,
          surfaced_at: new Date().toISOString(),
          is_regenerating: false,
        };
        lastId = spec.id;
      }
      return {
        deferredProposals: [],
        proposals: nextProposals,
        focusedProposalId: lastId,
      };
    }),

  dismissDeferred: (id) =>
    set((state) => ({
      deferredProposals: state.deferredProposals.filter((s) => s.id !== id),
    })),

  setFocusedProposalId: (id) => set({ focusedProposalId: id }),

  cycleFocusedProposal: (dir) =>
    set((state) => {
      const ids = Object.keys(state.proposals);
      if (ids.length === 0) return { focusedProposalId: null };
      const idx = state.focusedProposalId ? ids.indexOf(state.focusedProposalId) : -1;
      const nextIdx =
        idx === -1
          ? 0
          : (idx + dir + ids.length) % ids.length;
      return { focusedProposalId: ids[nextIdx] };
    }),

  setRegenerating: (id, regenerating) =>
    set((state) => {
      const proposal = state.proposals[id];
      if (!proposal) return state;
      return {
        proposals: {
          ...state.proposals,
          [id]: { ...proposal, is_regenerating: regenerating },
        },
      };
    }),

  replaceProposal: (spec) =>
    set((state) => {
      const existing = state.proposals[spec.id];
      return {
        proposals: {
          ...state.proposals,
          [spec.id]: {
            spec,
            surfaced_at: existing?.surfaced_at ?? new Date().toISOString(),
            is_regenerating: false,
          },
        },
      };
    }),

  dequeueAttentional: () => {
    const { attentionalQueue } = get();
    if (attentionalQueue.length === 0) return;
    const [nextSpec, ...rest] = attentionalQueue;
    set((state) => ({
      proposals: {
        ...state.proposals,
        [nextSpec.id]: {
          spec: nextSpec,
          surfaced_at: new Date().toISOString(),
          is_regenerating: false,
        },
      },
      attentionalQueue: rest,
      focusedProposalId: nextSpec.id,
    }));
  },

  setFocusMode: (on) =>
    set((state) => {
      if (on) return { focusMode: true };
      const released = state.focusQueue;
      const newProposals = { ...state.proposals };
      const overflow: WidgetSpec[] = [...state.attentionalQueue];

      released.forEach((spec) => {
        if (Object.keys(newProposals).length < MAX_ACTIVE_PROPOSALS) {
          useMetricsStore.getState().trackProactiveProposal();
          newProposals[spec.id] = {
            spec,
            surfaced_at: new Date().toISOString(),
            is_regenerating: false,
          };
        } else {
          overflow.push(spec);
        }
      });

      return {
        focusMode: false,
        focusQueue: [],
        proposals: newProposals,
        attentionalQueue: overflow,
      };
    }),

  dequeueFocusAll: () => {
    const queue = get().focusQueue;
    set({ focusQueue: [] });
    return queue;
  },

  addProposalSet: (setData) =>
    set((state) => ({
      proposalSets: { ...state.proposalSets, [setData.id]: setData },
    })),

  removeProposalSet: (setId) =>
    set((state) => {
      const next = { ...state.proposalSets };
      delete next[setId];
      return { proposalSets: next };
    }),

  setRecentRejection: (rej) => set({ recentRejection: rej }),

  setIsGenerating: (v) => set({ isGenerating: v }),
  setGenerationProgress: (generationProgress) => set({ generationProgress }),
}));
