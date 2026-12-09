"use client";

import { XIcon, Columns2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PaperListItem } from "@/app/actions/getDocument";

interface PdfTabsProps {
  openTabIds: string[];
  activePaperId: string | null;
  splitPaperId: string | null;
  papers: PaperListItem[];
  onSwitch: (paperId: string) => void;
  onClose: (paperId: string) => void;
  onToggleSplit: () => void;
}

export function PdfTabs({
  openTabIds,
  activePaperId,
  splitPaperId,
  papers,
  onSwitch,
  onClose,
  onToggleSplit,
}: PdfTabsProps) {
  const paperMap = Object.fromEntries(papers.map((p) => [p.id, p]));

  if (openTabIds.length === 0) return null;

  return (
    <div className="flex items-center border-b border-border bg-background shrink-0 overflow-x-auto">
      <div className="flex items-center min-w-0 flex-1">
        {openTabIds.map((id) => {
          const paper = paperMap[id];
          const isActive = id === activePaperId;
          return (
            <button
              key={id}
              onClick={() => onSwitch(id)}
              className={cn(
                "group flex items-center gap-1.5 px-3 py-2 text-xs border-r border-border shrink-0 max-w-[200px] transition-colors",
                isActive
                  ? "bg-background text-foreground font-medium border-b-2 border-b-primary -mb-px"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <span className="truncate">
                {paper ? paper.title : id}
              </span>
              {openTabIds.length > 1 && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.stopPropagation();
                      onClose(id);
                    }
                  }}
                  className="ml-0.5 opacity-0 group-hover:opacity-100 rounded hover:bg-muted-foreground/20 p-0.5 transition-opacity"
                  aria-label={`Close ${paper?.title ?? id}`}
                >
                  <XIcon size={10} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Split view toggle — only show when 2+ tabs are open */}
      {openTabIds.length >= 2 && (
        <button
          onClick={onToggleSplit}
          title={splitPaperId ? "Exit split view" : "Split view"}
          className={cn(
            "shrink-0 flex items-center gap-1 px-2 py-2 text-xs transition-colors border-l border-border",
            splitPaperId
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
        >
          <Columns2Icon size={13} />
          <span className="hidden sm:inline">{splitPaperId ? "Exit split" : "Split"}</span>
        </button>
      )}
    </div>
  );
}
