import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { SMS_FOOTER, recentTexts, smsProblem, textPeople } from "./sms.ts";

// The real table definitions, so the test breaks if they drift.
const schema = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
const table = (name) => schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
const pg = await PGlite.create("memory://");
await pg.exec(["photos", "registrations", "sms_log"].map(table).join("\n"));
const wrap = (q) => ({ query: async (text, params) => (await q.query(text, params)).rows, transaction: (fn) => pg.transaction((tx) => fn(wrap(tx))) });
const db = wrap(pg);

let calls, reply;
const ok = () => Response.json({ sid: "SM1" }, { status: 201 });
const bad = (code) => Response.json({ code, message: `error ${code}` }, { status: 400 });
const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
const status = async (id) => (await db.query(`SELECT status FROM sms_log WHERE registration_id = $1 ORDER BY created_at DESC LIMIT 1`, [id]))[0]?.status;
console.error = () => {};

beforeEach(async () => {
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_API_KEY_SID: "SK1", TWILIO_API_KEY_SECRET: "s", TWILIO_FROM: "+61400000000" });
  await pg.exec(`TRUNCATE registrations, sms_log RESTART IDENTITY CASCADE;
    INSERT INTO registrations (name, phone) SELECT 'P' || n, '+' || n FROM generate_series(1, 25) n`);
  calls = [];
  reply = ok;
  globalThis.fetch = async (url, { body, headers }) => {
    assert.match(url, /\/Accounts\/AC1\//);
    assert.equal(headers.Authorization, `Basic ${btoa("SK1:s")}`);
    calls.push(body);
    return reply(Number(body.get("To")));
  };
});

test("needs every setting and a real +61 number", () => {
  assert.equal(smsProblem(), null);
  process.env.TWILIO_API_KEY_SECRET = "";
  assert.match(smsProblem(), /TWILIO_API_KEY_SECRET/);
  process.env.TWILIO_API_KEY_SECRET = "s";
  for (const from of ["", "88RISERS", "0412 345 678"]) {
    process.env.TWILIO_FROM = from;
    assert.match(smsProblem(), /TWILIO_FROM/);
  }
});

test("texts everyone once, reports and saves each outcome", async () => {
  reply = (n) => {
    if (n === 2) return bad(21610);
    if (n === 3) return bad(21614);
    if (n === 4) throw new Error("timeout");
    if (n === 5) return new Response("oops", { status: 503 });
    return ok();
  };
  await db.query(`UPDATE registrations SET sms_consent = false WHERE id = 24`);
  await db.query(`UPDATE registrations SET status = 'archived' WHERE id = 25`);
  const r = await textPeople(db, [1, ...ids(25)], "Meet Sunday");
  assert.equal(calls.length, 23);
  assert.equal(new Set(calls.map((c) => c.get("To"))).size, 23);
  assert.equal(calls[0].get("Body"), "Meet Sunday" + SMS_FOOTER);
  assert.equal(calls[0].get("SmartEncoded"), "true");
  assert.equal(r.sent, 19);
  assert.deepEqual(r.retry, [3]);
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map(status)), ["sent", "stopped", "failed", "unsure", "unsure"]);
  assert.equal((await db.query(`SELECT sms_consent FROM registrations WHERE id = 2`))[0].sms_consent, false);
  const [send] = await recentTexts(db);
  assert.equal(send.people.length, 23);
});

test("sending the same message again only reaches people it definitely missed", async () => {
  reply = (n) => (n === 3 ? bad(21614) : ok());
  await textPeople(db, ids(12), "Hi");
  calls = [];
  reply = ok;
  const again = await textPeople(db, ids(13), "Hi");
  assert.deepEqual(calls.map((c) => Number(c.get("To"))).sort((a, b) => a - b), [3, 13]);
  assert.equal(again.problems.length, 11);
  assert.deepEqual(again.retry, []);
  assert.equal((await textPeople(db, [1], "Different")).sent, 1);
  await db.query(`UPDATE sms_log SET created_at = now() - interval '25 hours'`);
  assert.equal((await textPeople(db, [1], "Hi")).sent, 1);
});

test("two sends at once text each person once", async () => {
  const both = await Promise.all([textPeople(db, ids(25), "Hi"), textPeople(db, ids(25), "Hi")]);
  assert.equal(calls.length, 25);
  assert.equal(both[0].sent + both[1].sent, 25);
});

test("stops when Twilio is down and keeps the rest safe to retry", async () => {
  reply = () => new Response("", { status: 503 });
  const r = await textPeople(db, ids(25), "Hi");
  assert.equal(calls.length, 10);
  assert.deepEqual(r.retry, ids(25).slice(10));
  assert.match(r.error, /isn't answering/);
});

test("sends nothing when the history can't be saved", async () => {
  const r = await textPeople({ ...db, transaction: async () => { throw new Error("full"); } }, ids(12), "Hi");
  assert.equal(calls.length, 0);
  assert.deepEqual(r.retry, ids(12));
});
