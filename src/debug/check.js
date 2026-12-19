// ?test only: the built level checked in the game itself, as text: `__g.check()` -> { ok, issues: [...], checked }.
// What the layout tool's static check (node tools/layout.mjs <id> check) cannot see because it needs the built collision and walk grid:
//   - the player start and every soldier stand clear (collision pushes them less than 0.15 m)
//   - every soldier can walk to the player start (enemies/path.js route), and every patrol point can be reached from its soldier
//   - the smoke test's kill spot (8 m east of the first soldier) is clear and has a clear line to him (debug/smoke.js)
import { enemies } from '../core/state.js';
import { resolve } from '../player/collide.js';
import { routeLength } from '../enemies/path.js';
import { clearLine } from '../enemies/sight.js';
import { LEVEL } from '../levels/index.js';

const f1 = v => Math.round(v * 10) / 10;
const pushed = (x, z, y = 0) => { const p = { x, z, y }; resolve(p); return Math.hypot(p.x - x, p.z - z); };

export function levelCheck() {
  const issues = [], sp = LEVEL.spawn, at = (x, z) => `(${f1(x)}, ${f1(z)})`;
  if (!sp) issues.push('no player start');
  else if (pushed(sp.x, sp.z) > 0.15) issues.push(`player start ${at(sp.x, sp.z)} is inside something (collision pushes it ${f1(pushed(sp.x, sp.z))} m)`);
  LEVEL.enemies.forEach((d, i) => {
    const p = pushed(d.x, d.z, d.y || 0);
    if (p > 0.15 && !d.seat) issues.push(`soldier ${i} at ${at(d.x, d.z)} stands inside something (pushed ${f1(p)} m)`);   // (a flak gun crew sits inside its gun: enemies/flakcrew.js)
    if (sp && !isFinite(routeLength(d.x, d.z, sp.x, sp.z, 200000, d.y || 0, sp.y || 0))) issues.push(`soldier ${i} at ${at(d.x, d.z)} has no walking route to the player start`);
    if (d.patrol) d.patrol.forEach((q, k) => {
      if (k && !isFinite(routeLength(d.x, d.z, q[0], q[1], 200000, d.y || 0, q[2]))) issues.push(`soldier ${i}: patrol point ${k} ${at(q[0], q[1])} cannot be reached`);
    });
  });
  const e = enemies[0];
  if (e) {
    const kx = e.home ? e.home.x + 8 : e.x + 8, kz = e.home ? e.home.z : e.z, ex = kx - 8;
    if (pushed(kx, kz) > 0.15) issues.push(`smoke test kill spot ${at(kx, kz)} (8 m east of soldier 0) is blocked`);
    else if (!clearLine(kx, 1.6, kz, ex, 1.3, kz)) issues.push(`smoke test kill spot ${at(kx, kz)} has no clear shot at soldier 0`);
  }
  return { ok: !issues.length, issues, checked: `${LEVEL.id}: player start, ${LEVEL.enemies.length} soldiers, patrols, smoke kill spot` };
}
