import "server-only";
import { liveDatabaseUrl, oldDatabaseUrl } from "./db";

/**
 * One-time copy of every table from the previous database into the live one, used when the site
 * moves to a new Neon database. Reads only from the old database (it's never changed).
 *
 * Rows are upserted by primary key, so the old data replaces the starter rows a fresh database
 * seeds itself with (founders, TV, settings) while anything created since the switch is kept.
 * Tables go in foreign-key order; a column that points at its own table (accounts.invited_by) is
 * filled in afterwards. Sequences are moved past the highest id so new rows don't collide.
 */
type Sql = import("postgres").Sql;

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

async function connect(url: string): Promise<Sql> {
  const { default: postgres } = await import("postgres");
  return postgres(url, { max: 1, prepare: false, connect_timeout: 15, idle_timeout: 5, onnotice: () => {} });
}

async function tablesInOrder(sql: Sql): Promise<string[]> {
  const tables = (
    await sql<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  ).map((r) => r.t);
  const deps = await sql<{ child: string; parent: string }[]>`
    SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.contype = 'f' AND n.nspname = 'public'`;
  const need = new Map(tables.map((t) => [t, new Set<string>()]));
  for (const d of deps) {
    const child = d.child.replace(/"/g, "");
    const parent = d.parent.replace(/"/g, "");
    if (child !== parent && need.has(child) && need.has(parent)) need.get(child)!.add(parent);
  }
  const out: string[] = [];
  const done = new Set<string>();
  while (out.length < tables.length) {
    const ready = tables.filter((t) => !done.has(t) && [...need.get(t)!].every((p) => done.has(p)));
    if (!ready.length) {
      out.push(...tables.filter((t) => !done.has(t))); // a cycle: fall back to name order
      break;
    }
    for (const t of ready.sort()) {
      out.push(t);
      done.add(t);
    }
  }
  return out;
}

export type ImportResult = { tables: { name: string; rows: number }[]; skipped: string[] };

export async function importFromOldDatabase(): Promise<ImportResult> {
  const oldUrl = oldDatabaseUrl();
  const newUrl = liveDatabaseUrl();
  if (!oldUrl) throw new Error("No old database is set (OLD_DATABASE_URL, or DATABASE_URL alongside RISERS_DB_URL).");
  if (!newUrl) throw new Error("No live database is set.");
  if (oldUrl === newUrl) throw new Error("The old and live database are the same.");
  const src = await connect(oldUrl);
  const dst = await connect(newUrl);
  const result: ImportResult = { tables: [], skipped: [] };
  try {
    const order = await tablesInOrder(src);
    const liveTables = new Set(
      (await dst<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public'`).map((r) => r.t),
    );
    for (const table of order) {
      if (!liveTables.has(table)) {
        result.skipped.push(table);
        continue;
      }
      const srcCols = (await src<{ c: string }[]>`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table} ORDER BY ordinal_position`).map((r) => r.c);
      const dstCols = new Set((await dst<{ c: string }[]>`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`).map((r) => r.c));
      const cols = srcCols.filter((c) => dstCols.has(c));
      const pk = (
        await dst<{ c: string }[]>`
          SELECT a.attname AS c FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
          WHERE i.indrelid = ${`public.${q(table)}`}::regclass AND i.indisprimary`
      ).map((r) => r.c);
      const selfRef = (
        await dst<{ c: string }[]>`
          SELECT a.attname AS c FROM pg_constraint k
          JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY(k.conkey)
          WHERE k.contype = 'f' AND k.conrelid = ${`public.${q(table)}`}::regclass AND k.confrelid = k.conrelid`
      ).map((r) => r.c);

      const colList = cols.map(q).join(", ");
      // A live row holding the same unique value (e.g. a Chalk award's ref) under a different id is a
      // duplicate of an old row: clear it so the old row takes its place instead of failing the import.
      if (pk.length) {
        const uniques = (
          await dst<{ cols: string[] }[]>`
            SELECT array_agg(a.attname::text ORDER BY a.attnum) AS cols FROM pg_index i
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
            WHERE i.indrelid = ${`public.${q(table)}`}::regclass AND i.indisunique AND NOT i.indisprimary
            GROUP BY i.indexrelid`
        )
          .map((r) => r.cols)
          .filter((u) => u.every((c) => cols.includes(c)));
        for (const u of uniques) {
          const keyCols = [...new Set([...u, ...pk])];
          const oldKeys = (await src.unsafe(`SELECT ${keyCols.map(q).join(", ")} FROM public.${q(table)}`)) as Record<string, unknown>[];
          for (const o of oldKeys) {
            if (u.some((c) => o[c] == null)) continue;
            const params = [...u.map((c) => o[c]), ...pk.map((c) => o[c])];
            const sameU = u.map((c, i) => `${q(c)} = $${i + 1}`).join(" AND ");
            const otherPk = pk.map((c, i) => `${q(c)} IS DISTINCT FROM $${u.length + i + 1}`).join(" OR ");
            await dst.unsafe(`DELETE FROM public.${q(table)} WHERE ${sameU} AND (${otherPk})`, params as never[]);
          }
        }
      }
      const nonPk = cols.filter((c) => !pk.includes(c));
      const conflict = pk.length
        ? nonPk.length
          ? `ON CONFLICT (${pk.map(q).join(", ")}) DO UPDATE SET ${nonPk.map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(", ")}`
          : `ON CONFLICT (${pk.map(q).join(", ")}) DO NOTHING`
        : "ON CONFLICT DO NOTHING";
      const batchSize = cols.includes("data") ? 10 : 200; // photos carry image bytes
      let rows = 0;
      const deferred: Record<string, unknown>[] = [];

      const cursor = src.unsafe(`SELECT ${colList} FROM public.${q(table)}`).cursor(batchSize);
      for await (const batch of cursor) {
        for (const row of batch as Record<string, unknown>[]) {
          if (selfRef.length && pk.length) {
            deferred.push(Object.fromEntries([...pk, ...selfRef].map((c) => [c, row[c]])));
            for (const c of selfRef) row[c] = null;
          }
        }
        const params: unknown[] = [];
        const values = (batch as Record<string, unknown>[])
          .map((row) => `(${cols.map((c) => (params.push(row[c]), `$${params.length}`)).join(", ")})`)
          .join(", ");
        await dst.unsafe(`INSERT INTO public.${q(table)} (${colList}) VALUES ${values} ${conflict}`, params as never[]);
        rows += batch.length;
      }
      for (const d of deferred) {
        const params = [...selfRef.map((c) => d[c]), ...pk.map((c) => d[c])];
        const set = selfRef.map((c, i) => `${q(c)} = $${i + 1}`).join(", ");
        const where = pk.map((c, i) => `${q(c)} = $${selfRef.length + i + 1}`).join(" AND ");
        await dst.unsafe(`UPDATE public.${q(table)} SET ${set} WHERE ${where}`, params as never[]);
      }
      // keep serial ids ahead of the imported rows
      for (const c of cols) {
        const [{ seq }] = await dst<{ seq: string | null }[]>`SELECT pg_get_serial_sequence(${`public.${q(table)}`}, ${c}) AS seq`;
        if (seq) await dst.unsafe(`SELECT setval('${seq.replace(/'/g, "''")}', greatest((SELECT coalesce(max(${q(c)}), 0) FROM public.${q(table)}), 1))`);
      }
      result.tables.push({ name: table, rows });
    }
  } finally {
    await src.end({ timeout: 5 }).catch(() => {});
    await dst.end({ timeout: 5 }).catch(() => {});
  }
  return result;
}

export type ImportCheck = {
  table: string;
  oldRows: number;
  liveRows: number;
  sameIdSameData: number;
  sameIdDifferent: { id: string; live: string; old: string }[];
  uniqueClashes: { key: string; value: string; oldId: string; liveId: string }[];
  notInLive?: boolean;
};

/**
 * Read-only dry run of importFromOldDatabase: for each table, which live rows share an id with an
 * old row but hold different data (the import would overwrite them), and which old rows would hit
 * a unique value (like a handle or phone) that a different live row already has.
 */
export async function checkOldDatabaseImport(): Promise<ImportCheck[]> {
  const oldUrl = oldDatabaseUrl();
  const newUrl = liveDatabaseUrl();
  if (!oldUrl || !newUrl || oldUrl === newUrl) throw new Error("Old and live databases aren't both set.");
  const src = await connect(oldUrl);
  const dst = await connect(newUrl);
  const out: ImportCheck[] = [];
  const show = (r: Record<string, unknown>) =>
    Object.entries(r)
      .filter(([k]) => !["data", "password_hash", "token", "salt"].includes(k))
      .map(([k, v]) => `${k}=${v instanceof Date ? v.toISOString() : String(v ?? "").slice(0, 40)}`)
      .join(" ")
      .slice(0, 300);
  try {
    const order = await tablesInOrder(src);
    const liveTables = new Set(
      (await dst<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public'`).map((r) => r.t),
    );
    for (const table of order) {
      if (!liveTables.has(table)) {
        out.push({ table, oldRows: 0, liveRows: 0, sameIdSameData: 0, sameIdDifferent: [], uniqueClashes: [], notInLive: true });
        continue;
      }
      const srcCols = (await src<{ c: string }[]>`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`).map((r) => r.c);
      const dstCols = new Set((await dst<{ c: string }[]>`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`).map((r) => r.c));
      const cols = srcCols.filter((c) => dstCols.has(c) && c !== "data");
      const pk = (
        await dst<{ c: string }[]>`
          SELECT a.attname AS c FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
          WHERE i.indrelid = ${`public.${q(table)}`}::regclass AND i.indisprimary`
      ).map((r) => r.c);
      const uniques = (
        await dst<{ cols: string[] }[]>`
          SELECT array_agg(a.attname::text ORDER BY a.attnum) AS cols FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
          WHERE i.indrelid = ${`public.${q(table)}`}::regclass AND i.indisunique AND NOT i.indisprimary
          GROUP BY i.indexrelid`
      )
        .map((r) => r.cols)
        .filter((u) => u.every((c) => cols.includes(c)));
      const colList = cols.map(q).join(", ");
      const oldRows = (await src.unsafe(`SELECT ${colList} FROM public.${q(table)}`)) as Record<string, unknown>[];
      const liveRows = (await dst.unsafe(`SELECT ${colList} FROM public.${q(table)}`)) as Record<string, unknown>[];
      const key = (r: Record<string, unknown>, ks: string[]) => ks.map((k) => JSON.stringify(r[k] instanceof Date ? (r[k] as Date).toISOString() : r[k])).join("|");
      const norm = (r: Record<string, unknown>) =>
        JSON.stringify(cols.map((c) => (r[c] instanceof Date ? (r[c] as Date).toISOString() : r[c] instanceof Uint8Array ? `bytes${(r[c] as Uint8Array).length}` : r[c])));
      const check: ImportCheck = { table, oldRows: oldRows.length, liveRows: liveRows.length, sameIdSameData: 0, sameIdDifferent: [], uniqueClashes: [] };
      if (pk.length) {
        const live = new Map(liveRows.map((r) => [key(r, pk), r]));
        for (const o of oldRows) {
          const l = live.get(key(o, pk));
          if (!l) continue;
          if (norm(l) === norm(o)) check.sameIdSameData++;
          else check.sameIdDifferent.push({ id: key(o, pk), live: show(l), old: show(o) });
        }
        for (const u of uniques) {
          const liveByU = new Map(liveRows.map((r) => [key(r, u), key(r, pk)]));
          for (const o of oldRows) {
            if (u.some((c) => o[c] == null)) continue;
            const liveId = liveByU.get(key(o, u));
            if (liveId && liveId !== key(o, pk)) check.uniqueClashes.push({ key: u.join("+"), value: key(o, u), oldId: key(o, pk), liveId });
          }
        }
      }
      out.push(check);
    }
  } finally {
    await src.end({ timeout: 5 }).catch(() => {});
    await dst.end({ timeout: 5 }).catch(() => {});
  }
  return out;
}
