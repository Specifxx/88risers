import type { Metadata } from "next";
import Link from "next/link";
import { WaiverForm } from "@/components/WaiverForm";
import { WAIVER_ACK, WAIVER_CLAUSES, WAIVER_HEALTH, WAIVER_INTRO, WAIVER_VERSION, WAIVER_WARNING } from "@/lib/waiver";

export const metadata: Metadata = {
  title: "Liability waiver",
  description: "Sign the 88 Risers liability waiver before you pull at a meet. Takes a minute on your phone.",
};

export default function WaiverPage() {
  return (
    <section className="page-hero waiver-page" style={{ paddingBottom: 110 }}>
      <div className="wrap" style={{ maxWidth: 720 }}>
        <p className="eyebrow">Before you pull</p>
        <h1 className="display">
          Liability <span className="gold-text">waiver.</span>
        </h1>
        <p className="lede">Everyone signs once before pulling at an 88 Risers meet. Read it, fill in your details and sign with your finger.</p>

        <article className="panel waiver-text">
          <p className="waiver-warn">{WAIVER_WARNING}</p>
          <p>{WAIVER_INTRO}</p>
          <ol>
            {WAIVER_CLAUSES.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ol>
          <p className="waiver-caps">{WAIVER_ACK}</p>
          <p>{WAIVER_HEALTH}</p>
          <p className="fine" style={{ marginBottom: 0 }}>
            Version {WAIVER_VERSION}. Your details are only seen by club organisers; see our <Link href="/privacy">privacy policy</Link>.
          </p>
        </article>

        <WaiverForm />
      </div>
    </section>
  );
}
