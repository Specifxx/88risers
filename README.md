# 88 Risers — Arm Wrestling Club

Website for 88 Risers, a social arm wrestling club in Rhodes, NSW. We're looking for the 88th Riser.

- **Landing page** (`/`) — the club, the 88-seat member grid, champion cards, next table time with countdown, leaderboard, founders, registration, Instagram, FAQ.
- **Register** (`/join`) — name, mobile, photo (resized in the browser), optional Instagram. No accounts. Re-registering with the same number updates the entry.
- **Riser Database** (`/pullers`, `/pullers/8`) — every puller has a permanent Riser ID. Profiles show Elo, rating tier, W–L (by arm), titles, an Elo history chart and match history with embedded videos.
- **88RisersTV** (`/tv`) — the club's reels as a TV channel: featured player, channel guide, every episode. Reels are added in the admin.
- **Events** (`/events`, `/events/<slug>`) — the first-Sunday table time is generated automatically; tournaments and socials are added by admins. Past events show results with videos. `/api/calendar` serves an `.ics` file.
- **Accounts & coins** (`/account`, `/supermatch`, `/rewards`) — free member accounts (username + password). 88Risers coins are free play money: 25 to start, earned by calling supermatches (stakes pay out at the odds locked in when the bet was placed; the less-backed puller is priced higher) and the first Pin Run each day, spent on card frames, titles, the lion badge, club perks and giveaway entries. Coins can't be bought or cashed out.
- **Pin Run** (`/play`) — a one-button arm wrestling platformer with a high-score table.
- **Admin** (`/admin/<ADMIN_KEY>`) — a private link, no sign-in.

## Admin dashboard

Open `https://<site>/admin/<ADMIN_KEY>`. Anyone with the link is an admin, so share it only with organisers. To revoke it, change `ADMIN_KEY` in Vercel and redeploy.

| Tab | What you can do |
| --- | --- |
| Registrations | See sign-ups with photo, tap to call or text, copy every number at once or export a CSV for your SMS tool (only text rows where `ok_to_text` is yes), add private notes, mark as texted, archive, delete. **Add to database** turns a registrant into a puller with the next Riser ID (or one you choose). |
| Texts | Text everyone, or the people you pick, from the club's Twilio number. The list leaves out archived people and anyone marked as opted out. The tab shows the last 20 sends. The site doesn't send the same message to the same person twice within 24 hours. See [Set up texting](#set-up-texting). |
| Pullers | Edit name, nickname, title, bio, weight class, arm, Instagram; upload a headshot and a champion card image; hide from the site; renumber (matches follow). |
| Matches | Record winner/loser, event, arm, round, weight class, score, video link (YouTube, Instagram reel, TikTok, Google Drive or .mp4), title match. Elo updates for both pullers. Editing or deleting a match replays every rating from scratch. |
| Events | Publish tournaments, socials and other events. An event of type *Table time* on a first Sunday replaces that month's auto-generated session, which is how you move, rename or cancel one. |
| 88RisersTV | Paste Instagram reel links (or YouTube Shorts / TikTok) with a title, caption and date. They play on `/tv`; the lowest order number (then newest) is the featured broadcast. Hide or remove any time. |
| Shop | Everyone who registered interest in a concept product: counts per product, name, mobile (tap to call or text) and size/notes. Mark contacted or remove. Each one is also emailed to the club once `GMAIL_USER` and `GMAIL_APP_PASSWORD` are set. |
| Coins | Run supermatches (create, edit, settle the result to pay out coins, cancel with stake refunds), draw giveaway winners, check reward codes, and manage member accounts (adjust coins, reset passwords). |

Registration photos and phone numbers are only visible through the admin link. A registrant's photo becomes public once they're added to the database (it's their profile photo).

## Ratings

Elo, everyone starts at 1000, K = 32. Tiers: Prospect (<950), Riser (950+), Contender (1050+), Challenger (1150+), Elite (1250+), Champion (1350+). Ratings are marked provisional for the first 5 matches. See `lib/elo.ts` to tune.

## Develop

```bash
npm install
npm run dev
```

Open http://localhost:3000 and http://localhost:3000/admin/dev-admin. Without `DATABASE_URL` the app uses PGlite (Postgres in WebAssembly) stored in `./.data/`; delete that folder to reset. The schema is created and the eight founders (#001–#008) are seeded automatically on first run.

You need Node 22.6 or later. `npm test` runs the texting tests. It never sends a real text.

## Deploy on Vercel

1. Import this repository as a Vercel project (or connect it to the existing `88-risers` project).
2. **Storage → Create Database → Neon (Postgres)** and connect it to the project. This sets `DATABASE_URL`. (Any Postgres works: Supabase, Railway, etc.)
3. **Settings → Environment Variables**: add `ADMIN_KEY` (long and random, e.g. `openssl rand -base64 24 | tr -d '/+='`). The public address (www.88risers.com, used for the sitemap and link previews) is set in `lib/site.ts`.
4. Deploy. Tables are created on the first request.

Bookmark `https://<your-domain>/admin/<ADMIN_KEY>` on the organisers' phones.

## Set up texting

The **Send** button on the **Texts** tab stays locked until you add the four variables in step 5 and redeploy.

1. Upgrade your Twilio account. A trial account can't send custom messages.
2. In the Twilio Console, buy an Australian mobile number that can send SMS.
3. In the geo permissions for messaging, allow only Australia. The registration form accepts overseas numbers, and this setting stops you from paying to text them.
4. Create a **Standard** API key in the US1 region. Copy the secret now, because Twilio shows it once.
5. In Vercel, add these variables for **Production** only. Preview sites then can't send texts.

   | Variable | Value |
   | --- | --- |
   | `TWILIO_ACCOUNT_SID` | The account SID. It starts with `AC`. |
   | `TWILIO_API_KEY_SID` | The API key SID. It starts with `SK`. |
   | `TWILIO_API_KEY_SECRET` | The API key secret. |
   | `TWILIO_FROM` | Your Twilio number with no spaces, for example `+61412345678`. |

6. Redeploy the site.
7. On the **Texts** tab, select only yourself and send a text. Check that it arrives on your phone.

To send texts from your own computer, put the same variables in `.env.local` and restart `npm run dev`. Git ignores that file. These are real texts, and Twilio charges for them.

### Opt-outs

When someone replies STOP, Twilio blocks later texts to them from the club number. The site finds out the next time you text them from the **Texts** tab. Until then, the copy button on the **Registrations** tab includes their number, and the CSV shows `yes` for them under `ok_to_text`. Check the replies in Twilio before you use another texting tool.

To get texts again, the person must text START to the club number and then register again at `/join`.

### Delivery

"Handed to Twilio" means that Twilio accepted the text. To see if it arrived, check the message log in Twilio.

## Stack

Next.js 16 (App Router, server actions), React 19, plain CSS, `postgres` driver. Photos are stored in Postgres, so there's no separate file storage to configure.

Public pages are cached by Vercel and regenerated in the background at most once a minute; every admin change refreshes them immediately. If the database is briefly unavailable (Neon's free tier sleeps when idle), visitors keep seeing the cached pages, and database calls retry automatically.

```
app/(site)/        public pages
app/admin/[key]/   admin dashboard + server actions
app/api/           photos, calendar (.ics), CSV export
components/        UI (Slab = cased-card component with holo tilt)
lib/               db (schema + seed), data queries, Elo, schedule, phone parsing
```
