// In front of the mirror: change clothes, hair and hat, put on makeup, and
// draw your own face with the same brushes as for walls.
import * as THREE from '../vendor/three.module.js';
import { FACE } from './face.js';
import { CHOICES, lookOf } from './look.js';
import { COLOURS, swatches } from './colours.js';
import { frontLight } from './character.js';

const $ = (id) => document.getElementById(id);
const SKIN = [['Skin 1', '#f7d9c4'], ['Skin 2', '#ecbf9f'], ['Skin 3', '#dba583'], ['Skin 4', '#c98f6b'], ['Skin 5', '#a86f4b'], ['Skin 6', '#855235'], ['Skin 7', '#613a26'], ['Skin 8', '#432719']];
const HAIR = [['Black', '#221a17'], ['Dark brown', '#3a2a22'], ['Brown', '#6e3b22'], ['Light brown', '#a06a3c'], ['Blond', '#e3bd6a'], ['Red', '#b5482a'], ['Grey', '#a9a7a3'], ['White', '#f4f0e8'], ['Pink', '#ef7fa8'], ['Purple', '#74497f'], ['Blue', '#1f5fb0']];
const LIPS = [['Red', '#c22f3c'], ['Dark red', '#8c1f33'], ['Pink', '#ef7fa8'], ['Bright pink', '#e0457b'], ['Peach', '#e88a6c'], ['Brown', '#9a5a48'], ['Purple', '#74497f'], ['Black', '#22303a']];
const CHEEKS = [['Pink', '#ef6f8f'], ['Peach', '#f08a62'], ['Red', '#d9484f'], ['Purple', '#b065b5'], ['Yellow', '#f2c230'], ['Blue', '#6ec1e4']];

// Each tab has parts. A part is one key of the look: a list to choose from, or a colour.
const TABS = {
  clothes: { zoom: 'all', parts: [['wear', 'Clothes'], ['top', 'Top', COLOURS], ['bottom', 'Bottom', COLOURS], ['shoes', 'Shoes', COLOURS]] },
  hair: { zoom: 'head', parts: [['hair', 'Style'], ['hairColour', 'Colour', HAIR]] },
  hat: { zoom: 'head', parts: [['hat', 'Hat'], ['hatColour', 'Colour', COLOURS]] },
  makeup: { zoom: 'face', parts: [['lips', 'Lips', LIPS], ['cheeks', 'Cheeks', CHEEKS], ['lids', 'Eyelids', COLOURS], ['lashes', 'Lashes', COLOURS]] },
  face: { zoom: 'face', parts: [['eyes', 'Eyes'], ['mouth', 'Mouth'], ['skin', 'Skin', SKIN]] },
};
const BOTTOM = { dress: 'Tights', gown: 'Tights', skirt: 'Skirt' };
const ZOOM = { all: [0.93, 2.1, 1.15], head: [1.52, 0.85, 0.75], face: [1.52, 0.6, 0.56] }; // middle, height and width that must fit
const LEAN = 0.32; // stand a little sideways, it looks nicer

