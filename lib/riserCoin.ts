import "server-only";
import { getDb } from "./db";
import { SITE } from "./site";
import { paypalPaymentUrl } from "./support";

/**
 * The $2 gold coin for a reserved Riser number, paid online. Each registration has a random
 * coin_token, so a pay link (/join/coin?r=<id>&t=<token>) works without an account. PayPal's
 * notification (88R-<id>-… invoices, handled in /api/paypal/ipn) marks the $2 as paid.
 */
export const COIN_AMOUNT = 2;

export type CoinReg = {
  id: number;
  requested_id: number;
  coin_paid_at: Date | null;
  coin_token: string;
};

// Don't select the name. Anyone who knows a mobile number can open the pay page for it.
const COLS = `id, requested_id, coin_paid_at, coin_token`;

export async function coinRegByToken(id: number, token: string): Promise<CoinReg | null> {
  if (!Number.isInteger(id) || !token) return null;
  const db = await getDb();
  const [r] = await db.query<CoinReg>(
    `SELECT ${COLS} FROM registrations WHERE id = $1 AND coin_token = $2 AND requested_id IS NOT NULL AND status <> 'archived'`,
    [id, token],
  );
  return r ?? null;
}

export async function coinRegByPhone(phone: string): Promise<CoinReg | null> {
  const db = await getDb();
  const [r] = await db.query<CoinReg>(
    `SELECT ${COLS} FROM registrations WHERE phone = $1 AND requested_id IS NOT NULL AND status <> 'archived'`,
    [phone],
  );
  return r ?? null;
}

export const coinPayPath = (r: Pick<CoinReg, "id" | "coin_token">) => `/join/coin?r=${r.id}&t=${r.coin_token}`;

/** PayPal link for this registration's $2. A fresh invoice each time, as PayPal can refuse a reused one. */
export function coinPaypalUrl(r: CoinReg) {
  const base = SITE.url.replace(/\/$/, "");
  const back = `${base}${coinPayPath(r)}`;
  return paypalPaymentUrl(
    `88 Risers: Riser #${String(r.requested_id).padStart(3, "0")} gold coin`,
    COIN_AMOUNT,
    `88R-${r.id}-${Date.now().toString(36)}`,
    { notifyUrl: `${base}/api/paypal/ipn`, returnUrl: `${back}&paid=1`, cancelUrl: back, custom: r.coin_token },
  );
}

/** Called from the PayPal notification once the payment is verified. Safe to call more than once. */
export async function markCoinPaidOnline(id: number, token: string | null, gross: number, txn: string | null) {
  if (gross < COIN_AMOUNT) return;
  const db = await getDb();
  await db.query(
    `UPDATE registrations
     SET coin_paid_at = now(), updated_at = now(),
         notes = trim(coalesce(notes, '') || ' [$' || $3::text || ' paid online via PayPal' || coalesce(' ' || $4, '') || ']')
     WHERE id = $1 AND coin_paid_at IS NULL AND requested_id IS NOT NULL AND ($2::text IS NULL OR coin_token = $2)`,
    [id, token, gross.toFixed(2), txn],
  );
}
