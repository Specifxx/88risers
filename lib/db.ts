import "server-only";
import { quoteOdds } from "./odds";
import { awardResultsChalk } from "./results";

/**
 * Database access.
 *
 * Production: any Postgres reachable through DATABASE_URL (Neon via the Vercel
 * Marketplace, Supabase, Railway…). Local development without DATABASE_URL falls
 * back to PGlite — real Postgres compiled to WASM — persisted in ./.data, so the
 * exact same SQL runs everywhere.
 */

export type Row = Record<string, unknown>;

export interface Db {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  transaction<R>(fn: (tx: Db) => Promise<R>): Promise<R>;
}

const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS photos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mime        text NOT NULL,
  data        bytea NOT NULL,
  is_public   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Photo files now live in Vercel Blob; the row keeps the address (data stays for older photos).
ALTER TABLE photos ALTER COLUMN data DROP NOT NULL;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS blob_url text;

CREATE TABLE IF NOT EXISTS registrations (
  id           serial PRIMARY KEY,
  name         text NOT NULL,
  phone        text NOT NULL UNIQUE,
  instagram    text,
  photo_id     uuid REFERENCES photos(id) ON DELETE SET NULL,
  sms_consent  boolean NOT NULL DEFAULT true,
  status       text NOT NULL DEFAULT 'new',
  notes        text,
  puller_id    integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pullers (
  id               integer PRIMARY KEY CHECK (id > 0),
  name             text NOT NULL,
  nickname         text,
  title            text,
  bio              text,
  photo_url        text,
  card_url         text,
  weight_class     text,
  dominant_arm     text,
  instagram        text,
  is_founder       boolean NOT NULL DEFAULT false,
  hidden           boolean NOT NULL DEFAULT false,
  elo              integer NOT NULL DEFAULT 1000,
  peak_elo         integer NOT NULL DEFAULT 1000,
  registration_id  integer REFERENCES registrations(id) ON DELETE SET NULL,
  joined_on        date NOT NULL DEFAULT CURRENT_DATE,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id           serial PRIMARY KEY,
  slug         text NOT NULL UNIQUE,
  title        text NOT NULL,
  kind         text NOT NULL DEFAULT 'tournament',
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz,
  venue        text,
  address      text,
  description  text,
  cancelled    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id                 serial PRIMARY KEY,
  event_id           integer REFERENCES events(id) ON DELETE SET NULL,
  played_on          date NOT NULL DEFAULT CURRENT_DATE,
  arm                text NOT NULL DEFAULT 'right',
  round              text,
  weight_class       text,
  score              text,
  winner_id          integer NOT NULL REFERENCES pullers(id) ON UPDATE CASCADE ON DELETE CASCADE,
  loser_id           integer NOT NULL REFERENCES pullers(id) ON UPDATE CASCADE ON DELETE CASCADE,
  video_url          text,
  is_title_match     boolean NOT NULL DEFAULT false,
  notes              text,
  winner_elo_before  integer,
  winner_elo_after   integer,
  loser_elo_before   integer,
  loser_elo_after    integer,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (winner_id <> loser_id)
);

CREATE TABLE IF NOT EXISTS tv_reels (
  id          serial PRIMARY KEY,
  url         text NOT NULL,
  title       text NOT NULL,
  caption     text,
  posted_on   date,
  sort_order  integer NOT NULL DEFAULT 0,
  hidden      boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Shop orders, paid through PayPal. Money is kept in cents. status: pending → paid → sent/collected (or cancelled).
CREATE TABLE IF NOT EXISTS shop_orders (
  id              serial PRIMARY KEY,
  token           text NOT NULL,
  name            text NOT NULL,
  email           text NOT NULL,
  phone           text NOT NULL,
  items           text NOT NULL,
  delivery        text NOT NULL,
  address         text,
  shipping_label  text,
  subtotal_cents  integer NOT NULL,
  shipping_cents  integer NOT NULL,
  total_cents     integer NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  paypal_txn      text UNIQUE,
  payer_email     text,
  paid_at         timestamptz,
  receipts_sent   boolean NOT NULL DEFAULT false,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Affiliates: anyone with a code that gives buyers a discount and earns them commission.
CREATE TABLE IF NOT EXISTS affiliates (
  id            serial PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  payout_email  text NOT NULL UNIQUE,
  phone         text NOT NULL,
  token         text NOT NULL UNIQUE,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS payout_method text NOT NULL DEFAULT 'paypal';
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS bank_name text;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS bank_bsb text;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS bank_account text;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS promo_code text;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS affiliate_id integer;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS discount_cents integer NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS commission_cents integer NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS commission_paid_at timestamptz;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS items_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS shop_interest (
  id          serial PRIMARY KEY,
  product     text NOT NULL,
  name        text NOT NULL,
  phone       text NOT NULL,
  notes       text,
  emailed     boolean NOT NULL DEFAULT false,
  done        boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS accounts (
  id            serial PRIMARY KEY,
  handle        text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  pass_hash     text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);

-- Old handles, so profile links keep working after a member changes their @handle.
CREATE TABLE IF NOT EXISTS handle_history (
  old_handle  text PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  changed_at  timestamptz NOT NULL DEFAULT now()
);

-- One-time password reset links an organiser makes in Admin HQ and sends to the member.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash  text PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE TABLE IF NOT EXISTS login_attempts (
  handle  text NOT NULL,
  at      timestamptz NOT NULL DEFAULT now()
);

-- 88Risers coins: a ledger, so the balance is always the sum and every grant is traceable.
-- ref makes payouts idempotent (one supermatch payout per account).
CREATE TABLE IF NOT EXISTS coin_tx (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount      integer NOT NULL,
  reason      text NOT NULL,
  ref         text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, ref)
);

CREATE TABLE IF NOT EXISTS supermatches (
  id          serial PRIMARY KEY,
  slug        text NOT NULL UNIQUE,
  title       text NOT NULL,
  blurb       text,
  a_id        integer NOT NULL REFERENCES pullers(id) ON UPDATE CASCADE,
  b_id        integer NOT NULL REFERENCES pullers(id) ON UPDATE CASCADE,
  closes_at   timestamptz NOT NULL,
  reward      integer NOT NULL DEFAULT 88,
  winner_id   integer REFERENCES pullers(id) ON UPDATE CASCADE,
  settled_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE supermatches ADD COLUMN IF NOT EXISTS date_tbd boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS predictions (
  match_id    integer NOT NULL REFERENCES supermatches(id) ON DELETE CASCADE,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pick_id     integer NOT NULL,
  stake       integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, account_id)
);
-- Databases that got an early version of this table (from a preview build) lack the stake column.
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS stake integer NOT NULL DEFAULT 0;
-- Which arm the supermatch is pulled with ('left' or 'right').
ALTER TABLE supermatches ADD COLUMN IF NOT EXISTS arm text NOT NULL DEFAULT 'right';
-- Odds locked in when the bet was placed (null on bets from before odds were locked).
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS odds numeric(8, 2);

-- Coin store purchases: cosmetics (equipped on the account card), perks (a code the club honours)
-- and giveaway entries. code is shown to the member and checked by organisers.
CREATE TABLE IF NOT EXISTS redemptions (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item        text NOT NULL,
  cost        integer NOT NULL,
  code        text NOT NULL UNIQUE,
  fulfilled   boolean NOT NULL DEFAULT false,
  won         boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS account_style (
  account_id  integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  frame       text,
  title       text,
  badge       boolean NOT NULL DEFAULT false
);

-- Chalk: season points from meets. A meet is a Sydney date an organiser opened check-in for.
CREATE TABLE IF NOT EXISTS meets (
  id             serial PRIMARY KEY,
  day            date NOT NULL UNIQUE,
  code           text NOT NULL,
  is_tournament  boolean NOT NULL DEFAULT false,
  open           boolean NOT NULL DEFAULT true,
  first_id       integer REFERENCES accounts(id) ON DELETE SET NULL,
  second_id      integer REFERENCES accounts(id) ON DELETE SET NULL,
  third_id       integer REFERENCES accounts(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS checkins (
  meet_id     integer NOT NULL REFERENCES meets(id) ON DELETE CASCADE,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (meet_id, account_id)
);
-- Ledger like coin_tx: one row per award; ref makes each award happen once.
CREATE TABLE IF NOT EXISTS chalk_tx (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  season      integer NOT NULL,
  amount      integer NOT NULL,
  reason      text NOT NULL,
  ref         text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, ref)
);
CREATE INDEX IF NOT EXISTS chalk_tx_season ON chalk_tx (season, account_id);
-- Chalk can also be held by a Riser who hasn't linked a website account yet (account_id null,
-- puller_id set); it moves to their account when they link it.
ALTER TABLE chalk_tx ALTER COLUMN account_id DROP NOT NULL;
ALTER TABLE chalk_tx ADD COLUMN IF NOT EXISTS puller_id integer REFERENCES pullers(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS chalk_tx_riser_ref ON chalk_tx (puller_id, ref) WHERE account_id IS NULL;
-- Chalk held on a Riser follows the Riser if their ID is renumbered.
ALTER TABLE chalk_tx DROP CONSTRAINT IF EXISTS chalk_tx_puller_id_fkey;
ALTER TABLE chalk_tx ADD CONSTRAINT chalk_tx_puller_id_fkey FOREIGN KEY (puller_id) REFERENCES pullers(id) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS invited_by integer REFERENCES accounts(id) ON DELETE SET NULL;
-- A Riser number someone asked for when registering ($2 gold coin donation).
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS requested_id integer;
-- When an organiser ticked off that $2 as received (null = still owing).
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS coin_paid_at timestamptz;
-- Secret for the online $2 pay link (/join/coin). Volatile default, so each existing row gets its own.
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS coin_token text NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text);
-- Signed liability waivers (/waiver). One row per mobile per waiver version; signing again updates it.
CREATE TABLE IF NOT EXISTS waivers (
  id               serial PRIMARY KEY,
  version          text NOT NULL,
  name             text NOT NULL,
  phone            text NOT NULL,
  dob              date NOT NULL,
  emergency_name   text NOT NULL,
  emergency_phone  text NOT NULL,
  medical          text,
  guardian_name    text,
  signature        text NOT NULL,
  ip               text,
  user_agent       text,
  signed_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (phone, version)
);
-- founders_v69 dropped the rule above on existing tables. Put it back (no-op where it still exists).
CREATE UNIQUE INDEX IF NOT EXISTS waivers_phone_version_key ON waivers (phone, version);

-- Entries for open tournaments (Rhodes Open 2027 first). One per phone per comp; no payment taken.
CREATE TABLE IF NOT EXISTS comp_entries (
  id            serial PRIMARY KEY,
  comp          text NOT NULL,
  name          text NOT NULL,
  phone         text NOT NULL,
  email         text,
  instagram     text,
  riser_id      integer,
  arms          text NOT NULL CHECK (arms IN ('right', 'left', 'both')),
  weight_class  text NOT NULL,
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comp, phone)
);
-- Online entry payment: a secret for the pay link, how much has come in, and PayPal txns already counted.
ALTER TABLE comp_entries ADD COLUMN IF NOT EXISTS pay_token text NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text);
ALTER TABLE comp_entries ADD COLUMN IF NOT EXISTS paid_cents integer NOT NULL DEFAULT 0;
ALTER TABLE comp_entries ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE comp_entries ADD COLUMN IF NOT EXISTS pay_txns text[] NOT NULL DEFAULT '{}';
-- 88 Moments: orders for sumi-e artwork made from event photos (no payment taken online).
CREATE TABLE IF NOT EXISTS moment_orders (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  phone       text NOT NULL,
  email       text,
  instagram   text,
  event       text NOT NULL,
  moment      text NOT NULL,
  items       text[] NOT NULL,
  shirt_size  text,
  total       integer NOT NULL,
  delivery    text NOT NULL,
  notes       text,
  status      text NOT NULL DEFAULT 'new',
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- 88 Moments is for registered Risers: the Riser ID (if they have one) the order was checked against.
ALTER TABLE moment_orders ADD COLUMN IF NOT EXISTS riser_id integer;
-- A featured video on a Riser's profile (link or /video/name.mp4), with a caption.
ALTER TABLE pullers ADD COLUMN IF NOT EXISTS highlight_url text;
ALTER TABLE pullers ADD COLUMN IF NOT EXISTS highlight_title text;
-- "I'm coming with a friend" on the join form.
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS with_friend boolean NOT NULL DEFAULT false;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS friend_name text;
-- Placings at competitions (outside comps included), shown on Riser profiles.
CREATE TABLE IF NOT EXISTS comp_results (
  id          serial PRIMARY KEY,
  puller_id   integer NOT NULL REFERENCES pullers(id) ON UPDATE CASCADE ON DELETE CASCADE,
  event       text NOT NULL,
  division    text,
  place       integer NOT NULL CHECK (place > 0),
  played_on   date,
  season      integer NOT NULL,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- A Riser's member account, so supermatches and podiums can award them Chalk.
ALTER TABLE pullers ADD COLUMN IF NOT EXISTS account_id integer UNIQUE REFERENCES accounts(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS arcade_scores (
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game        text NOT NULL,
  level       text NOT NULL,
  best        integer NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, game, level)
);
CREATE TABLE IF NOT EXISTS game_scores (
  account_id  integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  best        integer NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Pin Run: coins grabbed in runs (Temple coins, separate from 88Risers coins) and lion skins.
CREATE TABLE IF NOT EXISTS pinrun_wallet (
  account_id  integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  coins       integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
  skin        text NOT NULL DEFAULT 'stone',
  owned       text[] NOT NULL DEFAULT '{stone}',
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Organisers can unlock Pin Run Level 2 for an account without the 5,000 score.
ALTER TABLE pinrun_wallet ADD COLUMN IF NOT EXISTS l2 boolean NOT NULL DEFAULT false;
-- ...and Level 3 without the 5,000 on Level 2.
ALTER TABLE pinrun_wallet ADD COLUMN IF NOT EXISTS l3 boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS pinrun_tx (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount      integer NOT NULL,
  reason      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pinrun_tx_account ON pinrun_tx (account_id, created_at);

-- Training log: a member's private training notes (one row per entry).
CREATE TABLE IF NOT EXISTS training_log (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  logged_on   date NOT NULL DEFAULT CURRENT_DATE,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_log_account ON training_log (account_id, logged_on DESC, id DESC);

-- Katana Draw: one row per ladder attempt (entry paid, duels won, coins cashed out).
CREATE TABLE IF NOT EXISTS katana_runs (
  id          serial PRIMARY KEY,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  entry       integer NOT NULL,
  wins        integer NOT NULL DEFAULT 0,
  cashed      integer NOT NULL DEFAULT 0,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz
);
CREATE INDEX IF NOT EXISTS katana_runs_account ON katana_runs (account_id, started_at);

-- Pin Run Club Raid: one Riser boss at a time with a health pool the whole club chips at on Level 3.
CREATE TABLE IF NOT EXISTS pinrun_raids (
  id           serial PRIMARY KEY,
  boss_id      integer NOT NULL,
  hp_max       integer NOT NULL,
  hp           integer NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  defeated_at  timestamptz
);
CREATE TABLE IF NOT EXISTS pinrun_raid_hits (
  raid_id     integer NOT NULL REFERENCES pinrun_raids(id) ON DELETE CASCADE,
  account_id  integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  damage      integer NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (raid_id, account_id)
);

CREATE TABLE IF NOT EXISTS meta (
  key    text PRIMARY KEY,
  value  text
);

-- Meet Night (/meet): notes players leave at the lanterns for everyone. ip_hash is a keyed hash, never the address.
CREATE TABLE IF NOT EXISTS meet_notes (
  id          serial PRIMARY KEY,
  spot        integer NOT NULL CHECK (spot >= 0 AND spot < 16),
  text        text NOT NULL,
  name        text NOT NULL DEFAULT '',
  account_id  integer REFERENCES accounts(id) ON DELETE SET NULL,
  ip_hash     text NOT NULL,
  hidden      boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meet_notes_recent_idx ON meet_notes (created_at DESC);
CREATE INDEX IF NOT EXISTS meet_notes_ip_idx ON meet_notes (ip_hash, created_at);

-- Texts sent from the admin Texts tab: one row per person per send, saved before Twilio is asked to send it.
-- status: sending → sent/failed/stopped/unsure. Goes when the registration is deleted.
CREATE TABLE IF NOT EXISTS sms_log (
  send_id          uuid NOT NULL,
  registration_id  integer NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  body             text NOT NULL,
  status           text NOT NULL DEFAULT 'sending',
  error            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (send_id, registration_id)
);
CREATE INDEX IF NOT EXISTS sms_log_person_idx ON sms_log (registration_id, created_at);

CREATE INDEX IF NOT EXISTS matches_winner_idx ON matches (winner_id);
CREATE INDEX IF NOT EXISTS matches_loser_idx ON matches (loser_id);
CREATE INDEX IF NOT EXISTS matches_event_idx ON matches (event_id);
CREATE INDEX IF NOT EXISTS events_starts_idx ON events (starts_at);
`;

/** The eight founders hold the first eight permanent Riser IDs. */
const FOUNDERS: Array<[number, string, string | null, string | null]> = [
  [1, "Harry Lu", "70kg Arm Wrestling Champion", "/founders/harry.jpg"],
  [2, "George Lu", null, "/founders/george.jpg"],
  [3, "Phillip Nguyen", "80kg NSW Bronze Medalist", "/founders/phillip.jpg"],
  [4, "Bhavya Sharma", "70kg Arm Wrestling Silver Medalist", "/founders/bhavya.jpg"],
  [5, "Kelvin Gian", "85kg+ Bushy's Amateur 2nd Place", "/founders/kelvin.jpg"],
  [6, "Tommy Cao", null, null],
  [7, "Luie Hoang", "88Risers Supermatch #1 Winner", "/founders/luie-2.jpg"],
  [8, "Erick Kang", "80kg Newcastle Arm Wrestling Champion", "/founders/erick.jpg"],
];

/** First release's placeholder numbering: [old id, old name, new id, new name]. */
const FOUNDER_RENUMBER: Array<[number, string, number, string]> = [
  [1, "Harry Lu", 1, "Harry Lu"],
  [5, "George Lu", 2, "George Lu"],
  [4, "Phillip Nguyen", 3, "Phillip Nguyen"],
  [3, "Bhavya Sharma", 4, "Bhavya Sharma"],
  [8, "Kelvin", 5, "Kelvin Gian"],
  [6, "Tommy", 6, "Tommy Cao"],
  [7, "Luie", 7, "Luie Hoang"],
  [2, "Erick Kang", 8, "Erick Kang"],
];

/** First 88RisersTV reels, in channel order. Added once; skipped if a reel with that code exists. */
const TV_SEED = ["DdbKrJFB7cB", "Dd0Nzb6h_SC", "DeA5EcEBkFc", "DeLgi4JThHG", "DeXuPBfvS9-"];

// Never reuse a marker: founders_v69 is already recorded in databases that ran it.
const MIGRATION_MARKER = "founders_v78";

/** [meta key, account handle, account name, Riser #, Riser name] for one-off account links. */
const ACCOUNT_LINKS: Array<[string, string, string, number, string]> = [
  ["link_harry_001", "savethepenguin9", "harry lu", 1, "harry lu"],
  ["link_erick_008", "daddy", "erick", 8, "erick%"],
  ["link_luie_007", "hoang", "luie%", 7, "luie%"],
];

async function migrate(db: Db) {
  // Fast path for every cold start after the first: one tiny query instead of the whole schema.
  // Bump MIGRATION_MARKER whenever SCHEMA or the data steps below change.
  try {
    const done = await db.query(`SELECT 1 FROM meta WHERE key = $1`, [MIGRATION_MARKER]);
    if (done.length) return;
  } catch {
    // meta table doesn't exist yet — fresh database
  }
  await db.query(SCHEMA);
  await db.transaction(async (tx) => {
    // Whoever inserts this marker runs the step; concurrent cold starts wait on the row and skip.
    const claimed = await tx.query(
      `INSERT INTO meta (key, value) VALUES ($1, now()::text) ON CONFLICT (key) DO NOTHING RETURNING key`,
      [MIGRATION_MARKER],
    );
    if (!claimed.length) return;
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM pullers");
    if (n === 0) {
      for (const [id, name, title, card] of FOUNDERS) {
        await tx.query(
          `INSERT INTO pullers (id, name, title, card_url, is_founder, joined_on)
           VALUES ($1, $2, $3, $4, true, '2026-01-01')`,
          [id, name, title, card],
        );
      }
    } else {
      // Databases seeded by the first release: move founders to their real numbers.
      // Matches follow via ON UPDATE CASCADE. Rows an admin already renamed are left alone.
      // Skipped on databases that already reached founders_v2.
      const [renumbered] = await tx.query(`SELECT 1 FROM meta WHERE key = 'founders_v2'`);
      if (!renumbered) await renumberFounders(tx);
    }
    // Kelvin's champion card (added after launch). Keeps a title an admin already set.
    await tx.query(
      `UPDATE pullers SET card_url = $2, title = coalesce(title, $3) WHERE id = $1 AND name ILIKE $4 AND is_founder
       AND (card_url IS NULL OR card_url LIKE '/founders/%')`,
      [5, "/founders/kelvin.jpg", "85kg+ Bushy's Amateur 2nd Place", "Kelvin%"],
    );
    // Luie's card, celebrating his Supermatch #1 win. Keeps a title or card an admin already set.
    await tx.query(
      `UPDATE pullers SET card_url = $2, title = coalesce(title, $3) WHERE id = $1 AND name ILIKE $4
       AND (card_url IS NULL OR card_url LIKE '/founders/%')`,
      [7, "/founders/luie-2.jpg", "88Risers Supermatch #1 Winner", "Luie%"],
    );
    // Phillip's new card (the old file was removed). Leaves a card an admin uploaded alone.
    await tx.query(`UPDATE pullers SET card_url = $1 WHERE card_url = $2`, [
      "/founders/phillip.jpg",
      "/founders/philip.jpg",
    ]);
    // Founder nicknames. Keeps a nickname an admin already set.
    await tx.query(
      `UPDATE pullers SET nickname = $2 WHERE id = $1 AND name ILIKE $3 AND is_founder AND coalesce(nickname, '') = ''`,
      [5, "Kelvinator", "Kelvin%"],
    );
    for (const [i, code] of TV_SEED.entries()) {
      await tx.query(
        `INSERT INTO tv_reels (url, title, sort_order)
         SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM tv_reels WHERE url LIKE $4)`,
        [`https://www.instagram.com/reel/${code}/`, `Episode ${String(i + 1).padStart(2, "0")}`, i + 1, `%/${code}/%`],
      );
    }
    // November Supermatch: Bhavya (#004) vs Harry (#001). Voting closes at the match; editable in admin.
    await tx.query(
      `INSERT INTO supermatches (slug, title, blurb, a_id, b_id, closes_at, reward, arm)
       SELECT $1, $2, $3, 4, 1, $4, 88, 'left'
       WHERE EXISTS (SELECT 1 FROM pullers WHERE id = 4) AND EXISTS (SELECT 1 FROM pullers WHERE id = 1)
       ON CONFLICT (slug) DO NOTHING`,
      [
        "november-2026",
        "November Supermatch",
        "Silver medallist Bhavya takes on 70kg champion Harry. Two founders, one table, bragging rights for the year.",
        "2026-11-29T18:00:00+11:00",
      ],
    );
    // Bets placed before odds were locked: replay each match in betting order and give every
    // bet the price it would have been shown (the first bet on a match gets 2.00×).
    const unpriced = await tx.query<{ match_id: number }>(`SELECT DISTINCT p.match_id FROM predictions p JOIN supermatches m ON m.id = p.match_id
       WHERE p.odds IS NULL AND m.settled_at IS NULL`);
    for (const { match_id } of unpriced) {
      const [sm] = await tx.query<{ a_id: number }>(`SELECT a_id FROM supermatches WHERE id = $1`, [match_id]);
      const bets = await tx.query<{ account_id: number; pick_id: number; stake: number; odds: string | null }>(
        `SELECT account_id, pick_id, stake, odds FROM predictions WHERE match_id = $1 ORDER BY created_at, account_id`,
        [match_id],
      );
      const pools = { a: 0, b: 0 };
      for (const bet of bets) {
        const side = bet.pick_id === sm.a_id ? "a" : "b";
        if (bet.odds == null) {
          await tx.query(`UPDATE predictions SET odds = $3 WHERE match_id = $1 AND account_id = $2`, [
            match_id, bet.account_id, quoteOdds(side, pools),
          ]);
        }
        pools[side] += bet.stake;
      }
    }
    // Kelvin Gian (#005): 2nd at Bushy's Amateur comp, 85kg+. Once only; editable in admin.
    const [kelvinDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'result_kelvin_bushys'`);
    if (!kelvinDone) {
      await tx.query(
        `INSERT INTO comp_results (puller_id, event, division, place, season)
         SELECT 5, 'Bushy''s Amateur Comp', '85kg+', 2, 2026 WHERE EXISTS (SELECT 1 FROM pullers WHERE id = 5)`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('result_kelvin_bushys', now()::text)`);
    }
    // Pay podium Chalk for results whose Riser is linked to an account (refs make it once only).
    const linked = await tx.query<{ id: number }>(
      `SELECT DISTINCT p.id FROM pullers p JOIN comp_results r ON r.puller_id = p.id WHERE p.account_id IS NOT NULL`,
    );
    for (const { id } of linked) await awardResultsChalk(tx, id);
    // Top Riser prize announced: the custom katana. Once only, so later admin edits stick.
    // Rhodes Open weight classes changed to -75/-85/-95/-110/+110: move existing entries across once.
    const [classesDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'open_classes_v2'`);
    if (!classesDone) {
      for (const [from, to] of [["-70kg", "-75kg"], ["-80kg", "-85kg"], ["-90kg", "-95kg"], ["-100kg", "-110kg"], ["+100kg", "+110kg"]])
        await tx.query(`UPDATE comp_entries SET weight_class = $2 WHERE comp = 'rhodes-open-2027' AND weight_class = $1`, [from, to]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('open_classes_v2', now()::text)`);
    }
    // The four-class change (-75/-90/-105/+105) was undone: move any entries it moved back to the five classes.
    const [classes3] = await tx.query(`SELECT 1 FROM meta WHERE key = 'open_classes_v3'`);
    const [classes3Undone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'open_classes_v3_undone'`);
    if (classes3 && !classes3Undone) {
      for (const [from, to] of [["-90kg", "-85kg"], ["-105kg", "-95kg"], ["+105kg", "+110kg"]])
        await tx.query(`UPDATE comp_entries SET weight_class = $2 WHERE comp = 'rhodes-open-2027' AND weight_class = $1`, [from, to]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('open_classes_v3_undone', now()::text)`);
    }
    // First item on the admin to-do list (once, so ticking or removing it sticks).
    const [zenTodo] = await tx.query(`SELECT 1 FROM meta WHERE key = 'todo_zen_seeded'`);
    if (!zenTodo) {
      const [cur] = await tx.query<{ value: string }>(`SELECT value FROM meta WHERE key = 'admin_todos'`);
      let list: unknown[] = [];
      try {
        list = cur?.value ? JSON.parse(cur.value) : [];
      } catch {}
      list.push({
        id: "zen-massage",
        text: "Reach out to Japanese Zen Platinum (massage) about a 20% off partnership for 88 Risers",
        done: false,
        at: Date.now(),
      });
      await tx.query(`INSERT INTO meta (key, value) VALUES ('admin_todos', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(list)]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('todo_zen_seeded', now()::text)`);
    }
    // To-do: talk through the interstate Risers idea with the founders (once).
    const [interstateTodo] = await tx.query(`SELECT 1 FROM meta WHERE key = 'todo_interstate_seeded'`);
    if (!interstateTodo) {
      const [cur] = await tx.query<{ value: string }>(`SELECT value FROM meta WHERE key = 'admin_todos'`);
      let list: unknown[] = [];
      try {
        list = cur?.value ? JSON.parse(cur.value) : [];
      } catch {}
      list.push({
        id: "interstate-risers",
        text:
          "Discuss with the founding Risers: interstate Risers. 88 Risers as a national collective on top of their own clubs " +
          "(permanent Riser ID + profile, national ranking from any comp, 88 Moments at Nationals, supermatch/Rhodes Open invites, " +
          "online challenges). Money: Interstate Riser Pass ~$10–15/month or $99/year, Riser ID jersey, online coaching with Harry.",
        done: false,
        at: Date.now(),
      });
      await tx.query(`INSERT INTO meta (key, value) VALUES ('admin_todos', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(list)]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('todo_interstate_seeded', now()::text)`);
    }
    // The five Collective to-dos were withdrawn: take them off the list (and never add them again).
    const [collectiveGone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'todo_collective_removed'`);
    if (!collectiveGone) {
      const [cur] = await tx.query<{ value: string }>(`SELECT value FROM meta WHERE key = 'admin_todos'`);
      let list: { id?: string }[] = [];
      try {
        list = cur?.value ? JSON.parse(cur.value) : [];
      } catch {}
      const drop = new Set(["collective-identity", "collective-code", "collective-partners", "collective-spartans", "collective-launch"]);
      list = list.filter((t) => !drop.has(String(t?.id)));
      await tx.query(`INSERT INTO meta (key, value) VALUES ('admin_todos', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(list)]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('todo_collective_removed', now()::text)`);
    }
    // 2026 Australian Nationals placings (none on the podium, so no Chalk). Once only, so admin
    // edits stick; each row is skipped if that Riser already has the same result recorded.
    const [nats26] = await tx.query(`SELECT 1 FROM meta WHERE key = 'nationals_2026_results'`);
    if (!nats26) {
      const rows: Array<[number, string, string, number]> = [
        [4, "Bhavya%", "70kg Left", 4],
        [4, "Bhavya%", "70kg Right", 6],
        [1, "Harry%", "70kg Left", 7],
        [1, "Harry%", "70kg Right", 5],
        [8, "Erick%", "80kg Left", 9],
        [8, "Erick%", "80kg Right", 4],
        [5, "Kelvin%", "100kg+ Left", 13],
        [5, "Kelvin%", "100kg+ Right", 13],
      ];
      for (const [id, name, division, place] of rows)
        await tx.query(
          `INSERT INTO comp_results (puller_id, event, division, place, season)
           SELECT $1, '2026 Australian Nationals', $3, $4, 2026
           WHERE EXISTS (SELECT 1 FROM pullers WHERE id = $1 AND name ILIKE $2)
             AND NOT EXISTS (SELECT 1 FROM comp_results WHERE puller_id = $1 AND event = '2026 Australian Nationals' AND division = $3)`,
          [id, name, division, place],
        );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('nationals_2026_results', now()::text)`);
    }
    // The Japanese Zen Platinum and interstate Risers to-dos were removed (kept removed after imports).
    {
      const [cur] = await tx.query<{ value: string }>(`SELECT value FROM meta WHERE key = 'admin_todos_removed'`);
      let removed: string[] = [];
      try {
        removed = cur?.value ? JSON.parse(cur.value) : [];
      } catch {}
      const next = [...new Set([...removed, "zen-massage", "interstate-risers"])];
      if (next.length !== removed.length)
        await tx.query(`INSERT INTO meta (key, value) VALUES ('admin_todos_removed', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify(next)]);
    }
    // Rhodes Open moves to the official classes (-70/-80/-90/-100/+100, compete at weight). Each old class
    // goes to the lightest new class it fits under; entrants can change it before weigh-ins.
    const [classes4] = await tx.query(`SELECT 1 FROM meta WHERE key = 'open_classes_v4'`);
    if (!classes4) {
      for (const [from, to] of [["-75kg", "-80kg"], ["-85kg", "-90kg"], ["-95kg", "-100kg"], ["-110kg", "+100kg"], ["+110kg", "+100kg"]])
        await tx.query(`UPDATE comp_entries SET weight_class = $2 WHERE comp = 'rhodes-open-2027' AND weight_class = $1`, [from, to]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('open_classes_v4', now()::text)`);
    }
    // The katana is now valued at $1,350 (only replaces the old default wording, not a custom one).
    const [katanaV2] = await tx.query(`SELECT 1 FROM meta WHERE key = 'top_prize_katana_v2'`);
    if (!katanaV2) {
      await tx.query(`UPDATE meta SET value = $1 WHERE key = 'chalk_top_prize' AND value = $2`, [
        "A custom 88 Risers katana valued at $1,350: real, sharp, one of one",
        "A custom 88 Risers katana: real, sharp, one of one",
      ]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('top_prize_katana_v2', now()::text)`);
    }
    // Rhodes Open 2027 goes on the calendar, replacing that day's first-Sunday table time. Midnight start = time TBC.
    const [openEvent] = await tx.query(`SELECT 1 FROM meta WHERE key = 'rhodes_open_event_v1'`);
    if (!openEvent) {
      await tx.query(
        `INSERT INTO events (slug, title, kind, starts_at, venue, address, description)
         VALUES ('rhodes-open-2027', 'Rhodes Open 2027', 'tournament', '2027-04-04T00:00:00+11:00', 'X-Active Gym', 'Rhodes NSW', $1)
         ON CONFLICT (slug) DO NOTHING`,
        ["The club's first open tournament. Right and left arm, five official weight classes, compete at weight. $100 cash and a cased champion card to every class winner, and a sliding competitor pin for every entrant. No table time this month."],
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('rhodes_open_event_v1', now()::text)`);
    }
    // George Lu moves to -80kg at the Rhodes Open (asked 10 Dec 2026).
    const [georgeClass] = await tx.query(`SELECT 1 FROM meta WHERE key = 'open_george_80kg'`);
    if (!georgeClass) {
      const moved = await tx.query<{ id: number }>(
        `UPDATE comp_entries SET weight_class = '-80kg', updated_at = now()
         WHERE comp = 'rhodes-open-2027' AND lower(btrim(name)) = 'george lu' RETURNING id`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('open_george_80kg', $1)`, [`${moved.length} entry moved`]);
    }
    // Baylee Watts (#026) was also at the 6 Dec 2026 meet: same check-in Chalk (2) as everyone else.
    const [baylee6] = await tx.query(`SELECT 1 FROM meta WHERE key = 'checkin_2026_12_06_baylee'`);
    if (!baylee6) {
      const { CHALK, awardRiserChalk, meetLabel, recordCheckin, seasonOf } = await import("./chalk");
      const day = "2026-12-06";
      const [meet] = await tx.query<{ id: number; day: string }>(`SELECT id, day::text AS day FROM meets WHERE day = $1::date`, [day]);
      const [r] = await tx.query<{ id: number; account_id: number | null }>(
        `SELECT id, account_id FROM pullers WHERE id = 26 AND lower(name) LIKE 'baylee%'`,
      );
      if (meet && r) {
        if (r.account_id) await recordCheckin(tx, meet, r.account_id);
        else
          await awardRiserChalk(tx, r.id, seasonOf(day), CHALK.checkin, `Checked in at the ${meetLabel(day)} meet`, `checkin:${meet.id}`);
      }
      await tx.query(`INSERT INTO meta (key, value) VALUES ('checkin_2026_12_06_baylee', $1)`, [r && meet ? "awarded" : "skipped"]);
    }
    const [katanaDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'top_prize_katana_v1'`);
    if (!katanaDone) {
      await tx.query(
        `INSERT INTO meta (key, value) VALUES ('chalk_top_prize', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        ["A custom 88 Risers katana: real, sharp, one of one"],
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('top_prize_katana_v1', now()::text)`);
    }
    // Bhavya vs Harry: match date to be decided, so picks stay open (closes_at parked far ahead).
    const [smTbd] = await tx.query(`SELECT 1 FROM meta WHERE key = 'sm_bhavya_harry_tbd'`);
    if (!smTbd) {
      await tx.query(
        `UPDATE supermatches SET date_tbd = true, closes_at = '2099-12-31T12:00:00Z'
         WHERE a_id = 4 AND b_id = 1 AND settled_at IS NULL`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('sm_bhavya_harry_tbd', now()::text)`);
    }
    // 6 Dec 2026 club meet: check-in Chalk for the Risers who came. Linked accounts get a real
    // check-in (attendance + invite bonus); Risers without an account hold the Chalk on their
    // profile until they link one (same ref, so it's never doubled).
    const [dec6Chalk] = await tx.query(`SELECT 1 FROM meta WHERE key = 'checkin_2026_12_06'`);
    if (!dec6Chalk) {
      const { CHALK, awardRiserChalk, meetLabel, newMeetCode, recordCheckin, seasonOf } = await import("./chalk");
      const day = "2026-12-06";
      await tx.query(
        `INSERT INTO meets (day, code, open) VALUES ($1::date, $2, false) ON CONFLICT (day) DO NOTHING`,
        [day, newMeetCode()],
      );
      const [meet] = await tx.query<{ id: number; day: string }>(`SELECT id, day::text AS day FROM meets WHERE day = $1::date`, [day]);
      const ids = [1, 2, 3, 4, 5, 6, 7, 8, 16, 18, 20, 24, 28, 47, 69];
      const risers = await tx.query<{ id: number; account_id: number | null }>(
        `SELECT id, account_id FROM pullers WHERE id = ANY($1::int[])`,
        [ids],
      );
      for (const r of risers) {
        if (r.account_id) await recordCheckin(tx, meet, r.account_id);
        else
          await awardRiserChalk(tx, r.id, seasonOf(day), CHALK.checkin, `Checked in at the ${meetLabel(day)} meet`, `checkin:${meet.id}`);
      }
      await tx.query(`INSERT INTO meta (key, value) VALUES ('checkin_2026_12_06', $1)`, [
        `${risers.length} of ${ids.length} Risers`,
      ]);
    }
    // 6 Dec 2026 meet runs 5-8pm (was 5-7:30pm).
    const [dec6Eight] = await tx.query(`SELECT 1 FROM meta WHERE key = 'event_2026_12_06_8pm'`);
    if (!dec6Eight) {
      await tx.query(
        `UPDATE events SET ends_at = '2026-12-06T20:00:00+11:00',
                description = replace(description, 'from 5 to 7:30pm', 'from 5 to 8pm')
         WHERE starts_at = '2026-12-06T17:00:00+11:00' AND venue = 'X-Active Gym'`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('event_2026_12_06_8pm', now()::text)`);
    }
    // 6 Dec 2026 table time moves indoors to X-Active Gym, 5-8pm, with a group dinner after.
    // Added once, and only if nothing is already scheduled that day. A high id keeps it clear of imported events.
    const [dec6Done] = await tx.query(`SELECT 1 FROM meta WHERE key = 'event_2026_12_06'`);
    if (!dec6Done) {
      const [clash] = await tx.query(
        `SELECT 1 FROM events WHERE (starts_at AT TIME ZONE 'Australia/Sydney')::date = DATE '2026-12-06' OR id = 1206`,
      );
      if (!clash)
        await tx.query(
          `INSERT INTO events (id, slug, title, kind, starts_at, ends_at, venue, address, description)
           VALUES (1206, 'table-time-6-december-2026', 'Table Time + Group Dinner', 'training',
                   '2026-12-06T17:00:00+11:00', '2026-12-06T20:00:00+11:00',
                   'X-Active Gym', 'Group fitness studio, right next to Rhodes station',
                   $1)
           ON CONFLICT DO NOTHING`,
          [
            "This month's table time is indoors at X-Active Gym's group fitness studio, right next to Rhodes station. Pulls, technique and good company from 5 to 8pm.\n\nGroup dinner after. All welcome, whether you pulled or just came to watch.",
          ],
        );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('event_2026_12_06', now()::text)`);
    }
    // Harry's 2025 Australian Nationals 70kg left arm win, featured on his profile.
    await tx.query(
      `UPDATE pullers SET highlight_url = '/video/harry-70kg-left-2025.mp4',
         highlight_title = '70kg Left Arm Champion · 2025 Australian Nationals'
       WHERE id = 1 AND name ILIKE 'harry%' AND highlight_url IS NULL`,
    );
    // Oz's photo is a two-person selfie: centre crops on Oz (the person on the left).
    await tx.query(
      `UPDATE pullers SET photo_url = split_part(photo_url, '#', 1) || '#focus=4,38'
       WHERE id = 20 AND name ILIKE 'oz%' AND photo_url LIKE '/api/photos/0430a9d8-%'`,
    );
    // Felix opted in to reserve #017 ($2 gold coin). Once only, and only if exactly one open
    // registration is named Felix and #017 is still free.
    const [felixDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'reserve_felix_17'`);
    if (!felixDone) {
      const felix = await tx.query<{ id: number }>(
        `SELECT id FROM registrations WHERE name ILIKE 'felix%' AND puller_id IS NULL AND status <> 'archived'`,
      );
      const [clash] = await tx.query(
        `SELECT 1 FROM pullers WHERE id = 17 UNION ALL
         SELECT 1 FROM registrations WHERE requested_id = 17 AND puller_id IS NULL AND status <> 'archived'`,
      );
      if (felix.length === 1 && !clash) {
        await tx.query(`UPDATE registrations SET requested_id = 17, updated_at = now() WHERE id = $1`, [felix[0].id]);
        await tx.query(`INSERT INTO meta (key, value) VALUES ('reserve_felix_17', now()::text)`);
      }
    }
    // One-off links of member accounts to their Riser numbers. Each runs once, and only if both
    // sides match by name and neither is linked yet.
    for (const [key, handle, displayName, riserId, riserName] of ACCOUNT_LINKS) {
      const [linkDone] = await tx.query(`SELECT 1 FROM meta WHERE key = $1`, [key]);
      if (linkDone) continue;
      const [acct] = await tx.query<{ id: number }>(
        `SELECT a.id FROM accounts a
         WHERE a.handle = $1 AND a.display_name ILIKE $2
           AND NOT EXISTS (SELECT 1 FROM pullers p WHERE p.account_id = a.id)`,
        [handle, displayName],
      );
      const [riser] = await tx.query(`SELECT 1 FROM pullers WHERE id = $1 AND name ILIKE $2 AND account_id IS NULL`, [riserId, riserName]);
      if (acct && riser) {
        await tx.query(`UPDATE pullers SET account_id = $1 WHERE id = $2`, [acct.id, riserId]);
        const { awardResultsChalk } = await import("./results");
        await awardResultsChalk(tx, riserId);
        await tx.query(`INSERT INTO meta (key, value) VALUES ($1, now()::text)`, [key]);
      }
    }
    // George asked for Pin Run Level 2 unlocked on his account. Once only.
    const [l2Done] = await tx.query(`SELECT 1 FROM meta WHERE key = 'l2_unlock_george'`);
    if (!l2Done) {
      const [g] = await tx.query<{ id: number }>(`SELECT id FROM accounts WHERE handle = 'georgelu721'`);
      if (g) {
        await tx.query(`INSERT INTO pinrun_wallet (account_id, l2) VALUES ($1, true) ON CONFLICT (account_id) DO UPDATE SET l2 = true`, [g.id]);
        await tx.query(`INSERT INTO meta (key, value) VALUES ('l2_unlock_george', now()::text)`);
      }
    }
    // George asked for every Pin Run lion on his account. Once only (coins and equipped lion untouched).
    const [lionsDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'all_lions_george'`);
    if (!lionsDone) {
      const [g] = await tx.query<{ id: number }>(`SELECT id FROM accounts WHERE handle = 'georgelu721'`);
      if (g) {
        const all = ["stone", "sakura", "jade", "wave", "crystal", "flame", "thunder", "moon", "eclipse"];
        await tx.query(
          `INSERT INTO pinrun_wallet (account_id, owned) VALUES ($1, $2::text[])
           ON CONFLICT (account_id) DO UPDATE SET owned = (SELECT array_agg(DISTINCT x) FROM unnest(pinrun_wallet.owned || $2::text[]) x), updated_at = now()`,
          [g.id, all],
        );
        await tx.query(`INSERT INTO meta (key, value) VALUES ('all_lions_george', now()::text)`);
      }
    }
    // Boosts, lion upgrades and golden lions were removed: refund every Temple coin spent on them. Once only.
    const [refundDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'refund_coin_sinks'`);
    if (!refundDone) {
      const spent = await tx.query<{ account_id: number; total: number }>(
        `SELECT account_id, (-sum(amount))::int AS total FROM pinrun_tx
         WHERE amount < 0 AND (reason LIKE 'Boost:%' OR reason LIKE 'Upgrade:%' OR reason LIKE 'Golden lion:%')
         GROUP BY account_id HAVING sum(amount) < 0`,
      );
      for (const r of spent) {
        await tx.query(`UPDATE pinrun_wallet SET coins = coins + $2, updated_at = now() WHERE account_id = $1`, [r.account_id, r.total]);
        await tx.query(`INSERT INTO pinrun_tx (account_id, amount, reason) VALUES ($1, $2, 'Refund: boosts, upgrades and golden lions removed')`, [
          r.account_id,
          r.total,
        ]);
      }
      // (the columns stay, unused, if they exist)
      await tx.query(
        `DO $$ BEGIN
           IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'pinrun_wallet' AND column_name = 'boosts') THEN
             UPDATE pinrun_wallet SET boosts = '{}'::jsonb, ups = '{}'::jsonb, gold = '{}';
           END IF;
         END $$`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('refund_coin_sinks', now()::text)`);
    }
    // George asked for 88RisersTV Episodes 01 and 02 to come off the site. Hidden (not deleted), once only.
    const [epDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'tv_hide_ep1_2'`);
    if (!epDone) {
      await tx.query(
        `UPDATE tv_reels SET hidden = true WHERE url LIKE '%/reel/DdbKrJFB7cB%' OR url LIKE '%/reel/Dd0Nzb6h_SC%'`,
      );
      await tx.query(`INSERT INTO meta (key, value) VALUES ('tv_hide_ep1_2', now()::text)`);
    }
    // ...and the rest renumbered (03→01, 04→02, 05→03); the hidden two become "Old Episode". Once only.
    const [renDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'tv_renumber_eps'`);
    if (!renDone) {
      const ren: [string, string][] = [
        ["DdbKrJFB7cB", "Old Episode 01"],
        ["Dd0Nzb6h_SC", "Old Episode 02"],
        ["DeA5EcEBkFc", "Episode 01"],
        ["DeLgi4JThHG", "Episode 02"],
        ["DeXuPBfvS9-", "Episode 03"],
      ];
      for (const [code, title] of ren) await tx.query(`UPDATE tv_reels SET title = $2 WHERE url LIKE $1`, [`%/reel/${code}%`, title]);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('tv_renumber_eps', now()::text)`);
    }
    // Isaac Tang joins as Riser #010, and Supermatch #1 (8 Nov 2026: Luie Hoang beat Isaac 3-0, right arm)
    // goes on both profiles and 88RisersTV. Once only.
    const [sm1Done] = await tx.query(`SELECT 1 FROM meta WHERE key = 'sm1_luie_isaac'`);
    if (!sm1Done) {
      const video = "https://drive.google.com/file/d/15YgFbdMlP908idT7R4tfM6SHV9EgbgFN/view";
      await tx.query(
        `INSERT INTO pullers (id, name, title, joined_on) VALUES (10, 'Isaac Tang', 'Newcomer', '2026-11-08') ON CONFLICT (id) DO NOTHING`,
      );
      const [isaac] = await tx.query<{ name: string }>(`SELECT name FROM pullers WHERE id = 10`);
      const [luie] = await tx.query<{ name: string }>(`SELECT name FROM pullers WHERE id = 7`);
      if (isaac?.name === "Isaac Tang" && luie) {
        const [already] = await tx.query(`SELECT 1 FROM matches WHERE winner_id = 7 AND loser_id = 10 AND played_on = '2026-11-08'`);
        if (!already) {
          await tx.query(
            `INSERT INTO matches (played_on, arm, round, score, winner_id, loser_id, video_url, notes)
             VALUES ('2026-11-08', 'right', 'Supermatch #1', '3-0', 7, 10, $1, 'The first 88 Risers supermatch.')`,
            [video],
          );
          const { recomputeElo } = await import("./data");
          await recomputeElo(tx);
        }
        const [onTv] = await tx.query(`SELECT 1 FROM tv_reels WHERE url LIKE '%15YgFbdMlP908idT7R4tfM6SHV9EgbgFN%'`);
        if (!onTv)
          await tx.query(
            `INSERT INTO tv_reels (url, title, caption, posted_on, sort_order, hidden)
             VALUES ($1, 'Supermatch #1: Luie vs Isaac', 'Luie Hoang (#007) beats Isaac Tang (#010) 3–0, right arm. The first 88 Risers supermatch.', '2026-11-08', 0, false)`,
            [video],
          );
        await tx.query(`INSERT INTO meta (key, value) VALUES ('sm1_luie_isaac', now()::text)`);
      }
    }
    // Chalk for Supermatch #1 (Luie and Isaac), if their Riser profiles are linked to accounts; otherwise it's
    // paid the moment they're linked. Re-checked each deploy; awards never double up.
    // (Every Riser is checked: unlinked Risers hold their podium and supermatch Chalk on their profile.)
    {
      const { awardResultsChalk: award } = await import("./results");
      const all = await tx.query<{ id: number }>(`SELECT id FROM pullers`);
      for (const { id } of all) await award(tx, id);
    }
    // Supermatch #1's video moved from Google Drive (unreliable on phones) to the site itself. Once only.
    const [smVidDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'sm1_video_local'`);
    if (!smVidDone) {
      await tx.query(`UPDATE matches SET video_url = '/video/supermatch-1.mp4' WHERE video_url LIKE '%15YgFbdMlP908idT7R4tfM6SHV9EgbgFN%'`);
      await tx.query(`UPDATE tv_reels SET url = '/video/supermatch-1.mp4' WHERE url LIKE '%15YgFbdMlP908idT7R4tfM6SHV9EgbgFN%'`);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('sm1_video_local', now()::text)`);
    }
    // The November supermatch is left arm. Once only, so a later admin edit isn't overwritten.
    const [armDone] = await tx.query(`SELECT 1 FROM meta WHERE key = 'sm_arm_v1'`);
    if (!armDone) {
      await tx.query(`UPDATE supermatches SET arm = 'left' WHERE slug = 'november-2026'`);
      await tx.query(`INSERT INTO meta (key, value) VALUES ('sm_arm_v1', now()::text)`);
    }
  });
}

