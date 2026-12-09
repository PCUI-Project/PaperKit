import { z } from "zod";

// --- Panel component configs ---

export const PanelTextConfig = z.object({
  type: z.literal("panel-text"),
  title: z.string(),
  body: z.string(), // Markdown-formatted
  collapsible: z.boolean().default(true),
  max_height: z.number().int().optional(),
});

const ColumnDef = z.object({
  name: z.string(),
  key: z.string(),
  type: z.enum(["text", "number", "badge"]).default("text"),
  sortable: z.boolean().default(true),
  width: z.number().int().optional(),
});

export const PanelTableConfig = z.object({
  type: z.literal("panel-table"),
  title: z.string(),
  columns: z.array(ColumnDef).max(20),
  rows: z.array(z.record(z.string(), z.string())).max(100),
  default_sort: z
    .object({
      column: z.string(),
      direction: z.enum(["asc", "desc"]),
    })
    .optional(),
  variant: z.enum(["compact", "expanded"]).default("expanded"),
});

export const PanelListConfig = z.object({
  type: z.literal("panel-list"),
  title: z.string(),
  items: z.array(
    z.object({
      title: z.string(),
      body: z.string(),
      tags: z.array(z.string()).optional(),
      link_paper_id: z.string().optional(),
      link_region: z.string().optional(),
      in_library: z.boolean().optional(),
      relevance: z.enum(["high", "medium", "low"]).optional(),
    })
  ),
  default_expanded: z.boolean().default(false),
  grouping_key: z.string().optional(),
});

export const PanelCardConfig = z.object({
  type: z.literal("panel-card"),
  variant: z.enum(["summary", "metadata", "citation"]),
  title: z.string(),
  body: z.string(),
  metadata: z.record(z.string(), z.string()).optional(),
  color_accent: z.string().optional(),
});

const DataSeries = z.object({
  name: z.string(),
  data: z.array(
    z.object({
      x: z.union([z.string(), z.number()]),
      y: z.number(),
    })
  ),
  color: z.string().optional(),
});

export const PanelChartConfig = z.object({
  type: z.literal("panel-chart"),
  chart_type: z.enum(["bar", "line", "scatter", "pie", "network"]),
  title: z.string(),
  x_axis: z
    .object({ label: z.string(), type: z.enum(["category", "number"]) })
    .optional(),
  y_axis: z.object({ label: z.string() }).optional(),
  series: z.array(DataSeries).optional(),
  // Network-specific
  nodes: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        group: z.string().optional(),
      })
    )
    .optional(),
  edges: z
    .array(
      z.object({
        source: z.string(),
        target: z.string(),
        label: z.string().optional(),
      })
    )
    .optional(),
});

export const PanelTimelineConfig = z.object({
  type: z.literal("panel-timeline"),
  title: z.string(),
  events: z.array(
    z.object({
      label: z.string(),
      position: z.union([z.string(), z.number()]),
      description: z.string().optional(),
      link_region: z.string().optional(), // paragraph/section ID to scroll to
    })
  ),
  scale: z.enum(["time", "sequence"]).default("sequence"),
});

export const PanelProgressConfig = z.object({
  type: z.literal("panel-progress"),
  sections: z.array(
    z.object({
      name: z.string(),
      section_id: z.string(),
      page_start: z.number().int(),
      page_end: z.number().int(),
      estimated_minutes: z.number().optional(),
    })
  ),
  variant: z.enum(["minimap", "detailed"]).default("detailed"),
});

export const PanelCanvasConfig = z.object({
  type: z.literal("panel-canvas"),
  title: z.string(),
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      x: z.number(),
      y: z.number(),
      color: z.string().optional(),
    })
  ),
  edges: z.array(
    z.object({
      source: z.string(),
      target: z.string(),
      label: z.string().optional(),
    })
  ),
  editable: z.boolean().default(true),
});

export const PanelCodeConfig = z.object({
  type: z.literal("panel-code"),
  title: z.string(),
  language: z.string().default("python"),
  code: z.string(),
  explanation: z.string().optional(),
  link_region: z.string().optional(),
});

export const PanelQuizConfig = z.object({
  type: z.literal("panel-quiz"),
  title: z.string(),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      options: z.array(z.string()).min(2),
      correct_index: z.number().int().min(0),
      explanation: z.string(),
      link_region: z.string().optional(),
    })
  ),
});

// --- Layout-affecting margin column config (Scenario S3, Appendix A.3) ---

export const MarginNoteEntry = z.object({
  id: z.string(),
  paragraph_id: z.string(),
  section_title: z.string().optional(),
  page: z.number().int().default(1),
  content: z.string(),
  tags: z.array(z.string()).default([]),
  created_at: z.string(),
});

export const MarginNotesConfig = z.object({
  type: z.literal("margin-notes"),
  title: z.string().default("Margin Notes"),
  notes: z.array(MarginNoteEntry).default([]),
  available_tags: z
    .array(z.string())
    .default(["key-claim", "method", "question", "limitation", "follow-up"]),
  searchable: z.boolean().default(true),
  exportable: z.boolean().default(true),
});

// --- Overlay component configs ---

