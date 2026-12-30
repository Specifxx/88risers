import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Node needs the .ts that the app's own imports leave off.
register(`data:text/javascript,export const resolve = (s, c, next) => next(/^\\.\\/\\w+$/.test(s) ? s + ".ts" : s, c);`);
// The real setup on a throwaway database: Luie (#007) beat Isaac (#010) in Supermatch #1.
for (const k of ["DATABASE_URL", "POSTGRES_URL", "RISERS_DB_URL", "RISERS_DB_DATABASE_URL", "RISERS_DB_POSTGRES_URL"]) delete process.env[k];
process.env.PGLITE_DIR = mkdtempSync(join(tmpdir(), "risers-"));
const { getDb } = await import("./db.ts");
const { awardResultsChalk } = await import("./results.ts");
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
