import type { PageViewport } from "pdfjs-dist";

/**
 * Bounding box in the same space as DocumentStructure paragraph bboxes:
 * PDF page space in points, origin at the top-left of the page, y increasing downward.
 */
export type PdfTopLeftBBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Maps a top-left PDF bbox to CSS pixel coordinates in the react-pdf page layer
 * using pdf.js's viewport transform so overlays stay aligned with the rendered canvas.
 */
export function pdfTopLeftBBoxToCssRect(
  viewport: PageViewport,
  bbox: PdfTopLeftBBox,
  offset: { x: number; y: number } = { x: 0, y: 0 },
): { left: number; top: number; width: number; height: number } {
  const [vbX0, vbY0, , vbY1] = viewport.viewBox;
  const pageHeight = vbY1 - vbY0;
  const { x, y, width, height } = bbox;

  const pdfXMin = vbX0 + x;
  const pdfXMax = vbX0 + x + width;
  const pdfYMin = vbY0 + pageHeight - y - height;
  const pdfYMax = vbY0 + pageHeight - y;

  const [vx1, vy1, vx2, vy2] = viewport.convertToViewportRectangle([
    pdfXMin,
    pdfYMin,
    pdfXMax,
    pdfYMax,
  ]);

  const left = Math.min(vx1, vx2) + offset.x;
  const top = Math.min(vy1, vy2) + offset.y;
  const w = Math.abs(vx2 - vx1);
  const h = Math.abs(vy2 - vy1);

  return { left, top, width: w, height: h };
}
