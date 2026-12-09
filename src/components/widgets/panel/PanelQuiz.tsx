"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useDocumentStore } from "@/stores/documentStore";
import { CheckCircle2Icon, XCircleIcon, RotateCcwIcon, ArrowUpRightIcon } from "lucide-react";
import type { PanelQuizConfig } from "@/schemas/widget";

interface PanelQuizProps {
  config: PanelQuizConfig;
  headerActions?: ReactNode;
}

export function PanelQuiz({ config, headerActions }: PanelQuizProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [selected, setSelected] = useState<Record<string, number>>({});
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);

  const answeredCount = Object.keys(selected).length;
  const correctCount = config.questions.filter(
    (q) => selected[q.id] === q.correct_index
  ).length;

  function handleSelect(questionId: string, optionIdx: number) {
    setSelected((prev) => ({ ...prev, [questionId]: optionIdx }));
  }

  function handleReset() {
    setSelected({});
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
        {answeredCount > 0 && (
          <span className="text-[10px] font-mono text-muted-foreground shrink-0">
            {correctCount}/{config.questions.length}
          </span>
        )}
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
        <div className="px-3 py-2.5 space-y-3">
          {config.questions.map((q, qi) => {
            const chosen = selected[q.id];
            const isAnswered = chosen !== undefined;
            const isCorrect = chosen === q.correct_index;

            return (
              <div
                key={q.id}
                className="space-y-1.5 pb-2.5 border-b border-border/50 last:border-0 last:pb-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-foreground leading-snug">
                    {qi + 1}. {q.question}
                  </p>
                  {q.link_region && (
                    <button
                      type="button"
                      onClick={() =>
                        requestScrollTo({ sectionId: q.link_region })
                      }
                      title="Jump to relevant section"
                      className="shrink-0 text-[10px] text-muted-foreground hover:text-primary flex items-center gap-0.5"
                    >
                      <ArrowUpRightIcon size={11} />
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {q.options.map((opt, oi) => {
                    const isPicked = chosen === oi;
                    const isRightOpt = oi === q.correct_index;
                    return (
                      <button
                        key={oi}
                        type="button"
                        onClick={() => handleSelect(q.id, oi)}
                        className={cn(
                          "w-full text-left px-2 py-1.5 rounded border text-xs transition-colors flex items-center gap-1.5",
                          !isAnswered &&
                            "border-border/70 bg-background hover:bg-muted/60 text-foreground/85",
                          isAnswered &&
                            isRightOpt &&
                            "border-emerald-400/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200",
                          isAnswered &&
                            isPicked &&
                            !isRightOpt &&
                            "border-red-400/70 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-200",
                          isAnswered &&
                            !isPicked &&
                            !isRightOpt &&
                            "border-border/40 text-muted-foreground opacity-65"
                        )}
                      >
                        <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                          {String.fromCharCode(65 + oi)}.
                        </span>
                        <span className="flex-1 leading-snug">{opt}</span>
                        {isAnswered && isRightOpt && (
                          <CheckCircle2Icon
                            size={12}
                            className="text-emerald-600 shrink-0"
                          />
                        )}
                        {isAnswered && isPicked && !isRightOpt && (
                          <XCircleIcon
                            size={12}
                            className="text-red-500 shrink-0"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {isAnswered && (
                  <p
                    className={cn(
                      "text-[11px] leading-relaxed rounded px-2 py-1",
                      isCorrect
                        ? "bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300"
                        : "bg-muted/60 text-muted-foreground"
                    )}
                  >
                    {q.explanation}
                  </p>
                )}
              </div>
            );
          })}

          {answeredCount > 0 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-muted-foreground">
                Score: {correctCount} of {config.questions.length} correct
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                <RotateCcwIcon size={10} />
                Reset
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