async function renumberFounders(tx: Db) {
  const OFFSET = 100000;
  const moved: Array<[number, number, string]> = [];
  for (const [oldId, oldName, newId, newName] of FOUNDER_RENUMBER) {
    const r = await tx.query(
      `UPDATE pullers SET id = id + ${OFFSET} WHERE id = $1 AND name = $2 AND is_founder RETURNING id`,
      [oldId, oldName],
    );
    if (r.length) moved.push([oldId, newId, newName]);
  }
  for (const [oldId, newId, newName] of moved) {
    await tx.query(`UPDATE pullers SET id = $2, name = $3 WHERE id = $1`, [oldId + OFFSET, newId, newName]);
    await tx.query(`UPDATE registrations SET puller_id = $2 WHERE puller_id = $1`, [oldId, newId]);
  }
}

async function connectPostgres(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, {
    max: Number(process.env.PG_POOL_MAX) || 3,
    prepare: false, // compatible with transaction-mode poolers (Supabase, Neon pooled)
    idle_timeout: 20,
    connect_timeout: 10, // serverless databases (Neon free tier) can take a few seconds to wake
    // The driver's default reconnect delay grows to 20s after repeated failures, which
    // stalls every later request on a warm instance. Reconnect promptly; withRetry paces us.
    backoff: () => 0.25,
    onnotice: () => {},
  });
  type Q = { unsafe: (t: string, p?: never[]) => Promise<unknown> };
  const wrap = (q: Q): Db => ({
    async query<T>(text: string, params: unknown[] = []) {
      // Multi-statement text (the schema) cannot carry parameters; use simple protocol.
      const res = params.length ? await q.unsafe(text, params as never[]) : await q.unsafe(text);
      return [...(res as Iterable<T>)];
    },
    transaction() {
      throw new Error("Nested transactions are not supported");
    },
  });
  const root = wrap(sql as unknown as Q);
  return {
    query: root.query,
    transaction: (fn) => sql.begin((tx) => fn(wrap(tx as unknown as Q))) as never,
  };
}

