import * as THREE from '../vendor/three.module.js';
import { changeKey, createLock, makeKey, parseSealed, seal, unsealTyped } from './crypto.js';
import { createSaver } from './saver.js';
import * as store from './store.js';
import { createBuilder } from './builder.js';
import { buildCharacter, portraits } from './character.js';
import { buildWorld, paintSurface, roomAt, setThings, showRoom } from './world.js';
import { createEditor } from './editor.js';
import { createDresser } from './dresser.js';
import { setModels } from './own.js';

const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- the house

let lock = null;   // encryption key, only ever in memory
let current = null; // { id, name, kept } of the open house
let house = null;  // { version, created, me: 'boy' | 'girl', surfaces: { id: { at, items } }, doors: { id: open }, rooms: { id: { at, things } }, models: { id: model }, look: { boy, girl } }
const newHouse = (who) => ({ version: 1, created: new Date().toISOString(), me: who, surfaces: {}, doors: {}, rooms: {} });

// ---------------------------------------------------------------- saving

let stale = false;

function status(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

const saver = createSaver({
  async write(stopped) {
    const sealed = await seal(lock, house);
    if (stopped()) return;
    await store.save(current.id, sealed);
    showCopyState();
  },
  onStatus(state, err) {
    if (err) console.error(err);
    if (state === 'failed') status('Not saved! Use "Save house file"', true);
    else status(state === 'saved' ? 'Saved' : 'Saving…');
  },
});

store.onChangedElsewhere((id) => {
  if (!house || id !== current.id) return;
  stale = true; // never overwrite newer writing from another tab
  saver.stop();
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
    if (blockedAt(p.x, p.z, 0.27)) { // something now stands where you stood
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
  drawStick(0, 0);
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
  const { door, surface, dress: tab } = hit.object.userData;
  if (!door && !surface && !tab) return;
  if (far > 5) return say('Walk a little closer.');
  if (tab) dress(tab);
  else if (door) toggle(door);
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
    ray.far = 2.8;
    eye.y = 1.1; // the height of a mirror, whatever its size
    ray.set(eye, ahead);
    const tab = ray.intersectObjects(world.targets, true)[0]?.object.userData.dress;
    eye.y = 1.5;
    ray.set(eye, ahead);
    ray.far = 3.4;
    const s = !tab && ray.intersectObjects(world.targets, true)[0]?.object.userData.surface;
    if (tab) next.push({ key: 'E', text: tab === 'makeup' ? 'Look in the mirror' : 'Change clothes', run: () => dress(tab) });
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
const KEEP_BOTH = 'If this browser is ever lost, the key and the house file bring your house back in any other. You need both. The file holds the house as it is now, so save it again after you change things.';

const GATE = {
  new: ['A house only you can enter. What is it called?', 'Make my house'],
  key: ['This is the key to your house. Keep it somewhere safe, away from this browser.', 'Go in'],
  open: ['Type the key to go in.', 'Open the door'],
  kept: ['Welcome back. Everything is where you left it.', 'Go in'],
  import: ['Your saved house will be added here. Type its key.', 'Open the door'],
  rename: ['Give this house a new name.', 'Save name'],
  rekey: ['You get a new key. Everything inside stays the same.', 'Make a new key'],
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
  const keyed = mode === 'open' || mode === 'import' || (mode === 'rekey' && !chosen.kept);
  [$('intro').textContent, $('enter').textContent] = GATE[mode];
  $('error').textContent = '';
  $('houses').hidden = !houses.length || showsKey;
  $('houses').replaceChildren(...[...houses, null].map((h) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = h ? h.name : '+ New house';
    b.setAttribute('aria-pressed', h ? mode !== 'new' && mode !== 'import' && h.id === chosen?.id : mode === 'new');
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
  $('keep-row').hidden = mode !== 'open' && mode !== 'import';
  $('made').hidden = !showsKey;
  $('made-key').textContent = key;
  $('copy-key').textContent = '1. Copy the key';
  $('copy-house').textContent = '2. Save the house file';
  $('made-note').textContent = KEEP_BOTH;
  $('hint').hidden = !(mode === 'new' && inSafariTab);
  $('hint').textContent = 'On iPhone: first tap Share, then Add to Home Screen, and make your house in that app. Safari can clear houses you have not visited for a week.';
  $('import').hidden = showsKey || mode === 'rename' || mode === 'rekey';
  $('import').classList.toggle('quiet', mode !== 'new');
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
  status('Saved');
  showCopyState();
  document.title = `${current.name} · MyKeyHome`;
  say(touch
    ? 'Left thumb walks. Drag on the right to look around. Tap a door or wall.'
    : 'Walk with W A S D. Drag the mouse to look around. Click a door or wall.', 9000);
  navigator.storage?.persist?.().catch(() => {});
}

/** Opens the picked house, or the saved copy that was just chosen. */
async function openHouse(name) {
  const adding = mode === 'import', keep = $('keep').checked;
  const kept = !adding && chosen.kept;
  const sealed = adding ? copyText : await store.load(chosen.id);
  const { key, ...opened } = await unsealTyped(kept ? await store.keyOf(chosen.id) : $('key').value, sealed);
  if (adding) {
    const id = await store.create(name, sealed, { key: keep ? key : undefined, copied: true });
    return { ...opened, current: { id, name, kept: keep } };
  }
  if (!kept && keep) await store.keep(chosen.id, key);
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
    await store.rename(chosen.id, name);
    await showGate('open', await refresh(chosen.id));
  },
  async rekey() {
    const before = await store.load(chosen.id), key = makeKey();
    const now = chosen.kept ? await store.keyOf(chosen.id) : (await unsealTyped($('key').value, before)).key;
    const { sealed } = await changeKey(now, key, before);
    await store.replace(chosen.id, before, sealed, key);
    await showGate('key', await refresh(chosen.id));
    $('intro').textContent = 'This is your new key. House files saved before now still need the old key, so save a new one.';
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
  if (mode !== 'rename' && mode !== 'lock') button.textContent = mode === 'new' ? 'Building…' : 'Turning the key…';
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
$('back').addEventListener('click', () => {
  clearFields();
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
    saver.now();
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
