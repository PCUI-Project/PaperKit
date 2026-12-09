"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useProposalStore, type GenerationProgress } from "@/stores/proposalStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useDocumentStore } from "@/stores/documentStore";
import { ProposalWrapper } from "@/components/proposal/ProposalWrapper";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import { PanelText } from "@/components/widgets/panel/PanelText";
import { PanelTable } from "@/components/widgets/panel/PanelTable";
import { PanelList } from "@/components/widgets/panel/PanelList";
import { PanelCard } from "@/components/widgets/panel/PanelCard";
import { PanelChart } from "@/components/widgets/panel/PanelChart";
import { PanelTimeline } from "@/components/widgets/panel/PanelTimeline";
import { PanelProgress } from "@/components/widgets/panel/PanelProgress";
import { PanelCanvas } from "@/components/widgets/panel/PanelCanvas";
import { PanelCode } from "@/components/widgets/panel/PanelCode";
import { PanelQuiz } from "@/components/widgets/panel/PanelQuiz";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import * as decision from "@/lib/decision";
import { detectFunctionalConflict } from "@/lib/decision";
import { reorderWidgets } from "@/app/actions/commitWidget";
import { ClockIcon, GripVerticalIcon, PencilIcon, Undo2Icon } from "lucide-react";
import type { WidgetSpec, ComponentConfig } from "@/schemas/widget";

