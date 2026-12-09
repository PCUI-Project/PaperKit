"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import type { WidgetSpec } from "@/schemas/widget";

interface ProposalWrapperProps {
  spec: WidgetSpec;
  children: React.ReactNode;
  onAccept: (spec: WidgetSpec) => Promise<void>;
  onReject: (id: string) => void;
  onRefine: (spec: WidgetSpec, refinementText: string) => Promise<void>;
  onDefer?: (id: string) => void;
  isFocused?: boolean;
  isRegenerating?: boolean;
  /**
   * "full"    — full-width control bar below the widget (default, panel widgets)
   * "compact" — icon-only floating badge (overlay widgets)
   * "margin"  — full-height layout-affecting margin column ghost preview (Scenario S3)
   */
  variant?: "full" | "compact" | "margin";
  /**
   * When set (PDF ghost highlight overlays), parent spans full page width; highlight is
   * anchored at `left`/`width` and compact controls sit in the right margin.
   */
  compactAnchor?: { left: number; width: number; height: number };
}

/**
 * PCUI Ghost Wrapper for proposed widgets across ALL THREE operations (Paper Figure 1 & §3):
 *  - add:    dashed blue border, semi-transparent ghost preview
 *  - modify: dashed amber/blue border, in-place preview + "Changes:" summary surfaced for review
 *  - delete: dashed red border, "Propose Deletion" translucent overlay preserving spatial memory
 */
