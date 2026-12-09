import { z } from "zod";

const BoundingBox = z.object({
  page: z.number().int(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

const Term = z.object({
  term: z.string(),
  definition: z.string(),
  paragraph_id: z.string(),
  offsets: z.object({ start: z.number().int(), end: z.number().int() }),
});

const Citation = z.object({
  marker: z.string(),              // e.g. "[12]" or "(Smith et al., 2023)"
  paragraph_id: z.string(),
  offsets: z.object({ start: z.number().int(), end: z.number().int() }),
  resolved: z.object({
    title: z.string(),
    authors: z.array(z.string()),
    year: z.number().int().nullable(),
    venue: z.string().nullable(),
    abstract: z.string().nullable(),
    semantic_scholar_id: z.string().nullable(),
  }).nullable(),
  in_library: z.boolean(),
});

const Figure = z.object({
  id: z.string(),
  type: z.enum(["figure", "table"]),
  caption: z.string(),
  bbox: BoundingBox,
  referenced_by: z.array(z.string()), // paragraph IDs
});

const Paragraph = z.object({
  id: z.string(),
  section_id: z.string(),
  text: z.string(),
  bbox: BoundingBox,
  sentences: z.array(z.object({
    text: z.string(),
    offsets: z.object({ start: z.number().int(), end: z.number().int() }),
  })),
});

const Section = z.object({
  id: z.string(),
  title: z.string(),
  depth: z.number().int(),          // 0 = top-level, 1 = subsection, etc.
  parent_id: z.string().nullable(),
  paragraph_ids: z.array(z.string()),
  page_range: z.object({ start: z.number().int(), end: z.number().int() }),
});

const MathNotation = z.object({
  id: z.string(),
  latex: z.string().nullable(),
  paragraph_id: z.string(),
  bbox: BoundingBox,
});

export const DocumentStructure = z.object({
  paper_id: z.string(),
  title: z.string(),
  authors: z.array(z.string()),
  abstract: z.string(),
  sections: z.array(Section),
  paragraphs: z.array(Paragraph),
  citations: z.array(Citation),
  figures: z.array(Figure),
  terms: z.array(Term),
  math: z.array(MathNotation),
  // Pre-annotated regions for evaluation (optional)
  annotations: z.object({
    citation_dense: z.array(z.string()),    // paragraph IDs
    high_term_density: z.array(z.string()),
    comparison_points: z.array(z.object({
      papers: z.array(z.string()),
      section_ids: z.array(z.string()),
      description: z.string(),
    })),
  }).optional(),
});

export type DocumentStructure = z.infer<typeof DocumentStructure>;
export type Section = z.infer<typeof Section>;
export type Paragraph = z.infer<typeof Paragraph>;
export type Citation = z.infer<typeof Citation>;
export type Figure = z.infer<typeof Figure>;
export type Term = z.infer<typeof Term>;
export type BoundingBox = z.infer<typeof BoundingBox>;
