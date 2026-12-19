// The level data a layout carries (levels/index.js lays it over the level's data.js): player start, enemies with their patrols,
// play bounds, map labels, and indoors / footstep areas for buildings. No three.js.
// Point facing: `rot` is the turn about the vertical (three.js rotation.y): a soldier faces (sin rot, cos rot); the player start
// uses the same facing (its camera yaw is rot + PI). Props turn their model by rot.
import { BUILDINGS, OFFICER_TYPES, SOUND_FOCUS } from './kinds.js';
import { pointInPoly, shapeLine } from './curve.js';
import { FLAK_GUN } from '../../core/config.js';

export function layoutData(layout) {
  const out = {}, shapes = layout.shapes || [], pts = shapes.filter(s => s.type === 'point');
  const sp = pts.find(p => p.kind === 'spawn');
  if (sp) out.spawn = { x: sp.x, z: sp.z, yaw: (sp.rot || 0) + Math.PI };
  if (layout.bounds) out.bounds = layout.bounds;
  const patrols = shapes.filter(s => s.type === 'line' && s.kind === 'patrol' && s.pts.length >= 2);
  // the floor height of storey st at (x, z): st x the storey height of the building there (0 outside one); a point's own y wins
  const houses0 = shapes.filter(s => s.type === 'building' && s.pts.length >= 3);
  const floorY = (x, z, st) => {
    if (!st) return 0;
    const b = houses0.find(b => pointInPoly(x, z, b.pts));
    return b ? st * (b.storeyH ?? (BUILDINGS[b.kind] || BUILDINGS.house).storeyH) : 0;
  };
  // named route lines (the level logic's: a soldier's `route`, the spawn action's route=R): their points with floor heights
  const routes = shapes.filter(s => s.type === 'line' && s.kind === 'route' && s.pts.length >= 1);
  if (routes.length) out.routes = routes.map(r => ({ id: r.id, name: r.name || null, pts: r.pts.map(q => [q[0], q[1], floorY(q[0], q[1], r.storey || 0)]) }));
  const enemies = pts.filter(p => p.kind === 'enemy');
  if (enemies.length || sp) out.enemies = enemies.map(e => {
    // a patrol route whose first point is within 2 m of him: he walks it (his own spot replaces its first point); not with a named route of his own
    const route = e.route ? null : patrols.find(r => Math.hypot(r.pts[0][0] - e.x, r.pts[0][1] - e.z) < 2);
    // upstairs: a soldier on storey n (the editor's Storey menu) stands on that floor; his route's points on the route's storey (else his)
    const y = e.y ?? floorY(e.x, e.z, e.storey || 0), rst = route ? route.storey ?? e.storey ?? 0 : 0;
    const d = { x: e.x, z: e.z, y, yaw: e.rot || 0, patrol: route ? [[e.x, e.z, y], ...route.pts.slice(1).map(q => [q[0], q[1], floorY(q[0], q[1], rst)])] : null, officer: !!(e.officer ?? OFFICER_TYPES.includes(e.soldier)), type: e.soldier || 'infantry' };
    if (e.weapon) d.weapon = e.weapon;
    if (e.grenades != null) d.grenades = e.grenades;   // (0 too: none, whatever his type carries)
    // fixed to a machine gun (the MG point's id or name: enemies/mgman.js postStep): no grenades unless given, and a Luger for when
    // the player gets behind its arc unless he is given another gun
    if (e.mount) { d.mount = e.mount; d.grenades ??= 0; d.weapon ??= 'luger'; }
    if (e.skill) d.skill = e.skill;   // AI rating 1-10; omitted = his type's (enemies/skill.js)
    d.sid = e.id; if (e.name) d.name = e.name;   // the level logic finds him by shape id or name (logic/logic.js)
    // the level logic's: not in the world until shown or spawned; and his way once he is (enemies/soldiers.js startPlan)
    // stay: noises and call-outs only put him on edge, he keeps to his spot until he is alerted himself (enemies/combat.js staysPut); aggressive: rushes the player
    // (enemies/tactics.js, ENEMY_AGGRESSIVE)
    for (const k of ['hidden', 'alerted', 'combat', 'route', 'pace', 'atEnd', 'stick', 'stay', 'aggressive']) if (e[k] !== undefined && e[k] !== false) d[k] = e[k];
    return d;
  });
  // the crew of each firing flak gun (a FLAK_GUN.guns model point with `fire`; world/flakgun.js): one soldier on its seat (enemies/flakcrew.js
  // puts him there from the built gun); found by the logic as <gun id>_crew, or <gun name>_crew
  for (const p of pts) {
    const G = p.kind === 'model' && p.fire && FLAK_GUN.guns[p.model]; if (!G) continue;
    const r = p.rot || 0, [sx, , sz] = G.seat, d = { x: p.x + sx * Math.cos(r) + sz * Math.sin(r), z: p.z - sx * Math.sin(r) + sz * Math.cos(r), y: 0, yaw: r + G.yaw,
      patrol: null, officer: false, type: FLAK_GUN.crew, weapon: FLAK_GUN.weapon, grenades: 0, seat: p.id, sid: p.id + '_crew' };
    if (p.name) d.name = p.name + '_crew';
    (out.enemies ||= []).push(d);
  }
  // the level logic's invisible zones (areas of kind zone: their outline) and markers (spots), each by shape id and name
  const zones = shapes.filter(s => s.type === 'area' && s.kind === 'zone' && s.pts.length >= 3);
  if (zones.length) out.zones = zones.map(s => ({ id: s.id, name: s.name || null, line: shapeLine(s) }));
  // where the background sounds are loudest (sound focus areas: world/update.js), each with its fall-off and its sounds' dB levels
  const foci = shapes.filter(s => s.type === 'area' && s.kind === 'soundFocus' && s.pts.length >= 3);
  if (foci.length) out.soundFoci = foci.map(s => ({ line: shapeLine(s), fade: s.fade ?? SOUND_FOCUS.fade, quiet: s.quiet ?? SOUND_FOCUS.quiet, db: s.db || {} }));
  const markers = pts.filter(p => p.kind === 'marker');
  if (markers.length) out.markers = markers.map(p => ({ id: p.id, name: p.name || null, x: p.x, z: p.z, rot: p.rot || 0, y: p.y ?? floorY(p.x, p.z, p.storey || 0) }));
  // buildings: the siren fades indoors; footsteps on wood upstairs (and on board floors), on stone otherwise (first match wins)
  const houses = shapes.filter(s => s.type === 'building' && s.pts.length >= 3);
  if (houses.length) {
    out.indoors = []; out.footsteps = [];
    for (const b of houses) {
      const P = BUILDINGS[b.kind] || BUILDINGS.house, floor = b.floor ?? P.floor, storeys = b.storeys ?? P.storeys;
      const box = { x0: Math.min(...b.pts.map(p => p[0])), x1: Math.max(...b.pts.map(p => p[0])), z0: Math.min(...b.pts.map(p => p[1])), z1: Math.max(...b.pts.map(p => p[1])) };
      out.indoors.push(box);
      if (storeys > 1) out.footsteps.push({ ...box, minY: 0.1, sound: 'wood' });
      out.footsteps.push({ ...box, sound: floor === 'stone' ? 'concrete' : 'wood' });
    }
  }
  const notes = pts.filter(p => p.kind === 'note' && p.label && p.text);
  if (notes.length) out.mapLabels = notes.map(n => ({ x: n.x, z: n.z, text: n.text }));
  return out;
}
