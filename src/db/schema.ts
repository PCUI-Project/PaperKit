import { sqliteTable, text, real, integer } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";

// -------------------------------------------------------------------
// Documents: parsed paper structures synced automatically from data/papers/
// -------------------------------------------------------------------
export const documents = sqliteTable("documents", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  authors: text("authors").notNull(),        // JSON array of strings
  structure: text("structure").notNull(),     // JSON: full DocumentStructure
  annotations: text("annotations"),          // JSON: pre-annotated regions (optional)
});

// -------------------------------------------------------------------
// Widgets: committed widget registry
// -------------------------------------------------------------------
export const widgets = sqliteTable("widgets", {
  id: text("id").primaryKey(),
  paperId: text("paper_id").notNull().references(() => documents.id),
  category: text("category").notNull(),
  placement: text("placement").notNull(),        // "panel" | "overlay" | "margin"
  specification: text("specification").notNull(), // JSON: full WidgetSpec
  anchor: text("anchor").notNull(),              // JSON: { paper_id, region_type, region_id }
  position: text("position").notNull(),          // JSON: PanelPosition | OverlayPosition | MarginPosition
  provenance: text("provenance").notNull(),      // JSON: provenance chain
  status: text("status").notNull().default("active"), // active | minimized | archived | removed
  createdAt: text("created_at").notNull(),
  committedAt: text("committed_at"),
  removedAt: text("removed_at"),
  lastInteractedAt: text("last_interacted_at"),
});

// -------------------------------------------------------------------
// Widget lifecycle events: post-commit removals & undos (Paper §5.2 & §7.2)
// -------------------------------------------------------------------
export const widgetEvents = sqliteTable("widget_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  widgetId: text("widget_id").notNull(),
  eventType: text("event_type").notNull(), // "removed" | "undone"
  studyCondition: text("study_condition").default("paperkit"),
  participantId: text("participant_id"),
  timestamp: text("timestamp").notNull(),
});

// -------------------------------------------------------------------
// Decisions: every surfaced proposal decision event (Paper Section 4 & 5.3)
// -------------------------------------------------------------------
export const decisions = sqliteTable("decisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  widgetId: text("widget_id").notNull(),
  decision: text("decision").notNull(),          // accepted | rejected | refined | ignored | timeout
  timestamp: text("timestamp").notNull(),
  proposalAcceptanceLatency: real("proposal_acceptance_latency").notNull(),
  intentSource: text("intent_source").notNull(), // user | system
  intentCategory: text("intent_category").notNull(),
  confidence: real("confidence").notNull(),
  widgetType: text("widget_type"),
  operation: text("operation").default("add"),
  complexity: text("complexity").default("medium"),
  spatialImpact: text("spatial_impact").default("moderate"),
  intentRelevance: real("intent_relevance"),
  behavioralEvidence: real("behavioral_evidence"),
  refinementCount: integer("refinement_count").default(0),
  readingContext: text("reading_context").notNull(), // JSON: { active_paper, visible_section, ... }
  refinementDetail: text("refinement_detail"),
  rejectionReason: text("rejection_reason"),
});

// -------------------------------------------------------------------
// Preferences: per-category preference model (fixed 0.35 floor per Paper Section 4)
// -------------------------------------------------------------------
export const preferences = sqliteTable("preferences", {
  category: text("category").primaryKey(),
  acceptanceRate: real("acceptance_rate").notNull().default(0.5),
  averagePal: real("average_pal").notNull().default(5),
  averageRefinements: real("average_refinements").notNull().default(0),
  spatialPreference: text("spatial_preference").notNull().default('{"panel_rate":0.8,"pin_to_panel_rate":0}'),
  complexityPreference: text("complexity_preference").notNull().default("neutral"),
  proactiveTolerance: real("proactive_tolerance").notNull().default(0.5),
  temporalPatterns: text("temporal_patterns").notNull().default('{"early_session":[],"late_session":[]}'),
  lowThreshold: real("low_threshold").notNull().default(0.35),
  highThreshold: real("high_threshold").notNull().default(0.7),
});

// -------------------------------------------------------------------
// Relations
// -------------------------------------------------------------------
export const documentsRelations = relations(documents, ({ many }) => ({
  widgets: many(widgets),
}));

export const widgetsRelations = relations(widgets, ({ one }) => ({
  document: one(documents, {
    fields: [widgets.paperId],
    references: [documents.id],
  }),
}));
