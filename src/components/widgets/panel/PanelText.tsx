"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { PanelTextConfig } from "@/schemas/widget";

interface PanelTextProps {
  config: PanelTextConfig;
  /** Shown in the header row (e.g. provenance + remove on committed widgets) */
  headerActions?: ReactNode;
}

export function PanelText({ config, headerActions }: PanelTextProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="w-full rounded-md border border-border bg-card text-sm overflow-hidden shadow-sm">
      <div
        className={cn(
          "flex items-center gap-2 px-3 py-2 bg-muted/30 border-b border-border",
          config.collapsible && "cursor-pointer select-none"
        )}
        onClick={() => config.collapsible && setCollapsed((c) => !c)}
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
        {config.collapsible && (
          <span className="text-muted-foreground/50 text-[10px] shrink-0">
            {collapsed ? "▸" : "▾"}
          </span>
        )}
      </div>

      {/* Body */}
      {!collapsed && (
        <div
          className={cn(
            "px-3 py-2 prose prose-sm prose-neutral dark:prose-invert max-w-none leading-relaxed",
            config.max_height && "overflow-y-auto"
          )}
          style={
            config.max_height ? { maxHeight: config.max_height } : undefined
          }
        >
          <MarkdownBody text={config.body} />
        </div>
      )}
    </div>
  );
}

/**
 * Minimal Markdown renderer — handles bold, italic, inline code, and
 * bullet lists without pulling in a heavy library.
 */
function MarkdownBody({ text }: { text: string }) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("# ")) {
      elements.push(
        <h3 key={i} className="font-semibold text-base mt-2 mb-1 text-foreground">
          {renderInline(line.slice(2))}
        </h3>
      );
    } else if (line.startsWith("## ")) {
      elements.push(
        <h4 key={i} className="font-medium text-sm mt-2 mb-1 text-foreground/80">
          {renderInline(line.slice(3))}
        </h4>
      );
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      // Collect consecutive bullet lines
      const items: string[] = [];
      while (
        i < lines.length &&
        (lines[i].startsWith("- ") || lines[i].startsWith("* "))
      ) {
        items.push(lines[i].slice(2));
        i++;
      }
      elements.push(
        <ul key={`list-${i}`} className="list-disc list-inside space-y-0.5 my-1">
          {items.map((item, j) => (
            <li key={j} className="text-sm text-foreground/85 leading-[1.65]">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    } else if (line.trim() === "") {
      elements.push(<div key={i} className="h-1" />);
    } else {
      elements.push(
        <p key={i} className="text-sm text-foreground/85 leading-[1.65]">
          {renderInline(line)}
        </p>
      );
    }

    i++;
  }

  return <>{elements}</>;
}

/** Render inline Markdown: **bold**, *italic*, `code` */
function renderInline(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    if (match[2]) {
      parts.push(<strong key={match.index}>{match[2]}</strong>);
    } else if (match[3]) {
      parts.push(<em key={match.index}>{match[3]}</em>);
    } else if (match[4]) {
      parts.push(
        <code
          key={match.index}
          className="bg-muted px-1 rounded text-[10px] font-mono"
        >
          {match[4]}
        </code>
      );
    }
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    parts.push(text.slice(last));
  }

  return parts.length === 0 ? text : parts;
}
