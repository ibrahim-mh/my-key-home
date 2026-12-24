// The person you play: a boy or a girl. Faces away from the camera, towards -z.
import * as THREE from '../vendor/three.module.js';

export const PEOPLE = ['boy', 'girl'];
const mat = (color) => new THREE.MeshLambertMaterial({ color });

function person(who) {
  const group = new THREE.Group();
  const girl = who === 'girl';
  const top = mat(girl ? '#8f63c9' : '#e8a33a'), skin = mat('#c98f6b'), hair = mat(girl ? '#6e3b22' : '#3a2a22');
  const legsIn = mat(girl ? '#f1e4d3' : '#2f4858'), shoe = mat(girl ? '#d8574a' : '#f6efe3'), dark = mat('#2a1d18');
  const add = (geo, material, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const ball = (r, material, x, y, z, parent) => add(new THREE.SphereGeometry(r, 20, 14), material, x, y, z, parent);

  // Head
  ball(0.19, skin, 0, 1.52, 0);
  for (const k of [-1, 1]) {
    ball(0.022, dark, k * 0.07, 1.53, -0.178);
    ball(0.035, skin, k * 0.188, 1.51, 0);
  }
  const cap = add(new THREE.SphereGeometry(0.208, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.53, 0.012);
  cap.rotation.x = 0.7; // covers the back of the head

  // Hair and clothes
  let tail = null;
  if (girl) {
    // The dress in one piece, from hem to neck: [radius, height]
    const dress = [[0, 0.56], [0.32, 0.53], [0.33, 0.56], [0.27, 0.74], [0.21, 0.92], [0.185, 1.02], [0.19, 1.14], [0.185, 1.24], [0.15, 1.32], [0.08, 1.37], [0, 1.38]];
    add(new THREE.LatheGeometry(dress.map(([r, y]) => new THREE.Vector2(r, y)), 32), top, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.192, 0.2, 0.05, 32), shoe, 0, 1.0, 0); // belt
    tail = new THREE.Group();
    tail.position.set(0, 1.63, 0.19);
    group.add(tail);
    ball(0.05, shoe, 0, 0, 0.01, tail); // hair band
    const lock = add(new THREE.CapsuleGeometry(0.07, 0.24, 6, 14), hair, 0, -0.17, 0.07, tail);
    lock.rotation.x = -0.25;
  } else {
    add(new THREE.CapsuleGeometry(0.22, 0.4, 6, 16), top, 0, 1.0, 0);
    const hood = add(new THREE.SphereGeometry(0.15, 20, 12), mat('#cf8a26'), 0, 1.29, 0.13);
    hood.scale.set(1.15, 0.62, 0.7);
    for (const [x, y, z, r] of [[0, 1.72, -0.06, 0.07], [-0.07, 1.71, -0.03, 0.06], [0.08, 1.7, -0.04, 0.06]]) ball(r, hair, x, y, z);
  }

  const limb = (x, y, len, r, material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    add(new THREE.CapsuleGeometry(r, len, 4, 10), material, 0, -len / 2 - r / 2, 0, pivot);
    group.add(pivot);
    return pivot;
  };
  const wide = girl ? 0.24 : 0.28;
  const legs = [-0.11, 0.11].map((x) => limb(x, 0.72, 0.5, girl ? 0.075 : 0.085, legsIn));
  const arms = [-wide, wide].map((x) => limb(x, 1.22, 0.4, 0.06, top));
  for (const l of legs) ball(0.09, shoe, 0, -0.65, -0.03, l).scale.set(1, 0.72, 1.45);
  for (const a of arms) ball(0.058, skin, 0, -0.49, 0, a);
  return { group, legs, arms, tail };
}

export function buildCharacter() {
  const body = new THREE.Group();
  const people = Object.fromEntries(PEOPLE.map((who) => [who, person(who)]));
  for (const p of Object.values(people)) body.add(p.group);
  let now, phase = 0, amount = 0;
  const be = (who) => {
    now = people[who] ?? people.boy;
    for (const p of Object.values(people)) p.group.visible = p === now;
  };
  be('boy');
  return {
    body,
    be,
    walk(dt, moving) {
      amount += ((moving ? 1 : 0) - amount) * Math.min(1, dt * 10);
      phase += dt * 9;
      const a = Math.sin(phase) * 0.6 * amount, { legs, arms, tail } = now;
      legs[0].rotation.x = a; legs[1].rotation.x = -a;
      arms[0].rotation.x = -a; arms[1].rotation.x = a;
      if (tail) tail.rotation.set(-0.12 * amount, 0, Math.sin(phase) * 0.22 * amount);
      body.position.y = Math.abs(Math.cos(phase)) * 0.03 * amount;
    },
  };
}

/** A small picture of each person, drawn with the game's own renderer. */
export function portraits(renderer, size = 192) {
  const scene = new THREE.Scene(), me = buildCharacter();
  scene.background = new THREE.Color('#a9cbd6');
  scene.add(me.body, new THREE.HemisphereLight('#ffffff', '#b9a48c', 2.4));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(-2, 3, -4);
  scene.add(sun);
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
  renderer.setPixelRatio(ratio); // the caller puts the size back
  return pictures;
}
