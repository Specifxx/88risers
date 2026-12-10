import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { OpenEntryForm } from "@/components/OpenEntryForm";
import { OPEN, bracketCounts, classLabel, openEntries } from "@/lib/rhodesOpen";
import { SITE } from "@/lib/site";

/** Served from cache; regenerated at most once a minute, or right after someone enters. */
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Rhodes Open 2027",
  description:
    "Rhodes Open 2027 · Sunday 4 April 2027 at Rhodes Amphitheatre. Right and left arm, five weight classes each, ten champion cards, a sliding competitor pin for every entrant, $500 cash in the Champion of Champions finals, and the Chalk season's Top Riser presented with the 88 Risers katana. Entries open (preliminary draft).",
};

const TBC = <span className="open-tbc">TBC</span>;

export default async function RhodesOpenPage() {
  const counts = bracketCounts(await openEntries());
  const total = counts.reduce((n, c) => n + c.right + c.left, 0);
  return (
    <>
      <section className="page-hero open-page" style={{ paddingBottom: 90 }}>
        <div className="wrap">
          <div className="open-draft" role="note">
            <b>Preliminary draft</b>
            <span>
              Times, weigh-ins and format aren&apos;t final yet and may change: we&apos;ll text you before anything is locked in.
              Entries are open now: pay online when you enter to lock in your spot.
            </span>
          </div>

          <div className="join-grid">
            <div>
              <p className="crumbs">
                <Link href="/events">Events</Link> / Rhodes Open
              </p>
              <h1 className="display">
                Rhodes <span className="gold-text">Open</span> 2027
              </h1>
              <p className="open-when">
                {OPEN.date} · {OPEN.venue} · Start {TBC}
              </p>
              <p className="lede">
                Right arm. Left arm. Five weight classes each. <b>Ten champion cards.</b> Every puller leaves with a coin.
              </p>
              <div className="open-cash">
                <b>$500 cash</b>
                <span>up for grabs in the Champion of Champions</span>
              </div>
              <a href="#enter" className="btn btn-primary open-jump">
                Enter now ↓
              </a>

              <div className="open-block">
                <h2>Weight classes</h2>
                <p className="open-sub">Right and left arm</p>
                <div className="open-classes">
                  {OPEN.classes.map((c) => (
                    <span key={c}>{classLabel(c)}</span>
                  ))}
                </div>
                <p className="open-note">
                  Weigh-ins: <b>{OPEN.weighIns}</b> · Time and allowance: {TBC}
                </p>
              </div>

              <div className="open-block">
                <h2>Prizes</h2>
                <p className="open-sub">Every division, both arms</p>
                <ul className="open-prizes">
                  <li>
                    <i>🥇</i>
                    <span>
                      <b>Custom cased 88 Risers Champion Card</b> + supplement pack
                    </span>
                  </li>
                  <li>
                    <i>🥈</i>
                    <span>
                      <b>Rhodes Open shirt</b> + supplement pack
                    </span>
                  </li>
                  <li>
                    <i>🥉</i>
                    <span>
                      <b>Supplement pack</b>
                    </span>
                  </li>
                </ul>
              </div>

              <div className="open-block open-pin">
                <h2>Every entrant gets a pin</h2>
                <p className="open-sub">Rhodes Open 2027 competitor</p>
                <div className="open-pin-art">
                  <Image
                    src="/rhodes-open/rhodes-open-2027-pin.webp"
                    alt="88 Risers Rhodes Open 2027 Competitor sliding pin: gold and black, with two arms locked in a pull that slide along the track"
                    width={1200}
                    height={574}
                    sizes="(max-width: 860px) 100vw, 560px"
                  />
                </div>
                <p>
                  Everyone who pulls gets the <b>Rhodes Open 2027 Competitor sliding pin</b>: gold and black enamel, with the locked
                  arms sliding along the track. Win or lose, you were there for the first one.
                </p>
              </div>

              <div className="open-block open-coc">
                <h2>Champion of Champions</h2>
                <p className="open-sub">Open weight · $500 cash</p>
                <p>
                  Every class winner goes again. The five right-arm champions pull off for the <b>Right-arm Absolute</b>, and
                  the five left-arm champions for the <b>Left-arm Absolute</b>, no weight limits.
                </p>
                <div className="open-coc-prizes">
                  <div>
                    <span>Right-arm Absolute</span>
                    <b>$250</b>
                  </div>
                  <div>
                    <span>Left-arm Absolute</span>
                    <b>$250</b>
                  </div>
                </div>
                <p className="open-note">Cash paid by bank transfer after the event. Format for the finals: {TBC}</p>
              </div>

              <div className="open-block open-katana">
                <h2>Top Riser crowned</h2>
                <p className="open-sub">Chalk season grand prize</p>
                <Link href="/chalk" className="open-katana-art">
                  <Image
                    src="/chalk/katana-88.webp"
                    alt="The 88 Risers katana"
                    fill
                    sizes="(max-width: 860px) 100vw, 560px"
                  />
                </Link>
                <p>
                  The Chalkboard season ends on Rhodes Open day, and whoever finishes #1 is presented with the{" "}
                  <b>88 Risers katana</b> at the comp. Podiums on the day still count, so the race can go right to the
                  last pull. <Link href="/chalk">See the Chalkboard →</Link>
                </p>
              </div>

              <div className="open-block">
                <h2>Entry</h2>
                <table className="open-prices">
                  <thead>
                    <tr>
                      <th />
                      <th>One arm</th>
                      <th>Both arms</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th>Entry</th>
                      <td>${OPEN.fee.one}</td>
                      <td>${OPEN.fee.both}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="open-note">
                  Every entrant receives the <b>Rhodes Open 2027 Competitor sliding pin</b> and the limited <b>Rhodes Open 2027 collectible coin</b>, plus a{" "}
                  <Link href="/pullers">Riser ID</Link> if you don&apos;t have one yet. Pay online with PayPal or card when you enter.{" "}
                  Already entered? <Link href="/rhodes-open/pay">Pay your entry →</Link>
                </p>
              </div>

              <div className="open-block">
                <h2>Format</h2>
                <ul className="open-list">
                  <li>Right-arm brackets run first, then left arm, so you can enter both.</li>
                  <li>Single or double elimination: {TBC}</li>
                  <li>
                    88 Risers rules · Waiver signed at check-in · <Link href="/conduct">Code of Conduct</Link>
                  </li>
                  <li>Classes with fewer than 3 entrants merge into the next class up.</li>
                  <li>Champion of Champions finals run after each arm&apos;s brackets: class winners only, open weight.</li>
                </ul>
              </div>

              <div className="open-block">
                <h2>Entered so far</h2>
                <p className="open-sub">{total ? `${total} bracket ${total === 1 ? "spot" : "spots"} taken` : "Be the first in"}</p>
                <table className="open-prices open-counts">
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Right</th>
                      <th>Left</th>
                    </tr>
                  </thead>
                  <tbody>
                    {counts.map((c) => (
                      <tr key={c.cls}>
                        <th>{classLabel(c.cls)}</th>
                        <td>{c.right}</td>
                        <td>{c.left}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="open-note">
                Risers: book the camera for your matches and get your moment as sumi-e artwork.{" "}
                <Link href="/moments">88 Moments →</Link>
              </p>
              <p className="open-note">
                Questions?{" "}
                <a href={SITE.instagramUrl} target="_blank" rel="noreferrer">
                  DM @{SITE.instagramHandle}
                </a>
              </p>
            </div>
            <div className="open-form-col">
              <OpenEntryForm />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
