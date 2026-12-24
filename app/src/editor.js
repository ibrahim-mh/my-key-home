// The flat, close-up view of one wall, door or face where you write and paint.
import { drawItems, drawStroke, itemAt, layoutText } from './surface.js';
import { STAMPS, drawStamp } from './stamps.js';
import { COLOURS, swatches } from './colours.js';

const $ = (id) => document.getElementById(id);
const TEXT = { wall: [0.14, 0.22, 0.4, 0.8], door: [0.12, 0.25, 0.9, 1.4], face: [0.1, 0.2, 0.3, 0.4] };
const SIZES = { pen: [0.015, 0.04, 0.1, 0.25], spray: [0.12, 0.25, 0.5, 0.9], stamp: [0.18, 0.35, 0.7, 1.2] };
const ON_FACE = { pen: [0.02, 0.045, 0.09, 0.18], spray: [0.12, 0.22, 0.38, 0.6], stamp: [0.12, 0.22, 0.4, 0.8] };
const NOT_ON_FACE = ['text', 'fill'];
const USES = {
  text: ['sizes', 'colours', 'words'],
  pen: ['sizes', 'colours'],
  spray: ['sizes', 'colours'],
  fill: ['hint', 'colours', 'plain'],
  stamp: ['stamps', 'sizes', 'colours'],
  erase: ['hint'],
};
const HINTS = { fill: 'Pick a colour, then tap the wall.', erase: 'Tap a word, line or stamp to remove it.' };
const round = (n) => Math.round(n * 1000) / 1000;

