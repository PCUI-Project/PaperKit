import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import path from "path";

const DB_PATH = path.resolve(process.cwd(), "paperkit.db");

function createClient() {
  const sqlite = new Database(DB_PATH, { timeout: 10_000 });
  sqlite.pragma("busy_timeout = 10000");
  try {
    sqlite.pragma("journal_mode = WAL");
  } catch {
    // Ignore transient lock during parallel static page collection
  }

  // Ensure base tables exist
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      authors TEXT NOT NULL,
      structure TEXT NOT NULL,
      annotations TEXT
    );

    CREATE TABLE IF NOT EXISTS widgets (
      id TEXT PRIMARY KEY,
      paper_id TEXT NOT NULL REFERENCES documents(id),
      category TEXT NOT NULL,
      placement TEXT NOT NULL,
      specification TEXT NOT NULL,
      anchor TEXT NOT NULL,
      position TEXT NOT NULL,
      provenance TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      committed_at TEXT,
      removed_at TEXT,
      last_interacted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS widget_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      widget_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      study_condition TEXT DEFAULT 'paperkit',
      participant_id TEXT,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      widget_id TEXT NOT NULL,
      decision TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      proposal_acceptance_latency REAL NOT NULL,
      intent_source TEXT NOT NULL,
      intent_category TEXT NOT NULL,
      confidence REAL NOT NULL,
      widget_type TEXT,
      operation TEXT DEFAULT 'add',
      complexity TEXT DEFAULT 'medium',
      spatial_impact TEXT DEFAULT 'moderate',
      intent_relevance REAL,
      behavioral_evidence REAL,
      refinement_count INTEGER DEFAULT 0,
      reading_context TEXT NOT NULL,
      refinement_detail TEXT,
      rejection_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS preferences (
      category TEXT PRIMARY KEY,
      acceptance_rate REAL NOT NULL DEFAULT 0.5,
      average_pal REAL NOT NULL DEFAULT 5,
      average_refinements REAL NOT NULL DEFAULT 0,
      spatial_preference TEXT NOT NULL DEFAULT '{"panel_rate":0.8,"pin_to_panel_rate":0}',
      complexity_preference TEXT NOT NULL DEFAULT 'neutral',
      proactive_tolerance REAL NOT NULL DEFAULT 0.5,
      temporal_patterns TEXT NOT NULL DEFAULT '{"early_session":[],"late_session":[]}',
      low_threshold REAL NOT NULL DEFAULT 0.35,
      high_threshold REAL NOT NULL DEFAULT 0.7
    );
  `);

  // Idempotent column migrations for decisions table (Paper Section 4 & 5.3 metadata)
  const existingCols = new Set(
    (sqlite.prepare("PRAGMA table_info(decisions)").all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  const migrations: Array<[string, string]> = [
    ["widget_type", "TEXT"],
    ["operation", "TEXT DEFAULT 'add'"],
    ["complexity", "TEXT DEFAULT 'medium'"],
    ["spatial_impact", "TEXT DEFAULT 'moderate'"],
    ["intent_relevance", "REAL"],
    ["behavioral_evidence", "REAL"],
    ["refinement_count", "INTEGER DEFAULT 0"],
  ];
  for (const [col, def] of migrations) {
    if (!existingCols.has(col)) {
      try {
        sqlite.exec(`ALTER TABLE decisions ADD COLUMN ${col} ${def}`);
      } catch {
        // Column may have been added concurrently by another worker
      }
    }
  }

  // Idempotent migration for widgets.removed_at (Paper §5.2 & §5.3)
  const existingWidgetCols = new Set(
    (sqlite.prepare("PRAGMA table_info(widgets)").all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!existingWidgetCols.has("removed_at")) {
    try {
      sqlite.exec("ALTER TABLE widgets ADD COLUMN removed_at TEXT");
    } catch {
      // Column may have been added concurrently
    }
  }

  // Ensure default preference rows exist for all widget categories (Paper §4 fixed 0.35 floor)
  const defaultCategories = [
    "annotation",
    "summary",
    "visualization",
    "cross-reference",
    "comparison",
    "quiz",
    "timer-progress",
    "glossary",
    "extraction",
    "canvas-synthesis",
    "code",
  ];
  const insertPref = sqlite.prepare(
    `INSERT OR IGNORE INTO preferences (category, low_threshold) VALUES (?, 0.35)`
  );
  for (const cat of defaultCategories) {
    insertPref.run(cat);
  }

  return drizzle(sqlite, { schema });
}

// Reuse connection across Next.js HMR reloads
const globalForDb = globalThis as unknown as {
  __paperkitDb?: ReturnType<typeof createClient>;
};

export const db = globalForDb.__paperkitDb ?? (globalForDb.__paperkitDb = createClient());
