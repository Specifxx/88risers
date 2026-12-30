import "server-only";
import { randomUUID } from "node:crypto";
import type { Db } from "./db";

/**
 * Club texts, sent through Twilio from the club's own rented number, never a personal one.
 * Set TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_FROM in Vercel. Twilio handles STOP
 * replies itself and refuses later sends to that person with error 21610.
 */
const env = (name: string) => process.env[name]?.trim() || "";

/** Why texts can't be sent yet, or null when they can. */
export function smsProblem(): string | null {
  const missing = ["TWILIO_ACCOUNT_SID", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET", "TWILIO_FROM"].filter((n) => !env(n));
  if (missing.length) return `Add ${missing.join(", ")} in Vercel, then redeploy.`;
  // A sender name like 88RISERS can't receive STOP, which every text promises.
  if (!/^\+61\d{9}$/.test(env("TWILIO_FROM"))) return "TWILIO_FROM must be the rented Australian number, written like +61412345678.";
  return null;
}

/** Added to every text: Australian spam rules require saying who it's from and how to opt out. */
export const SMS_FOOTER = "\n88 Risers. Reply STOP to opt out";
export const SMS_MAX = 600;
const BATCH = 10;
/** Stop starting new batches well inside the admin page's 300 second limit, so the report gets back. */
const TIME_LIMIT_MS = 240_000;

/** "unsure" = no clear answer, so the text may have gone out. A row still "sending" was cut off. */
export type SmsStatus = "sending" | "sent" | "failed" | "stopped" | "unsure";
interface SmsResult {
  status: SmsStatus;
  error: string;
}

async function sendOne(to: string, body: string): Promise<SmsResult> {
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env("TWILIO_ACCOUNT_SID")}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${env("TWILIO_API_KEY_SID")}:${env("TWILIO_API_KEY_SECRET")}`).toString("base64")}` },
      // SmartEncoded swaps curly quotes for plain ones; a single curly quote can double the price.
      body: new URLSearchParams({ To: to, From: env("TWILIO_FROM"), Body: body, SmartEncoded: "true" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { status: "sent", error: "" };
    if (res.status >= 500) return { status: "unsure", error: `Twilio error ${res.status}` };
    const err = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
    if (err.code === 21610) return { status: "stopped", error: "Replied STOP" };
    return { status: "failed", error: err.message ?? `Twilio error ${res.status}` };
  } catch (e) {
    console.error("sms send failed", e);
    return { status: "unsure", error: "No answer from Twilio" };
  }
}

export interface TextReport {
  sent: number;
  problems: { id: number; name: string; error: string }[];
  /** Registration ids that definitely weren't texted and can be tried again. */
  retry: number[];
  error?: string;
}

/**
 * Texts registrations in batches. Each batch is saved before it goes to Twilio, so a send that is cut
 * off still shows in the history, and sending the same message again skips anyone it may have reached
 * in the last 24 hours. Consent is read here, not trusted from the page.
 */
