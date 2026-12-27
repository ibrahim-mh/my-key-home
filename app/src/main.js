import * as THREE from '../vendor/three.module.js';
import { changeKey, createLock, makeKey, parseSealed, seal, tidyKey, unsealTyped } from './crypto.js';
import { createSaver } from './saver.js';
import * as store from './store.js';
import { addressOf, createOnline } from './online.js';
import { SERVER } from './server.js';
import { createBuilder } from './builder.js';
import { buildCharacter, portraits } from './character.js';
import { kindOf, scaleOf } from './layout.js';
import { FLOOR, buildWorld, paintSurface, roomAt, setThings, showRoom } from './world.js';
import { BODY, findWay } from './path.js';
import { createEditor } from './editor.js';
import { createDresser } from './dresser.js';
import { setModels } from './own.js';

const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- the house

let lock = null;   // encryption key, only ever in memory
let address = null; // where the online copy goes, only while the house is kept online
let current = null; // { id, name, kept, online } of the open house
let house = null;  // { version, created, me: 'boy' | 'girl', surfaces: { id: { at, items } }, doors: { id: open }, rooms: { id: { at, things } }, models: { id: model }, look: { boy, girl }, name (once it is kept online) }
const newHouse = (who) => ({ version: 1, created: new Date().toISOString(), me: who, surfaces: {}, doors: {}, rooms: {} });

// ---------------------------------------------------------------- saving

let stale = false;
const online = createOnline({ server: SERVER, store });

function status(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

let told = '';  // the last problem that was explained
let there = ''; // how the online copy is doing: '', 'saved' or an error code
function showSaved() {
  if (stale) return;
  if (there === 'CHANGED') return status('Changed elsewhere', true);
  status({ '': 'Saved', saved: 'Saved online' }[there] ?? 'Not online yet'); // short: it must fit on a phone
}

// Waits for a pause in the playing: all players share a small number of free saves a day.
// Leaving, or putting the phone away, sends at once.
const sender = createSaver({
  delay: 60_000,
  write: () => online.push(current.id, address),
  onStatus(state, err) {
    if (state === 'saving') there = '';
    else if (state === 'saved') there = 'saved', told = '';
    else {
      there = err.code ?? 'OFFLINE';
      if (there === 'CHANGED') sender.stop();
      else setTimeout(sender.now, 2 * 60_000);
      if (there === 'OFFLINE') console.warn(err);
      else if (told !== there) say(err.message, 9000);
      told = there;
    }
    if (!saver.pending) showSaved();
  },
});
addEventListener('online', () => { if (address) sender.now(); });

const saver = createSaver({
  async write(stopped) {
    const sealed = await seal(lock, house);
    if (stopped()) return;
    await store.save(current.id, sealed);
    showCopyState();
    if (address) sender.soon();
  },
  onStatus(state, err) {
    if (err) console.error(err);
    if (state === 'failed') status('Not saved! Use "Save house file"', true);
    else if (state === 'saved') showSaved();
    else status('Saving…');
  },
});

store.onChangedElsewhere((id) => {
  if (!house || id !== current.id) return;
  stale = true; // never overwrite newer writing from another tab
  saver.stop();
  sender.stop();
  status('Open in another tab. Leave and come back.', true);
});

// ---------------------------------------------------------------- 3D world

const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 60);
let builder = null, dresser = null;
const world = buildWorld();
const me = buildCharacter();
let pictures = portraits(renderer);
for (const who of ['boy', 'girl']) $(`pic-${who}`).src = pictures[who];
const player = new THREE.Group();
player.add(me.body);
world.scene.add(player);

let yaw = 0, pitch = -0.06, heading = 0;
player.position.set(0, 0, 5.7);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 74 : 62;
  camera.updateProjectionMatrix();
  builder?.fit();
  dresser?.fit();
}

const blockedAt = (x, z, r, looking = false) => {
  const hits = (b) => !(looking && b.low) && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r;
  return world.boxes.some(hits) || world.rooms.some((o) => o.boxes.some(hits)) || world.doors.some((d) => !d.open && hits(d.box));
};

const editor = createEditor({
  onChange(surface, items) {
    if (surface.kind === 'face') return dresser.drawn(items);
    if (items.length) house.surfaces[surface.id] = { at: new Date().toISOString(), items: structuredClone(items) };
    else delete house.surfaces[surface.id];
    saver.soon();
  },
  onClose(surface, items) {
    if (surface.kind === 'face') return dresser.back();
    paintSurface(surface, items);
    $('hud').hidden = false;
    saver.now();
  },
});

