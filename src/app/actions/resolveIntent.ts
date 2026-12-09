"use server";

import { generateStructured, isLLMConfigured } from "@/lib/model";
import { db } from "@/db";
import { preferences } from "@/db/schema";
import { IntentSpec, WidgetCategory } from "@/schemas/intent";
import {
  loadDocumentById,
  loadDocumentsByIds,
  loadActiveWidgets,
  getWidgetTitle,
} from "@/lib/dataResolver";
import { getRecentDecisionSummary } from "@/app/actions/recordDecision";
import { z } from "zod";

/** Paper Section 4: AI-initiated discard floor remains fixed at 0.35 */
const AI_DISCARD_THRESHOLD = 0.35;

export interface ResolveIntentContext {
  activePaperId: string;
  visibleSectionId?: string | null;
  selectedText?: string;
  selectedBbox?: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  openPaperIds?: string[];
}

export interface ResolveIntentResult {
  intent: IntentSpec;
}

/**
 * Stage 1 (User-Initiated): Resolve a natural-language user request into a
 * structured IntentSpec supporting add, modify, delete, and multi-widget requests.
 * User-initiated requests bypass the 0.35 AI discard threshold (Paper Section 4).
 */
export async function resolveIntent(
  userText: string,
  context: ResolveIntentContext
): Promise<ResolveIntentResult> {
  if (!isLLMConfigured()) {
    throw new Error(
      "LLM is not configured. Copy .env.example to .env.local and set LLM_PROVIDER plus your API key."
    );
  }

  const {
    activePaperId,
    visibleSectionId,
    selectedText,
    selectedBbox,
    openPaperIds = [],
  } = context;

  const doc = loadDocumentById(activePaperId);
  const allOpenIds = Array.from(new Set([activePaperId, ...openPaperIds]));
  const openDocs = loadDocumentsByIds(allOpenIds);
  const committedWidgets = loadActiveWidgets();

  const sectionList = doc
    ? doc.sections.map(
        (s) =>
          `${s.id}: "${s.title}" (pp. ${s.page_range.start}–${s.page_range.end})`
      )
    : [];

  const widgetSummary =
    committedWidgets
      .map(
        (w) =>
          `id=${w.id} | title="${getWidgetTitle(w)}" | category=${w.category} | type=${
            w.components[0]?.config.type ?? "unknown"
          } | placement=${w.position.placement}`
      )
      .join("\n  ") || "none";

  const prefRows = db.select().from(preferences).all();
  const affinityMap = prefRows
    .map(
      (p) =>
        `${p.category}: accept=${p.acceptanceRate.toFixed(2)}, pal=${p.averagePal.toFixed(1)}s`
    )
    .join(", ");

  const decisionHistory = await getRecentDecisionSummary(15);

  const systemPrompt = `You are the Stage 1 Intent Resolver for PaperKit, an academic reading environment implementing Proposal-Commit UI (PCUI).
Given a user request, document context, committed widgets, and recent decision history, produce a structured IntentSpec.

Rules:
1. Operations (PCUI lifecycle — Paper Figure 1 & Section 3):
   - Use operation: "add" for creating a new widget.
   - Use operation: "modify" + target_widget_id when the user wants to edit, update, condense, expand, reformat, or add columns/items to an EXISTING committed widget.
   - Use operation: "delete" + target_widget_id when the user asks to remove or delete an EXISTING committed widget.
2. Multi-widget requests:
   - If the user explicitly asks for multiple distinct widgets at once, set sub_requests to an array of 2–3 concise individual requests.
3. Ambiguity:
   - If clear, set clarification_needed: false.
   - Only if genuinely ambiguous, set clarification_needed: true with 2–3 short clarification_options.
4. Confidence scoring (Paper Section 4 Eq. 1):
   - Assign intent_relevance (r_i in [0,1]) and behavioral_evidence (r_b in [0,1], typically 1.0 for explicit user requests).
   - Set confidence = 0.5 * r_i + 0.5 * r_b.
5. Scope defaults:
   - 1 paper open -> single-paper; 2+ papers open for comparison/synthesis -> multi-paper; persistent margin notes or reading progress -> session-level.
6. Categories:
   - annotation, summary, visualization, cross-reference, comparison, quiz, timer-progress, glossary, extraction, canvas-synthesis, code.

Preference affinities: ${affinityMap || "all neutral"}`;

  const userPrompt = `User request: "${userText}"
Active paper: ${doc ? `${doc.paper_id} ("${doc.title}")` : activePaperId}
Open papers: ${openDocs.map((d) => `${d.paper_id} ("${d.title}")`).join("; ")}
Sections: [${sectionList.slice(0, 25).join("; ")}]
Visible section: ${visibleSectionId ?? "unknown"}
Committed widgets:
  ${widgetSummary}
Recent decision history:
${decisionHistory}
${selectedText ? `Selected text: "${selectedText}"` : ""}
${selectedBbox ? `Selection bbox (PDF pts): page ${selectedBbox.page}, x=${selectedBbox.x.toFixed(1)}, y=${selectedBbox.y.toFixed(1)}` : ""}`;

  const intentSchemaHint = `{
  "category": "annotation" | "summary" | "visualization" | "cross-reference" | "comparison" | "quiz" | "timer-progress" | "glossary" | "extraction" | "canvas-synthesis" | "code",
  "operation": "add" | "modify" | "delete",
  "target_widget_id": "string (only when operation is modify or delete)",
  "scope": "single-paper" | "multi-paper" | "session-level",
  "target": {
    "paper_id": "${activePaperId}",
    "region_type": "page" | "section" | "paragraph" | "sentence" | "span",
    "region_id": "section or paragraph id from context"
  },
  "data_requirements": "optional string",
  "constraints": "optional string",
  "source": "user",
  "intent_relevance": 0.95,
  "behavioral_evidence": 1.0,
  "confidence": 0.975,
  "trigger_reason": "short one-line explanation",
  "sub_requests": ["optional array of 2-3 individual requests only if user asked for multiple widgets"],
  "clarification_needed": false,
  "clarification_options": ["only if clarification_needed is true"]
}`;

  const out = await generateStructured({
    schema: IntentSpec,
    system: systemPrompt,
    prompt: userPrompt,
    schemaHint: intentSchemaHint,
    maxRetries: 1,
  });

  const ri = out.intent_relevance ?? 0.95;
  const rb = out.behavioral_evidence ?? 1.0;
  const c = Number((0.5 * ri + 0.5 * rb).toFixed(3));

  const normalized: IntentSpec = {
    ...out,
    source: "user",
    intent_relevance: ri,
    behavioral_evidence: rb,
    confidence: c,
    raw_request: userText,
    target: selectedText
      ? {
          paper_id: activePaperId,
          region_type: "span",
          region_id:
            out.target?.region_id ?? `page-${selectedBbox?.page ?? 1}-selection`,
          selected_text: selectedText,
          bbox: selectedBbox,
        }
      : out.target,
  };

  return { intent: normalized };
}

