import test from 'node:test';
import assert from 'node:assert/strict';
import { straighten } from '../app/src/straight.js';

/** Points on boxes: [x, y, z, width, height, depth], y is the bottom. */
const boxes = (list) => list.flatMap(([x, y, z, w, h, d]) => {
  const out = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) for (const s of [0, 1]) {
    const [a, b] = [i / 6, j / 6];
    out.push([x + (a - 0.5) * w, y + b * h, z + (s - 0.5) * d], [x + (s - 0.5) * w, y + a * h, z + (b - 0.5) * d], [x + (a - 0.5) * w, y + s * h, z + (b - 0.5) * d]);
  }
  return out;
});
const SOFA = boxes([[0, 0, 0, 2, 0.45, 0.9], [0, 0.4, -0.35, 2, 0.5, 0.2], [-0.9, 0.3, 0, 0.2, 0.35, 0.9], [0.9, 0.3, 0, 0.2, 0.35, 0.9]]);
const around = { x: ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)], y: ([x, y, z], a) => [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)] };
const DEG = Math.PI / 180;

test('a sofa seen from above and from a corner stands up straight again', () => {
  for (const above of [0, 12, 25, 40]) for (const corner of [-35, -20, 0, 30]) {
    // What a camera sees: the thing turned, then tipped towards it, front away from +z.
    const seen = SOFA.map((p) => around.y(around.x(around.y(p, corner * DEG), above * DEG), Math.PI));
    const { lean, turn } = straighten(Float32Array.from(seen.flat()));
    const back = seen.map((p) => around.y(around.x(around.y(p, Math.PI), lean), turn));
    const worst = Math.max(...back.map((p, i) => Math.hypot(...p.map((v, k) => v - SOFA[i][k]))));
    assert.ok(worst < 0.04, `from ${above} above and ${corner} aside it is ${worst.toFixed(3)} m off`);
  }
});
