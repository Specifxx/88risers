"use server";

import { redirect } from "next/navigation";
import { normalisePhone } from "@/lib/phone";
import { coinPayPath, coinPaypalUrl, coinRegByPhone, coinRegByToken } from "@/lib/riserCoin";

/** Finds the registration for a mobile number and opens its pay page. */
export async function findCoin(form: FormData) {
  const phone = normalisePhone(String(form.get("phone") ?? ""));
  if (!phone) redirect("/join/coin?err=phone");
  const r = await coinRegByPhone(phone);
  if (!r) redirect("/join/coin?err=none");
  redirect(coinPayPath(r));
}

/** Sends the payer to PayPal with a freshly made link. */
export async function payCoin(form: FormData) {
  const r = await coinRegByToken(Number(form.get("r")), String(form.get("t") ?? ""));
  if (!r) redirect("/join/coin?err=none");
  if (r.coin_paid_at) redirect(coinPayPath(r));
  redirect(coinPaypalUrl(r));
}
