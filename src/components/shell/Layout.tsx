"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useDocumentStore } from "@/stores/documentStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { useReadingSignals } from "@/hooks/useReadingSignals";
import { useProposalTimeout } from "@/hooks/useProposalTimeout";
import { useProposalKeyboard } from "@/hooks/useProposalKeyboard";
import { InputBar } from "@/components/shell/InputBar";
import { WidgetPanel } from "@/components/shell/WidgetPanel";
import { ChatPdfPanel } from "@/components/shell/ChatPdfPanel";
import { MarginNoteColumn } from "@/components/widgets/margin/MarginNoteColumn";
import { ProposalWrapper } from "@/components/proposal/ProposalWrapper";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import { getCommittedWidgets } from "@/app/actions/commitWidget";
import { getPreferences } from "@/app/actions/getPreferences";
import { exportData } from "@/app/actions/exportData";
import * as decision from "@/lib/decision";
import type { SessionMetrics } from "@/lib/metrics";
import type { PaperListItem } from "@/app/actions/getDocument";
import type { WidgetSpec } from "@/schemas/widget";
import { SidebarProvider } from "@/components/ui/sidebar";
import { LibrarySidebar } from "@/components/shell/LibrarySidebar";
import { PdfTabs } from "@/components/pdf/PdfTabs";
import { SplitView } from "@/components/pdf/SplitView";
import { PdfViewerClient } from "@/components/pdf/PdfViewerClient";

interface LayoutProps {
  papers: PaperListItem[];
}

