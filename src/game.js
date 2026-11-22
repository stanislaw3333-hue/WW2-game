// Courtyard 1944: entry point. Imports every system (module order sets up the scene), then runs the frame loop.
import { TEST, lerp } from './core/util.js';
import { S, player, keys, enemies } from './core/state.js';
import { renderer, scene, gunScene, camera, gunCam, resize } from './render/renderer.js';
import './render/materials.js';
import './world/level.js';
import './player/input.js';
import { update } from './player/update.js';
import { updatePickups } from './player/pickup.js';
import { updateWorld } from './world/update.js';
import { drawHUD } from './ui/hud.js';
import { start } from './session.js';
import { hurtPlayer } from './enemies/combat.js';
import { tryReload } from './player/shooting.js';
import { WEAPONS, gun } from './weapons/guns.js';
import { setListener } from './audio/audio.js';
import { LEVEL, loadLevel } from './levels/index.js';
const TC = LEVEL.titleCam;

addEventListener('resize', resize); resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (S.state === 'play') { update(dt); updatePickups(dt); }
  else if (S.state === 'edit') S.editFrame(dt);   // in-game edit mode (?edit, F2: debug/edit.js)
  else if (S.state === 'title') {
    S.time += dt;
    const a = S.time * 0.09 + 1.2;
    camera.position.set(TC.center[0] + Math.sin(a) * TC.radius, TC.height + Math.sin(S.time * 0.2) * 0.6, TC.center[1] + Math.cos(a) * TC.radius);
    camera.lookAt(...TC.look); camera.fov = 62;
  }
  else if (S.state === 'dead') {
    S.time += dt; S.deadT += dt;
    const k = 1 - Math.exp(-dt * 4);
    camera.position.y = lerp(camera.position.y, player.y + 0.32, k); camera.rotation.z = lerp(camera.rotation.z, 0.55, k); camera.rotation.x = lerp(camera.rotation.x, 0.15, k);
  }
  if (S.state !== 'pause') updateWorld(dt);
  setListener(camera);
  if (S.messageT > 0 && S.state === 'play') S.messageT -= dt;
  if (S.debugCam) S.debugCam(camera);
  camera.updateProjectionMatrix();
  renderer.clear();
  renderer.render(scene, camera);
  if (S.state !== 'title' && S.state !== 'dead' && S.state !== 'edit' && !S.hideGunT) { renderer.clearDepth(); renderer.render(gunScene, gunCam); }
  drawHUD();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hook for automated checks (only with ?test in the URL)
if (TEST) window.__g = {
  scene, gunScene,
  player, gun, keys, start, enemies, WEAPONS, fire: () => { S.firePressed = true; }, hold: v => { S.fireHeld = v; }, setAds: v => { S.adsHeld = v; },
  reload: tryReload, hideGun: v => { S.hideGunT = v; }, weapon: i => { S.wantW = i; }, hurt: hurtPlayer, get state() { return S.state; }, get kills() { return S.kills; },
  level: LEVEL, loadLevel,
};
if (TEST) import('./debug/smoke.js').then(m => { window.__g.smoke = () => m.smoke(window.__g); });
if (TEST) import('./debug/handtune.js');   // hand tuning mode: press H in the game (see the file header)
if (TEST) import('./enemies/rig.js').then(m => { window.__g.rig = m; });   // rig functions for debugging poses
if (TEST) import('./enemies/gait.js').then(m => { window.__g.gait = m; });   // planted-feet steps: resetGait / tickGait on any { x, z, yaw, aim, kneelV }
if (TEST) import('./debug/posetune.js').then(m => { window.__g.pose = m.poseApi; window.__g.lineup = m.lineupApi; window.__g.act = m.actApi; });   // enemy pose editor: press N (see the file header)
if (TEST) Promise.all([import('./enemies/cover.js'), import('./enemies/sight.js'), import('./enemies/combat.js'), import('./effects/grenade.js'), import('./enemies/skill.js')]).then(([c, s, k, n, r]) => { window.__g.ai = { ...c, ...s, ...r, hitEnemy: k.hitEnemy, launchGrenadeAt: n.launchGrenadeAt, liveGrenades: n.liveGrenades }; });   // cover search, sight, AI rating (skillStats), hits and grenades for debugging tactics
if (TEST) Promise.all([import('./player/collide.js'), import('./core/state.js'), import('./enemies/death.js'), import('./enemies/poses.js'), import('./enemies/grenadier.js')]).then(([c, s, d, p, n]) => { window.__g.col = { resolve: c.resolve, boxes: s.boxes, circles: s.circles, segs: s.segs, blockGrid: s.blockGrid, surfaces: s.surfaces, S: s.S }; window.__g.death = { ...d, poses: p }; window.__g.nade = n; });   // collision push-outs, and deaths
if (TEST) Promise.all([import('./effects/formation.js'), import('./effects/flyover.js')]).then(([m, o]) => { window.__g.fly = m.flyState; window.__g.over = o.overState; });   // distant aircraft lane state, overhead plane state
// ?live: reload when the dev server has rebuilt the game (the level editor's Save rebuilds it: docs/level-editor.md). A game in
// progress comes back paused at the same spot and view (click to carry on), so a change can be seen from where it was made.
if (new URLSearchParams(location.search).has('live')) {
  let keep = null;
  try { keep = JSON.parse(window.sessionStorage.getItem('liveSpot')); window.sessionStorage.removeItem('liveSpot'); } catch { /* none kept */ }
  if (keep) { start(); Object.assign(player, keep); S.state = 'pause'; }
  let n = null;
  setInterval(() => fetch('/api/build').then(r => r.json()).then(b => {
    if (n !== null && b.n !== n && b.ok && S.state !== 'edit') {   // (edit mode changes the world itself: no reload)
      if (S.state !== 'title') try { window.sessionStorage.setItem('liveSpot', JSON.stringify({ x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch })); } catch { /* reload at the start */ }
      S.leaving = true; location.reload();   // (no "Leave site?" from player/input.js)
    }
    n = b.n;
  }).catch(() => {}), 1000);
}
// ?edit: the in-game edit mode for layout levels (F2): fly about, place / move / turn / delete props and models, saved to layout.json
if (new URLSearchParams(location.search).has('edit')) import('./debug/edit.js').then(m => { if (window.__g) window.__g.edit = m.editApi; });
if (TEST) import('./enemies/path.js').then(m => { window.__g.path = m.pathDebug; });   // pathfinding grid and routes (findPath, gridClear, routeLength)
if (TEST) import('./debug/topdown.js').then(m => { window.__g.topdown = m.topdown; });   // top-down level map with metre grid
if (TEST) import('./effects/flak.js').then(m => { window.__g.flak = m.testBurst; });   // fire a flak burst from site i
