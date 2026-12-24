import * as THREE from '../vendor/three.module.js';
import { changeKey, createLock, parseSealed, seal, unseal } from './crypto.js';
import { createSaver } from './saver.js';
import * as store from './store.js';
import { createBuilder } from './builder.js';
import { buildCharacter, buildWorld, paintSurface, roomAt, setThings, showRoom } from './world.js';
import { createEditor } from './editor.js';

const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- the house

let lock = null;   // encryption key, only ever in memory
let current = null; // { id, name } of the open house
let house = null;  // { version, created, surfaces: { id: { at, items } }, doors: { id: open }, rooms: { id: { at, things } } }
const newHouse = () => ({ version: 1, created: new Date().toISOString(), surfaces: {}, doors: {}, rooms: {} });

// ---------------------------------------------------------------- saving

let stale = false;

function status(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

const saver = createSaver({
  async write(stopped) {
    const sealed = await seal(lock, house);
    if (!stopped()) await store.save(current.id, sealed);
  },
  onStatus(state, err) {
    if (err) console.error(err);
    if (state === 'failed') status('Not saved! Use "Save a copy"', true);
    else status(state === 'saved' ? 'Saved' : 'Saving…');
  },
});

store.onChangedElsewhere((id) => {
  if (!house || id !== current.id) return;
  stale = true; // never overwrite newer writing from another tab
  saver.stop();
  status('Open in another tab. Lock and reopen.', true);
});

// ---------------------------------------------------------------- 3D world

const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 60);
let builder = null;
const world = buildWorld();
const me = buildCharacter();
const player = new THREE.Group();
player.add(me.body);
world.scene.add(player);

let yaw = 0, pitch = -0.06, heading = 0;
player.position.set(0, 0, -0.3);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 74 : 62;
  camera.updateProjectionMatrix();
  builder?.fit();
}

const blockedAt = (x, z, r, looking = false) => {
  const hits = (b) => !(looking && b.low) && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r;
  return world.boxes.some(hits) || world.rooms.some((o) => o.boxes.some(hits)) || world.doors.some((d) => !d.open && hits(d.box));
};

const editor = createEditor({
  onChange(surface, items) {
    if (items.length) house.surfaces[surface.id] = { at: new Date().toISOString(), items: structuredClone(items) };
    else delete house.surfaces[surface.id];
    saver.soon();
  },
  onClose(surface, items) {
    paintSurface(surface, items);
    $('hud').hidden = false;
    saver.now();
  },
});

