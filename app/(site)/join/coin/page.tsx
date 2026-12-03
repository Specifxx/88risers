import type { Metadata } from "next";
import Link from "next/link";
import { COIN_AMOUNT, coinRegByToken } from "@/lib/riserCoin";
import { formatId } from "@/lib/site";
import { findCoin, payCoin } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Pay your $2 gold coin",
  description: "Reserved a Riser number? Pay the $2 gold coin online with PayPal or card.",
  robots: { index: false },
};

const ERRORS: Record<string, string> = {
  phone: "That number doesn't look right. Try something like 0412 345 678.",
  none: "We couldn't find a reserved Riser number for that mobile. Use the number you registered with, or DM us on Instagram.",
};

/** Pay the $2 for a reserved Riser number online, instead of a gold coin at the meet. */
export default async function CoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const r = await coinRegByToken(Number(sp.r), typeof sp.t === "string" ? sp.t : "");
  const err = typeof sp.err === "string" ? ERRORS[sp.err] : undefined;
  const justPaid = sp.paid === "1";
  const first = r?.name.split(" ")[0];

  return (
    <section className="page-hero" style={{ minHeight: "70vh" }}>
      <div className="wrap" style={{ maxWidth: 620 }}>
        <p className="crumbs">
          <Link href="/join">Register</Link> / Gold coin
        </p>
        {!r ? (
          <>
            <h1 className="display">
              Pay your <span className="gold-text">${COIN_AMOUNT}.</span>
            </h1>
            <p className="lede">
              Reserved a Riser number when you registered? Pay the ${COIN_AMOUNT} gold coin online with PayPal or card,
              instead of bringing it to a meet.
            </p>
            <form action={findCoin} className="panel" style={{ marginTop: 24 }}>
              <div className="field">
                <label htmlFor="coin-phone">The mobile you registered with</label>
                <input id="coin-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0412 345 678" required />
              </div>
              {err ? (
                <p className="field-error" role="alert">
                  {err}
                </p>
              ) : null}
              <button className="btn btn-gold" style={{ marginTop: 12 }}>
                Find my number
              </button>
            </form>
          </>
        ) : r.coin_paid_at ? (
          <>
            <h1 className="display">
              {formatId(r.requested_id)} is <span className="gold-text">yours.</span>
            </h1>
            <p className="lede">
              Thanks {first}, your ${COIN_AMOUNT} is paid. Pull at a meet and you&apos;ll go into the Riser Database as{" "}
              {formatId(r.requested_id)}.
            </p>
            <p style={{ marginTop: 20 }}>
              <Link href="/" className="btn btn-ghost">
                Back to 88risers.com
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
                  {formatId(r.requested_id)} is <span className="gold-text">held.</span>
                </>
              )}
            </h1>
            <p className="lede">
              {justPaid
                ? "PayPal is confirming your payment. That usually takes a few seconds: refresh this page."
                : `Hi ${first}. Pay the $${COIN_AMOUNT} gold coin now and Riser ${formatId(r.requested_id)} is locked in for you.`}
            </p>
            {justPaid ? (
              <p style={{ marginTop: 20 }}>
                <Link href={`/join/coin?r=${r.id}&t=${r.coin_token}&paid=1`} className="btn btn-gold">
                  Refresh
                </Link>
              </p>
            ) : (
            <form action={payCoin} className="panel" style={{ marginTop: 24 }}>
              <input type="hidden" name="r" value={r.id} />
              <input type="hidden" name="t" value={r.coin_token} />
              <p style={{ marginTop: 0 }}>
                <b>Riser {formatId(r.requested_id)}</b> · gold coin · <b>${COIN_AMOUNT}.00 AUD</b>
              </p>
              <button className="btn btn-gold">Pay ${COIN_AMOUNT} with PayPal or card</button>
              <p className="fine" style={{ marginBottom: 0 }}>
                You don&apos;t need a PayPal account: choose to pay by card on the PayPal page. Prefer cash? Drop a gold
                coin in the club tin at your next meet instead.
              </p>
            </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
