import type { Metadata } from "next";
import QRCode from "qrcode";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Scan to sign the waiver", robots: { index: false } };

const URL = `${SITE.url.replace(/^https:\/\/www\./, "https://")}/waiver`;

/** Full-screen QR code to show at the table (or print): scanning it opens /waiver. */
export default async function WaiverQrPage() {
  const svg = await QRCode.toString(URL, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
  return (
    <section className="page-hero waiver-qr">
      <div className="wrap">
        <p className="eyebrow">Before you pull</p>
        <h1 className="display">
          Scan to sign <span className="gold-text">the waiver.</span>
        </h1>
        <div className="waiver-qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="waiver-qr-url">88risers.com/waiver</p>
        <p className="muted">Takes a minute. Show the &ldquo;Waiver signed&rdquo; screen to an organiser.</p>
      </div>
    </section>
  );
}