function ProposalSkeleton({
  progress,
}: {
  progress: GenerationProgress | null;
}) {
  return (
    <div className="rounded-md border-2 border-dashed border-blue-400/60 bg-blue-500/3 p-3 space-y-2 animate-in fade-in-0 duration-300">
      <div className="flex items-center justify-between gap-2 text-[11px] text-blue-700 dark:text-blue-300">
        <span className="font-medium truncate">
          {progress?.label ?? "Generating widget proposal…"}
        </span>
        <span className="text-[10px] font-mono opacity-75 animate-pulse shrink-0">
          Resolving…
        </span>
      </div>
      {progress && progress.sources.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] text-muted-foreground">{progress.stage}</div>
          <ul className="space-y-0.5">
            {progress.sources.slice(0, 4).map((src, i) => (
              <li
                key={i}
                className="flex items-center gap-1.5 text-[10px] text-muted-foreground/85 truncate"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse shrink-0" />
                <span className="truncate">{src}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Skeleton className="h-2.5 w-full" />
      <Skeleton className="h-2.5 w-5/6" />
      <Skeleton className="h-2.5 w-4/6" />
    </div>
  );
}

interface ConflictDialogProps {
  spec: WidgetSpec;
  onReplace: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}

function ConflictDialog({
  spec,
  onReplace,
  onKeepBoth,
  onCancel,
}: ConflictDialogProps) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Replace existing widget?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          You already have a <strong>{spec.category}</strong> widget for this
          section. Replace it or keep both?
        </p>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="outline" size="sm" onClick={onKeepBoth}>
            Keep both
          </Button>
          <Button size="sm" onClick={onReplace}>
            Replace
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WidgetPanel() {
  const proposals = useProposalStore((s) => s.proposals);
  const proposalSets = useProposalStore((s) => s.proposalSets);
  const deferredProposals = useProposalStore((s) => s.deferredProposals);
  const focusedProposalId = useProposalStore((s) => s.focusedProposalId);
  const deferProposal = useProposalStore((s) => s.deferProposal);
  const restoreDeferred = useProposalStore((s) => s.restoreDeferred);
  const restoreAllDeferred = useProposalStore((s) => s.restoreAllDeferred);
  const dismissDeferred = useProposalStore((s) => s.dismissDeferred);
  const setFocusedProposalId = useProposalStore((s) => s.setFocusedProposalId);
  const attentionalQueueCount = useProposalStore((s) => s.attentionalQueue.length);
  const recentRejection = useProposalStore((s) => s.recentRejection);
  const setRecentRejection = useProposalStore((s) => s.setRecentRejection);
  const isGenerating = useProposalStore((s) => s.isGenerating);
  const generationProgress = useProposalStore((s) => s.generationProgress);
  const setIsGenerating = useProposalStore((s) => s.setIsGenerating);

  const committedWidgets = useWorkspaceStore((s) => s.widgets);
  const lastRemovedWidget = useWorkspaceStore((s) => s.lastRemovedWidget);
  const clearLastRemoved = useWorkspaceStore((s) => s.clearLastRemoved);
  const reorderPanelWidgets = useWorkspaceStore((s) => s.reorderPanelWidgets);

  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const scrollPosition = useDocumentStore((s) => s.scrollPosition);

  const [rejectingIds, setRejectingIds] = useState<Set<string>>(new Set());
  const [deferredOpen, setDeferredOpen] = useState(false);
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null);
  const [editInstruction, setEditInstruction] = useState("");
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const [conflictInfo, setConflictInfo] = useState<{
    spec: WidgetSpec;
    surfacedAt: string;
    conflictingWidgetId: string;
  } | null>(null);

  // Auto-dismiss rejection reason chip after 6s so it stays lightweight & non-intrusive
  useEffect(() => {
    if (!recentRejection) return;
    const t = setTimeout(() => setRecentRejection(null), 6000);
    return () => clearTimeout(t);
  }, [recentRejection, setRecentRejection]);

  // Auto-dismiss Undo removal banner after 7s
  useEffect(() => {
    if (!lastRemovedWidget) return;
    const t = setTimeout(() => clearLastRemoved(), 7000);
    return () => clearTimeout(t);
  }, [lastRemovedWidget, clearLastRemoved]);

  const decisionContext = useMemo(
    () => ({
      activePaperId: activePaperId ?? "",
      visibleSectionId,
      scrollPosition,
    }),
    [activePaperId, visibleSectionId, scrollPosition]
  );

  function isVisibleForActivePaper(
    paperId: string | null,
    widgetAnchorPaperId: string,
    dataDepsCount: number
  ) {
    if (dataDepsCount > 1) return true; // cross-paper widget: always visible
    return widgetAnchorPaperId === paperId;
  }

  // Separate in-place modify/delete proposals targeting a committed panel widget
  const inPlaceProposalByTargetId = useMemo(() => {
    const map: Record<string, (typeof proposals)[string]> = {};
    for (const p of Object.values(proposals)) {
      if (
        p.spec.position.placement === "panel" &&
        (p.spec.operation === "modify" || p.spec.operation === "delete") &&
        p.spec.target_widget_id
      ) {
        map[p.spec.target_widget_id] = p;
      }
    }
    return map;
  }, [proposals]);

  // Panel ADD proposals (not bound in-place to an existing committed widget)
  const proposalList = Object.values(proposals)
    .filter(
      (p) =>
        p.spec.position.placement === "panel" &&
        !(
          (p.spec.operation === "modify" || p.spec.operation === "delete") &&
          p.spec.target_widget_id &&
          committedWidgets[p.spec.target_widget_id]
        ) &&
        isVisibleForActivePaper(
          activePaperId,
          p.spec.anchor.paper_id,
          p.spec.data_dependencies.length
        )
    )
    .sort(
      (a, b) =>
        new Date(b.surfaced_at).getTime() - new Date(a.surfaced_at).getTime()
    );

  // Committed panel widgets sorted by layout order
  const committedList = Object.values(committedWidgets)
    .filter(
      (w) =>
        w.position.placement === "panel" &&
        isVisibleForActivePaper(
          activePaperId,
          w.anchor.paper_id,
          w.data_dependencies.length
        )
    )
    .sort((a, b) => {
      const oa = a.position.placement === "panel" ? a.position.order : 0;
      const ob = b.position.placement === "panel" ? b.position.order : 0;
      return oa - ob;
    });

  const handleAccept = useCallback(
    async (spec: WidgetSpec) => {
      if (!activePaperId) return;
      const surfacedAt =
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString();

      const conflict = detectFunctionalConflict(spec);
      if (conflict.type === "functional" && conflict.conflictingWidgetId) {
        setConflictInfo({
          spec,
          surfacedAt,
          conflictingWidgetId: conflict.conflictingWidgetId,
        });
        return;
      }

      await decision.accept(spec, surfacedAt, decisionContext);
    },
    [activePaperId, proposals, decisionContext]
  );

  const handleConflictReplace = useCallback(async () => {
    if (!conflictInfo) return;
    const { spec, surfacedAt, conflictingWidgetId } = conflictInfo;
    setConflictInfo(null);
    await decision.accept(spec, surfacedAt, decisionContext, conflictingWidgetId);
  }, [conflictInfo, decisionContext]);

  const handleConflictKeepBoth = useCallback(async () => {
    if (!conflictInfo) return;
    const { spec, surfacedAt } = conflictInfo;
    setConflictInfo(null);
    await decision.accept(spec, surfacedAt, decisionContext);
  }, [conflictInfo, decisionContext]);

  const handleReject = useCallback(
    (id: string) => {
      const proposal = proposals[id];
      if (!proposal) return;
      setRejectingIds((prev) => new Set(prev).add(id));
      setTimeout(async () => {
        await decision.reject(
          proposal.spec,
          proposal.surfaced_at,
          decisionContext
        );
        setRejectingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 220);
    },
    [proposals, decisionContext]
  );

  const handleRefine = useCallback(
    async (spec: WidgetSpec, refinementText: string) => {
      if (!activePaperId) return;
      await decision.refine(
        spec,
        proposals[spec.id]?.surfaced_at ?? new Date().toISOString(),
        refinementText,
        decisionContext
      );
    },
    [activePaperId, proposals, decisionContext]
  );

  const handleRemoveCommitted = useCallback(async (id: string) => {
    await decision.removeCommitted(id);
  }, []);

  const handleSubmitModifyCommitted = useCallback(
    async (spec: WidgetSpec) => {
      if (!editInstruction.trim() || !activePaperId) return;
      const text = editInstruction.trim();
      setEditingWidgetId(null);
      setEditInstruction("");
      setIsGenerating(true);
      try {
        await decision.proposeModifyCommitted(spec, text, decisionContext);
      } finally {
        setIsGenerating(false);
      }
    },
    [editInstruction, activePaperId, decisionContext, setIsGenerating]
  );

  const handleDropReorder = useCallback(
    async (targetId: string) => {
      if (!draggedId || draggedId === targetId) return;
      const ids = committedList.map((w) => w.id);
      const fromIdx = ids.indexOf(draggedId);
      const toIdx = ids.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return;
      ids.splice(fromIdx, 1);
      ids.splice(toIdx, 0, draggedId);
      reorderPanelWidgets(ids);
      setDraggedId(null);
      try {
        await reorderWidgets(ids);
      } catch (err) {
        console.error("[WidgetPanel] reorderWidgets failed:", err);
      }
    },
    [draggedId, committedList, reorderPanelWidgets]
  );

  const handleAcceptSet = useCallback(
    async (setId: string) => {
      const setData = proposalSets[setId];
      if (!setData || setData.ids.length === 0) return;
      const firstSurfaced =
        proposals[setData.ids[0]]?.surfaced_at ?? new Date().toISOString();
      await decision.acceptSet(setId, firstSurfaced, decisionContext);
    },
    [proposalSets, proposals, decisionContext]
  );

  const handleRejectSet = useCallback(
    async (setId: string) => {
      const setData = proposalSets[setId];
      if (!setData) return;
      const { removeProposalSet } = useProposalStore.getState();
      for (const id of setData.ids) {
        const p = proposals[id];
        if (p) {
          setRejectingIds((prev) => new Set(prev).add(id));
          await decision.reject(p.spec, p.surfaced_at, decisionContext);
        }
      }
      removeProposalSet(setId);
    },
    [proposalSets, proposals, decisionContext]
  );

  const setProposalIds = new Set(
    Object.values(proposalSets).flatMap((s) => s.ids)
  );
  const standaloneProposals = proposalList.filter(
    (p) => !setProposalIds.has(p.spec.id)
  );
  const setGroups = Object.values(proposalSets);

  // Batch accept / dismiss all standalone pending proposals (Paper Section 7.4)
  const handleBatchAcceptStandalone = useCallback(async () => {
    for (const p of standaloneProposals) {
      await decision.accept(p.spec, p.surfaced_at, decisionContext);
    }
  }, [standaloneProposals, decisionContext]);

  const handleBatchRejectStandalone = useCallback(async () => {
    for (const p of standaloneProposals) {
      await decision.reject(p.spec, p.surfaced_at, decisionContext);
    }
  }, [standaloneProposals, decisionContext]);

  return (
    <div className="flex flex-col gap-2 px-2 py-2 w-full">
      {conflictInfo && (
        <ConflictDialog
          spec={conflictInfo.spec}
          onReplace={handleConflictReplace}
          onKeepBoth={handleConflictKeepBoth}
          onCancel={() => setConflictInfo(null)}
        />
      )}

      {/* Non-blocking Undo banner for reversible committed widget removal (Figure 2c) */}
      {lastRemovedWidget && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-xs animate-in fade-in-0 duration-200">
          <span className="text-muted-foreground truncate">
            Widget removed
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => decision.undoRemoveCommitted()}
              className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
            >
              <Undo2Icon size={11} />
              Undo
            </button>
            <button
              type="button"
              onClick={clearLastRemoved}
              className="text-muted-foreground hover:text-foreground"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking optional rejection reason chip (Paper Section 6.2) */}
      {recentRejection && (
        <div className="rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5 text-[11px] space-y-1 animate-in fade-in-0 duration-200">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">
              Proposal dismissed — optional feedback:
            </span>
            <button
              type="button"
              onClick={() => setRecentRejection(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              ✕
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["not-what-i-meant", "Not what I meant"],
                ["dont-need-now", "Not now"],
                ["too-cluttered", "Too cluttered"],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                onClick={() =>
                  decision.tagRejectionReason(recentRejection.widgetId, code)
                }
                className="px-1.5 py-0.5 rounded border border-border bg-background text-[10px] text-muted-foreground hover:text-foreground hover:border-foreground/30 transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Progressive loading ghost preview while generating (Appendix A.5) */}
      {(isGenerating || generationProgress) && (
        <ProposalSkeleton progress={generationProgress} />
      )}

      {/* Proposal sets (multi-widget requests) */}
      {setGroups.map((set) => {
        const setProposals = set.ids
          .map((id) => proposals[id])
          .filter(Boolean) as (typeof proposalList)[number][];
        if (setProposals.length === 0) return null;

        return (
          <div
            key={set.id}
            className="rounded-md border border-border overflow-hidden animate-in fade-in-0 slide-in-from-top-2 duration-300"
          >
            <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-border/50 bg-muted/20">
              <span className="text-[11px] text-muted-foreground truncate">
                {set.label}{" "}
                <span className="text-muted-foreground/50">
                  · {setProposals.length}
                </span>
              </span>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleRejectSet(set.id)}
                  className="text-[11px] text-muted-foreground hover:text-red-600 transition-colors"
                >
                  Dismiss all
                </button>
                <button
                  type="button"
                  onClick={() => handleAcceptSet(set.id)}
                  className="text-[11px] font-medium text-blue-600 hover:text-blue-700 transition-colors"
                >
                  Accept all
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 p-1.5">
              {setProposals.map(({ spec, is_regenerating }) => (
                <div
                  key={spec.id}
                  className={
                    rejectingIds.has(spec.id)
                      ? "opacity-0 transition-opacity duration-200 pointer-events-none"
                      : "transition-opacity duration-200"
                  }
                >
                  <ProposalWrapper
                    spec={spec}
                    onAccept={handleAccept}
                    onReject={handleReject}
                    onRefine={handleRefine}
                    isRegenerating={is_regenerating}
                  >
                    <WidgetSpecContent spec={spec} />
                  </ProposalWrapper>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* Batch review bar when 2+ standalone proposals are pending (Paper Section 7.4) */}
      {standaloneProposals.length >= 2 && (
        <div className="flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-2.5 py-1 text-[11px]">
          <span className="text-muted-foreground">
            {standaloneProposals.length} pending proposals
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBatchRejectStandalone}
              className="text-muted-foreground hover:text-red-600 transition-colors"
            >
              Dismiss all
            </button>
            <button
              type="button"
              onClick={handleBatchAcceptStandalone}
              className="font-medium text-blue-600 hover:text-blue-700 transition-colors"
            >
              Accept all
            </button>
          </div>
        </div>
      )}

      {/* Standalone ghost proposals (above committed) */}
      {standaloneProposals.map(({ spec, is_regenerating }) => (
        <div
          key={spec.id}
          onClick={() => setFocusedProposalId(spec.id)}
          className={
            rejectingIds.has(spec.id)
              ? "opacity-0 transition-opacity duration-200 pointer-events-none"
              : "animate-in fade-in-0 slide-in-from-top-2 duration-300"
          }
        >
          <ProposalWrapper
            spec={spec}
            onAccept={handleAccept}
            onReject={handleReject}
            onRefine={handleRefine}
            onDefer={deferProposal}
            isFocused={focusedProposalId === spec.id}
            isRegenerating={is_regenerating}
          >
            <WidgetSpecContent spec={spec} />
          </ProposalWrapper>
        </div>
      ))}

      {/* Deferred proposals tray (Paper Section 7.4: deferral without premature rejection) */}
      {deferredProposals.length > 0 && (
        <div className="rounded-md border border-dashed border-border bg-muted/25 overflow-hidden">
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDeferredOpen((v) => !v)}
              className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ClockIcon size={11} />
              <span>Deferred ({deferredProposals.length})</span>
              <span className="text-[9px]">{deferredOpen ? "▾" : "▸"}</span>
            </button>
            <button
              type="button"
              onClick={restoreAllDeferred}
              className="text-[11px] font-medium text-blue-600 hover:underline"
            >
              Review all
            </button>
          </div>
          {deferredOpen && (
            <div className="border-t border-border/50 px-2 py-1.5 space-y-1">
              {deferredProposals.map((spec) => (
                <div
                  key={spec.id}
                  className="flex items-center justify-between gap-2 text-xs py-0.5"
                >
                  <span className="truncate text-foreground/80">
                    {spec.category} — {spec.trigger_explanation}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => restoreDeferred(spec.id)}
                      className="text-[10px] text-blue-600 hover:underline"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissDeferred(spec.id)}
                      className="text-[10px] text-muted-foreground hover:text-destructive"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Attentional queue indicator */}
      {attentionalQueueCount > 0 && (
        <p className="text-[11px] text-muted-foreground/60 px-1">
          {attentionalQueueCount} more proposal{attentionalQueueCount > 1 ? "s" : ""} queued
        </p>
      )}

      {/* Committed widgets (with in-place Modify / Delete proposals per Paper Figure 1 & §4) */}
      {committedList.length > 0 && (
        <div
          key={activePaperId ?? "none"}
          className="flex flex-col gap-2 animate-in fade-in-0 duration-200"
        >
          {committedList.map((spec) => {
            const inPlaceProposal = inPlaceProposalByTargetId[spec.id];

            // When a modify or delete proposal targets this committed widget,
            // preview it IN-PLACE while keeping the committed widget intact until accepted!
            if (inPlaceProposal) {
              return (
                <div
                  key={spec.id}
                  className={
                    rejectingIds.has(inPlaceProposal.spec.id)
                      ? "opacity-0 transition-opacity duration-200 pointer-events-none"
                      : "animate-in fade-in-0 duration-200"
                  }
                >
                  <ProposalWrapper
                    spec={inPlaceProposal.spec}
                    onAccept={handleAccept}
                    onReject={handleReject}
                    onRefine={handleRefine}
                    isRegenerating={inPlaceProposal.is_regenerating}
                  >
                    <WidgetSpecContent spec={inPlaceProposal.spec} />
                  </ProposalWrapper>
                </div>
              );
            }

            return (
              <div
                key={spec.id}
                draggable
                onDragStart={() => setDraggedId(spec.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropReorder(spec.id)}
                onDragEnd={() => setDraggedId(null)}
                className="space-y-1 animate-in fade-in-0 duration-300"
              >
                <WidgetSpecContent
                  spec={spec}
                  committed
                  headerActions={
                    <>
                      <span
                        title="Drag to reorder"
                        className="flex items-center justify-center w-4 h-5 text-muted-foreground/35 hover:text-muted-foreground cursor-grab active:cursor-grabbing"
                      >
                        <GripVerticalIcon size={11} />
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWidgetId(
                            editingWidgetId === spec.id ? null : spec.id
                          );
                          setEditInstruction("");
                        }}
                        className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground/50 hover:text-foreground hover:bg-muted transition-colors"
                        title="Propose modification to this widget"
                      >
                        <PencilIcon size={10} />
                      </button>
                      <ProvenancePopover spec={spec} />
                      <button
                        type="button"
                        onClick={() => handleRemoveCommitted(spec.id)}
                        className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground/50 hover:text-foreground transition-colors"
                        title="Remove widget"
                      >
                        <span className="text-[10px] leading-none">✕</span>
                      </button>
                    </>
                  }
                />

                {/* Inline modification bar — routes through PCUI Proposal state! */}
                {editingWidgetId === spec.id && (
                  <div className="flex items-center gap-1 rounded border border-amber-300/70 bg-amber-50/50 dark:bg-amber-950/20 px-2 py-1.5">
                    <input
                      autoFocus
                      value={editInstruction}
                      onChange={(e) => setEditInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSubmitModifyCommitted(spec);
                        if (e.key === "Escape") setEditingWidgetId(null);
                      }}
                      placeholder="Propose change (e.g. add column, make compact)…"
                      className="flex-1 text-xs h-6 px-1.5 rounded border border-border bg-background outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      disabled={!editInstruction.trim()}
                      onClick={() => handleSubmitModifyCommitted(spec)}
                      className="text-xs font-medium text-amber-700 hover:text-amber-800 disabled:text-muted-foreground px-1"
                    >
                      Propose
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingWidgetId(null)}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!isGenerating &&
        proposalList.length === 0 &&
        committedList.length === 0 && (
          <p className="text-xs text-muted-foreground italic px-1">
            No widgets yet. Describe a widget below, select text in the paper, or
            read to receive proactive proposals.
          </p>
        )}
    </div>
  );
}

function WidgetSpecContent({
  spec,
  committed = false,
  headerActions,
}: {
  spec: WidgetSpec;
  committed?: boolean;
  headerActions?: ReactNode;
}) {
  if (spec.components.length === 0) return null;
  if (spec.components.length === 1) {
    return (
      <WidgetRenderer
        config={spec.components[0]?.config}
        spec={spec}
        committed={committed}
        headerActions={headerActions}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {spec.components.map((entry, idx) => (
        <WidgetRenderer
          key={idx}
          config={entry.config}
          spec={spec}
          committed={committed}
          headerActions={idx === 0 ? headerActions : undefined}
        />
      ))}
    </div>
  );
}

function WidgetRenderer({
  config,
  spec,
  committed = false,
  headerActions,
}: {
  config: ComponentConfig | undefined;
  spec?: WidgetSpec;
  committed?: boolean;
  headerActions?: ReactNode;
}) {
  if (!config) return null;

  switch (config.type) {
    case "panel-text":
      return <PanelText config={config} headerActions={headerActions} />;
    case "panel-table":
      return <PanelTable config={config} headerActions={headerActions} />;
    case "panel-list":
      return <PanelList config={config} headerActions={headerActions} />;
    case "panel-card":
      return <PanelCard config={config} headerActions={headerActions} />;
    case "panel-chart":
      return <PanelChart config={config} headerActions={headerActions} />;
    case "panel-timeline":
      return <PanelTimeline config={config} headerActions={headerActions} />;
    case "panel-progress":
      return <PanelProgress config={config} headerActions={headerActions} />;
    case "panel-canvas":
      return (
        <PanelCanvas
          config={config}
          spec={spec}
          committed={committed}
          headerActions={headerActions}
        />
      );
    case "panel-code":
      return <PanelCode config={config} headerActions={headerActions} />;
    case "panel-quiz":
      return <PanelQuiz config={config} headerActions={headerActions} />;
    default:
      return (
        <div className="rounded border border-dashed border-border bg-card overflow-hidden text-xs text-muted-foreground">
          {headerActions && (
            <div className="flex items-center justify-end gap-0.5 px-2 py-1 border-b border-border/50">
              {headerActions}
            </div>
          )}
          <div className="p-3">
            <span className="font-mono">{(config as ComponentConfig).type}</span>{" "}
            — surface widget
          </div>
        </div>
      );
  }
}
