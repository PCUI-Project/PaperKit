"use client";

/**
 * useReadingSignals — Passive Reading Behavior Detectors (Paper Figure 3i & §4).
 *
 * Mounted ONCE at the Layout level. Watches reading signals:
 *   1. Repeated re-reading (3+ viewport re-entries within 5 min)
 *   2. Rapid paper switching (4+ switches within 3 min)
 *   3. Citation-dense dwell (dwell on passage with 3+ citations / library overlap)
 *   4. Highlight accumulation (3+ terms highlighted in a section)
 *   5. Sustained session (>30 min reading & >50% scrolled)
 *
 * Candidate signals are routed through Stage 1 `resolveBehavioralIntent`, where
 * the LLM assigns Intent Relevance (r_i) and Behavioral Evidence (r_b), computes
 * c = 0.5*r_i + 0.5*r_b, discards if c < 0.35 or redundant, and independently
 * chooses lightweight nudge vs. full proposal (Paper Section 4).
 */

import { useEffect, useRef } from "react";
import { useDocumentStore } from "@/stores/documentStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { useNudgeStore, type NudgeSignal } from "@/stores/nudgeStore";
import {
  resolveBehavioralIntent,
  type BehavioralSignalInput,
} from "@/app/actions/resolveIntent";
import { generateAndPropose } from "@/lib/generation";
import { paperkitBus } from "@/lib/eventBus";

interface ViewEvent {
  paragraphId: string;
  enteredAt: number;
  exitedAt: number | null;
}

interface DwellRecord {
  startedAt: number;
  accumulated: number;
}

interface PaperSwitch {
  from: string | null;
  to: string;
  timestamp: number;
}

const REREAD_WINDOW_MS = 5 * 60 * 1000;
const SWITCH_WINDOW_MS = 3 * 60 * 1000;
const SESSION_THRESHOLD_MS = 30 * 60 * 1000;
const SCROLL_PAUSE_MS = 3000;
const EVAL_INTERVAL_MS = 5000;
const MAX_AI_ACTIVE = 3;

