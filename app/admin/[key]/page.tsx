import { fmtOdds, oddsOf, payoutAt } from "@/lib/odds";
import { ageOn } from "@/lib/waiver";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { logAuthors, logRows } from "@/lib/trainlog";
import { type IgStatus, igStatus } from "@/lib/instagram";
import { isAdminKey } from "@/lib/admin";
import { getClubStats, listEvents, listPullers, listRecentMatches, listReels, listRegistrations, listShopInterest, type ClubEvent, type MatchView, type Puller, type Reel, type ShopInterest } from "@/lib/data";
import { prettyPhone } from "@/lib/phone";
import { fmtShortDate, toSydneyInput } from "@/lib/schedule";
import { mailStatus } from "@/lib/mail";
import { SMS_FOOTER, SMS_MAX, type SmsStatus, recentTexts, smsProblem } from "@/lib/sms";
import { type AdminAccount, type AdminRedemption, STORE, adminAccounts, adminRedemptions, itemById } from "@/lib/coins";
import { type Giveaway, getGiveaway } from "@/lib/giveaway";
import { type CompResult, allResults, placeLabel } from "@/lib/results";
import { CHALK, chalkboard, chalkSettings, currentSeason, listMeets, meetAttendees, seasonEndLabel, sydneyToday } from "@/lib/chalk";
import { type Backer, type Supermatch, listBackers, listSupermatches } from "@/lib/supermatch";
import { PRODUCTS } from "@/lib/shop";
import { type LiveState, tvLive } from "@/lib/tv";
import { SITE, formatId } from "@/lib/site";
import { ARMS_LABEL, OPEN, bracketCounts, classLabel, openEntries, openFee, openOwing, openPayPath } from "@/lib/rhodesOpen";
import { MOMENT_ITEMS } from "@/lib/momentsConfig";
import { getDb, oldDatabaseUrl, scrubDbError } from "@/lib/db";
import { fmtBytes, storageReport } from "@/lib/storage";
import { photoCounts } from "@/lib/photos";
import { blobEnabled } from "@/lib/blob";
import { getTodos } from "@/lib/todos";
import { adminNotes } from "@/lib/meetNotes";
import {
  deleteEvent,
  deleteInterest,
  deleteMatch,
  deletePuller,
  deleteReel,
  deleteSupermatch,
  drawGiveaway,
  grantCoins,
  resetAccountPassword,
  makeResetLink,
  saveSupermatch,
  setGiveawayDate,
  openCheckin,
  setRequestedId,
  deleteOpenEntry,
  setOpenPaid,
  addTodo,
  toggleTodo,
  deleteTodo,
  setMomentStatus,
  setMeetNoteHidden,
  setCoinPaid,
  addResult,
  deleteResult,
  linkPullerAccount,
  setCheckinOpen,
  setMeetTournament,
  addAttendee,
  setPodium,
  adjustChalk,
  saveChalkConfig,
  setRedemptionUsed,
  settleSupermatch,
  deleteRegistration,
  promoteRegistration,
  saveEvent,
  saveMatch,
  savePuller,
  saveReel,
  saveIgToken,
  disconnectIg,
  saveLiveFeed,
  saveRegistrationNote,
  sendTestEmail,
  setInterestDone,
  setRegistrationStatus,
  cleanStorage,
  setShopOrderStatus,
  payAffiliate,
  resendShopReceipt,
  movePhotos,
  importOldDatabase,
} from "./actions";
import { SmsComposer } from "./SmsComposer";
import { ConfirmButton, CopyButton, ImageInput } from "./ui";

export const dynamic = "force-dynamic";
// Texting the whole list happens inside one server action.
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "HQ",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const TABS = [
  ["registrations", "Registrations"],
  ["texts", "Texts"],
  ["pullers", "Pullers"],
  ["matches", "Matches"],
  ["events", "Events"],
  ["tv", "88RisersTV"],
  ["shop", "Shop"],
  ["coins", "Coins"],
  ["chalk", "Chalk"],
  ["logs", "Training logs"],
  ["open", "Rhodes Open"],
  ["moments", "88 Moments"],
  ["notes", "Meet notes"],
  ["waivers", "Waivers"],
  ["storage", "Database"],
] as const;
type Tab = (typeof TABS)[number][0];

const fmtWhen = (d: Date) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: SITE.timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);

export default async function AdminPage({ params, searchParams }: PageProps<"/admin/[key]">) {
  const { key } = await params;
  if (!isAdminKey(decodeURIComponent(key))) notFound();
  const sp = await searchParams;
  const tab: Tab = (TABS.find(([t]) => t === sp.tab)?.[0] ?? "registrations") as Tab;
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const err = typeof sp.err === "string" ? sp.err : null;
  const resetFor = typeof sp.reset_for === "string" ? sp.reset_for : null;
  const resetLink = typeof sp.reset === "string" && /^[\w-]{20,64}$/.test(sp.reset) ? `${SITE.url}/account/reset?t=${sp.reset}` : null;
  const filter = typeof sp.status === "string" ? sp.status : "active";
  const k = decodeURIComponent(key);
  const base = `/admin/${encodeURIComponent(k)}`;

  // Each section loads on its own: one failing query (say, the database is full and a newer
  // column never got added) must not take the whole dashboard down with it.
  const failed: string[] = [];
  const safe = async <T,>(label: string, p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      unstable_rethrow(e);
      console.error(`admin: ${label} failed`, e);
      failed.push(`${label}: ${scrubDbError(e)}`);
      return fallback;
    }
  };
  const [stats, regs, pullers, matches, events, reels, interest, sms, accts, redeems, backers, giveaway, results, live] = await Promise.all([
    safe("Club stats", getClubStats(), { members: 0, matches: 0, next_id: 0, taken: [], unavailable: [], held: [] }),
    safe("Registrations", listRegistrations(), []),
    safe("Pullers", listPullers({ includeHidden: true }), []),
    safe("Matches", listRecentMatches(200), []),
    safe("Events", listEvents("all"), []),
    safe("88RisersTV", listReels({ includeHidden: true }), []),
    safe("Shop", listShopInterest(), []),
    safe("Supermatches", listSupermatches(), []),
    safe("Accounts", adminAccounts(), []),
    safe("Redemptions", adminRedemptions(), []),
    safe("Backers", listBackers(), []),
    safe("Giveaway", getGiveaway(), { drawAt: "", entries: 0, entrants: 0, mine: 0, lastWinner: null } as unknown as Giveaway),
    safe("Results", allResults(), []),
    safe("Live", tvLive(), { url: null, mode: "auto", title: null, event: null, onAir: false } as unknown as LiveState),
  ]);
  const newRegs = regs.filter((r) => r.status === "new").length;
  const newInterest = interest.filter((r) => !r.done).length;

  return (
    <div className="admin">
      <header className="admin-top">
        <div className="wrap">
          <Link href="/" className="brand" target="_blank">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/crest.jpg" alt="" width={38} height={38} />
            <span>
              <b>88 Risers HQ</b>
              <small>Admin · private link</small>
            </span>
          </Link>
          <div className="admin-kpis">
            <div>
              <b>{regs.length}</b>
              <span>Registered</span>
            </div>
            <div>
              <b className={newRegs ? "red" : ""}>{newRegs}</b>
              <span>New</span>
            </div>
            <div>
              <b>
                {stats.members}
                <small>/88</small>
              </b>
              <span>Risers</span>
            </div>
            <div>
              <b>{stats.matches}</b>
              <span>Matches</span>
            </div>
          </div>
        </div>
        <nav className="wrap admin-tabs">
          {TABS.map(([t, label]) => (
            <Link key={t} href={`${base}?tab=${t}`} aria-current={t === tab ? "page" : undefined}>
              {label}
              {t === "registrations" && newRegs ? <i>{newRegs}</i> : null}
              {t === "shop" && newInterest ? <i>{newInterest}</i> : null}
            </Link>
          ))}
        </nav>
      </header>

      <main className="wrap admin-main">
        {msg ? <div className="flash ok">{msg}</div> : null}
        {err ? <div className="flash bad">{err}</div> : null}
        {failed.length ? (
          <div className="flash bad">
            <b>Some sections couldn&apos;t load.</b> The database may be out of storage.{" "}
            <Link href={`${base}?tab=storage`}>Open the Database tab</Link> to check.
            <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13 }}>
              {failed.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {await guarded("To-do list", () => Todos({ k, tab }))}
        {resetLink ? (
          <div className="flash ok reset-flash">
            <b>Reset link for @{resetFor}</b>
            <span>Send this to them privately. It works once and expires in 48 hours.</span>
            <code>{resetLink}</code>
            <CopyButton text={resetLink} label="Copy link" />
          </div>
        ) : null}

        {tab === "registrations" ? (
          <Registrations regs={regs} k={k} base={base} filter={filter} nextId={stats.next_id} waived={await safe("Waivers", signedWaiverPhones(), new Set<string>())} />
        ) : null}
        {tab === "texts" ? <Texts regs={regs} k={k} to={typeof sp.to === "string" ? Number(sp.to) : null} /> : null}
        {tab === "texts" ? await guarded("Text history", () => TextHistory()) : null}
        {tab === "waivers" ? await guarded("Waivers", () => Waivers({ q: typeof sp.q === "string" ? sp.q : "", base })) : null}
        {tab === "pullers" ? <Pullers pullers={pullers} accts={accts} results={results} k={k} nextId={stats.next_id} /> : null}
        {tab === "matches" ? <Matches matches={matches} pullers={pullers} events={events} k={k} /> : null}
        {tab === "events" ? <Events events={events} k={k} /> : null}
        {tab === "tv" ? await guarded("88RisersTV", async () => <Tv reels={reels} live={live} k={k} ig={await igStatus()} />) : null}
        {tab === "shop" ? <Shop interest={interest} k={k} /> : null}
        {tab === "chalk" ? await guarded("Chalk", () => ChalkTab({ accts, k })) : null}
        {tab === "open" ? await guarded("Rhodes Open", () => RhodesOpen({ k, base })) : null}
        {tab === "moments" ? await guarded("88 Moments", () => Moments({ k })) : null}
        {tab === "notes" ? await guarded("Meet notes", () => MeetNotes({ k })) : null}
        {tab === "logs" ? await guarded("Training logs", () => TrainingLogs({ base, who: typeof sp.who === "string" ? sp.who : null })) : null}
        {tab === "coins" ? <Coins sms={sms} accts={accts} redeems={redeems} pullers={pullers} backers={backers} giveaway={giveaway} k={k} /> : null}
        {tab === "storage" ? await guarded("Database", () => Storage({ k })) : null}

        <p className="fine" style={{ marginTop: 60 }}>
          Anyone with this link can manage the club, so share it only with organisers. To change the link, set a new
          ADMIN_KEY in Vercel and redeploy.
        </p>
      </main>
    </div>
  );
}

/* ─────────── Texts ─────────── */

const canText = (r: { sms_consent: boolean; status: string }) => r.sms_consent && r.status !== "archived";

