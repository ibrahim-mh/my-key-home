// The house: one hall, six rooms, and the walls and doors you can write on.
import * as THREE from '../vendor/three.module.js';
import { KINDS, firstThings, rect, scaleOf, windowBox } from './layout.js';
import { drawItems } from './surface.js';
import { buildThing } from './things.js';

const WALL_H = 3.2, HALF = 0.08;
const DOOR_W = 1.3, DOOR_H = 2.3;
const HALL = 2, DEPTH = 6, LENGTH = 6;

// Different colours and furniture, so each room is easy to remember.
const ROOMS = [
  { paint: '#f2d6c4', door: '#b5523b', thing: 'bed' },
  { paint: '#cfe0d4', door: '#2f6f5e', thing: 'desk' },
  { paint: '#d3dcec', door: '#34558b', thing: 'shelf' },
  { paint: '#f3e3b3', door: '#c58a1c', thing: 'sofa' },
  { paint: '#e2d3e6', door: '#74497f', thing: 'chest' },
  { paint: '#d9e3bf', door: '#5f7a2c', thing: 'plant' },
];

const mat = (color) => new THREE.MeshLambertMaterial({ color });

export function buildWorld() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1c2b33');
  scene.add(new THREE.HemisphereLight('#fff6e8', '#cdb9a2', 2.6));
  const sun = new THREE.DirectionalLight('#ffe9c9', 1.1);
  sun.position.set(3, 8, 5);
  scene.add(sun);

  const boxes = [];            // things you cannot walk through: {x0,x1,z0,z1}
  const solid = [];            // meshes that taps and looks stop at
  const surfaces = new Map();  // id -> { id, name, kind, w, h, mesh, paint }
  const doors = [];
  const rooms = [];

  const block = (w, h, d, x, y, z, material, collide = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    scene.add(m);
    solid.push(m);
    if (collide) boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    return m;
  };

  const writable = (id, name, kind, w, h, paint, turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(paint));
    mesh.rotation.y = turn;
    const surface = { id, name, kind, w, h, mesh, paint };
    mesh.userData.surface = surface;
    surfaces.set(id, surface);
    solid.push(mesh);
    return mesh;
  };

  const plaster = mat('#e9dfd0');
  const back = -3 * LENGTH;
  const midZ = (3 + back) / 2, spanZ = 3 - back;

  // Floor and ceiling
  block(16.4, 0.1, spanZ + 0.4, 0, -0.05, midZ, mat('#9a7250'), false);
  const ceiling = block(16.4, 0.1, spanZ + 0.4, 0, WALL_H + 0.05, midZ, mat('#f6efe3'), false);
  const boardLine = mat('#8a6446');
  for (let x = -7.5; x < 8; x += 1) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.03, spanZ), boardLine);
    line.rotation.x = -Math.PI / 2;
    line.position.set(x, 0.004, midZ);
    scene.add(line);
  }
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(1.5, spanZ - 2), mat('#7d3b35'));
  runner.rotation.x = -Math.PI / 2;
  runner.position.set(0, 0.008, midZ);
  scene.add(runner);

  // Hall ends and entrance
  block(4.32, WALL_H, HALF * 2, 0, WALL_H / 2, 3, plaster);
  block(4.32, WALL_H, HALF * 2, 0, WALL_H / 2, back, plaster);
  for (const s of [-1, 1]) block(HALF * 2, WALL_H, 3, s * HALL, WALL_H / 2, 1.5, plaster);
  const end = writable('hall-end', 'Hall wall', 'wall', 3.7, 3, '#e9dfd0', 0);
  end.position.set(0, WALL_H / 2, back + HALF + 0.01);
  scene.add(end);
  const entrance = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.06), mat('#4a3528'));
  entrance.position.set(0, 1.2, 3 - HALF - 0.02);
  scene.add(entrance);

  // Outer walls, and the walls between rooms
  for (const s of [-1, 1]) {
    block(HALF * 2, WALL_H, 3 * LENGTH, s * (HALL + DEPTH), WALL_H / 2, back / 2, plaster);
    for (let i = 0; i <= 3; i++) {
      block(DEPTH, WALL_H, HALF * 2, s * (HALL + DEPTH / 2), WALL_H / 2, -i * LENGTH, plaster);
    }
  }

  ROOMS.forEach((room, n) => {
    const s = n % 2 ? 1 : -1;
    const z0 = -Math.floor(n / 2) * LENGTH, z1 = z0 - LENGTH, cz = (z0 + z1) / 2;
    const cx = s * (HALL + DEPTH / 2);
    const id = `room${n + 1}`, label = `Room ${n + 1}`;

    // Hall wall with a doorway
    const side = (LENGTH - DOOR_W) / 2;
    const front = [
      block(HALF * 2, WALL_H, side, s * HALL, WALL_H / 2, z0 - side / 2, plaster),
      block(HALF * 2, WALL_H, side, s * HALL, WALL_H / 2, z1 + side / 2, plaster),
      block(HALF * 2, WALL_H - DOOR_H, DOOR_W, s * HALL, (WALL_H + DOOR_H) / 2, cz, plaster, false),
    ];

    // Three walls to write on
    const long = LENGTH - 0.3, high = 3;
    const far = writable(`${id}-far`, `${label}, wall in front`, 'wall', long, high, room.paint, (-s * Math.PI) / 2);
    far.position.set(s * (HALL + DEPTH - HALF - 0.01), WALL_H / 2, cz);
    const near = writable(`${id}-a`, `${label}, side wall`, 'wall', long, high, room.paint, Math.PI);
    near.position.set(cx, WALL_H / 2, z0 - HALF - 0.01);
    const other = writable(`${id}-b`, `${label}, side wall`, 'wall', long, high, room.paint, 0);
    other.position.set(cx, WALL_H / 2, z1 + HALF + 0.01);
    scene.add(far, near, other);

    // Door, hinged on one side and opening into the room
    const hinge = new THREE.Group();
    hinge.position.set(s * HALL, 0, cz + DOOR_W / 2);
    scene.add(hinge);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, DOOR_H, DOOR_W - 0.02), mat(room.door));
    leaf.position.set(0, DOOR_H / 2, -DOOR_W / 2);
    const face = writable(`${id}-door`, `${label} door`, 'door', DOOR_W - 0.06, DOOR_H - 0.06, room.door, (-s * Math.PI) / 2);
    face.position.set(-s * 0.045, DOOR_H / 2, -DOOR_W / 2);
    const brass = mat('#e7c15a');
    for (const k of [-1, 1]) {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), brass);
      knob.position.set(k * 0.09, 1.02, -DOOR_W + 0.13);
      hinge.add(knob);
    }
    hinge.add(leaf, face);
    solid.push(leaf);

    const door = {
      id, label, hinge, x: s * HALL, z: cz, open: false, swing: 0, inward: -s * 1.5,
      surface: surfaces.get(`${id}-door`),
      box: { x0: s * HALL - HALF, x1: s * HALL + HALF, z0: cz - DOOR_W / 2, z1: cz + DOOR_W / 2 },
    };
    leaf.userData.door = face.userData.door = door;
    doors.push(door);

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    scene.add(group);
    const made = {
      id, label, side: s, cx, cz, group, door, boxes: [], things: [], shown: true,
      panels: { far, a: near, b: other }, front: [...front, hinge],
      first: firstThings(room.thing, room.door, s),
    };
    setThings(made, made.first);
    showRoom(made, false);
    rooms.push(made);
  });

  const targets = [...solid, ...rooms.map((r) => r.group)]; // for taps and looks
  return { scene, boxes, targets, surfaces, doors, rooms, ceiling };
}