export function createDresser({ renderer, canvas, me, editor, onChange, onClose }) {
  const scene = new THREE.Scene(), wall = new THREE.Color('#f3d3da');
  scene.background = wall;
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.04, 48), new THREE.MeshLambertMaterial({ color: '#c2557a' }));
  floor.position.y = -0.035;
  scene.add(floor, ...frontLight());
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);

  let look = null, who = 'boy', tab = 'clothes', part = null, home = null;
  let turn = 0, drag = null, seen = [...ZOOM.all], area = { x: 0, y: 0, w: 1, h: 1 };

  const button = (text, on, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('aria-pressed', on);
    b.addEventListener('click', run);
    return b;
  };

  function set(key, value) {
    if (look[key] === value) return;
    look = { ...look, [key]: value };
    onChange(who, look); // dresses the person too
    show();
  }

  /** A colour goes with something: picking one for a hat you do not wear puts it on. */
  function colour(key, value) {
    if (key === 'hatColour' && look.hat === 'none') look = { ...look, hat: 'cap' };
    set(key, value);
  }

  const picker = document.createElement('input'), pickerLabel = document.createElement('label');
  picker.type = 'color';
  picker.setAttribute('aria-label', 'Any colour');
  picker.addEventListener('input', () => colour(part[0], picker.value));
  pickerLabel.append(picker);

  function show() {
    for (const b of $('d-tabs').children) b.setAttribute('aria-pressed', b.dataset.tab === tab);
    const { parts } = TABS[tab], [key, , palette] = part;
    $('d-parts').replaceChildren(...parts.map((p) => button(p[0] === 'bottom' ? BOTTOM[look.wear] ?? 'Trousers' : p[1], p === part, () => { part = p; show(); })));
    $('d-draw').hidden = tab !== 'face';
    $('d-choices').hidden = !!palette;
    $('d-colours').hidden = !palette;
    if (!palette) {
      $('d-choices').replaceChildren(...Object.entries(CHOICES[key]).map(([v, name]) => button(name, look[key] === v, () => set(key, v))));
      return;
    }
    const now = look[key], dots = swatches(palette);
    for (const b of dots) {
      b.setAttribute('aria-pressed', b.dataset.colour === now);
      b.addEventListener('click', () => colour(key, b.dataset.colour));
    }
    const custom = !!now && !palette.some(([, c]) => c === now);
    pickerLabel.classList.toggle('on', custom);
    pickerLabel.style.setProperty('--c', now ?? '#ffffff');
    if (now && document.activeElement !== picker) picker.value = now;
    const none = tab === 'makeup' ? [button('None', !now, () => set(key, null))] : [];
    if (none.length) none[0].className = 'none';
    // The picker stays where it is, or its window would close while choosing.
    for (const e of [...$('d-colours').children]) if (e !== pickerLabel) e.remove();
    if (!pickerLabel.parentNode) $('d-colours').append(pickerLabel);
    pickerLabel.before(...none, ...dots);
  }

  function goTo(next) {
    tab = next;
    [part] = TABS[tab].parts;
    turn = TABS[tab].zoom === 'face' ? 0 : LEAN;
    show();
  }
  $('d-tabs').addEventListener('click', (e) => {
    const next = e.target.closest('button')?.dataset.tab;
    if (next) goTo(next);
  });

  // ---- the mirror

  function fit() {
    if (!look) return;
    const r = $('d-stage').getBoundingClientRect();
    area = { x: r.left, y: innerHeight - r.bottom, w: Math.max(1, r.width), h: Math.max(1, r.height) };
  }
  new ResizeObserver(fit).observe($('d-stage'));

  function draw(dt) {
    const ease = Math.min(1, dt * 7), want = ZOOM[TABS[tab].zoom];
    seen = seen.map((v, i) => v + (want[i] - v) * ease);
    const [y, tall, wide] = seen, { x, y: up, w, h } = area;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const far = Math.max(tall, wide / camera.aspect) / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(0, y + far * 0.05, -far);
    camera.lookAt(0, y, 0);
    const to = Math.atan2(Math.sin(turn - me.body.rotation.y), Math.cos(turn - me.body.rotation.y));
    me.body.rotation.y += drag ? to : to * ease;
    me.walk(dt, false);
    renderer.setViewport(x, up, w, h);
    renderer.render(scene, camera);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!look || drag || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, turn };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id === e.pointerId) turn = drag.turn + (e.clientX - drag.x) * 0.012;
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { if (drag?.id === e.pointerId) drag = null; });

  // ---- drawing on the face

  /** Two flat pictures of the head: everything, and only what hangs over the face. */
  function pictures() {
    const SIZE = 900, half = (FACE.w * FACE.unit) / 2;
    const small = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    small.setSize(SIZE, SIZE, false);
    const front = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 5);
    front.position.set(0, FACE.y, -2);
    front.lookAt(0, FACE.y, 0);
    const { body, parts } = me, was = body.rotation.y;
    body.rotation.y = 0;
    body.position.y = 0;
    const take = () => {
      small.render(scene, front);
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      c.getContext('2d').drawImage(small.domElement, 0, 0);
      return c;
    };
    scene.background = null;
    parts.face([]);
    const back = take();
    // Again with only the hair and hat. The rest is invisible, but still hides what is behind it.
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false }), others = [];
    for (const part of parts.group.children) if (part !== parts.above) part.traverse((m) => { if (m.isMesh) others.push([m, m.material]); });
    for (const [m] of others) { m.material = ghost; m.renderOrder = -1; }
    floor.visible = false;
    const hair = take();
    floor.visible = true;
    for (const [m, material] of others) { m.material = material; m.renderOrder = 0; }
    ghost.dispose();
    parts.face();
    scene.background = wall;
    body.rotation.y = was;
    small.dispose();
    small.forceContextLoss();

    // Paint only sticks to the face, so cover the rest again.
    const over = document.createElement('canvas');
    over.width = over.height = SIZE;
    const g = over.getContext('2d');
    g.fillStyle = `#${wall.getHexString()}`;
    g.fillRect(0, 0, SIZE, SIZE);
    g.drawImage(back, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(SIZE / 2, SIZE / 2, (FACE.edge * SIZE) / FACE.w, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.drawImage(hair, 0, 0);
    return { back, front: over };
  }

  $('d-draw').addEventListener('click', () => {
    $('dresser').hidden = true;
    editor.open(
      { id: 'face', name: 'My face', kind: 'face', w: FACE.w, h: FACE.h, paint: `#${wall.getHexString()}`, ...pictures() },
      { items: look.face, at: look.faceAt },
    );
  });

  function close() {
    if (!look || editor.isOpen) return;
    look = null;
    drag = null;
    me.body.rotation.y = 0;
    home.add(me.body);
    $('dresser').hidden = true;
    onClose();
  }
  $('d-done').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) close(); });

  return {
    get isOpen() { return !!look; },
    draw,
    fit,
    /** `saved` is what the house has for this person, `at` the first tab to show. */
    open(person, saved, at = 'clothes') {
      who = person;
      look = lookOf(who, saved);
      home = me.body.parent;
      scene.add(me.body);
      me.body.visible = true;
      me.body.rotation.y = LEAN;
      $('dresser').hidden = false;
      goTo(at);
      seen = [...ZOOM[TABS[tab].zoom]];
      fit();
    },
    /** The player's drawing changed. */
    drawn(items) {
      look = { ...look, face: structuredClone(items), faceAt: new Date().toISOString() };
      onChange(who, look);
    },
    /** Back from drawing. */
    back() {
      me.be(who);
      $('dresser').hidden = false;
      goTo('face');
      fit();
    },
  };
}
