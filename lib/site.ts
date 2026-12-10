export const SITE = {
  name: "88 Risers",
  tagline: "Arm Wrestling Club",
  url: "https://www.88risers.com",
  email: "88risers@gmail.com",
  instagramHandle: "88risers_",
  instagramUrl: "https://www.instagram.com/88risers_/",
  federation: "AAF — Australian Arm Wrestling Federation",
  goal: 88,
  training: {
    label: "First Sunday of every month",
    venue: "X-Active Gym",
    suburb: "Rhodes, NSW",
    start: { h: 17, m: 0 },
    end: { h: 20, m: 0 },
    timeLabel: "5:00 – 8:00 pm",
    /** No monthly session is generated before this date (YYYY-MM-DD). */
    resumeFrom: "2026-12-06",
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=X-Active+Gym+Rhodes+NSW",
  },
  timeZone: "Australia/Sydney",
} as const;

export const formatId = (n: number) => `#${String(n).padStart(3, "0")}`;
