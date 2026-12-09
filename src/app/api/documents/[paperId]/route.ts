import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { eq } from "drizzle-orm";
import { DocumentStructure } from "@/schemas/document";
import { syncPapersFromDisk } from "@/lib/paperSync";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ paperId: string }> }
) {
  syncPapersFromDisk();
  const { paperId } = await params;
  const rows = await db.select().from(documents).where(eq(documents.id, paperId));
  if (rows.length === 0) {
    return NextResponse.json({ error: "Paper not found" }, { status: 404 });
  }
  const row = rows[0];
  const structure = DocumentStructure.parse(JSON.parse(row.structure));
  return NextResponse.json(structure);
}
