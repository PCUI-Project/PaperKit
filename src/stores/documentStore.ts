import { create } from "zustand";
import {
  DocumentStructure,
  Section,
  Paragraph,
  Citation,
  Figure,
  Term,
  BoundingBox,
} from "@/schemas/document";
import { getDocument } from "@/app/actions/getDocument";
import { paperkitBus } from "@/lib/eventBus";

export interface HighlightEvent {
  paragraphId: string;
  sectionId: string;
  text: string;
  timestamp: number;
  paperId: string;
}

export interface ScrollRequest {
  paperId: string;
  page?: number;
  sectionId?: string;
  paragraphId?: string;
  nonce: number;
}

interface PerPaperReadingState {
  scrollPosition: number;
  scrollFraction: number;
  currentPage: number;
  maxPageReached: number;
  numPages: number;
  visibleSectionId: string | null;
  visibleParagraphIds: string[];
  visitedSectionIds: string[];
}

interface DocumentState {
  // Multi-paper support
  openPapers: Record<string, DocumentStructure>;
  perPaperState: Record<string, PerPaperReadingState>;

  // Active document (derived from openPapers[activePaperId])
  activePaperId: string | null;
  document: DocumentStructure | null;

  // Split view
  splitPaperId: string | null;

  // Active paper reading state (mirrors perPaperState[activePaperId])
  scrollPosition: number;
  scrollFraction: number;
  currentPage: number;
  maxPageReached: number;
  numPages: number;
  visibleSectionId: string | null;
  visibleParagraphIds: string[];
  visitedSectionIds: string[];
  highlightEvents: HighlightEvent[];

  // Cross-component scroll jump target
  scrollRequest: ScrollRequest | null;

  // Actions
  openPaper: (paperId: string) => Promise<void>;
  switchPaper: (paperId: string) => void;
  closePaper: (paperId: string) => void;
  setSplitPaper: (paperId: string | null) => void;
  setScrollPosition: (position: number, fraction?: number) => void;
  setPageMetrics: (currentPage: number, numPages: number) => void;
  setVisibleSection: (sectionId: string | null) => void;
  setVisibleParagraphIds: (ids: string[]) => void;
  addHighlightEvent: (event: HighlightEvent) => void;
  requestScrollTo: (target: {
    paperId?: string;
    page?: number;
    sectionId?: string;
    paragraphId?: string;
  }) => void;

  // Query methods
  getSections: (paperId?: string) => Section[];
  getCitations: (paragraphId?: string) => Citation[];
  getTerms: (paragraphId?: string) => Term[];
  getParagraph: (paragraphId: string) => Paragraph | null;
  getBoundingBox: (paragraphId: string) => BoundingBox | null;
  getFigures: (paperId?: string) => Figure[];
  getSectionByParagraph: (paragraphId: string) => Section | null;
}

const DEFAULT_PER_PAPER_STATE: PerPaperReadingState = {
  scrollPosition: 0,
  scrollFraction: 0,
  currentPage: 1,
  maxPageReached: 1,
  numPages: 1,
  visibleSectionId: null,
  visibleParagraphIds: [],
  visitedSectionIds: [],
};

