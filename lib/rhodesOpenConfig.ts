/** Client-safe Rhodes Open settings (no database imports). */
/** Rhodes Open 2027: the club's first open tournament. Still a preliminary draft. */
export const OPEN = {
  slug: "rhodes-open-2027",
  title: "Rhodes Open 2027",
  date: "Sunday 4 April 2027",
  venue: "X-Active Gym, Rhodes",
  /** Official weight categories. Compete at weight: weigh in on the day, pull in the class you make. */
  classes: ["-70kg", "-80kg", "-90kg", "-100kg", "+100kg"] as const,
  weighIns: "On the day, at the venue",
  /** Cash to each class winner, each arm. */
  winnerCash: 100,
  /** Taking entry fees online. Off for now: entering just registers, and nothing is paid on the site. */
  payOnline: false,
  /** Entry fee in AUD: one arm, or both arms. */
  fee: { one: 40, both: 55 },
};
export const openFee = (arms: string) => (arms === "both" ? OPEN.fee.both : OPEN.fee.one);
export type OpenClass = (typeof OPEN.classes)[number];
export type OpenArms = "right" | "left" | "both";
export const ARMS_LABEL: Record<OpenArms, string> = { right: "Right arm", left: "Left arm", both: "Both arms" };
export const classLabel = (c: string) => c.replace("-", "−").replace("kg", " kg");
