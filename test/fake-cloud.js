// Stands in for Cloudflare in the tests: a real SQLite database in memory and storage that is a Map.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function fakeCloud() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../server/migrations/0001_start.sql', import.meta.url), 'utf8'));
  const prepare = (written) => {
    let values = [];
    // Node's SQLite does not take ?1 ?2 with a plain list of values, so write them out.
    const order = [...written.matchAll(/\?(\d+)/g)].map((m) => m[1] - 1);
    const sql = written.replace(/\?\d+/g, '?');
    const all = async () => ({ results: db.prepare(sql).all(...values).map((r) => ({ ...r })) });
    return {
      bind(...v) { values = order.length ? order.map((i) => v[i]) : v; return this; },
      all,
      first: async () => (await all()).results[0] ?? null,
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
    };
  };
  const files = new Map();
  return {
    ORIGINS: 'https://game.test http://localhost:5290',
    DB: { prepare, batch: async (all) => { for (const one of all) await one.run(); } },
    BOXES: {
      async put(name, body) { files.set(name, Buffer.from(await new Response(body).arrayBuffer())); },
      get: async (name) => (files.has(name) ? new Response(files.get(name)).body : null),
      delete: async (name) => { files.delete(name); },
    },
    files,
    row: (sql) => ({ ...db.prepare(sql).get() }),
  };
}
