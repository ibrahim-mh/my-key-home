import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LIMITS, handle } from '../server/houses.js';
import { SERVER } from '../app/src/server.js';
import { MOST, addressOf, createOnline } from '../app/src/online.js';
import { changeKey, createLock, isMadeKey, makeKey, seal, unseal } from '../app/src/crypto.js';
import { fakeCloud } from './fake-cloud.js';

/** The same promises as app/src/store.js, in memory. */
function fakeStore() {
  const all = new Map();
  const store = {
    all,
    read: async (id) => all.get(id),
    load: async (id) => all.get(id)?.sealed,
    withPlace: async (place) => [...all.values()].find((h) => h.online?.place === place),
    async create(name, sealed, { key, online } = {}) {
      const id = crypto.randomUUID();
      all.set(id, { id, name, sealed, key, online, edits: 1 });
      return id;
    },
    async patch(id, part) {
      const h = all.get(id);
      all.set(id, { ...h, ...(typeof part === 'function' ? part(h) : part) });
    },
    async replace(id, before, sealed, key, more) {
      const h = all.get(id);
      if (h.sealed !== before) throw new Error('changed');
      all.set(id, { ...h, ...more, sealed, key, edits: h.edits + 1 });
    },
  };
  return store;
}

function device(env) {
  const store = fakeStore(), net = { up: true, loseAnswer: false, asked: [] };
  const online = createOnline({ server: 'https://server.test', store, fetch: async (url, init) => {
    if (!net.up) throw new TypeError('no internet');
    net.asked.push([url, init]);
    const headers = { ...init.headers, Origin: 'https://game.test' };
    if (init.body) headers['Content-Length'] = String(init.body.length);
    const res = await handle(new Request(url, { method: init.method, headers, body: init.body }), env);
    if (net.loseAnswer) throw new TypeError('lost');
    return res;
  } });
  const write = async (id, words) => { // what the game does when something changes
    const h = await store.read(id), { lock, house } = await unseal(h.key, h.sealed);
    const sealed = await seal(lock, { ...house, words });
    await store.patch(id, { sealed, edits: h.edits + 1 });
  };
  const words = async (id) => { const h = await store.read(id); return (await unseal(h.key, h.sealed)).house.words; };
  return { store, net, online, write, words };
}
async function withHouse(env, name = 'Rose house') {
  const d = device(env), key = makeKey();
  const id = await d.store.create(name, await seal(await createLock(key), { words: 'first' }), { key });
  return { ...d, key, id, address: await addressOf(key) };
}

test('a house kept online opens on another device with only the key, name and all', async () => {
  const env = fakeCloud(), a = await withHouse(env), b = device(env);
  await a.online.start(a.id, a.key);
  await a.write(a.id, 'second');
  assert.equal(await a.online.due(a.id), true);
  await a.online.push(a.id, a.address);
  assert.equal(await a.online.due(a.id), false);

  const id = await b.online.bring(a.key, true);
  assert.equal((await b.store.read(id)).name, 'Rose house');
  assert.equal(await b.words(id), 'second');
  assert.equal(await b.online.bring(a.key, true), id, 'asking twice does not make a second house');
  await assert.rejects(b.online.bring(makeKey(), true), { code: 'NONE' });
  await assert.rejects(b.online.bring('my cat', true), { code: 'KEY' });
});

test('the key, the name and the writing are never sent', async () => {
  const env = fakeCloud(), a = await withHouse(env);
  await a.online.start(a.id, a.key);
  await a.write(a.id, 'secret words');
  await a.online.push(a.id, a.address);
  const sent = JSON.stringify(a.net.asked) + [...env.files.values()].join() + JSON.stringify(env.row('SELECT * FROM houses'));
  for (const s of [a.key, a.key.replaceAll('-', ''), 'Rose', 'secret words', 'first']) assert.ok(!sent.includes(s), s);
});

test('changes go both ways', async () => {
  const env = fakeCloud(), a = await withHouse(env), b = device(env);
  await a.online.start(a.id, a.key);
  const id = await b.online.bring(a.key, true);
  await b.write(id, 'from b');
  await b.online.push(id, a.address);
  assert.equal(await a.online.pull(a.id, a.key), 'updated');
  assert.equal(await a.words(a.id), 'from b');
  assert.equal(await a.online.pull(a.id, a.key), 'same');
  assert.equal(await a.online.due(a.id), false);
});

