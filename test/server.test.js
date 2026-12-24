import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { LIMITS, handle, tidy } from '../server/houses.js';
import { fakeCloud } from './fake-cloud.js';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const A = 'a'.repeat(43), B = 'b'.repeat(43);
const NOW = Date.parse('2026-12-25T12:00:00Z'), DAY = 24 * 3600_000;

function setup(limits = {}) {
  const env = fakeCloud();
  let now = NOW;
  const ask = (method, secret, { body, base = '', version = body && sha(body), origin = 'https://game.test', path = '/house', size } = {}) => {
    const headers = { Origin: origin, 'House-Base': base };
    if (secret) headers.Authorization = `Bearer ${secret}`;
    if (version) headers['House-Version'] = version;
    if (body) headers['Content-Length'] = String(size ?? body.length);
    return handle(new Request(`https://server.test${path}`, { method, headers, body }), env, { ...LIMITS, ...limits }, now);
  };
  return { env, ask, later: (ms) => { now += ms; }, now: () => now };
}
const inUse = (env) => env.row('SELECT bytes FROM used').bytes;

test('a house is saved, read, replaced and removed, and leaves nothing behind', async () => {
  const { env, ask } = setup();
  assert.equal((await ask('GET', A)).status, 404);
  assert.equal((await ask('PUT', A, { body: 'one' })).status, 204);
  assert.equal((await ask('PUT', A, { body: 'three', base: sha('one') })).status, 204);
  const got = await ask('GET', A);
  assert.equal(await got.text(), 'three');
  assert.equal(got.headers.get('House-Version'), sha('three'));
  assert.equal((await ask('HEAD', A)).headers.get('House-Version'), sha('three'));
  assert.equal(env.files.size, 1);
  assert.equal(inUse(env), 5);
  assert.equal((await ask('DELETE', A, { base: sha('three') })).status, 204);
  assert.equal((await ask('GET', A)).status, 404);
  assert.equal(env.files.size, 0);
  assert.equal(inUse(env), 0);
});

test('an older phone can never write over or remove newer changes', async () => {
  const { ask } = setup();
  await ask('PUT', A, { body: 'one' });
  await ask('PUT', A, { body: 'two', base: sha('one') });
  for (const base of ['', sha('one')]) {
    const res = await ask('PUT', A, { body: 'late', base });
    assert.equal(res.status, 409);
    assert.equal(res.headers.get('House-Version'), sha('two'));
    assert.equal((await ask('DELETE', A, { base })).status, 409);
  }
  assert.equal(await (await ask('GET', A)).text(), 'two');
});

test('two saves at the same moment: one wins, the other is told, nothing is left over', async () => {
  const { env, ask } = setup();
  await ask('PUT', A, { body: 'one' });
  const all = await Promise.all(['x', 'y', 'z'].map((body) => ask('PUT', A, { body, base: sha('one') })));
  assert.deepEqual(all.map((r) => r.status).sort(), [204, 409, 409]);
  assert.equal(env.files.size, 1);
  assert.equal(inUse(env), 1);
});

test('sending the same house again is fine, when the first answer got lost', async () => {
  const { env, ask } = setup();
  await ask('PUT', A, { body: 'one' });
  assert.equal((await ask('PUT', A, { body: 'one' })).status, 204);
  assert.equal(env.files.size, 1);
});

test('an upload that breaks off changes nothing and leaves nothing behind', async () => {
  const { env, ask } = setup();
  await ask('PUT', A, { body: 'one' });
  const { put } = env.BOXES;
  env.BOXES.put = async () => { throw new Error('broke off'); };
  assert.equal((await ask('PUT', A, { body: 'two', base: sha('one') })).status, 500);
  env.BOXES.put = put;
  assert.equal(await (await ask('GET', A)).text(), 'one');
  assert.equal(inUse(env), 3);
});

test('a file that has not arrived everywhere yet is not called missing', async () => {
  const { env, ask } = setup();
  await ask('PUT', A, { body: 'one' });
  env.files.clear();
  assert.equal((await ask('GET', A)).status, 503);
});

test('one secret never reaches another house, and the secret itself is not stored', async () => {
  const { env, ask } = setup();
  await ask('PUT', A, { body: 'one' });
  assert.equal((await ask('GET', B)).status, 404);
  assert.equal((await ask('GET')).status, 401);
  assert.equal((await ask('GET', 'short')).status, 401);
  assert.ok(!JSON.stringify([env.row('SELECT * FROM houses'), env.row('SELECT * FROM files'), [...env.files.keys()]]).includes(A));
});

test('only the game may use the server from a browser', async () => {
  const { ask } = setup();
  assert.equal((await ask('GET', A, { origin: 'https://evil.test' })).status, 403);
  const res = await ask('OPTIONS', null);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://game.test');
});

test('the free amounts are never passed', async () => {
  const big = setup({ house: 4 });
  assert.equal((await big.ask('PUT', A, { body: 'large' })).status, 413);

  const full = setup({ total: 10, totalForNew: 6 });
  assert.equal((await full.ask('PUT', A, { body: 'aaaaa' })).status, 204);
  assert.equal((await full.ask('PUT', B, { body: 'bbbbb' })).status, 507);
  assert.equal((await full.ask('PUT', A, { body: 'ccccc', base: sha('aaaaa') })).status, 204, 'old houses can still save');
  assert.equal(inUse(full.env), 5);

  for (const limits of [{ writes: 1 }, { made: 1 }]) {
    const day = setup(limits);
    assert.equal((await day.ask('PUT', A, { body: 'one' })).status, 204);
    assert.equal((await day.ask('PUT', B, { body: 'two' })).status, 507);
    day.later(DAY);
    assert.equal((await day.ask('PUT', B, { body: 'two' })).status, 204, 'the next day is fine');
  }

  const busy = setup({ saves: 1 });
  await busy.ask('PUT', A, { body: 'one' });
  assert.equal((await busy.ask('PUT', A, { body: 'two', base: sha('one') })).status, 429);
});

test('the daily tidy-up only removes old files that no house uses', async () => {
  const { env, ask, later, now } = setup();
  await ask('PUT', A, { body: 'one' });
  env.DB.prepare("INSERT INTO files VALUES ('lost', 4, '2026-12-25', 0, ?)").bind(NOW).run();
  env.files.set('lost', Buffer.from('lost'));
  assert.equal(await tidy(env, now()), 0);
  later(2 * DAY);
  assert.equal(await tidy(env, now()), 1);
  assert.equal(env.files.size, 1);
  assert.equal(inUse(env), 3);
  assert.equal(await (await ask('GET', A)).text(), 'one');
});
