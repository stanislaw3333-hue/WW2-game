// Shape maths for level layouts (src/levels/<id>/layout.json), shared by the game (world/layout/build.js) and the level editor
// (tools/editor/, which loads this file straight from src/), so the editor draws exactly the lines the game builds.
// No imports: plain [x, z] points in world metres (-z is north).

// a centripetal Catmull-Rom curve through pts, sampled every ~step metres; closed: the curve loops (last point == first)
export function catmull(pts, closed, step = 1) {
  const n = pts.length;
  if (n < 3) return closed && n ? [...pts, pts[0]] : pts.slice();
  const P = k => closed ? pts[(k + n) % n] : pts[Math.max(0, Math.min(n - 1, k))];
  const out = [], segs = closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const p0 = P(k - 1), p1 = P(k), p2 = P(k + 1), p3 = P(k + 2);
    const d = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const m = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let i = 0; i < m; i++) {
      const t = t1 + (t2 - t1) * i / m, L = (a, b, ta, tb) => [0, 1].map(c => (tb - t) / (tb - ta) * a[c] + (t - ta) / (tb - ta) * b[c]);
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3), B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  out.push(closed ? out[0] : pts[n - 1]);
  return out;
}

// the polyline a shape stands for: smooth -> a curve through its points, else its points (closed shapes repeat the first point)
export function shapeLine(s, step = 1) {
  const closed = s.type === 'area' || !!s.closed;
  if (s.smooth) return catmull(s.pts, closed, step);
  return closed && s.pts.length ? [...s.pts, s.pts[0]] : s.pts.slice();
}

// the polyline moved sideways by d (positive = to the left walking along it, i.e. the normal (-dz, dx)); corners mitred, mitre capped
export function offsetLine(line, d) {
  const n = line.length, closed = n > 2 && line[0][0] === line[n - 1][0] && line[0][1] === line[n - 1][1];
  const dir = k => { const a = line[k], b = line[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  return line.map((p, k) => {
    let a = k > 0 ? dir(k - 1) : closed ? dir(n - 2) : null, b = k < n - 1 ? dir(k) : closed ? dir(0) : null;
    if (!a) a = b; if (!b) b = a;
    let tx = a[0] + b[0], tz = a[1] + b[1]; const tl = Math.hypot(tx, tz);
    if (tl < 1e-6) { tx = b[0]; tz = b[1]; } else { tx /= tl; tz /= tl; }
    const cos = Math.max(0.35, tx * b[0] + tz * b[1]);   // mitre length 1 / cos(half angle), at most ~2.9x
    return [p[0] - tz * d / cos, p[1] + tx * d / cos];
  });
}

// length of a polyline
export const lineLength = l => l.reduce((t, p, k) => k ? t + Math.hypot(p[0] - l[k - 1][0], p[1] - l[k - 1][1]) : 0, 0);

// is (x, z) inside the polygon (a list of points; a repeated last point is fine)
export function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// distance from (x, z) to the polyline, and the nearest segment index
export function nearestOnLine(x, z, line) {
  let best = Infinity, seg = -1;
  for (let k = 0; k < line.length - 1; k++) {
    const [ax, az] = line[k], [bx, bz] = line[k + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; seg = k; }
  }
  return { d: best, seg };
}

// a polygon clipped to the axis-aligned box x0..x1, z0..z1 (Sutherland-Hodgman)
export function clipPoly(poly, x0, x1, z0, z1) {
  let out = poly;
  const edge = (inside, cut) => {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
  };
  const cx = x => (a, b) => [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])], cz = z => (a, b) => [a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]), z];
  edge(p => p[0] >= x0, cx(x0)); if (out.length) edge(p => p[0] <= x1, cx(x1));
  if (out.length) edge(p => p[1] >= z0, cz(z0)); if (out.length) edge(p => p[1] <= z1, cz(z1));
  return out;
}
