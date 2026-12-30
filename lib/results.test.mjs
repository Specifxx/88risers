import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

// Node needs the .ts that the app's own imports leave off.
register(`data:text/javascript,export const resolve = (s, c, next) => next(/^\\.\\/\\w+$/.test(s) ? s + ".ts" : s, c);`);
// The real setup on a throwaway database: Luie (#007) beat Isaac (#010) in Supermatch #1.
for (const k of ["DATABASE_URL", "POSTGRES_URL", "RISERS_DB_URL", "RISERS_DB_DATABASE_URL", "RISERS_DB_POSTGRES_URL"]) delete process.env[k];
process.env.NEXT_PHASE = "phase-production-build"; // keeps the database in memory
const { getDb } = await import("./db.ts");
const { awardResultsChalk, redoMatchChalk } = await import("./results.ts");
const db = await getDb();
const [{ id: account }] = await db.query(`INSERT INTO accounts (handle, display_name, pass_hash) VALUES ('luie_t', 'Luie', 'x') RETURNING id`);
const link = (to) => db.query(`UPDATE pullers SET account_id = $1 WHERE id = 7`, [to]);
const total = async (puller) =>
  (await db.query(`SELECT coalesce(sum(amount), 0)::int AS n FROM chalk_tx WHERE ref LIKE 'match-sm:%' AND (puller_id = $1 OR account_id = $2)`, [puller, puller === 7 ? account : null]))[0].n;

test("unlinking a Riser never pays the same Chalk again", async () => {
  const once = await total(7);
  assert.ok(once > 0);
  // held on the profile first, then moved to the account
  await link(account);
  await awardResultsChalk(db, 7);
  await link(null);
  assert.equal(await awardResultsChalk(db, 7), 0);
  assert.equal(await total(7), once);
  // paid straight to the account
  await db.query(`DELETE FROM chalk_tx WHERE account_id = $1`, [account]);
  await link(account);
  assert.equal(await awardResultsChalk(db, 7), 1);
  await link(null);
  assert.equal(await awardResultsChalk(db, 7), 0);
  assert.equal(await total(7), once);
});

test("the other puller and new results are still paid", async () => {
  await db.query(`DELETE FROM chalk_tx WHERE puller_id = 10`);
  assert.equal(await awardResultsChalk(db, 10), 1);
  await db.query(`INSERT INTO comp_results (puller_id, event, place, season) VALUES (7, 'Test Open', 1, 2026)`);
  assert.equal(await awardResultsChalk(db, 7), 1);
  assert.equal(await awardResultsChalk(db, 7), 0);
});

test("correcting a supermatch corrects its Chalk", async () => {
  const chalk = () => db.query(`SELECT puller_id, account_id, amount FROM chalk_tx WHERE ref LIKE 'match-sm:%' ORDER BY amount DESC`);
  const [m] = await db.query(`SELECT id FROM matches WHERE round ILIKE 'Supermatch%'`);
  // Luie was paid as the winner on his account, then unlinked
  await db.query(`DELETE FROM chalk_tx WHERE ref LIKE 'match-sm:%'`);
  await link(account);
  await awardResultsChalk(db, 7);
  await link(null);
  await db.query(`UPDATE matches SET winner_id = 10, loser_id = 7 WHERE id = $1`, [m.id]);
  await redoMatchChalk(db, m.id, [10, 7]);
  const rows = await chalk();
  assert.deepEqual(rows.map((r) => [r.puller_id, r.account_id]), [[10, null], [7, null]]);
  assert.ok(rows[0].amount > rows[1].amount);
  await awardResultsChalk(db, 7);
  assert.equal((await chalk()).length, 2);
  // it wasn't a supermatch after all
  await db.query(`UPDATE matches SET round = 'Final' WHERE id = $1`, [m.id]);
  await redoMatchChalk(db, m.id, [10, 7]);
  assert.equal((await chalk()).length, 0);
});