async function connectPglite(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdirSync } = await import("node:fs");
  // During `next build` several workers prerender in parallel; give them a throwaway database.
  const building = process.env.NEXT_PHASE === "phase-production-build";
  const dir = building || isPreview() ? "memory://" : process.env.PGLITE_DIR || "./.data/pglite";
  if (!building) mkdirSync(dir, { recursive: true });
  const pg = await PGlite.create(dir);
  type Q = Pick<typeof pg, "query" | "exec">;
  const wrap = (q: Q): Db => ({
    async query<T>(text: string, params: unknown[] = []) {
      if (!params.length && text.includes(";")) {
        const results = await q.exec(text);
        return (results.at(-1)?.rows ?? []) as T[];
      }
      return (await q.query<T>(text, params)).rows;
    },
    transaction() {
      throw new Error("Nested transactions are not supported");
    },
  });
  const root = wrap(pg);
  return {
    query: root.query,
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx))),
  };
}

/** Errors worth retrying: the connection dropped or the database is still waking up. */
function isTransient(err: unknown) {
  const code = String((err as { code?: unknown })?.code ?? "");
  return (
    /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EAI_AGAIN|CONNECTION_CLOSED|CONNECTION_ENDED|CONNECTION_DESTROYED|CONNECT_TIMEOUT)$/.test(code) ||
    /^(08|57P0[1-3])/.test(code) // connection exceptions, server shutting down / starting up
  );
}

