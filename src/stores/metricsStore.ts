import { create } from "zustand";

export type StudyCondition = "paperkit" | "auto-genui" | "chat-pdf";

interface MetricsState {
  /** Unique paper IDs opened in this session */
  papersOpenedIds: string[];
  /** Total widget generation requests triggered by the user */
  widgetsRequested: number;
  /** AI-initiated proposals that were actually surfaced (not queued) */
  proactiveProposalsShown: number;
  /** Number of times focus mode was activated */
  focusModeActivations: number;
  /** Study mode (Paper Section 5.2) */
  studyModeActive: boolean;
  studyCondition: StudyCondition;
  participantId: string | null;

  trackPaperOpened: (id: string) => void;
  trackWidgetRequested: () => void;
  trackProactiveProposal: () => void;
  trackFocusModeActivation: () => void;
  setStudyMode: (active: boolean) => void;
  setStudyCondition: (condition: StudyCondition) => void;
  setParticipantId: (id: string | null) => void;
}

export const useMetricsStore = create<MetricsState>((set) => ({
  papersOpenedIds: [],
  widgetsRequested: 0,
  proactiveProposalsShown: 0,
  focusModeActivations: 0,
  studyModeActive: false,
  studyCondition: "paperkit",
  participantId: null,

  trackPaperOpened: (id) =>
    set((state) => {
      if (state.papersOpenedIds.includes(id)) return state;
      return { papersOpenedIds: [...state.papersOpenedIds, id] };
    }),

  trackWidgetRequested: () =>
    set((state) => ({ widgetsRequested: state.widgetsRequested + 1 })),

  trackProactiveProposal: () =>
    set((state) => ({
      proactiveProposalsShown: state.proactiveProposalsShown + 1,
    })),

  trackFocusModeActivation: () =>
    set((state) => ({
      focusModeActivations: state.focusModeActivations + 1,
    })),

  setStudyMode: (active) =>
    set((state) => ({
      studyModeActive: active,
      studyCondition: active ? state.studyCondition : "paperkit",
    })),
  setStudyCondition: (condition) => set({ studyCondition: condition }),
  setParticipantId: (id) => set({ participantId: id }),
}));