function Texts({ regs, k, to }: { regs: Awaited<ReturnType<typeof listRegistrations>>; k: string; to: number | null }) {
  const people = regs
    .filter(canText)
    .map((r) => ({ id: r.id, name: r.name, phone: prettyPhone(r.phone), tag: r.status === "puller" ? `Riser ${formatId(r.puller_id!)}` : r.status }));
  const optedOut = regs.filter((r) => !r.sms_consent && r.status !== "archived").length;
  const problem = smsProblem();
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Texts</h1>
          <p className="muted">
            Text people who registered, from the club number{problem ? "" : ` (${prettyPhone(process.env.TWILIO_FROM!.trim())})`}. Archived people
            are left out{optedOut ? `, and so are ${optedOut} who opted out` : ""}. Replies show in Twilio, not here.
          </p>
        </div>
      </div>
      {problem ? (
        <div className="flash bad">
          <b>Texting isn&apos;t set up yet.</b> {problem}
        </div>
      ) : null}
      <SmsComposer k={k} people={people} initial={to ? [to] : []} footer={SMS_FOOTER} max={SMS_MAX} ready={!problem} />
    </>
  );
}

const SMS_LABEL: Record<SmsStatus, string> = {
  sent: "handed to Twilio",
  failed: "failed",
  stopped: "opted out",
  unsure: "unconfirmed, check Twilio",
  sending: "still sending or cut off, check Twilio",
};