builder = createBuilder({
  world, player, renderer, canvas,
  models: () => house.models ?? {},
  onModels(models) {
    house.models = models;
    saver.soon();
  },
  onChange(room, things) {
    (house.rooms ??= {})[room.id] = { at: new Date().toISOString(), things };
    saver.soon();
  },
  onClose(room) {
    const p = player.position;
    if (blockedAt(p.x, p.z, BODY)) { // something now stands where you stood
      p.set(room.cx - room.side * 2.4, 0, room.cz);
      yaw = heading = (-room.side * Math.PI) / 2;
    }
    $('hud').hidden = false;
    saver.now();
  },
});
dresser = createDresser({
  renderer, canvas, me, editor,
  onChange(who, look) {
    (house.look ??= {})[who] = look;
    me.be(who, house.look);
    saver.soon();
  },
  onClose() {
    become(house.me ?? 'boy', true);
    $('hud').hidden = false;
    saver.now();
  },
});
addEventListener('resize', resize);
resize();

function standStill() {
  keys.clear();
  stick = null;
  looks.clear();
  drawStick();
  stopWalking();
  faced = null;
  $('hud').hidden = true;
}

function build(room) {
  standStill();
  showRoom(room, true);
  builder.open(room);
}

function dress(tab) {
  standStill();
  dresser.open(house.me ?? 'boy', house.look?.[house.me ?? 'boy'], tab);
}

function write(surface) {
  standStill();
  editor.open(surface, house.surfaces[surface.id]);
}

function toggle(door) {
  if (door.open) {
    const p = player.position, b = door.box, r = 0.3;
    if (p.x > b.x0 - r && p.x < b.x1 + r && p.z > b.z0 - r && p.z < b.z1 + r) {
      return say('Step out of the doorway to close the door.');
    }
  }
  if (trip) stopWalking();
  door.open = !door.open;
  house.doors[door.id] = door.open;
  saver.soon();
}

// ---------------------------------------------------------------- controls

const keys = new Set();
const WALK = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
const playing = () => house && !editor.isOpen && !builder.room && !dresser.isOpen;

