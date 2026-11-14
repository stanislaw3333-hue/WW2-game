// Smooth lines and areas from 1 m sketch cells (the sketch grid draws diagonals as stair steps; these turn them into lines).
// Fields are sampled at cell corners: f[j * (W + 1) + i] is the corner (i, j) of a W x H cell grid (corner (0, 0) = the grid origin).

// marching squares: the iso line of a corner field as polylines (index space), linked end to end (a closed loop repeats its first point)
export function contours(f, W, H, iso) {
  const at = (i, j) => f[j * (W + 1) + i], pts = new Map(), segs = [];
  const P = (key, ax, az, bx, bz, fa, fb) => {
    if (!pts.has(key)) { const t = (iso - fa) / (fb - fa); pts.set(key, [ax + (bx - ax) * t, az + (bz - az) * t]); }
    return key;
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], inn = v.map(x => x >= iso);
    const e = [];   // crossing edge keys: 0 top, 1 right, 2 bottom, 3 left
    if (inn[0] !== inn[1]) e[0] = P('h' + i + ',' + j, i, j, i + 1, j, v[0], v[1]);
    if (inn[1] !== inn[2]) e[1] = P('v' + (i + 1) + ',' + j, i + 1, j, i + 1, j + 1, v[1], v[2]);
    if (inn[3] !== inn[2]) e[2] = P('h' + i + ',' + (j + 1), i, j + 1, i + 1, j + 1, v[3], v[2]);
    if (inn[0] !== inn[3]) e[3] = P('v' + i + ',' + j, i, j, i, j + 1, v[0], v[3]);
    const ks = [0, 1, 2, 3].filter(k => e[k] !== undefined);
    if (ks.length === 2) segs.push([e[ks[0]], e[ks[1]]]);
    else if (ks.length === 4) {   // saddle: cut off the corners whose side differs from the middle's
      const mid = (v[0] + v[1] + v[2] + v[3]) / 4 >= iso, edges = [[0, 3], [0, 1], [1, 2], [2, 3]];
      for (let c = 0; c < 4; c++) if (inn[c] !== mid) segs.push([e[edges[c][0]], e[edges[c][1]]]);
    }
  }
  // link segments that share an edge point into polylines
  const by = new Map();
  segs.forEach((s, n) => { for (const k of s) { if (!by.has(k)) by.set(k, []); by.get(k).push(n); } });
  const used = new Uint8Array(segs.length), out = [];
  const walk = (n, from) => {
    const line = [from];
    let k = from;
    while (n >= 0 && !used[n]) {
      used[n] = 1; const s = segs[n]; k = s[0] === k ? s[1] : s[0]; line.push(k);
      n = (by.get(k) || []).find(m => !used[m]); if (n === undefined) n = -1;
    }
    return line;
  };
  // open lines first (start at a point used by one segment), then loops
  for (const [k, list] of by) if (list.length === 1 && !used[list[0]]) out.push(walk(list[0], k));
  segs.forEach((s, n) => { if (!used[n]) out.push(walk(n, s[0])); });
  return out.map(l => l.map(k => pts.get(k)));
}

// marching squares fill: the part of each cell where the field is >= iso, as polygons (index space), one per cell
export function fills(f, W, H, iso, each) {
  const at = (i, j) => f[j * (W + 1) + i];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(([a, b]) => at(a, b));
    if (v.every(x => x < iso)) continue;
    const poly = [];
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      if (v[k] >= iso) poly.push(c[k]);
      if ((v[k] >= iso) !== (v[n] >= iso)) { const t = (iso - v[k]) / (v[n] - v[k]); poly.push([c[k][0] + (c[n][0] - c[k][0]) * t, c[k][1] + (c[n][1] - c[k][1]) * t]); }
    }
    if (poly.length >= 3) each(poly);
  }
}

// bilinear sample of a corner field at index-space point (x, z)
export function sample(f, W, H, x, z) {
  const i = Math.max(0, Math.min(W - 1, Math.floor(x))), j = Math.max(0, Math.min(H - 1, Math.floor(z))), u = x - i, v = z - j;
  const at = (a, b) => f[b * (W + 1) + a];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

// Chaikin corner cutting: n rounds; a closed line (first point == last) stays closed, an open one keeps its ends
export function chaikin(pts, n = 2) {
  for (let r = 0; r < n; r++) {
    const closed = pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    const out = closed ? [] : [pts[0]];
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    if (closed) out.push(out[0]); else out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

// points every `step` metres along a polyline (the ends included)
export function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
    let s = step - carry;
    while (s <= L) { out.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L]); s += step; }
    carry = L - (s - step);
  }
  const last = pts[pts.length - 1], prev = out[out.length - 1];
  if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) > step * 0.3) out.push(last);
  return out;
}

// chains of 8-connected cells [[x, z], ...] as polylines through the cell centres (diagonal links only where no corner cell joins them)
export function cellChains(cells) {
  const has = new Set(cells.map(c => c.join(','))), K = (x, z) => x + ',' + z;
  const nb = (x, z) => {
    const out = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dz) || !has.has(K(x + dx, z + dz))) continue;
      if (dx && dz && (has.has(K(x + dx, z)) || has.has(K(x, z + dz)))) continue;
      out.push([x + dx, z + dz]);
    }
    return out;
  };
  const usedE = new Set(), E = (a, b) => a < b ? a + '|' + b : b + '|' + a, lines = [];
  const walk = (x, z) => {
    const line = [[x + 0.5, z + 0.5]];
    for (;;) {
      const next = nb(x, z).find(([a, b]) => !usedE.has(E(K(x, z), K(a, b))));
      if (!next) break;
      usedE.add(E(K(x, z), K(next[0], next[1]))); [x, z] = next; line.push([x + 0.5, z + 0.5]);
    }
    return line;
  };
  const starts = cells.filter(([x, z]) => nb(x, z).length !== 2).concat(cells);   // ends and junctions first, then loops
  for (const [x, z] of starts) while (nb(x, z).some(([a, b]) => !usedE.has(E(K(x, z), K(a, b))))) lines.push(walk(x, z));
  for (const [x, z] of cells) if (!nb(x, z).length) lines.push([[x + 0.5, z + 0.5]]);
  return lines;
}
