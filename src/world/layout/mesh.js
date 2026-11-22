// Mesh helpers for layout-built geometry (world/layout/build.js, world/building.js): quads that face a given way, and flat polygon
// fills. The world shader warps textures affinely (PS1 look, render/renderer.js uAffine), and the warp grows with the size of a
// triangle, so everything here is cut into small pieces: fills on a grid (pieces line up across neighbours), quads into a grid.
import * as THREE from 'three';
import { clipPoly } from './curve.js';

export const UP = [0, 1, 0], DOWN = [0, -1, 0];
export const FINE = 0.75;   // m: the largest piece of a wall, floor or roof face

// a quad (corners [x, y, z]) whose front faces `want`; the corners are turned round when they wind the other way
export function face(b, p, uv, want) {
  const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
  let vx = p[2][0] - p[0][0], vy = p[2][1] - p[0][1], vz = p[2][2] - p[0][2];
  if (Math.abs(uy * vz - uz * vy) + Math.abs(uz * vx - ux * vz) + Math.abs(ux * vy - uy * vx) < 1e-9) { vx = p[3][0] - p[0][0]; vy = p[3][1] - p[0][1]; vz = p[3][2] - p[0][2]; }
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) b.quad(p[0], p[3], p[2], p[1], [uv[0], uv[3], uv[2], uv[1]]);
  else b.quad(p[0], p[1], p[2], p[3], uv);
}

const lerp = (a, c, t) => a.map((v, i) => v + (c[i] - v) * t);
const dist = (a, c) => Math.hypot(...a.map((v, i) => v - c[i]));
// a quad cut into a grid of pieces no longer than max on a side (corners and texture coordinates interpolated across it)
export function faceFine(b, p, uv, want, max = FINE) {
  const nu = Math.max(1, Math.ceil(Math.max(dist(p[0], p[1]), dist(p[3], p[2])) / max)), nv = Math.max(1, Math.ceil(Math.max(dist(p[0], p[3]), dist(p[1], p[2])) / max));
  if (nu === 1 && nv === 1) { face(b, p, uv, want); return; }
  const at = (P, i, j) => lerp(lerp(P[0], P[1], i / nu), lerp(P[3], P[2], i / nu), j / nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++)
    face(b, [at(p, i, j), at(p, i + 1, j), at(p, i + 1, j + 1), at(p, i, j + 1)], [at(uv, i, j), at(uv, i + 1, j), at(uv, i + 1, j + 1), at(uv, i, j + 1)], want);
}
// a triangle halved along its longest side until no side is longer than max
export function triFine(b, p, uv, want, max = FINE) {
  const e = [dist(p[0], p[1]), dist(p[1], p[2]), dist(p[2], p[0])], m = Math.max(...e);
  if (m <= max) { face(b, [p[0], p[1], p[2], p[2]], [uv[0], uv[1], uv[2], uv[2]], want); return; }
  const k = e.indexOf(m), a = k, c = (k + 1) % 3, o = (k + 2) % 3, mid = lerp(p[a], p[c], 0.5), muv = lerp(uv[a], uv[c], 0.5);
  triFine(b, [p[a], mid, p[o]], [uv[a], muv, uv[o]], want, max);
  triFine(b, [mid, p[c], p[o]], [muv, uv[c], uv[o]], want, max);
}

const open = line => line.length > 1 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1] ? line.slice(0, -1) : line;
const tris = (c, holes = []) => THREE.ShapeUtils.triangulateShape(c.map(p => new THREE.Vector2(p[0], p[1])), holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1]))));
// the part of polygon P outside the convex polygon T (pieces; T's winding either way)
function minusConvex(P, T) {
  let area = 0; for (let i = 0; i < T.length; i++) { const a = T[i], c = T[(i + 1) % T.length]; area += a[0] * c[1] - c[0] * a[1]; }
  const sg = area > 0 ? 1 : -1, out = [];
  let rest = P;
  for (let i = 0; i < T.length && rest.length >= 3; i++) {
    const a = T[i], c = T[(i + 1) % T.length], side = q => sg * ((c[0] - a[0]) * (q[1] - a[1]) - (c[1] - a[1]) * (q[0] - a[0]));   // > 0 inside
    const clip = keep => {   // Sutherland-Hodgman against the edge's line
      const r = [];
      for (let k = 0; k < rest.length; k++) {
        const p = rest[k], q = rest[(k + 1) % rest.length], sp = side(p), sq = side(q), ip = keep(sp), iq = keep(sq);
        if (ip) r.push(p);
        if (ip !== iq) { const t = sp / (sp - sq); r.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
      return r;
    };
    const outside = clip(s => s <= 0);
    if (outside.length >= 3) out.push(outside);
    rest = clip(s => s > 0);
  }
  return out;
}

// a polygon (minus holes) filled flat at height y, cut on a grid of `piece` m squares; world-space texture every `tile` m
export function polyFill(b, line, holes, y, tile, want = UP, piece = FINE) {
  const poly = open(line), cut = holes.map(open).flatMap(h => tris(h).map(t => t.map(i => h[i])));   // holes as convex triangles
  const box = bbox(poly), uv = p => [p[0] / tile, -p[1] / tile];
  for (let gx = Math.floor(box.x0 / piece) * piece; gx < box.x1; gx += piece) for (let gz = Math.floor(box.z0 / piece) * piece; gz < box.z1; gz += piece) {
    let parts = [clipPoly(poly, gx, gx + piece, gz, gz + piece)].filter(c => c.length >= 3);
    for (const T of cut) parts = parts.flatMap(c => { const tb = bbox(T); return tb.x1 <= gx || tb.x0 >= gx + piece || tb.z1 <= gz || tb.z0 >= gz + piece ? [c] : minusConvex(c, T); });
    for (const c of parts) for (const [i, j, k] of tris(c)) face(b, [[c[i][0], y, c[i][1]], [c[j][0], y, c[j][1]], [c[k][0], y, c[k][1]], [c[k][0], y, c[k][1]]], [uv(c[i]), uv(c[j]), uv(c[k]), uv(c[k])], want);
  }
}
// the same without holes, on 2 m squares by default (open ground)
export const fillPoly = (b, line, y, tile, want = UP, piece = 2) => polyFill(b, line, [], y, tile, want, piece);
// a floor or ceiling indoors: 0.75 m pieces, holes cut out (stairwells)
export const slab = (b, line, holes, y, tile, want = UP) => polyFill(b, line, holes, y, tile, want, FINE);

// the bounding box of points
export function bbox(pts) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
}