addEventListener('keydown', (e) => {
  if (!playing() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (WALK[e.code] || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    keys.add(e.code);
    e.preventDefault();
  } else if (!e.repeat && ['KeyE', 'KeyF', 'KeyB'].includes(e.code)) {
    e.preventDefault();
    offers.find((o) => o.key === e.code.at(-1))?.run();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// Touch: a tap walks there. A drag on the left half is a joystick under the thumb,
// a drag on the right half looks around.
let stick = null; // { id, x, y, dx, dy }
const looks = new Map();
const REACH = 56; // how far the thumb goes for full speed
function drawStick() {
  $('stick').hidden = !stick;
  if (!stick) return;
  $('stick').style.transform = `translate(${stick.x}px, ${stick.y}px)`;
  $('stick').firstElementChild.style.transform = `translate(${stick.kx}px, ${stick.ky}px)`;
}
function pushStick(e) {
  let x = e.clientX - stick.x, y = e.clientY - stick.y;
  const far = Math.hypot(x, y);
  if (far > REACH) { // the circle comes along, so turning back works at once
    const over = 1 - REACH / far;
    stick.x += x * over;
    stick.y += y * over;
    x -= x * over;
    y -= y * over;
  }
  const push = Math.min(1, far / REACH);
  const speed = push ** 1.5 / (Math.hypot(x, y) || 1); // small moves are slow
  Object.assign(stick, { dx: x * speed, dy: y * speed, kx: x, ky: y });
  drawStick();
}

// The right mouse button does nothing, except paste menus in text boxes.
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest?.('textarea, input:not([type=color])')) e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (!playing() || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const start = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  const walks = e.pointerType !== 'mouse' && e.clientX < innerWidth / 2;
  looks.set(e.pointerId, { ...start, lx: e.clientX, ly: e.clientY, walks });
});
canvas.addEventListener('pointermove', (e) => {
  if (stick?.id === e.pointerId) {
    pushStick(e);
    return;
  }
  const l = looks.get(e.pointerId);
  if (!l) return;
  if (Math.hypot(e.clientX - l.x, e.clientY - l.y) > (e.pointerType === 'mouse' ? 8 : 12)) l.moved = true;
  if (!l.moved) return;
  if (l.walks && !stick) {
    looks.delete(e.pointerId);
    stick = { id: e.pointerId, x: l.x, y: l.y };
    return pushStick(e);
  }
  looked();
  yaw -= (e.clientX - l.lx) * 0.0055;
  pitch = Math.min(0.6, Math.max(-0.6, pitch - (e.clientY - l.ly) * 0.004));
  l.lx = e.clientX;
  l.ly = e.clientY;
});
const lift = (e) => {
  if (stick?.id === e.pointerId) {
    stick = null;
    drawStick();
  }
  const l = looks.get(e.pointerId);
  looks.delete(e.pointerId);
  if (l && !l.moved && e.type === 'pointerup' && playing()) tap(e.clientX, e.clientY, e.pointerType === 'mouse');
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

const ray = new THREE.Raycaster();
const eye = new THREE.Vector3(), ahead = new THREE.Vector3();

function tap(x, y, mouse) {
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  ray.far = 40;
  const hit = ray.intersectObjects(world.targets, true)[0];
  if (!hit) return;
  const { door, surface, dress: tab } = hit.object.userData;
  const p = player.position;
  const far = Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
  if (stick) { // one thumb is already walking
    if (door && far < 5) toggle(door);
    return;
  }
  if (mouse && far < 5 && (tab || door || surface)) {
    if (tab) dress(tab);
    else if (door) toggle(door);
    else write(surface);
    return;
  }

  // Walk to it. A tap on a wall must not open the paints by mistake, so there the button waits. The same for closing a door.
  if (door) {
    const s = Math.sign(door.x) * (roomAt(world, p.x, p.z)?.door === door ? 1 : -1);
    const near = Math.hypot(door.x - p.x, door.z - p.z) < 1.6 && Math.abs(door.x - p.x) > 0.4;
    return walkTo(near ? p : { x: door.x + s * 0.95, z: door.z }, {
      look: door, face: { door },
      then: door.open ? null : () => { if (!door.open) toggle(door); }, // closing one takes the button
    });
  }
  if (surface) {
    const turn = hit.object.userData.surface.mesh.rotation.y; // the wall's, also for a window in it
    const off = 1.3;
    return walkTo({ x: hit.point.x + Math.sin(turn) * off, z: hit.point.z + Math.cos(turn) * off }, { look: hit.point, face: { surface } });
  }
  let o = hit.object;
  while (o && !o.userData.thing) o = o.parent;
  const t = o?.userData.thing;
  if (t && !kindOf(t).flat) {
    const at = o.getWorldPosition(new THREE.Vector3());
    if (!tab) return walkTo(hit.point, { look: at });
    const turn = o.rotation.y, off = kindOf(t).d * scaleOf(t).z / 2 + 0.7; // in front of the mirror
    return walkTo({ x: at.x + Math.sin(turn) * off, z: at.z + Math.cos(turn) * off }, { look: at, face: { tab } });
  }
  if (hit.point.y < 3) walkTo(hit.point); // not the ceiling
}

// ---------------------------------------------------------------- walking to a tapped place

let trip = null;  // { way: [{ x, z }], look, face, then, stuck }
let faced = null; // what a tap led to: { door }, { surface } or { tab }
let turnTo = null; // the place the view is turning to after a walk
let hands = false; // the player turns the view, so leave it alone during this walk
const mark = new THREE.Mesh(
  new THREE.RingGeometry(0.17, 0.25, 40),
  new THREE.MeshBasicMaterial({ color: '#ffd34d', transparent: true, depthWrite: false }),
);
mark.rotation.x = -Math.PI / 2;
mark.visible = false;
world.scene.add(mark);

function walkTo(goal, { look = null, face = null, then = null } = {}) {
  const p = player.position, room = roomAt(world, goal.x, goal.z);
  const boxes = [
    ...world.boxes, ...world.rooms.flatMap((r) => r.boxes),
    ...world.doors.filter((d) => !d.open).map((d) => d.box),
  ];
  const way = goal === p ? [] : findWay(FLOOR, boxes, p, goal, (x, z) => roomAt(world, x, z) === room);
  faced = turnTo = null;
  hands = false;
  trip = { way, look, face, then, stuck: 0 };
  const end = way.at(-1);
  if (end) mark.position.set(end.x, 0.03, end.z);
  mark.visible = !!end;
}

function stopWalking() {
  trip = turnTo = null;
  mark.visible = false;
}

function looked() {
  hands = true;
  turnTo = null;
  if (!trip) faced = null;
}

function arrive() {
  const { look, face, then } = trip, p = player.position;
  stopWalking();
  // Something may stand in the way: then only offer what is really near.
  const near = look && Math.hypot(look.x - p.x, look.z - p.z) < 3.4;
  if (look) {
    heading = Math.atan2(p.x - look.x, p.z - look.z);
    if (!hands) turnTo = look;
  }
  if (!near) return;
  faced = face;
  if (then) then();
  else if (face) nudge();
}

/** Shows which button belongs to what was tapped. */
function nudge() {
  updateOffers();
  const b = $('actions').firstElementChild;
  b?.classList.remove('now');
  void b?.offsetWidth; // start again if it is still running
  b?.classList.add('now');
}

const between = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Buttons for whatever is right in front of you.
let offers = [], offered = '';
function offerThis(list, tab, wall) {
  if (tab) list.push({ key: 'E', text: tab === 'makeup' ? 'Look in the mirror' : 'Change clothes', run: () => dress(tab) });
  else if (wall) list.push({ key: 'E', text: house.surfaces[wall.id] ? 'Read or paint' : 'Write or paint', run: () => write(wall) });
}
function updateOffers() {
  const p = player.position, next = [];
  const door = faced?.door ?? world.doors
    .map((d) => {
      const dx = d.x - p.x, dz = d.z - p.z;
      return { d, far: Math.hypot(dx, dz), facing: -Math.sin(yaw) * dx - Math.cos(yaw) * dz };
    })
    .filter((o) => o.far < 1.3 || (o.far < 2.8 && o.facing > o.far * 0.7))
    .sort((a, b) => a.far - a.facing - (b.far - b.facing))[0]?.d; // the one you look at
  if (faced && !faced.door) offerThis(next, faced.tab, faced.surface);
  else if (door) {
    next.push({ key: 'E', text: door.open ? 'Close door' : 'Open door', run: () => toggle(door) });
    const inHall = Math.abs(p.x) < Math.abs(door.x);
    if (!door.open && inHall) next.push({ key: 'F', text: 'Write or paint', run: () => write(door.surface) });
  } else {
    eye.set(p.x, 1.5, p.z);
    ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    ray.set(eye, ahead);
    ray.far = 2.8;
    eye.y = 1.1; // the height of a mirror, whatever its size
    ray.set(eye, ahead);
    const tab = ray.intersectObjects(world.targets, true)[0]?.object.userData.dress;
    eye.y = 1.5;
    ray.set(eye, ahead);
    ray.far = 3.4;
    const s = !tab && ray.intersectObjects(world.targets, true)[0]?.object.userData.surface;
    offerThis(next, tab, s?.kind === 'wall' && s);
  }
  const room = roomAt(world, p.x, p.z);
  if (room) next.push({ key: 'B', text: 'Build room', run: () => build(room) });
  offers = next;
  const id = next.map((o) => o.text).join('|');
  if (id === offered) return;
  offered = id;
  $('actions').replaceChildren(...next.map((o, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = touch ? o.text : `${o.text} (${o.key})`;
    if (i === 0) b.className = 'main';
    b.addEventListener('click', () => { b.blur(); offers.find((x) => x.key === o.key)?.run(); });
    return b;
  }));
}

let sayTimer = 0;
function say(text, ms = 3500) {
  $('help').textContent = text;
  $('help').classList.remove('gone');
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => $('help').classList.add('gone'), ms);
}

// ---------------------------------------------------------------- each frame

const head = new THREE.Vector3(), want = new THREE.Vector3(), camAt = new THREE.Vector3();
let camDist = 0;

function move(dt) {
  let mx = 0, my = 0;
  for (const k of keys) if (WALK[k]) { mx += WALK[k][0]; my += WALK[k][1]; }
  const turning = keys.has('ArrowLeft') - keys.has('ArrowRight');
  if (turning) {
    looked();
    yaw += turning * dt * 2.2;
  }
  if (stick) {
    mx += stick.dx;
    my -= stick.dy;
    if (!looks.size) yaw -= stick.dx * dt * 1.5; // the view comes along in a bend
  }
  const len = Math.hypot(mx, my);
  let moving = len > 0.06;
  if (moving) {
    stopWalking();
    faced = null;
    const speed = (3.1 * Math.min(1, len)) / len;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const vx = (mx * cos - my * sin) * speed, vz = (-mx * sin - my * cos) * speed;
    const p = player.position, r = BODY;
    if (!blockedAt(p.x + vx * dt, p.z, r)) p.x += vx * dt;
    if (!blockedAt(p.x, p.z + vz * dt, r)) p.z += vz * dt;
    heading = Math.atan2(-vx, -vz);
  } else if (trip) {
    moving = stepAlong(dt);
  }
  if (turnTo) {
    const left = between(Math.atan2(player.position.x - turnTo.x, player.position.z - turnTo.z), yaw);
    yaw += left * Math.min(1, dt * 5);
    if (Math.abs(left) < 0.01) turnTo = null;
  }
  player.rotation.y += between(heading, player.rotation.y) * Math.min(1, dt * 12);
  mark.scale.setScalar(1 + 0.12 * Math.sin(performance.now() / 160));
  me.walk(dt, moving);
}

/** One step towards the tapped place. False once there. */
function stepAlong(dt) {
  const p = player.position, next = trip.way[0];
  if (!next) return arrive(), false;
  const dx = next.x - p.x, dz = next.z - p.z, far = Math.hypot(dx, dz), step = 3.1 * dt;
  if (far <= step) {
    if (!blockedAt(next.x, next.z, BODY)) p.set(next.x, 0, next.z);
    trip.way.shift();
    return true;
  }
  const x = p.x + (dx / far) * step, z = p.z + (dz / far) * step, was = { x: p.x, z: p.z };
  if (!blockedAt(x, p.z, BODY)) p.x = x;
  if (!blockedAt(p.x, z, BODY)) p.z = z;
  trip.stuck = Math.hypot(p.x - was.x, p.z - was.z) < step / 5 ? trip.stuck + dt : 0;
  if (trip.stuck > 0.4) trip.way.length = 0;
  heading = Math.atan2(-dx, -dz);
  if (!hands) { // the view turns with the walk, never fast
    const turn = between(heading, yaw) * 2.2;
    yaw += Math.min(2, Math.max(-2, turn)) * dt;
  }
  return true;
}

function follow(dt) {
  // Over the shoulder, sliding in closer whenever a wall is in the way.
  const p = player.position;
  head.set(p.x, 1.6, p.z);
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  want.set(p.x + sin * 2.7 + cos * 0.5, 1.95 - pitch * 1.2, p.z + cos * 2.7 - sin * 0.5);
  let clear = 0;
  for (let i = 1; i <= 24; i++) {
    camAt.lerpVectors(head, want, i / 24);
    if (blockedAt(camAt.x, camAt.z, 0.14, true)) break;
    clear = i / 24;
  }
  camDist = clear < camDist ? clear : camDist + (clear - camDist) * Math.min(1, dt * 6);
  camera.position.lerpVectors(head, want, camDist);
  camera.rotation.set(pitch - 0.05, yaw, 0, 'YXZ');
  me.body.visible = camDist > 0.38;
}

let last = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (house && builder.room) return builder.draw();
  if (house && dresser.isOpen) return editor.isOpen ? undefined : dresser.draw(dt);
  if (!playing()) return;
  move(dt);
  for (const d of world.doors) {
    d.swing += ((d.open ? 1 : 0) - d.swing) * Math.min(1, dt * 7);
    d.hinge.rotation.y = d.inward * d.swing;
  }
  const here = roomAt(world, player.position.x, player.position.z);
  for (const r of world.rooms) showRoom(r, r === here || r.door.swing > 0.01);
  follow(dt);
  updateOffers();
  renderer.render(world.scene, camera);
});

