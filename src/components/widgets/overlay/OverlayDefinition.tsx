"use client";

import { useRef, useState } from "react";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { useDocumentStore } from "@/stores/documentStore";
import * as decision from "@/lib/decision";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import { GripVerticalIcon } from "lucide-react";
import type {
  OverlayDefinitionConfig,
  WidgetSpec,
  PanelCardConfig,
} from "@/schemas/widget";

interface OverlayDefinitionProps {
  config: OverlayDefinitionConfig;
  /** Parent WidgetSpec — needed for pin-to-panel, provenance, reposition, and remove */
  parentSpec?: WidgetSpec;
  committed?: boolean;
  onRemove?: (id: string) => void;
  onReposition?: (spec: WidgetSpec, deltaX: number, deltaY: number) => void;
}

export function OverlayDefinition({
  config,
  parentSpec,
  committed = false,
  onRemove,
  onReposition,
}: OverlayDefinitionProps) {
  const [expanded, setExpanded] = useState(!committed);
  const [pinned, setPinned] = useState(false);
  const [dragDelta, setDragDelta] = useState<{ x: number; y: number } | null>(null);
  const dragMovedRef = useRef(false);
  const addProposal = useProposalStore((s) => s.addProposal);

  async function handlePinToPanel() {
    if (!parentSpec || pinned) return;
    const cardConfig: PanelCardConfig = {
      type: "panel-card",
      variant: "summary",
      title: config.term,
      body: config.definition,
      metadata: config.source_description
        ? { Source: config.source_description }
        : undefined,
    };
    const panelSpec: WidgetSpec = {
      ...parentSpec,
      id: crypto.randomUUID(),
      operation: "add",
      target_widget_id: null,
      change_summary: [],
      components: [{ config: cardConfig }],
      position: { placement: "panel", order: 0, height: 4 },
      trigger_explanation: `Pinned definition of "${config.term}" to widget panel`,
      provenance: {
        ...parentSpec.provenance,
        source: "user",
        committed_at: null,
        created_at: new Date().toISOString(),
        refinement_chain: [],
      },
    };
    setPinned(true);

    // Study Mode C2 (Auto-GenUI): apply immediately instead of surfacing a proposal
    const { studyModeActive, studyCondition } = useMetricsStore.getState();
    if (studyModeActive && studyCondition === "auto-genui") {
      const docState = useDocumentStore.getState();
      await decision.accept(panelSpec, new Date().toISOString(), {
        activePaperId: docState.activePaperId ?? parentSpec.anchor.paper_id,
        visibleSectionId: docState.visibleSectionId,
        scrollPosition: docState.scrollPosition,
      });
      return;
    }

    addProposal(panelSpec);
  }

  /**
   * Scenario S1 (Appendix A.1): Committed inline definition cards are repositionable.
   * Dragging the grip handle updates position.offset and persists to SQLite.
   */
  function handleDragStart(e: React.PointerEvent) {
    if (!committed || !parentSpec || !onReposition) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    dragMovedRef.current = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragMovedRef.current = true;
        setDragDelta({ x: dx, y: dy });
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      setDragDelta(null);
      if (dragMovedRef.current && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
        onReposition(parentSpec, Math.round(dx), Math.round(dy));
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <div
      className="pointer-events-auto relative"
      style={
        dragDelta
          ? { transform: `translate(${dragDelta.x}px, ${dragDelta.y}px)`, zIndex: 40 }
          : undefined
      }
    >
      {/* Anchor pill (with drag handle when committed) */}
      <div className="inline-flex items-center rounded border border-amber-400 bg-amber-50 text-amber-800 shadow-sm overflow-hidden">
        {committed && parentSpec && onReposition && (
          <span
            onPointerDown={handleDragStart}
            title="Drag to reposition definition card"
            className="flex items-center justify-center px-0.5 py-0.5 text-amber-700/60 hover:text-amber-900 hover:bg-amber-100 cursor-grab active:cursor-grabbing"
          >
            <GripVerticalIcon size={10} />
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            if (dragMovedRef.current) {
              dragMovedRef.current = false;
              return;
            }
            setExpanded((v) => !v);
          }}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium hover:bg-amber-100 transition-colors"
          title={`Definition: ${config.term}`}
        >
          <span className="text-[9px]">📖</span>
          <span className="max-w-[130px] truncate">{config.term}</span>
        </button>
      </div>

      {/* Expanded definition card */}
      {expanded && (
        <div className="absolute left-0 top-full mt-1 z-30 w-64 bg-popover border border-border rounded-md shadow-xl p-2.5 flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-1">
            <div className="flex items-center gap-1 min-w-0">
              {committed && parentSpec && onReposition && (
                <span
                  onPointerDown={handleDragStart}
                  title="Drag to reposition"
                  className="text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVerticalIcon size={11} />
                </span>
              )}
              <span className="text-xs font-semibold text-foreground leading-tight truncate">
                {config.term}
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {committed && parentSpec && <ProvenancePopover spec={parentSpec} />}
              {committed && parentSpec && onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(parentSpec.id)}
                  title="Remove definition"
                  className="flex items-center justify-center w-5 h-5 rounded text-[10px] text-muted-foreground hover:text-destructive hover:bg-muted transition-colors"
                >
                  ✕
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpanded(false)}
                title="Collapse"
                className="text-[10px] text-muted-foreground hover:text-foreground leading-none px-1"
              >
                –
              </button>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground leading-snug">
            {config.definition}
          </p>

          {config.source_description && (
            <p className="text-[10px] text-muted-foreground/70 italic">
              {config.source_description}
            </p>
          )}

          {committed && parentSpec && (
            <button
              type="button"
              onClick={handlePinToPanel}
              disabled={pinned}
              className="self-start text-[10px] text-blue-600 hover:underline disabled:text-muted-foreground disabled:no-underline mt-0.5"
            >
              {pinned ? "✓ Sent to panel" : "📌 Pin to panel"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