const inRoom = (room, x, z) => Math.abs(x - room.cx) < 3.05 && Math.abs(z - room.cz) < 3;
export const roomAt = (world, x, z) => world.rooms.find((r) => inRoom(r, x, z)) ?? null;

/** Move one built thing to where its numbers say it is. */
export function putThing(room, group, t) {
  if (t.k !== 'window') {
    group.position.set(t.x, 0, t.z);
    group.rotation.y = ((t.r ?? 0) * Math.PI) / 2;
    return;
  }
  const panel = room.panels[t.on];
  group.position.set(t.x, t.y, 0).applyEuler(panel.rotation).add(panel.position);
  group.position.x -= room.cx;
  group.position.z -= room.cz;
  group.rotation.y = panel.rotation.y;
}

/**
 * Furnish a room from a list. Shapes and colours are shared, so this is cheap.
 * `cut` keeps wall pieces low, to see behind them while building.
 */
export function setThings(room, things, cut = false) {
  room.things = things.filter((t) => KINDS[t.k]);
  room.group.clear();
  room.boxes.length = 0;
  for (const p of Object.values(room.panels)) p.userData.surface.windows = [];
  for (const t of room.things) {
    const group = buildThing(t);
    group.userData.thing = t;
    putThing(room, group, t);
    if (cut && t.k === 'wall') group.scale.y = 0.2;
    room.group.add(group);
    if (t.k === 'window') {
      const { surface } = room.panels[t.on].userData;
      surface.windows.push(windowBox(t));
      for (const m of group.children) m.userData.surface = surface; // tap through to the wall
    } else if (!KINDS[t.k].flat) {
      const r = rect(t);
      room.boxes.push({
        x0: room.cx + r.x0, x1: room.cx + r.x1, z0: room.cz + r.z0, z1: room.cz + r.z1,
        low: KINDS[t.k].h * scaleOf(t).y < 1.5, // the camera can look over it
      });
    }
  }
}