// ---------------------------------------------------------------- front door

let houses = [];
let mode = 'new';   // one of GATE
let chosen = null;  // the house picked at the gate
let copyText = '';  // a saved copy waiting for its key
const LAST = 'gameapp.last';
const KEEP_KEY = 'Your house is kept online, so this key alone brings it back on any device. Write it down. Nobody can find a lost key, not even us.';
const KEEP_BOTH = 'If this browser is ever lost, the key and the house file bring your house back in any other. You need both. The file holds the house as it is now, so save it again after you change things.';

const GATE = {
  new: ['A house only you can enter. What is it called?', 'Make my house'],
  key: ['This is the key to your house. Keep it somewhere safe, away from this browser.', 'Go in'],
  open: ['Type the key to go in.', 'Open the door'],
  kept: ['Welcome back. Everything is where you left it.', 'Go in'],
  import: ['Your saved house will be added here. Type its key.', 'Open the door'],
  rename: ['Give this house a new name.', 'Save name'],
  rekey: ['You get a new key. Everything inside stays the same.', 'Make a new key'],
  bring: ['Type the key of a house that is kept online. It will be added here.', 'Bring my house'],
  online: ['Your house is locked on this device first. Then the locked house goes to our server, and again when you change it. With the key you can open it on any device. Without the key nobody can, not even us. Not a grown-up yet? Ask one first.', 'Yes, keep it online'],
  offline: ['The online copy will be deleted. Your house stays on this device. Your other devices keep what they have.', 'Take it off the internet'],
  lock: ['After this, the house only opens with its key. Do you have it?', 'Yes, lock it'],
};
// Safari can clear a site after a week without a visit. The Home Screen app is spared.
const inSafariTab = navigator.standalone === false && touch;

