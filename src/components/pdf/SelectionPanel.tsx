"use client";

import { useState, useTransition, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { useDocumentStore } from "@/stores/documentStore";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore } from "@/stores/metricsStore";
import { resolveIntent } from "@/app/actions/resolveIntent";
import { generateAndPropose } from "@/lib/generation";
import type { HighlightEvent } from "@/stores/documentStore";
import type { SelectionInfo } from "./TextLayer";
import type { IntentSpec } from "@/schemas/intent";

interface SelectionPanelProps {
  selectionInfo: SelectionInfo;
  paperId?: string;
  onClose: () => void;
}

export function SelectionPanel({
  selectionInfo,
  paperId,
  onClose,
}: SelectionPanelProps) {
  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const openPapers = useDocumentStore((s) => s.openPapers);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const addHighlightEvent = useDocumentStore((s) => s.addHighlightEvent);
  const getSectionByParagraph = useDocumentStore((s) => s.getSectionByParagraph);
  const setIsGenerating = useProposalStore((s) => s.setIsGenerating);
  const trackWidgetRequested = useMetricsStore((s) => s.trackWidgetRequested);

  const [freeText, setFreeText] = useState("");
  const [isPending, startTransition] = useTransition();

  const targetPaperId = paperId ?? activePaperId;
  const { boundingRect, text, page, pdfPointBbox } = selectionInfo;

  // Clamp panel position inside viewport horizontally & vertically
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const panelWidth = 272;
  const panelHeight = 128;

  const left = Math.min(Math.max(boundingRect.left, 8), vw - panelWidth - 8);
  const top =
    boundingRect.bottom + 8 + panelHeight > vh
      ? Math.max(8, boundingRect.top - panelHeight - 8)
      : boundingRect.bottom + 8;

  const panelStyle: React.CSSProperties = {
    position: "fixed",
    left,
    top,
    zIndex: 50,
  };

  const recordHighlightSignal = useCallback(
    (category: IntentSpec["category"]) => {
      if (!targetPaperId) return;
      if (category === "glossary" || category === "annotation") {
        const paragraphId = `page-${page}-selection`;
        const section = visibleSectionId
          ? { id: visibleSectionId }
          : getSectionByParagraph(paragraphId);
        const event: HighlightEvent = {
          paragraphId,
          sectionId: section?.id ?? visibleSectionId ?? "unknown",
          text: text.trim(),
          timestamp: Date.now(),
          paperId: targetPaperId,
        };
        addHighlightEvent(event);
      }
    },
    [targetPaperId, page, visibleSectionId, getSectionByParagraph, text, addHighlightEvent]
  );

  const triggerQuickAction = useCallback(
    (category: IntentSpec["category"], constraints?: string) => {
      if (!targetPaperId) return;
      recordHighlightSignal(category);

      const intent: IntentSpec = {
        category,
        operation: "add",
        scope: "single-paper",
        source: "user",
        intent_relevance: 0.96,
        behavioral_evidence: 1.0,
        confidence: 0.98,
        constraints,
        raw_request: constraints ?? `${category} "${text.slice(0, 60)}"`,
        target: {
          paper_id: targetPaperId,
          region_type: "span",
          region_id: `page-${page}-selection`,
          selected_text: text,
          bbox: {
            page,
            x: pdfPointBbox.x,
            y: pdfPointBbox.y,
            width: pdfPointBbox.width,
            height: pdfPointBbox.height,
          },
        },
      };

      startTransition(async () => {
        setIsGenerating(true);
        trackWidgetRequested();
        try {
          await generateAndPropose(intent, {
            activePaperId: targetPaperId,
            openPaperIds: Object.keys(openPapers),
            visibleSectionId,
          });
        } finally {
          setIsGenerating(false);
          onClose();
        }
      });
    },
    [
      targetPaperId,
      recordHighlightSignal,
      text,
      page,
      pdfPointBbox,
      openPapers,
      visibleSectionId,
      setIsGenerating,
      trackWidgetRequested,
      onClose,
    ]
  );

  const triggerFreeText = useCallback(() => {
    const q = freeText.trim();
    if (!q || !targetPaperId) return;

    startTransition(async () => {
      setIsGenerating(true);
      trackWidgetRequested();
      try {
        const { intent } = await resolveIntent(q, {
          activePaperId: targetPaperId,
          openPaperIds: Object.keys(openPapers),
          visibleSectionId,
          selectedText: text,
          selectedBbox: {
            page,
            x: pdfPointBbox.x,
            y: pdfPointBbox.y,
            width: pdfPointBbox.width,
            height: pdfPointBbox.height,
          },
        });
        recordHighlightSignal(intent.category);
        await generateAndPropose(intent, {
          activePaperId: targetPaperId,
          openPaperIds: Object.keys(openPapers),
          visibleSectionId,
        });
      } finally {
        setIsGenerating(false);
        onClose();
      }
    });
  }, [
    freeText,
    targetPaperId,
    openPapers,
    visibleSectionId,
    text,
    page,
    pdfPointBbox,
    recordHighlightSignal,
    setIsGenerating,
    trackWidgetRequested,
    onClose,
  ]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      style={panelStyle}
      className="bg-popover border border-border rounded-md shadow-xl p-2 flex flex-col gap-1.5 w-[272px]"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <p className="text-[10px] text-muted-foreground truncate px-1 italic">
        &ldquo;{text.length > 52 ? text.slice(0, 52) + "…" : text}&rdquo;
      </p>

      <div className="grid grid-cols-4 gap-1">
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => triggerQuickAction("glossary", "define this inline")}
          disabled={isPending}
        >
          Define
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => triggerQuickAction("annotation", "highlight passage")}
          disabled={isPending}
        >
          Highlight
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => triggerQuickAction("annotation", "add margin note")}
          disabled={isPending}
        >
          Note
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => triggerQuickAction("summary", "summarize selected passage")}
          disabled={isPending}
        >
          Summary
        </Button>
      </div>

      <div className="flex gap-1">
        <input
          value={freeText}
          onChange={(e) => setFreeText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && freeText.trim()) triggerFreeText();
            if (e.key === "Escape") onClose();
          }}
          placeholder="Ask or describe widget…"
          className="flex-1 h-6 px-2 text-[11px] rounded border border-input bg-background outline-none focus:border-ring min-w-0"
          disabled={isPending}
        />
        <Button
          size="sm"
          className="h-6 px-2 text-[11px] shrink-0"
          onClick={triggerFreeText}
          disabled={isPending || !freeText.trim()}
        >
          Go
        </Button>
      </div>

      {isPending && (
        <p className="text-[10px] text-blue-500 text-center animate-pulse">
          Generating proposal…
        </p>
      )}
    </div>
  );
}