async function withRetry<R>(fn: () => Promise<R>, attempts = 3): Promise<R> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts || !isTransient(err)) throw err;
      await new Promise((r) => setTimeout(r, 300 * 2 ** (i - 1)));
    }
  }
}

function resilient(db: Db): Db {
  return {
    query: (text, params) => withRetry(() => db.query(text, params)),
    // A transaction that failed on a dropped connection was rolled back, so it is safe to rerun.
    transaction: (fn) => withRetry(() => db.transaction(fn)),
  };
}

/** Vercel preview/development deployments. They never get the live database (see getDb). */
const isPreview = () => !!process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production";

const globalForDb = globalThis as unknown as { __risersDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!globalForDb.__risersDb) {
    globalForDb.__risersDb = (async () => {
      // Preview deployments share env vars with production, so ignore DATABASE_URL there:
      // a half-finished branch must never migrate or write to the live database.
      // Set PREVIEW_DATABASE_URL to give previews a separate Postgres; otherwise they get a
      // throwaway in-memory database with the seed data.
      const url = isPreview() ? process.env.PREVIEW_DATABASE_URL : liveDatabaseUrl();
      if (!url && process.env.VERCEL && !isPreview()) {
        throw new Error("DATABASE_URL is not set. Connect a Postgres database in Vercel → Storage.");
      }
      const db = resilient(url ? await connectPostgres(url) : await connectPglite());
      try {
        await migrate(db);
        dbHealth.migrationError = null;
      } catch (err) {
        // A failed setup step must not take the whole site down: the schema from earlier
        // releases is still there, so keep serving and try the migration again on the next
        // cold start. The error is kept for /api/db-status (admin key only).
        dbHealth.migrationError = { message: scrubDbError(err), at: new Date().toISOString() };
        console.error("migration failed", err);
      }
      return db;
    })().catch((err) => {
      globalForDb.__risersDb = undefined;
      dbHealth.connectError = { message: scrubDbError(err), at: new Date().toISOString() };
      throw err;
    });
  }
  return globalForDb.__risersDb;
}