export const OverlayHighlightConfig = z.object({
  type: z.literal("overlay-highlight"),
  anchor_paragraph_id: z.string(),
  offsets: z.object({ start: z.number().int(), end: z.number().int() }),
  color: z.string().default("#fde68a"),
  tooltip_content: z.string().optional(),
  label: z.string().optional(),
  linked_panel_widget_id: z.string().optional(),
});

export const OverlayDefinitionConfig = z.object({
  type: z.literal("overlay-definition"),
  term: z.string(),
  definition: z.string(),
  source_description: z.string().optional(),
  anchor_paragraph_id: z.string(),
  offsets: z.object({ start: z.number().int(), end: z.number().int() }),
});

export const OverlayAnnotationConfig = z.object({
  type: z.literal("overlay-annotation"),
  anchor_paragraph_id: z.string(),
  content: z.string(),
  tags: z.array(z.string()).optional(),
  color: z.string().default("#60a5fa"),
});

// --- Discriminated union ---

export const ComponentConfig = z.discriminatedUnion("type", [
  PanelTextConfig,
  PanelTableConfig,
  PanelListConfig,
  PanelCardConfig,
  PanelChartConfig,
  PanelTimelineConfig,
  PanelProgressConfig,
  PanelCanvasConfig,
  PanelCodeConfig,
  PanelQuizConfig,
  MarginNotesConfig,
  OverlayHighlightConfig,
  OverlayDefinitionConfig,
  OverlayAnnotationConfig,
]);

// --- Top-level widget spec ---

const DataDependency = z.object({
  source: z.object({
    paper_id: z.string(),
    region_type: z.enum(["section", "paragraph", "full"]),
    region_id: z.string().optional(),
  }),
  query: z.string(),
  target_field: z.string(),
});

const PanelPosition = z.object({
  placement: z.literal("panel"),
  order: z.number().int(),
  height: z.number().int(), // react-grid-layout row span
});

const OverlayPosition = z.object({
  placement: z.literal("overlay"),
  anchor_bbox: z.object({
    page: z.number().int(),
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  offset: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 }),
});

const MarginPosition = z.object({
  placement: z.literal("margin"),
  width: z.number().int().default(280),
});

export const WidgetComplexity = z.enum(["low", "medium", "high"]);
export const SpatialImpact = z.enum(["minimal", "moderate", "major"]);

export const WidgetSpec = z.object({
  id: z.string(),
  category: z.string(),
  /** PCUI operation: add new widget, modify existing widget in-place, or propose deletion */
  operation: z.enum(["add", "modify", "delete"]).default("add"),
  /** ID of existing committed widget when operation is "modify" or "delete" */
  target_widget_id: z.string().nullable().default(null),
  /** Human-readable change diff items shown on hover/badge for proposed modifications (Figure 1) */
  change_summary: z.array(z.string()).default([]),
  /** Complexity rating logged per Paper Section 4 & 5.3 */
  complexity: WidgetComplexity.default("medium"),
  /** Spatial impact rating logged per Paper Section 4 & 5.3 */
  spatial_impact: SpatialImpact.default("moderate"),
  components: z.array(
    z.object({
      config: ComponentConfig,
      layout_hint: z.string().optional(),
    })
  ),
  data_dependencies: z.array(DataDependency).default([]),
  anchor: z.object({
    paper_id: z.string(),
    region_type: z.enum(["page", "section", "paragraph", "sentence", "span"]),
    region_id: z.string(),
  }),
  position: z.union([PanelPosition, OverlayPosition, MarginPosition]),
  trigger_explanation: z.string(),
  provenance: z.object({
    source: z.enum(["user", "system"]),
    original_intent: z.any(), // Full IntentSpec stored as JSON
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
    intent_relevance: z.number().min(0).max(1).optional(),
    behavioral_evidence: z.number().min(0).max(1).optional(),
    confidence: z.number().min(0).max(1).optional(),
  }),
});

export type WidgetSpec = z.infer<typeof WidgetSpec>;
export type ComponentConfig = z.infer<typeof ComponentConfig>;
export type PanelTextConfig = z.infer<typeof PanelTextConfig>;
export type PanelTableConfig = z.infer<typeof PanelTableConfig>;
export type PanelListConfig = z.infer<typeof PanelListConfig>;
export type PanelCardConfig = z.infer<typeof PanelCardConfig>;
export type PanelChartConfig = z.infer<typeof PanelChartConfig>;
export type PanelTimelineConfig = z.infer<typeof PanelTimelineConfig>;
export type PanelProgressConfig = z.infer<typeof PanelProgressConfig>;
export type PanelCanvasConfig = z.infer<typeof PanelCanvasConfig>;
export type PanelCodeConfig = z.infer<typeof PanelCodeConfig>;
export type PanelQuizConfig = z.infer<typeof PanelQuizConfig>;
export type MarginNotesConfig = z.infer<typeof MarginNotesConfig>;
export type MarginNoteEntry = z.infer<typeof MarginNoteEntry>;
export type OverlayHighlightConfig = z.infer<typeof OverlayHighlightConfig>;
export type OverlayDefinitionConfig = z.infer<typeof OverlayDefinitionConfig>;
export type OverlayAnnotationConfig = z.infer<typeof OverlayAnnotationConfig>;
