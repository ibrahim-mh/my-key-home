import test from 'node:test';
import assert from 'node:assert/strict';
import { boxOf, readGlb, shrink } from '../app/src/glb.js';

/** A small GLB file made by hand, with float points and whole-number corners. */
function glb({ pos, uv, col, idx, node = {}, change = (j) => j }) {
  const views = [], accessors = [], chunks = [];
  let at = 0;
  const put = (a, type, n, componentType) => {
    const b = Buffer.from(a.buffer);
    views.push({ buffer: 0, byteOffset: at, byteLength: b.length });
    chunks.push(b);
    at += b.length;
    return accessors.push({ bufferView: views.length - 1, componentType, count: a.length / n, type }) - 1;
  };
  const attributes = { POSITION: put(Float32Array.from(pos), 'VEC3', 3, 5126) };
  if (uv) attributes.TEXCOORD_0 = put(Float32Array.from(uv), 'VEC2', 2, 5126);
  if (col) attributes.COLOR_0 = put(Float32Array.from(col), 'VEC3', 3, 5126);
  const indices = put(Uint32Array.from(idx), 'SCALAR', 1, 5125);
  const json = change({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, ...node }],
    meshes: [{ primitives: [{ attributes, indices }] }], accessors, bufferViews: views, buffers: [{ byteLength: at }],
  });
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const u32 = (...n) => Buffer.from(Uint32Array.from(n).buffer);
  const all = Buffer.concat([u32(0x46546c67, 2, 28 + text.length + at, text.length, 0x4e4f534a), Buffer.from(text), u32(at, 0x004e4942), ...chunks]);
  return new Uint8Array(all).buffer;
}
const TRIANGLE = { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], idx: [0, 1, 2] };

/** A bumpy sheet; the left and right half use separate parts of the picture. */
function sheet(n) {
  const pos = [], uv = [], idx = [];
  for (const half of [0, 1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = half + i / n, z = j / n;
      pos.push(x, Math.sin(x * 5) * Math.cos(z * 4) * 0.2, z);
      uv.push(half * 0.6 + (i / n) * 0.4, j / n); // 0-0.4 and 0.6-1
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = base + j * (n + 1) + i;
      idx.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2);
    }
  }
  return { pos, uv, idx };
}

test('moves, turns and sizes inside the file are followed', () => {
  const m = readGlb(glb({ ...TRIANGLE, node: { translation: [5, 0, 0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2] } }));
  [5, 0, 0, 5, 0, -2, 5, 2, 0].forEach((v, i) => assert.ok(Math.abs(m.pos[i] - v) < 1e-5));
  assert.ok(Math.abs(m.nor[0] - 1) < 1e-5); // missing normals are worked out
});

test('a mirrored part does not turn inside out', () => {
  const m = readGlb(glb({ ...TRIANGLE, node: { scale: [-1, 1, 1] } }));
  assert.deepEqual([...m.idx], [0, 2, 1]);
  assert.ok(m.nor[2] > 0.99);
});

test('a heavy model becomes light, keeps its size and does not smear its picture', () => {
  const big = readGlb(glb(sheet(200))), small = shrink(big, 5000);
  const count = small.idx.length / 3;
  assert.ok(count <= 5000 && count > 2500, `${count} triangles`);
  const [a, b] = [boxOf(big.pos), boxOf(small.pos)];
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a.lo[k] - b.lo[k]) < 0.03 && Math.abs(a.hi[k] - b.hi[k]) < 0.03);
  for (let i = 0; i < small.idx.length; i += 3) {
    const u = [0, 1, 2].map((k) => small.uv[small.idx[i + k] * 2]);
    assert.ok(Math.max(...u) - Math.min(...u) < 0.1, `picture stretched: ${u}`);
  }
  assert.ok(small.idx.every((i) => i < small.pos.length / 3));
});

test('a light model is left alone, and colours on points survive', () => {
  const m = readGlb(glb({ ...TRIANGLE, col: [1, 0, 0, 0, 1, 0, 0, 0, 1] }));
  assert.equal(shrink(m, 100), m);
  assert.deepEqual([...m.col], [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test('files that cannot work are refused with a clear reason', () => {
  const no = (buffer, reason) => assert.throws(() => readGlb(buffer), { code: 'BAD_MODEL', message: reason });
  no(new ArrayBuffer(0), /not a GLB/);
  no(new TextEncoder().encode('just some text, not a model at all').buffer, /not a GLB/);
  no(glb(TRIANGLE).slice(0, -8), /cut off/);
  no(glb({ ...TRIANGLE, idx: [0, 1, 9] }), /damaged/);
  no(glb({ ...TRIANGLE, change: (j) => ({ ...j, extensionsRequired: ['KHR_draco_mesh_compression'] }) }), /plain GLB/);
  no(glb({ ...TRIANGLE, change: (j) => ({ ...j, meshes: [], nodes: [{}] }) }), /no shape/);
  no(glb({ ...TRIANGLE, change: (j) => ({ ...j, nodes: [{ children: [0, 0] }] }) }), /damaged/); // a loop
  no(glb({ ...TRIANGLE, change: (j) => { j.accessors[0].count = 4e9; return j; } }), /damaged/);
});

test('randomly broken files never do worse than being refused', () => {
  const good = new Uint8Array(glb(sheet(6)));
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 1500; i++) {
    const bad = good.slice();
    for (let k = 0; k < 1 + random(4); k++) bad[random(i % 2 ? bad.length : 900)] = random(256);
    try {
      shrink(readGlb(bad.buffer), 40);
    } catch (err) {
      assert.equal(err.code, 'BAD_MODEL', err.stack);
    }
  }
});
