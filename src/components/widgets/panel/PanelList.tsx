"use client";

import { useState, type ReactNode } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { useDocumentStore } from "@/stores/documentStore";
import { BookOpenIcon, ArrowUpRightIcon } from "lucide-react";
import type { PanelListConfig } from "@/schemas/widget";

interface PanelListProps {
  config: PanelListConfig;
  headerActions?: ReactNode;
}

export function PanelList({ config, headerActions }: PanelListProps) {
  const [collapsed, setCollapsed] = useState(false);
  const openPaper = useDocumentStore((s) => s.openPaper);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  const defaultValue = config.default_expanded
    ? config.items.map((_, i) => i)
    : [];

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
        <div className="px-1">
          <Accordion multiple defaultValue={defaultValue}>
            {config.items.map((item, i) => (
              <AccordionItem
                key={i}
                value={i}
                className="border-b border-border/50 last:border-0"
              >
                <AccordionTrigger className="px-2 py-1.5 text-sm hover:no-underline [&>svg]:h-3 [&>svg]:w-3">
                  <span className="flex items-center gap-1.5 text-left min-w-0">
                    {item.relevance && (
                      <span
                        className={
                          item.relevance === "high"
                            ? "w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                            : item.relevance === "medium"
                              ? "w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              : "w-1.5 h-1.5 rounded-full bg-muted-foreground/40 shrink-0"
                        }
                        title={`Relevance: ${item.relevance}`}
                      />
                    )}
                    <span className="truncate">{item.title}</span>
                    {item.in_library && (
                      <Badge
                        variant="secondary"
                        className="text-[9px] px-1 py-0 h-4 shrink-0"
                      >
                        In library
                      </Badge>
                    )}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="px-2 pb-2 space-y-1.5">
                  <p className="text-xs text-foreground/80 leading-relaxed">
                    {item.body}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {item.tags && item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className="text-[9px] px-1 py-0 h-4"
                          >
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 ml-auto">
                      {item.link_region && (
                        <button
                          type="button"
                          onClick={() =>
                            item.link_region!.startsWith("p")
                              ? requestScrollTo({ paragraphId: item.link_region })
                              : requestScrollTo({ sectionId: item.link_region })
                          }
                          className="inline-flex items-center gap-0.5 text-[10px] text-primary hover:underline"
                        >
                          <span>Jump</span>
                          <ArrowUpRightIcon size={10} />
                        </button>
                      )}
                      {item.link_paper_id && (
                        <button
                          type="button"
                          onClick={() => openPaper(item.link_paper_id!)}
                          className="inline-flex items-center gap-0.5 text-[10px] text-blue-600 hover:underline"
                        >
                          <BookOpenIcon size={10} />
                          <span>Open paper</span>
                        </button>
                      )}
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      )}
    </div>
  );
}
