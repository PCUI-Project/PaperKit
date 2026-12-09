"use client";

import { PdfViewerClient } from "./PdfViewerClient";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import type { PaperListItem } from "@/app/actions/getDocument";

interface SplitViewProps {
  primaryId: string;
  secondaryId: string;
  papers: PaperListItem[];
}

export function SplitView({ primaryId, secondaryId, papers }: SplitViewProps) {
  const paperMap = Object.fromEntries(papers.map((p) => [p.id, p]));
  const primaryPdf = paperMap[primaryId]?.pdfUrl ?? `/papers/${primaryId}.pdf`;
  const secondaryPdf = paperMap[secondaryId]?.pdfUrl ?? `/papers/${secondaryId}.pdf`;

  return (
    <ResizablePanelGroup orientation="horizontal" className="flex-1 min-h-0">
      <ResizablePanel defaultSize={50} className="h-full">
        <PdfViewerClient src={primaryPdf} paperId={primaryId} />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize={50} className="h-full">
        <PdfViewerClient src={secondaryPdf} paperId={secondaryId} />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
