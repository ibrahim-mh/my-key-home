// The player's own 3D models: made small on the way in, kept inside the house.
//
// A model: { name, w, d, h, unit, pos, nor, uv, col, idx, parts, images }
//   w, d, h     size in metres
//   pos         whole numbers; times `unit` gives metres. Middle of the floor is 0,0,0.
//   parts       [{ from, count, color, image }], which corners use which picture
//   images      small JPEG pictures
// pos, nor, uv, col and idx are base64 of Int16, Int8, Float32, Uint8 and Uint16.
import * as THREE from '../vendor/three.module.js';
import { fromB64, toB64 } from './crypto.js';
import { boxOf, readGlb, shrink } from './glb.js';
import { setOwnKinds } from './layout.js';
import { straighten } from './straight.js';

export const MOST_MODELS = 8;
const TRIANGLES = 16_000, BIGGEST = { long: 4, high: 2.3 };

const pack = (a) => toB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
const unpack = (Kind, text) => new Kind(fromB64(text).buffer);

async function smallPicture({ type, bytes }, most) {
  const pic = await createImageBitmap(new Blob([bytes], { type }));
  const s = Math.min(1, most / Math.max(pic.width, pic.height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(pic.width * s));
  canvas.height = Math.max(1, Math.round(pic.height * s));
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(pic, 0, 0, canvas.width, canvas.height);
  pic.close();
  const url = canvas.toDataURL('image/jpeg', 0.82);
  canvas.width = 0; // phones are slow to give this memory back otherwise
  return url;
}

const refuse = (text) => Object.assign(new Error(text), { code: 'BAD_MODEL' });

/** Turns a 3D file (or its bytes) into a model. Its size is only a guess until `resized`. */
export async function readModel(file) {
  if (file.type.startsWith('image/')) throw refuse('That is a photo. Press "From a photo" to turn it into 3D.');
  if (file.size > 150e6) throw refuse('This file is too big. Choose one under 150 MB.');
  const mesh = shrink(readGlb(await file.arrayBuffer()), TRIANGLES);
  const { lo, hi } = boxOf(mesh.pos), size = hi.map((v, k) => v - lo[k]), half = Math.max(...size) || 1;
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  if (mesh.pos.length / 3 > 65535) throw refuse('This 3D file has too many loose pieces. Try a simpler one.');

  const parts = [];
  for (let t = 0; t < mesh.mat.length; t++) {
    const m = mesh.mat[t];
    if (!t || m !== mesh.mat[t - 1]) {
      const { color, image } = mesh.materials[m];
      parts.push({ from: t * 3, count: 0, color: `#${new THREE.Color().setRGB(...color, THREE.LinearSRGBColorSpace).getHexString()}`, image });
    }
    parts.at(-1).count += 3;
  }
  const wanted = [...new Set(parts.map((p) => p.image).filter((i) => i !== null))];
  const most = wanted.length < 2 ? 1024 : wanted.length < 5 ? 512 : 256, images = [];
  for (const i of wanted) images.push(await smallPicture(mesh.images[i], most).catch(() => null)); // plain colour if it cannot be read
  for (const p of parts) p.image = images[wanted.indexOf(p.image)] ? wanted.indexOf(p.image) : null;

  return {
    name: '', w: size[0], d: size[2], h: size[1], unit: half / 32767,
    pos: pack(Int16Array.from(mesh.pos, (v, i) => Math.round(((v - mid[i % 3]) / half) * 32767))),
    nor: pack(Int8Array.from(mesh.nor, (v) => Math.round(v * 127))),
    uv: images.some(Boolean) ? pack(mesh.uv) : null,
    col: mesh.col && pack(Uint8Array.from(mesh.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))),
    idx: pack(Uint16Array.from(mesh.idx)),
    parts, images,
  };
}

const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);

/** The turn that stands up a model made from a photo, with its front to +z. */
export function uprightOf(model) {
  const { lean, turn } = straighten(unpack(Int16Array, model.pos)), q = new THREE.Quaternion();
  const by = (axis, a) => q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, a));
  by(UP, Math.PI);
  by(SIDE, lean);
  return by(UP, turn);
}

