// Finds a way to walk across the house. Only numbers here, no 3D.
//
// The floor is cut into small squares. The way goes from square to square around
// everything in `boxes`, and is then pulled straight wherever nothing is between.

const CELL = 0.125;
export const BODY = 0.27;        // half as wide as the character
const ROOMY = BODY + 0.01;       // keep a little away from things, so nobody scrapes along them

/** Can you walk straight from a to b? */
export function clearWay(boxes, a, b, r = ROOMY) {
  const dx = b.x - a.x, dz = b.z - a.z;
  return !boxes.some((o) => {
    let from = 0, to = 1;
    for (const [p, d, lo, hi] of [[a.x, dx, o.x0 - r, o.x1 + r], [a.z, dz, o.z0 - r, o.z1 + r]]) {
      if (Math.abs(d) < 1e-9) {
        if (p <= lo || p >= hi) return false;
      } else {
        const s = (lo - p) / d, e = (hi - p) / d;
        from = Math.max(from, Math.min(s, e));
        to = Math.min(to, Math.max(s, e));
      }
    }
    return to - from > 1e-9;
  });
}

/**
 * The corners to walk along from `from` to `to`, or to the nearest place that can be
 * reached. Empty if you are already there. `floor` is { x0, x1, z0, z1 }.
 * `inside(x, z)` tells the good places from those behind a wall, which may be nearer.
 */
export function findWay(floor, boxes, from, to, inside = () => true) {
  const w = Math.round((floor.x1 - floor.x0) / CELL), h = Math.round((floor.z1 - floor.z0) / CELL);
  const middle = (i) => ({ x: floor.x0 + ((i % w) + 0.5) * CELL, z: floor.z0 + (Math.floor(i / w) + 0.5) * CELL });
  const column = (x) => (x - floor.x0) / CELL - 0.5, row = (z) => (z - floor.z0) / CELL - 0.5;

  const taken = new Uint8Array(w * h);
  for (const b of boxes) {
    const x0 = Math.max(0, Math.ceil(column(b.x0 - ROOMY))), x1 = Math.min(w - 1, Math.floor(column(b.x1 + ROOMY)));
    const z0 = Math.max(0, Math.ceil(row(b.z0 - ROOMY))), z1 = Math.min(h - 1, Math.floor(row(b.z1 + ROOMY)));
    for (let z = z0; z <= z1; z++) if (x1 >= x0) taken.fill(1, z * w + x0, z * w + x1 + 1);
  }

  const start = firstSquare();
  if (start < 0) return [];

  // A* search. `open` is a heap, with the most promising square on top.
  const cost = new Float32Array(w * h).fill(Infinity), back = new Int32Array(w * h).fill(-1);
  const done = new Uint8Array(w * h), open = [];
  const away = (i) => { const m = middle(i); return Math.hypot(m.x - to.x, m.z - to.z); };
  cost[start] = 0;
  push(open, [away(start), start]);
  let best = start, bestAway = Infinity;
  while (open.length) {
    const i = pop(open)[1];
    if (done[i]) continue;
    done[i] = 1;
    const m = middle(i), left = away(i) + (inside(m.x, m.z) ? 0 : 1000);
    if (left < bestAway) { bestAway = left; best = i; }
    if (left < CELL * 0.71) break; // this is the square with the goal in it
    const cx = i % w, cz = Math.floor(i / w);
    const free = (x, z) => x >= 0 && z >= 0 && x < w && z < h && !taken[z * w + x];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dz) || !free(cx + dx, cz + dz)) continue;
        if (dx && dz && !(free(cx + dx, cz) && free(cx, cz + dz))) continue; // not across a corner
        const j = i + dx + dz * w, c = cost[i] + CELL * Math.hypot(dx, dz);
        if (c >= cost[j] - 1e-6) continue;
        cost[j] = c;
        back[j] = i;
        push(open, [c + away(j), j]);
      }
    }
  }

  const squares = [];
  for (let i = best; i >= 0; i = back[i]) squares.unshift(middle(i));
  const last = squares.at(-1);
  if (bestAway < CELL * 0.71 && clearWay(boxes, last, to)) squares.push({ x: to.x, z: to.z });

  // Pull it straight.
  const way = [];
  let at = from, r = BODY; // you may be standing right against something
  for (let i = 0; i < squares.length; i++) {
    if (i + 1 < squares.length && clearWay(boxes, at, squares[i + 1], r)) continue;
    way.push(at = squares[i]);
    r = ROOMY;
  }
  const end = way.at(-1);
  return way.length === 1 && Math.hypot(end.x - from.x, end.z - from.z) < CELL ? [] : way;

  /** The nearest free square you can step to. */
  function firstSquare() {
    const cx = Math.round(column(from.x)), cz = Math.round(row(from.z));
    let near = -1, nearFar = Infinity;
    for (let z = Math.max(0, cz - 4); z <= Math.min(h - 1, cz + 4); z++) {
      for (let x = Math.max(0, cx - 4); x <= Math.min(w - 1, cx + 4); x++) {
        const i = z * w + x;
        if (taken[i]) continue;
        const m = middle(i), far = Math.hypot(m.x - from.x, m.z - from.z);
        if (far < nearFar && clearWay(boxes, from, m, BODY)) { near = i; nearFar = far; }
      }
    }
    return near;
  }
}

function push(heap, item) {
  let i = heap.push(item) - 1;
  while (i) {
    const up = (i - 1) >> 1;
    if (heap[up][0] <= item[0]) break;
    heap[i] = heap[up];
    i = up;
  }
  heap[i] = item;
}

function pop(heap) {
  const top = heap[0], item = heap.pop();
  if (!heap.length) return top;
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= heap.length) break;
    if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
    if (heap[c][0] >= item[0]) break;
    heap[i] = heap[c];
    i = c;
  }
  heap[i] = item;
  return top;
}