/** What went wrong last on this server instance, for the admin-only status check. */
export const dbHealth: {
  migrationError: { message: string; at: string } | null;
  connectError: { message: string; at: string } | null;
} = { migrationError: null, connectError: null };

/** Error text without connection strings or passwords. */
export function scrubDbError(err: unknown) {
  // Minified production builds shorten class names to a letter or two; leave those off.
  const name = err instanceof Error && err.name.length > 2 && err.name !== "Error" ? `${err.name}: ` : "";
  return (err instanceof Error ? `${name}${err.message}` : String(err))
    .replace(/postgres(ql)?:\/\/\S+/gi, "postgres://[hidden]")
    .replace(/password=\S+/gi, "password=[hidden]")
    .slice(0, 600);
}

export const MIGRATION_TARGET = () => MIGRATION_MARKER;

/**
 * The live database. RISERS_DB_URL is the database connected through Vercel's Neon integration
 * with the "RISERS_DB" prefix; it wins over the older DATABASE_URL so the site can move to a new
 * database without deleting the old connection (which the import below reads from).
 */
export const liveDatabaseUrl = () =>
  process.env.RISERS_DB_URL ||
  process.env.RISERS_DB_DATABASE_URL ||
  process.env.RISERS_DB_POSTGRES_URL ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL;

/** The previous database, to import from: OLD_DATABASE_URL, or DATABASE_URL once RISERS_DB_URL replaced it. */
export function oldDatabaseUrl(): string | null {
  const named = process.env.OLD_DATABASE_URL || process.env.OLD_DATABASE;
  if (named) return named;
  const live = liveDatabaseUrl();
  const prev = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  return prev && live && prev !== live ? prev : null;
}
