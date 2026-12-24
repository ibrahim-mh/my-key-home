// The person you play. Faces away from the camera, towards -z.
// What they wear comes from a look, see look.js.
import * as THREE from '../vendor/three.module.js';
import { FACE, drawFace } from './face.js';
import { PEOPLE, lookOf } from './look.js';

export { PEOPLE };

// The front of the head, just above the skin, which the face is painted on.
const MASK = new THREE.SphereGeometry(0.1925, 40, 20, 0, Math.PI * 2, 0, 1.28).rotateX(-Math.PI / 2);
{
  const { position: at, uv } = MASK.attributes, size = FACE.w * FACE.unit;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 - at.getX(i) / size, 0.5 + at.getY(i) / size);
}

// A dress from hem to neck: [radius, height]
const CHEST = [[0.185, 1.02], [0.19, 1.14], [0.185, 1.24], [0.15, 1.32], [0.08, 1.37], [0, 1.38]];
const DRESS = [[0, 0.56], [0.32, 0.53], [0.33, 0.56], [0.27, 0.74], [0.21, 0.92], ...CHEST];
const GOWN = [[0, 0.13], [0.38, 0.1], [0.39, 0.13], [0.3, 0.5], [0.22, 0.9], ...CHEST];
const SKIRT = [[0, 0.62], [0.3, 0.59], [0.31, 0.62], [0.25, 0.82], [0.195, 1.0], [0.18, 1.03]];

function person(look) {
  const group = new THREE.Group(), made = [];
  const mat = (color) => { const m = new THREE.MeshLambertMaterial({ color }); made.push(m); return m; };
  const top = mat(look.top), bottom = mat(look.bottom), shoe = mat(look.shoes), skin = mat(look.skin);
  const hair = mat(look.hairColour), hat = mat(look.hatColour);
  const add = (geo, material, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    if (geo !== MASK) made.push(geo);
    return m;
  };
  const ball = (r, material, x, y, z, parent) => add(new THREE.SphereGeometry(r, 20, 14), material, x, y, z, parent);
  const turned = (points, material) => add(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 32), material, 0, 0, 0);

  // Head and face
  add(new THREE.SphereGeometry(0.19, 40, 28), skin, 0, FACE.y, 0);
  for (const k of [-1, 1]) ball(0.035, skin, k * 0.188, 1.51, 0);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const ctx = canvas.getContext('2d'), map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const paint = new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false });
  made.push(map, paint);
  add(MASK, paint, 0, FACE.y, 0);
  const face = (items) => {
    drawFace(ctx, look, items);
    map.needsUpdate = true;
  };
  face();

  // Hair and hat: everything here can hang over the face
  const above = new THREE.Group();
  group.add(above);
  const covered = look.hat === 'cap' || look.hat === 'beanie';
  let tail = null;
  if (look.hair !== 'none') {
    const cap = add(new THREE.SphereGeometry(0.208, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.53, 0.012, above);
    cap.rotation.x = 0.7; // covers the back of the head
  }
  if (look.hair === 'short' && !covered) {
    for (const [x, y, z, r] of [[0, 1.72, -0.06, 0.07], [-0.07, 1.71, -0.03, 0.06], [0.08, 1.7, -0.04, 0.06]]) ball(r, hair, x, y, z, above);
  } else if (look.hair === 'ponytail') {
    tail = new THREE.Group();
    tail.position.set(0, covered ? 1.5 : 1.63, covered ? 0.22 : 0.19);
    above.add(tail);
    ball(0.05, shoe, 0, 0, 0.01, tail); // hair band
    add(new THREE.CapsuleGeometry(0.07, 0.24, 6, 14), hair, 0, -0.17, 0.07, tail).rotation.x = -0.25;
  } else if (look.hair === 'long') {
    add(new THREE.CapsuleGeometry(0.17, 0.26, 6, 20), hair, 0, 1.36, look.wear === 'hoodie' ? 0.175 : 0.13, above).scale.z = 0.5; // over the hood
    for (const k of [-1, 1]) add(new THREE.CapsuleGeometry(0.052, 0.3, 6, 12), hair, k * 0.178, 1.4, 0.03, above).rotation.z = k * 0.06;
  } else if (look.hair === 'bun') {
    const low = covered || look.hat === 'crown';
    ball(0.1, hair, 0, low ? 1.47 : 1.77, low ? 0.23 : 0.07, above);
  } else if (look.hair === 'curly') {
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 11; i++) {
        const up = 1.35 - row * 0.42, a = ((i + (row % 2) / 2) / 11) * Math.PI * 2, r = 0.215 * Math.cos(up);
        const x = Math.sin(a) * r, y = 1.53 + 0.2 * Math.sin(up), z = Math.cos(a) * r + 0.015;
        if ((z < -0.06 && y < 1.66) || (covered && y > 1.58) || (row === 0 && i % 2)) continue; // keep the face free
        ball(0.066, hair, x, y, z, above);
      }
    }
  }
  if (covered) {
    add(new THREE.SphereGeometry(0.224, 28, 12, 0, Math.PI * 2, 0, 1.22), hat, 0, 1.535, 0.008, above);
    if (look.hat === 'cap') {
      const peak = add(new THREE.CylinderGeometry(0.15, 0.15, 0.018, 28), hat, 0, 1.61, -0.2, above);
      peak.rotation.x = 0.12;
    } else {
      const brim = add(new THREE.TorusGeometry(0.208, 0.03, 10, 32), hat, 0, 1.615, 0.008, above);
      brim.rotation.x = Math.PI / 2;
      ball(0.055, mat('#fffdf7'), 0, 1.79, 0.008, above);
    }
  } else if (look.hat === 'crown') {
    add(new THREE.CylinderGeometry(0.15, 0.135, 0.075, 28), hat, 0, 1.73, 0.01, above);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.PI, x = Math.sin(a) * 0.132, z = 0.01 + Math.cos(a) * 0.132;
      add(new THREE.ConeGeometry(0.038, 0.085, 10), hat, x, 1.8, z, above);
      ball(0.014, mat('#fffdf7'), x, 1.848, z, above);
    }
  } else if (look.hat === 'bow') {
    const y = look.hair === 'curly' ? 1.81 : look.hair === 'none' ? 1.735 : 1.755;
    for (const k of [-1, 1]) {
      const wing = add(new THREE.ConeGeometry(0.062, 0.12, 16), hat, k * 0.068, y, -0.05, above);
      wing.rotation.z = (k * Math.PI) / 2; // both points meet in the middle
      wing.scale.z = 0.55;
    }
    ball(0.03, hat, 0, y, -0.05, above);
  }

  // Clothes
  const loose = look.wear === 'hoodie' || look.wear === 'shirt', bare = look.wear === 'shirt' || look.wear === 'gown';
  if (loose) {
    add(new THREE.CapsuleGeometry(0.22, 0.4, 6, 16), top, 0, 1.0, 0);
    if (look.wear === 'hoodie') {
      const darker = mat(look.top);
      darker.color.multiplyScalar(0.77);
      add(new THREE.SphereGeometry(0.15, 20, 12), darker, 0, 1.29, 0.13).scale.set(1.15, 0.62, 0.7);
    }
  } else {
    turned(look.wear === 'gown' ? GOWN : look.wear === 'skirt' ? [[0, 0.98], [0.188, 0.98], ...CHEST] : DRESS, top);
    if (look.wear === 'skirt') turned(SKIRT, bottom);
    else add(new THREE.CylinderGeometry(0.192, 0.2, 0.05, 32), shoe, 0, 1.0, 0); // belt
  }

  const limb = (x, y, len, r, material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    add(new THREE.CapsuleGeometry(r, len, 4, 10), material, 0, -len / 2 - r / 2, 0, pivot);
    group.add(pivot);
    return pivot;
  };
  const wide = loose ? 0.28 : 0.24;
  const legs = [-0.11, 0.11].map((x) => limb(x, 0.72, 0.5, loose ? 0.085 : 0.075, look.wear === 'skirt' ? skin : bottom));
  const arms = [-wide, wide].map((x) => limb(x, 1.22, 0.4, bare ? 0.053 : 0.06, bare ? skin : top));
  for (const l of legs) ball(0.09, shoe, 0, -0.65, -0.03, l).scale.set(1, 0.72, 1.45);
  for (const a of arms) {
    ball(0.058, skin, 0, -0.49, 0, a);
    if (bare) add(new THREE.CapsuleGeometry(0.07, 0.09, 4, 12), top, 0, -0.06, 0, a); // short sleeve
  }
  // A long dress sways instead of letting the feet kick through it.
  return { group, legs, arms, tail, above, face, step: look.wear === 'gown' ? 0.4 : 1, dispose: () => made.forEach((m) => m.dispose()) };
}