const clearFields = () => { for (const id of ['key', 'name']) $(id).value = ''; };

async function showGate(next, pick = chosen) {
  if (next === 'open' && pick?.kept) next = 'kept';
  const showsKey = next === 'key' || next === 'lock';
  const key = showsKey ? await store.keyOf(pick.id) : '';
  mode = next;
  chosen = pick;
  const home = mode === 'open' || mode === 'kept';
  const named = mode === 'new' || mode === 'import' || mode === 'rename';
  const keyed = mode === 'open' || mode === 'import' || mode === 'bring' || (mode === 'rekey' && !chosen.kept);
  [$('intro').textContent, $('enter').textContent] = GATE[mode];
  $('error').textContent = '';
  $('houses').hidden = !houses.length || showsKey;
  $('houses').replaceChildren(...[...houses, null].map((h) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = h ? h.name : '+ New house';
    b.setAttribute('aria-pressed', h ? mode !== 'new' && mode !== 'import' && mode !== 'bring' && h.id === chosen?.id : mode === 'new');
    b.addEventListener('click', () => {
      clearFields();
      showGate(h ? 'open' : 'new', h);
    });
    return b;
  }));
  $('name-row').hidden = !named;
  $('name').required = named;
  $('who-row').hidden = mode !== 'new';
  $('key-row').hidden = !keyed;
  $('key').required = keyed;
  $('keep-row').hidden = mode !== 'open' && mode !== 'import' && mode !== 'bring';
  $('made').hidden = !showsKey;
  $('made-key').textContent = key;
  $('copy-key').textContent = '1. Copy the key';
  $('copy-house').textContent = '2. Save the house file';
  $('make-online').hidden = !SERVER || mode !== 'key' || chosen.online;
  $('made-note').textContent = SERVER && chosen?.online ? KEEP_KEY : KEEP_BOTH;
  $('hint').hidden = !(mode === 'new' && inSafariTab);
  $('hint').textContent = 'On iPhone: first tap Share, then Add to Home Screen, and make your house in that app. Safari can clear houses you have not visited for a week.';
  const picking = home || mode === 'new' || mode === 'import' || mode === 'bring';
  $('import').hidden = !picking;
  $('bring').hidden = !picking || !SERVER || mode === 'bring';
  for (const id of ['import', 'bring']) $(id).classList.toggle('quiet', mode !== 'new');
  $('online').hidden = !SERVER || mode !== 'kept';
  $('online').textContent = chosen?.online ? 'Take it off the internet' : 'Keep my house online';
  $('rename').hidden = $('rekey').hidden = !home;
  $('show-key').hidden = $('lock').hidden = mode !== 'kept';
  $('back').hidden = home || mode === 'new' || mode === 'key';
  if (!touch && (named || keyed)) $(named ? 'name' : 'key').focus();
}

