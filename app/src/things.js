// The 3D shapes of furniture, windows and wall pieces, built from boxes,
// cylinders and balls. The back of every thing is towards -z.
import * as THREE from '../vendor/three.module.js';
import { KINDS, scaleOf } from './layout.js';
import { ownMesh } from './own.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TUBE = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
const SHADE = new THREE.CylinderGeometry(0.34, 0.5, 1, 24);
const BALL = new THREE.SphereGeometry(0.5, 18, 14);

const cache = new Map();
export function mat(color, glows = false) {
  const id = color + glows;
  if (!cache.has(id)) {
    cache.set(id, glows ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color }));
  }
  return cache.get(id);
}

const WOOD = '#7b5235', CREAM = '#fbf6ec', DARK = '#22303a', BRASS = '#e7c15a';

const MAKE = {
  wall: ({ box }, c) => box(c, 2, 3.2, 0.14, 0, 1.6, 0),
  window({ box, ball }, c) {
    // The sky outside follows the real time of day.
    const hour = new Date().getHours();
    const night = hour < 6 || hour >= 20, evening = hour >= 17 && !night;
    box(night ? '#1d2c4f' : evening ? '#f0a56b' : '#a9dcf2', 1.2, 1.1, 0.02, 0, 0, 0.012, true);
    ball(night ? '#f6f0d8' : '#ffe27a', 0.2, 0.2, 0.01, 0.32, 0.3, 0.024, true);
    if (!night) for (const [x, y, w] of [[-0.3, 0.1, 0.36], [-0.18, 0.18, 0.26]]) box('#ffffff', w, 0.08, 0.01, x, y, 0.024, true);
    for (const y of [-0.57, 0.57]) box(c, 1.3, 0.08, 0.09, 0, y, 0.045);
    for (const x of [-0.61, 0.61]) box(c, 0.08, 1.2, 0.09, x, 0, 0.045);
    box(c, 0.05, 1.1, 0.06, 0, 0, 0.035);
    box(c, 1.2, 0.05, 0.06, 0, 0, 0.035);
    box(c, 1.42, 0.05, 0.18, 0, -0.62, 0.09);
  },
  bed({ box }, c) {
    box(WOOD, 1.4, 0.3, 2, 0, 0.2, 0.02);
    box(WOOD, 1.4, 0.95, 0.08, 0, 0.475, -0.98);
    box(CREAM, 1.32, 0.2, 1.9, 0, 0.44, 0.04);
    box(c, 1.38, 0.2, 1.3, 0, 0.47, 0.36);
    for (const x of [-0.33, 0.33]) box('#ffffff', 0.52, 0.12, 0.36, x, 0.58, -0.66);
  },
  sofa({ box }, c) {
    box(c, 1.7, 0.4, 0.85, 0, 0.24, 0);
    box(c, 1.7, 0.5, 0.22, 0, 0.6, -0.31);
    for (const x of [-0.76, 0.76]) box(c, 0.18, 0.3, 0.85, x, 0.52, 0);
    for (const x of [-0.34, 0.34]) box(CREAM, 0.4, 0.36, 0.12, x, 0.6, -0.14);
  },
  chair({ box }, c) {
    box(c, 0.48, 0.06, 0.48, 0, 0.46, 0.02);
    box(c, 0.48, 0.46, 0.05, 0, 0.72, -0.22);
    for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.22]) box(WOOD, 0.05, 0.44, 0.05, x, 0.22, z);
  },
  table({ box }, c) {
    box(c, 1.4, 0.07, 0.9, 0, 0.72, 0);
    for (const x of [-0.6, 0.6]) for (const z of [-0.36, 0.36]) box(c, 0.08, 0.69, 0.08, x, 0.345, z);
  },
  desk({ box }, c) {
    box(c, 1.3, 0.06, 0.7, 0, 0.73, 0);
    box(c, 0.4, 0.7, 0.62, 0.42, 0.35, 0);
    box(c, 0.06, 0.7, 0.62, -0.6, 0.35, 0);
    for (const y of [0.2, 0.42, 0.62]) box(BRASS, 0.14, 0.025, 0.02, 0.42, y, 0.32);
    box('#c9553d', 0.34, 0.04, 0.24, -0.2, 0.78, 0.05);
  },
  shelf({ box }, c) {
    box(c, 1.3, 0.95, 0.03, 0, 0.475, -0.16);
    for (const x of [-0.63, 0.63]) box(c, 0.05, 0.95, 0.36, x, 0.475, 0);
    for (const y of [0.03, 0.48, 0.94]) box(c, 1.3, 0.05, 0.36, 0, y, 0);
    ['#c9553d', '#e0b84c', '#4b86a6', '#efe6d2', '#6a8f4e', '#8a5a9a'].forEach((book, i) => {
      box(book, 0.1, 0.28 - (i % 3) * 0.03, 0.22, -0.46 + i * 0.12, 1.1 - (i % 3) * 0.015, 0);
      box(book, 0.1, 0.32, 0.22, 0.46 - i * 0.12, 0.67, 0);
    });
  },
  wardrobe({ box, ball }, c) {
    box(c, 1.3, 2.1, 0.56, 0, 1.05, -0.02);
    box(WOOD, 0.02, 1.96, 0.02, 0, 1.06, 0.262);
    box(WOOD, 1.32, 0.05, 0.6, 0, 2.08, 0);
    for (const x of [-0.09, 0.09]) ball(BRASS, 0.06, 0.06, 0.06, x, 1.05, 0.28);
  },
  vanity({ box, ball, tube }, c) {
    box(c, 1.3, 0.06, 0.5, 0, 0.75, 0);
    for (const x of [-0.45, 0.45]) {
      box(c, 0.36, 0.7, 0.46, x, 0.37, 0);
      for (const y of [0.18, 0.4, 0.62]) {
        box('#f3d3da', 0.31, 0.18, 0.01, x, y, 0.232);
        ball(BRASS, 0.035, 0.035, 0.035, x, y, 0.245);
      }
    }
    box(c, 1.06, 1.02, 0.05, 0, 1.33, -0.2);
    box('#d5ecf2', 0.88, 0.84, 0.01, 0, 1.33, -0.172, true);
    for (const [x, y, w] of [[-0.2, 1.45, 0.34], [-0.12, 1.36, 0.2]]) box('#ffffff', w, 0.035, 0.004, x, y, -0.166, true);
    for (const x of [-0.485, 0.485]) for (let i = 0; i < 5; i++) ball('#fff3c4', 0.065, 0.065, 0.065, x, 0.95 + i * 0.19, -0.165, true);
    ['#c22f3c', '#ef7fa8', '#74497f'].forEach((lip, i) => { // lipsticks
      tube(DARK, 0.03, 0.07, -0.46 + i * 0.07, 0.815, 0.02);
      tube(lip, 0.022, 0.05, -0.46 + i * 0.07, 0.87, 0.02);
    });
    tube('#ef7fa8', 0.16, 0.04, 0.38, 0.8, 0.02); // powder
    tube(CREAM, 0.12, 0.02, 0.38, 0.825, 0.02);
  },
  chest({ box }, c) {
    box(WOOD, 1.1, 0.48, 0.66, 0, 0.25, 0);
    box(c, 1.1, 0.18, 0.7, 0, 0.58, 0);
    for (const x of [-0.4, 0.4]) box(BRASS, 0.07, 0.67, 0.71, x, 0.34, 0);
    box(BRASS, 0.16, 0.18, 0.03, 0, 0.48, 0.35);
  },
  tv({ box }, c) {
    box(c, 1.5, 0.42, 0.4, 0, 0.22, 0);
    box(DARK, 0.3, 0.1, 0.16, 0, 0.47, 0);
    box(DARK, 1.4, 0.8, 0.05, 0, 0.9, 0);
    box('#3f6f8f', 1.32, 0.72, 0.01, 0, 0.9, 0.028, true);
  },
  lamp({ tube, shade }, c) {
    tube(DARK, 0.36, 0.04, 0, 0.02, 0);
    tube(DARK, 0.04, 1.3, 0, 0.67, 0);
    shade(c, 0.45, 0.34, 0, 1.42, 0, true);
  },
  plant({ tube, ball }, c) {
    tube('#b5653f', 0.42, 0.4, 0, 0.2, 0);
    tube(WOOD, 0.06, 0.6, 0, 0.6, 0);
    ball(c, 0.58, 0.52, 0.58, 0, 0.85, 0);
    ball(c, 0.42, 0.42, 0.42, 0.08, 1.18, 0.04);
  },
  rug({ tube }, c) {
    tube(c, 2.8, 0.02, 0, 0.012, 0);
    tube(CREAM, 2.2, 0.02, 0, 0.015, 0);
    tube(c, 2.05, 0.02, 0, 0.018, 0);
  },
};

export function buildThing(t) {
  const group = new THREE.Group();
  const add = (geometry, color, w, h, d, x, y, z, glows) => {
    const m = new THREE.Mesh(geometry, mat(color, glows));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    group.add(m);
  };
  if (t.k === 'own') group.add(ownMesh(t.m));
  else MAKE[t.k]({
    box: (c, w, h, d, x, y, z, g) => add(BOX, c, w, h, d, x, y, z, g),
    ball: (c, w, h, d, x, y, z, g) => add(BALL, c, w, h, d, x, y, z, g),
    tube: (c, w, h, x, y, z, g) => add(TUBE, c, w, h, w, x, y, z, g),
    shade: (c, w, h, x, y, z, g) => add(SHADE, c, w, h, w, x, y, z, g),
  }, t.c ?? KINDS[t.k].c);
  const s = scaleOf(t);
  group.scale.set(s.x, s.y, s.z);
  return group;
}
