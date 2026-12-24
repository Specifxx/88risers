"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-fetches the server data every few seconds while the tab is visible (live odds).
 * Each refresh wakes the database, so it stops once nobody has touched the page for
 * `idleMinutes`: a tab left open on a phone or a screen would otherwise keep the
 * database awake around the clock and burn through its monthly compute allowance.
 */
export function LiveRefresh({ seconds, idleMinutes = 15 }: { seconds: number; idleMinutes?: number }) {
  const router = useRouter();
  useEffect(() => {
    let lastActive = Date.now();
    const touch = () => {
      if (document.visibilityState === "visible") lastActive = Date.now();
    };
    const events = ["pointerdown", "keydown", "scroll", "visibilitychange"] as const;
    events.forEach((e) => document.addEventListener(e, touch, { passive: true }));
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActive > idleMinutes * 60_000) return;
      router.refresh();
    }, seconds * 1000);
    return () => {
      clearInterval(t);
      events.forEach((e) => document.removeEventListener(e, touch));
    };
  }, [router, seconds, idleMinutes]);
  return null;
}
