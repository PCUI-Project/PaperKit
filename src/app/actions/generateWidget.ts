"use server";

import { generateStructured, isLLMConfigured } from "@/lib/model";
import { db } from "@/db";
import { preferences } from "@/db/schema";
import { WidgetSpec } from "@/schemas/widget";
import { IntentSpec } from "@/schemas/intent";
import {
  loadDocumentById,
  loadDocumentsByIds,
  loadAllLibraryDocuments,
  loadActiveWidgets,
  buildDocumentPromptContext,
  buildCrossReferenceLibraryContext,
  getWidgetTitle,
  hydrateDataDependencies,
  resolveAndNormalizeWidgetSpec,
} from "@/lib/dataResolver";
import { z } from "zod";

export interface GenerateWidgetContext {
  activePaperId: string;
  openPaperIds?: string[];
  visibleSectionId?: string | null;
  targetWidgetSpec?: WidgetSpec | null;
  refinementText?: string;
}

const LlmWidgetSpec = WidgetSpec.omit({ id: true }).extend({
  provenance: z.object({
    source: z.enum(["user", "system"]),
    original_intent: z.any(),
    refinement_chain: z
      .array(
        z.object({
          request: z.string(),
          timestamp: z.string(),
        })
      )
      .default([]),
    created_at: z.string(),
    committed_at: z.string().nullable().default(null),
  }),
});

/**
 * Stage 2: Proposal Generation.
 * Transforms a structured IntentSpec into a reviewable, schema-validated WidgetSpec
 * via structured LLM output. Generation failures degrade gracefully by throwing a
 * typed error rather than committing or surfacing invalid proposals (Paper Section 3.2).
 */
