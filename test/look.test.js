import test from 'node:test';
import assert from 'node:assert/strict';
import { CHOICES, FIRST, MAKEUP, PEOPLE, lookOf } from '../app/src/look.js';

test('a house from before the makeup room looks as it always did', () => {
  for (const who of PEOPLE) assert.deepEqual(lookOf(who, undefined), FIRST[who]);
  assert.equal(FIRST.boy.wear, 'hoodie');
  assert.equal(FIRST.girl.wear, 'dress');
});

test('everything you can choose comes back after saving', () => {
  for (const who of PEOPLE) for (const [key, list] of Object.entries(CHOICES)) for (const v of Object.keys(list)) {
    const saved = JSON.parse(JSON.stringify({ ...lookOf(who), [key]: v, lips: '#c22f3c', top: '#123456', face: [{ t: 'stamp' }], faceAt: '2026-12-24' }));
    assert.deepEqual(lookOf(who, saved), saved);
  }
});

test('unknown or broken values fall back instead of breaking the house', () => {
  const look = lookOf('girl', { wear: 'spacesuit', hair: 'toString', hat: 7, top: 'red', skin: null, lips: 'url(x)', face: 'no', mouth: 'smile' });
  assert.deepEqual(look, { ...FIRST.girl, mouth: 'smile' });
  for (const k of MAKEUP) assert.equal(lookOf('girl', { [k]: null })[k], null);
});
