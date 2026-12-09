"use client";

import { useState } from "react";
import { ProvenancePopover } from "@/components/proposal/ProvenancePopover";
import type { OverlayHighlightConfig, WidgetSpec } from "@/schemas/widget";

interface OverlayHighlightProps {
  config: OverlayHighlightConfig;
  parentSpec?: WidgetSpec;
  committed?: boolean;
  onRemove?: (id: string) => void;
}

export function OverlayHighlight({
  config,
  parentSpec,
  committed = false,
  onRemove,
}: OverlayHighlightProps) {
  const [tooltipVisible, setTooltipVisible] = useState(false);

  const opacity = committed ? 0.42 : 0.25;
  const bgColor = config.color ?? "#fde68a";

  return (
    <div
      className="absolute pointer-events-auto"
      style={{
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        cursor: config.tooltip_content || committed ? "pointer" : "default",
      }}
      onMouseEnter={() => setTooltipVisible(true)}
      onMouseLeave={() => setTooltipVisible(false)}
    >
      <div
        className="absolute inset-0 rounded-[2px]"
        style={{
          backgroundColor: bgColor,
          opacity,
          transition: "opacity 0.15s",
        }}
      />
      {tooltipVisible && (config.tooltip_content || (committed && parentSpec)) && (
        <div className="absolute bottom-full left-0 pb-1 z-30">
          <div className="rounded border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md max-w-[230px] whitespace-pre-wrap space-y-1">
            <div className="flex items-center justify-between gap-2">
              {config.label ? (
                <span className="font-semibold text-[10px] text-muted-foreground">
                  {config.label}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">Highlight</span>
              )}
              {committed && parentSpec && (
                <div className="flex items-center gap-0.5 shrink-0">
                  <ProvenancePopover spec={parentSpec} />
                  {onRemove && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(parentSpec.id);
                      }}
                      title="Remove highlight"
                      className="flex items-center justify-center w-4 h-4 rounded text-[10px] text-muted-foreground hover:text-destructive hover:bg-muted transition-colors"
                    >
                      ✕
                    </button>
                  )}
                </div>
              )}
            </div>
            {config.tooltip_content && (
              <p className="text-[11px] leading-snug">{config.tooltip_content}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
