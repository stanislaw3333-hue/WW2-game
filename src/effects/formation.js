// Distant formations (the overhead passes are effects/flyover.js): near-black aircraft cross far off, silently and slowly, on every side of
// the map (lanes in core/config.js, measured from the level's flyCenter). FLY_GROUP.count escorted groups (a Ju 52 bomber with a Spitfire either
// side) go round the inner GROUP_LANES, starting on different sides; the singles (FLY_SINGLES) take turns on the OUTER_LANES. A flight never starts on
// a lane another flight is using, nor where one left the sky less than FLY_SPOT.wait s ago, so no two ever meet. During an air raid
// (effects/raid.js) RAID.extraGroups more groups fly the inner ring and the singles come RAID.singleWait x as long apart.
import * as THREE from 'three';
import { DISTANT, GROUP_LANES, OUTER_LANES, FLY_SINGLES, FLY_GROUP, FLY_SPOT, RAID } from '../core/config.js';
import { raidOn } from './raid.js';
import { S } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { scene } from '../render/renderer.js';
import { addCraft } from './aircraft.js';

function makeCraft(kind, back, side) {
  const g = new THREE.Group();
  g.scale.setScalar(DISTANT.scale); g.visible = false; scene.add(g);
  addCraft(kind, g);   // (stuka, bomber, spitfire: effects/aircraft.js)
  return { group: g, back, side };
}

// each flight object: crafts built on the first update. lanes = the ring it flies, next = the lane it tries next, lane = the one in use now
const groupWait = i => 3 + i * 4;
const formations = [
  ...Array.from({ length: FLY_GROUP.count + RAID.extraGroups }, (_, i) => ({ kind: 'group', lanes: GROUP_LANES, next: Math.round(i * GROUP_LANES.length / (FLY_GROUP.count + RAID.extraGroups)), crafts: null, timer: 0, wait: groupWait(i), flight: null, lane: null, minWait: 0, maxWait: 2, raid: i >= FLY_GROUP.count })),
  ...FLY_SINGLES.map((s, i) => ({ ...s, lanes: OUTER_LANES, next: i, crafts: null, timer: 0, wait: s.firstPass, flight: null, lane: null })),
];
let clock = 0;           // s of play: stamps the exits
const exits = [];        // where an aircraft last left the sky: { x, z, t }

function build(f) {
  f.crafts = f.kind === 'group'
    ? [makeCraft('bomber', 0, 0), makeCraft('spitfire', FLY_GROUP.back, -FLY_GROUP.sideOff), makeCraft('spitfire', FLY_GROUP.back, FLY_GROUP.sideOff)]
    : [makeCraft(f.kind, 0, 0)];
}

// starts f on the next lane of its ring that is free (no flight on it, and its start is not where an aircraft just left); false if none is
function startFlight(f) {
  const c = LEVEL.flyCenter || [0, 0], n = f.lanes.length;
  const blocked = p => exits.some(e => clock - e.t < FLY_SPOT.wait && Math.hypot(e.x - (c[0] + p[0]), e.z - (c[1] + p[1])) < FLY_SPOT.radius);
  const busy = lane => formations.some(o => o !== f && o.flight && o.lane === lane);
  for (let k = 0; k < n; k++) {
    const lane = f.lanes[(f.next + k) % n];
    if (busy(lane)) continue;
    let [a, b] = [lane.a, lane.b];
    if (f.kind !== 'group' && Math.random() < 0.5) [a, b] = [b, a];
    if (blocked(a)) [a, b] = [b, a];
    if (blocked(a)) continue;
    f.next = (f.next + k + 1) % n; f.lane = lane;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    f.flight = { t: 0, dur: len / DISTANT.speed, a, b, fx: (b[0] - a[0]) / len, fz: (b[1] - a[1]) / len, len };
    const yaw = Math.atan2(-f.flight.fz, f.flight.fx);   // the model's length runs along +X
    for (const cr of f.crafts) { cr.group.rotation.y = yaw; cr.group.visible = true; }
    place(f, c);
    return true;
  }
  return false;
}

function place(f, c) {
  const fl = f.flight, d = fl.t * DISTANT.speed;
  for (const cr of f.crafts) {
    const px = fl.a[0] + fl.fx * (d - cr.back) - fl.fz * cr.side, pz = fl.a[1] + fl.fz * (d - cr.back) + fl.fx * cr.side;
    cr.group.position.set(c[0] + px, DISTANT.altitude, c[1] + pz);
  }
}

function updateOne(f, dt) {
  const c = LEVEL.flyCenter || [0, 0];
  if (f.flight) {
    f.flight.t += dt;
    if (f.flight.t < f.flight.dur) place(f, c);
    else {
      for (const cr of f.crafts) cr.group.visible = false;
      exits.push({ x: c[0] + f.flight.b[0], z: c[1] + f.flight.b[1], t: clock }); if (exits.length > 8) exits.shift();
      f.flight = null; f.lane = null;
    }
  }
  f.timer += dt;
  if (f.raid && !raidOn()) { if (!f.flight) f.timer = 0; return; }   // (a raid's extra group: only while the raid lasts)
  if (!f.flight && f.timer >= f.wait && startFlight(f)) { f.timer = 0; f.wait = (f.minWait + Math.random() * (f.maxWait - f.minWait)) * (f.kind !== 'group' && raidOn() ? RAID.singleWait : 1); }
}

// called once per frame from effects/flyover.js; the passes run only while the game is being played
export function updateFormations(dt) {
  for (const f of formations) if (!f.crafts) build(f);
  if (S.state !== 'play') return;
  clock += dt;
  for (const f of formations) updateOne(f, dt);
}

// ?test only (window.__g.fly): where each formation is now
export const flyState = () => formations.map(f => ({ kind: f.kind, flying: !!f.flight, lane: f.lane ? f.lanes.indexOf(f.lane) : null, t: f.flight ? +f.flight.t.toFixed(1) : null, pos: f.crafts && f.crafts[0] ? f.crafts[0].group.position.toArray().map(v => Math.round(v)) : null }));
