"use client";

import { useEffect } from "react";

export interface SelectionInfo {
  text: string;
  /** Viewport-relative rect — use for fixed-position SelectionPanel */
  boundingRect: DOMRect;
  /** 1-indexed page number */
  page: number;
  /**
   * PDF point coordinates (top-left origin, scale=1.0), matching DocumentStructure
   * paragraph bboxes so `pdfTopLeftBBoxToCssRect` aligns overlays accurately.
   */
  pdfPointBbox: { x: number; y: number; width: number; height: number };
}

export function useSelectionCapture(
  containerRef: React.RefObject<HTMLElement | null>,
  scale: number,
  onSelection?: (info: SelectionInfo | null) => void
) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleMouseUp = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        onSelection?.(null);
        return;
      }

      const text = selection.toString().trim();
      if (!text) {
        onSelection?.(null);
        return;
      }

      const range = selection.getRangeAt(0);
      const boundingRect = range.getBoundingClientRect();

      const anchorNode = range.commonAncestorContainer;
      const anchorEl =
        anchorNode.nodeType === Node.TEXT_NODE
          ? anchorNode.parentElement
          : (anchorNode as Element);
      const pageEl = anchorEl?.closest("[data-page-number]");
      const pageNum = parseInt(
        pageEl?.getAttribute("data-page-number") ?? "1",
        10
      );
      const pageRect = pageEl?.getBoundingClientRect() ?? new DOMRect();

      // Convert CSS pixel offsets at current render scale back to PDF point coordinates
      const safeScale = scale > 0 ? scale : 1;
      const pdfPointBbox = {
        x: (boundingRect.left - pageRect.left) / safeScale,
        y: (boundingRect.top - pageRect.top) / safeScale,
        width: boundingRect.width / safeScale,
        height: boundingRect.height / safeScale,
      };

      onSelection?.({ text, boundingRect, page: pageNum, pdfPointBbox });
    };

    container.addEventListener("mouseup", handleMouseUp);
    return () => container.removeEventListener("mouseup", handleMouseUp);
  }, [containerRef, scale, onSelection]);
}
