// The level data a layout carries (levels/index.js lays it over the level's data.js): player start, enemies with their patrols,
// play bounds, map labels, and indoors / footstep areas for buildings. No three.js.
// Point facing: `rot` is the turn about the vertical (three.js rotation.y): a soldier faces (sin rot, cos rot); the player start
// uses the same facing (its camera yaw is rot + PI). Props turn their model by rot.
import { BUILDINGS } from './kinds.js';

export function layoutData(layout) {
  const out = {}, shapes = layout.shapes || [], pts = shapes.filter(s => s.type === 'point');
  const sp = pts.find(p => p.kind === 'spawn');
  if (sp) out.spawn = { x: sp.x, z: sp.z, yaw: (sp.rot || 0) + Math.PI };
  if (layout.bounds) out.bounds = layout.bounds;
  const patrols = shapes.filter(s => s.type === 'line' && s.kind === 'patrol' && s.pts.length >= 2);
  const enemies = pts.filter(p => p.kind === 'enemy');
  if (enemies.length || sp) out.enemies = enemies.map(e => {
    // a patrol route whose first point is within 2 m of him: he walks it (his own spot replaces its first point)
    const route = patrols.find(r => Math.hypot(r.pts[0][0] - e.x, r.pts[0][1] - e.z) < 2);
    const d = { x: e.x, z: e.z, yaw: e.rot || 0, patrol: route ? [[e.x, e.z], ...route.pts.slice(1)] : null, officer: !!e.officer, type: e.soldier || 'infantry' };
    if (e.weapon) d.weapon = e.weapon;
    if (e.grenades) d.grenades = e.grenades;
    if (e.skill) d.skill = e.skill;   // AI rating 1-10; omitted = his type's (enemies/skill.js)
    return d;
  });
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
