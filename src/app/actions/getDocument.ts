"use server";

import { db } from "@/db";
import { documents } from "@/db/schema";
import { eq } from "drizzle-orm";
import { DocumentStructure } from "@/schemas/document";
import { resolvePdfUrl } from "@/config/papers.config";
import { syncPapersFromDisk } from "@/lib/paperSync";

export interface PaperListItem {
  id: string;
  title: string;
  authors: string[];
  pdfUrl: string;
}

export async function listDocuments(): Promise<PaperListItem[]> {
  syncPapersFromDisk();
  const rows = db
    .select({
      id: documents.id,
      title: documents.title,
      authors: documents.authors,
    })
    .from(documents)
    .all();
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    authors: JSON.parse(row.authors) as string[],
    pdfUrl: resolvePdfUrl(row.id),
  }));
}

export async function getDocument(
  paperId: string
): Promise<DocumentStructure | null> {
  syncPapersFromDisk();
  const row = db
    .select({ structure: documents.structure })
    .from(documents)
    .where(eq(documents.id, paperId))
    .limit(1)
    .get();
  if (!row) return null;
  return DocumentStructure.parse(JSON.parse(row.structure));
}
