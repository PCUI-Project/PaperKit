"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useDocumentStore } from "@/stores/documentStore";
import type { PanelTimelineConfig } from "@/schemas/widget";

interface PanelTimelineProps {
  config: PanelTimelineConfig;
  headerActions?: ReactNode;
}

export function PanelTimeline({ config, headerActions }: PanelTimelineProps) {
  const [collapsed, setCollapsed] = useState(false);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  function handleEventClick(regionId?: string) {
    if (!regionId) return;
    if (regionId.startsWith("p")) {
      requestScrollTo({ paragraphId: regionId });
    } else {
      requestScrollTo({ sectionId: regionId });
    }
  }

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-sm font-semibold text-foreground/75 truncate flex-1 min-w-0">
          {config.title}
        </span>
        {headerActions && (
          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
          </div>
        )}
        <span className="text-muted-foreground/50 text-[10px] shrink-0">
          {collapsed ? "▸" : "▾"}
        </span>
      </div>

      {!collapsed && (
        <div className="px-3 py-3">
          <ol className="relative border-l border-border/60 space-y-4 ml-2">
            {config.events.map((event, i) => (
              <li key={i} className="ml-4">
                <span className="absolute -left-[5px] flex h-2.5 w-2.5 items-center justify-center rounded-full bg-primary ring-2 ring-card" />

                <div
                  className={cn(
                    "group",
                    event.link_region && "cursor-pointer"
                  )}
                  onClick={() => handleEventClick(event.link_region)}
                >
                  <div className="flex items-baseline gap-2">
                    <span
                      className={cn(
                        "text-sm font-medium",
                        event.link_region &&
                          "text-primary group-hover:underline underline-offset-2"
                      )}
                    >
                      {event.label}
                    </span>
                    <span className="text-xs text-muted-foreground/60 font-mono">
                      {event.position}
                    </span>
                  </div>
                  {event.description && (
                    <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                      {event.description}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