export const useDocumentStore = create<DocumentState>((set, get) => ({
  openPapers: {},
  perPaperState: {},
  activePaperId: null,
  document: null,
  splitPaperId: null,
  scrollPosition: 0,
  scrollFraction: 0,
  currentPage: 1,
  maxPageReached: 1,
  numPages: 1,
  visibleSectionId: null,
  visibleParagraphIds: [],
  visitedSectionIds: [],
  highlightEvents: [],
  scrollRequest: null,

  openPaper: async (paperId: string) => {
    const state = get();

    // If already loaded, just switch to it
    if (state.openPapers[paperId]) {
      get().switchPaper(paperId);
      return;
    }

    const doc = await getDocument(paperId);
    if (!doc) throw new Error(`Paper not found: ${paperId}`);

    const savedState = state.activePaperId
      ? {
          ...state.perPaperState,
          [state.activePaperId]: {
            scrollPosition: state.scrollPosition,
            scrollFraction: state.scrollFraction,
            currentPage: state.currentPage,
            maxPageReached: state.maxPageReached,
            numPages: state.numPages,
            visibleSectionId: state.visibleSectionId,
            visibleParagraphIds: state.visibleParagraphIds,
            visitedSectionIds: state.visitedSectionIds,
          },
        }
      : state.perPaperState;

    const firstSectionId = doc.sections[0]?.id ?? null;
    const initialState: PerPaperReadingState = {
      ...DEFAULT_PER_PAPER_STATE,
      visibleSectionId: firstSectionId,
      visitedSectionIds: firstSectionId ? [firstSectionId] : [],
    };

    set({
      openPapers: { ...state.openPapers, [paperId]: doc },
      perPaperState: { ...savedState, [paperId]: initialState },
      activePaperId: paperId,
      document: doc,
      scrollPosition: initialState.scrollPosition,
      scrollFraction: initialState.scrollFraction,
      currentPage: initialState.currentPage,
      maxPageReached: initialState.maxPageReached,
      numPages: initialState.numPages,
      visibleSectionId: initialState.visibleSectionId,
      visibleParagraphIds: initialState.visibleParagraphIds,
      visitedSectionIds: initialState.visitedSectionIds,
    });
  },

  switchPaper: (paperId: string) => {
    const state = get();
    const doc = state.openPapers[paperId];
    if (!doc || state.activePaperId === paperId) return;

    const updatedPerPaperState = state.activePaperId
      ? {
          ...state.perPaperState,
          [state.activePaperId]: {
            scrollPosition: state.scrollPosition,
            scrollFraction: state.scrollFraction,
            currentPage: state.currentPage,
            maxPageReached: state.maxPageReached,
            numPages: state.numPages,
            visibleSectionId: state.visibleSectionId,
            visibleParagraphIds: state.visibleParagraphIds,
            visitedSectionIds: state.visitedSectionIds,
          },
        }
      : state.perPaperState;

    const restored = updatedPerPaperState[paperId] ?? DEFAULT_PER_PAPER_STATE;

    set({
      perPaperState: updatedPerPaperState,
      activePaperId: paperId,
      document: doc,
      scrollPosition: restored.scrollPosition,
      scrollFraction: restored.scrollFraction,
      currentPage: restored.currentPage,
      maxPageReached: restored.maxPageReached,
      numPages: restored.numPages,
      visibleSectionId: restored.visibleSectionId,
      visibleParagraphIds: restored.visibleParagraphIds,
      visitedSectionIds: restored.visitedSectionIds,
    });
  },

  closePaper: (paperId: string) => {
    const { openPapers, activePaperId, perPaperState, splitPaperId } = get();
    const remaining = { ...openPapers };
    delete remaining[paperId];
    const remainingState = { ...perPaperState };
    delete remainingState[paperId];

    const remainingIds = Object.keys(remaining);
    const newActivePaperId =
      activePaperId === paperId ? (remainingIds[0] ?? null) : activePaperId;
    const newDoc = newActivePaperId ? (remaining[newActivePaperId] ?? null) : null;
    const newSplit = splitPaperId === paperId ? null : splitPaperId;
    const restored = newActivePaperId
      ? (remainingState[newActivePaperId] ?? DEFAULT_PER_PAPER_STATE)
      : DEFAULT_PER_PAPER_STATE;

    set({
      openPapers: remaining,
      perPaperState: remainingState,
      activePaperId: newActivePaperId,
      document: newDoc,
      splitPaperId: newSplit,
      scrollPosition: restored.scrollPosition,
      scrollFraction: restored.scrollFraction,
      currentPage: restored.currentPage,
      maxPageReached: restored.maxPageReached,
      numPages: restored.numPages,
      visibleSectionId: restored.visibleSectionId,
      visibleParagraphIds: restored.visibleParagraphIds,
      visitedSectionIds: restored.visitedSectionIds,
    });
  },

  setSplitPaper: (paperId: string | null) => set({ splitPaperId: paperId }),

  setScrollPosition: (position: number, fraction?: number) => {
    const { activePaperId, perPaperState, scrollFraction } = get();
    const nextFraction = fraction ?? scrollFraction;
    set({
      scrollPosition: position,
      scrollFraction: nextFraction,
      ...(activePaperId
        ? {
            perPaperState: {
              ...perPaperState,
              [activePaperId]: {
                ...(perPaperState[activePaperId] ?? DEFAULT_PER_PAPER_STATE),
                scrollPosition: position,
                scrollFraction: nextFraction,
              },
            },
          }
        : {}),
    });
  },

  setPageMetrics: (currentPage: number, numPages: number) => {
    const { activePaperId, perPaperState, maxPageReached } = get();
    const nextMax = Math.max(maxPageReached, currentPage);
    set({
      currentPage,
      numPages: Math.max(1, numPages),
      maxPageReached: nextMax,
      ...(activePaperId
        ? {
            perPaperState: {
              ...perPaperState,
              [activePaperId]: {
                ...(perPaperState[activePaperId] ?? DEFAULT_PER_PAPER_STATE),
                currentPage,
                numPages: Math.max(1, numPages),
                maxPageReached: nextMax,
              },
            },
          }
        : {}),
    });
  },

  setVisibleSection: (sectionId: string | null) => {
    const { activePaperId, perPaperState, visitedSectionIds } = get();
    const nextVisited =
      sectionId && !visitedSectionIds.includes(sectionId)
        ? [...visitedSectionIds, sectionId]
        : visitedSectionIds;
    set({
      visibleSectionId: sectionId,
      visitedSectionIds: nextVisited,
      ...(activePaperId
        ? {
            perPaperState: {
              ...perPaperState,
              [activePaperId]: {
                ...(perPaperState[activePaperId] ?? DEFAULT_PER_PAPER_STATE),
                visibleSectionId: sectionId,
                visitedSectionIds: nextVisited,
              },
            },
          }
        : {}),
    });
  },

  setVisibleParagraphIds: (ids: string[]) => {
    const { activePaperId, perPaperState } = get();
    set({
      visibleParagraphIds: ids,
      ...(activePaperId
        ? {
            perPaperState: {
              ...perPaperState,
              [activePaperId]: {
                ...(perPaperState[activePaperId] ?? DEFAULT_PER_PAPER_STATE),
                visibleParagraphIds: ids,
              },
            },
          }
        : {}),
    });
  },

  addHighlightEvent: (event: HighlightEvent) =>
    set((state) => ({ highlightEvents: [...state.highlightEvents, event] })),

  requestScrollTo: (target) => {
    const paperId = target.paperId ?? get().activePaperId;
    if (!paperId) return;
    const req: ScrollRequest = {
      paperId,
      page: target.page,
      sectionId: target.sectionId,
      paragraphId: target.paragraphId,
      nonce: Date.now() + Math.random(),
    };
    set({ scrollRequest: req });
    paperkitBus.emit("pdf:scrollTo", {
      paperId,
      page: target.page,
      sectionId: target.sectionId,
      paragraphId: target.paragraphId,
    });
  },

  getSections: (paperId?: string) => {
    const { document, openPapers, activePaperId } = get();
    if (paperId && paperId !== activePaperId) {
      return openPapers[paperId]?.sections ?? [];
    }
    return document?.sections ?? [];
  },

  getCitations: (paragraphId?: string) => {
    const { document } = get();
    if (!document) return [];
    if (paragraphId) {
      return document.citations.filter((c) => c.paragraph_id === paragraphId);
    }
    return document.citations;
  },

  getTerms: (paragraphId?: string) => {
    const { document } = get();
    if (!document) return [];
    if (paragraphId) {
      return document.terms.filter((t) => t.paragraph_id === paragraphId);
    }
    return document.terms;
  },

  getParagraph: (paragraphId: string) => {
    const { document } = get();
    return document?.paragraphs.find((p) => p.id === paragraphId) ?? null;
  },

  getBoundingBox: (paragraphId: string) => {
    const { document } = get();
    const para = document?.paragraphs.find((p) => p.id === paragraphId);
    return para?.bbox ?? null;
  },

  getFigures: (paperId?: string) => {
    const { document, openPapers, activePaperId } = get();
    if (paperId && paperId !== activePaperId) {
      return openPapers[paperId]?.figures ?? [];
    }
    return document?.figures ?? [];
  },

  getSectionByParagraph: (paragraphId: string) => {
    const { document } = get();
    if (!document) return null;
    return (
      document.sections.find((s) => s.paragraph_ids.includes(paragraphId)) ?? null
    );
  },
}));
