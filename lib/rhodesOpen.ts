import "server-only";
import { getDb } from "./db";

import { OPEN, openFee, type OpenArms } from "./rhodesOpenConfig";
import { SITE } from "./site";
import { paypalPaymentUrl } from "./support";

export { ARMS_LABEL, OPEN, classLabel, openFee, type OpenArms, type OpenClass } from "./rhodesOpenConfig";

export type OpenEntry = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  instagram: string | null;
  riser_id: number | null;
  arms: OpenArms;
  weight_class: string;
  notes: string | null;
  created_at: Date;
  pay_token: string;
  paid_cents: number;
  paid_at: Date | null;
};

/** Dollars still owed on an entry (0 once paid; a switch from one arm to both leaves the difference). */
export const openOwing = (e: Pick<OpenEntry, "arms" | "paid_cents">) => Math.max(0, openFee(e.arms) * 100 - e.paid_cents) / 100;

export async function openEntries(): Promise<OpenEntry[]> {
  const db = await getDb();
  return db.query<OpenEntry>(
    `SELECT id, name, phone, email, instagram, riser_id, arms, weight_class, notes, created_at, pay_token, paid_cents, paid_at
     FROM comp_entries WHERE comp = $1 ORDER BY created_at`,
    [OPEN.slug],
  );
}

/** How many have entered each bracket (a both-arms entry counts in right and left). */
export function bracketCounts(entries: Pick<OpenEntry, "arms" | "weight_class">[]) {
  return OPEN.classes.map((c) => ({
    cls: c,
    right: entries.filter((e) => e.weight_class === c && e.arms !== "left").length,
    left: entries.filter((e) => e.weight_class === c && e.arms !== "right").length,
  }));
}

export async function openEntryCount(): Promise<number> {
  const db = await getDb();
  const [r] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM comp_entries WHERE comp = $1`, [OPEN.slug]);
  return r?.n ?? 0;
}

/* ─────────── Paying the entry fee online ───────────
 * Each entry has a random pay_token, so the pay link (/rhodes-open/pay?e=<id>&t=<token>) works without an
 * account. PayPal's notification (88O-<id>-… invoices, handled in /api/paypal/ipn) adds the payment. */

export type OpenPayEntry = Pick<OpenEntry, "id" | "arms" | "weight_class" | "pay_token" | "paid_cents" | "paid_at"> & { first_name: string };

// Only the first name: anyone who knows a mobile number can open the pay page for it.
const PAY_COLS = `id, arms, weight_class, pay_token, paid_cents, paid_at, split_part(name, ' ', 1) AS first_name`;

export async function openEntryByToken(id: number, token: string): Promise<OpenPayEntry | null> {
  if (!Number.isInteger(id) || !token) return null;
  const db = await getDb();
  const [e] = await db.query<OpenPayEntry>(`SELECT ${PAY_COLS} FROM comp_entries WHERE id = $1 AND pay_token = $2 AND comp = $3`, [id, token, OPEN.slug]);
  return e ?? null;
}

export async function openEntryByPhone(phone: string): Promise<OpenPayEntry | null> {
  const db = await getDb();
  const [e] = await db.query<OpenPayEntry>(`SELECT ${PAY_COLS} FROM comp_entries WHERE phone = $1 AND comp = $2`, [phone, OPEN.slug]);
  return e ?? null;
}

export const openPayPath = (e: Pick<OpenEntry, "id" | "pay_token">) => `/rhodes-open/pay?e=${e.id}&t=${e.pay_token}`;

/** PayPal link for what's still owed. A fresh invoice each time, as PayPal can refuse a reused one. */
export function openPaypalUrl(e: OpenPayEntry) {
  const base = SITE.url.replace(/\/$/, "");
  const back = `${base}${openPayPath(e)}`;
  return paypalPaymentUrl(
    `${OPEN.title} entry: ${e.arms === "both" ? "both arms" : `${e.arms} arm`}, ${e.weight_class}`,
    openOwing(e),
    `88O-${e.id}-${Date.now().toString(36)}`,
    { notifyUrl: `${base}/api/paypal/ipn`, returnUrl: `${back}&paid=1`, cancelUrl: back, custom: e.pay_token },
  );
}

/** Called from the PayPal notification once it's verified. Each PayPal transaction only counts once. */
export async function markOpenPaidOnline(id: number, token: string | null, gross: number, txn: string | null) {
  if (!(gross > 0) || !txn) return;
  const db = await getDb();
  await db.query(
    `UPDATE comp_entries
     SET paid_cents = paid_cents + $3::int, pay_txns = array_append(pay_txns, $4::text), updated_at = now(),
         paid_at = CASE WHEN paid_cents + $3::int >= (CASE WHEN arms = 'both' THEN $5::int ELSE $6::int END) THEN coalesce(paid_at, now()) ELSE paid_at END
     WHERE id = $1 AND ($2::text IS NULL OR pay_token = $2) AND NOT ($4::text = ANY(pay_txns))`,
    [id, token, Math.round(gross * 100), txn, OPEN.fee.both * 100, OPEN.fee.one * 100],
  );
}
