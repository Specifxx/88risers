import "server-only";

/**
 * Club texts, sent through Twilio from the club's own rented number, never a personal one.
 * Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM in Vercel. Twilio handles STOP
 * replies itself and refuses later sends to that person with error 21610.
 */
const env = (name: string) => process.env[name]?.trim() || "";

export function smsConfigured() {
  return Boolean(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM"));
}

/** Added to every text: Australian spam rules require saying who it's from and how to opt out. */
export const SMS_FOOTER = "\n88 Risers. Reply STOP to opt out";
export const SMS_MAX = 600;

/** "unsure" = no clear answer, so the text may have gone out: don't blindly retry it. */
export type SmsStatus = "sent" | "failed" | "stopped" | "unsure";
export interface SmsResult {
  status: SmsStatus;
  error?: string;
}

async function sendOne(to: string, body: string): Promise<SmsResult> {
  const sid = env("TWILIO_ACCOUNT_SID");
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64")}` },
      body: new URLSearchParams({ To: to, From: env("TWILIO_FROM"), Body: body }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { status: "sent" };
    if (res.status >= 500) return { status: "unsure", error: `Twilio error ${res.status}` };
    const err = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
    if (err.code === 21610) return { status: "stopped", error: "Replied STOP" };
    return { status: "failed", error: err.message ?? `Twilio error ${res.status}` };
  } catch (e) {
    console.error("sms send failed", e);
    return { status: "unsure", error: "No answer from Twilio" };
  }
}

/** Texts everyone, ten at a time, and says what happened to each. One bad number never stops the rest. */
export async function sendTexts<T extends { phone: string }>(people: T[], message: string): Promise<(T & SmsResult)[]> {
  const out: (T & SmsResult)[] = [];
  // shortcut: sends within one request, move to a queue if the list grows past about 1,000 people
  for (let i = 0; i < people.length; i += 10)
    out.push(...(await Promise.all(people.slice(i, i + 10).map(async (p) => ({ ...p, ...(await sendOne(p.phone, message + SMS_FOOTER)) })))));
  return out;
}
