// ?test only: the whole browser smoke test as one call, so a check costs one tool call and a short JSON result.
// Usage (browser JS tool): `await __g.smoke()`. No screenshot or fronted tab needed: with ?test, frames run on a timer when the
// browser stops requestAnimationFrame (hidden pane, background tab; game.js).
// Returns { ok, checks: {name: [pass, detail]} }. Leaves the game in the 'dead' state; reload the page to play.
import * as THREE from 'three';
import { shootables } from '../core/state.js';
import { rayClear } from '../world/raygrid.js';
import { camera } from '../render/renderer.js';
import { tell } from '../enemies/know.js';
const w8 = ms => new Promise(r => setTimeout(r, ms));
const CHEST = 1.3;   // m above a standing soldier's feet: the middle of his body hit boxes (enemies/soldiers.js)

// the ray grid (world/raygrid.js) gives the same answer as testing every shootable: random lines across the level
function rayCheck(level, n = 300) {
  const B = level.bounds, ray = new THREE.Raycaster(), a = new THREE.Vector3(), d = new THREE.Vector3(), rnd = (lo, hi) => lo + Math.random() * (hi - lo);
  ray.layers.enableAll();
  let bad = 0, t = 0, tl = 0;
  for (let i = 0; i < n; i++) {
    a.set(rnd(B.x0, B.x1), rnd(0.3, 2.5), rnd(B.z0, B.z1)); d.set(rnd(-1, 1), rnd(-0.1, 0.1), rnd(-1, 1)).normalize();
    ray.set(a, d); ray.near = 0.3; ray.far = rnd(5, 120);
    let s = performance.now(); const g = rayClear(ray); t += performance.now() - s;
    s = performance.now(); const l = ray.intersectObjects(shootables, false).length === 0; tl += performance.now() - s;
    if (g !== l) bad++;
  }
  return [bad === 0, `${bad}/${n} differ; ${(t / n).toFixed(3)} ms a ray (testing every shootable: ${(tl / n).toFixed(3)} ms)`];
}

export async function smoke(g) {
  const checks = {}, ok = (name, pass, detail) => { checks[name] = [!!pass, detail]; };
  ok('level', g.level && g.enemies.length === g.level.enemies.filter(d => !d.hidden).length, `${g.level.id}, ${g.enemies.length} soldiers`);
  ok('rays', ...rayCheck(g.level));
  g.start(); g.weapon(1); await w8(700);
  // fire the MP40, then reload
  const mp = g.WEAPONS[1], a0 = mp.ammo;
  g.hold(true); await w8(800); g.hold(false);
  ok('fire', mp.ammo < a0, `${a0} -> ${mp.ammo}`);
  g.reload(); await w8(2800);
  ok('reload', mp.ammo === mp.mag, `${mp.ammo}/${mp.mag}`);
  // kill the first soldier: stand 8 m east of him and aim at his chest from the eye (held still, or he would duck into cover).
  // The pitch is worked out each time: a fixed one missed over the shoulder of a soldier standing at ease (no patrol)
  const e = g.enemies[0];
  e.frozen = true;
  for (let i = 0; i < 3 && e.alive; i++) {
    Object.assign(g.player, { x: e.x + 8, z: e.z });
    g.player.yaw = Math.atan2(-(e.x - g.player.x), -(e.z - g.player.z));
    await w8(150);   // a frame or two: the camera moves to the new spot
    g.player.pitch = Math.atan2((e.y || 0) + CHEST - camera.position.y, Math.hypot(e.x - camera.position.x, e.z - camera.position.z));
    g.hold(true); await w8(900); g.hold(false); await w8(200);
    if (mp.ammo < 5) { g.reload(); await w8(2500); }
  }
  e.frozen = false;
  ok('kill', !e.alive && g.kills >= 1, `alive ${e.alive}, kills ${g.kills}`);
  // navigation: with the player in the spawn zone, an alerted soldier should close in (through the level's links)
  const s = g.enemies.find(o => o.alive && o.alert);
  if (s) {
    Object.assign(g.player, { x: g.level.spawn.x, z: g.level.spawn.z });
    tell(s, g.player.x, g.player.y, g.player.z);   // a squadmate calls out where the player is (out of sight he goes by what he knows: enemies/know.js)
    // distance along the walking route (enemies/path.js), so going round a prop counts as closing in
    const d = () => g.path.routeLength(s.x, s.z, g.player.x, g.player.z, undefined, s.y || 0, g.player.y), d0 = d();
    const reach = s.fightR || s.range || 0;   // within his fighting distance he holds and shoots (enemies/tactics.js): nothing to test
    if (d0 <= reach) ok('nav', true, `n/a: start ${d0.toFixed(1)} m from him, inside his ${reach.toFixed(0)} m fighting range`);
    else {
      let d1 = d0;
      for (let t = 0; t < 10000 && d1 > d0 - 2; t += 250) { await w8(250); d1 = d(); }   // he first notices the player is gone, may sit in cover a while (up to ENEMY_TACTICS.noLosAdvanceT x 2), then follows
      ok('nav', d1 < d0 - 2, `${d0.toFixed(1)} m -> ${d1.toFixed(1)} m (route)`);
    }
  }
  g.hurt(500); await w8(200);
  ok('death', g.state === 'dead', g.state);
  return { ok: Object.values(checks).every(c => c[0]), checks };
}
