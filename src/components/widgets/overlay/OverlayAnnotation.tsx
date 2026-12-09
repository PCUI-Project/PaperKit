"use client";

import { useState } from "react";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import type { OverlayAnnotationConfig, WidgetSpec } from "@/schemas/widget";

interface OverlayAnnotationProps {
  config: OverlayAnnotationConfig;
  parentSpec?: WidgetSpec;
  committed?: boolean;
  onRemove?: (id: string) => void;
}

export function OverlayAnnotation({
  config,
  parentSpec,
  committed = false,
  onRemove,
}: OverlayAnnotationProps) {
  const [expanded, setExpanded] = useState(false);

  const accent = config.color ?? "#60a5fa";

  return (
    <div className="pointer-events-auto relative flex items-start gap-1">
      {/* Margin indicator bar */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        title="Margin annotation — click to toggle"
        className="flex flex-col items-center gap-0.5 group"
        style={{ opacity: committed ? 1 : 0.7 }}
      >
        <div
          className="w-1.5 rounded-full transition-all duration-150 group-hover:w-2"
          style={{
            backgroundColor: accent,
            height: 22,
            minHeight: 14,
          }}
        />
        <span className="text-[8px] leading-none" style={{ color: accent }}>
          ✎
        </span>
      </button>

      {/* Expanded note opens to the LEFT so it never clips off the right PDF edge */}
      {expanded && (
        <div className="absolute right-full mr-1.5 top-0 z-30 w-60 bg-popover border border-border rounded-md shadow-xl p-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span
              className="text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: accent }}
            >
              Margin Note
            </span>
            <div className="flex items-center gap-0.5">
              {committed && parentSpec && <ProvenancePopover spec={parentSpec} />}
              {committed && parentSpec && onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(parentSpec.id)}
                  title="Remove annotation"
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

          <p className="text-xs text-foreground leading-snug whitespace-pre-wrap">
            {config.content}
          </p>

          {config.tags && config.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-0.5">
              {config.tags.map((tag) => (
                <span
                  key={tag}
                  className="px-1.5 py-0.5 rounded text-[9px] bg-muted text-muted-foreground"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
