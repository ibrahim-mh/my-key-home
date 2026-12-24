import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { changeKey, createLock, makeKey, parseSealed, seal, tidyKey, unseal, unsealTyped } from '../app/src/crypto.js';

const house = { surfaces: { 'door-1': { items: [{ t: 'text', v: 'F' }] }, w: { items: [{ t: 'text', v: 'facebook abd 12345 é 🔑' }] } } };

test('the right key gives back exactly what was written', async () => {
  const sealed = await seal(await createLock('four little green doors'), house);
  assert.deepEqual((await unseal('four little green doors', sealed)).house, house);
});

test('a wrong key is refused', async () => {
  const sealed = await seal(await createLock('right key'), house);
  await assert.rejects(unseal('wrong key', sealed), { code: 'WRONG_KEY' });
});

test('nothing written is readable in the saved text', async () => {
  const sealed = await seal(await createLock('k'), house);
  for (const secret of ['facebook', '12345', 'door-1']) assert.ok(!sealed.includes(secret));
});

test('a changed file is refused', async () => {
  const box = JSON.parse(await seal(await createLock('k'), house));
  box.data = (box.data[0] === 'A' ? 'B' : 'A') + box.data.slice(1);
  await assert.rejects(unseal('k', JSON.stringify(box)), { code: 'WRONG_KEY' });
});

test('every save uses a new iv', async () => {
  const lock = await createLock('k');
  const ivs = await Promise.all([1, 2, 3].map(async () => JSON.parse(await seal(lock, house)).cipher.iv));
  assert.equal(new Set(ivs).size, 3);
});

test('files that are not houses are refused', () => {
  assert.throws(() => parseSealed('hello'), /not a saved house/);
  assert.throws(() => parseSealed('{"a":1}'), /not a saved house/);
});

test('the README recipe opens a house without the game code', async () => {
  const box = JSON.parse(await seal(await createLock('my key'), house));
  const b = (s) => Buffer.from(s, 'base64');
  const key = pbkdf2Sync('my key', b(box.kdf.salt), box.kdf.iterations, 32, 'sha256');
  const data = b(box.data);
  const d = createDecipheriv('aes-256-gcm', key, b(box.cipher.iv));
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString('utf8');
  assert.deepEqual(JSON.parse(plain), house);
});

test('after a key change only the new key opens the house, unchanged', async () => {
  const before = await seal(await createLock('old key'), house);
  const { sealed } = await changeKey('old key', 'new key', before);
  assert.deepEqual((await unseal('new key', sealed)).house, house);
  await assert.rejects(unseal('old key', sealed), { code: 'WRONG_KEY' });
  assert.notEqual(JSON.parse(sealed).kdf.salt, JSON.parse(before).kdf.salt);
});

test('the key cannot be changed without the old one', async () => {
  const before = await seal(await createLock('old key'), house);
  await assert.rejects(changeKey('a guess', 'new key', before), { code: 'WRONG_KEY' });
});

test('made keys are random, readable and never the same', () => {
  const keys = Array.from({ length: 500 }, makeKey);
  for (const k of keys) assert.match(k, /^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(new Set(keys).size, 500);
  assert.equal(new Set(keys.join('').replaceAll('-', '')).size, 32);
});

test('a made key typed by hand still opens the house', async () => {
  const key = '01AB-CDEF-GHJK-MNPQ-RSTV';
  const sealed = await seal(await createLock(key), house);
  const opened = await unsealTyped(' oiab cdef ghjk mnpq rstv ', sealed);
  assert.deepEqual([opened.key, opened.house], [key, house]);
  assert.equal(tidyKey('my own old key'), 'my own old key');
});

test('an old chosen key that looks like a made key still opens', async () => {
  const sealed = await seal(await createLock('facebookpasswordhome'), house);
  assert.equal((await unsealTyped('facebookpasswordhome', sealed)).key, 'facebookpasswordhome');
});
