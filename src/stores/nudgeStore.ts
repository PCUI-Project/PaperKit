import { create } from "zustand";
import type { IntentSpec, WidgetCategory } from "@/schemas/intent";

export interface NudgeSignal {
  id: string;
  paperId: string;
  paragraphId: string;
  page: number;
  category: WidgetCategory;
  confidence: number;
  reason?: string;
  intent: IntentSpec;
}

interface NudgeState {
  nudges: NudgeSignal[];
  addNudge: (nudge: NudgeSignal) => void;
  removeNudge: (id: string) => void;
  clearForPaper: (paperId: string) => void;
}

export const useNudgeStore = create<NudgeState>((set) => ({
  nudges: [],

  addNudge: (nudge) =>
    set((state) => {
      if (state.nudges.some((n) => n.id === nudge.id)) return state;
      return { nudges: [...state.nudges, nudge] };
    }),

  removeNudge: (id) =>
    set((state) => ({
      nudges: state.nudges.filter((n) => n.id !== id),
    })),

  clearForPaper: (paperId) =>
    set((state) => ({
      nudges: state.nudges.filter((n) => n.paperId !== paperId),
    })),
}));