export function ProposalWrapper({
  spec,
  children,
  onAccept,
  onReject,
  onRefine,
  onDefer,
  isFocused = false,
  isRegenerating = false,
  variant = "full",
  compactAnchor,
}: ProposalWrapperProps) {
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineText, setRefineText] = useState("");
  const [showChanges, setShowChanges] = useState(true);
  const [isPending, startTransition] = useTransition();

  const busy = isPending || isRegenerating;
  const operation = spec.operation ?? "add";
  const isModify = operation === "modify";
  const isDelete = operation === "delete";

  function handleAccept() {
    startTransition(async () => {
      await onAccept(spec);
    });
  }

  function handleRefineSubmit() {
    if (!refineText.trim()) return;
    const text = refineText;
    setRefineText("");
    setRefineOpen(false);
    startTransition(async () => {
      await onRefine(spec, text);
    });
  }

  // --- Compact variant (PDF overlay widgets) ---
  if (variant === "compact") {
    const marginControls = !refineOpen ? (
      <div className="flex flex-row items-center gap-0.5 bg-background/90 rounded-full p-0.5 shadow-sm border border-border/60">
        <button
          type="button"
          onClick={() => setRefineOpen(true)}
          disabled={busy}
          title={`Refine: ${spec.trigger_explanation}`}
          className="w-5 h-5 rounded-full bg-blue-100 border border-blue-300 text-blue-700 text-[9px] flex items-center justify-center hover:bg-blue-200 transition-colors shrink-0"
        >
          ✏
        </button>
        <button
          type="button"
          onClick={() => onReject(spec.id)}
          disabled={busy}
          title="Reject"
          className="w-5 h-5 rounded-full bg-red-50 border border-red-300 text-red-600 text-[9px] flex items-center justify-center hover:bg-red-100 transition-colors shrink-0"
        >
          ✕
        </button>
        <button
          type="button"
          onClick={handleAccept}
          disabled={busy}
          title={isDelete ? "Confirm deletion" : "Accept"}
          className={cn(
            "w-5 h-5 rounded-full text-white text-[9px] flex items-center justify-center transition-colors shrink-0",
            isDelete ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"
          )}
        >
          {isPending ? "…" : "✓"}
        </button>
      </div>
    ) : (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-1 bg-popover border border-border rounded shadow-md px-1.5 py-1">
          <input
            autoFocus
            value={refineText}
            onChange={(e) => setRefineText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRefineSubmit();
              if (e.key === "Escape") {
                setRefineOpen(false);
                setRefineText("");
              }
            }}
            placeholder="Refine…"
            className="w-28 text-[10px] h-4 px-1 rounded border border-blue-300 bg-background outline-none"
          />
          <button
            type="button"
            onClick={handleRefineSubmit}
            disabled={!refineText.trim()}
            className="text-[10px] text-blue-600 hover:text-blue-800 disabled:text-muted-foreground"
          >
            Go
          </button>
          <button
            type="button"
            onClick={() => {
              setRefineOpen(false);
              setRefineText("");
            }}
            className="text-[10px] text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
      </div>
    );

    if (compactAnchor) {
      return (
        <div className="relative h-full w-full">
          {isRegenerating && (
            <div
              className="absolute z-10 flex items-center justify-center rounded bg-background/70"
              style={{
                left: compactAnchor.left,
                width: Math.max(compactAnchor.width, 20),
                top: 0,
                height: "100%",
              }}
            >
              <span className="text-[10px] text-blue-500 animate-pulse">…</span>
            </div>
          )}

          <div
            className={cn(
              "absolute rounded border-2 border-dashed pointer-events-auto",
              isDelete
                ? "border-red-400"
                : isModify
                  ? "border-amber-400"
                  : "border-blue-400",
              "opacity-55 hover:opacity-90 transition-opacity duration-200",
              busy && "pointer-events-none opacity-20"
            )}
            style={{
              left: compactAnchor.left,
              width: Math.max(compactAnchor.width, 20),
              top: 0,
              height: "100%",
            }}
          >
            <div className="pointer-events-none select-none h-full w-full">
              {children}
            </div>
          </div>

          <div
            className="absolute z-20 flex flex-col items-end justify-center pointer-events-auto"
            style={{ right: 8, top: 0, height: "100%" }}
          >
            {marginControls}
          </div>
        </div>
      );
    }

    return (
      <div
        className={cn(
          "relative rounded border-2 border-dashed p-0.5",
          isDelete
            ? "border-red-400 bg-red-500/5"
            : isModify
              ? "border-amber-400 bg-amber-500/5"
              : "border-blue-400",
          "opacity-65 hover:opacity-95 transition-opacity duration-200",
          busy && "pointer-events-none opacity-20"
        )}
      >
        {isRegenerating && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded bg-background/70">
            <span className="text-[10px] text-blue-500 animate-pulse">…</span>
          </div>
        )}

        {isDelete && (
          <div className="mb-0.5 px-1.5 py-0.5 rounded bg-red-600/90 text-white text-[9px] font-semibold text-center pointer-events-none">
            Propose Deletion
          </div>
        )}

        {isModify && spec.change_summary.length > 0 && (
          <div className="mb-0.5 px-1.5 py-0.5 rounded bg-amber-50/90 dark:bg-amber-950/60 border border-amber-300/70 text-[9px] text-amber-900 dark:text-amber-200 max-w-[200px] pointer-events-none">
            <span className="font-semibold">Changes: </span>
            {spec.change_summary.join("; ")}
          </div>
        )}

        <div className={cn("pointer-events-none select-none", isDelete && "opacity-45")}>
          {children}
        </div>

        <div className="absolute -top-6 right-0 z-20">{marginControls}</div>
      </div>
    );
  }

  // --- Shared control footer for "full" and "margin" variants ---
  const borderClass = isDelete
    ? "border-red-400 bg-red-500/5"
    : isModify
      ? "border-amber-500 bg-amber-500/5"
      : "border-blue-500 bg-blue-500/3";

  const footerClass = isDelete
    ? "bg-red-50/70 dark:bg-red-950/30 border-red-200/70 dark:border-red-800/50"
    : isModify
      ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-800/50"
      : "bg-blue-50/60 dark:bg-blue-950/30 border-blue-200/70 dark:border-blue-800/50";

  const controlBar = (
    <div className={cn("flex items-center gap-1.5 px-2.5 py-1.5 border-t shrink-0", footerClass)}>
      {!refineOpen ? (
        <>
          <button
            type="button"
            className="text-xs text-blue-600/80 hover:text-blue-700 transition-colors disabled:opacity-40"
            onClick={() => setRefineOpen(true)}
            disabled={busy}
          >
            Refine
          </button>
          {onDefer && (
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
              onClick={() => onDefer(spec.id)}
              disabled={busy}
              title="Defer proposal for later review (Shortcut: D)"
            >
              Later
            </button>
          )}
          <ProvenancePopover spec={spec} />
          <div className="flex-1" />
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-red-500 transition-colors disabled:opacity-40"
            onClick={() => onReject(spec.id)}
            disabled={busy}
            title="Dismiss proposal (Shortcut: X)"
          >
            {isModify || isDelete ? "Keep Original" : "Dismiss"}
          </button>
          <button
            type="button"
            className={cn(
              "text-xs font-medium text-white rounded-full px-2.5 py-0.5 transition-colors disabled:opacity-40",
              isDelete
                ? "bg-red-600 hover:bg-red-700"
                : isModify
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-blue-600 hover:bg-blue-700"
            )}
            onClick={handleAccept}
            disabled={busy}
            title="Accept proposal (Shortcut: A)"
          >
            {isPending
              ? "…"
              : isDelete
                ? "Confirm Delete"
                : isModify
                  ? "Apply Change"
                  : "Accept"}
          </button>
        </>
      ) : (
        <div className="flex items-center gap-1 w-full">
          <input
            autoFocus
            value={refineText}
            onChange={(e) => setRefineText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRefineSubmit();
              if (e.key === "Escape") {
                setRefineOpen(false);
                setRefineText("");
              }
            }}
            placeholder="Describe refinement…"
            className="flex-1 text-xs h-6 px-2 rounded border border-border bg-background outline-none focus:border-blue-400"
          />
          <button
            type="button"
            className="text-xs font-medium text-blue-600 hover:text-blue-700 disabled:text-muted-foreground transition-colors"
            onClick={handleRefineSubmit}
            disabled={!refineText.trim()}
          >
            Go
          </button>
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground transition-colors px-0.5"
            onClick={() => {
              setRefineOpen(false);
              setRefineText("");
            }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );

  // --- Margin variant (Scenario S3 layout-affecting column preview) ---
  if (variant === "margin") {
    return (
      <div
        className={cn(
          "relative flex flex-col h-full w-full border-2 border-dashed",
          borderClass,
          "opacity-65 hover:opacity-90 transition-opacity duration-200",
          busy && "pointer-events-none opacity-30"
        )}
        title={spec.trigger_explanation}
      >
        <div
          className={cn(
            "px-2.5 py-1 text-[10px] font-medium border-b flex items-center justify-between shrink-0",
            isDelete
              ? "bg-red-50/80 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200/70"
              : isModify
                ? "bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200/70"
                : "bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200/70"
          )}
        >
          <span>
            {isDelete
              ? "Propose Deletion · Margin Column"
              : isModify
                ? "Proposed Modification · Margin Column"
                : "Proposed Layout Reflow · Margin Column"}
          </span>
          <span className="font-mono opacity-75">Preview</span>
        </div>

        {isModify && spec.change_summary.length > 0 && (
          <div className="px-2.5 py-1.5 bg-amber-50/60 dark:bg-amber-950/30 border-b border-amber-200/50 text-[11px] text-amber-900 dark:text-amber-200 space-y-0.5 shrink-0">
            <div className="font-semibold text-[10px] uppercase tracking-wide opacity-75">
              Changes
            </div>
            <ul className="list-disc list-inside space-y-0.5">
              {spec.change_summary.map((chg, idx) => (
                <li key={idx} className="leading-snug">
                  {chg}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="relative flex-1 min-h-0 overflow-hidden">
          <div
            className={cn(
              "h-full pointer-events-none select-none overflow-hidden",
              isDelete && "opacity-45"
            )}
          >
            {children}
          </div>
          {isDelete && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
              <span className="px-2.5 py-1 rounded-full bg-red-600/90 text-white text-[11px] font-semibold shadow-sm">
                Propose Deletion
              </span>
            </div>
          )}
        </div>
        {controlBar}
      </div>
    );
  }

  // --- Full variant (panel widgets: Add, Modify, Delete) ---
  return (
    <div
      role="region"
      aria-label={`Proposed ${operation} for ${spec.category}: ${spec.trigger_explanation}. Press A to accept, X to dismiss, or D to defer.`}
      className={cn(
        "relative rounded-md border-2 border-dashed overflow-hidden",
        borderClass,
        isFocused && "ring-2 ring-blue-400/50",
        "opacity-60 hover:opacity-90 transition-opacity duration-200",
        busy && "pointer-events-none opacity-30"
      )}
      title={spec.trigger_explanation}
    >
      {/* Top status bar for AI-initiated explanation or Modify/Delete context */}
      {(isModify || isDelete || spec.provenance.source === "system") && (
        <div
          className={cn(
            "px-2.5 py-1 text-[10px] flex items-center justify-between gap-2 border-b",
            isDelete
              ? "bg-red-50/80 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200/60"
              : isModify
                ? "bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200/60"
                : "bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border-blue-200/60"
          )}
        >
          <span className="truncate font-medium">
            {isDelete
              ? "Propose Deletion"
              : isModify
                ? "Proposed Modification"
                : spec.trigger_explanation}
          </span>
          {isModify && spec.change_summary.length > 0 && (
            <button
              type="button"
              onClick={() => setShowChanges((v) => !v)}
              className="shrink-0 underline underline-offset-2 opacity-80 hover:opacity-100"
            >
              {showChanges ? "Hide changes" : "Changes"}
            </button>
          )}
        </div>
      )}

      {/* Changes surfaced for review (Paper Figure 1) */}
      {isModify && showChanges && spec.change_summary.length > 0 && (
        <div className="px-2.5 py-1.5 bg-amber-50/60 dark:bg-amber-950/30 border-b border-amber-200/50 text-[11px] text-amber-900 dark:text-amber-200 space-y-0.5">
          <div className="font-semibold text-[10px] uppercase tracking-wide opacity-75">
            Changes
          </div>
          <ul className="list-disc list-inside space-y-0.5">
            {spec.change_summary.map((chg, idx) => (
              <li key={idx} className="leading-snug">
                {chg}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isRegenerating && (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-md bg-background/70">
          <span className="text-xs text-muted-foreground animate-pulse">
            Regenerating…
          </span>
        </div>
      )}

      {/* Content preview + translucent "Propose Deletion" badge per Paper Figure 1 */}
      <div className="relative">
        <div className={cn("pointer-events-none select-none", isDelete && "opacity-45")}>
          {children}
        </div>
        {isDelete && (
          <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
            <span className="px-2.5 py-1 rounded-full bg-red-600/90 text-white text-[11px] font-semibold shadow-sm">
              Propose Deletion
            </span>
          </div>
        )}
      </div>

      {controlBar}
    </div>
  );
}
