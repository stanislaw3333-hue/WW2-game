// Navigation between the level's zones (LEVEL.nav, levels/<id>/data.js): a soldier outside the player's zone
// walks the links of the shortest zone path, heading for via[0] until within 1.2 m of it, then via[1]. Each leg is walked
// with the pathfinder (enemies/path.js), so props in the way are gone round.
import { inArea } from '../core/util.js';
import { LEVEL } from '../levels/index.js';
import { steer } from './path.js';
import { target } from './know.js';
import { walkable } from './sight.js';
import { ENEMY_SPREAD as SP } from '../core/config.js';

const NAV = LEVEL.nav || { zones: [], links: [] };
export const zoneOf = (x, z) => NAV.zones.findIndex(zn => inArea(zn, x, z));
// next link on the shortest path from zone a to zone b (breadth-first over the links), or null
function nextLink(a, b) {
  const prev = new Map([[a, null]]), q = [a];
  while (q.length) {
    const z = q.shift();
    if (z === b) break;
    for (const l of NAV.links) if (l.from === z && !prev.has(l.to)) { prev.set(l.to, l); q.push(l.to); }
  }
  if (!prev.has(b) || a === b) return null;
  let l = prev.get(b);
  while (l.from !== a) l = prev.get(l.from);
  return l;
}
// where soldier e should walk to get to the player: the player as he knows him (enemies/know.js target: the player in sight, else
// where he believes him to be), or the next link point toward that spot's zone
function zoneTarget(e) {
  const P = target(e), ze = zoneOf(e.x, e.z), zp = zoneOf(P.x, P.z);
  if (ze === zp || ze < 0 || zp < 0) return P;
  const l = nextLink(ze, zp);
  if (!l) return P;
  const [p0, p1 = p0] = l.via;
  return Math.hypot(e.x - p0.x, e.z - p0.z) > 1.2 ? p0 : p1;
}
// where he heads for this frame: the next corner of the route to that point, round whatever is in the way
// lane: m to one side (+ his right as he faces the player) of the straight line in to the player, all of it from ENEMY_SPREAD.laneFull
// away, none from laneEnd; only on the player's own zone, and only where it is open ground from the player's spot (else straight in)
const L = { x: 0, y: 0, z: 0, ex: 0 };
function laned(e, P, lane) {
  const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz) || 1;
  const off = lane * Math.min(1, Math.max(0, (d - SP.laneEnd) / (SP.laneFull - SP.laneEnd)));
  if (Math.abs(off) < 0.3) return P;
  L.x = P.x - dz / d * off; L.z = P.z + dx / d * off; L.y = P.y; L.ex = P.ex;
  return walkable(P.x, P.z, L.x, L.z, P.y || 0) ? L : P;
}
export function navTarget(e, lane = 0) {
  let t = zoneTarget(e);
  if (lane && t === target(e)) t = laned(e, t, lane);   // (same zone: zoneTarget gave the player's spot itself)
  return steer(e, t.x, t.z, t.ex !== undefined ? t.y : undefined);   // (the player's spot: on his floor)
}
