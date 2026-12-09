"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useDocumentStore } from "@/stores/documentStore";
import type { PanelProgressConfig } from "@/schemas/widget";

interface PanelProgressProps {
  config: PanelProgressConfig;
  headerActions?: ReactNode;
}

export function PanelProgress({ config, headerActions }: PanelProgressProps) {
  const [collapsed, setCollapsed] = useState(false);
  const currentPage = useDocumentStore((s) => s.currentPage);
  const maxPageReached = useDocumentStore((s) => s.maxPageReached);
  const numPages = useDocumentStore((s) => s.numPages);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const visitedSectionIds = useDocumentStore((s) => s.visitedSectionIds);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  const totalPages = Math.max(
    numPages,
    config.sections.reduce((max, s) => Math.max(max, s.page_end), 1)
  );

  function isActive(s: (typeof config.sections)[0]) {
    if (visibleSectionId && s.section_id === visibleSectionId) return true;
    return currentPage >= s.page_start && currentPage <= s.page_end;
  }

  function isRead(s: (typeof config.sections)[0]) {
    if (isActive(s)) return false;
    return (
      maxPageReached > s.page_end ||
      (visitedSectionIds.includes(s.section_id) && currentPage > s.page_start)
    );
  }

  function progressPercent(s: (typeof config.sections)[0]) {
    if (isRead(s)) return 100;
    if (!isActive(s)) return 0;
    const span = Math.max(1, s.page_end - s.page_start + 1);
    const offset = Math.max(0, currentPage - s.page_start + 1);
    return Math.min(100, Math.round((offset / span) * 100));
  }

  const remainingMinutes = config.sections.reduce((acc, s) => {
    if (isRead(s)) return acc;
    const mins = s.estimated_minutes ?? 2;
    if (isActive(s)) return acc + Math.max(1, Math.round(mins * 0.5));
    return acc + mins;
  }, 0);

  if (config.variant === "minimap") {
    return (
      <MinimapVariant
        config={config}
        currentPage={currentPage}
        totalPages={totalPages}
        remainingMinutes={remainingMinutes}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        onJump={(section) =>
          requestScrollTo({
            sectionId: section.section_id,
            page: section.page_start,
          })
        }
        isActive={isActive}
        isRead={isRead}
        headerActions={headerActions}
      />
    );
  }

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-1.5 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-sm font-semibold text-foreground/75 truncate flex-1 min-w-0">
          Reading Progress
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
        <div className="px-3 py-2 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground/75 pb-1 border-b border-border/40">
            <span>
              Page {Math.min(currentPage, totalPages)} of {totalPages}
            </span>
            <span>~{remainingMinutes}m remaining</span>
          </div>
          {config.sections.map((section) => {
            const pct = progressPercent(section);
            const active = isActive(section);
            const read = isRead(section);
            return (
              <div
                key={section.section_id}
                className="space-y-0.5 cursor-pointer group"
                onClick={() =>
                  requestScrollTo({
                    sectionId: section.section_id,
                    page: section.page_start,
                  })
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "text-xs truncate group-hover:text-foreground transition-colors",
                      active
                        ? "text-foreground font-medium"
                        : read
                          ? "text-muted-foreground line-through decoration-muted-foreground/40"
                          : "text-muted-foreground"
                    )}
                  >
                    {section.name}
                  </span>
                  <span className="text-[10px] text-muted-foreground/60 font-mono shrink-0">
                    {read
                      ? "read"
                      : section.estimated_minutes != null
                        ? `~${section.estimated_minutes}m · p.${section.page_start}`
                        : `pp.${section.page_start}–${section.page_end}`}
                  </span>
                </div>
                <div className="h-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      read
                        ? "bg-primary/55"
                        : active
                          ? "bg-primary"
                          : "bg-transparent"
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MinimapVariant({
  config,
  currentPage,
  totalPages,
  remainingMinutes,
  collapsed,
  setCollapsed,
  onJump,
  isActive,
  isRead,
  headerActions,
}: {
  config: PanelProgressConfig;
  currentPage: number;
  totalPages: number;
  remainingMinutes: number;
  collapsed: boolean;
  setCollapsed: (fn: (c: boolean) => boolean) => void;
  onJump: (s: (typeof config.sections)[0]) => void;
  isActive: (s: (typeof config.sections)[0]) => boolean;
  isRead: (s: (typeof config.sections)[0]) => boolean;
  headerActions?: ReactNode;
}) {
  const overallPct = Math.min(
    100,
    totalPages > 0 ? Math.round((currentPage / totalPages) * 100) : 0
  );

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <div className="flex-1 min-w-0 h-1.5 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${overallPct}%` }}
          />
        </div>
        {headerActions && (
          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
          </div>
        )}
        <span className="text-[10px] font-mono text-muted-foreground/70 shrink-0">
          {overallPct}% · ~{remainingMinutes}m
        </span>
        <span className="text-muted-foreground/50 text-[10px] shrink-0">
          {collapsed ? "▸" : "▾"}
        </span>
      </div>

      {!collapsed && (
        <div className="flex gap-1 px-3 py-2">
          {config.sections.map((section) => (
            <div
              key={section.section_id}
              title={`${section.name} (p.${section.page_start}${section.estimated_minutes ? `, ~${section.estimated_minutes}m` : ""})`}
              className={cn(
                "h-3 flex-1 rounded-sm cursor-pointer transition-colors hover:opacity-80",
                isRead(section)
                  ? "bg-primary/50"
                  : isActive(section)
                    ? "bg-primary"
                    : "bg-muted"
              )}
              onClick={() => onJump(section)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