export function buildCharacter(saved = {}) {
  const body = new THREE.Group();
  let looks = saved, who = 'boy', now = null, phase = 0, amount = 0;
  const dress = () => {
    now?.dispose();
    body.clear();
    now = person(lookOf(who, looks[who]));
    body.add(now.group);
  };
  dress();
  return {
    body,
    get parts() { return now; },
    /** Become the boy or the girl, wearing what `saved` says. */
    be(next, all = looks) {
      who = PEOPLE.includes(next) ? next : 'boy';
      looks = all;
      dress();
    },
    walk(dt, moving) {
      amount += ((moving ? 1 : 0) - amount) * Math.min(1, dt * 10);
      phase += dt * 9;
      const a = Math.sin(phase) * 0.6 * amount, { legs, arms, tail, step } = now;
      legs[0].rotation.x = a * step; legs[1].rotation.x = -a * step;
      arms[0].rotation.x = -a; arms[1].rotation.x = a;
      if (tail) tail.rotation.set(-0.12 * amount, 0, Math.sin(phase) * 0.22 * amount);
      body.position.y = Math.abs(Math.cos(phase)) * 0.03 * amount;
    },
  };
}

/** Light that suits a person seen from the front. */
export function frontLight() {
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(-2, 3, -4);
  return [new THREE.HemisphereLight('#ffffff', '#b9a48c', 2.4), sun];
}

/** A small picture of each person, drawn with the game's own renderer. */
export function portraits(renderer, looks = {}, size = 192) {
  const scene = new THREE.Scene(), me = buildCharacter(looks);
  scene.background = new THREE.Color('#a9cbd6');
  scene.add(me.body, ...frontLight());
  const camera = new THREE.PerspectiveCamera(17, 1, 0.1, 10);
  camera.position.set(-1.1, 1.65, -2.5);
  camera.lookAt(0, 1.47, 0);
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  const pictures = {};
  for (const who of PEOPLE) {
    me.be(who);
    renderer.render(scene, camera);
    pictures[who] = renderer.domElement.toDataURL();
  }
  me.parts.dispose();
  renderer.setPixelRatio(ratio); // the caller puts the size back
  return pictures;
}
