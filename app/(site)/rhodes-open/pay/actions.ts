"use server";

import { redirect } from "next/navigation";
import { normalisePhone } from "@/lib/phone";
import { OPEN, openEntryByPhone, openEntryByToken, openOwing, openPayPath, openPaypalUrl } from "@/lib/rhodesOpen";

/** Finds the entry for a mobile number and opens its pay page. */
export async function findOpenEntry(form: FormData) {
  const phone = normalisePhone(String(form.get("phone") ?? ""));
  if (!phone) redirect("/rhodes-open/pay?err=phone");
  const e = await openEntryByPhone(phone);
  if (!e) redirect("/rhodes-open/pay?err=none");
  redirect(openPayPath(e));
}

/** Sends the payer to PayPal with a freshly made link for what's still owed. */
export async function payOpenEntry(form: FormData) {
  if (!OPEN.payOnline) redirect("/rhodes-open");
  const e = await openEntryByToken(Number(form.get("e")), String(form.get("t") ?? ""));
  if (!e) redirect("/rhodes-open/pay?err=none");
  if (!openOwing(e)) redirect(openPayPath(e));
  redirect(openPaypalUrl(e));
}