async function refresh(id) {
  houses = await store.list();
  return houses.find((h) => h.id === id);
}

/** Become the boy or the girl. The button shows who you would change into. */
function become(who, redraw = false) {
  me.be(who, house.look ?? {});
  if (redraw) {
    pictures = portraits(renderer, house.look);
    resize();
  }
  const other = who === 'girl' ? 'boy' : 'girl';
  $('change-pic').src = pictures[other];
  $('change').setAttribute('aria-label', `Change to the ${other}`);
  $('change').title = `Change to the ${other}`;
}

function enter() {
  become(house.me ?? 'boy', !!house.look);
  for (const s of world.surfaces.values()) if (house.surfaces[s.id]) paintSurface(s, house.surfaces[s.id].items);
  setModels(house.models ?? {});
  for (const r of world.rooms) setThings(r, house.rooms?.[r.id]?.things ?? r.first);
  for (const d of world.doors) {
    d.open = !!house.doors[d.id];
    d.swing = d.open ? 1 : 0;
  }
  clearFields();
  $('made-key').textContent = '';
  document.activeElement?.blur();
  $('gate').hidden = true;
  $('hud').hidden = false;
  showSaved();
  showCopyState();
  document.title = `${current.name} · MyKeyHome`;
  if (address && house.name !== current.name) { // renamed while the house was locked
    house.name = current.name;
    saver.soon();
  }
  say(news || (touch
    ? 'Tap where you want to go. Tap a door to open it. Drag on the right to look around.'
    : 'Click where you want to go, or walk with W A S D. Drag the mouse to look around.'), 9000);
  news = '';
  if (address) online.due(current.id).then((due) => { if (due) { sender.soon(); sender.now(); } });
  navigator.storage?.persist?.().catch(() => {});
}

let news = ''; // to say on the way in
const NEWS = {
  updated: 'Here is your house with the changes from your other device.',
  both: 'This house was changed here and on another device. You are in the other one. The one from here is now a second house in your list.',
  gone: 'This house is not online any more: it was taken off, or its key was changed, on another device. It is still safe here.',
};

/** Opens the picked house, or the saved copy that was just chosen. */
async function openHouse(name) {
  const keep = $('keep').checked;
  address = null;
  there = '';
  if (mode === 'bring') {
    const id = await online.bring(tidyKey($('key').value.trim()), keep);
    chosen = await refresh(id);
  }
  const adding = mode === 'import';
  const kept = !adding && chosen.kept;
  const sealed = adding ? copyText : await store.load(chosen.id);
  let { key, ...opened } = await unsealTyped(kept ? await store.keyOf(chosen.id) : $('key').value, sealed);
  if (adding) {
    const id = await store.create(name, sealed, { key: keep ? key : undefined, copied: true });
    return { ...opened, current: { id, name, kept: keep } };
  }
  if (!kept && keep) await store.keep(chosen.id, key);
  if (chosen.online && SERVER) {
    try {
      const found = await online.pull(chosen.id, key);
      news = NEWS[found] ?? '';
      if (found !== 'same') {
        chosen = await refresh(chosen.id);
        opened = await unsealTyped(key, await store.load(chosen.id));
      }
      there = 'saved';
    } catch (err) { // go in anyway: the house is here too
      console.warn(err);
      there = 'OFFLINE';
    }
    if (chosen.online) address = await addressOf(key);
    else there = '';
  }
  return { ...opened, current: { ...chosen, kept: kept || keep } };
}

