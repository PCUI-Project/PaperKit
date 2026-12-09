"use client";

import { InfoIcon } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { WidgetSpec } from "@/schemas/widget";

interface ProvenancePopoverProps {
  spec: WidgetSpec;
}

function formatTs(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Widget provenance popover (Paper Figure 3f & Section 3.4 / 7.2).
 * Surfaces origin, trigger explanation, intent metadata (r_i, r_b, confidence c),
 * complexity/spatial impact, refinement history, and timestamps.
 */
export function ProvenancePopover({ spec }: ProvenancePopoverProps) {
  const { provenance, category, trigger_explanation, complexity, spatial_impact } = spec;
  const intent = provenance.original_intent as Record<string, unknown> | null;

  const ri = provenance.intent_relevance ?? (intent?.intent_relevance as number | undefined);
  const rb = provenance.behavioral_evidence ?? (intent?.behavioral_evidence as number | undefined);
  const conf = provenance.confidence ?? (intent?.confidence as number | undefined);

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={200}
        className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground/50 hover:text-muted-foreground hover:bg-muted transition-colors"
        aria-label="View provenance"
        title="Hover or click to inspect widget provenance"
      >
        <InfoIcon size={11} />
      </PopoverTrigger>

      <PopoverContent className="w-64 text-xs space-y-2 z-50">
        {/* Header */}
        <div className="font-medium text-foreground flex items-center gap-1.5">
          <span
            className={
              provenance.source === "user"
                ? "inline-block w-1.5 h-1.5 rounded-full bg-blue-500"
                : "inline-block w-1.5 h-1.5 rounded-full bg-purple-500"
            }
          />
          {provenance.source === "user" ? "User-initiated" : "AI-initiated"} · {category}
        </div>

        {/* Trigger explanation */}
        <p className="text-muted-foreground italic leading-snug">
          &ldquo;{trigger_explanation}&rdquo;
        </p>

        {/* Intent & Confidence Breakdown (Paper Eq. 1: c = 0.5*r_i + 0.5*r_b) */}
        <div className="rounded bg-muted/50 px-2 py-1.5 space-y-0.5 text-[11px]">
          <div className="font-medium text-muted-foreground text-[10px] mb-1">
            PCUI Provenance
          </div>
          {!!intent?.scope && (
            <div>
              <span className="text-muted-foreground">scope: </span>
              {String(intent.scope)}
            </div>
          )}
          {conf != null && (
            <div>
              <span className="text-muted-foreground">confidence (c): </span>
              <span className="font-mono">{Number(conf).toFixed(2)}</span>
              {ri != null && rb != null && (
                <span className="text-[10px] text-muted-foreground ml-1">
                  (rᵢ={Number(ri).toFixed(2)}, r_b={Number(rb).toFixed(2)})
                </span>
              )}
            </div>
          )}
          <div>
            <span className="text-muted-foreground">impact: </span>
            {complexity} complexity · {spatial_impact} layout
          </div>
        </div>

        {/* Refinement chain */}
        {provenance.refinement_chain.length > 0 && (
          <div className="space-y-1">
            <div className="font-medium text-muted-foreground text-[10px]">
              Refinements ({provenance.refinement_chain.length})
            </div>
            <ol className="space-y-1 list-decimal list-inside">
              {provenance.refinement_chain.map((r, i) => (
                <li key={i} className="text-muted-foreground leading-snug">
                  <span className="text-foreground/80">&ldquo;{r.request}&rdquo;</span>
                  <br />
                  <span className="text-[9px]">{formatTs(r.timestamp)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Timestamps */}
        <div className="border-t border-border pt-2 space-y-0.5 text-muted-foreground">
          <div>
            <span className="font-medium">Created: </span>
            {formatTs(provenance.created_at)}
          </div>
          {provenance.committed_at && (
            <div>
              <span className="font-medium">Committed: </span>
              {formatTs(provenance.committed_at)}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
