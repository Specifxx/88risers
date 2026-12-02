import { isAdminKey } from "@/lib/admin";
import { getDb, scrubDbError } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Admin-only. POST /api/db-import?k=<ADMIN_KEY> runs the old-database import (same as the Admin HQ
 * button; the old database is only read). Add &step=photos to move one batch of photos into file
 * storage (same as "Move photos to file storage").
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!isAdminKey(url.searchParams.get("k"))) return new Response("Not found", { status: 404 });
  try {
    if (url.searchParams.get("step") === "photos") {
      const { movePhotosToBlob } = await import("@/lib/photos");
      const r = await movePhotosToBlob(await getDb());
      return Response.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
    }
    const { importFromOldDatabase } = await import("@/lib/dbImport");
    const r = await importFromOldDatabase();
    return Response.json({ ok: true, ...r }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ ok: false, error: scrubDbError(e) }, { headers: { "cache-control": "no-store" } });
  }
}
