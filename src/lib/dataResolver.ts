import { db } from "@/db";
import { documents, widgets } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { DocumentStructure } from "@/schemas/document";
import { WidgetSpec, type ComponentConfig } from "@/schemas/widget";
import type { IntentSpec } from "@/schemas/intent";
import { syncPapersFromDisk } from "@/lib/paperSync";

/**
 * Load a single parsed DocumentStructure from SQLite.
 */
export function loadDocumentById(paperId: string): DocumentStructure | null {
  syncPapersFromDisk();
  const row = db
    .select({ structure: documents.structure })
    .from(documents)
    .where(eq(documents.id, paperId))
    .limit(1)
    .get();
  if (!row) return null;
  const parsed = DocumentStructure.safeParse(JSON.parse(row.structure));
  return parsed.success ? parsed.data : null;
}

/**
 * Load multiple parsed DocumentStructures (for multi-paper synthesis & library overlap).
 */
export function loadDocumentsByIds(paperIds: string[]): DocumentStructure[] {
  const unique = Array.from(new Set(paperIds.filter(Boolean)));
  if (unique.length === 0) return [];
  const rows = db
    .select({ structure: documents.structure })
    .from(documents)
    .where(inArray(documents.id, unique))
    .all();

  const docs: DocumentStructure[] = [];
  for (const row of rows) {
    const parsed = DocumentStructure.safeParse(JSON.parse(row.structure));
    if (parsed.success) docs.push(parsed.data);
  }
  return docs;
}

/**
 * Load all papers in the library (used for cross-reference library overlap).
 */
export function loadAllLibraryDocuments(): DocumentStructure[] {
  const rows = db.select({ structure: documents.structure }).from(documents).all();
  const docs: DocumentStructure[] = [];
  for (const row of rows) {
    const parsed = DocumentStructure.safeParse(JSON.parse(row.structure));
    if (parsed.success) docs.push(parsed.data);
  }
  return docs;
}

/**
 * Load all active committed widgets for a paper (or across all papers).
 */
export function loadActiveWidgets(paperId?: string): WidgetSpec[] {
  const rows = paperId
    ? db
        .select({ specification: widgets.specification })
        .from(widgets)
        .where(and(eq(widgets.paperId, paperId), eq(widgets.status, "active")))
        .all()
    : db
        .select({ specification: widgets.specification })
        .from(widgets)
        .where(eq(widgets.status, "active"))
        .all();

  const specs: WidgetSpec[] = [];
  for (const row of rows) {
    try {
      const parsed = WidgetSpec.safeParse(JSON.parse(row.specification));
      if (parsed.success) specs.push(parsed.data);
    } catch {
      /* ignore corrupted row */
    }
  }
  return specs;
}

/**
 * Extract a concise widget title for prompt context & matching.
 */
export function getWidgetTitle(spec: WidgetSpec): string {
  const cfg = spec.components[0]?.config;
  if (!cfg) return spec.category;
  if ("title" in cfg && typeof cfg.title === "string") return cfg.title;
  if (cfg.type === "overlay-definition") return `Definition: ${cfg.term}`;
  if (cfg.type === "overlay-highlight") return cfg.label || "Highlight";
  if (cfg.type === "overlay-annotation") return `Note (${cfg.anchor_paragraph_id})`;
  if (cfg.type === "panel-progress") return "Reading Progress";
  return spec.category;
}

/**
 * Build a compact, substantive document context string for LLM prompts.
 * Includes abstract, section hierarchy, relevant section paragraphs,
 * citations, figures, and terms.
 */