// ---------------------------------------------------------------------------
// Stage 1 (AI-Initiated): Behavioral Signal Intent Resolution & Confidence Gate
// ---------------------------------------------------------------------------

export interface BehavioralSignalInput {
  detector:
    | "reread"
    | "rapid-switch"
    | "citation-dwell"
    | "highlight-accumulation"
    | "sustained-session";
  activePaperId: string;
  openPaperIds: string[];
  visibleSectionId: string | null;
  paragraphId?: string;
  page?: number;
  metrics: {
    reentryCount?: number;
    switchCount?: number;
    dwellSeconds?: number;
    citationCount?: number;
    libraryOverlapCount?: number;
    highlightedTerms?: string[];
    sessionMinutes?: number;
    scrollFraction?: number;
  };
  pendingProposalCategories?: string[];
}

export interface BehavioralIntentResult {
  action: "discard" | "nudge" | "full_proposal";
  reason?: string;
  intent?: IntentSpec;
}

const BehavioralEvalSchema = z.object({
  category: WidgetCategory,
  scope: z.enum(["single-paper", "multi-paper", "session-level"]),
  intent_relevance: z.number().min(0).max(1),
  behavioral_evidence: z.number().min(0).max(1),
  presentation_mode: z.enum(["nudge", "full_proposal"]),
  is_redundant: z.boolean(),
  trigger_reason: z.string(),
  data_requirements: z.string().optional(),
});

