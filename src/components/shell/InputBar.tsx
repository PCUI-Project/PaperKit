"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveIntent } from "@/app/actions/resolveIntent";
import { generateAndPropose, generateAndProposeSet } from "@/lib/generation";
import { useDocumentStore } from "@/stores/documentStore";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { paperkitBus } from "@/lib/eventBus";
import type { IntentSpec } from "@/schemas/intent";

export function InputBar() {
  const [text, setText] = useState("");
  const [isPending, startTransition] = useTransition();
  const [lastIntent, setLastIntent] = useState<IntentSpec | null>(null);
  const [status, setStatus] = useState<"idle" | "resolving" | "generating">(
    "idle"
  );
  const [error, setError] = useState<string | null>(null);

  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const openPapers = useDocumentStore((s) => s.openPapers);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const setIsGenerating = useProposalStore((s) => s.setIsGenerating);
  const trackWidgetRequested = useMetricsStore((s) => s.trackWidgetRequested);

  function handleSubmit(submitText: string) {
    if (!submitText.trim() || !activePaperId) return;
    setError(null);
    const openPaperIds = Object.keys(openPapers);

    startTransition(async () => {
      try {
        // Stage 1: Intent Resolution
        setStatus("resolving");
        const { intent } = await resolveIntent(submitText, {
          activePaperId,
          openPaperIds,
          visibleSectionId,
        });

        paperkitBus.emit("intent:resolved", {
          intent,
          timestamp: new Date().toISOString(),
        });

        setLastIntent(intent);
        setText("");

        if (intent.clarification_needed) {
          setStatus("idle");
          return;
        }

        // Stage 2: Proposal Generation (single or multi-widget ProposalSet)
        setStatus("generating");
        setIsGenerating(true);
        trackWidgetRequested();

        if (intent.sub_requests && intent.sub_requests.length >= 2) {
          await generateAndProposeSet(intent.sub_requests, submitText.slice(0, 40), {
            activePaperId,
            openPaperIds,
            visibleSectionId,
          });
        } else {
          await generateAndPropose(intent, {
            activePaperId,
            openPaperIds,
            visibleSectionId,
          });
        }

        setStatus("idle");
        setIsGenerating(false);
      } catch (err) {
        console.error("[InputBar] pipeline error:", err);
        setError(
          err instanceof Error && err.message
            ? err.message
            : "Could not generate widget proposal. Please try again."
        );
        setStatus("idle");
        setIsGenerating(false);
      }
    });
  }

  function handleClarificationChoice(option: string) {
    setLastIntent(null);
    handleSubmit(option);
  }

  const disabled = !activePaperId || isPending;

  const placeholderText = !activePaperId
    ? "Open a paper to begin…"
    : status === "resolving"
      ? "Resolving intent…"
      : status === "generating"
        ? "Generating proposal…"
        : "Describe your request… (⌘K)";

  return (
    <div className="shrink-0 border-t border-border">
      {/* Clarification options */}
      {lastIntent?.clarification_needed && lastIntent.clarification_options && (
        <div className="px-2 pt-2 flex flex-wrap gap-1.5">
          <span className="text-xs text-muted-foreground self-center">
            Did you mean:
          </span>
          {lastIntent.clarification_options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => handleClarificationChoice(option)}
              className="text-xs px-2 py-0.5 rounded-full border border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
            >
              {option}
            </button>
          ))}
        </div>
      )}

      {error && <p className="px-2 pt-1 text-xs text-red-500">{error}</p>}

      <div className="flex gap-2 p-2">
        <Input
          data-paperkit-input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(text);
            }
          }}
          disabled={disabled}
          placeholder={placeholderText}
          className="flex-1"
        />
        <Button
          size="sm"
          disabled={disabled || !text.trim()}
          onClick={() => handleSubmit(text)}
        >
          {isPending ? "…" : "Send"}
        </Button>
      </div>
    </div>
  );
}