export async function textPeople(db: Db, ids: number[], message: string): Promise<TextReport> {
  const sendId = randomUUID();
  const started = Date.now();
  const todo = [...new Set(ids)];
  const report: TextReport = { sent: 0, problems: [], retry: [] };

  for (let i = 0; i < todo.length; i += BATCH) {
    const stop = (error: string, from: number): TextReport => ({ ...report, retry: [...report.retry, ...todo.slice(from)], error });
    if (Date.now() - started > TIME_LIMIT_MS) return stop("Ran out of time. Press Send again to text the people still ticked.", i);

    let people: { id: number; name: string; phone: string }[];
    let claimed: Set<number>;
    try {
      [people, claimed] = await db.transaction(async (tx) => {
        // Locking the people makes a second send of the same message wait, then see these rows.
        const found = await tx.query<{ id: number; name: string; phone: string }>(
          `SELECT id, name, phone FROM registrations WHERE id = ANY($1::int[]) AND sms_consent AND status <> 'archived' ORDER BY id FOR UPDATE`,
          [todo.slice(i, i + BATCH)],
        );
        const rows = await tx.query<{ registration_id: number }>(
          `INSERT INTO sms_log (send_id, registration_id, body)
           SELECT $1::uuid, r.id, $2::text FROM registrations r
           WHERE r.id = ANY($3::int[]) AND NOT EXISTS (
             SELECT 1 FROM sms_log l WHERE l.registration_id = r.id AND l.body = $2::text AND l.send_id <> $1::uuid
               AND l.status IN ('sending', 'sent', 'unsure') AND l.created_at > now() - interval '24 hours')
           ON CONFLICT (send_id, registration_id) DO UPDATE SET status = 'sending'
           RETURNING registration_id`,
          [sendId, message, found.map((p) => p.id)],
        );
        return [found, new Set(rows.map((r) => r.registration_id))] as const;
      });
    } catch (e) {
      console.error("saving texts failed", e);
      return stop("Stopped because the database couldn't save the history. The people still ticked weren't texted.", i);
    }

    for (const p of people)
      if (!claimed.has(p.id)) report.problems.push({ id: p.id, name: p.name, error: "Skipped: this same message already went to them, or may have, in the last 24 hours." });

    const results = await Promise.all(people.filter((p) => claimed.has(p.id)).map(async (p) => ({ ...p, ...(await sendOne(p.phone, message + SMS_FOOTER)) })));
    for (const r of results) {
      if (r.status === "sent") report.sent++;
      else report.problems.push({ id: r.id, name: r.name, error: r.status === "unsure" ? `${r.error}. It may have been sent, so check Twilio.` : r.error });
      if (r.status === "failed") report.retry.push(r.id);
    }
    if (results.length) {
      try {
        await db.query(
          `UPDATE sms_log l SET status = r.status, error = nullif(r.error, '')
           FROM unnest($2::int[], $3::text[], $4::text[]) AS r(id, status, error)
           WHERE l.send_id = $1::uuid AND l.registration_id = r.id`,
          [sendId, results.map((r) => r.id), results.map((r) => r.status), results.map((r) => r.error)],
        );
        const stopped = results.filter((r) => r.status === "stopped").map((r) => r.id);
        if (stopped.length) await db.query(`UPDATE registrations SET sms_consent = false, updated_at = now() WHERE id = ANY($1::int[])`, [stopped]);
      } catch (e) {
        // These rows stay "sending", which still blocks repeats. The next batch stops if the database is down.
        console.error("saving text results failed", e);
      }
      if (results.every((r) => r.status === "unsure") && i + BATCH < todo.length)
        return stop("Twilio isn't answering, so sending stopped. The people still ticked weren't texted.", i + BATCH);
    }
  }
  if (!report.sent && !report.problems.length) report.error = "None of those people can be texted. Refresh the page and pick again.";
  return report;
}

export interface SmsSend {
  id: string;
  body: string;
  at: Date;
  people: { name: string; status: SmsStatus; error: string | null }[];
}

/** The last 20 sends, newest first. */
export async function recentTexts(db: Db): Promise<SmsSend[]> {
  const rows = await db.query<{ send_id: string; body: string; created_at: Date; name: string; status: SmsStatus; error: string | null }>(
    `SELECT l.send_id::text AS send_id, l.body, l.created_at, l.status, l.error, r.name
     FROM sms_log l JOIN registrations r ON r.id = l.registration_id
     WHERE l.send_id IN (SELECT send_id FROM sms_log GROUP BY send_id ORDER BY min(created_at) DESC LIMIT 20)
     ORDER BY l.created_at, r.name`,
  );
  const sends = new Map<string, SmsSend>();
  for (const r of rows) {
    if (!sends.has(r.send_id)) sends.set(r.send_id, { id: r.send_id, body: r.body, at: new Date(r.created_at), people: [] });
    sends.get(r.send_id)!.people.push({ name: r.name, status: r.status, error: r.error });
  }
  return [...sends.values()].reverse();
}
