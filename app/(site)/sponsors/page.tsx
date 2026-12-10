import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { currentAccount } from "@/lib/auth";
import { getDb } from "@/lib/db";

// The members-only booking link depends on who is signed in.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Club sponsors",
  description: "The businesses backing 88 Risers Arm Wrestling Club, and the perks they give our members.",
};

const BODYFOCUS_BOOKING =
  "https://bodyfocus-health-group.au1.cliniko.com/bookings?business_id=16337&appointment_type_id=2096446042173081555#service";

type Sponsor = {
  name: string;
  logo: string;
  w: number;
  h: number;
  what: string;
  perk?: string;
  /** Logo panel background: logos on a light background get "light". */
  light?: boolean;
  detail: string;
  /** members: only accounts linked to a Riser number get the link; it never reaches anyone else's page. */
  cta?: { href: string; label: string; members?: boolean };
};

const SPONSORS: Sponsor[] = [
  {
    name: "BodyFocus Physiotherapy",
    logo: "/sponsors/bodyfocus.webp",
    w: 1120,
    h: 594,
    what: "Physiotherapy",
    perk: "Free physiotherapy assessment",
    detail: "88 Risers members get a free physiotherapy assessment from BodyFocus. Book online and mention 88 Risers.",
    cta: { href: BODYFOCUS_BOOKING, label: "Book your free assessment", members: true },
  },
  {
    name: "Supp Station",
    logo: "/sponsors/supp-station.webp",
    w: 393,
    h: 156,
    what: "Supplements",
    perk: "Energy drinks & snacks at meets",
    detail: "Supp Station keeps the energy drinks and snacks flowing at our meets, and presents 88RisersTV.",
    cta: { href: "https://suppstation.com.au", label: "Visit suppstation.com.au" },
  },
  {
    name: "Hoon Sik Dang",
    logo: "/sponsors/hoon-sik-dang.webp",
    w: 372,
    h: 372,
    light: true,
    what: "Korean restaurant",
    detail: "Korean restaurant and proud supporter of 88 Risers. Come hungry after a meet.",
  },
];

/** True when the signed-in account is linked to a Riser number (hidden Risers are still members). */
async function isLinkedRiser() {
  const me = await currentAccount();
  if (!me) return null;
  const db = await getDb();
  return (await db.query(`SELECT 1 FROM pullers WHERE account_id = $1`, [me.id])).length > 0;
}

export default async function SponsorsPage() {
  // null: signed out. false: signed in but not linked to a Riser number.
  const riser = await isLinkedRiser();
  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <p className="crumbs">
            <Link href="/">Home</Link> / Club sponsors
          </p>
          <h1 className="display">
            Club <span className="gold-text">sponsors.</span>
          </h1>
          <p className="lede">The businesses backing 88 Risers, and what they give our members. Support them, they support us.</p>
        </div>
      </section>
      <section className="section" style={{ paddingTop: 32 }}>
        <div className="wrap sponsor-list">
          {SPONSORS.map((s) => (
            <article key={s.name} className="sponsor-card">
              <div className={`sponsor-logo${s.light ? " light" : ""}`}>
                <Image src={s.logo} alt={s.name} width={s.w} height={s.h} />
              </div>
              <div className="sponsor-body">
                <p className="eyebrow">{s.what}</p>
                <h2>{s.name}</h2>
                {s.perk ? <p className="sponsor-perk">{s.perk}</p> : null}
                <p className="muted">{s.detail}</p>
                {!s.cta ? null : !s.cta.members || riser ? (
                  <a className="btn btn-primary" href={s.cta.href} target="_blank" rel="noreferrer">
                    {s.cta.label} ↗
                  </a>
                ) : riser === null ? (
                  <p className="muted">
                    Members only.{" "}
                    <Link className="link-arrow" href="/account?mode=login&next=/sponsors">
                      Log in to book <span>→</span>
                    </Link>
                  </p>
                ) : (
                  <p className="muted">
                    Members only. Ask an organiser at table time to link your account to your Riser number, then come back here to
                    book.
                  </p>
                )}
              </div>
            </article>
          ))}
          <p className="muted sponsor-join">
            Want your business in front of the club? <Link href="/support#sponsor">Become a sponsor →</Link>
          </p>
        </div>
      </section>
    </>
  );
}