export async function resolveBehavioralIntent(
  signal: BehavioralSignalInput
): Promise<BehavioralIntentResult> {
  if (!isLLMConfigured()) {
    return { action: "discard", reason: "LLM not configured" };
  }

  const doc = loadDocumentById(signal.activePaperId);
  const committedWidgets = loadActiveWidgets();
  const decisionHistory = await getRecentDecisionSummary(20);

  const existingSummary =
    committedWidgets
      .map(
        (w) =>
          `${w.category} (${w.components[0]?.config.type ?? "?"}, paper=${w.anchor.paper_id})`
      )
      .join(", ") || "none";

  const systemPrompt = `You are the AI-initiated Intent Resolution engine for PaperKit (PCUI, Paper Section 4).
Given a passive reading behavior signal, workspace state, and past user decision history:
1. Score intent_relevance (r_i in [0, 1]): how relevant a proactive widget is to the reader's current task.
2. Score behavioral_evidence (r_b in [0, 1]): how strongly the observed behavior supports this intent.
3. Check is_redundant: set true if an active committed widget or pending proposal already serves this same function.
4. Select presentation_mode ("nudge" or "full_proposal") INDEPENDENTLY of confidence, based on interruption cost, user decision history, and spatial impact.
5. Provide a concise one-line trigger_reason.`;

  const userPrompt = `Detected behavioral signal: ${JSON.stringify(signal, null, 2)}
Active paper: ${doc ? `"${doc.title}" (${doc.paper_id})` : signal.activePaperId}
Committed widgets: ${existingSummary}
Pending proposal categories: ${(signal.pendingProposalCategories ?? []).join(", ") || "none"}
Recent decision history:
${decisionHistory}`;

  const behavioralSchemaHint = `{
  "category": "annotation" | "summary" | "visualization" | "cross-reference" | "comparison" | "quiz" | "timer-progress" | "glossary" | "extraction" | "canvas-synthesis" | "code",
  "scope": "single-paper" | "multi-paper" | "session-level",
  "intent_relevance": 0.0-1.0,
  "behavioral_evidence": 0.0-1.0,
  "presentation_mode": "nudge" | "full_proposal",
  "is_redundant": false,
  "trigger_reason": "concise one-line explanation",
  "data_requirements": "optional string"
}`;

  try {
    const evalOut = await generateStructured({
      schema: BehavioralEvalSchema,
      system: systemPrompt,
      prompt: userPrompt,
      schemaHint: behavioralSchemaHint,
      maxRetries: 1,
    });

    const confidence = Number(
      (0.5 * evalOut.intent_relevance + 0.5 * evalOut.behavioral_evidence).toFixed(
        3
      )
    );

    if (evalOut.is_redundant) {
      return {
        action: "discard",
        reason: "Suppressed functionally redundant AI-initiated intent",
      };
    }

    if (confidence < AI_DISCARD_THRESHOLD) {
      return {
        action: "discard",
        reason: `Confidence ${confidence.toFixed(2)} below fixed 0.35 floor`,
      };
    }

    const targetParaId =
      signal.paragraphId ||
      (signal.visibleSectionId
        ? doc?.sections.find((s) => s.id === signal.visibleSectionId)
            ?.paragraph_ids[0]
        : undefined) ||
      doc?.paragraphs[0]?.id ||
      "p1";

    const targetPara = doc?.paragraphs.find((p) => p.id === targetParaId);

    const intent: IntentSpec = {
      category: evalOut.category,
      operation: "add",
      scope: evalOut.scope,
      source: "system",
      intent_relevance: evalOut.intent_relevance,
      behavioral_evidence: evalOut.behavioral_evidence,
      confidence,
      presentation_mode: evalOut.presentation_mode,
      is_redundant: false,
      trigger_reason: evalOut.trigger_reason,
      data_requirements: evalOut.data_requirements,
      target: {
        paper_id: signal.activePaperId,
        region_type: signal.paragraphId ? "paragraph" : "section",
        region_id: signal.paragraphId ?? signal.visibleSectionId ?? targetParaId,
        selected_text: signal.metrics.highlightedTerms?.join(", "),
        bbox: targetPara?.bbox,
      },
      clarification_needed: false,
    };

    return {
      action: evalOut.presentation_mode,
      intent,
    };
  } catch (err) {
    console.warn("[resolveBehavioralIntent] LLM call failed, discarding signal:", err);
    return { action: "discard", reason: "Intent resolution failed" };
  }
}