/** The same model turned for good, standing on the floor again. */
export function turned(model, q) {
  const pos = Float32Array.from(unpack(Int16Array, model.pos)), nor = Float32Array.from(unpack(Int8Array, model.nor)), v = new THREE.Vector3();
  for (const a of [pos, nor]) for (let i = 0; i < a.length; i += 3) v.fromArray(a, i).applyQuaternion(q).toArray(a, i);
  const { lo, hi } = boxOf(pos), size = hi.map((h, k) => h - lo[k]), half = Math.max(...size) || 1;
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  for (let i = 0; i < nor.length; i += 3) v.fromArray(nor, i).normalize().multiplyScalar(127).toArray(nor, i);
  return {
    ...model, w: size[0] * model.unit, h: size[1] * model.unit, d: size[2] * model.unit, unit: (half * model.unit) / 32767,
    pos: pack(Int16Array.from(pos, (p, i) => Math.round(((p - mid[i % 3]) / half) * 32767))),
    nor: pack(Int8Array.from(nor, Math.round)),
  };
}

/** The same model with its longest side this many metres, kept small enough for a room. */
export function resized(model, long) {
  const s = Math.min(Math.min(BIGGEST.long, Math.max(0.1, long)) / Math.max(model.w, model.d, 1e-9), BIGGEST.high / Math.max(model.h, 1e-9));
  const cm = (v) => Math.max(0.02, Math.round(v * s * 1000) / 1000);
  return { ...model, w: cm(model.w), d: cm(model.d), h: cm(model.h), unit: model.unit * s };
}

/** Taps and looks only need the box around a model, not its thousands of triangles. */
class OwnMesh extends THREE.Mesh {
  raycast(ray, hits) {
    const near = ray.ray.clone().applyMatrix4(this.matrixWorld.clone().invert());
    if (!this.geometry.boundingBox) this.geometry.computeBoundingBox();
    const point = near.intersectBox(this.geometry.boundingBox, new THREE.Vector3())?.applyMatrix4(this.matrixWorld);
    const distance = point?.distanceTo(ray.ray.origin);
    if (point && distance >= ray.near && distance <= ray.far) hits.push({ distance, point, object: this });
  }
}

const shapes = new Map(); // model -> { mesh, ready }
function shapeOf(model) {
  if (shapes.has(model)) return shapes.get(model);
  const g = new THREE.BufferGeometry(), waiting = [];
  g.setAttribute('position', new THREE.BufferAttribute(unpack(Int16Array, model.pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(unpack(Int8Array, model.nor), 3, true));
  if (model.uv) g.setAttribute('uv', new THREE.BufferAttribute(unpack(Float32Array, model.uv), 2));
  if (model.col) g.setAttribute('color', new THREE.BufferAttribute(unpack(Uint8Array, model.col), 3, true));
  g.setIndex(new THREE.BufferAttribute(unpack(Uint16Array, model.idx), 1));
  const maps = model.images.map((url) => {
    if (!url) return null;
    const pic = new Image(), map = new THREE.Texture(pic);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    waiting.push(new Promise((done) => {
      pic.onload = () => { map.needsUpdate = true; done(); };
      pic.onerror = done;
    }));
    pic.src = url;
    return map;
  });
  const materials = model.parts.map((p, i) => {
    g.addGroup(p.from, p.count, i);
    return new THREE.MeshLambertMaterial({ color: p.color, map: maps[p.image] ?? null, vertexColors: !!model.col, side: THREE.DoubleSide });
  });
  const mesh = new OwnMesh(g, materials);
  mesh.scale.setScalar(model.unit);
  const shape = { mesh, ready: Promise.all(waiting) };
  shapes.set(model, shape);
  return shape;
}

let models = {};
/** Say which models this house has. Call it again after adding or deleting one. */
export function setModels(all) {
  models = all;
  setOwnKinds(Object.fromEntries(Object.entries(all).map(([id, { name, w, d, h }]) => [id, { name, w, d, h }])));
  const kept = new Set(Object.values(all));
  for (const [model, { mesh }] of shapes) {
    if (kept.has(model)) continue;
    mesh.geometry.dispose();
    for (const m of mesh.material) { m.map?.dispose(); m.dispose(); }
    shapes.delete(model);
  }
}
/** A copy to stand in a room. All copies share one shape. */
export const ownMesh = (id) => shapeOf(models[id]).mesh.clone();
/** For a picture of a model, also one that is not in the house yet. */
export async function posed(model) {
  const { mesh, ready } = shapeOf(model);
  await ready;
  const group = new THREE.Group();
  group.add(mesh.clone());
  return group;
}