test('changed on two devices: nothing is lost, there are two houses', async () => {
  const env = fakeCloud(), a = await withHouse(env), b = device(env);
  await a.online.start(a.id, a.key);
  const id = await b.online.bring(a.key, true);
  await b.write(id, 'from b');
  await b.online.push(id, a.address);
  await a.write(a.id, 'from a');
  await assert.rejects(a.online.push(a.id, a.address), { code: 'CHANGED' });
  assert.equal(await a.online.pull(a.id, a.key), 'both');
  assert.equal(await a.words(a.id), 'from b');
  const other = [...a.store.all.values()].find((h) => h.id !== a.id);
  assert.equal(await a.words(other.id), 'from a');
  assert.equal(other.name, 'Rose house (this device)');
  assert.equal(other.online, undefined);
  await assert.rejects(a.online.start(other.id, a.key), { code: 'TWICE' });
});

test('an upload whose answer got lost is not mistaken for another device', async () => {
  const env = fakeCloud(), a = await withHouse(env);
  await a.online.start(a.id, a.key);
  await a.write(a.id, 'second');
  a.net.loseAnswer = true;
  await assert.rejects(a.online.push(a.id, a.address), { code: 'OFFLINE' });
  a.net.loseAnswer = false;
  await a.write(a.id, 'third');
  assert.equal(await a.online.pull(a.id, a.key), 'same');
  await a.online.push(a.id, a.address);
  assert.equal(a.store.all.size, 1);
  assert.equal(await device(env).online.bring(a.key, true).then(() => 'found'), 'found');
});

test('a damaged online copy is never taken over', async () => {
  const env = fakeCloud(), a = await withHouse(env), b = device(env);
  await a.online.start(a.id, a.key);
  const id = await b.online.bring(a.key, true);
  await b.write(id, 'newer');
  await b.online.push(id, a.address);
  for (const name of env.files.keys()) env.files.set(name, env.files.get(name).subarray(0, 50));
  await assert.rejects(a.online.pull(a.id, a.key), { code: 'OFFLINE' });
  assert.equal(await a.words(a.id), 'first');
});

test('without internet nothing here changes, and starting can be tried again', async () => {
  const env = fakeCloud(), a = await withHouse(env);
  a.net.up = false;
  await assert.rejects(a.online.start(a.id, a.key), { code: 'OFFLINE' });
  assert.equal((await a.store.read(a.id)).online, undefined);
  assert.equal(await a.words(a.id), 'first');
  a.net.up = true;
  await a.online.start(a.id, a.key);
  assert.equal(env.files.size, 1);
});

test('taken off the internet: gone there, still here on every device', async () => {
  const env = fakeCloud(), a = await withHouse(env), b = device(env);
  await a.online.start(a.id, a.key);
  const id = await b.online.bring(a.key, true);
  await b.write(id, 'newer');
  await b.online.push(id, a.address);
  await a.online.stop(a.id, a.key);
  assert.equal(env.files.size, 0);
  assert.equal(await a.words(a.id), 'newer', 'the newest changes came along first');
  assert.equal(await b.online.pull(id, a.key), 'gone');
  assert.equal(await b.words(id), 'newer');
  assert.equal((await b.store.read(id)).online, undefined);
});

test('a new key moves the online copy, and the old key finds nothing', async () => {
  const env = fakeCloud(), a = await withHouse(env), key = makeKey();
  await a.online.start(a.id, a.key);
  const sealed = await a.store.load(a.id), online = await a.online.moved(a.id, a.key, key);
  await a.store.replace(a.id, sealed, (await changeKey(a.key, key, sealed)).sealed, key, { online });
  await a.online.push(a.id, await addressOf(key));
  assert.equal(await a.online.due(a.id), false);
  assert.equal(env.files.size, 1);
  await assert.rejects(device(env).online.bring(a.key, true), { code: 'NONE' });
  await device(env).online.bring(key, true);
});

test('a key someone made up can be guessed, so it never goes online', async () => {
  const env = fakeCloud(), a = await withHouse(env);
  await assert.rejects(a.online.start(a.id, 'my cat is called Tom'), { code: 'KEY' });
  for (let i = 0; i < 50; i++) assert.ok(isMadeKey(makeKey()));
  for (const bad of ['', '-'.repeat(24), 'k7qm-2f9d-xa4t-8rwe-51nc', 'K7QM-2F9D-XA4T-8RWE-51NCC']) assert.ok(!isMadeKey(bad));
});

test('the address of a key never changes, or online houses could not be found again', async () => {
  assert.equal(await addressOf('K7QM-2F9D-XA4T-8RWE-51NC'), '4qJQd0aycMKLodr3AK49pxAZrXX3zfr944IMkW_dv8M');
});

test('the page can only reach our own server, and both sides agree', async () => {
  const page = await readFile(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.equal(/; connect-src ([^;]+);/.exec(page)[1], SERVER || "'none'");
  assert.equal(MOST, LIMITS.house);
});
