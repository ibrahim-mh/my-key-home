import test from 'node:test';
import assert from 'node:assert/strict';
import { HALF_ROOM, KINDS, firstThings, kindOf, nearestSpot, place, placeWindow, rect, setOwnKinds, windowBox } from '../app/src/layout.js';

const floorKinds = Object.keys(KINDS).filter((k) => k !== 'window');
const E = 0.002; // rounding

test('nothing can be placed outside the walls, at any size or turn', () => {
  for (const k of floorKinds) for (const n of [0, 1, 2]) for (const r of [0, 1, 2, 3]) for (const side of [-1, 1]) {
    for (const [x, z] of [[9, 9], [-9, 9], [9, -9], [-9, -9]]) {
      const t = { k, n, r };
      const spot = place(t, x, z, side);
      if (!spot) continue; // refused because it would reach into the doorway
      const b = rect({ ...t, ...spot });
      assert.ok(b.x0 >= -HALF_ROOM - E && b.x1 <= HALF_ROOM + E && b.z0 >= -HALF_ROOM - E && b.z1 <= HALF_ROOM + E, `${k} ${n} ${r}`);
    }
  }
});

test('the doorway always stays free, so nobody is locked out', () => {
  for (const k of floorKinds.filter((o) => !KINDS[o].flat)) for (const n of [0, 1, 2]) for (const r of [0, 1]) for (const side of [-1, 1]) {
    assert.equal(place({ k, n, r }, -side * 2.5, 0, side), null, `${k} blocks the door`);
    const spot = nearestSpot({ k, n, r }, -side * 2.5, 0, side);
    assert.ok(spot, `${k} has nowhere to go`);
    const b = rect({ k, n, r, ...spot }), you = { x: -side * 2.4, z: 0 };
    assert.ok(you.x < b.x0 - 0.27 || you.x > b.x1 + 0.27 || you.z < b.z0 - 0.27 || you.z > b.z1 + 0.27);
  }
});

test('new things avoid the ones already there', () => {
  const things = [];
  for (const k of ['bed', 'sofa', 'table', 'chair', 'plant', 'chest']) {
    const t = { k, n: 1, r: 1 }, spot = nearestSpot(t, 0, 0, 1, things), a = rect({ ...t, ...spot });
    for (const o of things.map(rect)) assert.ok(!(a.x0 < o.x1 && a.x1 > o.x0 && a.z0 < o.z1 && a.z1 > o.z0), k);
    things.push({ ...t, ...spot });
  }
});

test('a full room still finds a place', () => {
  const many = Array.from({ length: 60 }, () => ({ k: 'wardrobe', n: 2, r: 0, x: 0, z: 0 }));
  assert.ok(nearestSpot({ k: 'bed', n: 2, r: 0 }, 0, 0, 1, many));
});

test('windows stay on their wall', () => {
  for (const n of [0, 1, 2]) for (const x of [-9, 0, 9]) for (const y of [-9, 9]) {
    const t = { k: 'window', n }, b = windowBox({ ...t, ...placeWindow(t, x, y) });
    assert.ok(b.x >= -E && b.y >= -E && b.x + b.w <= 5.7 + E && b.y + b.h <= 3 + E);
  }
});

test('the furniture every room starts with fits', () => {
  for (const k of ['bed', 'desk', 'shelf', 'sofa', 'chest', 'plant', 'vanity']) for (const side of [-1, 1]) {
    for (const t of firstThings(k, '#123456', side)) assert.deepEqual(place(t, t.x, t.z, side), { x: t.x, z: t.z }, k);
  }
});

test('own models follow the same rules as other furniture', () => {
  setOwnKinds({ couch: { name: 'My couch', w: 2.4, d: 1, h: 0.9 } });
  for (const n of [0, 1, 2]) for (const r of [0, 1, 2, 3]) for (const side of [-1, 1]) {
    const t = { k: 'own', m: 'couch', n, r }, spot = nearestSpot(t, 9, 9, side);
    const b = rect({ ...t, ...spot });
    assert.ok(b.x0 >= -HALF_ROOM - 1e-3 && b.x1 <= HALF_ROOM + 1e-3 && b.z0 >= -HALF_ROOM - 1e-3 && b.z1 <= HALF_ROOM + 1e-3);
    assert.equal(place(t, -side * 2.9, 0, side), null); // not in the doorway
  }
  assert.equal(kindOf({ k: 'own', m: 'gone' }), undefined);
  setOwnKinds({});
});
