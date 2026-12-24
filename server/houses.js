// Keeps locked houses online. It never sees a key, a house name or anything inside
// a house: the game locks the house first and only sends the locked box.
//
//   GET    /house   the locked box, with its version in House-Version
//   HEAD   /house   only the version
//   PUT    /house   save. House-Base: the version this one follows ('' for a new house)
//   DELETE /house   remove. House-Base: the version that may be removed
//
// Which house it is comes from a secret that the game makes from the key
// ("Authorization: Bearer …"). Only a fingerprint of that secret is stored.

const MB = 1024 * 1024;

// Just inside what Cloudflare's free plan gives (1 GB and 1000 saves a day in KV). At its
// own limits that plan stops with an error; it does not charge. Do not move the houses to
// R2 without thinking of that: R2 does charge.
export const LIMITS = {
  house: 20 * MB,         // one locked house
  total: 900 * MB,        // everything together
  totalForNew: 800 * MB,  // the last part is kept for houses that are already here
  writes: 900,            // saves a day, everyone together
  made: 200,              // new houses a day
  saves: 200,             // saves a day for one house
};

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const no = (status, why, headers) => Response.json({ why }, { status, headers });

const find = (env, id) => env.DB.prepare('SELECT version, file, day, saves FROM houses WHERE id = ?').bind(id).first();

/** The file goes first and its row last, so the space in use is never counted too low. */
async function drop(env, names) {
  if (!names.length) return;
  for (const name of names) await env.BOXES.delete(name);
  await env.DB.batch(names.map((name) => env.DB.prepare('DELETE FROM files WHERE name = ?').bind(name)));
}

async function get(env, id, bodyless) {
  // The file can be replaced between the two steps, so look once more.
  for (let i = 0; i < 2; i++) {
    const house = await find(env, id);
    if (!house) return no(404, 'none');
    const headers = { 'House-Version': house.version, 'Content-Type': 'application/json' };
    if (bodyless) return new Response(null, { headers });
    const box = await env.BOXES.get(house.file, 'stream');
    if (box) return new Response(box, { headers });
  }
  return no(503, 'soon'); // a new file can take a minute to reach every part of the world
}

async function put(env, id, request, limits, now) {
  const base = request.headers.get('House-Base') ?? '', version = request.headers.get('House-Version') ?? '';
  const size = Number(request.headers.get('Content-Length'));
  if (!/^[0-9a-f]{64}$/.test(version) || !request.body || !(size > 0)) return no(400, 'request');
  if (size > limits.house) return no(413, 'big');

  const day = new Date(now).toISOString().slice(0, 10);
  const answer = (house) => (house?.version === version
    ? new Response(null, { status: 204, headers: { 'House-Version': version } }) // it already arrived
    : no(409, 'changed', { 'House-Version': house?.version ?? '' }));

  const house = await find(env, id);
  if (house?.version === version || (house?.version ?? '') !== base) return answer(house);
  const saves = house?.day === day ? house.saves : 0;
  if (saves >= limits.saves) return no(429, 'busy');

  // Take the space first. This is one step, so many saves at once cannot pass the limit together.
  const file = `${id}/${crypto.randomUUID()}`, first = house ? 0 : 1;
  const room = await env.DB.prepare(`
    INSERT INTO files (name, size, day, first, at)
    SELECT ?1, ?2, ?3, ?4, ?5 FROM used
    WHERE bytes + ?2 <= ?6 AND (day <> ?3 OR (writes < ?7 AND made + ?4 <= ?8))
    RETURNING name`)
    .bind(file, size, day, first, now, first ? limits.totalForNew : limits.total, limits.writes, limits.made).first();
  if (!room) return no(507, 'full');

  let done = false;
  try {
    await env.BOXES.put(file, request.body);
    const result = await (house
      ? env.DB.prepare('UPDATE houses SET version = ?, file = ?, day = ?, saves = ? WHERE id = ? AND version = ?')
        .bind(version, file, day, saves + 1, id, base)
      : env.DB.prepare('INSERT INTO houses (id, version, file, day, saves) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO NOTHING')
        .bind(id, version, file, day)).run();
    done = result.meta.changes > 0;
  } catch (err) {
    // Not sure whether it was written: look, and only clean up if it was not.
    done = (await find(env, id))?.file === file;
    if (!done) {
      await drop(env, [file]).catch(() => {}); // the daily tidy-up gets what is left
      return no(500, 'failed');
    }
  }
  if (!done) {
    await drop(env, [file]);
    return answer(await find(env, id));
  }
  if (house) await drop(env, [house.file]).catch(() => {});
  return new Response(null, { status: 204, headers: { 'House-Version': version } });
}

async function remove(env, id, request) {
  const base = request.headers.get('House-Base') ?? '';
  const gone = await env.DB.prepare('DELETE FROM houses WHERE id = ? AND version = ? RETURNING file').bind(id, base).first();
  if (gone) {
    await drop(env, [gone.file]).catch(() => {});
    return new Response(null, { status: 204 });
  }
  const house = await find(env, id);
  return house ? no(409, 'changed', { 'House-Version': house.version }) : no(404, 'none');
}

/** Files that no house uses and that are too old to be a save on its way. */
export async function tidy(env, now) {
  const { results } = await env.DB.prepare(`
    SELECT name FROM files WHERE at < ? AND name NOT IN (SELECT file FROM houses) LIMIT 40`)
    .bind(now - 24 * 3600_000).all();
  await drop(env, results.map((f) => f.name));
  return results.length;
}

async function answer(request, env, limits, now) {
  if (new URL(request.url).pathname !== '/house') return no(404, 'path');
  const secret = /^Bearer ([\w-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!secret) return no(401, 'key');
  const id = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
  switch (request.method) {
    case 'GET': return get(env, id);
    case 'HEAD': return get(env, id, true);
    case 'PUT': return put(env, id, request, limits, now);
    case 'DELETE': return remove(env, id, request);
    default: return no(405, 'method');
  }
}

export async function handle(request, env, limits = LIMITS, now = Date.now()) {
  const origin = request.headers.get('Origin');
  const known = origin && env.ORIGINS.split(' ').includes(origin);
  if (origin && !known) return no(403, 'origin');

  let res;
  if (request.method === 'OPTIONS') {
    res = new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Methods': 'GET, HEAD, PUT, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, House-Base, House-Version',
      'Access-Control-Max-Age': '7200',
    } });
  } else {
    try {
      res = await answer(request, env, limits, now);
    } catch {
      res = no(500, 'failed');
    }
  }
  if (known) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    res.headers.set('Access-Control-Expose-Headers', 'House-Version');
  }
  res.headers.set('Vary', 'Origin');
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  return res;
}
