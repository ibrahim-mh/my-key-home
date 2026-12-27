import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, clearWay, findWay } from '../app/src/path.js';

const FLOOR = { x0: -8, x1: 8, z0: -18, z1: 9 };
const box = (x0, x1, z0, z1) => ({ x0, x1, z0, z1 });
const length = (from, way) => way.reduce((sum, p, i) => sum + Math.hypot(p.x - (way[i - 1] ?? from).x, p.z - (way[i - 1] ?? from).z), 0);
const walkable = (boxes, from, way) => way.every((p, i) => clearWay(boxes, way[i - 1] ?? from, p, BODY));

test('an empty floor is crossed in one straight line, to the very spot', () => {
  const way = findWay(FLOOR, [], { x: 0, z: 5 }, { x: 1.23, z: -7.77 });
  assert.deepEqual(way, [{ x: 1.23, z: -7.77 }]);
});

test('it goes around things without touching them', () => {
  const boxes = [box(-3, 1, -1, 1)], from = { x: 0, z: 3 };
  const way = findWay(FLOOR, boxes, from, { x: 0, z: -3 });
  assert.deepEqual(way.at(-1), { x: 0, z: -3 });
  assert.ok(way.length >= 2);
  assert.ok(walkable(boxes, from, way));
  assert.ok(length(from, way) < 8, 'takes the short side');
});

test('it goes through a doorway', () => {
  const wall = [box(1.92, 2.08, -18, 2.35), box(1.92, 2.08, 3.65, 9)], from = { x: 0, z: -4 };
  const way = findWay(FLOOR, wall, from, { x: 5, z: -4 });
  assert.deepEqual(way.at(-1), { x: 5, z: -4 });
  assert.ok(walkable(wall, from, way));
});

test('a place that cannot be reached gives the nearest one that can', () => {
  const sofa = box(2, 4, -1, 1), from = { x: 0, z: 0 };
  const way = findWay(FLOOR, [sofa], from, { x: 2.1, z: 0 });
  assert.ok(way.at(-1).x < 2 - BODY && way.at(-1).x > 1.5);
  assert.ok(walkable([sofa], from, way));
});

test('it does not end behind a wall only because that is nearer', () => {
  const wall = [box(-0.08, 0.08, -18, 2), box(-0.08, 0.08, 4, 9)], bed = box(0.1, 2.2, -1, 1);
  const from = { x: -3, z: 0 }, goal = { x: 0.3, z: 0 };
  assert.ok(findWay(FLOOR, [...wall, bed], from, goal).at(-1).x < 0);
  const way = findWay(FLOOR, [...wall, bed], from, goal, (x) => x > 0);
  assert.ok(way.at(-1).x > 0);
  assert.ok(walkable([...wall, bed], from, way));
});

test('you can start right against a wall, and stay where you are', () => {
  const wall = [box(1, 1.2, -18, 9)], from = { x: 1 - BODY, z: 0 };
  const way = findWay(FLOOR, wall, from, { x: 1, z: 3 });
  assert.ok(way.at(-1).z > 2.8);
  assert.ok(walkable(wall, from, way));
  assert.deepEqual(findWay(FLOOR, wall, { x: 0.65, z: 0 }, { x: 1.1, z: 0 }), []);
});

test('a full house is searched quickly', () => {
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * n;
  const boxes = Array.from({ length: 560 }, () => { const x = -8 + rnd(16), z = -18 + rnd(25); return box(x, x + 0.4, z, z + 0.4); });
  const from = { x: 0, z: 8.5 };
  const t = performance.now(), way = findWay(FLOOR, boxes, from, { x: 0, z: -17.5 });
  assert.ok(performance.now() - t < 500);
  assert.ok(walkable(boxes, from, way));
});
