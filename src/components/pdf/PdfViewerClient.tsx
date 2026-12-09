"use client";

import dynamic from "next/dynamic";

const PdfViewer = dynamic(
  () => import("./PdfViewer").then((m) => m.PdfViewer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
        Loading PDF viewer…
      </div>
    ),
  }
);

export function PdfViewerClient({ src, paperId }: { src: string; paperId?: string }) {
  return <PdfViewer src={src} paperId={paperId} />;
}
