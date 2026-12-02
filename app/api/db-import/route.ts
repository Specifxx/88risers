import { isAdminKey } from "@/lib/admin";
import { scrubDbError } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Admin-only: runs the old-database import (same as the Admin HQ button) and returns what it copied.
 * POST /api/db-import?k=<ADMIN_KEY>. The old database is only read.
 */
export async function POST(req: Request) {
  if (!isAdminKey(new URL(req.url).searchParams.get("k"))) return new Response("Not found", { status: 404 });
  try {
    const { importFromOldDatabase } = await import("@/lib/dbImport");
    const r = await importFromOldDatabase();
    return Response.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ ok: false, error: scrubDbError(e) }, { headers: { "cache-control": "no-store" } });
  }
}