builder = createBuilder({
  world, player, renderer, canvas,
  onChange(room, things) {
    (house.rooms ??= {})[room.id] = { at: new Date().toISOString(), things };
    saver.soon();
  },
  onClose(room) {
    const p = player.position;
    if (blockedAt(p.x, p.z, 0.27)) { // something now stands where you stood
      p.set(room.cx - room.side * 2.4, 0, room.cz);
      yaw = heading = (-room.side * Math.PI) / 2;
    }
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
  drawStick(0, 0);
  $('hud').hidden = true;
}

function build(room) {
  standStill();
  showRoom(room, true);
  builder.open(room);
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
  door.open = !door.open;
  house.doors[door.id] = door.open;
  saver.soon();
}

// ---------------------------------------------------------------- controls

const keys = new Set();
const WALK = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
const playing = () => house && !editor.isOpen && !builder.room;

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

let stick = null; // { id, x, y, dx, dy }
const looks = new Map();
const knob = $('stick').firstElementChild;
const drawStick = (dx, dy) => { knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`; };

// The right mouse button does nothing, except paste menus in text boxes.
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest?.('textarea, input:not([type=color])')) e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (!playing() || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const start = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  if (e.pointerType !== 'mouse' && !stick && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.55) {
    stick = { id: e.pointerId, ...start, dx: 0, dy: 0 };
  } else {
    looks.set(e.pointerId, { ...start, lx: e.clientX, ly: e.clientY });
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (stick?.id === e.pointerId) {
    let dx = (e.clientX - stick.x) / 45, dy = (e.clientY - stick.y) / 45;
    const len = Math.max(1, Math.hypot(dx, dy));
    stick.dx = dx / len;
    stick.dy = dy / len;
    drawStick(stick.dx, stick.dy);
    return;
  }
  const l = looks.get(e.pointerId);
  if (!l) return;
  if (Math.hypot(e.clientX - l.x, e.clientY - l.y) > 8) l.moved = true;
  if (!l.moved) return;
  yaw -= (e.clientX - l.lx) * 0.0055;
  pitch = Math.min(0.6, Math.max(-0.6, pitch - (e.clientY - l.ly) * 0.004));
  l.lx = e.clientX;
  l.ly = e.clientY;
});
const lift = (e) => {
  if (stick?.id === e.pointerId) {
    stick = null;
    drawStick(0, 0);
  }
  const l = looks.get(e.pointerId);
  looks.delete(e.pointerId);
  if (l && !l.moved && e.type === 'pointerup' && playing()) tap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

const ray = new THREE.Raycaster();
const eye = new THREE.Vector3(), ahead = new THREE.Vector3();

function tap(x, y) {
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  ray.far = 12;
  const hit = ray.intersectObjects(world.targets, true)[0];
  if (!hit) return;
  const far = Math.hypot(hit.point.x - player.position.x, hit.point.z - player.position.z);
  const { door, surface } = hit.object.userData;
  if (!door && !surface) return;
  if (far > 5) return say('Walk a little closer.');
  if (door) toggle(door);
  else write(surface);
}

// Buttons for whatever is right in front of you.
let offers = [], offered = '';
function updateOffers() {
  const p = player.position, next = [];
  const door = world.doors
    .map((d) => {
      const dx = d.x - p.x, dz = d.z - p.z;
      return { d, far: Math.hypot(dx, dz), facing: -Math.sin(yaw) * dx - Math.cos(yaw) * dz };
    })
    .filter((o) => o.far < 1.3 || (o.far < 2.8 && o.facing > o.far * 0.7))
    .sort((a, b) => a.far - a.facing - (b.far - b.facing))[0]?.d; // the one you look at
  if (door) {
    next.push({ key: 'E', text: door.open ? 'Close door' : 'Open door', run: () => toggle(door) });
    const inHall = Math.abs(p.x) < Math.abs(door.x);
    if (!door.open && inHall) next.push({ key: 'F', text: 'Write or paint', run: () => write(door.surface) });
  } else {
    eye.set(p.x, 1.5, p.z);
    ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    ray.set(eye, ahead);
    ray.far = 3.4;
    const s = ray.intersectObjects(world.targets, true)[0]?.object.userData.surface;
    if (s?.kind === 'wall') {
      next.push({ key: 'E', text: house.surfaces[s.id] ? 'Read or paint' : 'Write or paint', run: () => write(s) });
    }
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
  if (keys.has('ArrowLeft')) yaw += dt * 2.2;
  if (keys.has('ArrowRight')) yaw -= dt * 2.2;
  if (stick) { mx += stick.dx; my -= stick.dy; }
  const len = Math.hypot(mx, my), moving = len > 0.15;
  if (moving) {
    const speed = (3.1 * Math.min(1, len)) / len;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const vx = (mx * cos - my * sin) * speed, vz = (-mx * sin - my * cos) * speed;
    const p = player.position, r = 0.27;
    if (!blockedAt(p.x + vx * dt, p.z, r)) p.x += vx * dt;
    if (!blockedAt(p.x, p.z + vz * dt, r)) p.z += vz * dt;
    heading = Math.atan2(-vx, -vz);
  }
  const turn = Math.atan2(Math.sin(heading - player.rotation.y), Math.cos(heading - player.rotation.y));
  player.rotation.y += turn * Math.min(1, dt * 12);
  me.walk(dt, moving);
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
let mode = 'new';   // 'open' | 'new' | 'import' | 'rename' | 'rekey'
let chosen = null;  // the house picked at the gate
let copyText = '';  // a saved copy waiting for its key
const LAST = 'gameapp.last';

const GATE = {
  open: ['Welcome back. Everything is where you left it.', 'Open the door'],
  new: ['A house only you can enter. Give it a name and make its own key.', 'Make key and go in'],
  import: ['This copy will be added as another house. Type the key it was saved with.', 'Open the door'],
  rename: ['Give this house a new name.', 'Save name'],
  rekey: ['Everything inside stays the same. Only the key changes.', 'Change key and go in'],
};

const clearFields = () => { for (const id of ['key', 'newkey', 'again', 'name']) $(id).value = ''; };

function showGate(next, pick = chosen) {
  mode = next;
  chosen = pick;
  const fresh = mode === 'new', rekey = mode === 'rekey';
  const named = fresh || mode === 'import' || mode === 'rename', keyed = mode !== 'rename';
  [$('intro').textContent, $('enter').textContent] = GATE[mode];
  $('error').textContent = '';
  $('houses').hidden = !houses.length;
  $('houses').replaceChildren(...[...houses, null].map((h) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = h ? h.name : '+ New house';
    b.setAttribute('aria-pressed', h ? mode !== 'new' && mode !== 'import' && h.id === chosen?.id : fresh);
    b.addEventListener('click', () => {
      clearFields();
      showGate(h ? 'open' : 'new', h);
    });
    return b;
  }));
  $('name-row').hidden = !named;
  $('name').required = named;
  $('key-row').hidden = !keyed;
  $('key').required = keyed;
  $('key-label').textContent = rekey ? 'Key you use now' : 'Key';
  $('newkey-row').hidden = !rekey;
  $('newkey').required = rekey;
  $('again-label').textContent = rekey ? 'New key once more' : 'Key once more';
  $('again-row').hidden = !fresh && !rekey;
  $('again').required = fresh || rekey;
  $('key').autocomplete = fresh ? 'new-password' : 'current-password';
  $('rename').hidden = $('rekey').hidden = mode !== 'open';
  if (!touch) $(named ? 'name' : 'key').focus();
}

function enter() {
  for (const s of world.surfaces.values()) if (house.surfaces[s.id]) paintSurface(s, house.surfaces[s.id].items);
  for (const r of world.rooms) setThings(r, house.rooms?.[r.id]?.things ?? r.first);
  for (const d of world.doors) {
    d.open = !!house.doors[d.id];
    d.swing = d.open ? 1 : 0;
  }
  clearFields();
  document.activeElement?.blur();
  $('gate').hidden = true;
  $('hud').hidden = false;
  status('Saved');
  document.title = `${current.name} · MyKeyHome`;
  say(touch
    ? 'Left thumb walks. Drag on the right to look around. Tap a door or wall.'
    : 'Walk with W A S D. Drag the mouse to look around. Click a door or wall.', 9000);
  navigator.storage?.persist?.().catch(() => {});
}

async function openHouse(name, key) {
  if (mode === 'new') {
    const made = await createLock(key), fresh = newHouse();
    const id = await store.create(name, await seal(made, fresh));
    return { lock: made, house: fresh, current: { id, name } };
  }
  const sealed = mode === 'import' ? copyText : await store.load(chosen.id);
  if (mode === 'rekey') {
    const { sealed: relocked, ...opened } = await changeKey(key, $('newkey').value, sealed);
    await store.replace(chosen.id, sealed, relocked);
    return { ...opened, current: chosen };
  }
  const opened = await unseal(key, sealed);
  const id = mode === 'import' ? await store.create(name, sealed) : chosen.id;
  return { ...opened, current: { id, name: mode === 'import' ? name : chosen.name } };
}

$('door').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = $('key').value, name = $('name').value.trim(), error = $('error');
  error.textContent = '';
  if ($('name').required && !name) return void (error.textContent = 'Give the house a name.');
  if (mode === 'new' || mode === 'rekey') {
    const made = mode === 'new' ? key : $('newkey').value;
    if (made.length < 10) return void (error.textContent = 'Make the key at least 10 characters. A few random words work well.');
    if (mode === 'rekey' && made === key) return void (error.textContent = 'That is the key you already use.');
    if (made !== $('again').value) return void (error.textContent = 'The two keys are not the same.');
  }
  const button = $('enter'), label = button.textContent;
  $('fields').disabled = true;
  try {
    if (mode === 'rename') {
      await store.rename(chosen.id, name);
      houses = await store.list();
      $('name').value = '';
      return showGate('open', houses.find((h) => h.id === chosen.id));
    }
    button.textContent = 'Turning the key…';
    ({ lock, house, current } = await openHouse(name, key));
    localStorage.setItem(LAST, current.id);
    const rekeyed = mode === 'rekey';
    enter();
    if (rekeyed) say('The new key works. Older saved copies still open with the old key, so make a new copy.', 12_000);
  } catch (err) {
    if (err.code !== 'WRONG_KEY') console.error(err);
    error.textContent = err.message;
    button.textContent = label;
  } finally {
    $('fields').disabled = false;
  }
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

async function lockHouse() {
  await saver.now();
  if (saver.pending && !stale && !confirm('Your last change could not be saved. Lock anyway and lose it?')) return;
  location.reload(); // forgets the key and everything in memory
}
$('lock').addEventListener('click', lockHouse);
$('copy').addEventListener('click', async () => {
  const how = await store.giveCopy(current.name, await seal(lock, house));
  if (how !== 'cancelled') say('Copy made. It is locked with your key, so keep both safe.');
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
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode is off:', err));
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!house) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    saver.now();
  } else if (Date.now() - hiddenAt > 5 * 60_000) {
    lockHouse();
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
  showGate(last ? 'open' : 'new', last ?? null);
}
start();
