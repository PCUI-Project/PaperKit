"use server";

import { db } from "@/db";
import { widgets, widgetEvents } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { WidgetSpec } from "@/schemas/widget";
import type { z } from "zod";

/**
 * Persist an accepted widget to the database.
 * Sets committed_at, upserts into the widgets table, returns the widget id.
 */
export async function commitWidget(
  spec: z.infer<typeof WidgetSpec>
): Promise<string> {
  const committedAt = new Date().toISOString();
  const committedSpec: z.infer<typeof WidgetSpec> = {
    ...spec,
    operation: "add",
    target_widget_id: null,
    change_summary: [],
    provenance: { ...spec.provenance, committed_at: committedAt },
  };

  await db
    .insert(widgets)
    .values({
      id: committedSpec.id,
      paperId: committedSpec.anchor.paper_id,
      category: committedSpec.category,
      placement: committedSpec.position.placement,
      specification: JSON.stringify(committedSpec),
      anchor: JSON.stringify(committedSpec.anchor),
      position: JSON.stringify(committedSpec.position),
      provenance: JSON.stringify(committedSpec.provenance),
      status: "active",
      createdAt: committedSpec.provenance.created_at,
      committedAt,
      lastInteractedAt: committedAt,
    })
    .onConflictDoUpdate({
      target: widgets.id,
      set: {
        category: committedSpec.category,
        placement: committedSpec.position.placement,
        specification: JSON.stringify(committedSpec),
        anchor: JSON.stringify(committedSpec.anchor),
        position: JSON.stringify(committedSpec.position),
        provenance: JSON.stringify(committedSpec.provenance),
        status: "active",
        committedAt,
        lastInteractedAt: committedAt,
      },
    });

  return committedSpec.id;
}

/**
 * Update an already committed widget in-place (used when accepting a "modify"
 * proposal, reordering panel widgets, or saving inline edits such as margin notes).
 */
export async function updateCommittedWidget(
  spec: z.infer<typeof WidgetSpec>
): Promise<string> {
  const now = new Date().toISOString();
  const updatedSpec: z.infer<typeof WidgetSpec> = {
    ...spec,
    operation: "add",
    target_widget_id: null,
    change_summary: [],
    provenance: {
      ...spec.provenance,
      committed_at: spec.provenance.committed_at ?? now,
    },
  };

  await db
    .update(widgets)
    .set({
      category: updatedSpec.category,
      placement: updatedSpec.position.placement,
      specification: JSON.stringify(updatedSpec),
      anchor: JSON.stringify(updatedSpec.anchor),
      position: JSON.stringify(updatedSpec.position),
      provenance: JSON.stringify(updatedSpec.provenance),
      status: "active",
      lastInteractedAt: now,
    })
    .where(eq(widgets.id, updatedSpec.id));

  return updatedSpec.id;
}

/**
 * Persist updated panel widget order after drag-and-drop reorder.
 */
export async function reorderWidgets(orderedIds: string[]): Promise<void> {
  const now = new Date().toISOString();
  for (let i = 0; i < orderedIds.length; i++) {
    const id = orderedIds[i];
    const row = db
      .select({ specification: widgets.specification })
      .from(widgets)
      .where(eq(widgets.id, id))
      .limit(1)
      .get();
    if (!row) continue;
    const parsed = WidgetSpec.safeParse(JSON.parse(row.specification));
    if (!parsed.success) continue;
    if (parsed.data.position.placement !== "panel") continue;
    const updated: z.infer<typeof WidgetSpec> = {
      ...parsed.data,
      position: { ...parsed.data.position, order: i },
    };
    await db
      .update(widgets)
      .set({
        specification: JSON.stringify(updated),
        position: JSON.stringify(updated.position),
        lastInteractedAt: now,
      })
      .where(eq(widgets.id, id));
  }
}

/**
 * Fetch all ACTIVE committed widget specs for a paper (or all papers).
 * Filters strictly on status === "active" so removed widgets stay removed across reloads.
 */
export async function getCommittedWidgets(
  paperId?: string
): Promise<z.infer<typeof WidgetSpec>[]> {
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

  const specs: z.infer<typeof WidgetSpec>[] = [];
  for (const row of rows) {
    try {
      const parsed = WidgetSpec.safeParse(JSON.parse(row.specification));
      if (parsed.success) {
        specs.push(parsed.data);
      } else {
        console.warn("[getCommittedWidgets] Invalid widget spec in DB:", parsed.error);
      }
    } catch (err) {
      console.warn("[getCommittedWidgets] JSON parse failed:", err);
    }
  }
  return specs;
}

/**
 * Mark a committed widget as removed (soft delete, reversible via restoreWidget)
 * and record a lifecycle event (Paper §5.2, §5.3, §7.2).
 */
export async function removeWidget(
  id: string,
  meta?: { studyCondition?: string; participantId?: string | null }
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(widgets)
    .set({ status: "removed", removedAt: now, lastInteractedAt: now })
    .where(eq(widgets.id, id));

  await db.insert(widgetEvents).values({
    widgetId: id,
    eventType: "removed",
    studyCondition: meta?.studyCondition ?? "paperkit",
    participantId: meta?.participantId ?? null,
    timestamp: now,
  });
}

/**
 * Restore a soft-deleted committed widget back to active status (Undo removal)
 * and record an undo lifecycle event (Paper §7.2).
 */
export async function restoreWidget(
  id: string,
  meta?: { studyCondition?: string; participantId?: string | null }
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .update(widgets)
    .set({ status: "active", removedAt: null, lastInteractedAt: now })
    .where(eq(widgets.id, id));

  await db.insert(widgetEvents).values({
    widgetId: id,
    eventType: "undone",
    studyCondition: meta?.studyCondition ?? "paperkit",
    participantId: meta?.participantId ?? null,
    timestamp: now,
  });
}
