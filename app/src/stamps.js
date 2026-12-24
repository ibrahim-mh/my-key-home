// Stamps are drawn from simple shapes instead of emoji, because emoji look
// different on every device and change over the years.
// Each stamp fits a circle of radius 1. `d` draws dark details on top.

const TAU = Math.PI * 2;
const oval = (p, x, y, rx, ry = rx, turn = 0) => {
  p.moveTo(x + rx * Math.cos(turn), y + rx * Math.sin(turn));
  p.ellipse(x, y, rx, ry, turn, 0, TAU);
};
const poly = (p, ...pts) => {
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
};

const SHAPES = {
  star: [(p) => poly(p, ...Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.42 : 1, a = (i / 10) * TAU - TAU / 4;
    return [r * Math.cos(a), r * Math.sin(a) + 0.05];
  }))],
  heart: [(p) => {
    p.moveTo(0, 0.9);
    p.bezierCurveTo(-1.3, 0, -1, -0.85, -0.5, -0.85);
    p.bezierCurveTo(-0.2, -0.85, 0, -0.65, 0, -0.42);
    p.bezierCurveTo(0, -0.65, 0.2, -0.85, 0.5, -0.85);
    p.bezierCurveTo(1, -0.85, 1.3, 0, 0, 0.9);
    p.closePath();
  }],
  flower: [
    (p) => { for (let i = 0; i < 6; i++) oval(p, 0.58 * Math.cos((i / 6) * TAU), 0.58 * Math.sin((i / 6) * TAU), 0.36); },
    (p) => oval(p, 0, 0, 0.3),
  ],
  sun: [(p) => {
    oval(p, 0, 0, 0.52);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, at = (r, b) => [r * Math.cos(b), r * Math.sin(b)];
      poly(p, at(0.62, a - 0.17), at(1, a), at(0.62, a + 0.17));
    }
  }],
  moon: [(p) => {
    p.arc(0, 0, 0.9, TAU * 0.13, TAU * 0.87);
    p.arc(0.42, 0, 0.66, TAU * 0.79, TAU * 0.21, true);
    p.closePath();
  }],
  cat: [
    (p) => {
      oval(p, 0, 0.15, 0.82, 0.72);
      poly(p, [-0.8, 0.05], [-0.74, -0.95], [-0.15, -0.5]);
      poly(p, [0.15, -0.5], [0.74, -0.95], [0.8, 0.05]);
    },
    (p) => {
      oval(p, -0.32, 0.05, 0.09, 0.14);
      oval(p, 0.32, 0.05, 0.09, 0.14);
      poly(p, [-0.1, 0.32], [0.1, 0.32], [0, 0.44]);
    },
  ],
  rabbit: [
    (p) => {
      oval(p, 0, 0.42, 0.6, 0.54);
      oval(p, -0.28, -0.42, 0.17, 0.56, -0.12);
      oval(p, 0.28, -0.42, 0.17, 0.56, 0.12);
    },
    (p) => {
      oval(p, -0.22, 0.34, 0.075, 0.11);
      oval(p, 0.22, 0.34, 0.075, 0.11);
      oval(p, 0, 0.56, 0.08, 0.055);
    },
  ],
  fish: [
    (p) => {
      oval(p, -0.18, 0, 0.74, 0.5);
      poly(p, [0.4, 0], [1, -0.52], [0.86, 0], [1, 0.52]);
    },
    (p) => oval(p, -0.55, -0.1, 0.08),
  ],
  butterfly: [
    (p) => {
      for (const s of [-1, 1]) {
        oval(p, s * 0.5, -0.32, 0.5, 0.4, s * -0.5);
        oval(p, s * 0.4, 0.4, 0.36, 0.32, s * 0.5);
      }
    },
    (p) => oval(p, 0, 0.02, 0.09, 0.62),
  ],
  paw: [(p) => {
    oval(p, 0, 0.4, 0.52, 0.42);
    oval(p, -0.7, -0.08, 0.2, 0.27, -0.4);
    oval(p, -0.26, -0.52, 0.21, 0.29);
    oval(p, 0.26, -0.52, 0.21, 0.29);
    oval(p, 0.7, -0.08, 0.2, 0.27, 0.4);
  }],
};
export const STAMPS = Object.keys(SHAPES);

const isDark = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 90;
};

export function drawStamp(ctx, { k, x, y, s, c }) {
  const shape = SHAPES[k];
  if (!shape) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 2, s / 2);
  shape.forEach((draw, i) => {
    const path = new Path2D();
    draw(path);
    ctx.fillStyle = i ? (isDark(c) ? '#fffdf7' : '#22303a') : c;
    ctx.fill(path);
  });
  ctx.restore();
}