export async function generateWidget(
  intent: IntentSpec,
  context: GenerateWidgetContext
): Promise<z.infer<typeof WidgetSpec>> {
  const {
    activePaperId,
    openPaperIds = [],
    visibleSectionId,
    targetWidgetSpec,
    refinementText,
  } = context;

  const doc = loadDocumentById(activePaperId);
  const openIds = Array.from(new Set([activePaperId, ...openPaperIds]));
  const openDocs = loadDocumentsByIds(openIds);
  const allLibraryDocs = loadAllLibraryDocuments();
  const committedWidgets = loadActiveWidgets();

  const targetWidget =
    targetWidgetSpec ??
    (intent.target_widget_id
      ? committedWidgets.find((w) => w.id === intent.target_widget_id) ?? null
      : null);

  // Proposed deletion wraps the existing committed widget for consent-gated review (Paper Fig. 1)
  if (intent.operation === "delete" && targetWidget) {
    const now = new Date().toISOString();
    return {
      ...targetWidget,
      id: crypto.randomUUID(),
      operation: "delete",
      target_widget_id: targetWidget.id,
      change_summary: [`Remove "${getWidgetTitle(targetWidget)}" from workspace`],
      trigger_explanation:
        intent.trigger_reason ?? `Propose deleting "${getWidgetTitle(targetWidget)}"`,
      provenance: {
        ...targetWidget.provenance,
        source: intent.source,
        original_intent: intent,
        created_at: now,
        committed_at: null,
        confidence: intent.confidence,
        intent_relevance: intent.intent_relevance,
        behavioral_evidence: intent.behavioral_evidence,
      },
    };
  }

  if (!isLLMConfigured()) {
    throw new Error(
      "LLM is not configured. Copy .env.example to .env.local and set LLM_PROVIDER plus your API key."
    );
  }

  const docContextBlocks: string[] = [];
  let sourceDocsForDeps = doc ? [doc] : [];
  if (intent.scope === "multi-paper" || intent.category === "comparison") {
    const docsToInclude =
      openDocs.length >= 2 ? openDocs : allLibraryDocs.slice(0, 3);
    sourceDocsForDeps = docsToInclude;
    for (const d of docsToInclude) {
      docContextBlocks.push(
        buildDocumentPromptContext(
          d,
          intent.target?.region_id,
          visibleSectionId,
          4500
        )
      );
    }
  } else if (doc) {
    docContextBlocks.push(
      buildDocumentPromptContext(
        doc,
        intent.target?.region_id,
        visibleSectionId,
        8500
      )
    );
  }

  // Scenario S2 (Appendix A.2): enrich cross-reference generation with library overlap
  // mini-abstracts, exact paper_ids, and the user's prior annotations on those papers.
  if (doc && intent.category === "cross-reference") {
    const libraryOverlapBlock = buildCrossReferenceLibraryContext(
      doc,
      allLibraryDocs,
      committedWidgets
    );
    if (libraryOverlapBlock) {
      docContextBlocks.push(libraryOverlapBlock);
    }
  }

  const existingWidgets =
    committedWidgets
      .map(
        (w) =>
          `${w.id}: "${getWidgetTitle(w)}" (${w.category}/${w.position.placement})`
      )
      .join(", ") || "none";

  const prefRows = db.select().from(preferences).all();
  const complexityPref =
    prefRows.find((p) => p.category === intent.category)?.complexityPreference ??
    "neutral";

  const systemPrompt = `You are the Stage 2 Proposal Generator for PaperKit, an academic reading environment implementing Proposal-Commit UI (PCUI).
Produce a complete, substantive, strictly schema-conformant WidgetSpec grounded in the provided paper content. Never invent facts not in the paper; use real numbers, terms, citations, and section IDs.

Bounded Component Library (14 typed components):
Panel widgets (placement: "panel"):
- panel-text: Markdown summary, explanation, or walkthrough
- panel-table: Sortable structured table (comparisons, parameters, experimental setups)
- panel-list: Expandable accordion list (citation context panel with in_library/relevance/link_paper_id, glossaries, key points)
- panel-card: Compact info card (summary, metadata, citation variants)
- panel-chart: Quantitative bar, line, scatter, pie, or network chart
- panel-timeline: Vertical event/section sequence with link_region
- panel-progress: Dynamic reading progress overview (minimap or detailed)
- panel-canvas: Interactive node-edge concept map / synthesis canvas
- panel-code: Code, algorithm, or mathematical implementation view with language & explanation
- panel-quiz: Interactive multiple-choice comprehension quiz with correct_index & explanation

Layout-affecting margin widget (placement: "margin"):
- margin-notes: Persistent margin note system beside the PDF with paragraph-anchored notes, tags, search, and export

Overlay widgets (placement: "overlay"):
- overlay-highlight: Colored text highlight anchored on PDF
- overlay-definition: Inline floating definition card anchored on highlighted term
- overlay-annotation: Inline margin note pin anchored on PDF paragraph

Operations:
- operation: "add" for a new widget.
- operation: "modify" when modifying targetWidget: keep the same placement/anchor unless explicitly asked to move, set target_widget_id to the target widget's ID, and populate change_summary with 1–4 concise bullet strings describing what changed.

Rules:
- Populate ALL content fields with real substantive content grounded in the paper text.
- For cross-reference proposals (Scenario S2), use panel-list with real in_library: true, link_paper_id matching the library paper_id, relevance ("high"|"medium"|"low"), mini-abstracts, and mention any prior user annotations from that library paper in the item body.
- Set anchor.paper_id to "${activePaperId}" and anchor.region_id to a real section or paragraph ID.
- Set provenance.created_at to "${new Date().toISOString()}" and provenance.committed_at to null.
- User complexity preference for ${intent.category}: ${complexityPref}.`;

  const userPrompt = `Intent: ${JSON.stringify(intent, null, 2)}
${targetWidget ? `\nExisting target widget to modify:\n${JSON.stringify(targetWidget, null, 2)}` : ""}
${refinementText ? `\nRefinement instruction from user: "${refinementText}"` : ""}

Existing committed widgets: ${existingWidgets}

Document Context:
${docContextBlocks.join("\n\n---\n\n") || "(no document loaded)"}`;

  const widgetSchemaHint = `{
  "category": "${intent.category}",
  "operation": "${intent.operation ?? "add"}",
  "target_widget_id": ${targetWidget ? `"${targetWidget.id}"` : "null"},
  "change_summary": ["if operation is modify, 1-4 concise bullet changes; else []"],
  "complexity": "low" | "medium" | "high",
  "spatial_impact": "minimal" | "moderate" | "major",
  "components": [
    {
      "config": {
        "type": "one of: panel-text | panel-table | panel-list | panel-card | panel-chart | panel-timeline | panel-progress | panel-canvas | panel-code | panel-quiz | margin-notes | overlay-highlight | overlay-definition | overlay-annotation"
      }
    }
  ],
  "data_dependencies": [],
  "anchor": {
    "paper_id": "${activePaperId}",
    "region_type": "page" | "section" | "paragraph" | "sentence" | "span",
    "region_id": "real section or paragraph id"
  },
  "position": { "placement": "panel", "order": 0, "height": 5 }
    OR { "placement": "margin", "width": 290 }
    OR { "placement": "overlay", "anchor_bbox": { "page": 1, "x": 108, "y": 200, "width": 380, "height": 32 }, "offset": { "x": 0, "y": 0 } },
  "trigger_explanation": "one-line explanation",
  "provenance": {
    "source": "${intent.source}",
    "original_intent": {},
    "refinement_chain": [],
    "created_at": "${new Date().toISOString()}",
    "committed_at": null
  }
}

Exact config fields per component type:
- panel-text: { type, title, body (markdown), collapsible (bool) }
- panel-table: { type, title, columns: [{ name, key, type: "text"|"number"|"badge", sortable: true }], rows: [{ [key]: "string" }], variant: "expanded"|"compact" }
- panel-list: { type, title, items: [{ title, body, tags?: string[], link_region?: string, link_paper_id?: string, in_library?: bool, relevance?: "high"|"medium"|"low" }], default_expanded: true }
- panel-card: { type, variant: "summary"|"metadata"|"citation", title, body, metadata?: { [k]: "string" }, color_accent?: "#6366f1" }
- panel-chart: { type, chart_type: "bar"|"line"|"scatter"|"pie"|"network", title, x_axis?: { label, type: "category"|"number" }, y_axis?: { label }, series?: [{ name, color?, data: [{ x, y (number) }] }], nodes?: [{ id, label }], edges?: [{ source, target, label? }] }
- panel-timeline: { type, title, events: [{ label, position, description?, link_region? }], scale: "sequence"|"time" }
- panel-progress: { type, sections: [{ name, section_id, page_start (int), page_end (int), estimated_minutes? }], variant: "detailed"|"minimap" }
- panel-canvas: { type, title, nodes: [{ id, label, x (number), y (number), color? }], edges: [{ source, target, label? }], editable: true }
- panel-code: { type, title, language, code, explanation?, link_region? }
- panel-quiz: { type, title, questions: [{ id, question, options: string[], correct_index (int), explanation, link_region? }] }
- margin-notes: { type, title, notes: [{ id, paragraph_id, section_title?, page (int), content, tags: string[], created_at }], available_tags: string[], searchable: true, exportable: true }
- overlay-highlight: { type, anchor_paragraph_id, offsets: { start, end }, color, tooltip_content?, label? }
- overlay-definition: { type, term, definition, source_description?, anchor_paragraph_id, offsets: { start, end } }
- overlay-annotation: { type, anchor_paragraph_id, content, tags?: string[], color }`;

  const llmOut = await generateStructured({
    schema: LlmWidgetSpec,
    system: systemPrompt,
    prompt: userPrompt,
    schemaHint: widgetSchemaHint,
    maxRetries: 2,
  });

  const rawSpec = {
    ...llmOut,
    id: crypto.randomUUID(),
    operation: intent.operation ?? "add",
    target_widget_id: targetWidget?.id ?? intent.target_widget_id ?? null,
    provenance: {
      ...llmOut.provenance,
      source: intent.source,
      original_intent: intent,
      created_at: new Date().toISOString(),
      committed_at: null,
      intent_relevance: intent.intent_relevance,
      behavioral_evidence: intent.behavioral_evidence,
      confidence: intent.confidence,
    },
  };

  const parsed = WidgetSpec.parse(rawSpec);
  const hydrated = hydrateDataDependencies(parsed, intent, sourceDocsForDeps);
  return resolveAndNormalizeWidgetSpec(hydrated, intent, doc);
}
