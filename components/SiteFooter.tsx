import Image from "next/image";
import Link from "next/link";
import { SITE } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <Image src="/crest.jpg" alt="88 Risers crest" width={96} height={96} />
            <p>
              A social arm wrestling club in Rhodes, Sydney. Associated with the {SITE.federation}. Strength in the grip,
              respect at the table.
            </p>
          </div>
          <div>
            <h4>Club</h4>
            <ul>
              <li><Link href="/join">Register</Link></li>
              <li><Link href="/events">Events</Link></li>
              <li><Link href="/#table-time">Table time</Link></li>
              <li><Link href="/#faq">FAQ</Link></li>
              <li><Link href="/conduct">Code of Conduct</Link></li>
              <li><Link href="/terms">Terms &amp; Refunds</Link></li>
              <li><Link href="/privacy">Privacy</Link></li>
              <li><Link href="/support">Donate</Link></li>
              <li><Link href="/app">Get the app</Link></li>
              <li><Link href="/log">Training log</Link></li>
              <li><Link href="/sponsors">Club sponsors</Link></li>
              <li><Link href="/support#sponsor">Become a sponsor</Link></li>
            </ul>
          </div>
          <div>
            <h4>Database</h4>
            <ul>
              <li><Link href="/pullers">Riser Database</Link></li>
              <li><Link href="/chalk">The Chalkboard</Link></li>
              <li><Link href="/#founders">Founders</Link></li>
              <li><Link href="/tv">88RisersTV</Link></li>
              <li><Link href="/gallery">Gallery</Link></li>
              <li><Link href="/shop">Shop</Link></li>
              <li><Link href="/moments">88 Moments</Link></li>
              <li><Link href="/affiliates">Affiliates</Link></li>
              <li><Link href="/supermatch">Supermatch</Link></li>
              <li><Link href="/rhodes-open">Rhodes Open</Link></li>
              <li><Link href="/play">Pin Run</Link></li>
              <li><Link href="/rewards">Rewards</Link></li>
              <li><Link href="/account">Account</Link></li>
            </ul>
          </div>
          <div>
            <h4>Connect</h4>
            <ul>
              <li><a href={SITE.instagramUrl} target="_blank" rel="noreferrer">@{SITE.instagramHandle}</a></li>
              <li><a href={`mailto:${SITE.email}`}>{SITE.email}</a></li>
              <li><a href={SITE.training.mapsUrl} target="_blank" rel="noreferrer">{SITE.training.venue}</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-sponsors">
          <h4>
            <Link href="/sponsors">Club sponsors</Link>
          </h4>
          <Link href="/sponsors" className="footer-sponsor">
            <Image src="/sponsors/supp-station.webp" alt="Supp Station" width={393} height={156} />
            <span>
              <b>Supp Station</b>
              <small>Supplements · Proud sponsor of 88 Risers</small>
            </span>
          </Link>
          <Link href="/sponsors" className="footer-sponsor">
            <Image src="/sponsors/bodyfocus.webp" alt="BodyFocus Physiotherapy" width={1120} height={594} />
            <span>
              <b>BodyFocus</b>
              <small>Free physio assessment for members</small>
            </span>
          </Link>
          <Link href="/sponsors" className="footer-sponsor">
            <Image src="/sponsors/hoon-sik-dang.webp" alt="Hoon Sik Dang" width={372} height={372} />
            <span>
              <b>Hoon Sik Dang</b>
              <small>Korean restaurant</small>
            </span>
          </Link>
          <Link href="/support" className="footer-support">
            Back the club: donate or become a sponsor <span>→</span>
          </Link>
        </div>
        <div className="footer-wordmark" aria-hidden>
          88 Risers
        </div>
        <div className="footer-base">
          <span>© {new Date().getFullYear()} 88 Risers Arm Wrestling Club</span>
          <span>Rhodes · NSW · Australia</span>
        </div>
      </div>
    </footer>
  );
}
