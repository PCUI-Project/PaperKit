"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { PanelCardConfig } from "@/schemas/widget";

interface PanelCardProps {
  config: PanelCardConfig;
  headerActions?: ReactNode;
}

export function PanelCard({ config, headerActions }: PanelCardProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div
      className={cn(
        "w-full rounded-md border border-border bg-card overflow-hidden shadow-sm",
        config.variant === "citation" && "bg-muted/40",
      )}
    >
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
        <div className="px-3 pb-3 space-y-2">
          <p className="text-sm text-foreground/85 leading-relaxed whitespace-pre-wrap">
            {config.body}
          </p>

          {config.metadata && Object.keys(config.metadata).length > 0 && (
            <dl className="space-y-0.5 pt-1.5 border-t border-border/30">
              {Object.entries(config.metadata).map(([k, v]) => (
                <div key={k} className="flex gap-2 text-xs">
                  <dt className="font-medium text-muted-foreground shrink-0">{k}</dt>
                  <dd className="text-foreground/70 truncate">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