const doors = {
  async new(name) {
    const key = makeKey();
    const id = await store.create(name, await seal(await createLock(key), newHouse($('who-girl').checked ? 'girl' : 'boy')), { key });
    localStorage.setItem(LAST, id);
    await showGate('key', await refresh(id));
  },
  async rename(name) {
    if (chosen.online && chosen.kept) await online.rename(chosen.id, await store.keyOf(chosen.id), name);
    else await store.rename(chosen.id, name);
    await showGate('open', await refresh(chosen.id));
  },
  async rekey() {
    const now = chosen.kept ? await store.keyOf(chosen.id) : (await unsealTyped($('key').value, await store.load(chosen.id))).key;
    const key = makeKey();
    if (chosen.online) await online.pull(chosen.id, now); // needs the internet, or newer changes could be left behind
    const before = await store.load(chosen.id), moved = await online.moved(chosen.id, now, key);
    const { sealed } = await changeKey(now, key, before);
    await store.replace(chosen.id, before, sealed, key, { online: moved });
    if (moved) await online.push(chosen.id, await addressOf(key)).catch(console.warn); // else on the next visit
    await showGate('key', await refresh(chosen.id));
    $('intro').textContent = 'This is your new key. House files saved before now still need the old key, so save a new one.';
  },
  async online() {
    let failed, found;
    try {
      found = await online.start(chosen.id, await store.keyOf(chosen.id));
    } catch (err) {
      failed = err;
    }
    const pick = await refresh(chosen.id);
    if (failed && !pick.online) throw failed;
    await showGate(before, pick);
    $('error').textContent = failed ? 'Your house could not be sent yet. The game tries again when you go in.' : '';
    if (!failed) $('intro').textContent = found === 'both' ? NEWS.both : 'Done. Your house is kept online now, locked with your key.';
  },
  async offline() {
    await online.stop(chosen.id, await store.keyOf(chosen.id));
    await showGate('open', await refresh(chosen.id));
    $('intro').textContent = 'Done. Your house is only on this device now.';
  },
  async lock() {
    await store.forget(chosen.id);
    await showGate('open', await refresh(chosen.id));
  },
};

$('door').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('name').value.trim(), error = $('error');
  error.textContent = '';
  if ($('name').required && !name) return void (error.textContent = 'Give the house a name.');
  const button = $('enter'), label = button.textContent, was = mode;
  $('fields').disabled = true;
  if (mode !== 'rename' && mode !== 'lock') button.textContent = { new: 'Building…', online: 'Sending…', offline: 'Removing…', bring: 'Looking…' }[mode] ?? 'Turning the key…';
  try {
    if (doors[mode]) {
      await doors[mode](name);
      clearFields();
    } else {
      ({ lock, house, current } = await openHouse(name));
      localStorage.setItem(LAST, current.id);
      enter();
    }
  } catch (err) {
    if (err.code !== 'WRONG_KEY') console.error(err);
    // The kept key can only be wrong if the key was changed somewhere else. Ask for it.
    if (err.code === 'WRONG_KEY' && chosen?.kept) await showGate('open', { ...chosen, kept: false });
    else button.textContent = label;
    error.textContent = err.message;
  } finally {
    $('fields').disabled = false;
    if (mode !== was && mode === 'key') $('copy-key').focus();
  }
});

$('copy-key').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('made-key').textContent);
    $('copy-key').textContent = '1. Key copied ✓';
  } catch {
    getSelection().selectAllChildren($('made-key'));
    $('error').textContent = 'Copying is blocked here. Select the key and copy it, or write it down.';
  }
});

/** Hands over the house file. Returns false if the person backed out. */
async function saveCopy({ id, name }, sealed) {
  const { edits } = await store.copyState(id);
  if (await store.giveCopy(name, sealed ?? await store.load(id)) === 'cancelled') return false;
  await store.markCopied(id, edits);
  return true;
}
$('copy-house').addEventListener('click', async () => {
  try {
    if (await saveCopy(chosen)) $('copy-house').textContent = '2. House file saved ✓';
  } catch (err) {
    console.error(err);
    $('error').textContent = 'The house file could not be made. Please try again.';
  }
});