export function useReadingSignals(): void {
  const viewHistory = useRef<ViewEvent[]>([]);
  const prevVisibleIds = useRef<Set<string>>(new Set());
  const paperSwitches = useRef<PaperSwitch[]>([]);
  const dwellRecords = useRef<Map<string, DwellRecord>>(new Map());
  const sessionStart = useRef<number>(Date.now());
  const lastScrollTime = useRef<number>(Date.now());
  const firedKeys = useRef<Set<string>>(new Set());
  const inFlight = useRef<boolean>(false);

  // Track visible paragraphs (detectors 1 & 3)
  useEffect(() => {
    const unsub = useDocumentStore.subscribe((state, prevState) => {
      if (state.visibleParagraphIds === prevState.visibleParagraphIds) return;
      const now = Date.now();
      const currentSet = new Set<string>(state.visibleParagraphIds);
      const prevSet = prevVisibleIds.current;

      for (const id of currentSet) {
        if (!prevSet.has(id)) {
          viewHistory.current.push({
            paragraphId: id,
            enteredAt: now,
            exitedAt: null,
          });
          const existing = dwellRecords.current.get(id);
          dwellRecords.current.set(id, {
            startedAt: now,
            accumulated: existing?.accumulated ?? 0,
          });
        }
      }

      for (const id of prevSet) {
        if (!currentSet.has(id)) {
          const events = viewHistory.current;
          for (let i = events.length - 1; i >= 0; i--) {
            if (events[i].paragraphId === id && events[i].exitedAt === null) {
              events[i].exitedAt = now;
              break;
            }
          }
          const rec = dwellRecords.current.get(id);
          if (rec && rec.startedAt > 0) {
            dwellRecords.current.set(id, {
              startedAt: -1,
              accumulated: rec.accumulated + (now - rec.startedAt),
            });
          }
        }
      }

      prevVisibleIds.current = currentSet;
      lastScrollTime.current = now;
    });
    return unsub;
  }, []);

  // Track active paper switches (detector 2)
  useEffect(() => {
    const unsub = useDocumentStore.subscribe((state, prevState) => {
      if (state.activePaperId === prevState.activePaperId) return;
      if (state.activePaperId && state.activePaperId !== prevState.activePaperId) {
        paperSwitches.current.push({
          from: prevState.activePaperId,
          to: state.activePaperId,
          timestamp: Date.now(),
        });
        dwellRecords.current.clear();
      }
    });
    return unsub;
  }, []);

  // Main evaluation loop
  useEffect(() => {
    const interval = setInterval(evaluate, EVAL_INTERVAL_MS);
    return () => clearInterval(interval);

    function aiActiveCount(): number {
      const proposals = useProposalStore.getState().proposals;
      const proposalCount = Object.values(proposals).filter(
        (p) => p.spec.provenance.source === "system"
      ).length;
      const nudgeCount = useNudgeStore.getState().nudges.length;
      return nudgeCount + proposalCount;
    }

    function scrollPaused(): boolean {
      return Date.now() - lastScrollTime.current >= SCROLL_PAUSE_MS;
    }

    async function dispatchSignal(
      key: string,
      signal: BehavioralSignalInput,
      nudgeAnchor: { paragraphId: string; page: number }
    ): Promise<void> {
      if (firedKeys.current.has(key) || inFlight.current) return;
      if (aiActiveCount() >= MAX_AI_ACTIVE) return;

      firedKeys.current.add(key);
      inFlight.current = true;

      paperkitBus.emit("signal:detected", {
        detector: signal.detector,
        paperId: signal.activePaperId,
        details: signal.metrics as Record<string, unknown>,
        timestamp: new Date().toISOString(),
      });

      try {
        const result = await resolveBehavioralIntent(signal);

        if (result.action === "discard" || !result.intent) {
          paperkitBus.emit("intent:discarded", {
            reason: result.reason?.includes("redundant")
              ? "redundant"
              : "below_threshold",
            confidence: result.intent?.confidence ?? 0,
            category: signal.detector,
            timestamp: new Date().toISOString(),
          });
          return;
        }

        paperkitBus.emit("intent:resolved", {
          intent: result.intent,
          timestamp: new Date().toISOString(),
        });

        const focusMode = useProposalStore.getState().focusMode;

        if (result.action === "nudge" && !focusMode) {
          const nudge: NudgeSignal = {
            id: `nudge-${key}`,
            paperId: signal.activePaperId,
            paragraphId: nudgeAnchor.paragraphId,
            page: nudgeAnchor.page,
            category: result.intent.category,
            confidence: result.intent.confidence,
            reason: result.intent.trigger_reason,
            intent: result.intent,
          };
          useNudgeStore.getState().addNudge(nudge);
        } else {
          // Full proposal (or focus-queued inside proposalStore if focusMode is active)
          await generateAndPropose(result.intent, {
            activePaperId: signal.activePaperId,
            openPaperIds: signal.openPaperIds,
            visibleSectionId: signal.visibleSectionId,
          });
        }
      } catch (err) {
        console.error("[useReadingSignals] behavioral intent pipeline failed:", err);
      } finally {
        inFlight.current = false;
      }
    }

    function evaluate(): void {
      const metricsState = useMetricsStore.getState();
      // Chat-PDF baseline has no proactive widgets
      if (metricsState.studyModeActive && metricsState.studyCondition === "chat-pdf") {
        return;
      }

      const now = Date.now();
      const docState = useDocumentStore.getState();
      const wsState = useWorkspaceStore.getState();
      const propState = useProposalStore.getState();

      if (!docState.activePaperId || !docState.document) return;
      if (inFlight.current || aiActiveCount() >= MAX_AI_ACTIVE) return;

      const paperId = docState.activePaperId;
      const openPaperIds = Object.keys(docState.openPapers);
      const pendingCategories = Object.values(propState.proposals).map(
        (p) => p.spec.category
      );

      // Prune sliding windows
      viewHistory.current = viewHistory.current.filter(
        (e) => now - e.enteredAt < REREAD_WINDOW_MS
      );
      paperSwitches.current = paperSwitches.current.filter(
        (s) => now - s.timestamp < SWITCH_WINDOW_MS
      );

      if (!scrollPaused()) return;

      // ---- Detector 1: Repeated re-reading ----
      const reentries = computeReentries();
      for (const [paragraphId, count] of reentries) {
        if (count < 3) continue;
        const key = `reread-${paperId}-${paragraphId}`;
        if (firedKeys.current.has(key)) continue;
        const bbox = docState.getBoundingBox(paragraphId);
        void dispatchSignal(
          key,
          {
            detector: "reread",
            activePaperId: paperId,
            openPaperIds,
            visibleSectionId: docState.visibleSectionId,
            paragraphId,
            page: bbox?.page ?? 1,
            metrics: { reentryCount: count },
            pendingProposalCategories: pendingCategories,
          },
          { paragraphId, page: bbox?.page ?? 1 }
        );
        return;
      }

      // ---- Detector 2: Rapid paper switching ----
      const switchCount = paperSwitches.current.length;
      if (switchCount >= 4 && openPaperIds.length >= 2) {
        const key = `rapid-switch-${openPaperIds.slice().sort().join("_")}`;
        if (!firedKeys.current.has(key)) {
          void dispatchSignal(
            key,
            {
              detector: "rapid-switch",
              activePaperId: paperId,
              openPaperIds,
              visibleSectionId: docState.visibleSectionId,
              metrics: { switchCount },
              pendingProposalCategories: pendingCategories,
            },
            { paragraphId: "", page: docState.currentPage }
          );
          return;
        }
      }

      // ---- Detector 3: Citation-dense dwell (Scenario S2) ----
      const allCitations = docState.getCitations();
      for (const [paragraphId, rec] of dwellRecords.current) {
        const totalDwellMs =
          rec.accumulated + (rec.startedAt > 0 ? now - rec.startedAt : 0);
        const paraCitations = allCitations.filter(
          (c) => c.paragraph_id === paragraphId
        );
        if (paraCitations.length < 3) continue;
        const inLibrary = paraCitations.filter((c) => c.in_library).length;
        // Library overlap triggers after 45s dwell; non-overlap after 90s dwell
        const dwellThreshold = inLibrary > 0 ? 45_000 : 90_000;
        if (totalDwellMs < dwellThreshold) continue;

        const key = `citation-dwell-${paperId}-${paragraphId}`;
        if (firedKeys.current.has(key)) continue;
        const bbox = docState.getBoundingBox(paragraphId);
        void dispatchSignal(
          key,
          {
            detector: "citation-dwell",
            activePaperId: paperId,
            openPaperIds,
            visibleSectionId: docState.visibleSectionId,
            paragraphId,
            page: bbox?.page ?? 1,
            metrics: {
              dwellSeconds: Math.round(totalDwellMs / 1000),
              citationCount: paraCitations.length,
              libraryOverlapCount: inLibrary,
            },
            pendingProposalCategories: pendingCategories,
          },
          { paragraphId, page: bbox?.page ?? 1 }
        );
        return;
      }

      // ---- Detector 4: Highlight accumulation ----
      const highlightEvents = docState.highlightEvents.filter(
        (e) => e.paperId === paperId
      );
      const bySectionTerms = new Map<string, Set<string>>();
      for (const ev of highlightEvents) {
        if (!bySectionTerms.has(ev.sectionId)) {
          bySectionTerms.set(ev.sectionId, new Set());
        }
        bySectionTerms.get(ev.sectionId)!.add(ev.text.toLowerCase().trim());
      }
      for (const [sectionId, terms] of bySectionTerms) {
        if (terms.size < 3) continue;
        const key = `highlight-${paperId}-${sectionId}`;
        if (firedKeys.current.has(key)) continue;
        const section = docState.getSections().find((s) => s.id === sectionId);
        const firstParaId = section?.paragraph_ids[0] ?? "";
        const bbox = docState.getBoundingBox(firstParaId);
        void dispatchSignal(
          key,
          {
            detector: "highlight-accumulation",
            activePaperId: paperId,
            openPaperIds,
            visibleSectionId: sectionId,
            paragraphId: firstParaId,
            page: bbox?.page ?? docState.currentPage,
            metrics: { highlightedTerms: Array.from(terms) },
            pendingProposalCategories: pendingCategories,
          },
          { paragraphId: firstParaId, page: bbox?.page ?? docState.currentPage }
        );
        return;
      }

      // ---- Detector 5: Sustained session (Scenario S4) ----
      const sessionMs = now - sessionStart.current;
      const hasProgress = Object.values(wsState.widgets).some(
        (w) => w.category === "timer-progress" && w.anchor.paper_id === paperId
      );
      const sustainedKey = `sustained-session-${paperId}`;
      if (
        !hasProgress &&
        sessionMs > SESSION_THRESHOLD_MS &&
        docState.scrollFraction > 0.5 &&
        !firedKeys.current.has(sustainedKey)
      ) {
        void dispatchSignal(
          sustainedKey,
          {
            detector: "sustained-session",
            activePaperId: paperId,
            openPaperIds,
            visibleSectionId: docState.visibleSectionId,
            metrics: {
              sessionMinutes: Math.round(sessionMs / 60_000),
              scrollFraction: docState.scrollFraction,
            },
            pendingProposalCategories: pendingCategories,
          },
          { paragraphId: "", page: docState.currentPage }
        );
      }
    }

    function computeReentries(): Map<string, number> {
      const counts = new Map<string, number>();
      const byParagraph = new Map<string, ViewEvent[]>();
      for (const ev of viewHistory.current) {
        if (!byParagraph.has(ev.paragraphId)) byParagraph.set(ev.paragraphId, []);
        byParagraph.get(ev.paragraphId)!.push(ev);
      }
      for (const [paragraphId, events] of byParagraph) {
        const sorted = events.slice().sort((a, b) => a.enteredAt - b.enteredAt);
        let count = 0;
        let hadExit = false;
        for (const ev of sorted) {
          if (count === 0) {
            count = 1;
          } else if (hadExit) {
            count++;
            hadExit = false;
          }
          if (ev.exitedAt !== null) hadExit = true;
        }
        if (count > 0) counts.set(paragraphId, count);
      }
      return counts;
    }
  }, []);
}

/** Trigger full proposal generation when a user clicks a lightweight nudge dot. */
export async function triggerNudgeProposal(nudge: NudgeSignal): Promise<void> {
  useNudgeStore.getState().removeNudge(nudge.id);
  const docState = useDocumentStore.getState();
  await generateAndPropose(nudge.intent, {
    activePaperId: nudge.paperId,
    openPaperIds: Object.keys(docState.openPapers),
    visibleSectionId: docState.visibleSectionId,
  });
}
