"use client";

import { useRef, useState, useCallback, useMemo, useEffect } from "react";
import type { PageViewport } from "pdfjs-dist";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";
import { useSelectionCapture, type SelectionInfo } from "./TextLayer";
import { SelectionPanel } from "./SelectionPanel";
import { NudgeIndicatorGroup } from "./NudgeIndicator";
import { useProposalStore } from "@/stores/proposalStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useDocumentStore } from "@/stores/documentStore";
import { useNudgeStore } from "@/stores/nudgeStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { updateCommittedWidget } from "@/app/actions/commitWidget";
import { triggerNudgeProposal } from "@/hooks/useReadingSignals";
import { ProposalWrapper } from "@/components/proposal/ProposalWrapper";
import { OverlayHighlight } from "@/components/widgets/overlay/OverlayHighlight";
import { OverlayDefinition } from "@/components/widgets/overlay/OverlayDefinition";
import { OverlayAnnotation } from "@/components/widgets/overlay/OverlayAnnotation";
import * as decision from "@/lib/decision";
import { pdfTopLeftBBoxToCssRect } from "@/lib/pdfOverlayCoords";
import { solveOverlayVerticalLayout, type OverlayLayoutItem } from "@/lib/layoutSolver";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import type { WidgetSpec } from "@/schemas/widget";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

const MAX_SCALE = 1.5;
const MIN_SCALE = 0.65;
const STANDARD_PDF_WIDTH_PT = 612;

interface PdfViewerProps {
  src: string;
  paperId?: string;
}

function OverlayContent({
  spec,
  committed,
  onRemove,
  onReposition,
}: {
  spec: WidgetSpec;
  committed: boolean;
  onRemove?: (id: string) => void;
  onReposition?: (spec: WidgetSpec, deltaX: number, deltaY: number) => void;
}) {
  const config = spec.components[0]?.config;
  if (!config) return null;

  switch (config.type) {
    case "overlay-highlight":
      return (
        <OverlayHighlight
          config={config}
          parentSpec={spec}
          committed={committed}
          onRemove={onRemove}
        />
      );
    case "overlay-definition":
      return (
        <OverlayDefinition
          config={config}
          parentSpec={spec}
          committed={committed}
          onRemove={onRemove}
          onReposition={onReposition}
        />
      );
    case "overlay-annotation":
      return (
        <OverlayAnnotation
          config={config}
          parentSpec={spec}
          committed={committed}
          onRemove={onRemove}
        />
      );
    default:
      return null;
  }
}

type OverlayMode = "committed" | "ghost";

function overlayStyle(
  spec: WidgetSpec,
  viewport: PageViewport | undefined,
  resolvedTop: number | undefined,
  mode: OverlayMode = "committed"
): React.CSSProperties {
  if (spec.position.placement !== "overlay") return {};
  if (!viewport) {
    return {
      position: "absolute",
      visibility: "hidden",
      pointerEvents: "none",
    };
  }

  const offset = spec.position.offset ?? { x: 0, y: 0 };
  const rect = pdfTopLeftBBoxToCssRect(
    viewport,
    spec.position.anchor_bbox,
    offset
  );
  const top = resolvedTop ?? rect.top;
  const type = spec.components[0]?.config?.type;

  if (type === "overlay-annotation") {
    return {
      position: "absolute",
      right: 4,
      top,
      width: "auto",
      height: Math.max(rect.height, 24),
      zIndex: mode === "ghost" ? 20 : 12,
      pointerEvents: "auto",
    };
  }

  if (type === "overlay-definition") {
    const leftPx = Math.max(4, Math.min(viewport.width - 140, 4 + offset.x));
    return {
      position: "absolute",
      left: leftPx,
      top,
      width: "auto",
      minHeight: 24,
      zIndex: mode === "ghost" ? 20 : 12,
      pointerEvents: "auto",
    };
  }

  if (mode === "ghost") {
    return {
      position: "absolute",
      left: 0,
      top: rect.top,
      width: viewport.width,
      height: Math.max(rect.height, 20),
      zIndex: 18,
      pointerEvents: "none",
    };
  }

  return {
    position: "absolute",
    left: rect.left,
    top: rect.top,
    width: Math.max(rect.width, 20),
    height: Math.max(rect.height, 20),
    zIndex: 10,
    pointerEvents: "auto",
  };
}

