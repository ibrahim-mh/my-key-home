// Reads a 3D file (.glb) and makes it small enough to live in a house.
// Only numbers here, no 3D library and no network.

const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = {
  5120: [Int8Array, 'getInt8', 127], 5121: [Uint8Array, 'getUint8', 255],
  5122: [Int16Array, 'getInt16', 32767], 5123: [Uint16Array, 'getUint16', 65535],
  5125: [Uint32Array, 'getUint32', 4294967295], 5126: [Float32Array, 'getFloat32', 1],
};
const PACKED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression'];
const fail = (text) => { throw Object.assign(new Error(text), { code: 'BAD_MODEL' }); };

function open(buffer) {
  const v = new DataView(buffer);
  if (buffer.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) fail('That is not a GLB 3D file.');
  if (v.getUint32(4, true) !== 2) fail('This 3D file is too old. Export it again as GLB.');
  let json = null, bin = null;
  for (let at = 12; at + 8 <= buffer.byteLength;) {
    const size = v.getUint32(at, true), type = v.getUint32(at + 4, true);
    if (at + 8 + size > buffer.byteLength) fail('This 3D file is cut off. Download it again.');
    if (type === 0x4e4f534a) json ??= JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, at + 8, size)));
    else if (type === 0x004e4942) bin ??= { at: at + 8, size };
    at += 8 + size;
  }
  if (!json) fail('This 3D file is damaged.');
  if (json.extensionsRequired?.some((e) => PACKED.includes(e))) fail('This 3D file is compressed in a way the game cannot read. Export it as a plain GLB.');
  return { json, bin, view: v, buffer };
}

function bytesOf(file, index) {
  const b = file.json.bufferViews[index];
  if (b.buffer || !file.bin) fail('This 3D file needs other files. Export it as one GLB.');
  const from = file.bin.at + (b.byteOffset ?? 0);
  if (from + b.byteLength > file.bin.at + file.bin.size) fail('This 3D file is damaged.');
  return { from, size: b.byteLength, stride: b.byteStride };
}

function numbers(file, index) {
  const a = file.json.accessors[index], n = SIZES[a.type], type = TYPES[a.componentType];
  if (!n || !type || a.sparse) fail('This 3D file uses something the game cannot read.');
  const [Kind, get, most] = type, size = Kind.BYTES_PER_ELEMENT;
  if (a.bufferView === undefined || !Number.isInteger(a.count) || a.count < 0) fail('This 3D file is damaged.');
  const b = bytesOf(file, a.bufferView), step = b.stride || size * n, from = b.from + (a.byteOffset ?? 0);
  if (a.count && (a.byteOffset ?? 0) + step * (a.count - 1) + size * n > b.size) fail('This 3D file is damaged.');
  const out = a.type === 'SCALAR' ? new Uint32Array(a.count) : new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const x = file.view[get](from + i * step + k * size, true);
      out[i * n + k] = a.normalized ? Math.max(-1, x / most) : x;
    }
  }
  return { data: out, n };
}

const times = (a, b) => {
  const m = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return m;
};
function matrixOf({ matrix, translation: [x, y, z] = [0, 0, 0], rotation: [i, j, k, w] = [0, 0, 0, 1], scale: [a, b, c] = [1, 1, 1] }) {
  return matrix ?? [
    (1 - 2 * (j * j + k * k)) * a, 2 * (i * j + k * w) * a, 2 * (i * k - j * w) * a, 0,
    2 * (i * j - k * w) * b, (1 - 2 * (i * i + k * k)) * b, 2 * (j * k + i * w) * b, 0,
    2 * (i * k + j * w) * c, 2 * (j * k - i * w) * c, (1 - 2 * (i * i + j * j)) * c, 0,
    x, y, z, 1];
}

/**
 * Everything in the file as one mesh:
 * { pos, nor, uv, col, idx, mat (per triangle), materials: [{ color, image }], images: [{ type, bytes }] }
 */
