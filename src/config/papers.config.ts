/**
 * Paper Library Configuration for PaperKit.
 *
 * How to add a new paper (zero code changes needed):
 *   1. Place the PDF file at:    public/papers/<paper_id>.pdf
 *   2. Place the parsed JSON at: data/papers/<paper_id>.json
 *      (generated via `preprocess/main.py` using PaperMage)
 *   3. Refresh the app — papers are discovered and synced automatically.
 *
 * Optional: if a paper's PDF filename differs from `<paper_id>.pdf`,
 * add an entry to `pdfFilenameOverrides` below.
 */

export const PAPERS_CONFIG = {
  /** Directory containing parsed DocumentStructure JSON files */
  dataDir: "data/papers",
  /** Public URL prefix where PDF files are served */
  publicPdfPrefix: "/papers",
  /**
   * Optional map from `paper_id` -> PDF filename inside `public/papers/`.
   * By default, `<paper_id>.pdf` is used automatically.
   */
  pdfFilenameOverrides: {} as Record<string, string>,
} as const;

export function resolvePdfUrl(paperId: string): string {
  const filename =
    PAPERS_CONFIG.pdfFilenameOverrides[paperId] ?? `${paperId}.pdf`;
  return `${PAPERS_CONFIG.publicPdfPrefix}/${filename}`;
}