function overlayAnchorRect(
  spec: WidgetSpec,
  viewport: PageViewport | undefined
): { left: number; width: number; height: number } | null {
  if (spec.position.placement !== "overlay" || !viewport) return null;
  const type = spec.components[0]?.config?.type;
  if (type === "overlay-annotation" || type === "overlay-definition") return null;
  const offset = spec.position.offset ?? { x: 0, y: 0 };
  return pdfTopLeftBBoxToCssRect(viewport, spec.position.anchor_bbox, offset);
}

export function PdfViewer({ src, paperId: paperIdProp }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>(0);
  const [fitScale, setFitScale] = useState<number>(MAX_SCALE);
  const [zoomOverride, setZoomOverride] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [pageViewports, setPageViewports] = useState<
    Record<string, PageViewport>
  >({});
  const [selectionInfo, setSelectionInfo] = useState<SelectionInfo | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const scale = zoomOverride ?? fitScale;

  // Dynamically adapt PDF render scale to container width (prevents horizontal clipping in Split View & Margin Reflow)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateScale = () => {
      const available = Math.max(260, el.clientWidth - 48);
      const next = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, Math.round((available / STANDARD_PDF_WIDTH_PT) * 20) / 20)
      );
      setFitScale((prev) => (Math.abs(prev - next) >= 0.05 ? next : prev));
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const proposals = useProposalStore((s) => s.proposals);
  const committedWidgets = useWorkspaceStore((s) => s.widgets);
  const updateWidget = useWorkspaceStore((s) => s.updateWidget);
  const studyModeActive = useMetricsStore((s) => s.studyModeActive);
  const studyCondition = useMetricsStore((s) => s.studyCondition);
  const isChatPdfMode = studyModeActive && studyCondition === "chat-pdf";
  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const openPapers = useDocumentStore((s) => s.openPapers);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const scrollPosition = useDocumentStore((s) => s.scrollPosition);
  const scrollRequest = useDocumentStore((s) => s.scrollRequest);
  const setScrollPosition = useDocumentStore((s) => s.setScrollPosition);
  const setPageMetrics = useDocumentStore((s) => s.setPageMetrics);
  const setVisibleSection = useDocumentStore((s) => s.setVisibleSection);
  const setVisibleParagraphIds = useDocumentStore(
    (s) => s.setVisibleParagraphIds
  );
  const storeDocument = useDocumentStore((s) => s.document);

  const allNudges = useNudgeStore((s) => s.nudges);
  const dismissNudge = useNudgeStore((s) => s.removeNudge);

  const paperId = paperIdProp ?? activePaperId;
  const isPrimaryViewer = !paperIdProp || paperIdProp === activePaperId;
  const doc =
    paperIdProp && paperIdProp !== activePaperId
      ? (openPapers[paperIdProp] ?? null)
      : storeDocument;

  const paperNudges = useMemo(
    () => allNudges.filter((n) => n.paperId === paperId),
    [allNudges, paperId]
  );

  const decisionContext = useMemo(
    () => ({ activePaperId: paperId ?? "", visibleSectionId, scrollPosition }),
    [paperId, visibleSectionId, scrollPosition]
  );

  // ---- Scroll-to-section / page / paragraph listener ----
  useEffect(() => {
    if (!scrollRequest || !containerRef.current) return;
    if (scrollRequest.paperId !== paperId) return;

    let targetPage = scrollRequest.page;
    if (!targetPage && doc) {
      if (scrollRequest.paragraphId) {
        const para = doc.paragraphs.find(
          (p) => p.id === scrollRequest.paragraphId
        );
        if (para) targetPage = para.bbox.page;
      }
      if (!targetPage && scrollRequest.sectionId) {
        const sec = doc.sections.find((s) => s.id === scrollRequest.sectionId);
        if (sec) targetPage = sec.page_range.start;
      }
    }

    if (targetPage) {
      const pageEl = containerRef.current.querySelector(
        `[data-pdf-page="${targetPage}"]`
      ) as HTMLElement | null;
      if (pageEl) {
        pageEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }, [scrollRequest, paperId, doc]);

  // ---- Accurate DOM-based scroll, page, section & paragraph tracking ----
  const scrollDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const computeVisibility = useCallback(
    (scrollTop: number) => {
      if (!containerRef.current || !isPrimaryViewer) return;
      const container = containerRef.current;
      const maxScroll = Math.max(
        1,
        container.scrollHeight - container.clientHeight
      );
      const fraction = Math.min(1, Math.max(0, scrollTop / maxScroll));
      setScrollPosition(scrollTop, fraction);

      const containerRect = container.getBoundingClientRect();
      const pageEls = container.querySelectorAll<HTMLElement>("[data-pdf-page]");
      const visiblePages = new Set<number>();
      let primaryPage = 1;
      let bestOverlap = -1;

      pageEls.forEach((el) => {
        const pNum = parseInt(el.getAttribute("data-pdf-page") ?? "1", 10);
        const rect = el.getBoundingClientRect();
        const overlapTop = Math.max(rect.top, containerRect.top);
        const overlapBottom = Math.min(rect.bottom, containerRect.bottom);
        const overlap = overlapBottom - overlapTop;
        if (overlap > 0) {
          visiblePages.add(pNum);
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            primaryPage = pNum;
          }
        }
      });

      if (numPages > 0) {
        setPageMetrics(primaryPage, numPages);
      }

      if (!doc) return;

      const visibleIds: string[] = [];
      for (const para of doc.paragraphs) {
        if (visiblePages.has(para.bbox.page)) {
          visibleIds.push(para.id);
        }
      }
      setVisibleParagraphIds(visibleIds);

      // Determine visibleSectionId from primary page / visible paragraphs
      const matchedSection =
        doc.sections.find(
          (s) =>
            primaryPage >= s.page_range.start && primaryPage <= s.page_range.end
        ) ??
        (visibleIds[0]
          ? doc.sections.find((s) => s.paragraph_ids.includes(visibleIds[0]))
          : null);

      if (matchedSection && matchedSection.id !== visibleSectionId) {
        setVisibleSection(matchedSection.id);
      }
    },
    [
      isPrimaryViewer,
      numPages,
      doc,
      visibleSectionId,
      setScrollPosition,
      setPageMetrics,
      setVisibleParagraphIds,
      setVisibleSection,
    ]
  );

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const scrollTop = (e.target as HTMLDivElement).scrollTop;
      if (scrollDebounce.current) clearTimeout(scrollDebounce.current);
      scrollDebounce.current = setTimeout(() => {
        computeVisibility(scrollTop);
      }, 100);
    },
    [computeVisibility]
  );

  useEffect(() => {
    return () => {
      if (scrollDebounce.current) clearTimeout(scrollDebounce.current);
    };
  }, []);

  useEffect(() => {
    if (numPages > 0) {
      const t = setTimeout(() => computeVisibility(containerRef.current?.scrollTop ?? 0), 150);
      return () => clearTimeout(t);
    }
  }, [numPages, computeVisibility]);

  // Separate in-place modify/delete proposals targeting a committed overlay widget
  const inPlaceOverlayByTargetId = useMemo(() => {
    const map: Record<string, (typeof proposals)[string]> = {};
    for (const p of Object.values(proposals)) {
      if (
        p.spec.position.placement === "overlay" &&
        p.spec.anchor.paper_id === paperId &&
        (p.spec.operation === "modify" || p.spec.operation === "delete") &&
        p.spec.target_widget_id &&
        committedWidgets[p.spec.target_widget_id]
      ) {
        map[p.spec.target_widget_id] = p;
      }
    }
    return map;
  }, [proposals, paperId, committedWidgets]);

  // Overlay ADD proposals (not bound in-place to an existing committed overlay)
  const overlayProposals = useMemo(
    () =>
      Object.values(proposals).filter(
        (p) =>
          p.spec.position.placement === "overlay" &&
          p.spec.anchor.paper_id === paperId &&
          !(
            (p.spec.operation === "modify" || p.spec.operation === "delete") &&
            p.spec.target_widget_id &&
            committedWidgets[p.spec.target_widget_id]
          )
      ),
    [proposals, paperId, committedWidgets]
  );

  const overlayCommitted = useMemo(
    () =>
      Object.values(committedWidgets).filter(
        (w) =>
          w.position.placement === "overlay" && w.anchor.paper_id === paperId
      ),
    [committedWidgets, paperId]
  );

  const handleSelection = useCallback((info: SelectionInfo | null) => {
    setSelectionInfo(info);
  }, []);

  useSelectionCapture(containerRef, scale, handleSelection);

  const handleMouseDown = useCallback(() => {
    setSelectionInfo(null);
  }, []);

  const handleAccept = useCallback(
    async (spec: WidgetSpec) => {
      const surfacedAt =
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString();
      await decision.accept(spec, surfacedAt, decisionContext);
    },
    [proposals, decisionContext]
  );

  const handleReject = useCallback(
    (id: string) => {
      const proposal = proposals[id];
      if (!proposal) return;
      decision.reject(proposal.spec, proposal.surfaced_at, decisionContext);
    },
    [proposals, decisionContext]
  );

  const handleRefine = useCallback(
    async (spec: WidgetSpec, refinementText: string) => {
      const surfacedAt =
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString();
      await decision.refine(spec, surfacedAt, refinementText, decisionContext);
    },
    [proposals, decisionContext]
  );

  const currentPage = useDocumentStore((s) => s.currentPage);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !doc) return [];
    return doc.paragraphs
      .filter((p) => p.text.toLowerCase().includes(q))
      .slice(0, 8)
      .map((p) => ({
        id: p.id,
        page: p.bbox.page,
        sectionTitle:
          doc.sections.find((s) => s.id === p.section_id)?.title ??
          `Page ${p.bbox.page}`,
        snippet: p.text.slice(0, 120),
      }));
  }, [searchQuery, doc]);

  const currentSectionTitle = useMemo(() => {
    if (!doc || !visibleSectionId) return null;
    return doc.sections.find((s) => s.id === visibleSectionId)?.title ?? null;
  }, [doc, visibleSectionId]);

  const handleRemoveCommittedOverlay = useCallback(async (id: string) => {
    await decision.removeCommitted(id);
  }, []);

  const handleRepositionOverlay = useCallback(
    async (spec: WidgetSpec, deltaX: number, deltaY: number) => {
      if (spec.position.placement !== "overlay") return;
      const prevOffset = spec.position.offset ?? { x: 0, y: 0 };
      const updatedSpec: WidgetSpec = {
        ...spec,
        position: {
          ...spec.position,
          offset: {
            x: prevOffset.x + deltaX,
            y: prevOffset.y + deltaY,
          },
        },
      };
      updateWidget(updatedSpec);
      try {
        await updateCommittedWidget(updatedSpec);
      } catch (err) {
        console.error("[PdfViewer] Failed to persist overlay reposition:", err);
      }
    },
    [updateWidget]
  );

  return (
    <div className="relative h-full w-full">
    <div
      ref={containerRef}
      className="h-full overflow-y-auto bg-muted/30 py-6 px-4 pb-16"
      onMouseDown={handleMouseDown}
      onScroll={handleScroll}
    >
      <Document
        file={src}
        onLoadSuccess={({ numPages: n }) => {
          setNumPages(n);
          if (isPrimaryViewer) setPageMetrics(1, n);
        }}
        onLoadError={(err) => console.error("[PaperKit] PDF load error:", err)}
        className="flex flex-col items-center gap-4"
      >
        {numPages > 0 && (
          <p className="text-xs text-muted-foreground">
            {numPages} page{numPages !== 1 ? "s" : ""}
            {!isChatPdfMode && " — select text to propose inline widgets"}
          </p>
        )}

        {Array.from({ length: numPages }, (_, i) => {
          const pageNum = i + 1;

          const pageOverlayProposals = overlayProposals.filter(
            (p) =>
              p.spec.position.placement === "overlay" &&
              p.spec.position.anchor_bbox.page === pageNum
          );
          const pageOverlayCommitted = overlayCommitted.filter(
            (w) =>
              w.position.placement === "overlay" &&
              w.anchor.paper_id === paperId &&
              w.position.anchor_bbox.page === pageNum
          );

          const viewportKey = `${src}:${scale}:${pageNum}`;
          const pageViewport = pageViewports[viewportKey];

          // Run Cassowary-style vertical non-overlap layout solver for margin overlays
          const resolvedTops: Record<string, number> = {};
          if (pageViewport) {
            const layoutItems: OverlayLayoutItem[] = [];
            const pushItem = (spec: WidgetSpec, committed: boolean) => {
              if (spec.position.placement !== "overlay") return;
              const rect = pdfTopLeftBBoxToCssRect(
                pageViewport,
                spec.position.anchor_bbox,
                spec.position.offset ?? { x: 0, y: 0 }
              );
              const type = spec.components[0]?.config.type;
              const lane: OverlayLayoutItem["lane"] =
                type === "overlay-definition"
                  ? "left"
                  : type === "overlay-annotation"
                    ? "right"
                    : "inline";
              layoutItems.push({
                id: spec.id,
                preferredTop: rect.top,
                height: Math.max(28, lane === "inline" ? rect.height : 32),
                lane,
                committed,
              });
            };
            pageOverlayCommitted.forEach((s) => pushItem(s, true));
            pageOverlayProposals.forEach((p) => pushItem(p.spec, false));
            Object.assign(
              resolvedTops,
              solveOverlayVerticalLayout(layoutItems, pageViewport.height)
            );
          }

          return (
            <div
              key={pageNum}
              data-pdf-page={pageNum}
              className="relative shadow-md"
            >
              <Page
                pageNumber={pageNum}
                scale={scale}
                renderTextLayer
                renderAnnotationLayer={false}
                onRenderSuccess={(page) => {
                  const viewport = page.getViewport({
                    scale,
                    rotation: page.rotate,
                  });
                  setPageViewports((prev) => ({
                    ...prev,
                    [viewportKey]: viewport,
                  }));
                }}
              />

              {/* Ghost overlay ADD proposals for this page (disabled in C1 Chat-PDF baseline) */}
              {!isChatPdfMode &&
                pageOverlayProposals.map(({ spec, is_regenerating }) => {
                  const anchor = overlayAnchorRect(spec, pageViewport);
                  return (
                    <div
                      key={spec.id}
                      style={overlayStyle(
                        spec,
                        pageViewport,
                        resolvedTops[spec.id],
                        "ghost"
                      )}
                    >
                      <ProposalWrapper
                        spec={spec}
                        variant="compact"
                        compactAnchor={anchor ?? undefined}
                        onAccept={handleAccept}
                        onReject={handleReject}
                        onRefine={handleRefine}
                        isRegenerating={is_regenerating}
                      >
                        <OverlayContent spec={spec} committed={false} />
                      </ProposalWrapper>
                    </div>
                  );
                })}

              {/* Committed overlay widgets (with in-place Modify/Delete preview per Paper Fig. 1 & §4) */}
              {!isChatPdfMode &&
                pageOverlayCommitted.map((spec) => {
                  const inPlace = inPlaceOverlayByTargetId[spec.id];
                  if (inPlace) {
                    const anchor = overlayAnchorRect(spec, pageViewport);
                    return (
                      <div
                        key={spec.id}
                        style={overlayStyle(
                          spec,
                          pageViewport,
                          resolvedTops[spec.id],
                          "ghost"
                        )}
                      >
                        <ProposalWrapper
                          spec={inPlace.spec}
                          variant="compact"
                          compactAnchor={anchor ?? undefined}
                          onAccept={handleAccept}
                          onReject={handleReject}
                          onRefine={handleRefine}
                          isRegenerating={inPlace.is_regenerating}
                        >
                          <OverlayContent spec={inPlace.spec} committed={false} />
                        </ProposalWrapper>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={spec.id}
                      style={overlayStyle(
                        spec,
                        pageViewport,
                        resolvedTops[spec.id],
                        "committed"
                      )}
                    >
                      <OverlayContent
                        spec={spec}
                        committed
                        onRemove={handleRemoveCommittedOverlay}
                        onReposition={handleRepositionOverlay}
                      />
                    </div>
                  );
                })}

              {/* Lightweight nudge indicator dots in the right margin (disabled in C1 Chat-PDF) */}
              {!isChatPdfMode && (
                <NudgeIndicatorGroup
                  nudges={paperNudges}
                  page={pageNum}
                  onTrigger={triggerNudgeProposal}
                  onDismiss={dismissNudge}
                />
              )}
            </div>
          );
        })}
      </Document>

      {!isChatPdfMode && selectionInfo && (
        <SelectionPanel
          selectionInfo={selectionInfo}
          paperId={paperId ?? undefined}
          onClose={() => setSelectionInfo(null)}
        />
      )}
    </div>

    {/* Minimal floating PDF navigation, zoom & in-paper search pill */}
    {numPages > 0 && (
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex flex-col items-center gap-1.5 px-3">
        {searchOpen && (
          <div
            className="pointer-events-auto w-72 rounded-md border border-border bg-popover/95 backdrop-blur shadow-lg p-2 space-y-1.5"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1.5">
              <SearchIcon size={12} className="text-muted-foreground shrink-0" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchOpen(false);
                    setSearchQuery("");
                  }
                }}
                placeholder="Search in paper…"
                className="flex-1 text-xs bg-transparent outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery("");
                }}
                className="text-[10px] text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>
            {searchQuery.trim() && (
              <div className="max-h-48 overflow-y-auto divide-y divide-border/50">
                {searchMatches.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic py-1.5">
                    No matching passages.
                  </p>
                ) : (
                  searchMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        requestScrollTo({
                          paperId: paperId ?? undefined,
                          page: m.page,
                          paragraphId: m.id,
                        });
                        setSearchOpen(false);
                      }}
                      className="w-full text-left py-1.5 px-1 hover:bg-muted/60 rounded transition-colors"
                    >
                      <div className="text-[10px] font-medium text-foreground flex items-center justify-between">
                        <span className="truncate">{m.sectionTitle}</span>
                        <span className="font-mono text-muted-foreground shrink-0 ml-2">
                          p.{m.page}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground line-clamp-2 mt-0.5">
                        {m.snippet}…
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <div
          className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-background/90 backdrop-blur px-2 py-1 shadow-sm text-[11px] text-muted-foreground"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() =>
              requestScrollTo({
                paperId: paperId ?? undefined,
                page: Math.max(1, currentPage - 1),
              })
            }
            title="Previous page"
            className="p-1 rounded-full hover:bg-muted hover:text-foreground disabled:opacity-35 transition-colors"
          >
            <ChevronLeftIcon size={12} />
          </button>
          <span className="font-mono tabular-nums px-1 text-foreground/80">
            {Math.min(currentPage, numPages)} / {numPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={() =>
              requestScrollTo({
                paperId: paperId ?? undefined,
                page: Math.min(numPages, currentPage + 1),
              })
            }
            title="Next page"
            className="p-1 rounded-full hover:bg-muted hover:text-foreground disabled:opacity-35 transition-colors"
          >
            <ChevronRightIcon size={12} />
          </button>

          {currentSectionTitle && isPrimaryViewer && (
            <>
              <span className="h-3 w-px bg-border mx-0.5" />
              <span
                className="max-w-[140px] truncate px-1 text-foreground/70"
                title={currentSectionTitle}
              >
                {currentSectionTitle}
              </span>
            </>
          )}

          <span className="h-3 w-px bg-border mx-0.5" />

          <button
            type="button"
            onClick={() =>
              setZoomOverride((z) =>
                Math.max(MIN_SCALE, Math.round(((z ?? fitScale) - 0.15) * 20) / 20)
              )
            }
            title="Zoom out"
            className="p-1 rounded-full hover:bg-muted hover:text-foreground transition-colors"
          >
            <MinusIcon size={11} />
          </button>
          <button
            type="button"
            onClick={() => setZoomOverride(null)}
            title="Reset zoom to fit pane width"
            className="px-1.5 py-0.5 rounded hover:bg-muted hover:text-foreground font-mono text-[10px] transition-colors"
          >
            {zoomOverride ? `${Math.round(scale * 100)}%` : "Fit"}
          </button>
          <button
            type="button"
            onClick={() =>
              setZoomOverride((z) =>
                Math.min(2.2, Math.round(((z ?? fitScale) + 0.15) * 20) / 20)
              )
            }
            title="Zoom in"
            className="p-1 rounded-full hover:bg-muted hover:text-foreground transition-colors"
          >
            <PlusIcon size={11} />
          </button>

          {doc && (
            <>
              <span className="h-3 w-px bg-border mx-0.5" />
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                title="Search passages in paper"
                className="p-1 rounded-full hover:bg-muted hover:text-foreground transition-colors"
              >
                <SearchIcon size={11} />
              </button>
            </>
          )}
        </div>
      </div>
    )}
    </div>
  );
}
