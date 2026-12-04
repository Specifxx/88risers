/**
 * The club's liability waiver. Signed on the site (/waiver), usually by scanning the QR code
 * shown at the table (/waiver/qr). Bump WAIVER_VERSION whenever the wording changes, so each
 * signature records exactly which text was agreed to.
 */
export const WAIVER_VERSION = "2026-12";

export const WAIVER_TITLE = "Liability waiver";
export const WAIVER_WARNING = "Read carefully: this affects your legal rights";

export const WAIVER_INTRO =
  "In exchange for participation in the activity of arm wrestling and training at any meet, training session or event organised by 88 Risers Arm Wrestling Club (the club), at whichever venue the club uses (the venue), and/or use of the property and facilities, I agree to the following:";

export const WAIVER_CLAUSES = [
  "I agree to observe and obey all presented and/or posted rules and warnings, and further agree to follow any oral instructions or directions given by the club.",
  "I recognise that there are certain inherent risks associated with the above-described activity and I assume full responsibility for personal injury to myself, and further release and discharge the club and its participants for injury, loss or damage of any nature arising out of my use of or presence upon the facilities of the club, whether caused by the negligence of myself or other third parties.",
  "I agree to indemnify and defend the club against all claims, causes of action, damages, judgments, costs or expenses, including legal fees and other litigation costs, which may in any way arise from my use of or presence upon the facilities used by the club at the venue.",
  "I agree to pay for all damage to the facilities of the venue caused by my negligent, reckless or wilful actions. I also understand that consumption of alcohol or the use of drugs may increase the chances of personal injury. I agree not to consume alcohol or take drugs if participating in any training session or event stated above.",
  "Any legal or equitable claim that may arise from participation in training sessions or events shall be resolved under Australian law.",
] as const;

export const WAIVER_ACK =
  "I have read this document and understand it. I further understand that by signing this release, I voluntarily surrender certain legal rights.";

export const WAIVER_HEALTH =
  "I certify that I am in good health and I understand that in arm wrestling, as in other sports, there is a risk of injury.";

/** Age in whole years on a given day, from a YYYY-MM-DD date of birth. */
export function ageOn(dob: string, on = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let age = on.getFullYear() - y;
  if (on.getMonth() + 1 < mo || (on.getMonth() + 1 === mo && on.getDate() < d)) age--;
  return age;
}