export function buildDocumentPromptContext(
  doc: DocumentStructure,
  targetRegionId?: string | null,
  visibleSectionId?: string | null,
  maxChars = 9000
): string {
  const parts: string[] = [];
  parts.push(`Paper ID: ${doc.paper_id}`);
  parts.push(`Title: ${doc.title}`);
  parts.push(`Authors: ${doc.authors.join(", ")}`);
  if (doc.abstract) {
    parts.push(`Abstract: ${doc.abstract.slice(0, 900)}`);
  }

  parts.push(
    "Sections:\n" +
      doc.sections
        .map(
          (s) =>
            `  - ${s.id} (depth ${s.depth}): "${s.title}" [pp.${s.page_range.start}-${s.page_range.end}, ${s.paragraph_ids.length} paras]`
        )
        .join("\n")
  );

  // Select priority paragraphs: targeted section/paragraph, visible section, then key sections
  const prioritized = new Map<string, string>();

  const addSectionParas = (secId: string | null | undefined, cap = 8) => {
    if (!secId) return;
    const sec = doc.sections.find((s) => s.id === secId);
    if (!sec) return;
    for (const pid of sec.paragraph_ids.slice(0, cap)) {
      const p = doc.paragraphs.find((x) => x.id === pid);
      if (p && !prioritized.has(p.id)) {
        prioritized.set(
          p.id,
          `[${p.id} | ${sec.title} | p.${p.bbox.page}] ${p.text}`
        );
      }
    }
  };

  if (targetRegionId) {
    const directPara = doc.paragraphs.find((p) => p.id === targetRegionId);
    if (directPara) {
      prioritized.set(
        directPara.id,
        `[${directPara.id} | p.${directPara.bbox.page}] ${directPara.text}`
      );
      addSectionParas(directPara.section_id, 6);
    } else {
      addSectionParas(targetRegionId, 10);
    }
  }
  addSectionParas(visibleSectionId, 6);

  // Also include representative paragraphs across top-level sections
  for (const sec of doc.sections.filter((s) => s.depth === 0).slice(0, 8)) {
    addSectionParas(sec.id, 2);
  }

  let paraText = "";
  for (const entry of prioritized.values()) {
    if (paraText.length + entry.length > maxChars) break;
    paraText += entry + "\n";
  }
  if (paraText) {
    parts.push("Relevant Paragraphs:\n" + paraText.trim());
  }

  if (doc.figures.length > 0) {
    parts.push(
      "Figures & Tables:\n" +
        doc.figures
          .slice(0, 10)
          .map((f) => `  - ${f.id} (${f.type}, p.${f.bbox.page}): ${f.caption.slice(0, 180)}`)
          .join("\n")
    );
  }

  if (doc.terms.length > 0) {
    parts.push(
      "Extracted Terms:\n" +
        doc.terms
          .slice(0, 12)
          .map((t) => `  - ${t.term} (${t.paragraph_id}): ${t.definition.slice(0, 160)}`)
          .join("\n")
    );
  }

  const resolvedCitations = doc.citations.filter((c) => c.resolved || c.in_library);
  if (resolvedCitations.length > 0) {
    parts.push(
      "Citations:\n" +
        resolvedCitations
          .slice(0, 12)
          .map(
            (c) =>
              `  - ${c.marker} (${c.paragraph_id})${c.in_library ? " [IN LIBRARY]" : ""}: ${
                c.resolved
                  ? `${c.resolved.title} (${c.resolved.year ?? "n.d."})${
                      c.resolved.abstract ? ` — ${c.resolved.abstract.slice(0, 180)}` : ""
                    }`
                  : "unresolved"
              }`
          )
          .join("\n")
    );
  }

  return parts.join("\n\n");
}

