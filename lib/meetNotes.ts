import "server-only";
import { createHmac } from "node:crypto";
import { getDb } from "./db";

/**
 * Notes players leave at the lanterns in Meet Night (/meet), shown to everyone who plays.
 * Anyone can post without an account, so everything is checked here on the server.
 */

export interface MeetNote {
  id: number;
  spot: number;
  text: string;
  name: string;
  at: string;
}

export const NOTE_LIMITS = { spots: 16, text: 120, name: 20, perHour: 5, perDay: 20, shown: 300, bodyBytes: 4096 } as const;

/**
 * Words that get a note refused ("Keep it friendly."). Add to this list to block more.
 * Each entry is a regular expression matched as a whole word, in lower case.
 */
const BLOCKED_WORDS: string[] = [
  "n[i1!]gg(?:er|a|ah|uh)s?",
  "f[a4@]gg?(?:[o0]t|[i1]t)?s?",
  "r[e3]+t[a4@]rd(?:ed|s)?",
  "k[i1]kes?",
  "ch[i1]nks?",
  "sp[i1]cs?",
  "g[o0]{2}ks?",
  "c[o0]{2}ns?",
  "tr[a4@]nn(?:y|ies)",
  "d[y1i]kes?",
  "cunts?",
  "wh[o0]res?",
  "sluts?",
  "rap(?:e|ed|es|ing|ist|ists)",
  "kys",
  "kill\\s+(?:yo)?ur\\s*self",
  "go\\s+die",
];
const BLOCKED = new RegExp(`(?<![a-z0-9])(?:${BLOCKED_WORDS.join("|")})(?![a-z0-9])`, "i");

const TLDS = "com|net|org|io|au|co|me|ly|gg|xyz|info|biz|app|dev|tv|uk|us|ru|cn|link|shop|site|online|top|club|live|vip|cc";
const CONTACT: RegExp[] = [
  /https?\s*:|:\/\/|www\s*\./, // links
  new RegExp(`[a-z0-9-]\\.(?:${TLDS})(?![a-z0-9])`), // bare domains: something.com
  /(?<![a-z])dot\s*(?:com|net|org)(?![a-z])/, // "something dot com"
  /@[a-z0-9_.]{2,}/, // @handles and email addresses
  /(?:\d[\s().+-]*){7,}/, // long digit runs: phone numbers
];

// Invisible and direction-changing characters, written as escapes so none of them sit in this file.
const INVISIBLE = new RegExp("[\\p{Cc}\\u200B\\u200E\\u200F\\u2028\\u2029\\u202A-\\u202E\\u2060\\u2066-\\u2069\\uFEFF]", "gu");

