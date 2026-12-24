// Build mode: look into one room from above and move things with a finger.
import * as THREE from '../vendor/three.module.js';
import { swatches } from './colours.js';
import { KINDS, LIMIT, kindOf, nearestSpot, place, placeWindow } from './layout.js';
import { MOST_MODELS, posed, readModel, resized, setModels, turned, uprightOf } from './own.js';
import { buildThing } from './things.js';
import { putThing, setThings } from './world.js';

const $ = (id) => document.getElementById(id);

/** Swipe a row sideways with a finger or the mouse, and let it glide a little. */
function swipeable(row) {
  let hold = null, glide = 0, swiped = false;
  row.addEventListener('pointerdown', (e) => {
    if (hold || e.button !== 0) return;
    cancelAnimationFrame(glide);
    swiped = false;
    hold = { id: e.pointerId, x: e.clientX, from: row.scrollLeft, last: e.clientX, t: e.timeStamp, speed: 0 };
  });
  row.addEventListener('pointermove', (e) => {
    if (hold?.id !== e.pointerId) return;
    if (!swiped) {
      if (Math.abs(e.clientX - hold.x) < 8) return;
      swiped = true;
      row.setPointerCapture(e.pointerId);
    }
    row.scrollLeft = hold.from - (e.clientX - hold.x);
    const dt = Math.max(1, e.timeStamp - hold.t);
    hold.speed = hold.speed * 0.6 + ((hold.last - e.clientX) / dt) * 0.4;
    hold.last = e.clientX;
    hold.t = e.timeStamp;
  });
  const end = (e) => {
    if (hold?.id !== e.pointerId) return;
    let speed = swiped && e.timeStamp - hold.t < 80 ? hold.speed : 0, at = row.scrollLeft, then = performance.now();
    hold = null;
    const step = (now) => {
      const dt = Math.min(50, now - then);
      then = now;
      at += speed * dt;
      row.scrollLeft = at;
      speed *= 0.996 ** dt;
      if (Math.abs(speed) > 0.02) glide = requestAnimationFrame(step);
    };
    if (speed) glide = requestAnimationFrame(step);
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  // Letting go after a swipe must not press the button under the finger.
  row.addEventListener('click', (e) => { if (swiped && e.detail) e.stopImmediatePropagation(); }, true);
}

export function createBuilder({ world, player, renderer, canvas, models, onChange, onModels, onClose }) {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 80);
  const outline = new THREE.Box3Helper(new THREE.Box3(), '#e7c15a');
  outline.visible = false;
  outline.material.depthTest = false; // seen even behind other furniture
  outline.renderOrder = 1;
  world.scene.add(outline);
  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), at = new THREE.Vector3();

  let room = null, things = [], undo = [], selected = null, drag = null;

  // ---- buttons

  const catalogue = Object.entries(KINDS).map(([k, kind]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.add = k;
    const pic = document.createElement('canvas');
    pic.width = pic.height = 112;
    b.append(pic, kind.name);
    return b;
  });
  const mine = document.createElement('button'); // opens the page for own 3D models
  mine.type = 'button';
  mine.id = 'b-mine';
  mine.append(Object.assign(document.createElement('span'), { textContent: '+' }), 'My own 3D');
  $('b-things').append(mine, ...catalogue);
  swipeable($('b-things'));
  $('b-colours').append(...swatches());

  /** One small renderer for all little pictures, kept only while building. */
  let studio = null;
  function snap(pairs, turn = null) {
    if (!studio) {
      const small = new THREE.WebGLRenderer({ antialias: true, alpha: true }), scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight('#ffffff', 1.4);
      sun.position.set(2, 5, 4);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#c79a6b' }));
      floor.rotation.x = -Math.PI / 2;
      scene.add(new THREE.HemisphereLight('#ffffff', '#b8a894', 2.4), sun, floor);
      studio = { small, scene, floor, eye: new THREE.PerspectiveCamera(30, 1, 0.1, 50) };
    }
    const { small, scene, floor, eye } = studio, ball = new THREE.Sphere(), box = new THREE.Box3();
    for (const [pic, thing] of pairs) {
      small.setSize(pic.width, pic.height, false);
      if (turn) thing.quaternion.copy(turn);
      scene.add(thing);
      thing.updateMatrixWorld(true);
      box.setFromObject(thing, !!turn).getBoundingSphere(ball);
      floor.visible = !!turn; // to see if it stands straight
      floor.position.set(ball.center.x, box.min.y - ball.radius * 0.01, ball.center.z);
      floor.scale.setScalar(ball.radius * 1.15);
      eye.position.copy(ball.center).add(new THREE.Vector3(0.5, turn ? 0.25 : 0.42, 1).normalize().multiplyScalar(ball.radius * (turn ? 4.4 : 3.6)));
      eye.near = ball.radius * 0.5;
      eye.far = ball.radius * 10;
      eye.updateProjectionMatrix();
      eye.lookAt(ball.center);
      small.render(scene, eye);
      const g = pic.getContext('2d');
      g.clearRect(0, 0, pic.width, pic.height);
      g.drawImage(small.domElement, 0, 0);
      scene.remove(thing);
    }
  }
  function closeStudio() {
    studio?.small.dispose();
    studio?.small.forceContextLoss();
    studio = null;
  }

  let pictured = false;
  function drawPictures() {
    if (pictured) return;
    pictured = true;
    snap(catalogue.map((b) => [b.firstChild, buildThing({ k: b.dataset.add })]));
  }

  const groupOf = (t) => room.group.children.find((g) => g.userData.thing === t);

  function refresh() {
    const g = selected && groupOf(selected);
    outline.visible = !!g;
    if (g) {
      room.group.updateMatrixWorld(true);
      outline.box.setFromObject(g).expandByScalar(0.03);
    }
    $('b-item').classList.toggle('idle', !selected);
    $('b-hint').hidden = !!selected;
    $('b-name').textContent = selected ? kindOf(selected).name : '';
    $('b-turn').hidden = !selected || ['window', 'rug', 'plant', 'lamp'].includes(selected.k);
    $('b-undo').disabled = !undo.length;
    $('b-colours').hidden = selected?.k === 'own';
    for (const b of $('b-things').querySelectorAll('[data-add]')) b.disabled = things.length >= LIMIT;
    for (const b of $('b-colours').children) b.setAttribute('aria-pressed', b.dataset.colour === selected?.c);
  }

  // ---- changes. Things are replaced, never edited, so undo can keep plain lists.

  function commit(next, pick) {
    undo.push(things);
    if (undo.length > 100) undo.shift();
    things = next;
    selected = pick;
    setThings(room, things, true);
    refresh();
    onChange(room, things);
  }
  const swap = (t, next) => commit(things.map((o) => (o === t ? next : o)), next);

  /** Apply a turn or new size, then nudge it back inside the walls. */
  function reshape(part) {
    const next = { ...selected, ...part };
    const spot = next.k === 'window' ? placeWindow(next, next.x, next.y) : nearestSpot(next, next.x, next.z, room.side);
    if (spot) swap(selected, { ...next, ...spot });
  }

  function add(k, m) {
    if (things.length >= LIMIT) return;
    let t = k === 'own' ? { k, m, n: 1 } : { k, n: 1, c: KINDS[k].c };
    if (k === 'window') {
      const used = things.filter((o) => o.k === 'window' && o.on === 'far').map((o) => o.x);
      const x = [0, -1.8, 1.8].find((p) => used.every((u) => Math.abs(u - p) > 1.2)) ?? 0;
      t = { ...t, on: 'far', ...placeWindow(t, x, 0.25) };
    } else {
      t.r = room.side === 1 ? 3 : 1; // facing the door
      const spot = nearestSpot(t, -room.side * 0.7, 0, room.side, things);
      if (!spot) return;
      t = { ...t, ...spot };
    }
    commit([...things, t], t);
  }

  $('b-things').addEventListener('click', (e) => {
    const { add: k, model } = e.target.closest('button')?.dataset ?? {};
    if (k && !drag) add(k, model);
  });
  $('b-turn').addEventListener('click', () => selected && reshape({ r: ((selected.r ?? 0) + 1) % 4 }));
  $('b-size').addEventListener('click', () => selected && reshape({ n: ((selected.n ?? 1) + 1) % 3 }));
  $('b-remove').addEventListener('click', () => selected && commit(things.filter((o) => o !== selected), null));
  $('b-colours').addEventListener('click', (e) => {
    const c = e.target.dataset.colour;
    if (c && selected) swap(selected, { ...selected, c });
  });
  $('b-undo').addEventListener('click', () => {
    if (!undo.length || drag) return;
    things = undo.pop();
    selected = null;
    setThings(room, things, true);
    refresh();
    onChange(room, things);
  });

  // ---- the player's own 3D models

  let fresh = null; // { model, thing, base }: a chosen file, not in the house yet
  let choice = 0;

  function picture(size) {
    const pic = document.createElement('canvas');
    pic.width = pic.height = size;
    return pic;
  }

  /** Buttons in the row and the list on the page, for every model in the house. */
  async function showModels() {
    const all = Object.entries(models()), pairs = [];
    for (const b of $('b-things').querySelectorAll('[data-model]')) b.remove();
    mine.after(...all.map(([id, model]) => {
      const b = document.createElement('button'), pic = picture(112);
      b.type = 'button';
      b.dataset.add = 'own';
      b.dataset.model = id;
      const name = document.createElement('span');
      name.textContent = model.name;
      b.append(pic, name);
      pairs.push([pic, model]);
      return b;
    }));
    $('own-list').replaceChildren(...all.map(([id, model]) => {
      const row = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Delete';
      b.setAttribute('aria-label', `Delete ${model.name}`);
      b.addEventListener('click', () => forget(id));
      row.append(model.name, b);
      return row;
    }));
    $('own-have').hidden = !all.length;
    if (pairs.length) snap(await Promise.all(pairs.map(async ([pic, model]) => [pic, await posed(model)])));
  }

  function showPage(text = '', busy = false) {
    $('own-error').textContent = text;
    $('own-new').hidden = !fresh;
    $('own-start').hidden = !!camera3d || busy;
    $('own-busy').hidden = !busy;
    $('own-photo').classList.toggle('main', !fresh);
  }

  // The photo page is a stranger to the game: `sandbox` keeps it away from the houses and keys.
  let camera3d = null, waiting = 0;
  function endPhoto() {
    clearTimeout(waiting);
    camera3d?.remove();
    camera3d = null;
  }
  $('own-photo').addEventListener('click', () => {
    fresh = null;
    camera3d = document.createElement('iframe');
    camera3d.setAttribute('sandbox', 'allow-scripts');
    camera3d.title = 'Photo to 3D';
    camera3d.src = 'photo.html';
    $('own-frame').append(camera3d);
    showPage();
    waiting = setTimeout(() => {
      endPhoto();
      showPage('This needs the internet. Check your connection and try again.');
    }, 15_000);
  });
  addEventListener('message', (e) => {
    if (!camera3d || e.source !== camera3d.contentWindow) return;
    if (e.data?.type === 'ready') clearTimeout(waiting);
    if (e.data?.type === 'model' && e.data.buffer instanceof ArrayBuffer) {
      endPhoto();
      take(new File([e.data.buffer], 'My furniture.glb'), true);
    }
  });

  mine.addEventListener('click', () => {
    fresh = null;
    showPage();
    $('b-own').showModal();
  });
  $('own-close').addEventListener('click', () => $('b-own').close());
  $('b-own').addEventListener('close', () => {
    choice++;
    fresh = null;
    endPhoto();
    setModels(models()); // lets go of a file that was looked at but not used
  });
  $('own-choose').addEventListener('click', () => $('own-file').click());
  $('own-file').addEventListener('change', () => {
    const file = $('own-file').files[0];
    $('own-file').value = '';
    if (file) take(file, false);
  });

  /** Read a 3D file and show it. One made from a photo is stood up at once. */
  async function take(file, fromPhoto) {
    const turn = ++choice;
    fresh = null;
    showPage('', true);
    await new Promise((r) => setTimeout(r, 50)); // let the words appear first
    try {
      const model = await readModel(file), thing = await posed(model);
      if (turn !== choice) return; // the page was closed meanwhile
      fresh = { model, thing, base: fromPhoto ? uprightOf(model) : new THREE.Quaternion() };
      $('own-name').value = file.name.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').slice(0, 20).trim() || 'My furniture';
      for (const id of TILTS) $(id).value = 0;
      showPage();
      pose();
    } catch (err) {
      if (err.code !== 'BAD_MODEL') console.error(err);
      if (turn === choice) showPage(err.message);
    }
  }

  const TILTS = ['own-lean', 'own-side', 'own-turn'];
  const stance = () => {
    const [x, z, y] = TILTS.map((id) => ($(id).value * Math.PI) / 180);
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')).multiply(fresh.base);
  };
  const pose = () => fresh && snap([[$('own-pic'), fresh.thing]], stance());
  for (const id of TILTS) $(id).addEventListener('input', pose);
  $('own-straight').addEventListener('click', () => {
    fresh.base = uprightOf(fresh.model);
    for (const id of TILTS) $(id).value = 0;
    pose();
  });

  $('own-new').addEventListener('submit', (e) => {
    e.preventDefault();
    if (Object.keys(models()).length >= MOST_MODELS) return showPage(`A house can hold ${MOST_MODELS} own models. Delete one first.`);
    const id = crypto.randomUUID().slice(0, 8), q = stance();
    const model = Math.abs(q.w) > 0.99999 ? fresh.model : turned(fresh.model, q);
    const next = { ...models(), [id]: { ...resized(model, $('own-long').value / 100), name: $('own-name').value.trim() || 'My furniture' } };
    setModels(next);
    onModels(next);
    $('b-own').close();
    showModels();
    add('own', id);
  });
  function forget(id) {
    const { [id]: gone, ...next } = models();
    if (!confirm(`Delete "${gone.name}"? It also disappears from every room, and Undo cannot bring it back.`)) return;
    undo = [];
    selected = null;
    const stays = (t) => t.m !== id;
    for (const r of world.rooms) {
      if (r === room || r.things.every(stays)) continue;
      const left = r.things.filter(stays);
      setThings(r, left);
      onChange(r, left);
    }
    if (!things.every(stays)) {
      things = things.filter(stays);
      onChange(room, things);
    }
    setThings(room, things, true);
    setModels(next);
    onModels(next);
    refresh();
    showModels();
  }

  // ---- fingers and mouse

  function aim(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    ray.far = Infinity;
  }
  /** Where the finger points on the floor, from the middle of the room. */
  const onFloor = () => ray.ray.intersectPlane(floor, at) && { x: at.x - room.cx, z: at.z - room.cz };

  canvas.addEventListener('pointerdown', (e) => {
    if (!room || drag || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    aim(e);
    let g = ray.intersectObject(room.group, true)[0]?.object;
    while (g && !g.userData.thing) g = g.parent;
    let t = g?.userData.thing;
    const p = onFloor();
    if (p && (!t || kindOf(t).flat)) {
      // Fingers are big: a near miss still picks up small things.
      const near = things.filter((o) => o.k !== 'window' && !kindOf(o).flat)
        .map((o) => ({ o, far: Math.hypot(o.x - p.x, o.z - p.z) })).sort((a, b) => a.far - b.far)[0];
      if (near?.far < 0.45) t = near.o;
    }
    selected = t ?? null;
    if (t) drag = { id: e.pointerId, from: t, now: t, group: groupOf(t), grab: p && { x: p.x - t.x, z: p.z - t.z }, sx: e.clientX, sy: e.clientY };
    refresh();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    aim(e);
    const t = drag.now;
    let next = null;
    if (t.k === 'window') {
      const hit = ray.intersectObjects(Object.values(room.panels), false)[0];
      if (!hit) return;
      const on = Object.keys(room.panels).find((k) => room.panels[k] === hit.object);
      hit.object.worldToLocal(at.copy(hit.point));
      next = { on, ...placeWindow(t, at.x, at.y) };
    } else {
      const p = onFloor();
      if (!p) return;
      const x = p.x - drag.grab.x, z = p.z - drag.grab.z;
      // Slide along the doorway instead of getting stuck on it.
      next = place(t, x, z, room.side) ?? place(t, x, t.z, room.side) ?? place(t, t.x, z, room.side);
    }
    if (!next) return;
    drag.moved = true;
    drag.now = { ...t, ...next };
    putThing(room, drag.group, drag.now);
    room.group.updateMatrixWorld(true);
    outline.box.setFromObject(drag.group).expandByScalar(0.03);
  });

  const release = (e) => {
    if (drag?.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (d.moved) swap(d.from, d.now);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // ---- camera: far enough back that the whole room fits above the buttons

  function fit() {
    if (!room) return;
    const W = innerWidth, H = innerHeight;
    const top = $('b-top').getBoundingClientRect().bottom, bottom = $('b-panel').getBoundingClientRect().top;
    const free = Math.max(120, bottom - top);
    camera.clearViewOffset();
    camera.aspect = W / free;
    camera.updateProjectionMatrix();
    const back = new THREE.Vector3(-room.side * 0.62, 0.78, 0).normalize();
    const middle = new THREE.Vector3(room.cx, 0.9, room.cz), corner = new THREE.Vector3();
    for (let far = 5; far < 60; far += 0.25) {
      camera.position.copy(middle).addScaledVector(back, far);
      camera.lookAt(middle);
      camera.updateMatrixWorld(true);
      const fits = [-3.1, 3.1].every((x) => [-3.1, 3.1].every((z) => [0, 3.2].every((y) => {
        if (y && Math.sign(x) !== room.side) return true; // the hall side has no wall here
        corner.set(room.cx + x, y, room.cz + z).project(camera);
        return Math.abs(corner.x) < 0.97 && Math.abs(corner.y) < 0.97;
      })));
      if (fits) break;
    }
    camera.setViewOffset(W, free, 0, -top, W, H);
  }
  new ResizeObserver(fit).observe($('b-panel'));

  const look = (building) => {
    world.ceiling.visible = player.visible = !building;
    for (const m of room.front) m.visible = !building;
  };

  function close() {
    if (!room) return;
    if (drag?.moved) swap(drag.from, drag.now);
    const r = room;
    setThings(r, things);
    look(false);
    drag = selected = null;
    outline.visible = false;
    room = null;
    closeStudio();
    $('builder').hidden = true;
    onClose(r);
  }
  $('b-done').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && room && !$('b-own').open) close(); });

  return {
    get room() { return room; },
    open(r) {
      room = r;
      things = r.things;
      undo = [];
      selected = null;
      $('b-room').textContent = `Build ${r.label.toLowerCase()}`;
      $('builder').hidden = false;
      drawPictures();
      showModels();
      setThings(r, things, true);
      look(true);
      refresh();
      fit();
    },
    fit,
    draw() { renderer.render(world.scene, camera); },
  };
}
