// Drawing text and pen strokes onto a wall or door.
// Everything is stored in metres from the top-left corner, so it stays sharp
// at any size and does not depend on the screen it was made on.
//   text: { t:'text', x, y, s:size, c:colour, v:string }
//   pen:   { t:'pen', c:colour, w:width, p:[x,y, x,y, ...] }
//   spray: { t:'spray', c:colour, w:width, n:seed, p:[x,y, x,y, ...] }
//   stamp: { t:'stamp', k:which, x, y (its middle), s:size, c:colour }
//   fill:  { t:'fill', c:colour }, the colour of the whole wall, always first
import { drawStamp } from './stamps.js';

// A font where 0/O and 1/l/I look different, because people write passwords here.
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
const LINE = 1.25;
const measure = document.createElement('canvas').getContext('2d');

export function layoutText(item, wallWidth) {
  measure.font = `600 100px ${FONT}`;
  const widthOf = (s) => (measure.measureText(s).width / 100) * item.s;
  const max = Math.max(wallWidth - item.x - 0.05, item.s);
  const lines = [];
  for (const raw of item.v.split('\n')) {
    let line = '';
    for (const word of raw.split(/(?<=\s)/)) {
      if (line && widthOf(line + word.trimEnd()) > max) {
        lines.push(line);
        line = '';
      }
      line += word;
      while (widthOf(line.trimEnd()) > max) {
        const chars = [...line];
        let n = 1;
        while (n < chars.length && widthOf(chars.slice(0, n + 1).join('')) <= max) n++;
        if (n >= chars.length) break;
        lines.push(chars.slice(0, n).join(''));
        line = chars.slice(n).join('');
      }
    }
    lines.push(line);
  }
  const w = Math.max(item.s * 0.6, ...lines.map((l) => widthOf(l)));
  return { lines, w, h: lines.length * item.s * LINE };
}

const DOTS = 16; // paint drops per point of a spray stroke

/** Draws a brush or spray stroke, from point number `from` (for live drawing). */
export function drawStroke(ctx, it, from = 0) {
  const p = it.p;
  if (it.t === 'pen') {
    ctx.strokeStyle = it.c;
    ctx.lineWidth = it.w;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    const a = Math.max(0, from - 1) * 2;
    ctx.moveTo(p[a], p[a + 1]);
    if (p.length === 2) ctx.lineTo(p[0] + 0.001, p[1]);
    for (let i = a + 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
    return;
  }
  // The drops come from the stroke's own seed, so they never move.
  ctx.fillStyle = it.c;
  ctx.beginPath();
  for (let i = from; i < p.length / 2; i++) {
    let seed = (it.n + i * 0x9e3779b9) >>> 0;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let z = Math.imul(seed ^ (seed >>> 15), seed | 1);
      z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
    for (let d = 0; d < DOTS; d++) {
      const angle = random() * Math.PI * 2, far = (random() ** 0.7 * it.w) / 2;
      const r = 0.004 + random() * 0.02 * Math.sqrt(it.w);
      const x = p[i * 2] + Math.cos(angle) * far, y = p[i * 2 + 1] + Math.sin(angle) * far;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

function drawText(ctx, it, wall) {
  // Very small font sizes get rounded by some browsers, so draw at 100x.
  ctx.save();
  ctx.fillStyle = it.c;
  ctx.textBaseline = 'middle';
  ctx.translate(it.x, it.y);
  ctx.scale(0.01, 0.01);
  ctx.font = `600 ${it.s * 100}px ${FONT}`;
  layoutText(it, wall.w).lines.forEach((l, i) => ctx.fillText(l, 0, (i + 0.5) * it.s * LINE * 100));
  ctx.restore();
}

export function drawItems(ctx, items, wall, scale) {
  ctx.save();
  ctx.scale(scale, scale);
  for (const it of items) {
    if (it.t === 'text') drawText(ctx, it, wall);
    else if (it.t === 'stamp') drawStamp(ctx, it);
    else if (it.t === 'fill') {
      ctx.fillStyle = it.c;
      ctx.fillRect(0, 0, wall.w, wall.h);
    } else drawStroke(ctx, it);
  }
  ctx.restore();
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Topmost item under a point, or null. `only` limits it to one type. */
export function itemAt(items, x, y, wall, slack, only) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (only && it.t !== only) continue;
    if (it.t === 'text') {
      const { w, h } = layoutText(it, wall.w);
      if (x > it.x - slack && x < it.x + w + slack && y > it.y - slack && y < it.y + h + slack) return it;
    } else if (it.t === 'stamp') {
      if (Math.hypot(x - it.x, y - it.y) < it.s * 0.45 + slack) return it;
    } else if (it.p) {
      const p = it.p;
      for (let j = 0; j < p.length; j += 2) {
        const k = Math.min(j + 2, p.length - 2);
        if (segmentDistance(x, y, p[j], p[j + 1], p[k], p[k + 1]) < it.w / 2 + slack) return it;
      }
    }
  }
  return null;
}