export function readGlb(buffer) {
  let file;
  try {
    file = open(buffer);
    return gather(file);
  } catch (err) {
    if (err.code === 'BAD_MODEL') throw err;
    throw Object.assign(new Error('This 3D file is damaged.'), { code: 'BAD_MODEL', cause: err });
  }
}

function gather(file) {
  const { json } = file, pieces = [], met = new Set();
  const visit = (index, parent) => {
    if (met.has(index) || met.size > 5000) fail('This 3D file is damaged.');
    met.add(index);
    const node = json.nodes[index], m = times(parent, matrixOf(node));
    if (node.mesh !== undefined) for (const p of json.meshes[node.mesh].primitives) if ((p.mode ?? 4) === 4 && p.attributes.POSITION !== undefined) pieces.push({ p, m });
    for (const c of node.children ?? []) visit(c, m);
  };
  const all = json.nodes?.map((_, i) => i) ?? [], inside = new Set(json.nodes?.flatMap((n) => n.children ?? []));
  for (const i of json.scenes?.[json.scene ?? 0]?.nodes ?? all.filter((n) => !inside.has(n))) visit(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  const read = pieces.map(({ p, m }) => {
    const pos = numbers(file, p.attributes.POSITION).data, count = pos.length / 3;
    const get = (name) => (p.attributes[name] === undefined ? null : numbers(file, p.attributes[name]));
    const idx = p.indices === undefined ? Uint32Array.from({ length: count - (count % 3) }, (_, i) => i) : numbers(file, p.indices).data;
    if (idx.some((i) => i >= count)) fail('This 3D file is damaged.');
    return { pos, count, idx, m, nor: get('NORMAL')?.data, uv: get('TEXCOORD_0')?.data, col: get('COLOR_0'), mat: p.material ?? -1 };
  });
  const verts = read.reduce((s, r) => s + r.count, 0), corners = read.reduce((s, r) => s + r.idx.length - (r.idx.length % 3), 0);
  if (!corners) fail('There is no shape in this 3D file.');
  const out = {
    pos: new Float32Array(verts * 3), nor: new Float32Array(verts * 3), uv: new Float32Array(verts * 2),
    col: read.some((r) => r.col) ? new Float32Array(verts * 3).fill(1) : null,
    idx: new Uint32Array(corners), mat: new Uint16Array(corners / 3), materials: [], images: [],
  };
  const known = new Map(), pictures = new Map();
  const material = (i) => {
    if (known.has(i)) return known.get(i);
    const pbr = json.materials?.[i]?.pbrMetallicRoughness ?? {}, tex = json.textures?.[pbr.baseColorTexture?.index];
    const source = tex?.source ?? tex?.extensions?.EXT_texture_webp?.source, view = json.images?.[source]?.bufferView;
    let image = null;
    if (view !== undefined) {
      if (!pictures.has(source)) {
        const b = bytesOf(file, view);
        pictures.set(source, out.images.push({ type: json.images[source].mimeType, bytes: new Uint8Array(file.buffer, b.from, b.size) }) - 1);
      }
      image = pictures.get(source);
    }
    out.materials.push({ color: (pbr.baseColorFactor ?? [1, 1, 1]).slice(0, 3), image, move: pbr.baseColorTexture?.extensions?.KHR_texture_transform });
    known.set(i, out.materials.length - 1);
    return out.materials.length - 1;
  };
  let v = 0, c = 0;
  for (const r of read) {
    const m = r.m, id = material(r.mat), { offset: [ou, ov] = [0, 0], scale: [su, sv] = [1, 1] } = out.materials[id].move ?? {};
    // Normals turn with the inverse, or a stretched part would be lit wrongly.
    const n = [m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8],
      m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9],
      m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4]];
    const mirrored = m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0, sign = mirrored ? -1 : 1;
    for (let i = 0; i < r.count; i++) {
      const [x, y, z] = [r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2]], to = (v + i) * 3;
      for (let k = 0; k < 3; k++) {
        out.pos[to + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
        if (r.nor) out.nor[to + k] = sign * (n[k] * r.nor[i * 3] + n[3 + k] * r.nor[i * 3 + 1] + n[6 + k] * r.nor[i * 3 + 2]);
        if (r.col) out.col[to + k] = r.col.data[i * r.col.n + k];
      }
      if (r.uv) {
        out.uv[(v + i) * 2] = r.uv[i * 2] * su + ou;
        out.uv[(v + i) * 2 + 1] = r.uv[i * 2 + 1] * sv + ov;
      }
    }
    const first = c;
    for (let i = 0; i + 2 < r.idx.length; i += 3) {
      const [a, b, d] = [r.idx[i], r.idx[i + 1], r.idx[i + 2]];
      out.idx[c] = v + a; out.idx[c + 1] = v + (mirrored ? d : b); out.idx[c + 2] = v + (mirrored ? b : d);
      out.mat[c / 3] = id;
      c += 3;
    }
    if (!r.nor) faceNormals(out, first, c);
    v += r.count;
  }
  if (!out.pos.every(Number.isFinite)) fail('This 3D file is damaged.');
  tidyNormals(out.nor);
  return out;
}