async function TextHistory() {
  const sends = await recentTexts(await getDb());
  return (
    <>
      <h2 className="panel-title" style={{ marginTop: 40 }}>Last 20 sends</h2>
      {sends.length ? null : <p className="muted">Nothing sent yet.</p>}
      <div className="admin-rows">
        {sends.map((s) => (
          <details className="admin-row" key={s.id}>
            <summary>
              <b>{s.body.length > 60 ? `${s.body.slice(0, 60)}…` : s.body}</b>
              <span className="muted">
                {fmtWhen(s.at)} · {s.people.filter((p) => p.status === "sent").length} of {s.people.length} handed to Twilio
              </span>
            </summary>
            <div style={{ padding: "0 18px" }}>
              <p style={{ whiteSpace: "pre-wrap" }}>{s.body}</p>
              <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {s.people.map((p, i) => (
                  <li key={i}>
                    {p.name}: {SMS_LABEL[p.status]}
                    {p.error ? ` (${p.error})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ))}
      </div>
    </>
  );
}

/* ─────────── Registrations ─────────── */

function Registrations({
  regs,
  k,
  base,
  filter,
  nextId,
  waived,
}: {
  regs: Awaited<ReturnType<typeof listRegistrations>>;
  k: string;
  base: string;
  filter: string;
  nextId: number;
  waived: Set<string>;
}) {
  const shown = regs.filter((r) => (filter === "all" ? true : filter === "active" ? r.status !== "archived" : r.status === filter));
  const textable = regs.filter(canText);
  const clubSms = !smsProblem();
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Registrations</h1>
          <p className="muted">People who signed up on the site. Text them event details, then add whoever pulls to the database.</p>
        </div>
        <div className="btn-row">
          <CopyButton text={textable.map((r) => r.phone).join(", ")} label={`Copy ${textable.length} numbers`} />
          <a className="btn btn-sm btn-gold" href={`/api/admin/export?k=${encodeURIComponent(k)}`}>
            Export CSV
          </a>
        </div>
      </div>
      <div className="chips">
        {[
          ["active", "Active"],
          ["new", "New"],
          ["contacted", "Contacted"],
          ["puller", "In database"],
          ["archived", "Archived"],
          ["all", "All"],
        ].map(([s, l]) => (
          <Link key={s} href={`${base}?tab=registrations&status=${s}`} aria-current={filter === s ? "page" : undefined}>
            {l}
          </Link>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="panel empty">
          <b>Nobody here yet</b>
          Share {SITE.url.replace(/^https?:\/\//, "")}/join in your Instagram bio to start collecting sign-ups.
        </div>
      ) : (
        <div className="reg-list">
          {shown.map((r) => (
            <div className="reg" key={r.id}>
              <a
                className="reg-photo"
                href={r.photo_id ? `/api/photos/${r.photo_id}?k=${encodeURIComponent(k)}` : undefined}
                target="_blank"
                rel="noreferrer"
              >
                {r.photo_id ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/photos/${r.photo_id}?k=${encodeURIComponent(k)}`} alt={r.name} loading="lazy" />
                ) : (
                  <span>No photo</span>
                )}
              </a>
              <div className="reg-body">
                <div className="reg-name">
                  <b>{r.name}</b>
                  <span className={`pill ${r.status === "new" ? "red" : r.status === "puller" ? "" : "dim"}`}>
                    {r.status === "puller" ? `Riser ${formatId(r.puller_id!)}` : r.status}
                  </span>
                  {waived.has(r.phone) ? (
                    <span className="pill paid-pill" style={{ cursor: "default" }}>Waiver ✓</span>
                  ) : (
                    <span className="pill" title="No waiver signed yet: send them to 88risers.com/waiver">No waiver</span>
                  )}
                  {r.with_friend ? <span className="pill">With a friend{r.friend_name ? `: ${r.friend_name}` : ""}</span> : null}
                  {r.requested_id && r.status !== "puller" ? <span className="pill gold-pill">Wants {formatId(r.requested_id)}</span> : null}
                  {r.requested_id ? (
                    <form action={setCoinPaid} className="coin-paid">
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="registration_id" value={r.id} />
                      <input type="hidden" name="paid" value={r.coin_paid_at ? "0" : "1"} />
                      {r.coin_paid_at ? (
                        <button className="pill paid-pill" title="Click to undo">$2 paid ✓</button>
                      ) : (
                        <>
                          <span className="pill red">$2 owing</span>
                          <button className="btn btn-sm btn-ghost">Mark paid</button>
                          <a href={`/join/coin?r=${r.id}&t=${r.coin_token}`} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost" title="Text this link to them so they can pay online">
                            Pay link
                          </a>
                        </>
                      )}
                    </form>
                  ) : null}
                </div>
                <div className="reg-meta">
                  <a href={`tel:${r.phone}`}>{prettyPhone(r.phone)}</a>
                  {!r.sms_consent ? <span>Opted out of texts</span> : clubSms && canText(r) ? <Link href={`${base}?tab=texts&to=${r.id}`}>Text</Link> : <a href={`sms:${r.phone}`}>Text</a>}
                  {r.instagram ? (
                    <a href={`https://www.instagram.com/${r.instagram}/`} target="_blank" rel="noreferrer">
                      @{r.instagram}
                    </a>
                  ) : null}
                  <span>Registered {fmtWhen(new Date(r.created_at))}</span>
                </div>
                {r.status !== "puller" ? (
                  <form action={setRequestedId} className="reg-note">
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="registration_id" value={r.id} />
                    <label className="muted" style={{ whiteSpace: "nowrap" }}>
                      Reserve # <em>($2 gold coin)</em>
                    </label>
                    <input name="requested_id" type="number" min={9} max={87} className="input" defaultValue={r.requested_id ?? ""} placeholder="9–87" style={{ maxWidth: 110 }} />
                    <button className="btn btn-sm btn-ghost">Save</button>
                  </form>
                ) : null}
                <form action={saveRegistrationNote} className="reg-note">
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="registration_id" value={r.id} />
                  <input name="notes" className="input" defaultValue={r.notes ?? ""} placeholder="Private note (e.g. 85kg, lefty, came to Nov meet)" />
                  <button className="btn btn-sm btn-ghost">Save</button>
                </form>
              </div>
              <div className="reg-actions">
                {r.status === "puller" ? (
                  <Link className="btn btn-sm" href={`/pullers/${r.puller_id}`} target="_blank">
                    View profile ↗
                  </Link>
                ) : (
                  <form action={promoteRegistration} className="promote">
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="registration_id" value={r.id} />
                    <label>
                      <span>ID #</span>
                      <input name="riser_id" type="number" min={1} defaultValue={r.requested_id ?? nextId} className="input" />
                    </label>
                    <button className="btn btn-sm btn-primary">Add to database</button>
                  </form>
                )}
                <div className="btn-row">
                  {r.status === "new" ? (
                    <form action={setRegistrationStatus}>
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="registration_id" value={r.id} />
                      <input type="hidden" name="status" value="contacted" />
                      <button className="btn btn-sm btn-ghost">Mark texted</button>
                    </form>
                  ) : null}
                  {r.status !== "puller" ? (
                    <form action={setRegistrationStatus}>
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="registration_id" value={r.id} />
                      <input type="hidden" name="status" value={r.status === "archived" ? "new" : "archived"} />
                      <button className="btn btn-sm btn-ghost">{r.status === "archived" ? "Restore" : "Archive"}</button>
                    </form>
                  ) : null}
                  <form action={deleteRegistration}>
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="registration_id" value={r.id} />
                    <ConfirmButton message={`Permanently delete ${r.name}'s registration and photo?`}>Delete</ConfirmButton>
                  </form>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ─────────── Pullers ─────────── */

function PullerFields({ p, nextId }: { p?: Puller; nextId: number }) {
  return (
    <div className="form-grid">
      <div className="field">
        <label>Riser ID</label>
        <input name="id" type="number" min={1} defaultValue={p?.id ?? nextId} required />
      </div>
      <div className="field span2">
        <label>Name</label>
        <input name="name" type="text" defaultValue={p?.name} required />
      </div>
      <div className="field">
        <label>Nickname</label>
        <input name="nickname" type="text" defaultValue={p?.nickname ?? ""} />
      </div>
      <div className="field span2">
        <label>Title / achievement <em>shown on card</em></label>
        <input name="title" type="text" defaultValue={p?.title ?? ""} placeholder="e.g. 70kg Right Arm Champion" />
      </div>
      <div className="field">
        <label>Weight class</label>
        <input name="weight_class" type="text" defaultValue={p?.weight_class ?? ""} placeholder="e.g. 80kg" />
      </div>
      <div className="field">
        <label>Dominant arm</label>
        <select name="dominant_arm" defaultValue={p?.dominant_arm ?? ""}>
          <option value="">—</option>
          <option value="Right">Right</option>
          <option value="Left">Left</option>
          <option value="Both">Both</option>
        </select>
      </div>
      <div className="field">
        <label>Instagram</label>
        <input name="instagram" type="text" defaultValue={p?.instagram ?? ""} placeholder="@handle" />
      </div>
      <div className="field">
        <label>Member since</label>
        <input name="joined_on" type="date" defaultValue={p?.joined_on ?? ""} />
      </div>
      <div className="field span4">
        <label>Bio</label>
        <textarea name="bio" defaultValue={p?.bio ?? ""} rows={2} />
      </div>
      <div className="field span2">
        <label>Highlight video <em>shown on their profile</em></label>
        <input name="highlight_url" type="text" defaultValue={p?.highlight_url ?? ""} placeholder="YouTube / Instagram / .mp4 link" />
      </div>
      <div className="field span2">
        <label>Highlight caption</label>
        <input name="highlight_title" type="text" defaultValue={p?.highlight_title ?? ""} placeholder="e.g. 70kg Left Arm Champion · 2025 Nationals" />
      </div>
      <div className="field span2">
        <label>Photo <em>headshot</em></label>
        <ImageInput name="photo" max={900} />
        {p?.photo_url ? (
          <label className="check" style={{ margin: "8px 0 0" }}>
            <input type="checkbox" name="remove_photo" /> <span>Remove current photo</span>
          </label>
        ) : null}
      </div>
      <div className="field span2">
        <label>Champion card image <em>2:3 portrait</em></label>
        <ImageInput name="card" max={1200} />
        {p?.card_url ? (
          <label className="check" style={{ margin: "8px 0 0" }}>
            <input type="checkbox" name="remove_card" /> <span>Remove current card</span>
          </label>
        ) : null}
      </div>
      <label className="check span4" style={{ margin: 0 }}>
        <input type="checkbox" name="hidden" defaultChecked={p?.hidden} />
        <span>Hide from the public site</span>
      </label>
    </div>
  );
}

function Pullers({ pullers, accts, results, k, nextId }: { pullers: Puller[]; accts: AdminAccount[]; results: CompResult[]; k: string; nextId: number }) {
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Pullers</h1>
          <p className="muted">The Riser Database. IDs are permanent — only renumber to fix a mistake.</p>
        </div>
      </div>
      <details className="panel admin-new">
        <summary>+ Add a puller manually</summary>
        <form action={savePuller}>
          <input type="hidden" name="key" value={k} />
          <PullerFields nextId={nextId} />
          <button className="btn btn-primary btn-sm">Add puller</button>
        </form>
      </details>
      <div className="admin-rows">
        {pullers.map((p) => (
          <details key={p.id} className="admin-row">
            <summary>
              <span className="rid">{formatId(p.id)}</span>
              <Avatar src={p.photo_url || p.card_url} name={p.name} size={34} />
              <b>{p.name}</b>
              <span className="muted tech">
                {p.wins}–{p.losses}
                {p.account_handle ? ` · @${p.account_handle}` : " · no member account linked"}
              </span>
              {p.is_founder ? <span className="pill">Founder</span> : null}
              {p.hidden ? <span className="pill dim">Hidden</span> : null}
            </summary>
            <form action={savePuller}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="original_id" value={p.id} />
              <PullerFields p={p} nextId={nextId} />
              <div className="btn-row">
                <button className="btn btn-primary btn-sm">Save changes</button>
                <Link className="btn btn-sm btn-ghost" href={`/pullers/${p.id}`} target="_blank">
                  View profile ↗
                </Link>
              </div>
            </form>
            <form action={linkPullerAccount} className="btn-row" style={{ marginTop: 12 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="puller_id" value={p.id} />
              <label className="muted" htmlFor={`acct-${p.id}`}>
                Member account <em>(for Chalk from supermatches and podiums)</em>
              </label>
              <select id={`acct-${p.id}`} name="account_id" defaultValue={p.account_id ?? ""}>
                <option value="">Not linked</option>
                {accts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.display_name} (@{a.handle})
                  </option>
                ))}
              </select>
              <button className="btn btn-sm">Save link</button>
            </form>
            <div className="admin-results">
              <h4>Competition results</h4>
              {results
                .filter((r) => r.puller_id === p.id)
                .map((r) => (
                  <form key={r.id} action={deleteResult} className="btn-row">
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="result_id" value={r.id} />
                    <span>
                      <b>{placeLabel(r.place)}</b> · {r.event}
                      {r.division ? ` · ${r.division}` : ""} · {r.played_on ?? r.season}
                    </span>
                    <ConfirmButton message={`Remove ${placeLabel(r.place)} at ${r.event}? Its Chalk is removed too.`} className="btn btn-sm btn-ghost danger">
                      Remove
                    </ConfirmButton>
                  </form>
                ))}
              <form action={addResult} className="btn-row">
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="puller_id" value={p.id} />
                <input name="event" type="text" placeholder="Competition, e.g. NSW State Titles" required />
                <input name="division" type="text" placeholder="Division, e.g. 85kg+ left" style={{ width: 170 }} />
                <select name="place" defaultValue="1">
                  <option value="1">1st</option>
                  <option value="2">2nd</option>
                  <option value="3">3rd</option>
                  <option value="4">4th</option>
                  <option value="5">5th</option>
                  <option value="6">6th+</option>
                </select>
                <input name="played_on" type="date" />
                <button className="btn btn-sm">Add result</button>
              </form>
            </div>
            <form action={deletePuller} style={{ marginTop: 12 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="id" value={p.id} />
              <ConfirmButton message={`Delete ${p.name} and ALL their matches? This can't be undone.`} className="btn btn-sm btn-ghost danger">
                Delete puller
              </ConfirmButton>
            </form>
          </details>
        ))}
      </div>
    </>
  );
}

/* ─────────── Matches ─────────── */

function MatchFields({ m, pullers, events }: { m?: MatchView; pullers: Puller[]; events: ClubEvent[] }) {
  const options = pullers.map((p) => (
    <option key={p.id} value={p.id}>
      {formatId(p.id)} {p.name}
    </option>
  ));
  return (
    <div className="form-grid">
      <div className="field span2">
        <label>Winner</label>
        <select name="winner_id" defaultValue={m?.winner_id ?? ""} required>
          <option value="" disabled>
            Choose winner…
          </option>
          {options}
        </select>
      </div>
      <div className="field span2">
        <label>Loser</label>
        <select name="loser_id" defaultValue={m?.loser_id ?? ""} required>
          <option value="" disabled>
            Choose loser…
          </option>
          {options}
        </select>
      </div>
      <div className="field span2">
        <label>Event</label>
        <select name="event_id" defaultValue={m?.event_id ?? ""}>
          <option value="">No event / training</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {fmtShortDate(new Date(e.starts_at))} — {e.title}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Date <em>defaults to event</em></label>
        <input name="played_on" type="date" defaultValue={m?.played_on ?? ""} />
      </div>
      <div className="field">
        <label>Arm</label>
        <select name="arm" defaultValue={m?.arm ?? "right"}>
          <option value="right">Right</option>
          <option value="left">Left</option>
        </select>
      </div>
      <div className="field">
        <label>Round</label>
        <input name="round" type="text" defaultValue={m?.round ?? ""} placeholder="Final, Semi, R1…" />
      </div>
      <div className="field">
        <label>Weight class</label>
        <input name="weight_class" type="text" defaultValue={m?.weight_class ?? ""} placeholder="80kg" />
      </div>
      <div className="field">
        <label>Score</label>
        <input name="score" type="text" defaultValue={m?.score ?? ""} placeholder="2–1" />
      </div>
      <div className="field">
        <label>&nbsp;</label>
        <label className="check" style={{ margin: "14px 0 0" }}>
          <input type="checkbox" name="is_title_match" defaultChecked={m?.is_title_match} />
          <span>Title match ★</span>
        </label>
      </div>
      <div className="field span4">
        <label>Video link <em>YouTube, Instagram reel, TikTok, Google Drive or .mp4</em></label>
        <input name="video_url" type="url" defaultValue={m?.video_url ?? ""} placeholder="https://www.instagram.com/reel/…" />
      </div>
      <div className="field span4">
        <label>Notes</label>
        <input name="notes" type="text" defaultValue={m?.notes ?? ""} />
      </div>
    </div>
  );
}

function Matches({ matches, pullers, events, k }: { matches: MatchView[]; pullers: Puller[]; events: ClubEvent[]; k: string }) {
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Matches</h1>
          <p className="muted">Matches build each Riser&apos;s win–loss record and title count on their profile.</p>
        </div>
      </div>
      <div className="panel">
        <h2 className="panel-title">Record a match</h2>
        <form action={saveMatch}>
          <input type="hidden" name="key" value={k} />
          <MatchFields pullers={pullers} events={events} />
          <button className="btn btn-primary btn-sm">Record match</button>
        </form>
      </div>
      <div className="admin-rows">
        {matches.map((m) => (
          <details key={m.id} className="admin-row">
            <summary>
              <span className="rid">{m.played_on}</span>
              <b>
                {m.winner_name} <span className="gold">def.</span> {m.loser_name}
              </b>
              <span className="muted tech">
                {m.arm} · {m.round ?? "—"} {m.video_url ? "· ▶ video" : ""}
              </span>
              {m.is_title_match ? <span className="pill">Title</span> : null}
              {m.event_title ? <span className="pill dim">{m.event_title}</span> : null}
            </summary>
            <form action={saveMatch}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="match_id" value={m.id} />
              <MatchFields m={m} pullers={pullers} events={events} />
              <button className="btn btn-primary btn-sm">Save match</button>
            </form>
            <form action={deleteMatch} style={{ marginTop: 12 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="match_id" value={m.id} />
              <ConfirmButton message="Delete this match? It comes off both pullers&apos; records." className="btn btn-sm btn-ghost danger">
                Delete match
              </ConfirmButton>
            </form>
          </details>
        ))}
        {matches.length === 0 ? <div className="panel empty">No matches recorded yet.</div> : null}
      </div>
    </>
  );
}

/* ─────────── Events ─────────── */

function EventFields({ e }: { e?: ClubEvent }) {
  return (
    <div className="form-grid">
      <div className="field span2">
        <label>Title</label>
        <input name="title" type="text" defaultValue={e?.title} required placeholder="88 Risers Summer Open" />
      </div>
      <div className="field">
        <label>Type</label>
        <select name="kind" defaultValue={e?.kind ?? "tournament"}>
          <option value="tournament">Tournament</option>
          <option value="training">Table time (training)</option>
          <option value="social">Social</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div className="field">
        <label>URL slug <em>optional</em></label>
        <input name="slug" type="text" defaultValue={e?.slug ?? ""} placeholder="auto" />
      </div>
      <div className="field">
        <label>Starts <em>Sydney time</em></label>
        <input name="starts_at" type="datetime-local" defaultValue={e ? toSydneyInput(new Date(e.starts_at)) : ""} required />
      </div>
      <div className="field">
        <label>Ends</label>
        <input name="ends_at" type="datetime-local" defaultValue={e?.ends_at ? toSydneyInput(new Date(e.ends_at)) : ""} />
      </div>
      <div className="field">
        <label>Venue</label>
        <input name="venue" type="text" defaultValue={e?.venue ?? ""} placeholder={SITE.training.venue} />
      </div>
      <div className="field">
        <label>Address</label>
        <input name="address" type="text" defaultValue={e?.address ?? ""} placeholder="for the directions link" />
      </div>
      <div className="field span4">
        <label>Details</label>
        <textarea name="description" defaultValue={e?.description ?? ""} rows={4} placeholder="Divisions, weigh-in time, what to bring, prizes…" />
      </div>
      <label className="check span4" style={{ margin: 0 }}>
        <input type="checkbox" name="cancelled" defaultChecked={e?.cancelled} />
        <span>Cancelled</span>
      </label>
    </div>
  );
}

function Events({ events, k }: { events: ClubEvent[]; k: string }) {
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Events</h1>
          <p className="muted">
            Monthly table time appears automatically. Add a <b>Table time</b> event on a first Sunday to rename, move or
            cancel that session.
          </p>
        </div>
      </div>
      <div className="panel">
        <h2 className="panel-title">New event</h2>
        <form action={saveEvent}>
          <input type="hidden" name="key" value={k} />
          <EventFields />
          <button className="btn btn-primary btn-sm">Publish event</button>
        </form>
      </div>
      <div className="admin-rows">
        {events.map((e) => (
          <details key={e.id} className="admin-row">
            <summary>
              <span className="rid">{fmtShortDate(new Date(e.starts_at))}</span>
              <b>{e.title}</b>
              <span className="muted tech">
                {e.kind} · {e.match_count} matches
              </span>
              {e.cancelled ? <span className="pill dim">Cancelled</span> : null}
            </summary>
            <form action={saveEvent}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="event_id" value={e.id} />
              <EventFields e={e} />
              <div className="btn-row">
                <button className="btn btn-primary btn-sm">Save event</button>
                <Link className="btn btn-sm btn-ghost" href={`/events/${e.slug}`} target="_blank">
                  View page ↗
                </Link>
              </div>
            </form>
            <form action={deleteEvent} style={{ marginTop: 12 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="event_id" value={e.id} />
              <ConfirmButton message={`Delete "${e.title}"? Matches stay in pullers' records.`} className="btn btn-sm btn-ghost danger">
                Delete event
              </ConfirmButton>
            </form>
          </details>
        ))}
        {events.length === 0 ? <div className="panel empty">No custom events yet.</div> : null}
      </div>
    </>
  );
}

function ReelFields({ r }: { r?: Reel }) {
  return (
    <div className="form-grid">
      <div className="field span2">
        <label>Reel link</label>
        <input name="url" type="url" defaultValue={r?.url} required placeholder="https://www.instagram.com/reel/…" />
      </div>
      <div className="field span2">
        <label>Title</label>
        <input name="title" type="text" defaultValue={r?.title} required placeholder="Harry vs Erick: the rematch" />
      </div>
      <div className="field span4">
        <label>Caption <em>optional</em></label>
        <textarea name="caption" defaultValue={r?.caption ?? ""} rows={2} placeholder="One or two lines shown under the player" />
      </div>
      <div className="field">
        <label>Posted on</label>
        <input name="posted_on" type="date" defaultValue={r?.posted_on ?? ""} />
      </div>
      <div className="field">
        <label>Order <em>lower plays first</em></label>
        <input name="sort_order" type="number" defaultValue={r?.sort_order ?? 0} />
      </div>
      <label className="check span2" style={{ margin: 0, alignSelf: "end" }}>
        <input type="checkbox" name="hidden" defaultChecked={r?.hidden} />
        <span>Hidden from the site</span>
      </label>
    </div>
  );
}

function Tv({ reels, live, k, ig }: { reels: Reel[]; live: LiveState; k: string; ig: IgStatus }) {
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>88RisersTV</h1>
          <p className="muted">
            Paste reel links from @{SITE.instagramHandle}. The first reel (lowest order number, then newest) is the
            featured broadcast on <Link href="/tv" target="_blank">/tv</Link>.
          </p>
        </div>
      </div>
      <div className="panel">
        <h2 className="panel-title">
          Live feed{" "}
          {live.onAir ? <span className="pill">On air now</span> : <span className="pill dim">Playing 88Risers FM</span>}
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Paste the stream link once you&apos;ve set one up (YouTube Live, a YouTube channel&apos;s <code>/channel/UC…/live</code> link,
          Twitch, Kick or an .m3u8). On <b>Auto</b>, /tv shows the feed from 30 minutes before a supermatch closes until it&apos;s
          settled (up to 4 hours), and all day on tournament days. The rest of the time it plays the radio.
          {live.event ? (
            <>
              {" "}
              <b>Happening now: {live.event.title}</b>
              {live.url ? "" : " (no stream link yet, so the radio is showing a 'live feed coming soon' banner)"}.
            </>
          ) : null}
        </p>
        <form action={saveLiveFeed} className="form-grid">
          <input type="hidden" name="key" value={k} />
          <div className="field span4">
            <label>Stream link</label>
            <input name="url" type="url" defaultValue={live.url ?? ""} placeholder="https://www.youtube.com/@88risers (your channel) or a youtube.com/live/… link" />
          </div>
          <div className="field span2">
            <label>Title (optional)</label>
            <input name="title" defaultValue={live.title ?? ""} placeholder="Supermatch night, live from Rhodes" />
          </div>
          <div className="field span2">
            <label>When to show it</label>
            <select name="mode" defaultValue={live.mode}>
              <option value="auto">Auto: supermatches &amp; tournaments</option>
              <option value="on">Always on air</option>
              <option value="off">Off (radio only)</option>
            </select>
          </div>
          <div className="span4">
            <button className="btn btn-primary btn-sm">Save live feed</button>
          </div>
        </form>
      </div>
      <IgPanel ig={ig} k={k} />
      <div className="panel">
        <h2 className="panel-title">Add a reel</h2>
        <form action={saveReel}>
          <input type="hidden" name="key" value={k} />
          <ReelFields />
          <button className="btn btn-primary btn-sm">Add to 88RisersTV</button>
        </form>
      </div>
      <div className="admin-rows">
        {reels.map((r, i) => (
          <details key={r.id} className="admin-row">
            <summary>
              <span className="rid">CH {String(i + 1).padStart(2, "0")}</span>
              <b>{r.title}</b>
              <span className="muted tech">{r.posted_on ? fmtShortDate(new Date(r.posted_on)) : "no date"} · order {r.sort_order}</span>
              {r.hidden ? <span className="pill dim">Hidden</span> : null}
            </summary>
            <form action={saveReel}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="reel_id" value={r.id} />
              <ReelFields r={r} />
              <div className="btn-row">
                <button className="btn btn-primary btn-sm">Save reel</button>
                <a className="btn btn-sm btn-ghost" href={r.url} target="_blank" rel="noreferrer">
                  Open on Instagram ↗
                </a>
              </div>
            </form>
            <form action={deleteReel} style={{ marginTop: 12 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="reel_id" value={r.id} />
              <ConfirmButton message={`Remove "${r.title}" from 88RisersTV?`} className="btn btn-sm btn-ghost danger">
                Remove reel
              </ConfirmButton>
            </form>
          </details>
        ))}
        {reels.length === 0 ? <div className="panel empty">No reels yet. Paste the first one above.</div> : null}
      </div>
    </>
  );
}

async function Shop({ interest, k }: { interest: ShopInterest[]; k: string }) {
  const name = (id: string) => PRODUCTS.find((p) => p.id === id)?.name ?? id;
  const counts = PRODUCTS.map((p) => ({ p, n: interest.filter((r) => r.product === p.id).length }));
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Shop interest</h1>
          <p className="muted">
            People who registered interest on <Link href="/shop" target="_blank">/shop</Link>. Each one is also emailed
            when email is set up below.
          </p>
        </div>
      </div>
      <MailPanel k={k} />
      {await guarded("Orders", () => ShopOrders({ k }))}
      {await guarded("Affiliates", () => Affiliates({ k }))}
      <h2 className="panel-title" style={{ marginTop: 28 }}>Registered interest</h2>
      <div className="panel interest-counts">
        {counts.map(({ p, n }) => (
          <div key={p.id}>
            <b>{n}</b>
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <div className="admin-rows">
        {interest.map((r) => (
          <div key={r.id} className={`admin-row interest-row${r.done ? " is-done" : ""}`}>
            <div className="interest-main">
              <b>{r.name}</b>
              <span className="pill">{name(r.product)}</span>
              {r.emailed ? null : <span className="pill dim">Not emailed</span>}
              <span className="muted tech">{fmtWhen(new Date(r.created_at))}</span>
            </div>
            <div className="interest-main">
              <a href={`tel:${r.phone}`}>{prettyPhone(r.phone)}</a>
              <a className="btn btn-sm btn-ghost" href={`sms:${r.phone}`}>Text</a>
              {r.notes ? <span className="muted">“{r.notes}”</span> : null}
            </div>
            <div className="btn-row">
              <form action={setInterestDone}>
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="interest_id" value={r.id} />
                {r.done ? null : <input type="hidden" name="done" value="on" />}
                <button className="btn btn-sm btn-ghost">{r.done ? "Mark as new" : "Mark contacted"}</button>
              </form>
              <form action={deleteInterest}>
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="interest_id" value={r.id} />
                <ConfirmButton message={`Remove ${r.name}'s interest in the ${name(r.product)}?`} className="btn btn-sm btn-ghost danger">
                  Remove
                </ConfirmButton>
              </form>
            </div>
          </div>
        ))}
        {interest.length === 0 ? <div className="panel empty">No one has registered interest yet.</div> : null}
      </div>
    </>
  );
}

function MailPanel({ k }: { k: string }) {
  const st = mailStatus();
  const ok = Boolean(st.user && st.hasPassword);
  return (
    <div className="panel mail-panel">
      <h2 className="panel-title">Email notifications</h2>
      <ul>
        <li>
          <span>Send from</span>
          <b className={st.user ? "" : "red"}>{st.user ?? "GMAIL_USER not set"}</b>
        </li>
        <li>
          <span>App password</span>
          <b className={st.hasPassword ? (st.passwordLength === 16 ? "" : "red") : "red"}>
            {st.hasPassword
              ? st.passwordLength === 16
                ? "Set (16 characters)"
                : `Set, but ${st.passwordLength} characters (app passwords are 16)`
              : "GMAIL_APP_PASSWORD not set"}
          </b>
        </li>
        <li>
          <span>Send to</span>
          <b>{st.to}</b>
          <em>change with MAIL_TO</em>
        </li>
      </ul>
      <form action={sendTestEmail}>
        <input type="hidden" name="key" value={k} />
        <button className="btn btn-sm" disabled={!ok}>
          Send test email
        </button>
      </form>
    </div>
  );
}

function Coins({
  sms,
  accts,
  redeems,
  pullers,
  backers,
  giveaway,
  k,
}: {
  sms: Supermatch[];
  accts: AdminAccount[];
  redeems: AdminRedemption[];
  pullers: Puller[];
  backers: Backer[];
  giveaway: Giveaway;
  k: string;
}) {
  const nameOf = (id: number | null) => pullers.find((p) => p.id === id)?.name ?? (id ? `#${id}` : "");
  const SmFields = ({ m }: { m?: Supermatch }) => (
    <div className="form-grid">
      <div className="field span2">
        <label>Title</label>
        <input name="title" type="text" defaultValue={m?.title ?? ""} required placeholder="December Supermatch" />
      </div>
      <div className="field">
        <label>Puller A</label>
        <select name="a_id" defaultValue={m?.a_id ?? ""} required>
          <option value="">Choose…</option>
          {pullers.map((p) => (
            <option key={p.id} value={p.id}>
              {formatId(p.id)} {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Puller B</label>
        <select name="b_id" defaultValue={m?.b_id ?? ""} required>
          <option value="">Choose…</option>
          {pullers.map((p) => (
            <option key={p.id} value={p.id}>
              {formatId(p.id)} {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Voting closes <em>Sydney time</em></label>
        <input name="closes_at" type="datetime-local" defaultValue={m && !m.date_tbd ? toSydneyInput(new Date(m.closes_at)) : ""} />
        <label className="check" style={{ marginTop: 6 }}>
          <input type="checkbox" name="date_tbd" defaultChecked={!!m?.date_tbd} />
          <span>Date TBD (keep picks open, no closing time shown)</span>
        </label>
      </div>
      <div className="field">
        <label>Arm</label>
        <select name="arm" defaultValue={m?.arm ?? "right"}>
          <option value="right">Right arm</option>
          <option value="left">Left arm</option>
        </select>
      </div>
      <div className="field">
        <label>Coins for a correct pick</label>
        <input name="reward" type="number" min={0} defaultValue={m?.reward ?? 88} />
      </div>
      <div className="field span4">
        <label>Blurb</label>
        <textarea name="blurb" rows={2} defaultValue={m?.blurb ?? ""} />
      </div>
    </div>
  );
  const entries = STORE.filter((i) => i.kind === "entry");
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Coins &amp; supermatches</h1>
          <p className="muted">
            88Risers coins are free play money. Settle a supermatch after the result to pay everyone who picked right
            (reward + their share of the stake pool at the final odds). Public pages: <Link href="/supermatch" target="_blank">/supermatch</Link>,{" "}
            <Link href="/rewards" target="_blank">/rewards</Link>, <Link href="/play" target="_blank">/play</Link>.
          </p>
        </div>
      </div>

      <div className="panel">
        <h2 className="panel-title">New supermatch</h2>
        <form action={saveSupermatch}>
          <input type="hidden" name="key" value={k} />
          <SmFields />
          <button className="btn btn-primary btn-sm">Create supermatch</button>
        </form>
      </div>
      <div className="admin-rows">
        {sms.map((m) => (
          <details key={m.id} className="admin-row" open={!m.settled_at}>
            <summary>
              <b>
                {m.title} · {m.arm === "left" ? "Left arm" : "Right arm"}
              </b>
              <span className="muted tech">
                {nameOf(m.a_id)} {m.a_votes} · {m.b_votes} {nameOf(m.b_id)} · {m.pot} staked · odds{" "}
                {fmtOdds(oddsOf({ a: m.a_pot, b: m.b_pot }).a)} / {fmtOdds(oddsOf({ a: m.a_pot, b: m.b_pot }).b)}
              </span>
              {m.settled_at ? <span className="pill">Won by {nameOf(m.winner_id)}</span> : <span className="pill">Open</span>}
            </summary>
            <Backers m={m} rows={backers.filter((r) => r.match_id === m.id)} nameOf={nameOf} />
            {!m.settled_at ? (
              <>
                <form action={saveSupermatch}>
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="sm_id" value={m.id} />
                  <SmFields m={m} />
                  <button className="btn btn-sm">Save changes</button>
                </form>
                <form action={settleSupermatch} className="btn-row" style={{ marginTop: 16 }}>
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="sm_id" value={m.id} />
                  <select name="winner_id" required defaultValue="">
                    <option value="">Who won?</option>
                    <option value={m.a_id}>{nameOf(m.a_id)}</option>
                    <option value={m.b_id}>{nameOf(m.b_id)}</option>
                  </select>
                  <ConfirmButton message="Record this result and pay out coins? This can't be undone." className="btn btn-sm btn-primary">
                    Settle &amp; pay out
                  </ConfirmButton>
                </form>
                <form action={deleteSupermatch} style={{ marginTop: 12 }}>
                  <input type="hidden" name="key" value={k} />
                  <input type="hidden" name="sm_id" value={m.id} />
                  <ConfirmButton message={`Delete "${m.title}"? Stakes are refunded.`} className="btn btn-sm btn-ghost danger">
                    Cancel supermatch
                  </ConfirmButton>
                </form>
              </>
            ) : null}
          </details>
        ))}
      </div>

      <div className="panel">
        <h2 className="panel-title">Giveaway draws</h2>
        <form action={setGiveawayDate} className="btn-row" style={{ marginBottom: 16 }}>
          <input type="hidden" name="key" value={k} />
          <label className="muted" htmlFor="draw_at">
            End of Year Giveaway draw <em>(Sydney time, shown as a countdown on the homepage and /rewards)</em>
          </label>
          <input id="draw_at" name="draw_at" type="datetime-local" defaultValue={toSydneyInput(new Date(giveaway.drawAt))} required />
          <button className="btn btn-sm">Save date</button>
        </form>
        {entries.map((i) => {
          const open = redeems.filter((r) => r.item === i.id && !r.fulfilled).length;
          const winners = redeems.filter((r) => r.item === i.id && r.won);
          return (
            <form key={i.id} action={drawGiveaway} className="btn-row">
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="item" value={i.id} />
              <b>{i.name}</b>
              <span className="muted tech">{open} open entries</span>
              <ConfirmButton message={`Draw a winner from ${open} entries? This closes the round.`} className="btn btn-sm btn-primary">
                Draw winner
              </ConfirmButton>
              {winners.length ? <span className="muted">Past winners: {winners.map((w) => w.display_name).join(", ")}</span> : null}
            </form>
          );
        })}
      </div>

      <div className="panel">
        <h2 className="panel-title">Reward codes</h2>
        {redeems.length ? (
          <div className="admin-rows">
            {redeems.map((r) => (
              <div key={r.id} className={`admin-row interest-row${r.fulfilled ? " is-done" : ""}`}>
                <div className="interest-main">
                  <b>{r.code}</b>
                  <span>{itemById(r.item)?.name ?? r.item}</span>
                  <span className="muted">
                    {r.display_name} (@{r.handle})
                  </span>
                  {r.won ? <span className="pill">Winner</span> : null}
                  <form action={setRedemptionUsed}>
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="redemption_id" value={r.id} />
                    {r.fulfilled ? null : <input type="hidden" name="used" value="on" />}
                    <button className="btn btn-sm btn-ghost">{r.fulfilled ? "Mark unused" : "Mark used"}</button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No perks or entries redeemed yet.</p>
        )}
      </div>

      <div className="panel">
        <h2 className="panel-title">Accounts ({accts.length})</h2>
        <div className="admin-rows">
          {accts.map((a) => (
            <details key={a.id} className="admin-row">
              <summary>
                <b>{a.display_name}</b>
                <span className="muted tech">
                  @{a.handle}
                  {a.former ? ` (formerly ${a.former})` : ""} · {a.coins} coins · {a.picks} {a.picks === 1 ? "pick" : "picks"}
                  {a.best ? ` · best ${a.best}` : ""}
                </span>
              </summary>
              <form action={grantCoins} className="btn-row">
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="account_id" value={a.id} />
                <input name="amount" type="number" placeholder="+50 or -20" style={{ width: 120 }} />
                <input name="reason" type="text" placeholder="Reason (shown to them)" />
                <button className="btn btn-sm">Adjust coins</button>
              </form>
              <form action={makeResetLink} className="btn-row" style={{ marginTop: 10 }}>
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="account_id" value={a.id} />
                <button className="btn btn-sm">Make password reset link</button>
                <span className="muted" style={{ fontSize: 13 }}>They choose their own password.</span>
              </form>
              <form action={resetAccountPassword} className="btn-row" style={{ marginTop: 10 }}>
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="account_id" value={a.id} />
                <input name="password" type="text" placeholder="New password (8+ chars)" minLength={8} />
                <button className="btn btn-sm btn-ghost">Reset password</button>
              </form>
            </details>
          ))}
          {accts.length === 0 ? <div className="panel empty">No accounts yet.</div> : null}
        </div>
      </div>
    </>
  );
}

/** Who backed whom on one supermatch, with what each stake pays (or paid). */
function Backers({ m, rows, nameOf }: { m: Supermatch; rows: Backer[]; nameOf: (id: number | null) => string }) {
  if (!rows.length) return <p className="muted" style={{ marginTop: 12 }}>No picks yet.</p>;
  const pools = { a: m.a_pot, b: m.b_pot };
  const odds = oddsOf(pools);
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="sm-backers">
        <thead>
          <tr>
            <th>Member</th>
            <th>Backed</th>
            <th className="num">Stake</th>
            <th className="num">Odds</th>
            <th className="num">Stake × odds</th>
            <th className="num">Bonus</th>
            <th className="num">{m.settled_at ? "Total paid" : "Total if right"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const side = r.pick_id === m.a_id ? "a" : "b";
            const lost = m.winner_id != null && r.pick_id !== m.winner_id;
            const at = r.odds ?? odds[side];
            const ret = payoutAt(r.stake, at);
            return (
              <tr key={r.handle}>
                <td>
                  {r.display_name} <span className="muted">@{r.handle}</span>
                </td>
                <td>
                  {nameOf(r.pick_id)}
                </td>
                <td className="num">{r.stake}</td>
                <td className="num">{r.stake ? fmtOdds(at) : "—"}</td>
                <td className="num">{r.stake && !lost ? ret : "—"}</td>
                <td className="num">{lost ? "—" : m.reward}</td>
                <td className="num">
                  <b>{lost ? 0 : ret + m.reward}</b>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Chalk: meet-day check-in, podiums, settings and the season table. */
async function ChalkTab({ accts, k }: { accts: AdminAccount[]; k: string }) {
  const season = currentSeason();
  const [settings, meets, board] = await Promise.all([chalkSettings(), listMeets(12), chalkboard(season, 10)]);
  const attendees = await Promise.all(meets.map((m) => meetAttendees(m.id)));
  const today = sydneyToday();
  const todayIdx = meets.findIndex((m) => m.day === today);
  const todays = todayIdx >= 0 ? meets[todayIdx] : null;
  const fmtDay = (d: string) =>
    new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const AccountSelect = ({ name, value, options, placeholder }: { name: string; value?: number | null; options: { id: number; display_name: string; handle: string }[]; placeholder: string }) => (
    <select name={name} defaultValue={value ?? ""}>
      <option value="">{placeholder}</option>
      {options.map((a) => (
        <option key={a.id} value={a.id}>
          {a.display_name} (@{a.handle})
        </option>
      ))}
    </select>
  );

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Chalk · {season} season</h1>
          <p className="muted">
            Members earn Chalk: +{CHALK.checkin} for checking in at a meet, +{CHALK.invite} when someone they invited comes to
            their first meet, {CHALK.podium.join("/")} for a tournament podium, and +{CHALK.supermatch} for pulling in a supermatch (+
            {CHALK.supermatch + CHALK.supermatchWin} for winning it; link the Riser to their account in Pullers). {settings.target} Chalk completes the Lift.
            Public page: <Link href="/chalk" target="_blank">/chalk</Link>.
          </p>
        </div>
      </div>

      <div className="panel chalk-today">
        <h2 className="panel-title">Today · {fmtDay(today)}</h2>
        {todays ? (
          <>
            <div className="chalk-code">
              <span>Check-in code</span>
              <b>{todays.code}</b>
              <small>{todays.open ? "Open: members enter this at 88risers.com/chalk" : "Closed"}</small>
            </div>
            <p className="muted">
              {todays.attendees} checked in{todays.is_tournament ? " · Tournament" : ""}:{" "}
              {attendees[todayIdx].map((a) => a.display_name).join(", ") || "nobody yet"}
            </p>
            <div className="btn-row">
              <form action={setCheckinOpen}>
                <input type="hidden" name="key" value={k} />
                <input type="hidden" name="meet_id" value={todays.id} />
                <input type="hidden" name="open" value={todays.open ? "0" : "1"} />
                <button className="btn btn-sm">{todays.open ? "Close check-in" : "Reopen check-in"}</button>
              </form>
            </div>
          </>
        ) : (
          <form action={openCheckin} className="btn-row">
            <input type="hidden" name="key" value={k} />
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" name="is_tournament" />
              <span>Today is a tournament</span>
            </label>
            <button className="btn btn-primary">Open check-in for today</button>
          </form>
        )}
      </div>

      <div className="admin-rows">
        {meets.map((m, i) => (
          <details key={m.id} className="admin-row" open={m.day === today}>
            <summary>
              <span className="rid">{fmtDay(m.day)}</span>
              <b>{m.is_tournament ? "Tournament" : "Meet"}</b>
              <span className="muted tech">
                {m.attendees} checked in · code {m.code}
              </span>
              {m.open ? <span className="pill">Open</span> : null}
            </summary>
            <p className="muted">{attendees[i].map((a) => a.display_name).join(", ") || "Nobody checked in."}</p>
            <form action={addAttendee} className="btn-row" style={{ marginTop: 10 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="meet_id" value={m.id} />
              <AccountSelect name="account_id" options={accts.filter((a) => !attendees[i].some((x) => x.id === a.id))} placeholder="Add a member who was there…" />
              <button className="btn btn-sm">Check them in</button>
            </form>
            <form action={setPodium} className="btn-row" style={{ marginTop: 10 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="meet_id" value={m.id} />
              <AccountSelect name="first_id" value={m.first_id} options={attendees[i]} placeholder={`1st (+${CHALK.podium[0]})`} />
              <AccountSelect name="second_id" value={m.second_id} options={attendees[i]} placeholder={`2nd (+${CHALK.podium[1]})`} />
              <AccountSelect name="third_id" value={m.third_id} options={attendees[i]} placeholder={`3rd (+${CHALK.podium[2]})`} />
              <button className="btn btn-sm btn-primary">Save podium</button>
            </form>
            <form action={setMeetTournament} style={{ marginTop: 10 }}>
              <input type="hidden" name="key" value={k} />
              <input type="hidden" name="meet_id" value={m.id} />
              <button className="btn btn-sm btn-ghost">{m.is_tournament ? "Mark as a regular meet" : "Mark as a tournament"}</button>
            </form>
          </details>
        ))}
        {meets.length === 0 ? <div className="panel empty">No meets yet. Open check-in on meet day.</div> : null}
      </div>

      <div className="panel">
        <h2 className="panel-title">The Chalkboard · top 10</h2>
        <ol className="coin-leaders">
          {board.map((r, i) => (
            <li key={r.handle ?? `riser-${r.riser_id}`}>
              <span className="cl-rank">{i + 1}</span>
              <span className="cl-name">
                {r.display_name}{" "}
                <span className="muted">{r.handle ? `@${r.handle}` : `Riser #${String(r.riser_id).padStart(3, "0")} (no account linked)`}</span>
              </span>
              <b>
                {r.chalk}
                {r.chalk >= settings.target ? " ✓" : ""}
              </b>
            </li>
          ))}
          {board.length === 0 ? <li className="muted">No Chalk yet this season.</li> : null}
        </ol>
        <form action={adjustChalk} className="btn-row" style={{ marginTop: 14 }}>
          <input type="hidden" name="key" value={k} />
          <AccountSelect name="account_id" options={accts} placeholder="Adjust a member's Chalk…" />
          <input name="amount" type="number" placeholder="+/- amount" style={{ width: 120 }} />
          <input name="reason" type="text" placeholder="Reason (shown to them)" />
          <button className="btn btn-sm">Apply</button>
        </form>
      </div>

      <div className="panel">
        <h2 className="panel-title">Settings</h2>
        <form action={saveChalkConfig}>
          <input type="hidden" name="key" value={k} />
          <div className="form-grid">
            <div className="field">
              <label>Lift target <em>Chalk to complete it</em></label>
              <input name="target" type="number" min={1} max={500} defaultValue={settings.target} required />
            </div>
            <div className="field span2">
              <label>Lift prize <em>everyone who completes the Lift</em></label>
              <input name="lift_prize" type="text" defaultValue={settings.liftPrize} />
            </div>
            <div className="field span4">
              <label>Top Riser prize <em>top of the Chalkboard on {seasonEndLabel(season)}</em></label>
              <input name="top_prize" type="text" defaultValue={settings.topPrize} />
            </div>
          </div>
          <button className="btn btn-sm btn-primary">Save settings</button>
        </form>
      </div>
    </>
  );
}

/** The pioneer study: every member's training log, with combined downloads (named or anonymised). */
async function TrainingLogs({ base, who }: { base: string; who: string | null }) {
  const [authors, rows] = await Promise.all([logAuthors(), who ? logRows(who) : Promise.resolve([])]);
  const total = authors.reduce((n, a) => n + a.entries, 0);
  const fmt = (d: string) => new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return (
    <section className="panel">
      <h2>Training logs · pioneer study</h2>
      <p className="muted">
        {authors.length} {authors.length === 1 ? "member" : "members"} logging, {total} entries. Members are told organisers can read their logs for
        the study and that anything shared publicly is anonymised.
      </p>
      <div className="btn-row" style={{ margin: "12px 0 18px" }}>
        <a className="btn btn-sm" href={`${base}/logs-export?format=txt`}>
          All logs (.txt)
        </a>
        <a className="btn btn-sm" href={`${base}/logs-export?format=csv`}>
          All logs (.csv)
        </a>
        <a className="btn btn-sm btn-ghost" href={`${base}/logs-export?format=txt&anon=1`}>
          Anonymised (.txt)
        </a>
        <a className="btn btn-sm btn-ghost" href={`${base}/logs-export?format=csv&anon=1`}>
          Anonymised (.csv)
        </a>
      </div>
      {authors.length === 0 ? (
        <p className="muted">No one has logged yet.</p>
      ) : (
        <table className="sm-backers">
          <thead>
            <tr>
              <th>Member</th>
              <th>Entries</th>
              <th>Days</th>
              <th>From</th>
              <th>To</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {authors.map((a) => (
              <tr key={a.account_id} aria-current={who === a.handle ? "true" : undefined}>
                <td>
                  <b>{a.display_name}</b> <span className="muted">@{a.handle}</span>
                </td>
                <td>{a.entries}</td>
                <td>{a.days}</td>
                <td>{fmt(a.first)}</td>
                <td>{fmt(a.last)}</td>
                <td>
                  <Link href={`${base}?tab=logs&who=${encodeURIComponent(a.handle)}`}>Read →</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {who ? (
        <div style={{ marginTop: 22 }}>
          <h3>
            @{who} · {rows.length} entries{" "}
            <Link className="muted" href={`${base}?tab=logs`}>
              (close)
            </Link>
          </h3>
          <ol className="log-list" style={{ marginTop: 10 }}>
            {rows.map((r, i) => (
              <li key={i} className="panel log-entry">
                <header>
                  <b>{fmt(r.day)}</b>
                </header>
                <p className="log-body">{r.body}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

/** Instagram connection: lets our own reels play as real video on /tv instead of Instagram's embed. */
function IgPanel({ ig, k }: { ig: IgStatus; k: string }) {
  const day = (t: number | null) => (t ? new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric" }).format(new Date(t)) : "–");
  return (
    <div className="panel">
      <h2 className="panel-title">
        Play reels directly{" "}
        {ig.connected ? <span className="pill">Connected · @{ig.username}</span> : <span className="pill dim">Not connected</span>}
      </h2>
      {ig.connected ? (
        <p className="muted" style={{ marginTop: 0 }}>
          Reels from @{ig.username} play straight on /tv (no Instagram click-through). The connection renews itself every week; it&apos;s good
          until about <b>{day(ig.expiresAt)}</b> and keeps extending while people visit the site. Reels from other accounts still use
          Instagram&apos;s embed.
          {ig.lastError ? (
            <>
              {" "}
              <b className="red">Last problem: {ig.lastError}</b> If this keeps happening, paste a fresh token below.
            </>
          ) : null}
        </p>
      ) : (
        <ol className="muted" style={{ marginTop: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
          <li>
            In the Instagram app: <b>Settings → Account type and tools → Switch to professional account</b> (Creator or Business, free).
          </li>
          <li>
            On <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com/apps</a>:{" "}
            <b>Create app</b> → use case <b>Manage messaging &amp; content on Instagram</b> → Business → create.
          </li>
          <li>
            In the app: <b>Instagram → API setup with Instagram login → Generate access tokens → Add account</b>, log in as the club account,
            then <b>Generate token</b> and copy it.
          </li>
          <li>Paste it here and press Connect.</li>
        </ol>
      )}
      <form action={saveIgToken} className="btn-row" style={{ marginTop: 10 }}>
        <input type="hidden" name="key" value={k} />
        <input name="token" type="password" autoComplete="off" placeholder={ig.connected ? "Paste a new token to replace it" : "Paste the access token"} style={{ flex: 1, minWidth: 220 }} />
        <button className="btn btn-primary btn-sm">{ig.connected ? "Replace" : "Connect"}</button>
      </form>
      {ig.connected ? (
        <form action={disconnectIg} style={{ marginTop: 10 }}>
          <input type="hidden" name="key" value={k} />
          <ConfirmButton message="Disconnect Instagram? Reels go back to Instagram's embed." className="btn btn-sm btn-ghost danger">
            Disconnect
          </ConfirmButton>
        </form>
      ) : null}
    </div>
  );
}

/* ─────────── Rhodes Open ─────────── */

async function RhodesOpen({ k, base }: { k: string; base: string }) {
  const entries = await openEntries();
  const counts = bracketCounts(entries);
  const paid = entries.filter((e) => !openOwing(e)).length;
  const takenCents = entries.reduce((n, e) => n + e.paid_cents, 0);
  return (
    <>
      <div className="panel">
        <h2 className="panel-title">
          {OPEN.title}{" "}
          <small>
            {entries.length} ENTRIES · {OPEN.payOnline ? "" : "ONLINE PAYMENT OFF · "}
            {paid} PAID · ${(takenCents / 100).toFixed(0)} TAKEN
          </small>
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Public page: <Link href="/rhodes-open" target="_blank">/rhodes-open ↗</Link> (marked as a preliminary draft). Download:{" "}
          <a href={`${base}/open-export`}>CSV</a>
        </p>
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
      {entries.length === 0 ? (
        <div className="panel empty">
          <b>No entries yet</b>
          Share 88risers.com/rhodes-open to start collecting them.
        </div>
      ) : (
        <div className="panel" style={{ overflowX: "auto" }}>
          <table className="sm-backers">
            <thead>
              <tr>
                <th>Name</th>
                <th>Arm</th>
                <th>Class</th>
                <th>Paid</th>
                <th>Mobile</th>
                <th>Riser</th>
                <th>Contact</th>
                <th>Notes</th>
                <th>Entered</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    <b>{e.name}</b>
                  </td>
                  <td>{ARMS_LABEL[e.arms]}</td>
                  <td>{classLabel(e.weight_class)}</td>
                  <td>
                    <form action={setOpenPaid} className="coin-paid">
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="id" value={e.id} />
                      <input type="hidden" name="paid" value={openOwing(e) ? "1" : "0"} />
                      {!openOwing(e) ? (
                        <button className="pill paid-pill" title="Click to undo">${(e.paid_cents / 100).toFixed(0)} paid ✓</button>
                      ) : (
                        <>
                          <span className="pill red">${openOwing(e)} owing</span>
                          <button className="btn btn-sm btn-ghost" title={`Mark the $${openFee(e.arms)} as received (cash or transfer)`}>Mark paid</button>
                          {OPEN.payOnline ? (
                            <a href={openPayPath(e)} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost" title="Text this link to them so they can pay online">
                              Pay link
                            </a>
                          ) : null}
                        </>
                      )}
                    </form>
                  </td>
                  <td>
                    <a href={`tel:${e.phone}`}>{prettyPhone(e.phone)}</a>
                  </td>
                  <td>{e.riser_id ? <Link href={`/pullers/${e.riser_id}`}>{formatId(e.riser_id)}</Link> : "—"}</td>
                  <td>
                    {e.instagram ? (
                      <a href={`https://www.instagram.com/${e.instagram}/`} target="_blank" rel="noreferrer">
                        @{e.instagram}
                      </a>
                    ) : null}
                    {e.instagram && e.email ? <br /> : null}
                    {e.email ? <a href={`mailto:${e.email}`}>{e.email}</a> : null}
                  </td>
                  <td className="muted" style={{ maxWidth: 260 }}>
                    {e.notes}
                  </td>
                  <td className="muted">{fmtWhen(new Date(e.created_at))}</td>
                  <td>
                    <form action={deleteOpenEntry}>
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="id" value={e.id} />
                      <ConfirmButton message={`Remove ${e.name}'s Rhodes Open entry?`}>Remove</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ─────────── 88 Moments ─────────── */

type MomentOrder = {
  id: number; name: string; phone: string; email: string | null; instagram: string | null; event: string; moment: string;
  items: string[]; shirt_size: string | null; total: number; riser_id: number | null; delivery: string; notes: string | null; status: string; created_at: Date;
};
const MO_STATUS: Record<string, string> = { new: "Awaiting deposit", deposit: "Deposit paid", preview: "Preview sent", paid: "Paid in full", delivered: "Delivered" };

async function signedWaiverPhones() {
  const db = await getDb();
  const rows = await db.query<{ phone: string }>(`SELECT DISTINCT phone FROM waivers`);
  return new Set(rows.map((r) => r.phone));
}

/** Signed liability waivers, newest first, with the drawn signature. */
async function Waivers({ q, base }: { q: string; base: string }) {
  const db = await getDb();
  const like = `%${q.trim()}%`;
  const rows = await db.query<{
    id: number; version: string; name: string; phone: string; dob: string; emergency_name: string; emergency_phone: string;
    medical: string | null; guardian_name: string | null; signature: string; signed_at: Date;
  }>(
    `SELECT id, version, name, phone, to_char(dob, 'YYYY-MM-DD') AS dob, emergency_name, emergency_phone, medical, guardian_name, signature, signed_at
     FROM waivers WHERE $1 = '%%' OR name ILIKE $1 OR phone ILIKE $1 ORDER BY signed_at DESC LIMIT 300`,
    [like],
  );
  const age = (dob: string) => ageOn(dob);
  return (
    <>
      <div className="panel">
        <h2 className="panel-title">
          Waivers <small>{rows.length} SIGNED{q ? ` · “${q}”` : ""}</small>
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          People sign at <Link href="/waiver" target="_blank">/waiver ↗</Link>. At the table, open{" "}
          <Link href="/waiver/qr" target="_blank">/waiver/qr ↗</Link> on your phone or print it, and let them scan. Under-18s are
          signed by a parent or guardian.
        </p>
        <form method="get" action={base} style={{ display: "flex", gap: 8 }}>
          <input type="hidden" name="tab" value="waivers" />
          <input name="q" className="input" placeholder="Search name or phone" defaultValue={q} style={{ maxWidth: 260 }} />
          <button className="btn btn-sm btn-ghost">Search</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <div className="panel empty">
          <b>No waivers yet</b>
          Show the QR code at the next meet.
        </div>
      ) : (
        <div className="panel" style={{ overflowX: "auto" }}>
          <table className="sm-backers">
            <thead>
              <tr>
                <th>Name</th>
                <th>Age</th>
                <th>Emergency contact</th>
                <th>Medical</th>
                <th>Signature</th>
                <th>Signed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id}>
                  <td>
                    <b>{w.name}</b>
                    <br />
                    <a href={`tel:${w.phone}`}>{prettyPhone(w.phone)}</a>
                    {w.guardian_name ? (
                      <>
                        <br />
                        <span className="pill gold-pill">Guardian: {w.guardian_name}</span>
                      </>
                    ) : null}
                  </td>
                  <td>{age(w.dob)}</td>
                  <td>
                    {w.emergency_name}
                    <br />
                    <a href={`tel:${w.emergency_phone}`}>{prettyPhone(w.emergency_phone)}</a>
                  </td>
                  <td style={{ maxWidth: 220 }}>{w.medical ?? <span className="muted">—</span>}</td>
                  <td>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={w.signature} alt={`Signature of ${w.name}`} style={{ width: 160, height: "auto", background: "#fff", borderRadius: 6 }} />
                  </td>
                  <td>
                    {fmtWhen(new Date(w.signed_at))}
                    <br />
                    <span className="muted">v{w.version}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

async function Moments({ k }: { k: string }) {
  const db = await getDb();
  const orders = await db.query<MomentOrder>(`SELECT * FROM moment_orders ORDER BY created_at DESC`);
  const open = orders.filter((o) => o.status !== "delivered");
  const itemName = (id: string) => MOMENT_ITEMS.find((i) => i.id === id)?.name ?? id;
  return (
    <>
      <div className="panel">
        <h2 className="panel-title">
          88 Moments <small>{orders.length} ORDERS · ${open.reduce((n, o) => n + o.total, 0)} OPEN</small>
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Public page: <Link href="/moments" target="_blank">/moments ↗</Link>. Risers book before a comp and pay a $30
          non-refundable deposit through PayPal (it shows as &ldquo;88 Moments deposit, booking #&rdquo;). Mark it here when it
          arrives, then collect the balance once they approve the preview.
        </p>
      </div>
      {orders.length === 0 ? (
        <div className="panel empty">
          <b>No orders yet</b>
          Share 88risers.com/moments after your next event.
        </div>
      ) : (
        <div className="panel" style={{ overflowX: "auto" }}>
          <table className="sm-backers">
            <thead>
              <tr>
                <th>Name</th>
                <th>Event · how to find them</th>
                <th>Pieces</th>
                <th className="num">Total</th>
                <th>Contact</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <span className="muted">#{o.id}</span> <b>{o.name}</b>
                    {o.riser_id ? (
                      <>
                        {" "}
                        <Link href={`/pullers/${o.riser_id}`}>{formatId(o.riser_id)}</Link>
                      </>
                    ) : (
                      <span className="muted"> (registered, no ID yet)</span>
                    )}
                    <br />
                    <span className="muted">{fmtWhen(new Date(o.created_at))}</span>
                  </td>
                  <td style={{ maxWidth: 280 }}>
                    <b>{o.event}</b>
                    <br />
                    <span className="muted">{o.moment}</span>
                    {o.notes ? (
                      <>
                        <br />
                        <i className="muted">{o.notes}</i>
                      </>
                    ) : null}
                  </td>
                  <td>
                    {o.items.map(itemName).join(", ")}
                    {o.shirt_size ? ` (shirt ${o.shirt_size})` : ""}
                    <br />
                    <span className="muted">{o.delivery === "post" ? "Post" : "Pick up at a meet"}</span>
                  </td>
                  <td className="num">
                    ${o.total}
                    <br />
                    <span className="muted">balance ${Math.max(0, o.total - 30)}</span>
                  </td>
                  <td>
                    <a href={`tel:${o.phone}`}>{prettyPhone(o.phone)}</a>
                    {o.email ? (
                      <>
                        <br />
                        <a href={`mailto:${o.email}`}>{o.email}</a>
                      </>
                    ) : null}
                    {o.instagram ? (
                      <>
                        <br />
                        <a href={`https://www.instagram.com/${o.instagram}/`} target="_blank" rel="noreferrer">
                          @{o.instagram}
                        </a>
                      </>
                    ) : null}
                  </td>
                  <td>
                    <form action={setMomentStatus} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="id" value={o.id} />
                      <select name="status" defaultValue={o.status} className="input" style={{ minHeight: 0, padding: "6px 8px" }}>
                        {Object.entries(MO_STATUS).map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                        <option value="delete">Remove order</option>
                      </select>
                      <button className="btn btn-sm btn-ghost">Save</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ─────────── To-do list ─────────── */

/* ─────────── Meet Night notes ─────────── */

async function MeetNotes({ k }: { k: string }) {
  const notes = await adminNotes();
  const hidden = notes.filter((n) => n.hidden).length;
  return (
    <section className="panel">
      <h2 className="panel-title">
        Meet Night notes <small>{notes.length - hidden} SHOWING · {hidden} HIDDEN</small>
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Notes players leave at the lanterns in <Link href="/meet/index.html" target="_blank">Meet Night ↗</Link>. Everyone who plays sees
        them. Hide one and it stops showing in the game the next time it checks (about every 20 seconds). The newest 300 are listed here.
      </p>
      {notes.length === 0 ? (
        <p className="muted">No notes yet.</p>
      ) : (
        <table className="sm-backers">
          <thead>
            <tr>
              <th>When</th>
              <th>Lantern</th>
              <th>Note</th>
              <th>From</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {notes.map((n) => (
              <tr key={n.id} style={n.hidden ? { opacity: 0.5 } : undefined}>
                <td>{fmtWhen(new Date(n.at))}</td>
                <td>{n.spot + 1}</td>
                <td style={{ overflowWrap: "anywhere" }}>{n.text}</td>
                <td>
                  {n.name || <span className="muted">no name</span>}
                  {n.handle ? <span className="muted"> · @{n.handle}</span> : null}
                </td>
                <td>
                  <form action={setMeetNoteHidden}>
                    <input type="hidden" name="key" value={k} />
                    <input type="hidden" name="id" value={n.id} />
                    <input type="hidden" name="hidden" value={n.hidden ? "0" : "1"} />
                    <button className="btn btn-sm btn-ghost" type="submit">
                      {n.hidden ? "Show again" : "Hide"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

async function Todos({ k, tab }: { k: string; tab: string }) {
  const todos = await getTodos();
  const open = todos.filter((t) => !t.done);
  const hidden = (
    <>
      <input type="hidden" name="key" value={k} />
      <input type="hidden" name="tab" value={tab} />
    </>
  );
  return (
    <details className="panel todo-panel" open={open.length > 0}>
      <summary>
        <b>To do</b> <span className="muted">{open.length ? `${open.length} open` : "all done"}</span>
      </summary>
      <ul className="todo-list">
        {todos.map((t) => (
          <li key={t.id} className={t.done ? "done" : undefined}>
            <form action={toggleTodo}>
              {hidden}
              <input type="hidden" name="id" value={t.id} />
              <button className="todo-tick" aria-label={t.done ? "Mark not done" : "Mark done"}>
                {t.done ? "✓" : ""}
              </button>
            </form>
            <span className="todo-text">{t.text}</span>
            <form action={deleteTodo}>
              {hidden}
              <input type="hidden" name="id" value={t.id} />
              <button className="todo-x" aria-label="Remove">
                ×
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={addTodo} className="todo-add">
        {hidden}
        <input name="text" className="input" placeholder="Add a to-do (e.g. call the venue)" maxLength={300} />
        <button className="btn btn-sm btn-ghost">Add</button>
      </form>
    </details>
  );
}

/** Renders a section, or an inline error instead of breaking the whole dashboard. */
async function guarded(label: string, render: () => React.ReactNode | Promise<React.ReactNode>) {
  try {
    return await render();
  } catch (e) {
    unstable_rethrow(e);
    console.error(`admin: ${label} failed`, e);
    return (
      <div className="flash bad">
        <b>{label} couldn&apos;t load.</b> {scrubDbError(e)}
      </div>
    );
  }
}

/* ─────────── Database storage ─────────── */

async function Storage({ k }: { k: string }) {
  const r = await storageReport();
  const reclaimable = r.photos.unused + r.expired.sessions + r.expired.resets + r.expired.loginAttempts;
  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Database</h1>
          <p className="muted">How much space the club&apos;s data uses, and a cleanup for things nothing needs any more.</p>
        </div>
      </div>

      {r.writable ? (
        <div className="flash ok">
          <b>Writing works.</b> The database has room for sign-ups and admin changes.
        </div>
      ) : (
        <div className="flash bad">
          <b>The database is refusing writes.</b> Neon blocks every change, deletes included, once the project is over its
          storage limit, so sign-ups and admin edits fail until space is freed in Neon (steps below).
          <div style={{ fontSize: 13, marginTop: 6 }}>{r.writeError}</div>
        </div>
      )}

      <div className="panel">
        <h2 className="panel-title">
          Space used <small>{fmtBytes(r.dbBytes)} OF DATA</small>
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Photos: {r.photos.count} stored, {fmtBytes(r.photos.bytes)}. {r.photos.unused} of them ({fmtBytes(r.photos.unusedBytes)}) aren&apos;t
          used by any sign-up or Riser profile. Expired logins and old reset links: {r.expired.sessions + r.expired.resets + r.expired.loginAttempts}.
        </p>
        <table className="storage-table">
          <thead>
            <tr>
              <th>Table</th>
              <th>Rows</th>
              <th>Size</th>
            </tr>
          </thead>
          <tbody>
            {r.tables.map((t) => (
              <tr key={t.name}>
                <td>{t.name}</td>
                <td>{t.rows.toLocaleString("en-AU")}</td>
                <td>{fmtBytes(t.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={cleanStorage} style={{ marginTop: 16 }}>
          <input type="hidden" name="key" value={k} />
          <ConfirmButton
            message="Delete unused photos, expired logins and old reset links? Photos on sign-ups and Riser profiles are kept."
            className="btn btn-primary btn-sm"
          >
            Clean up {reclaimable ? `(${reclaimable} item${reclaimable === 1 ? "" : "s"})` : ""}
          </ConfirmButton>
        </form>
        {!r.writable ? <p className="fine">Cleanup only works once Neon accepts writes again.</p> : null}
      </div>

      {oldDatabaseUrl() ? (
        <div className="panel">
          <h2 className="panel-title">
            Move to the new database <small>OLD DATABASE FOUND</small>
          </h2>
          <p className="muted" style={{ marginTop: 0 }}>
            The site now runs on the new database. Import copies everything from the old one: Risers, accounts, Chalk, scores,
            training logs, entries, orders, photos and settings. The old database is only read, never changed, and pressing it
            again is safe.
          </p>
          <form action={importOldDatabase}>
            <input type="hidden" name="key" value={k} />
            <ConfirmButton message="Copy everything from the old database into the new one? Old data replaces the new database's starter rows." className="btn btn-primary btn-sm">
              Import from old database
            </ConfirmButton>
          </form>
        </div>
      ) : null}

      <PhotoStorage k={k} />

      <div className="panel">
        <h2 className="panel-title">If Neon says the storage is full</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          The size above is only the live data. Neon&apos;s free plan also counts every database branch and up to 6 hours
          of change history, which only show in the Neon console. In Neon (from Vercel: Storage → the database → Open in Neon):
        </p>
        <ol className="muted" style={{ paddingLeft: 20 }}>
          <li>
            <b>Branches:</b> delete every branch except the main/production one. The Vercel integration makes one per
            preview deployment and they keep old data alive.
          </li>
          <li>
            <b>Settings → History window:</b> lower it (for example to 1 hour).
          </li>
          <li>
            Come back here, check that writing works, then press <b>Clean up</b>.
          </li>
          <li>
            Still full? Upgrade the Neon project to the <b>Launch</b> plan. It&apos;s pay-as-you-go storage at about $0.35
            per GB a month, so this site&apos;s data costs well under a dollar.
          </li>
        </ol>
      </div>
    </>
  );
}

/** Where photo files live: the database (old) or Vercel Blob (file storage), with the move button. */
async function PhotoStorage({ k }: { k: string }) {
  const db = await getDb();
  const c = await photoCounts(db);
  const connected = blobEnabled();
  return (
    <div className="panel">
      <h2 className="panel-title">
        Photo storage <small>{connected ? "VERCEL BLOB CONNECTED" : "BLOB NOT CONNECTED"}</small>
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {c.inBlob} photo{c.inBlob === 1 ? "" : "s"} in file storage (Vercel Blob), {c.inDb} still inside the database.{" "}
        {connected
          ? "New uploads already go to file storage."
          : "Create a Blob store in Vercel (Storage → Create → Blob) and connect it to this project; new uploads then go there automatically."}
      </p>
      {connected && c.inDb > 0 ? (
        <form action={movePhotos}>
          <input type="hidden" name="key" value={k} />
          <ConfirmButton message={`Move ${c.inDb} photo${c.inDb === 1 ? "" : "s"} out of the database into file storage? Nothing changes on the site.`} className="btn btn-primary btn-sm">
            Move photos to file storage ({Math.min(40, c.inDb)} per click)
          </ConfirmButton>
        </form>
      ) : null}
    </div>
  );
}

/* ─────────── Shop orders ─────────── */

const ORDER_STATUS: Record<string, string> = {
  pending: "Awaiting payment",
  paid: "Paid · to send",
  sent: "Posted",
  collected: "Picked up",
  cancelled: "Cancelled",
};

async function ShopOrders({ k }: { k: string }) {
  const { orderLines, dollars } = await import("@/lib/shopOrders");
  const { lineLabel } = await import("@/lib/shop");
  const db = await getDb();
  const orders = await db.query<import("@/lib/shopOrders").ShopOrder>(`SELECT * FROM shop_orders ORDER BY created_at DESC LIMIT 200`);
  const toSend = orders.filter((o) => o.status === "paid");
  const paidTotal = orders.filter((o) => ["paid", "sent", "collected"].includes(o.status)).reduce((n, o) => n + o.total_cents, 0);
  return (
    <div className="panel">
      <h2 className="panel-title">
        Orders <small>{toSend.length} TO SEND · {dollars(paidTotal)} PAID</small>
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Orders turn &ldquo;Paid&rdquo; by themselves when PayPal confirms the payment, and the buyer and 88risers@gmail.com get a
        receipt. &ldquo;Awaiting payment&rdquo; means they started checkout but haven&apos;t paid (yet).
      </p>
      {orders.length === 0 ? (
        <p className="muted">No orders yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="sm-backers">
            <thead>
              <tr>
                <th>Order</th>
                <th>Items</th>
                <th>Delivery</th>
                <th className="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} style={o.status === "pending" || o.status === "cancelled" ? { opacity: 0.6 } : undefined}>
                  <td>
                    <b>#{o.id}</b> {o.name}
                    <br />
                    <a href={`mailto:${o.email}`}>{o.email}</a>
                    <br />
                    <a href={`tel:${o.phone}`}>{prettyPhone(o.phone)}</a>
                    <br />
                    <span className="muted">{fmtWhen(new Date(o.created_at))}</span>
                  </td>
                  <td style={{ maxWidth: 320 }}>
                    {orderLines(o).map((l, i) => (
                      <div key={i}>
                        {l.qty} × {lineLabel(l)}
                      </div>
                    ))}
                    {o.notes ? <i className="muted">“{o.notes}”</i> : null}
                    {o.promo_code ? (
                      <div className="muted">
                        Code {o.promo_code}: −{dollars(o.discount_cents)} · commission {dollars(o.commission_cents)}
                        {o.commission_paid_at ? " (paid)" : ""}
                      </div>
                    ) : null}
                  </td>
                  <td style={{ whiteSpace: "pre-line", maxWidth: 220 }}>
                    {o.delivery === "post" ? `${o.shipping_label}\n${o.address}` : "Pickup at a meet"}
                  </td>
                  <td className="num">
                    {dollars(o.total_cents)}
                    {o.paypal_txn ? (
                      <>
                        <br />
                        <span className="muted" style={{ fontSize: 11 }}>{o.paypal_txn}</span>
                      </>
                    ) : null}
                  </td>
                  <td>
                    <form action={setShopOrderStatus} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input type="hidden" name="key" value={k} />
                      <input type="hidden" name="id" value={o.id} />
                      <select name="status" defaultValue={o.status} className="input" style={{ minHeight: 0, padding: "6px 8px" }}>
                        {Object.entries(ORDER_STATUS).map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <button className="btn btn-sm btn-ghost">Save</button>
                    </form>
                    {o.status !== "pending" && o.status !== "cancelled" ? (
                      <form action={resendShopReceipt} style={{ marginTop: 6 }}>
                        <input type="hidden" name="key" value={k} />
                        <input type="hidden" name="id" value={o.id} />
                        <button className="btn btn-sm btn-ghost">{o.receipts_sent ? "Resend receipt" : "Send receipt"}</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ─────────── Affiliates ─────────── */

async function Affiliates({ k }: { k: string }) {
  const { affiliateLedger, AFFILIATE_DISCOUNT, payoutLabel } = await import("@/lib/affiliates");
  const { COMMISSION_SUMMARY } = await import("@/lib/shop");
  const { dollars } = await import("@/lib/shopOrders");
  const rows = await affiliateLedger();
  const owed = rows.reduce((n, r) => n + r.owed, 0);
  return (
    <div className="panel">
      <h2 className="panel-title">
        Affiliates <small>{rows.length} SIGNED UP · {dollars(owed)} OWED</small>
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Codes give buyers {Math.round(AFFILIATE_DISCOUNT * 100)}% off; affiliates earn {COMMISSION_SUMMARY}. Once a month, send each affiliate what they&apos;re owed (by PayPal or bank transfer, as shown below), then press Mark paid.
        Sign-up page: <Link href="/affiliates" target="_blank">/affiliates ↗</Link>
      </p>
      {rows.length === 0 ? (
        <p className="muted">No affiliates yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="sm-backers">
            <thead>
              <tr>
                <th>Code</th>
                <th>Affiliate</th>
                <th className="num">Paid orders</th>
                <th className="num">Earned</th>
                <th className="num">Owed</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <b>{a.code}</b>
                  </td>
                  <td>
                    {a.name}
                    <br />
                    <a href={`mailto:${a.payout_email}`}>{a.payout_email}</a> · <a href={`tel:${a.phone}`}>{prettyPhone(a.phone)}</a>
                    <br />
                    <small>Pay: {payoutLabel(a, true)}</small>
                  </td>
                  <td className="num">{a.orders}</td>
                  <td className="num">{dollars(a.earned)}</td>
                  <td className="num">
                    <b>{dollars(a.owed)}</b>
                  </td>
                  <td>
                    {a.owed > 0 ? (
                      <form action={payAffiliate}>
                        <input type="hidden" name="key" value={k} />
                        <input type="hidden" name="id" value={a.id} />
                        <ConfirmButton message={`Have you sent ${dollars(a.owed)} (${payoutLabel(a, true)})? This marks it paid.`} className="btn btn-sm btn-ghost">
                          Mark paid
                        </ConfirmButton>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
