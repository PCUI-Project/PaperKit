import fs from "fs";
import path from "path";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { DocumentStructure } from "@/schemas/document";
import { PAPERS_CONFIG } from "@/config/papers.config";

let lastSignature = "";

function normalizeTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Automatically synchronizes `data/papers/*.json` into SQLite on demand.
 * Uses a fast filename + mtime signature so repeated calls are near-zero cost,
 * while newly preprocessed papers appear automatically without any manual step.
 */
export function syncPapersFromDisk(): void {
  const dir = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    PAPERS_CONFIG.dataDir
  );
  if (!fs.existsSync(dir)) return;

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const signature = files
    .map((f) => {
      try {
        const stat = fs.statSync(path.join(dir, f));
        return `${f}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return f;
      }
    })
    .join("|");

  if (signature === lastSignature) return;

  const parsedDocs: DocumentStructure[] = [];
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8"));
      const parsed = DocumentStructure.safeParse(raw);
      if (parsed.success) {
        parsedDocs.push(parsed.data);
      } else {
        console.warn(`[paperSync] Invalid DocumentStructure in ${file}:`, parsed.error.issues[0]);
      }
    } catch (err) {
      console.warn(`[paperSync] Failed to read ${file}:`, err);
    }
  }

  const libraryTitles = new Set(parsedDocs.map((d) => normalizeTitle(d.title)));

  for (const doc of parsedDocs) {
    const selfNorm = normalizeTitle(doc.title);
    const citations = doc.citations.map((c) => {
      if (c.in_library || !c.resolved?.title) return c;
      const citedNorm = normalizeTitle(c.resolved.title);
      const inLib =
        citedNorm !== selfNorm &&
        (libraryTitles.has(citedNorm) ||
          Array.from(libraryTitles).some(
            (lt) =>
              lt !== selfNorm &&
              citedNorm.length >= 12 &&
              (lt.includes(citedNorm) || citedNorm.includes(lt))
          ));
      return inLib ? { ...c, in_library: true } : c;
    });

    const finalDoc: DocumentStructure = { ...doc, citations };

    db.insert(documents)
      .values({
        id: finalDoc.paper_id,
        title: finalDoc.title,
        authors: JSON.stringify(finalDoc.authors),
        structure: JSON.stringify(finalDoc),
        annotations: finalDoc.annotations
          ? JSON.stringify(finalDoc.annotations)
          : null,
      })
      .onConflictDoUpdate({
        target: documents.id,
        set: {
          title: finalDoc.title,
          authors: JSON.stringify(finalDoc.authors),
          structure: JSON.stringify(finalDoc),
          annotations: finalDoc.annotations
            ? JSON.stringify(finalDoc.annotations)
            : null,
        },
      })
      .run();
  }

  lastSignature = signature;
}
