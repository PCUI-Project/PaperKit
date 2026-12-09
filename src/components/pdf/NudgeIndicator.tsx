"use client";

import { useState } from "react";
import type { NudgeSignal } from "@/stores/nudgeStore";

interface NudgeIndicatorProps {
  nudges: NudgeSignal[];
  page: number;
  onTrigger: (nudge: NudgeSignal) => Promise<void>;
  onDismiss: (nudgeId: string) => void;
}

const CATEGORY_COLOR: Record<string, string> = {
  glossary: "#a78bfa",
  summary: "#60a5fa",
  comparison: "#34d399",
  "cross-reference": "#fb923c",
  "timer-progress": "#f472b6",
};

export function NudgeIndicatorGroup({
  nudges,
  page,
  onTrigger,
  onDismiss,
}: NudgeIndicatorProps) {
  const pageNudges = nudges.filter(
    (n) => n.page === page || (page === 1 && n.page === 0)
  );

  if (pageNudges.length === 0) return null;

  return (
    <>
      {pageNudges.map((nudge, i) => (
        <NudgeDot
          key={nudge.id}
          nudge={nudge}
          topOffset={Math.max(24, 24 + i * 28)}
          onTrigger={onTrigger}
          onDismiss={onDismiss}
        />
      ))}
    </>
  );
}

function NudgeDot({
  nudge,
  topOffset,
  onTrigger,
  onDismiss,
}: {
  nudge: NudgeSignal;
  topOffset: number;
  onTrigger: (nudge: NudgeSignal) => Promise<void>;
  onDismiss: (id: string) => void;
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [showTooltip, setShowTooltip] = useState(false);

  const color = CATEGORY_COLOR[nudge.category] ?? "#60a5fa";
  const label = categoryLabel(nudge.category);

  async function handleClick() {
    if (isLoading) return;
    setIsLoading(true);
    try {
      await onTrigger(nudge);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div
      className="absolute"
      style={{ right: -28, top: topOffset, zIndex: 20 }}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        className="relative flex items-center justify-center w-5 h-5 rounded-full focus:outline-none"
        style={{ backgroundColor: color }}
        title={`AI suggestion: ${label} — click to preview proposal`}
      >
        {!isLoading && (
          <span
            className="absolute inset-0 rounded-full animate-ping opacity-60"
            style={{ backgroundColor: color }}
          />
        )}
        {isLoading && (
          <span className="w-2 h-2 rounded-full border border-white border-t-transparent animate-spin" />
        )}
      </button>

      {showTooltip && (
        <div
          className="absolute right-7 top-0 bg-popover border border-border rounded-md shadow-lg px-2.5 py-2 w-max max-w-[220px] text-[11px] z-30"
          onMouseEnter={() => setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
        >
          <p className="font-medium text-foreground">{label} suggestion</p>
          <p className="text-muted-foreground mt-0.5 leading-snug">
            {nudge.reason ?? `Preview a ${label.toLowerCase()} widget proposal`}
          </p>
          <div className="flex gap-1 mt-1.5">
            <button
              type="button"
              onClick={handleClick}
              disabled={isLoading}
              className="flex-1 text-[10px] bg-primary text-primary-foreground rounded px-1.5 py-0.5 hover:opacity-90 disabled:opacity-50"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => onDismiss(nudge.id)}
              className="text-[10px] text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-muted"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function categoryLabel(category: string): string {
  switch (category) {
    case "glossary":
      return "Glossary";
    case "summary":
      return "Summary";
    case "comparison":
      return "Comparison";
    case "cross-reference":
      return "Cross-Reference";
    case "timer-progress":
      return "Reading Progress";
    default:
      return "Widget";
  }
}