/** Closed rooms are not drawn, and their wall pictures are let go. */
export function showRoom(room, shown) {
  if (room.shown === shown) return;
  room.shown = shown;
  room.group.visible = shown;
  for (const p of Object.values(room.panels)) {
    p.visible = shown;
    p.userData.surface.hidden = !shown;
    paintSurface(p.userData.surface);
  }
}

const PX_PER_M = matchMedia('(pointer: coarse)').matches ? 220 : 300;

/** Put what is written onto the wall in the 3D world. */
export function paintSurface(surface, items = surface.items) {
  surface.items = items;
  const m = surface.mesh.material;
  if (m.map) {
    m.map.image.width = 0; // phones are slow to give this memory back otherwise
    m.map.dispose();
    m.map = null;
  }
  const plain = items?.length === 1 && items[0].t === 'fill'; // no picture needed
  if (items?.length && !plain && !surface.hidden) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(surface.w * PX_PER_M);
    canvas.height = Math.round(surface.h * PX_PER_M);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = surface.paint;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawItems(ctx, items, surface, PX_PER_M);
    m.map = new THREE.CanvasTexture(canvas);
    m.map.colorSpace = THREE.SRGBColorSpace;
    m.map.anisotropy = 8;
  }
  m.color.set(m.map ? '#ffffff' : plain ? items[0].c : surface.paint);
  m.needsUpdate = true;
}

export function buildCharacter() {
  const body = new THREE.Group();
  const coat = mat('#e8a33a'), skin = mat('#c98f6b'), trousers = mat('#2f4858'), hair = mat('#3a2a22');
  const add = (geo, material, x, y, z, parent = body) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  add(new THREE.CapsuleGeometry(0.22, 0.4, 6, 16), coat, 0, 1.0, 0);
  add(new THREE.SphereGeometry(0.19, 24, 18), skin, 0, 1.52, 0);
  const cap = add(new THREE.SphereGeometry(0.208, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.53, 0.012);
  cap.rotation.x = 0.7; // covers the back of the head
  for (const k of [-1, 1]) add(new THREE.SphereGeometry(0.022, 10, 8), hair, k * 0.07, 1.53, -0.178);
  const limb = (x, y, len, r, material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    add(new THREE.CapsuleGeometry(r, len, 4, 10), material, 0, -len / 2 - r / 2, 0, pivot);
    body.add(pivot);
    return pivot;
  };
  const legs = [limb(-0.11, 0.72, 0.5, 0.085, trousers), limb(0.11, 0.72, 0.5, 0.085, trousers)];
  const arms = [limb(-0.28, 1.22, 0.4, 0.06, coat), limb(0.28, 1.22, 0.4, 0.06, coat)];
  let phase = 0, amount = 0;
  return {
    body,
    walk(dt, moving) {
      amount += ((moving ? 1 : 0) - amount) * Math.min(1, dt * 10);
      phase += dt * 9;
      const a = Math.sin(phase) * 0.6 * amount;
      legs[0].rotation.x = a; legs[1].rotation.x = -a;
      arms[0].rotation.x = -a; arms[1].rotation.x = a;
      body.position.y = Math.abs(Math.cos(phase)) * 0.03 * amount;
    },
  };
}