function faceNormals({ pos, nor, idx }, from, to) {
  for (let i = from; i < to; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const [ux, uy, uz, wx, wy, wz] = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]).concat([0, 1, 2].map((k) => pos[c + k] - pos[a + k]));
    const f = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) nor[p + k] += f[k];
  }
}
function tidyNormals(nor) {
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]);
    if (l > 0) { nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l; } else nor[i + 1] = 1;
  }
}

/** Gives every different row of whole numbers its own number, counting from 0. */
function numbering(count, width, row) {
  const size = 2 ** Math.ceil(Math.log2(count * 2 + 2)), table = new Int32Array(size).fill(-1);
  const kept = new Int32Array(count * width), ids = new Uint32Array(count), key = new Int32Array(width);
  let next = 0;
  for (let i = 0; i < count; i++) {
    row(i, key);
    let h = 2166136261;
    for (let k = 0; k < width; k++) h = Math.imul(h ^ key[k], 16777619) ^ (h >>> 15);
    for (h = (h >>> 0) & (size - 1); ; h = (h + 1) & (size - 1)) {
      const at = table[h];
      if (at < 0) {
        table[h] = next;
        kept.set(key, next * width);
        ids[i] = next++;
        break;
      }
      let same = true;
      for (let k = 0; k < width && same; k++) same = kept[at * width + k] === key[k];
      if (same) { ids[i] = at; break; }
    }
  }
  return { ids, count: next };
}

export function boxOf(pos) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    const k = i % 3;
    if (pos[i] < lo[k]) lo[k] = pos[i];
    if (pos[i] > hi[k]) hi[k] = pos[i];
  }
  return { lo, hi };
}

/**
 * Fewer triangles, same look from a few steps away. Points in the same small
 * cube become one point. Pieces of the picture that do not touch keep their own
 * picture place there, so the picture never smears from one piece to another.
 */
