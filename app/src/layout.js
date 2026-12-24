// What can stand in a room and where it fits. Only numbers here, no 3D.
//
// A thing on the floor: { k:kind, x, z, r:quarter turns, n:size 0-2, c:colour }
//   x and z are metres from the middle of the room.
// The player's own model: the same with k:'own' and m:its id, and no colour.
// A window:             { k:'window', on:'far'|'a'|'b', x, y, n, c }
//   x and y are metres from the middle of that wall.

export const KINDS = {
  wall: { name: 'Wall', w: 2, d: 0.14, h: 3.2, c: '#e9dfd0' },
  window: { name: 'Window', w: 1.3, h: 1.2, c: '#fffdf7' },
  bed: { name: 'Bed', w: 1.4, d: 2.05, h: 0.95, c: '#1f5fb0' },
  sofa: { name: 'Sofa', w: 1.7, d: 0.85, h: 0.85, c: '#1f7a4d' },
  chair: { name: 'Chair', w: 0.5, d: 0.52, h: 0.95, c: '#e8762c' },
  table: { name: 'Table', w: 1.4, d: 0.9, h: 0.75, c: '#7a4a2b' },
  desk: { name: 'Desk', w: 1.3, d: 0.7, h: 0.8, c: '#7a4a2b' },
  shelf: { name: 'Shelf', w: 1.3, d: 0.36, h: 1.25, c: '#7a4a2b' },
  wardrobe: { name: 'Wardrobe', w: 1.3, d: 0.6, h: 2.1, c: '#fffdf7' },
  vanity: { name: 'Mirror', w: 1.3, d: 0.5, h: 1.85, c: '#fffdf7' },
  chest: { name: 'Chest', w: 1.1, d: 0.7, h: 0.68, c: '#74497f' },
  tv: { name: 'TV', w: 1.5, d: 0.4, h: 1.3, c: '#7a4a2b' },
  lamp: { name: 'Lamp', w: 0.45, d: 0.45, h: 1.6, c: '#f2c230' },
  plant: { name: 'Plant', w: 0.6, d: 0.6, h: 1.4, c: '#1f7a4d' },
  rug: { name: 'Rug', w: 2.8, d: 2.8, h: 0.02, c: '#c22f2f', flat: true },
};
export const LIMIT = 80;

let own = {}; // id -> { name, w, d, h }
export const setOwnKinds = (kinds) => { own = kinds; };
/** What a thing is, or undefined if this house does not know it. */
export const kindOf = (t) => (t.k === 'own' ? own[t.m] : KINDS[t.k]);

const SCALE = [0.75, 1, 1.35], WALL_LENGTH = [0.5, 1, 1.5];

export const HALF_ROOM = 2.9;              // middle of the room to a wall's face
const DOOR = { deep: 1, half: 0.72 };      // floor kept free so nobody gets locked out
const WALL = { x: 2.85, y: 1.5 };          // half the size of a wall you can write on

const round = (n) => Math.round(n * 1000) / 1000;
const clamp = (n, most) => Math.min(most, Math.max(-most, n));

/** How much each kind grows with its size. A wall only gets longer. */
export function scaleOf(t) {
  if (t.k === 'wall') return { x: WALL_LENGTH[t.n ?? 1], y: 1, z: 1 };
  const s = SCALE[t.n ?? 1];
  return { x: s, y: t.k === 'rug' ? 1 : s, z: t.k === 'window' ? 1 : s };
}

/** Floor space taken, along x and z. */
export function footprint(t) {
  const kind = kindOf(t), s = scaleOf(t), w = kind.w * s.x, d = kind.d * s.z;
  return (t.r ?? 0) % 2 ? { x: d, z: w } : { x: w, z: d };
}

/** The rectangle a thing covers, around its place. */
export function rect(t) {
  const f = footprint(t);
  return { x0: t.x - f.x / 2, x1: t.x + f.x / 2, z0: t.z - f.z / 2, z1: t.z + f.z / 2 };
}
const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** `side` is 1 for rooms right of the hall and -1 for rooms on the left. */
const doorway = (side) => {
  const wall = -side * 3, inner = -side * (HALF_ROOM - DOOR.deep);
  return { x0: Math.min(wall, inner), x1: Math.max(wall, inner), z0: -DOOR.half, z1: DOOR.half };
};

/** Nearest place inside the walls, or null if that would block the door. */
export function place(t, x, z, side) {
  const f = footprint(t);
  const spot = {
    x: round(clamp(x, Math.max(0, HALF_ROOM - f.x / 2))),
    z: round(clamp(z, Math.max(0, HALF_ROOM - f.z / 2))),
  };
  if (!kindOf(t).flat && overlap(rect({ ...t, ...spot }), doorway(side))) return null;
  return spot;
}

/** The closest spot that works, away from `others` when there is space. */
export function nearestSpot(t, x, z, side, others = []) {
  const taken = kindOf(t).flat ? [] : others.filter((o) => o.k !== 'window' && !kindOf(o)?.flat).map(rect);
  let best = null, spare = null;
  for (let i = -12; i <= 12; i++) {
    for (let j = -12; j <= 12; j++) {
      const spot = place(t, i || j ? i * 0.25 : x, i || j ? j * 0.25 : z, side);
      if (!spot) continue;
      const far = Math.hypot(spot.x - x, spot.z - z);
      if (!spare || far < spare.far) spare = { far, spot };
      if ((!best || far < best.far) && !taken.some((r) => overlap(r, rect({ ...t, ...spot })))) best = { far, spot };
    }
  }
  return (best ?? spare)?.spot ?? null;
}

export function placeWindow(t, x, y) {
  const s = scaleOf(t), w = KINDS.window.w * s.x, h = KINDS.window.h * s.y;
  return { x: round(clamp(x, WALL.x - w / 2)), y: round(clamp(y, WALL.y - h / 2)) };
}

/** Where a window sits on its wall, in metres from the wall's top-left corner. */
export function windowBox(t) {
  const s = scaleOf(t), w = KINDS.window.w * s.x, h = KINDS.window.h * s.y;
  return { x: WALL.x + t.x - w / 2, y: WALL.y - t.y - h / 2, w, h };
}

/** What a room has before anybody changes it. */
export function firstThings(kind, colour, side) {
  const rug = { k: 'rug', x: 0, z: 0, r: 0, n: 1, c: colour };
  if (kind === 'vanity') { // across from the door, facing you as you come in
    const r = side > 0 ? 3 : 1;
    return [
      rug,
      { k: 'vanity', x: side * 2.6, z: 0, r, n: 1, c: KINDS.vanity.c },
      { k: 'wardrobe', x: side * 2.55, z: 1.95, r, n: 1, c: '#ef7fa8' },
      { k: 'chair', x: side * 1.9, z: -1.7, r, n: 1, c: colour },
    ];
  }
  const spots = { bed: [2.15, 1.85], desk: [2.1, 2.5], shelf: [2.1, 2.7], sofa: [2, 2.45], chest: [2.1, 2.5], plant: [2.4, 2.5] };
  const [x, z] = spots[kind], own = ['bed', 'sofa', 'chest'].includes(kind);
  return [
    rug,
    { k: kind, x: side * x, z, r: 2, n: 1, c: own ? colour : KINDS[kind].c },
  ];
}
