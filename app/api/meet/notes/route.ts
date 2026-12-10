import { currentAccount } from "@/lib/auth";
import { NOTE_LIMITS, addNote, cleanNote, hashIp, listNotes } from "@/lib/meetNotes";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Notes left at the lanterns in Meet Night, newest first. The game keeps notes on the device if this comes back empty. */
export async function GET() {
  try {
    return json({ notes: await listNotes() });
  } catch (e) {
    console.error("meet notes: list failed", e);
    return json({ notes: [] });
  }
}

/** Leave a note. Body: {"spot": 0-15, "text": "...", "name": "..."}. */
export async function POST(request: Request) {
  // Browsers can't send JSON to another site without asking first, so this also keeps other sites from posting as a visitor.
  if (!/\bjson\b/i.test(request.headers.get("content-type") ?? "")) return json({ error: "That note didn't come through properly." }, 400);
  if (Number(request.headers.get("content-length") ?? 0) > NOTE_LIMITS.bodyBytes) return json({ error: "That note is too long." }, 400);
  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > NOTE_LIMITS.bodyBytes) return json({ error: "That note is too long." }, 400);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "That note didn't come through properly." }, 400);
  }
  const note = cleanNote(body);
  if (!note.ok) return json({ error: note.error }, 400);

  // Same header the waiver uses; Vercel sets it itself, so a visitor can't make one up.
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  try {
    const account = await currentAccount().catch(() => null);
    const saved = await addNote(note, hashIp(ip), account?.id ?? null);
    if (!saved.ok) return json({ error: saved.error }, saved.status);
    return json({ note: saved.note }, 201);
  } catch (e) {
    console.error("meet notes: save failed", e);
    return json({ error: "Notes can't be saved on the site right now." }, 503);
  }
}
