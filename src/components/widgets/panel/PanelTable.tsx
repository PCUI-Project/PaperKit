"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { CheckIcon, CopyIcon } from "lucide-react";
import type { PanelTableConfig } from "@/schemas/widget";

interface PanelTableProps {
  config: PanelTableConfig;
  headerActions?: ReactNode;
}

export function PanelTable({ config, headerActions }: PanelTableProps) {
  const initialCol = config.default_sort?.column ?? config.columns[0]?.key ?? "";
  const initialDir = config.default_sort?.direction ?? "asc";

  const [sortCol, setSortCol] = useState<string>(initialCol);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initialDir);
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  function toggleSort(key: string) {
    if (sortCol === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(key);
      setSortDir("asc");
    }
  }

  const sorted = [...config.rows].sort((a, b) => {
    const av = a[sortCol] ?? "";
    const bv = b[sortCol] ?? "";
    const numA = Number(av);
    const numB = Number(bv);
    const isNum = av !== "" && bv !== "" && !isNaN(numA) && !isNaN(numB);
    const cmp = isNum ? numA - numB : av.localeCompare(bv);
    return sortDir === "asc" ? cmp : -cmp;
  });

  function handleCopyMarkdown(e: React.MouseEvent) {
    e.stopPropagation();
    const header = `| ${config.columns.map((c) => c.name).join(" | ")} |`;
    const sep = `| ${config.columns.map(() => "---").join(" | ")} |`;
    const body = sorted.map(
      (r) => `| ${config.columns.map((c) => r[c.key] ?? "").join(" | ")} |`
    );
    navigator.clipboard?.writeText([header, sep, ...body].join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const isCompact = config.variant === "compact";

  return (
    <div className="w-full rounded-md border border-border bg-card overflow-hidden shadow-sm">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer select-none bg-muted/30 border-b border-border"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-sm font-semibold text-foreground/75 truncate flex-1 min-w-0">
          {config.title}
        </span>
        <button
          type="button"
          onClick={handleCopyMarkdown}
          title="Copy table as Markdown"
          className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground/50 hover:text-foreground transition-colors shrink-0"
        >
          {copied ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
        </button>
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
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {config.columns.map((col) => (
                  <TableHead
                    key={col.key}
                    style={col.width ? { width: col.width } : undefined}
                    className={cn(
                      "text-xs font-semibold text-foreground/60 bg-muted/50",
                      col.sortable &&
                        "cursor-pointer select-none hover:text-foreground"
                    )}
                    onClick={() => col.sortable && toggleSort(col.key)}
                  >
                    <span className="flex items-center gap-1">
                      {col.name}
                      {col.sortable && sortCol === col.key && (
                        <span>{sortDir === "asc" ? "↑" : "↓"}</span>
                      )}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((row, i) => (
                <TableRow
                  key={i}
                  className={cn(
                    isCompact ? "h-6" : undefined,
                    "even:bg-muted/20"
                  )}
                >
                  {config.columns.map((col) => {
                    const val = row[col.key] ?? "";
                    return (
                      <TableCell
                        key={col.key}
                        className={cn(
                          "text-xs whitespace-normal max-w-[180px]",
                          isCompact && "py-0.5"
                        )}
                      >
                        {col.type === "badge" ? (
                          <Badge
                            variant="secondary"
                            className="text-[11px] px-1.5 py-0"
                          >
                            {val}
                          </Badge>
                        ) : (
                          val
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