export function Layout({ papers }: LayoutProps) {
  const [isExporting, startExport] = useTransition();

  const [openTabIds, setOpenTabIds] = useState<string[]>(
    papers[0] ? [papers[0].id] : []
  );

  const openPaper = useDocumentStore((s) => s.openPaper);
  const switchPaper = useDocumentStore((s) => s.switchPaper);
  const closePaper = useDocumentStore((s) => s.closePaper);
  const setSplitPaper = useDocumentStore((s) => s.setSplitPaper);
  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const splitPaperId = useDocumentStore((s) => s.splitPaperId);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const scrollPosition = useDocumentStore((s) => s.scrollPosition);

  const hydrate = useWorkspaceStore((s) => s.hydrate);
  const hydratePreferences = useWorkspaceStore((s) => s.hydratePreferences);
  const sessionStartedAt = useWorkspaceStore((s) => s.sessionStartedAt);
  const committedWidgets = useWorkspaceStore((s) => s.widgets);
  const committedWidgetCount = useWorkspaceStore((s) => s.count);

  const proposals = useProposalStore((s) => s.proposals);

  const studyModeActive = useMetricsStore((s) => s.studyModeActive);
  const studyCondition = useMetricsStore((s) => s.studyCondition);
  const trackPaperOpened = useMetricsStore((s) => s.trackPaperOpened);

  // Mount behavioral signals, 300s AI proposal expiry, and accessible keyboard navigation ONCE
  useReadingSignals();
  useProposalTimeout();
  useProposalKeyboard();

  const paperMap = Object.fromEntries(papers.map((p) => [p.id, p]));

  // Keep openTabIds synced if a widget (e.g., Citation Context Panel) opens a paper
  useEffect(() => {
    if (activePaperId) {
      setOpenTabIds((prev) =>
        prev.includes(activePaperId) ? prev : [...prev, activePaperId]
      );
      trackPaperOpened(activePaperId);
    }
  }, [activePaperId, trackPaperOpened]);

  // Load first paper and hydrate active committed widgets & preferences on mount
  useEffect(() => {
    if (papers[0]) openPaper(papers[0].id);

    getCommittedWidgets()
      .then(hydrate)
      .catch((err) => {
        console.error("[Layout] Failed to hydrate committed widgets:", err);
      });

    getPreferences()
      .then(hydratePreferences)
      .catch((err) => {
        console.error("[Layout] Failed to hydrate preferences:", err);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectPaper = useCallback(
    (paperId: string) => {
      setOpenTabIds((prev) =>
        prev.includes(paperId) ? prev : [...prev, paperId]
      );
      openPaper(paperId);
      trackPaperOpened(paperId);
    },
    [openPaper, trackPaperOpened]
  );

  const handleSwitchTab = useCallback(
    (paperId: string) => {
      switchPaper(paperId);
    },
    [switchPaper]
  );

  const handleCloseTab = useCallback(
    (paperId: string) => {
      setOpenTabIds((prev) => prev.filter((id) => id !== paperId));
      closePaper(paperId);
    },
    [closePaper]
  );

  const handleToggleSplit = useCallback(() => {
    if (splitPaperId) {
      setSplitPaper(null);
    } else {
      const other = openTabIds.find((id) => id !== activePaperId);
      if (other) setSplitPaper(other);
    }
  }, [splitPaperId, setSplitPaper, openTabIds, activePaperId]);

  const handleExport = useCallback(() => {
    startExport(async () => {
      try {
        const metricsState = useMetricsStore.getState();
        const now = new Date();
        const sessionDuration = Math.round(
          (now.getTime() - new Date(sessionStartedAt).getTime()) / 1000
        );
        const session: SessionMetrics = {
          session_start: sessionStartedAt,
          session_duration_seconds: sessionDuration,
          papers_opened: metricsState.papersOpenedIds.length,
          widgets_requested: metricsState.widgetsRequested,
          widgets_committed: committedWidgetCount(),
          proactive_proposals_shown: metricsState.proactiveProposalsShown,
          focus_mode_activations: metricsState.focusModeActivations,
          participant_id: metricsState.participantId,
          study_mode_active: metricsState.studyModeActive,
          study_condition: metricsState.studyCondition,
        };
        const data = await exportData(session);
        const filename =
          metricsState.studyModeActive && metricsState.participantId
            ? `paperkit-${metricsState.participantId}-${now.toISOString().slice(0, 10)}.json`
            : `paperkit-export-${now.toISOString().slice(0, 10)}.json`;
        const blob = new Blob([JSON.stringify(data, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        console.error("[Layout] Export failed:", err);
      }
    });
  }, [sessionStartedAt, committedWidgetCount]);

  // Scenario S3: Layout-affecting margin column (proposed OR committed)
  const marginProposal = useMemo(
    () =>
      Object.values(proposals).find((p) => p.spec.position.placement === "margin") ??
      null,
    [proposals]
  );

  const committedMarginWidget = useMemo(
    () =>
      Object.values(committedWidgets).find(
        (w) => w.position.placement === "margin"
      ) ?? null,
    [committedWidgets]
  );

  const decisionContext = useMemo(
    () => ({
      activePaperId: activePaperId ?? "",
      visibleSectionId,
      scrollPosition,
    }),
    [activePaperId, visibleSectionId, scrollPosition]
  );

  const handleAcceptMargin = useCallback(
    async (spec: WidgetSpec) => {
      const surfacedAt =
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString();
      await decision.accept(spec, surfacedAt, decisionContext);
    },
    [proposals, decisionContext]
  );

  const handleRejectMargin = useCallback(
    (id: string) => {
      const p = proposals[id];
      if (!p) return;
      decision.reject(p.spec, p.surfaced_at, decisionContext);
    },
    [proposals, decisionContext]
  );

  const handleRefineMargin = useCallback(
    async (spec: WidgetSpec, refinementText: string) => {
      const surfacedAt =
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString();
      await decision.refine(spec, surfacedAt, refinementText, decisionContext);
    },
    [proposals, decisionContext]
  );

  const activePdfUrl = activePaperId
    ? (paperMap[activePaperId]?.pdfUrl ?? `/papers/${activePaperId}.pdf`)
    : null;

  const isChatPdfMode = studyModeActive && studyCondition === "chat-pdf";
  const isAutoGenMode = studyModeActive && studyCondition === "auto-genui";

  const activeMarginSpec = marginProposal?.spec ?? committedMarginWidget;
  const activeMarginConfig =
    activeMarginSpec?.components[0]?.config.type === "margin-notes"
      ? activeMarginSpec.components[0].config
      : null;

  const pendingProposalCount = Object.keys(proposals).length;

  return (
    <SidebarProvider defaultOpen={false} className="h-screen min-h-0!">
      {/* Screen-reader live region announcing proposal state (Paper Section 7.5) */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {pendingProposalCount > 0
          ? `${pendingProposalCount} pending widget proposal${pendingProposalCount > 1 ? "s" : ""}. Press A to accept, X to dismiss, or D to defer.`
          : ""}
      </div>
      <LibrarySidebar
        papers={papers}
        activePaperId={activePaperId}
        onSelectPaper={handleSelectPaper}
        onExport={handleExport}
        isExporting={isExporting}
      />

      <main className="flex-1 h-full overflow-hidden">
        <ResizablePanelGroup orientation="horizontal" className="h-full">
          {/* Left Workspace Pane (Widgets in PaperKit / Auto-GenUI, or Chat in Chat-PDF) */}
          <ResizablePanel
            defaultSize={26}
            minSize={18}
            className="flex flex-col bg-sidebar border-r border-border h-screen"
          >
            <div className="flex items-center justify-between px-3 pt-3 pb-1 shrink-0">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isChatPdfMode ? "Chat-PDF" : "Widgets"}
              </h2>
              {(isChatPdfMode || isAutoGenMode) && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 font-medium">
                  {isChatPdfMode ? "C1 Baseline" : "C2 Auto-Apply"}
                </span>
              )}
            </div>

            {isChatPdfMode ? (
              <ChatPdfPanel />
            ) : (
              <>
                <ScrollArea className="flex-1 min-h-0">
                  <WidgetPanel />
                </ScrollArea>
                <InputBar />
              </>
            )}
          </ResizablePanel>

          <ResizableHandle withHandle />

          {/* Right Paper Reading Pane + optional Scenario S3 Layout-Affecting Margin Column */}
          <ResizablePanel
            defaultSize={74}
            className="flex flex-col h-full overflow-hidden"
          >
            <PdfTabs
              openTabIds={openTabIds}
              activePaperId={activePaperId}
              splitPaperId={splitPaperId}
              papers={papers}
              onSwitch={handleSwitchTab}
              onClose={handleCloseTab}
              onToggleSplit={handleToggleSplit}
            />

            <div className="flex-1 min-h-0 flex overflow-hidden">
              <div className="flex-1 min-w-0 h-full flex overflow-hidden">
                {splitPaperId && activePaperId ? (
                  <SplitView
                    primaryId={activePaperId}
                    secondaryId={splitPaperId}
                    papers={papers}
                  />
                ) : activePdfUrl ? (
                  <div className="flex-1 h-full overflow-hidden">
                    <PdfViewerClient
                      key={activePaperId ?? activePdfUrl}
                      src={activePdfUrl}
                      paperId={activePaperId ?? undefined}
                    />
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
                    Select a paper from the library to begin reading.
                  </div>
                )}
              </div>

              {/* Scenario S3: Persistent Margin Note Column (Reflows Reading Pane on Propose & Commit) */}
              {activeMarginSpec && activeMarginConfig && !isChatPdfMode && (
                <div className="w-[300px] shrink-0 h-full animate-in slide-in-from-right-4 duration-200">
                  {marginProposal ? (
                    <ProposalWrapper
                      spec={marginProposal.spec}
                      variant="margin"
                      onAccept={handleAcceptMargin}
                      onReject={handleRejectMargin}
                      onRefine={handleRefineMargin}
                      isRegenerating={marginProposal.is_regenerating}
                    >
                      <MarginNoteColumn
                        spec={marginProposal.spec}
                        config={activeMarginConfig}
                        committed={false}
                      />
                    </ProposalWrapper>
                  ) : (
                    <MarginNoteColumn
                      spec={activeMarginSpec}
                      config={activeMarginConfig}
                      committed
                      headerActions={
                        <>
                          <ProvenancePopover spec={activeMarginSpec} />
                          <button
                            type="button"
                            onClick={() =>
                              decision.removeCommitted(activeMarginSpec.id)
                            }
                            className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground/50 hover:text-foreground transition-colors"
                            title="Close margin note system"
                          >
                            <span className="text-[10px] leading-none">✕</span>
                          </button>
                        </>
                      }
                    />
                  )}
                </div>
              )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </main>
    </SidebarProvider>
  );
}