export function createEditor({ onChange, onClose }) {
  const canvas = $('wall'), ctx = canvas.getContext('2d'), box = $('text');
  const behind = document.createElement('canvas'); // everything except what is being dragged
  let wall = null, scale = 1;
  // Items are never changed in place, only replaced, so undo can keep plain lists.
  let items = [], undo = [], touched = false;
  let wallTool = null; // to come back to after drawing a face
  let tool = 'text', size = 1, colour = COLOURS[0][1], stamp = STAMPS[0];
  let current = null, typing = false, drag = null;

  const sizeNow = () => (wall.kind === 'face' ? ON_FACE : SIZES)[tool][size];
  const button = (label, data) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    Object.assign(b.dataset, data);
    return b;
  };
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = '#e8a33a';
  picker.setAttribute('aria-label', 'Any colour');
  const pickerLabel = document.createElement('label');
  pickerLabel.append(picker);
  $('colours').append(...swatches(), pickerLabel);
  $('stamps').append(...STAMPS.map((k) => {
    const b = button(k, { stamp: k }), c = document.createElement('canvas');
    c.width = c.height = 96;
    drawStamp(c.getContext('2d'), { k, x: 48, y: 48, s: 88, c: '#e7c15a' });
    b.append(c);
    return b;
  }));

  // ---- changing things

  const remember = () => {
    undo.push(items);
    if (undo.length > 200) undo.shift();
    items = items.slice();
  };
  const changed = () => {
    touched = false;
    draw();
    onChange(wall, items);
  };
  const replace = (item, part) => {
    const next = { ...item, ...part };
    items[items.indexOf(item)] = next;
    if (current === item) current = next;
    return next;
  };
  const dropEmpty = () => {
    const left = items.filter((it) => it.t !== 'text' || it.v.trim());
    if (left.length !== items.length) { items = left; touched = true; }
  };

  // ---- drawing

  function paint(target, list) {
    const c = target.getContext('2d');
    c.fillStyle = wall.paint;
    c.fillRect(0, 0, target.width, target.height);
    if (wall.back) c.drawImage(wall.back, 0, 0, target.width, target.height);
    drawItems(c, list, wall, scale);
  }

  function draw() {
    if (drag?.item) {
      ctx.drawImage(behind, 0, 0);
      drawItems(ctx, [drag.item], wall, scale);
    } else {
      paint(canvas, items);
    }
    cover();
    // Show where windows are, so nothing important is written behind one.
    for (const o of wall.windows ?? []) {
      ctx.fillStyle = 'rgb(169 220 242 / .45)';
      ctx.fillRect(o.x * scale, o.y * scale, o.w * scale, o.h * scale);
      ctx.strokeStyle = '#fffdf7';
      ctx.lineWidth = scale * 0.05;
      ctx.strokeRect(o.x * scale, o.y * scale, o.w * scale, o.h * scale);
    }
    if (tool === 'text' && current) {
      const { w, h } = layoutText(current, wall.w);
      ctx.strokeStyle = '#e7c15a';
      ctx.lineWidth = Math.max(2, scale * 0.012);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect((current.x - 0.03) * scale, (current.y - 0.02) * scale, (w + 0.06) * scale, (h + 0.04) * scale);
      ctx.setLineDash([]);
    }
  }

  // Hair and hat lie over what is drawn on a face.
  const cover = () => { if (wall.front) ctx.drawImage(wall.front, 0, 0, canvas.width, canvas.height); };

  function drawLive(stroke, from) {
    ctx.save();
    ctx.scale(scale, scale);
    drawStroke(ctx, stroke, from);
    ctx.restore();
    cover();
  }

  function fit() {
    if (!wall) return;
    const room = $('stage').getBoundingClientRect();
    if (!room.width || !room.height) return;
    const css = Math.min(room.width / wall.w, room.height / wall.h);
    const dpr = Math.min(devicePixelRatio || 1, 3);
    canvas.style.width = `${wall.w * css}px`;
    canvas.style.height = `${wall.h * css}px`;
    canvas.width = behind.width = Math.round(wall.w * css * dpr);
    canvas.height = behind.height = Math.round(wall.h * css * dpr);
    scale = canvas.width / wall.w;
    if (drag?.item) paint(behind, items.filter((it) => it !== drag.item));
    draw();
  }

  function buttons() {
    const press = (group, on) => {
      for (const b of $(group).querySelectorAll('button')) if (b.id !== 'undo') b.setAttribute('aria-pressed', on(b.dataset));
    };
    press('tools', (d) => d.tool === tool);
    press('sizes', (d) => +d.size === size);
    press('stamps', (d) => d.stamp === stamp);
    press('colours', (d) => d.colour === colour);
    const custom = !COLOURS.some(([, c]) => c === colour);
    pickerLabel.classList.toggle('on', custom);
    pickerLabel.style.setProperty('--c', colour);
    for (const part of ['words', 'sizes', 'colours', 'stamps', 'plain', 'hint']) $(part).hidden = !USES[tool].includes(part);
    $('hint').textContent = HINTS[tool] ?? '';
    $('copytext').disabled = !current?.v;
    $('undo').disabled = !undo.length;
  }

  // ---- words

  function select(item) {
    if (current && current !== item) dropEmpty();
    current = item;
    typing = false;
    box.value = item?.v ?? '';
    if (item) {
      colour = item.c;
      const near = TEXT[wall.kind].map((s) => Math.abs(s - item.s));
      size = near.indexOf(Math.min(...near));
    }
    buttons();
    draw();
  }

  // With one note on the wall, have it ready to copy.
  function selectOnlyNote() {
    const notes = items.filter((it) => it.t === 'text');
    select(notes.length === 1 ? notes[0] : null);
  }

  // A free spot below whatever is already written.
  function freeSpot() {
    let y = 0.15;
    for (const it of items) if (it.t === 'text') y = Math.max(y, it.y + layoutText(it, wall.w).h + 0.08);
    return { x: wall.kind === 'door' ? 0.15 : 0.3, y: Math.min(y, wall.h - 0.4) };
  }

  const newText = (at) => ({ t: 'text', x: round(at.x), y: round(at.y), s: TEXT[wall.kind][size], c: colour, v: '' });

  box.addEventListener('input', () => {
    if (!current) current = newText(freeSpot());
    if (!typing) { remember(); typing = true; }
    if (items.includes(current)) replace(current, { v: box.value });
    else {
      current = { ...current, v: box.value };
      items.push(current);
    }
    buttons();
    changed();
  });

  // ---- fingers and mouse

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * wall.w, y: ((e.clientY - r.top) / r.height) * wall.h };
  };
  const slack = () => (14 / canvas.getBoundingClientRect().width) * wall.w; // a fingertip

  function addPoint(p) {
    const s = drag.stroke;
    s.p.push(round(p.x), round(p.y));
    drawLive(s, s.p.length / 2 - 1);
  }

  const down = {
    stroke(e, p) {
      remember();
      const stroke = { t: tool, c: colour, w: sizeNow(), p: [round(p.x), round(p.y)] };
      if (tool === 'spray') stroke.n = Math.floor(Math.random() * 2 ** 32);
      items.push(stroke);
      drag = { id: e.pointerId, stroke, at: p };
      drawLive(stroke, 0);
      // A spray can keeps spraying while you hold it still.
      if (tool === 'spray') drag.timer = setInterval(() => addPoint(drag.at), 60);
    },
    fill() {
      if (items[0]?.t === 'fill' && items[0].c === colour) return;
      remember();
      if (items[0]?.t === 'fill') items.shift();
      items.unshift({ t: 'fill', c: colour });
      changed();
    },
    erase(e, p) {
      const it = itemAt(items, p.x, p.y, wall, slack() * 0.6);
      if (!it) return;
      remember();
      items.splice(items.indexOf(it), 1);
      changed();
    },
    stamp(e, p) {
      drag = { id: e.pointerId, move: itemAt(items, p.x, p.y, wall, 0, 'stamp'), from: p };
    },
    text(e, p) {
      const it = itemAt(items, p.x, p.y, wall, slack() * 0.5, 'text');
      select(it ?? newText({ x: Math.min(p.x, wall.w - 0.3), y: Math.max(0, p.y - TEXT[wall.kind][size] / 2) }));
      drag = { id: e.pointerId, move: it, from: p };
    },
  };
  down.pen = down.spray = down.stroke;

  canvas.addEventListener('pointerdown', (e) => {
    if (drag || !wall || e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    down[tool](e, point(e));
    buttons();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const p = point(e);
    if (drag.stroke) {
      const a = drag.stroke.p, gap = drag.stroke.t === 'spray' ? drag.stroke.w * 0.12 : 0.01;
      drag.at = p;
      if (Math.hypot(p.x - a.at(-2), p.y - a.at(-1)) >= gap) addPoint(p);
    } else if (drag.move) {
      const dx = p.x - drag.from.x, dy = p.y - drag.from.y;
      if (!drag.item) {
        if (Math.hypot(dx, dy) < slack() * 0.4) return;
        remember();
        drag.item = drag.move;
        paint(behind, items.filter((it) => it !== drag.item));
      }
      drag.item = replace(drag.item, {
        x: round(Math.min(Math.max(0, drag.move.x + dx), wall.w - 0.1)),
        y: round(Math.min(Math.max(0, drag.move.y + dy), wall.h - 0.1)),
      });
      draw();
    }
  });

  function release(e) {
    if (drag?.id !== e.pointerId) return;
    const d = drag;
    clearInterval(d.timer);
    drag = null;
    if (d.stroke || d.item) changed();
    else if (e.type === 'pointercancel') return;
    else if (tool === 'text') box.focus();
    else if (tool === 'stamp') {
      remember();
      items.push({ t: 'stamp', k: stamp, x: round(d.from.x), y: round(d.from.y), s: sizeNow(), c: colour });
      changed();
    }
    buttons();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // ---- buttons

  const onPick = (group, name, run) => $(group).addEventListener('click', (e) => {
    const value = e.target.closest('button')?.dataset[name];
    if (value !== undefined && !drag) { run(value); buttons(); }
  });
  const restyle = (part) => {
    if (tool !== 'text' || !current) return;
    if (items.includes(current)) {
      remember();
      replace(current, part);
      changed();
    } else {
      current = { ...current, ...part };
      draw();
    }
  };
  onPick('tools', 'tool', (t) => {
    select(null);
    tool = t;
    if (t === 'text') selectOnlyNote();
    draw();
  });
  onPick('sizes', 'size', (s) => { size = +s; restyle({ s: TEXT[wall.kind][size] }); });
  onPick('stamps', 'stamp', (k) => { stamp = k; });
  onPick('colours', 'colour', (c) => { colour = c; restyle({ c }); });
  picker.addEventListener('input', () => { colour = picker.value; buttons(); });
  picker.addEventListener('change', () => { colour = picker.value; restyle({ c: colour }); buttons(); });
  $('plain').addEventListener('click', () => {
    if (items[0]?.t !== 'fill') return;
    remember();
    items.shift();
    changed();
    buttons();
  });
  $('undo').addEventListener('click', () => {
    if (!undo.length || drag) return;
    items = undo.pop();
    current = null;
    select(null);
    changed();
  });
  $('copytext').addEventListener('click', async () => {
    const b = $('copytext');
    try {
      await navigator.clipboard.writeText(current.v);
      b.textContent = 'Copied';
    } catch {
      box.select();
      b.textContent = 'Press copy';
    }
    setTimeout(() => { b.textContent = 'Copy'; }, 1500);
  });

  function close() {
    if (!wall) return;
    if (drag) {
      clearInterval(drag.timer);
      touched ||= !!(drag.stroke || drag.item);
      drag = null;
    }
    dropEmpty();
    if (touched) onChange(wall, items);
    const w = wall, list = items;
    wall = null;
    current = null;
    box.value = '';
    box.blur();
    $('editor').hidden = true;
    onClose(w, list);
  }
  $('done').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && wall) { e.preventDefault(); close(); } });
  new ResizeObserver(fit).observe($('stage'));

  return {
    get isOpen() { return !!wall; },
    open(surface, record) {
      wall = surface;
      items = structuredClone(record?.items ?? []);
      undo = [];
      touched = false;
      const face = surface.kind === 'face';
      for (const b of $('tools').children) if (b.dataset.tool) b.hidden = face && NOT_ON_FACE.includes(b.dataset.tool);
      if (face) {
        wallTool = tool;
        if (NOT_ON_FACE.includes(tool)) tool = 'pen';
      } else if (wallTool) {
        tool = wallTool;
        wallTool = null;
      }
      if (tool === 'text') {
        size = surface.kind === 'door' ? 2 : 1;
        colour = surface.kind === 'door' ? '#fffdf7' : COLOURS[0][1];
      }
      $('where').textContent = surface.name;
      $('when').textContent = record?.at
        ? `Last changed ${new Date(record.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
        : '';
      $('editor').hidden = false;
      buttons();
      fit();
      if (tool === 'text') selectOnlyNote();
      if (tool === 'text' && !items.length && matchMedia('(pointer: fine)').matches) box.focus();
    },
  };
}
