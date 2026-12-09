"use client";

import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { useDocumentStore } from "@/stores/documentStore";
import { CheckIcon, CopyIcon, ArrowUpRightIcon } from "lucide-react";
import type { PanelCodeConfig } from "@/schemas/widget";

interface PanelCodeProps {
  config: PanelCodeConfig;
  headerActions?: ReactNode;
}

export function PanelCode({ config, headerActions }: PanelCodeProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  function handleCopy() {
    navigator.clipboard?.writeText(config.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-mono shrink-0">
          {config.language}
        </Badge>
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
        <div className="p-2.5 space-y-2">
          <div className="relative rounded border border-border/70 bg-muted/50 overflow-hidden">
            <button
              type="button"
              onClick={handleCopy}
              title="Copy code"
              className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded bg-background/80 border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
            >
              {copied ? <CheckIcon size={10} /> : <CopyIcon size={10} />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <pre className="p-2.5 pr-16 overflow-x-auto text-[11px] leading-relaxed font-mono text-foreground/90">
              <code>{config.code}</code>
            </pre>
          </div>

          {(config.explanation || config.link_region) && (
            <div className="flex items-start justify-between gap-2 text-xs text-muted-foreground">
              {config.explanation && (
                <p className="leading-relaxed">{config.explanation}</p>
              )}
              {config.link_region && (
                <button
                  type="button"
                  onClick={() => requestScrollTo({ sectionId: config.link_region })}
                  className="shrink-0 inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
                >
                  <span>Source</span>
                  <ArrowUpRightIcon size={11} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
