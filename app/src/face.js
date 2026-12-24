// The face seen from the front: a flat square, FACE.w wide, with the middle of
// the head in its middle. One unit is FACE.unit metres on the head.
import { drawItems } from './surface.js';

export const FACE = { w: 2, h: 2, unit: 0.25, y: 1.52, edge: 0.73 }; // edge: how far out paint can reach
const TAU = Math.PI * 2, DARK = '#2a1d18';

/** Draws makeup, eyes and mouth, then the player's own drawing on top. */
export function drawFace(ctx, look, items = look.face) {
  const { width } = ctx.canvas;
  ctx.clearRect(0, 0, width, width);
  ctx.save();
  ctx.scale(width / FACE.w, width / FACE.h);
  ctx.beginPath();
  ctx.arc(1, 1, FACE.edge, 0, TAU);
  ctx.clip();
  ctx.lineCap = ctx.lineJoin = 'round';

  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(1, 1);
    ctx.scale(s, 1); // both sides the same, mirrored
    if (look.cheeks) {
      const soft = ctx.createRadialGradient(0.4, 0.17, 0, 0.4, 0.17, 0.17);
      soft.addColorStop(0, `${look.cheeks}b0`);
      soft.addColorStop(1, `${look.cheeks}00`);
      ctx.fillStyle = soft;
      ctx.fillRect(0.2, -0.03, 0.4, 0.4);
    }
    const big = look.eyes === 'big', r = big ? 0.13 : 0.088;
    if (look.lids) {
      ctx.fillStyle = look.lids;
      ctx.beginPath();
      ctx.ellipse(0.29, -0.06, r + 0.06, r + 0.07, 0.12, Math.PI, TAU);
      ctx.fill();
    }
    ctx.fillStyle = ctx.strokeStyle = DARK;
    ctx.beginPath();
    if (look.eyes === 'happy') {
      ctx.lineWidth = 0.045;
      ctx.arc(0.28, 0, 0.1, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else if (look.eyes !== 'none') {
      if (big) {
        ctx.fillStyle = '#fffdf7';
        ctx.ellipse(0.28, -0.04, r, r * 1.1, 0, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = DARK;
      }
      ctx.arc(0.28, big ? -0.03 : -0.04, 0.088, 0, TAU);
      ctx.fill();
    }
    if (look.lashes) {
      ctx.strokeStyle = look.lashes;
      ctx.lineWidth = 0.024;
      ctx.beginPath();
      for (const a of [-0.35, -0.75, -1.15]) {
        ctx.moveTo(0.28 + Math.cos(a) * r, -0.04 + Math.sin(a) * r);
        ctx.lineTo(0.28 + Math.cos(a) * (r + 0.075), -0.04 + Math.sin(a) * (r + 0.075));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(1, 1.31);
  if (look.mouth === 'open') {
    ctx.fillStyle = '#7a2430';
    ctx.strokeStyle = look.lips ?? '#7a2430';
    ctx.lineWidth = look.lips ? 0.05 : 0.02;
    ctx.beginPath();
    ctx.moveTo(-0.17, -0.05);
    ctx.quadraticCurveTo(0, 0.01, 0.17, -0.05);
    ctx.quadraticCurveTo(0.12, 0.15, 0, 0.15);
    ctx.quadraticCurveTo(-0.12, 0.15, -0.17, -0.05);
    ctx.fill();
    ctx.stroke();
  } else if (look.lips) {
    const w = look.mouth === 'small' ? 0.1 : 0.16, up = look.mouth === 'smile' ? -0.04 : 0;
    ctx.fillStyle = look.lips;
    ctx.beginPath();
    ctx.moveTo(-w, up);
    ctx.quadraticCurveTo(-w * 0.45, -0.09, 0, -0.045);
    ctx.quadraticCurveTo(w * 0.45, -0.09, w, up);
    ctx.quadraticCurveTo(0, 0.17 - up, -w, up);
    ctx.fill();
    ctx.strokeStyle = 'rgb(60 10 20 / .45)';
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    ctx.moveTo(-w * 0.85, up);
    ctx.quadraticCurveTo(0, 0.04 - up, w * 0.85, up);
    ctx.stroke();
  } else if (look.mouth !== 'none') {
    const w = look.mouth === 'small' ? 0.06 : 0.16;
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 0.032;
    ctx.beginPath();
    ctx.moveTo(-w, -0.03);
    ctx.quadraticCurveTo(0, w, w, -0.03);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2, width / 2, (FACE.edge * width) / FACE.w, 0, TAU);
  ctx.clip();
  drawItems(ctx, items, FACE, width / FACE.w);
  ctx.restore();
}
