"use client";

import { useCallback, useState, useTransition } from "react";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { resetPreference } from "@/app/actions/resetPreference";
import {
  getDecisionAudit,
  updateComplexityPreference,
  type DecisionAuditSummary,
} from "@/app/actions/getDecisionHistory";
import { updatePreferences } from "@/lib/preference";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<string, string> = {
  annotation: "Annotation",
  summary: "Summary",
  visualization: "Visualization",
  "cross-reference": "Cross-reference",
  comparison: "Comparison",
  quiz: "Quiz",
  "timer-progress": "Progress",
  glossary: "Glossary",
  extraction: "Extraction",
  "canvas-synthesis": "Canvas",
  code: "Code",
};

const COMPLEXITY_CYCLE: Array<"concise" | "neutral" | "detailed"> = [
  "concise",
  "neutral",
  "detailed",
];

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function palLabel(s: number): string {
  if (s < 10) return `${s.toFixed(1)}s`;
  return `${Math.round(s)}s`;
}

function complexityBadgeVariant(
  c: string
): "default" | "secondary" | "outline" {
  if (c === "concise") return "secondary";
  if (c === "detailed") return "default";
  return "outline";
}

function decisionBadgeClass(d: string): string {
  switch (d) {
    case "accepted":
      return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300";
    case "rejected":
      return "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300";
    case "refined":
      return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function PreferencePanelContent() {
  const [activeTab, setActiveTab] = useState<"preferences" | "history">(
    "preferences"
  );
  const [audit, setAudit] = useState<DecisionAuditSummary | null>(null);
  const [loadingAudit, startAuditLoad] = useTransition();

  const preferences = useWorkspaceStore((s) => s.preferences);
  const [isPending, startTransition] = useTransition();

  const handleOpenHistory = useCallback(() => {
    setActiveTab("history");
    startAuditLoad(async () => {
      try {
        const data = await getDecisionAudit(40);
        setAudit(data);
      } catch (err) {
        console.error("[PreferencePanel] audit load failed:", err);
      }
    });
  }, []);

  const entries = Object.values(preferences);

  const handleReset = useCallback((category: string) => {
    startTransition(async () => {
      const defaults = await resetPreference(category);
      updatePreferences(defaults);
    });
  }, []);

  const handleCycleComplexity = useCallback(
    (category: string, current: "concise" | "neutral" | "detailed") => {
      const idx = COMPLEXITY_CYCLE.indexOf(current);
      const next = COMPLEXITY_CYCLE[(idx + 1) % COMPLEXITY_CYCLE.length];
      startTransition(async () => {
        const updated = await updateComplexityPreference(category, next);
        updatePreferences(updated);
      });
    },
    []
  );

  return (
    <div className="space-y-3">
      {/* Segmented tab switcher */}
      <div className="grid grid-cols-2 rounded-md bg-muted p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("preferences")}
          className={cn(
            "rounded py-1 font-medium transition-colors",
            activeTab === "preferences"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Preferences
        </button>
        <button
          type="button"
          onClick={handleOpenHistory}
          className={cn(
            "rounded py-1 font-medium transition-colors",
            activeTab === "history"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Decision History
        </button>
      </div>

      {activeTab === "preferences" ? (
        entries.length === 0 ? (
          <p className="text-sm text-muted-foreground italic py-4 text-center">
            No preference data yet. Interact with proposals to build a model.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Click any complexity badge to adjust generation verbosity for that
              category. AI discard floor stays fixed at 35%.
            </p>
            {entries
              .slice()
              .sort((a, b) => a.category.localeCompare(b.category))
              .map((pref) => (
                <div key={pref.category} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">
                      {CATEGORY_LABELS[pref.category] ?? pref.category}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
                      disabled={isPending}
                      onClick={() => handleReset(pref.category)}
                    >
                      Reset
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <span className="text-muted-foreground">Accept rate</span>
                    <span className="font-mono tabular-nums text-right">
                      {pct(pref.acceptance_rate)}
                    </span>

                    <span className="text-muted-foreground">Avg. latency</span>
                    <span className="font-mono tabular-nums text-right">
                      {palLabel(pref.average_pal)}
                    </span>

                    <span className="text-muted-foreground">
                      Avg. refinements
                    </span>
                    <span className="font-mono tabular-nums text-right">
                      {pref.average_refinements.toFixed(2)}
                    </span>

                    <span className="text-muted-foreground">
                      Proactive tolerance
                    </span>
                    <span className="font-mono tabular-nums text-right">
                      {pct(pref.proactive_tolerance)}
                    </span>

                    <span className="text-muted-foreground">Complexity</span>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          handleCycleComplexity(
                            pref.category,
                            pref.complexity_preference
                          )
                        }
                        title="Click to cycle: concise → neutral → detailed"
                      >
                        <Badge
                          variant={complexityBadgeVariant(
                            pref.complexity_preference
                          )}
                          className="text-xs cursor-pointer hover:opacity-80"
                        >
                          {pref.complexity_preference}
                        </Badge>
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground/70">
                    Gate: discard &lt; {pct(pref.low_threshold)} · high ≥{" "}
                    {pct(pref.high_threshold)}
                  </p>

                  <Separator />
                </div>
              ))}
          </div>
        )
      ) : loadingAudit ? (
        <p className="text-xs text-muted-foreground text-center py-6">
          Loading decision history…
        </p>
      ) : !audit || audit.total_decisions === 0 ? (
        <p className="text-sm text-muted-foreground italic py-4 text-center">
          No proposal decisions recorded yet.
        </p>
      ) : (
        <div className="space-y-3">
          {/* Summary KPI strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-md border border-border bg-muted/30 px-2.5 py-2">
              <div className="text-[10px] text-muted-foreground">Acceptance</div>
              <div className="text-sm font-semibold font-mono tabular-nums">
                {pct(audit.acceptance_rate)}
              </div>
            </div>
            <div className="rounded-md border border-border bg-muted/30 px-2.5 py-2">
              <div className="text-[10px] text-muted-foreground">Median PAL</div>
              <div className="text-sm font-semibold font-mono tabular-nums">
                {audit.median_pal_seconds != null
                  ? palLabel(audit.median_pal_seconds)
                  : "—"}
              </div>
            </div>
            <div className="rounded-md border border-border bg-muted/30 px-2.5 py-2">
              <div className="text-[10px] text-muted-foreground">Committed</div>
              <div className="text-sm font-semibold font-mono tabular-nums">
                {audit.active_widgets}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5">
            <span>
              User accept:{" "}
              <strong className="font-mono text-foreground">
                {audit.user_acceptance_rate != null
                  ? pct(audit.user_acceptance_rate)
                  : "—"}
              </strong>
            </span>
            <span>
              AI accept:{" "}
              <strong className="font-mono text-foreground">
                {audit.ai_acceptance_rate != null
                  ? pct(audit.ai_acceptance_rate)
                  : "—"}
              </strong>
            </span>
            <span>
              Total:{" "}
              <strong className="font-mono text-foreground">
                {audit.total_decisions}
              </strong>
            </span>
          </div>

          <Separator />

          {/* Chronological decision audit trail */}
          <div className="space-y-1.5">
            {audit.entries.map((e) => (
              <div
                key={e.id}
                className="rounded border border-border/70 bg-card px-2.5 py-1.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={
                        e.source === "user"
                          ? "w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                          : "w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0"
                      }
                      title={e.source === "user" ? "User-initiated" : "AI-initiated"}
                    />
                    <span className="font-medium truncate">
                      {CATEGORY_LABELS[e.category] ?? e.category}
                    </span>
                    {e.operation !== "add" && (
                      <span className="text-[10px] font-mono text-muted-foreground">
                        [{e.operation}]
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0",
                      decisionBadgeClass(e.decision)
                    )}
                  >
                    {e.decision}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                  <span>
                    c={e.confidence.toFixed(2)} · PAL {palLabel(e.pal_seconds)}
                  </span>
                  <span>
                    {new Date(e.timestamp).toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>

                {e.refinement_detail && (
                  <p className="text-[11px] text-muted-foreground italic truncate">
                    Refined: &ldquo;{e.refinement_detail}&rdquo;
                  </p>
                )}
                {e.rejection_reason && (
                  <p className="text-[11px] text-muted-foreground">
                    Reason: {e.rejection_reason}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
