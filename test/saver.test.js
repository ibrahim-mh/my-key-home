import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaver } from '../app/src/saver.js';

function setup(write) {
  const s = { value: 0, stored: null, status: '' };
  s.saver = createSaver({
    delay: 5,
    onStatus: (x) => { s.status = x; },
    write: write ?? (async () => { const v = s.value; await new Promise((r) => setTimeout(r, 5)); s.stored = v; }),
  });
  s.change = (v) => { s.value = v; s.saver.soon(); };
  return s;
}

test('saving with nothing new does not block later saves', async () => {
  const s = setup();
  await s.saver.now();
  s.change(1);
  await s.saver.now();
  assert.equal(s.stored, 1);
  await s.saver.now();
  s.change(2);
  await s.saver.now();
  assert.equal(s.stored, 2);
  assert.equal(s.status, 'saved');
  assert.equal(s.saver.pending, false);
});

test('a change made while saving is saved too', async () => {
  const s = setup();
  s.change(1);
  const first = s.saver.now();
  s.change(2);
  await first;
  assert.equal(s.stored, 2);
});

test('changes save by themselves', async () => {
  const s = setup();
  s.change(7);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(s.stored, 7);
});

test('a failed save is reported, stays pending, and can be retried', async () => {
  let full = true, stored = 0;
  const s = setup(async () => { if (full) throw new Error('storage full'); stored++; });
  s.change(1);
  await s.saver.now();
  assert.equal(s.status, 'failed');
  assert.equal(s.saver.pending, true);
  full = false;
  await s.saver.now();
  assert.equal(stored, 1);
  assert.equal(s.status, 'saved');
});

test('nothing is written after stop', async () => {
  const s = setup();
  s.change(1);
  s.saver.stop();
  await s.saver.now();
  assert.equal(s.stored, null);
});