function normalizeTitleForMatch(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Scenario S2 (Paper Table 1 & Appendix A.2):
 * Build rich library-overlap context for cited papers already present in the user's
 * library, including mini-abstracts, paper IDs, and links/snippets of the user's prior
 * committed annotations or notes on those overlapping papers.
 */
export function buildCrossReferenceLibraryContext(
  doc: DocumentStructure,
  allLibraryDocs: DocumentStructure[],
  committedWidgets: WidgetSpec[]
): string {
  const otherDocs = allLibraryDocs.filter((d) => d.paper_id !== doc.paper_id);
  if (otherDocs.length === 0) return "";

  const matchedDocs = new Map<string, { libDoc: DocumentStructure; markers: string[] }>();

  for (const cit of doc.citations) {
    if (!cit.in_library && !cit.resolved?.title) continue;
    const citedTitle = cit.resolved?.title ? normalizeTitleForMatch(cit.resolved.title) : "";
    for (const libDoc of otherDocs) {
      const libNorm = normalizeTitleForMatch(libDoc.title);
      const titleMatch =
        citedTitle.length >= 12 &&
        (libNorm === citedTitle || libNorm.includes(citedTitle) || citedTitle.includes(libNorm));
      if (titleMatch) {
        const entry = matchedDocs.get(libDoc.paper_id) ?? { libDoc, markers: [] };
        if (!entry.markers.includes(cit.marker)) entry.markers.push(cit.marker);
        matchedDocs.set(libDoc.paper_id, entry);
      }
    }
  }

  // Fallback: if no resolved titles matched yet, still expose library catalog so LLM can cross-reference
  const entries =
    matchedDocs.size > 0
      ? Array.from(matchedDocs.values())
      : otherDocs.slice(0, 5).map((libDoc) => ({ libDoc, markers: [] as string[] }));

  const lines: string[] = [
    matchedDocs.size > 0
      ? `Overlapping Cited Papers Already in User's Library (${matchedDocs.size} matched):`
      : "Other Papers in User's Library (available for cross-reference):",
  ];

  for (const { libDoc, markers } of entries) {
    const priorAnnotations: string[] = [];
    for (const w of committedWidgets) {
      if (w.anchor.paper_id !== libDoc.paper_id) continue;
      for (const comp of w.components) {
        const cfg = comp.config;
        if (cfg.type === "margin-notes") {
          for (const n of cfg.notes.slice(0, 3)) {
            priorAnnotations.push(
              `[Margin Note p.${n.page}${n.tags.length ? ` #${n.tags.join(" #")}` : ""}] ${n.content.slice(0, 140)}`
            );
          }
        } else if (cfg.type === "overlay-annotation") {
          priorAnnotations.push(`[Annotation ${cfg.anchor_paragraph_id}] ${cfg.content.slice(0, 140)}`);
        } else if (cfg.type === "overlay-highlight" && (cfg.label || cfg.tooltip_content)) {
          priorAnnotations.push(
            `[Highlight ${cfg.anchor_paragraph_id}] ${cfg.label ?? ""}: ${(cfg.tooltip_content ?? "").slice(0, 120)}`
          );
        } else if (cfg.type === "overlay-definition") {
          priorAnnotations.push(`[Saved Definition] ${cfg.term}: ${cfg.definition.slice(0, 120)}`);
        }
      }
    }

    lines.push(
      `  - paper_id="${libDoc.paper_id}" | Title: "${libDoc.title}"` +
        (markers.length > 0 ? ` | Cited as: ${markers.join(", ")}` : "") +
        `\n    Authors: ${libDoc.authors.join(", ")}` +
        (libDoc.abstract ? `\n    Mini-Abstract: ${libDoc.abstract.slice(0, 420)}` : "") +
        (priorAnnotations.length > 0
          ? `\n    User's Prior Annotations in this paper:\n      * ${priorAnnotations.slice(0, 4).join("\n      * ")}`
          : "\n    User's Prior Annotations: none yet")
    );
  }

  return lines.join("\n");
}

/**
 * Resolve & normalize a generated WidgetSpec against SQLite DocumentStructure:
 * - Fixes overlay anchor_bbox coordinates using actual paragraph/selection bbox
 * - Populates real section page ranges & reading times for panel-progress
 * - Ensures complexity and spatial_impact ratings are accurate (Paper Section 4 & 5.3)
 */
export function resolveAndNormalizeWidgetSpec(
  spec: WidgetSpec,
  intent: IntentSpec,
  doc: DocumentStructure | null
): WidgetSpec {
  const normalized: WidgetSpec = {
    ...spec,
    components: spec.components.map((entry) => ({
      ...entry,
      config: normalizeComponentConfig(entry.config, intent, doc),
    })),
  };

  const firstConfig = normalized.components[0]?.config;

  // Enforce placement consistency
  if (firstConfig) {
    if (
      firstConfig.type === "overlay-highlight" ||
      firstConfig.type === "overlay-definition" ||
      firstConfig.type === "overlay-annotation"
    ) {
      // Resolve exact PDF-point bbox from selection or paragraph
      const resolvedBbox = resolveOverlayBBox(firstConfig, intent, doc);
      normalized.position = {
        placement: "overlay",
        anchor_bbox: resolvedBbox,
        offset:
          normalized.position.placement === "overlay"
            ? normalized.position.offset
            : { x: 0, y: 0 },
      };
    } else if (firstConfig.type === "margin-notes") {
      normalized.position = {
        placement: "margin",
        width:
          normalized.position.placement === "margin"
            ? normalized.position.width
            : 290,
      };
    } else if (normalized.position.placement !== "panel") {
      normalized.position = {
        placement: "panel",
        order: 0,
        height: 5,
      };
    }
  }

  // Classify complexity & spatial_impact consistently with Paper Section 4 & 5.3
  normalized.complexity = inferComplexity(normalized);
  normalized.spatial_impact = inferSpatialImpact(normalized);

  // Preserve confidence & r_i / r_b in provenance
  normalized.provenance = {
    ...normalized.provenance,
    intent_relevance:
      normalized.provenance.intent_relevance ?? intent.intent_relevance,
    behavioral_evidence:
      normalized.provenance.behavioral_evidence ?? intent.behavioral_evidence,
    confidence: normalized.provenance.confidence ?? intent.confidence,
  };

  return normalized;
}

/**
 * Scenario S5 (Appendix A.5) & Paper Section 4:
 * Resolve and ground `data_dependencies` declared by a WidgetSpec against the
 * PaperMage DocumentStructures in SQLite. For multi-paper / comparison widgets,
 * ensures each referenced open paper's method/relevant section is explicitly
 * linked as a grounded data dependency.
 */
export function hydrateDataDependencies(
  spec: WidgetSpec,
  intent: IntentSpec,
  sourceDocs: DocumentStructure[]
): WidgetSpec {
  if (sourceDocs.length === 0) return spec;
  const docMap = new Map(sourceDocs.map((d) => [d.paper_id, d]));

  const findPreferredSection = (d: DocumentStructure, queryHint: string) => {
    const q = queryHint.toLowerCase();
    const keywords = q.includes("method") || q.includes("setup") || q.includes("experiment")
      ? ["method", "experiment", "setup", "evaluation", "approach", "model"]
      : q.includes("related") || q.includes("citation")
        ? ["related", "background", "introduction"]
        : ["method", "result", "evaluation", "introduction"];
    for (const kw of keywords) {
      const hit = d.sections.find((s) => s.title.toLowerCase().includes(kw));
      if (hit) return hit;
    }
    return d.sections[0] ?? null;
  };

  // Resolve any dependencies already declared by the LLM against real section/paragraph IDs
  const resolvedDeps = spec.data_dependencies.map((dep) => {
    const d = docMap.get(dep.source.paper_id);
    if (!d) return dep;
    if (dep.source.region_type === "section") {
      const exists = d.sections.some((s) => s.id === dep.source.region_id);
      if (!exists) {
        const sec = findPreferredSection(d, dep.query);
        if (sec) {
          return {
            ...dep,
            source: { ...dep.source, region_id: sec.id },
          };
        }
      }
    } else if (dep.source.region_type === "paragraph") {
      const exists = d.paragraphs.some((p) => p.id === dep.source.region_id);
      if (!exists && d.paragraphs[0]) {
        return {
          ...dep,
          source: { ...dep.source, region_id: d.paragraphs[0].id },
        };
      }
    }
    return dep;
  });

  // For multi-paper / comparison synthesis, ensure every participating open paper is represented
  const existingPaperIds = new Set(resolvedDeps.map((d) => d.source.paper_id));
  const isMultiPaper =
    intent.scope === "multi-paper" ||
    intent.category === "comparison" ||
    sourceDocs.length > 1;

  if (isMultiPaper && resolvedDeps.length < sourceDocs.length) {
    const queryText =
      intent.data_requirements ||
      intent.raw_request ||
      `${intent.category} synthesis`;
    for (const d of sourceDocs) {
      if (existingPaperIds.has(d.paper_id)) continue;
      const sec = findPreferredSection(d, queryText);
      resolvedDeps.push({
        source: {
          paper_id: d.paper_id,
          region_type: sec ? "section" : "full",
          region_id: sec?.id,
        },
        query: queryText.slice(0, 120),
        target_field:
          spec.components[0]?.config.type === "panel-table"
            ? "rows"
            : spec.components[0]?.config.type === "panel-canvas"
              ? "nodes"
              : "content",
      });
    }
  }

  return {
    ...spec,
    data_dependencies: resolvedDeps,
  };
}

function normalizeComponentConfig(
  config: ComponentConfig,
  intent: IntentSpec,
  doc: DocumentStructure | null
): ComponentConfig {
  if (config.type === "panel-progress" && doc && doc.sections.length > 0) {
    // Ground sections strictly in real DocumentStructure page ranges
    const topSections = doc.sections.filter((s) => s.depth === 0);
    const sourceSections = topSections.length > 0 ? topSections : doc.sections.slice(0, 10);
    const groundedSections = sourceSections.map((s) => {
      const words = doc.paragraphs
        .filter((p) => s.paragraph_ids.includes(p.id))
        .reduce((acc, p) => acc + p.text.split(/\s+/).length, 0);
      const estMinutes = Math.max(1, Math.round(words / 180));
      return {
        name: s.title,
        section_id: s.id,
        page_start: s.page_range.start,
        page_end: Math.max(s.page_range.start, s.page_range.end),
        estimated_minutes: estMinutes,
      };
    });
    return {
      ...config,
      sections: groundedSections,
    };
  }

  if (
    config.type === "overlay-definition" &&
    intent.target?.selected_text &&
    (!config.term || config.term.toLowerCase() === "term")
  ) {
    return { ...config, term: intent.target.selected_text.slice(0, 60) };
  }

  return config;
}

function resolveOverlayBBox(
  config: ComponentConfig,
  intent: IntentSpec,
  doc: DocumentStructure | null
): { page: number; x: number; y: number; width: number; height: number } {
  // 1. Exact selection bbox from TextLayer (already in PDF points)
  if (intent.target?.bbox && intent.target.bbox.width > 0 && intent.target.bbox.height > 0) {
    return intent.target.bbox;
  }

  // 2. Paragraph bbox from DocumentStructure
  if (doc) {
    const anchorPid =
      "anchor_paragraph_id" in config ? config.anchor_paragraph_id : intent.target?.region_id;
    if (anchorPid) {
      const para = doc.paragraphs.find((p) => p.id === anchorPid);
      if (para) return para.bbox;
    }
    // Try matching selected_text inside paragraphs
    if (intent.target?.selected_text) {
      const needle = intent.target.selected_text.toLowerCase().slice(0, 40);
      const matched = doc.paragraphs.find((p) => p.text.toLowerCase().includes(needle));
      if (matched) return matched.bbox;
    }
    // Fallback to first paragraph of targeted section
    if (intent.target?.region_id) {
      const sec = doc.sections.find((s) => s.id === intent.target?.region_id);
      if (sec && sec.paragraph_ids[0]) {
        const para = doc.paragraphs.find((p) => p.id === sec.paragraph_ids[0]);
        if (para) return para.bbox;
      }
    }
    if (doc.paragraphs[0]) return doc.paragraphs[0].bbox;
  }

  return { page: 1, x: 108, y: 180, width: 380, height: 32 };
}

export function inferComplexity(spec: WidgetSpec): "low" | "medium" | "high" {
  const type = spec.components[0]?.config.type;
  if (
    spec.components.length > 1 ||
    spec.data_dependencies.length > 1 ||
    type === "panel-canvas" ||
    type === "margin-notes" ||
    type === "panel-chart" ||
    (type === "panel-table" && (spec.components[0].config.rows.length >= 4 || spec.components[0].config.columns.length >= 4))
  ) {
    return "high";
  }
  if (
    type === "overlay-highlight" ||
    type === "overlay-definition" ||
    type === "overlay-annotation" ||
    type === "panel-card"
  ) {
    return "low";
  }
  return "medium";
}

export function inferSpatialImpact(spec: WidgetSpec): "minimal" | "moderate" | "major" {
  if (spec.position.placement === "margin") return "major";
  if (spec.position.placement === "overlay") return "minimal";
  const type = spec.components[0]?.config.type;
  if (
    type === "panel-canvas" ||
    (type === "panel-table" && spec.data_dependencies.length > 1) ||
    spec.components.length > 1
  ) {
    return "major";
  }
  return "moderate";
}
