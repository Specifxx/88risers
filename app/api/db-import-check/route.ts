import { isAdminKey } from "@/lib/admin";
import { scrubDbError } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Admin-only, read-only: what importing the old database would overwrite or clash with. /api/db-import-check?k=<ADMIN_KEY> */
export async function GET(req: Request) {
  if (!isAdminKey(new URL(req.url).searchParams.get("k"))) return new Response("Not found", { status: 404 });
  try {
    const { checkOldDatabaseImport } = await import("@/lib/dbImport");
    const tables = await checkOldDatabaseImport();
    return Response.json({ ok: true, tables }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ ok: false, error: scrubDbError(e) }, { headers: { "cache-control": "no-store" } });
  }
}