export function shrink(mesh, most) {
  if (mesh.idx.length / 3 <= most) return mesh;
  const { pos, uv, idx } = mesh, count = pos.length / 3, { lo, hi } = boxOf(pos);
  const size = Math.max(...hi.map((h, k) => h - lo[k])) || 1;

  // Join points that are really the same one, then find the pieces they form.
  const weld = numbering(count, 5, (i, key) => {
    for (let k = 0; k < 3; k++) key[k] = Math.round(((pos[i * 3 + k] - lo[k]) / size) * 1e5);
    for (let k = 0; k < 2; k++) key[3 + k] = Math.round(uv[i * 2 + k] * 8192);
  });
  const up = Uint32Array.from({ length: weld.count }, (_, i) => i);
  const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < idx.length; i += 3) {
    const a = root(weld.ids[idx[i]]);
    up[root(weld.ids[idx[i + 1]])] = a;
    up[root(weld.ids[idx[i + 2]])] = a;
  }
  const piece = Uint32Array.from({ length: count }, (_, i) => root(weld.ids[i]));

  const cubes = (n) => numbering(count, 3, (i, key) => {
    for (let k = 0; k < 3; k++) key[k] = Math.min(n - 1, Math.floor(((pos[i * 3 + k] - lo[k]) / size) * n));
  });
  const left = ({ ids }) => {
    let t = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [ids[idx[i]], ids[idx[i + 1]], ids[idx[i + 2]]];
      if (a !== b && b !== c && a !== c) t++;
    }
    return t;
  };
  let few = 4, many = 400, cube = cubes(few);
  while (many - few > 2) {
    const n = (few + many) >> 1, tried = cubes(n);
    if (left(tried) <= most) [few, cube] = [n, tried]; else many = n;
  }

  // One place per cube: the middle of the points in it.
  const mid = new Float64Array(cube.count * 3), n = new Uint32Array(cube.count);
  for (let i = 0; i < count; i++) {
    n[cube.ids[i]]++;
    for (let k = 0; k < 3; k++) mid[cube.ids[i] * 3 + k] += pos[i * 3 + k];
  }
  for (let i = 0; i < mid.length; i++) mid[i] /= n[(i / 3) | 0];

  // One point per cube and piece. It takes picture place and colour from the real point nearest the middle.
  const spot = numbering(count, 2, (i, key) => { key[0] = cube.ids[i]; key[1] = piece[i]; });
  const best = new Int32Array(spot.count).fill(-1), near = new Float64Array(spot.count).fill(Infinity), nor = new Float32Array(spot.count * 3);
  for (let i = 0; i < count; i++) {
    const s = spot.ids[i], m = cube.ids[i] * 3;
    const far = (pos[i * 3] - mid[m]) ** 2 + (pos[i * 3 + 1] - mid[m + 1]) ** 2 + (pos[i * 3 + 2] - mid[m + 2]) ** 2;
    for (let k = 0; k < 3; k++) nor[s * 3 + k] += mesh.nor[i * 3 + k];
    if (far < near[s]) [near[s], best[s]] = [far, i];
  }
  const outIdx = [], outMat = [], seen = new Set();
  for (let i = 0; i < idx.length; i += 3) {
    const at = [cube.ids[idx[i]], cube.ids[idx[i + 1]], cube.ids[idx[i + 2]]];
    if (at[0] === at[1] || at[1] === at[2] || at[0] === at[2]) continue;
    const id = at.sort((a, b) => a - b).join();
    if (seen.has(id)) continue;
    seen.add(id);
    outIdx.push(spot.ids[idx[i]], spot.ids[idx[i + 1]], spot.ids[idx[i + 2]]);
    outMat.push(mesh.mat[i / 3]);
  }
  tidyNormals(nor);
  const take = (from, w) => Float32Array.from({ length: spot.count * w }, (_, i) => from[best[(i / w) | 0] * w + (i % w)]);
  return used({
    ...mesh, nor, idx: Uint32Array.from(outIdx), mat: Uint16Array.from(outMat), uv: take(uv, 2), col: mesh.col && take(mesh.col, 3),
    pos: Float32Array.from({ length: spot.count * 3 }, (_, i) => mid[cube.ids[best[(i / 3) | 0]] * 3 + (i % 3)]),
  });
}

/** Drops points no triangle uses, and puts triangles with the same material together. */
export function used(mesh) {
  const order = Uint32Array.from(mesh.mat.keys()).sort((a, b) => mesh.mat[a] - mesh.mat[b] || a - b);
  const to = new Int32Array(mesh.pos.length / 3).fill(-1), from = [], idx = new Uint32Array(mesh.idx.length), mat = new Uint16Array(order.length);
  order.forEach((t, i) => {
    mat[i] = mesh.mat[t];
    for (let k = 0; k < 3; k++) {
      const v = mesh.idx[t * 3 + k];
      if (to[v] < 0) to[v] = from.push(v) - 1;
      idx[i * 3 + k] = to[v];
    }
  });
  const take = (a, w) => a && Float32Array.from({ length: from.length * w }, (_, i) => a[from[(i / w) | 0] * w + (i % w)]);
  return { ...mesh, idx, mat, pos: take(mesh.pos, 3), nor: take(mesh.nor, 3), uv: take(mesh.uv, 2), col: take(mesh.col, 3) };
}
