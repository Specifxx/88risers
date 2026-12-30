# 88 Risers arm wrestling club

This is the website for 88 Risers, a social arm wrestling club in Rhodes, NSW. The club calls its members Risers and is looking for the 88th.

- [Public pages](#public-pages)
- [Admin page](#admin-page)
- [Run the site on your computer](#run-the-site-on-your-computer)
- [Deploy on Vercel](#deploy-on-vercel)
- [Set up texting](#set-up-texting)
- [How the site works](#how-the-site-works)

## Public pages

| Page | What it does |
| --- | --- |
| `/` | Introduces the club, the 88 member places, the next table time, the founders, and the FAQ. |
| `/join` | Registers a person with a name, a mobile number, and a photo. They don't need an account. If they register again with the same number, the site updates their entry. |
| `/pullers` | Lists the Riser Database. Each Riser has a permanent ID and a profile, for example `/pullers/8`. A profile shows Chalk, win and loss records, results, and match videos. |
| `/events` | Lists events. The site adds a table time on the first Sunday of each month. Calendar apps can subscribe to `/api/calendar`. |
| `/tv` | Plays 88RisersTV, the club's reels and live streams. |
| `/chalk` | Shows the season table. Risers earn Chalk, the club's season points, when they attend meets and compete. |
| `/supermatch` | Lets members use coins to pick the winner of a club match. |
| `/rewards` | Lets members spend coins on card frames, titles, club perks, and giveaway entries. |
| `/play` | Runs the arcade games Pin Run and Race to the Pin. |
| `/account` | Creates a member account with a username and a password. |
| `/log` | Holds a member's training log. |
| `/shop` | Sells club gear through PayPal. |
| `/moments` | Takes orders for 88 Moments, artwork made from event photos. |
| `/rhodes-open` | Takes entries for the Rhodes Open 2027 tournament. |
| `/waiver` | Collects signed liability waivers. |
| `/affiliates` | Gives people a discount code to share. They earn a commission on each sale. |

Coins are play money. Each member starts with 25. Nobody can buy coins or cash them out.

## Admin page

Open `https://<your-domain>/admin/<ADMIN_KEY>`. The page has no login, so anyone with the link is an admin. Share it only with organisers. To block an old link, change `ADMIN_KEY` in Vercel and redeploy.

| Tab | What you can do |
| --- | --- |
| Registrations | Review the people who registered. Add notes, archive or delete entries, copy phone numbers, or export a CSV. **Add to database** makes someone a Riser and gives them an ID. |
| Texts | Text everyone, or the people you pick, from the club's Twilio number. See the last 20 sends. [Set up texting](#set-up-texting) first. |
| Pullers | Add and edit Risers, photos, champion cards, and competition results. Link a Riser to a member account. |
| Matches | Record, edit, or delete matches. |
| Events | Publish events. To move, rename, or cancel a monthly table time, add a *Table time* event on that first Sunday. |
| 88RisersTV | Add, edit, hide, or remove reels. Set the live stream. |
| Shop | See orders, product interest, and what the club owes affiliates. |
| Coins | Run supermatches and giveaways, check reward codes, adjust coins, and reset member passwords. |
| Chalk | Open check-in for a meet, set a podium, adjust Chalk, and change the season prizes. |
| Training logs | Read and export the logs that members write. |
| Rhodes Open | See entries, mark them as paid, or remove them. |
| 88 Moments | Track artwork orders. |
| Meet notes | Hide or show notes from meets. |
| Waivers | Search the signed waivers. |
| Database | See how much space the data uses and remove data that the site no longer needs. |

If you use the CSV with another texting tool, text only the people with `yes` under `ok_to_text`.

Only admins can see phone numbers. A registration photo stays private until you add the person to the Riser Database. After that, the photo appears on their public profile.

## Run the site on your computer

You need Node 22.9 or later.

1. Install the packages with `npm install`.
2. Start the site with `npm run dev`.
3. Open http://localhost:3000 for the public site, or http://localhost:3000/admin/dev-admin for the admin page.

You don't need a database server. If `DATABASE_URL` isn't set, the site stores its data in `.data/` with PGlite, a version of Postgres that runs inside Node. To start again with a new database, stop the site and delete `.data/`.

To change a setting, copy the variable from `.env.example` to a new file named `.env.local`. Git ignores `.env.local`, so keep secrets there and never in `.env.example`.

Run these checks before you push:

| Command | What it checks |
| --- | --- |
| `npm test` | The texting code and the Chalk awards. It never sends a real text. |
| `npm run typecheck` | The TypeScript types. |
| `npm run build` | The production build. |

## Deploy on Vercel

1. Import this repository as a Vercel project.
2. Under **Storage**, create a Neon Postgres database and connect it to the project. Vercel then sets `DATABASE_URL`.
3. Under **Storage**, create a Blob store and connect it to the project. If you skip this step, photos go in the database and use its space.
4. Under **Settings**, open **Environment Variables** and add `ADMIN_KEY`. Use a long random value, for example the output of `openssl rand -base64 24 | tr -d '/+='`.
5. Add any optional variables that you need from the table below.
6. Deploy the site. It creates its own tables, so you don't need to run any SQL.
7. Open `https://<your-domain>/admin/<ADMIN_KEY>` and save the link on each organiser's phone.

| Optional variable | What it does |
| --- | --- |
| `GMAIL_USER` and `GMAIL_APP_PASSWORD` | Let the site send email, such as shop notifications. |
| `MAIL_TO` | Changes the address that receives club notifications. |
| `PREVIEW_DATABASE_URL` | Gives preview sites their own database. Without it, a preview uses temporary data. A preview never uses the live database. |
| The four `TWILIO_` variables | Turn on texting. See [Set up texting](#set-up-texting). |

The site's public address is in `lib/site.ts`.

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

## How the site works

The site uses Next.js 16 with the App Router and server actions, React 19, plain CSS, and the `postgres` driver.

**Caching.** Vercel caches most public pages and rebuilds each one at most once a minute. When an admin saves a change, the site refreshes the pages straight away. If the database is down for a short time, visitors still see the cached pages.

**Database updates.** The table definitions and one-time data steps are in `lib/db.ts`. If you change either, increase the number in `MIGRATION_MARKER`. The site then runs the whole setup again the next time it connects. Write each step so that a second run changes nothing.

**Ratings.** The site calculates an Elo rating, a score based on who beat whom, for each Riser. No page shows it at the moment. When you edit or delete a match, the site recalculates every rating. The settings are in `lib/elo.ts`.

| Folder | What it holds |
| --- | --- |
| `app/(site)/` | The public pages |
| `app/admin/[key]/` | The admin page and its server actions |
| `app/api/` | Photos, the calendar, the CSV export, and other endpoints |
| `components/` | Shared interface components |
| `lib/` | The database, queries, and club rules |
