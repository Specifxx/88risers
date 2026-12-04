"use server";

import { headers } from "next/headers";
import { getDb } from "@/lib/db";
import { normalisePhone } from "@/lib/phone";
import { ageOn, WAIVER_VERSION } from "@/lib/waiver";

export type WaiverField = "name" | "phone" | "dob" | "emergency_name" | "emergency_phone" | "guardian_name" | "agree" | "signature";
export type WaiverState =
  | { status: "idle" }
  | { status: "error"; message: string; field?: WaiverField }
  | { status: "ok"; name: string; signedAt: string; minor: boolean };

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

export async function signWaiver(_prev: WaiverState, form: FormData): Promise<WaiverState> {
  if (clean(form.get("company"), 50)) return { status: "ok", name: "", signedAt: new Date().toISOString(), minor: false };
  const name = clean(form.get("name"), 80);
  const phone = normalisePhone(String(form.get("phone") ?? ""));
  const dob = String(form.get("dob") ?? "").trim();
  const emergencyName = clean(form.get("emergency_name"), 80);
  const emergencyPhone = normalisePhone(String(form.get("emergency_phone") ?? ""));
  const medical = clean(form.get("medical"), 500) || null;
  const guardian = clean(form.get("guardian_name"), 80) || null;
  const signature = String(form.get("signature") ?? "");

  if (name.length < 2) return { status: "error", field: "name", message: "Enter your full name." };
  if (!phone) return { status: "error", field: "phone", message: "That mobile doesn't look right. Try something like 0412 345 678." };
  const age = ageOn(dob);
  if (age === null || age < 5 || age > 110) return { status: "error", field: "dob", message: "Enter your date of birth." };
  const minor = age < 18;
  if (minor && (!guardian || guardian.length < 2))
    return { status: "error", field: "guardian_name", message: "Under 18: a parent or guardian must sign. Enter their full name." };
  if (emergencyName.length < 2) return { status: "error", field: "emergency_name", message: "Who should we call in an emergency?" };
  if (!emergencyPhone) return { status: "error", field: "emergency_phone", message: "Enter your emergency contact's phone number." };
  if (form.get("agree") !== "on" || form.get("health") !== "on")
    return { status: "error", field: "agree", message: "Tick both boxes to confirm you've read and agree to the waiver." };
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length < 1500 || signature.length > 400_000)
    return { status: "error", field: "signature", message: "Sign in the box with your finger or mouse." };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const ua = (h.get("user-agent") ?? "").slice(0, 300) || null;
  try {
    const db = await getDb();
    const [row] = await db.query<{ signed_at: Date }>(
      `INSERT INTO waivers (version, name, phone, dob, emergency_name, emergency_phone, medical, guardian_name, signature, ip, user_agent)
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (phone, version) DO UPDATE SET
         name = EXCLUDED.name, dob = EXCLUDED.dob, emergency_name = EXCLUDED.emergency_name,
         emergency_phone = EXCLUDED.emergency_phone, medical = EXCLUDED.medical, guardian_name = EXCLUDED.guardian_name,
         signature = EXCLUDED.signature, ip = EXCLUDED.ip, user_agent = EXCLUDED.user_agent, signed_at = now()
       RETURNING signed_at`,
      [WAIVER_VERSION, name, phone, dob, emergencyName, emergencyPhone, medical, minor ? guardian : null, signature, ip, ua],
    );
    return { status: "ok", name, signedAt: new Date(row.signed_at).toISOString(), minor };
  } catch (e) {
    console.error("waiver sign failed", e);
    return { status: "error", message: "Something went wrong saving your waiver. Try again, or tell an organiser." };
  }
}