$('show-key').addEventListener('click', () => showGate('key'));
$('lock').addEventListener('click', () => showGate('lock'));
let before = 'open'; // where the question about keeping it online was asked
const askOnline = (from) => () => {
  before = from;
  showGate(chosen.online ? 'offline' : 'online');
};
$('make-online').addEventListener('click', askOnline('key'));
$('online').addEventListener('click', askOnline('open'));
$('bring').addEventListener('click', () => {
  clearFields();
  showGate('bring', null);
});
$('back').addEventListener('click', () => {
  clearFields();
  if (mode === 'online') return showGate(before);
  showGate(chosen ? 'open' : 'new');
});
$('rename').addEventListener('click', () => {
  showGate('rename');
  $('name').value = chosen.name;
  $('name').select();
});
$('rekey').addEventListener('click', () => {
  clearFields();
  showGate('rekey');
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  try {
    const text = await file.text();
    parseSealed(text);
    copyText = text;
    showGate('import', null);
    $('key').value = '';
    $('name').value = file.name.replace(/^(?:gameapp|mykeyhome)-|-\d{4}-\d\d-\d\d|\.json$|\s*\(\d+\)/g, '').replaceAll('-', ' ').trim();
  } catch (err) {
    $('error').textContent = err.message;
  }
});

// ---------------------------------------------------------------- leaving

async function leaveHouse() {
  await saver.now();
  if (saver.pending && !stale && !confirm('Your last change could not be saved. Leave anyway and lose it?')) return;
  if (address && sender.pending) { // not longer than this: it is safe here and goes along next time
    status('Saving online…');
    await Promise.race([sender.now(), new Promise((done) => setTimeout(done, 8000))]);
  }
  location.reload(); // forgets everything in memory
}
$('leave').addEventListener('click', leaveHouse);
$('change').addEventListener('click', () => {
  house.me = house.me === 'girl' ? 'boy' : 'girl';
  become(house.me);
  saver.soon();
  say(`You are the ${house.me} now.`);
});

/** The dot on the button: there is something new that no house file has yet. */
async function showCopyState() {
  const { fresh } = await store.copyState(current.id);
  $('copy').classList.toggle('due', !fresh);
  $('copy').title = fresh ? 'Your house file is up to date' : 'Your house file is missing the latest changes';
}
$('copy').addEventListener('click', async () => {
  // A stopped or failing saver may hold writing the browser does not have, so seal what is on screen.
  if (await saveCopy(current, await seal(lock, house))) say('House file saved. It opens in any browser, with your key.');
  showCopyState();
});

// While the phone keyboard is up, keep the wall and text box above it.
const seen = window.visualViewport;
function fitToKeyboard() {
  const root = document.documentElement, up = seen.scale === 1 && seen.height < innerHeight * 0.78;
  root.style.setProperty('--seen-top', `${up ? seen.offsetTop : 0}px`);
  root.style.setProperty('--seen-height', up ? `${seen.height}px` : '100%');
  $('editor').classList.toggle('typing', up);
}
if (seen) for (const type of ['resize', 'scroll']) seen.addEventListener(type, fitToKeyboard);
document.addEventListener('gesturestart', (e) => e.preventDefault()); // no pinch zoom of the page on iPhone

// Lets the game open without internet once it lives on the web. Not used on
// this computer, where it would only get in the way of changes.
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  const sw = navigator.serviceWorker, updating = !!sw.controller;
  sw.register('sw.js').then((reg) => {
    // A phone can keep the game open for days, so also look when it comes back.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {}); // no internet: try next time
    });
  }).catch((err) => console.warn('Offline mode is off:', err));
  sw.addEventListener('controllerchange', () => {
    // A new version is ready. Show it now if nobody is busy; if not, Leave loads it.
    const busy = house || $('fields').disabled || $('key').value || $('name').value || !['new', 'open', 'kept'].includes(mode);
    if (updating && !busy) location.reload();
  });
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!house) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    saver.now().then(() => { if (address) sender.now(); });
  } else if (Date.now() - hiddenAt > 5 * 60_000) {
    if (!current.kept) leaveHouse();
  }
});

async function start() {
  if (!globalThis.crypto?.subtle) {
    showGate('new');
    $('error').textContent = 'This page needs a secure address (https or localhost) to lock your house.';
    $('fields').disabled = true;
    return;
  }
  try {
    await store.adoptOldHouse();
    houses = await store.list();
  } catch (err) {
    console.error(err);
    showGate('new');
    $('error').textContent = 'The saved houses could not be read here. Nothing was deleted. Try reloading.';
    $('fields').disabled = true;
    return;
  }
  const last = houses.find((h) => h.id === localStorage.getItem(LAST)) ?? houses[0];
  await showGate(last ? 'open' : 'new', last ?? null);
}
start();