/** Control and invisible characters become spaces, runs of whitespace collapse to one. */
function tidy(raw: string) {
  return raw
    .normalize("NFC")
    .replace(INVISIBLE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const hasContact = (s: string) => {
  const t = s.normalize("NFKC").toLowerCase();
  return CONTACT.some((re) => re.test(t));
};
const isAbusive = (s: string) => BLOCKED.test(s.normalize("NFKC").toLowerCase());

export type Cleaned = { ok: true; spot: number; text: string; name: string } | { ok: false; error: string };

/** Checks and tidies a posted note. The error text is shown to the player, so keep it short and plain. */
export function cleanNote(body: unknown): Cleaned {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "That note didn't come through properly." };
  const b = body as Record<string, unknown>;
  if (typeof b.spot !== "number" || !Number.isInteger(b.spot) || b.spot < 0 || b.spot >= NOTE_LIMITS.spots)
    return { ok: false, error: "That isn't a place you can leave a note." };
  if (typeof b.text !== "string") return { ok: false, error: "Write something first." };
  if (b.name != null && typeof b.name !== "string") return { ok: false, error: "That name doesn't look right." };
  // Bound the work before tidying; anything this long is refused below anyway.
  if (b.text.length > 2000 || (b.name ?? "").length > 400) return { ok: false, error: `Keep notes to ${NOTE_LIMITS.text} characters.` };
  const text = tidy(b.text);
  const name = tidy(b.name ?? "");
  if (!text) return { ok: false, error: "Write something first." };
  if ([...text].length > NOTE_LIMITS.text) return { ok: false, error: `Keep notes to ${NOTE_LIMITS.text} characters.` };
  if ([...name].length > NOTE_LIMITS.name) return { ok: false, error: `Keep your name to ${NOTE_LIMITS.name} characters.` };
  if (hasContact(text) || hasContact(name)) return { ok: false, error: "No links or contact details in notes." };
  if (isAbusive(text) || isAbusive(name)) return { ok: false, error: "Keep it friendly." };
  return { ok: true, spot: b.spot, text, name };
}

/**
 * A stand-in for the visitor's IP address so posting can be limited per person without keeping
 * the address itself. Keyed with a secret that never leaves the server (MEET_NOTES_SALT, or the
 * admin key), so the stored value can't be turned back into an address by trying them all.
 */
export function hashIp(ip: string) {
  const salt = process.env.MEET_NOTES_SALT || process.env.ADMIN_KEY || "88risers-meet-notes";
  return createHmac("sha256", salt).update(`meet-notes:${ip || "unknown"}`).digest("hex").slice(0, 32);
}

type NoteRow = { id: number; spot: number; text: string; name: string; created_at: Date | string };
const view = (r: NoteRow): MeetNote => ({ id: Number(r.id), spot: Number(r.spot), text: r.text, name: r.name, at: new Date(r.created_at).toISOString() });

/** The newest notes everyone can see. */
export async function listNotes(): Promise<MeetNote[]> {
  const db = await getDb();
  const rows = await db.query<NoteRow>(
    `SELECT id, spot, text, name, created_at FROM meet_notes WHERE NOT hidden ORDER BY created_at DESC, id DESC LIMIT $1`,
    [NOTE_LIMITS.shown],
  );
  return rows.map(view);
}

export type AddResult = { ok: true; note: MeetNote } | { ok: false; status: 400 | 429; error: string };

/** Saves a checked note, unless this visitor has posted too many or the same note is already there. */
export async function addNote(n: { spot: number; text: string; name: string }, ipHash: string, accountId: number | null): Promise<AddResult> {
  const db = await getDb();
  return db.transaction(async (tx): Promise<AddResult> => {
    // One post at a time per visitor, so a burst of requests can't slip past the counts below.
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`meet_notes:${ipHash}`]);
    const [c] = await tx.query<{ hour: number; day: number }>(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour, count(*)::int AS day
       FROM meet_notes WHERE ip_hash = $1 AND created_at > now() - interval '1 day'`,
      [ipHash],
    );
    if (c.hour >= NOTE_LIMITS.perHour || c.day >= NOTE_LIMITS.perDay)
      return { ok: false, status: 429, error: "That's enough notes for now. Try again later." };
    const [dup] = await tx.query(
      `SELECT 1 FROM meet_notes WHERE spot = $1 AND lower(text) = lower($2) AND created_at > now() - interval '1 day' LIMIT 1`,
      [n.spot, n.text],
    );
    if (dup) return { ok: false, status: 400, error: "That note is already here." };
    const [row] = await tx.query<NoteRow>(
      `INSERT INTO meet_notes (spot, text, name, account_id, ip_hash) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, spot, text, name, created_at`,
      [n.spot, n.text, n.name, accountId, ipHash],
    );
    return { ok: true, note: view(row) };
  });
}

export interface AdminNote extends MeetNote {
  hidden: boolean;
  handle: string | null;
}

/** Every recent note, hidden ones included, for the admin list. */
export async function adminNotes(limit = 300): Promise<AdminNote[]> {
  const db = await getDb();
  const rows = await db.query<NoteRow & { hidden: boolean; handle: string | null }>(
    `SELECT n.id, n.spot, n.text, n.name, n.created_at, n.hidden, a.handle
     FROM meet_notes n LEFT JOIN accounts a ON a.id = n.account_id
     ORDER BY n.created_at DESC, n.id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({ ...view(r), hidden: r.hidden, handle: r.handle }));
}

export async function setNoteHidden(id: number, hidden: boolean) {
  const db = await getDb();
  await db.query(`UPDATE meet_notes SET hidden = $2 WHERE id = $1`, [id, hidden]);
}
