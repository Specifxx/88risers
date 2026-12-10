import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ARMS_LABEL, OPEN, classLabel, openEntryByToken, openFee, openOwing } from "@/lib/rhodesOpen";
import { findOpenEntry, payOpenEntry } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `Pay your ${OPEN.title} entry`,
  description: `Entered the ${OPEN.title}? Pay your entry online with PayPal or card.`,
  robots: { index: false },
};

const ERRORS: Record<string, string> = {
  phone: "That number doesn't look right. Try something like 0412 345 678.",
  none: `We couldn't find a ${OPEN.title} entry for that mobile. Use the number you entered with, or enter first.`,
};

/** Pay the Rhodes Open entry fee online. */
export default async function OpenPayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!OPEN.payOnline) redirect("/rhodes-open");
  const sp = await searchParams;
  const e = await openEntryByToken(Number(sp.e), typeof sp.t === "string" ? sp.t : "");
  const err = typeof sp.err === "string" ? ERRORS[sp.err] : undefined;
  const justPaid = sp.paid === "1";
  const owing = e ? openOwing(e) : 0;
  const fee = e ? openFee(e.arms) : 0;
  const what = e ? `${ARMS_LABEL[e.arms]} · ${classLabel(e.weight_class)}` : "";

  return (
    <section className="page-hero" style={{ minHeight: "70vh" }}>
      <div className="wrap" style={{ maxWidth: 620 }}>
        <p className="crumbs">
          <Link href="/rhodes-open">{OPEN.title}</Link> / Pay entry
        </p>
        {!e ? (
          <>
            <h1 className="display">
              Pay your <span className="gold-text">entry.</span>
            </h1>
            <p className="lede">
              ${OPEN.fee.one} for one arm, ${OPEN.fee.both} for both. Pay online with PayPal or card to lock in your spot at the{" "}
              {OPEN.title}.
            </p>
            <form action={findOpenEntry} className="panel" style={{ marginTop: 24 }}>
              <div className="field">
                <label htmlFor="open-pay-phone">The mobile you entered with</label>
                <input id="open-pay-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0412 345 678" required />
              </div>
              {err ? (
                <p className="field-error" role="alert">
                  {err}
                </p>
              ) : null}
              <button className="btn btn-gold" style={{ marginTop: 12 }}>
                Find my entry
              </button>
              <p className="fine" style={{ marginBottom: 0 }}>
                Not entered yet? <Link href="/rhodes-open#enter">Enter the {OPEN.title}</Link> first.
              </p>
            </form>
          </>
        ) : !owing ? (
          <>
            <h1 className="display">
              You&apos;re <span className="gold-text">in{e.first_name ? `, ${e.first_name}` : ""}.</span>
            </h1>
            <p className="lede">
              Your entry is paid: {what}. See you at {OPEN.venue} on {OPEN.date}. Bring this mobile to check-in, and sign the waiver
              there if you haven&apos;t already.
            </p>
            <p style={{ marginTop: 20 }}>
              <Link href="/rhodes-open" className="btn btn-ghost">
                Back to the {OPEN.title}
              </Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="display">
              {justPaid ? (
                <>
                  Almost <span className="gold-text">there.</span>
                </>
              ) : (
                <>
                  Lock in your <span className="gold-text">spot.</span>
                </>
              )}
            </h1>
            <p className="lede">
              {justPaid
                ? "PayPal is confirming your payment. That usually takes a few seconds: refresh this page."
                : `${e.first_name ? `${e.first_name}, your` : "Your"} ${OPEN.title} entry is held. Pay $${owing} now to lock it in.`}
            </p>
            {justPaid ? (
              <p style={{ marginTop: 20 }}>
                <Link href={`/rhodes-open/pay?e=${e.id}&t=${e.pay_token}&paid=1`} className="btn btn-gold">
                  Refresh
                </Link>
              </p>
            ) : (
              <form action={payOpenEntry} className="panel" style={{ marginTop: 24 }}>
                <input type="hidden" name="e" value={e.id} />
                <input type="hidden" name="t" value={e.pay_token} />
                <p style={{ marginTop: 0 }}>
                  <b>{OPEN.title}</b> · {what} · <b>${owing.toFixed(2)} AUD</b>
                  {owing < fee ? <span className="muted"> (${(fee - owing).toFixed(2)} already paid)</span> : null}
                </p>
                <button className="btn btn-gold">Pay ${owing} with PayPal or card</button>
                <p className="fine" style={{ marginBottom: 0 }}>
                  You don&apos;t need a PayPal account: choose to pay by card on the PayPal page. Includes your Competitor sliding pin
                  and the {OPEN.title} collectible coin.
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
