// Works out how to stand a model up when it was made from a photo.
// Such a model leans and is turned the way the camera saw it. Furniture is
// mostly boxy, so it stands straight when the box around it is smallest.

const RAD = Math.PI / 180;

/**
 * pos: x, y, z of every point, the camera at the back (-z).
 * Returns { lean, turn } in radians: first half a turn around y so the front
 * comes to +z, then `lean` around x, then `turn` around y.
 */
export function straighten(pos) {
  const count = pos.length / 3, step = Math.max(1, Math.floor(count / 2500)), pts = [];
  for (let i = 0; i < count; i += step) pts.push(-pos[i * 3], pos[i * 3 + 1], -pos[i * 3 + 2]);

  const score = (lean, turn) => {
    const [cl, sl, ct, st] = [Math.cos(lean * RAD), Math.sin(lean * RAD), Math.cos(turn * RAD), Math.sin(turn * RAD)];
    let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < pts.length; i += 3) {
      const y = pts[i + 1] * cl - pts[i + 2] * sl, zz = pts[i + 1] * sl + pts[i + 2] * cl;
      const x = pts[i] * ct + zz * st, z = zz * ct - pts[i] * st;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    // Round things fit equally well at any turn: then prefer the smaller change.
    return (x1 - x0) * (y1 - y0) * (z1 - z0) * (1 + (Math.abs(lean) + Math.abs(turn)) * 0.0004);
  };
  let best = { s: Infinity, lean: 0, turn: 0 };
  const search = (l0, l1, t0, t1, by) => {
    for (let lean = l0; lean <= l1 + 1e-9; lean += by) {
      for (let turn = t0; turn <= t1 + 1e-9; turn += by) {
        const s = score(lean, turn);
        if (s < best.s) best = { s, lean, turn };
      }
    }
  };
  search(-60, 20, -45, 45, 5); // photos are mostly taken from above
  for (const by of [1.5, 0.5]) search(best.lean - by * 3, best.lean + by * 3, best.turn - by * 3, best.turn + by * 3, by);
  return { lean: best.lean * RAD, turn: best.turn * RAD };
}
