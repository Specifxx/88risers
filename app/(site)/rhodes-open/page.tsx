import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { OpenEntryForm } from "@/components/OpenEntryForm";
import { OPEN, bracketCounts, classLabel, openEntries } from "@/lib/rhodesOpen";
import { SITE } from "@/lib/site";
import { ChampionCardClip } from "@/components/ChampionCardClip";

/** Served from cache; regenerated at most once a minute, or right after someone enters. */
export const revalidate = 3600; // hourly: each rebuild wakes the database (edits revalidate their pages straight away)

export const metadata: Metadata = {
  title: "Rhodes Open 2027",
  description:
    "Rhodes Open 2027 · Sunday 4 April 2027 at X-Active Gym, Rhodes. Right and left arm, five official weight classes each (compete at weight), $1,000 cash: $100 and a cased champion card to every class winner, and a sliding competitor pin for every entrant. Entries open (preliminary draft).",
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
              Times, weigh-ins and format aren&apos;t final yet and may change: we&apos;ll text you before anything is locked in.{" "}
              {OPEN.payOnline ? "Entries are open now: pay online when you enter to lock in your spot." : "Entering now holds your spot: there's nothing to pay yet."}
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
                Right arm. Left arm. Five weight classes each. <b>Ten champion cards.</b> Every puller leaves with a pin.
              </p>
              <div className="open-cash">
                <b>$1,000 cash</b>
                <span>${OPEN.winnerCash} to every class winner, both arms</span>
              </div>
              <a href="#enter" className="btn btn-primary open-jump">
                Enter now ↓
              </a>

              <div className="open-block">
                <h2>Weight classes</h2>
                <p className="open-sub">Official categories · right and left arm</p>
                <div className="open-classes">
                  {OPEN.classes.map((c) => (
                    <span key={c}>{classLabel(c)}</span>
                  ))}
                </div>
                <p className="open-note">
                  <b>Compete at weight.</b> We weigh you in on the day at the venue, and you pull in the class you make. Weigh-in
                  time: {TBC}
                </p>
              </div>

              <div className="open-block">
                <h2>Prizes</h2>
                <p className="open-sub">Every class, both arms · ${(OPEN.winnerCash * OPEN.classes.length * 2).toLocaleString("en-AU")} cash prize pool</p>
                <ul className="open-prizes">
                  <li>
                    <i>🥇</i>
                    <span>
                      <b>${OPEN.winnerCash} cash</b> + custom cased 88 Risers Champion Card
                    </span>
                  </li>
                  <li>
                    <i>🥈</i>
                    <span>
                      <b>Supplement pack</b>
                    </span>
                  </li>
                </ul>
                <ChampionCardClip caption="The real thing: every class winner takes home a cased 88 Risers Champion Card like this one, except it will be you on it." />
              </div>

              <div className="open-block open-pin">
                <h2>Every competitor gets this awesome sliding pin</h2>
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

              <div className="open-block">
                <h2>Custom shirts</h2>
                <p className="open-sub">On sale on the day</p>
                <p>Custom 88 Risers shirts for sale at the comp.</p>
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
                  Every entrant receives the <b>Rhodes Open 2027 Competitor sliding pin</b>, plus a{" "}
                  <Link href="/pullers">Riser ID</Link> if you don&apos;t have one yet.{" "}
                  {OPEN.payOnline ? (
                    <>
                      Pay online with PayPal or card when you enter. Already entered? <Link href="/rhodes-open/pay">Pay your entry →</Link>
                    </>
                  ) : (
                    "No payment is taken on this page."
                  )}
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
                  <li>Class winners get ${OPEN.winnerCash} cash.</li>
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
