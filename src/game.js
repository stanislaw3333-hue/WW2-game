// Courtyard 1944: entry point. Imports every system (module order sets up the scene), then runs the frame loop.
import { TEST, lerp } from './core/util.js';
import { S, player, keys, enemies } from './core/state.js';
import { renderer, scene, gunScene, camera, gunCam, resize, warmGPU } from './render/renderer.js';
import './render/materials.js';
import './world/level.js';
import './player/input.js';
import { update } from './player/update.js';
import { updatePickups } from './player/pickup.js';
import { updateDoors } from './world/doors.js';
import { updateWorld } from './world/update.js';
import { drawHUD } from './ui/hud.js';
import { tickTypewriter } from './ui/typewriter.js';
import { updateObjectives, objectives, popup, completeObjective, failObjective, updateObjective } from './objectives.js';
import { updateLogic, updateFade, logicDebug, runRuleNow } from './logic/logic.js';
import { updateItems, hushItems } from './logic/items.js';
import { updateInteract } from './player/interact.js';
import { updateMG } from './player/mg.js';
import { start, restartLevel, testSpawn } from './session.js';
import { hurtPlayer } from './enemies/combat.js';
import { tryReload } from './player/shooting.js';
import { WEAPONS, gun, applyLoadout } from './weapons/guns.js';
import { setListener, setWorldSound, setMenuMusic } from './audio/audio.js';
import { renderDesk } from './ui/desk.js';
import { LEVEL, loadLevel } from './levels/index.js';
import { warmTextures, texturesLoaded } from './render/tex.js';
import { cullFrame, cullStats } from './world/cull.js';
import { warmRayGrid } from './world/raygrid.js';
import { mounts } from './world/mg.js';
const TC = LEVEL.titleCam;
// every module has run (level built, soldiers spawned, guns made): load the pictures they use now; anything else loads when first drawn
warmTextures(scene); warmTextures(gunScene);
texturesLoaded().then(warmGPU);   // then everything goes to the GPU behind the title screen, so no place stalls the first time it is seen
warmRayGrid();   // the shootables' ray grid and triangle trees (world/raygrid.js)

addEventListener('resize', resize); resize();

let last = performance.now(), lastFrameAt = performance.now();
const perf = { cpu: [], render: [], play: [], world: [], cull: [], over: [] };   // ?test: recent frame, main-render and per-phase times (ms) for __g.perf()
const lap = TEST ? (k, t) => { const n = performance.now(); perf[k].push(n - t); if (perf[k].length > 120) perf[k].shift(); return n; } : () => 0;   // ?test: one phase's time since t
let aiHud = null;   // ?aihud: the AI debug overlay drawn over the HUD (debug/aihud.js, set below)
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now; lastFrameAt = performance.now();   // never backwards (__g.step runs the clock ahead)
  const t0 = TEST ? performance.now() : 0;
  const cur = S.state === 'play' ? 'none' : '';   // no cursor over the game while playing, even without the pointer lock (session.js)
  if (document.body.style.cursor !== cur) document.body.style.cursor = cur;
  let tp = t0;
  if (S.state === 'play') { update(dt); updatePickups(dt); updateDoors(dt); updateInteract(); updateMG(dt); updateItems(dt); tickTypewriter(dt); updateLogic(dt); updateObjectives(dt); updateFade(dt); }
  else if (S.state === 'end') { S.time += dt; S.deadT += dt; updateFade(dt); }   // mission over (logic/logic.js): the screen waits for a click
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
  if (S.state !== 'play') hushItems();   // (a bomb's ticking is silent while paused)
  tp = lap('play', tp);
  if (S.state !== 'pause') updateWorld(dt);
  tp = lap('world', tp);
  setListener(camera);
  setWorldSound(S.state !== 'title');   // the mission's ambience is silent on the title screens and the briefing
  setMenuMusic(S.state === 'title' && S.menu !== 'briefing');
  if (S.messageT > 0 && S.state === 'play') S.messageT -= dt;
  if (S.debugCam) S.debugCam(camera);
  camera.updateProjectionMatrix();
  cullFrame(scene, camera);   // fogged scenery past the fog is not drawn (world/cull.js)
  lap('cull', tp);
  renderer.info.reset();
  renderer.clear();
  const r0 = TEST ? performance.now() : 0;
  if (S.state !== 'title') renderer.render(scene, camera);
  else if (S.menu !== 'briefing') renderDesk(dt);   // the title screens show the main menu's desk (ui/desk.js); the briefing covers the screen
  const r1 = lap('render', r0);
  if (S.state !== 'title' && S.state !== 'dead' && S.state !== 'end' && S.state !== 'edit' && !S.hideGunT) { renderer.clearDepth(); renderer.render(gunScene, gunCam); }
  drawHUD();
  if (aiHud && S.aiHud) aiHud();
  lap('over', r1);   // the gun view and the HUD
  if (TEST) { perf.cpu.push(performance.now() - t0); if (perf.cpu.length > 120) perf.cpu.shift(); }
}
function loop(now) { frame(now); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
// ?test: a hidden browser pane or background tab stops requestAnimationFrame; then frames run on a timer instead, so timed checks
// (__g.smoke) work without fronting the tab or taking a screenshot. __g.step(n) runs n frames at once.
if (TEST) setInterval(() => { if (performance.now() - lastFrameAt > 100) frame(performance.now()); }, 16);
const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? +b[b.length >> 1].toFixed(2) : 0; };

// test hook for automated checks (only with ?test in the URL)
if (TEST) window.__g = {
  scene, gunScene,
  player, gun, keys, start, restart: restartLevel, enemies, WEAPONS, mounts, fire: () => { S.firePressed = true; }, hold: v => { S.fireHeld = v; }, setAds: v => { S.adsHeld = v; },
  reload: tryReload, hideGun: v => { S.hideGunT = v; }, weapon: i => { const w = WEAPONS[i]; if (w && !w.owned) Object.assign(w, { owned: true, ammo: w.mag, reserve: w.max }); S.wantW = i; }, hurt: hurtPlayer, get state() { return S.state; }, get kills() { return S.kills; },
  level: LEVEL, loadLevel, objectives, popup, completeObjective, failObjective, updateObjective,
  logic: logicDebug, rule: runRuleNow,   // level logic: where it stands; run a rule's actions now (logic/logic.js)
  step: (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) frame(last + dt * 1000); return S.state; },
  // one call for performance numbers: frame CPU and main render (ms, median of the last 2 s), the frame's phases (play: player, soldiers, items, logic; world: updateWorld; cull; render; gun view + HUD), draw calls and triangles of the last frame, culling, memory
  perf: () => ({ cpuMs: median(perf.cpu), renderMs: median(perf.render), phaseMs: { play: median(perf.play), world: median(perf.world), cull: median(perf.cull), render: median(perf.render), gunHud: median(perf.over) }, calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
    ...cullStats(), textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null }),
};
if (TEST) import('./debug/smoke.js').then(m => { window.__g.smoke = () => m.smoke(window.__g); });
if (TEST) import('./debug/handtune.js');   // hand tuning mode: press H in the game (see the file header)
if (TEST) import('./enemies/rig.js').then(m => { window.__g.rig = m; });   // rig functions for debugging poses
if (TEST) import('./enemies/gait.js').then(m => { window.__g.gait = m; });   // planted-feet steps: resetGait / tickGait on any { x, z, yaw, aim, kneelV }
if (TEST) import('./enemies/poses.js').then(m => { window.__g.poses = m; });   // GAIT, EASE, STANCES, ANIMS, pose modifiers: edits to these objects show at once (tuning)
if (TEST) import('./debug/posetune.js').then(m => { window.__g.pose = m.poseApi; window.__g.lineup = m.lineupApi; window.__g.act = m.actApi; });   // enemy pose editor: press N (see the file header)
if (TEST) Promise.all([import('./enemies/cover.js'), import('./enemies/sight.js'), import('./enemies/combat.js'), import('./effects/grenade.js'), import('./enemies/skill.js'), import('./enemies/know.js'), import('./enemies/hearing.js')]).then(([c, s, k, n, r, kn, h]) => { window.__g.ai = { ...c, ...s, ...r, ...kn, earMask: h.earMask, hitEnemy: k.hitEnemy, alertEnemy: k.alertEnemy, huntPlayer: k.huntPlayer, launchGrenadeAt: n.launchGrenadeAt, liveGrenades: n.liveGrenades }; });   // cover search, sight, AI rating (skillStats), knowledge (target, tell), hearing (earMask), alerts, hits and grenades for debugging tactics
if (TEST) Promise.all([import('./player/collide.js'), import('./core/state.js'), import('./enemies/death.js'), import('./enemies/poses.js'), import('./enemies/grenadier.js')]).then(([c, s, d, p, n]) => { window.__g.col = { resolve: c.resolve, boxes: s.boxes, circles: s.circles, segs: s.segs, blockGrid: s.blockGrid, surfaces: s.surfaces, S: s.S, interactables: s.interactables, items: s.items }; window.__g.death = { ...d, poses: p }; window.__g.nade = n; });   // collision push-outs, and deaths
if (TEST) Promise.all([import('./effects/formation.js'), import('./effects/flyover.js'), import('./effects/raid.js'), import('./effects/shootdown.js')]).then(([m, o, r, d]) => { window.__g.fly = m.flyState; window.__g.over = o.overState; window.__g.raid = r.raidState; window.__g.shot = d.shootdownState; });   // distant aircraft lane state, overhead plane state, air raid, shoot-down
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
// ?at=x,z,yaw[,y] (the level editor's Play here): the run starts at once from there, paused (click to play); ?god: godmode on;
// ?passive: passive soldiers (they never notice the player, S.passive); ?raygun: the dev ray gun
if (new URLSearchParams(location.search).has('god')) S.god = true;
if (new URLSearchParams(location.search).has('passive')) S.passive = true;   // ?passive: soldiers never notice the player
// ?raygun: the dev ray gun (WEAPON_DEFS 'raygun') carried and in hand; the loadout is given again, as the first run starts without a reset
if (new URLSearchParams(location.search).has('raygun')) { S.raygun = true; applyLoadout(LEVEL.loadout || null); }
if (testSpawn && S.state === 'title') { start(); Object.assign(player, { x: testSpawn.x, z: testSpawn.z, y: testSpawn.y, vy: 0, yaw: testSpawn.yaw, pitch: 0 }); S.state = 'pause'; }
// ?edit: the in-game edit mode for layout levels (F2): fly about, place / move / turn / delete props and models, saved to layout.json
if (new URLSearchParams(location.search).has('edit')) import('./debug/edit.js').then(m => { if (window.__g) window.__g.edit = m.editApi; });
if (TEST) import('./debug/check.js').then(m => { window.__g.check = m.levelCheck; });   // the built level as text: soldiers and start clear, routes, smoke kill spot (debug/check.js)
if (TEST) import('./enemies/path.js').then(m => { window.__g.path = m.pathDebug; });   // pathfinding grid and routes (findPath, gridClear, routeLength)
if (TEST) import('./debug/thumbs.js').then(m => { window.__g.thumb = m.thumb; window.__g.thumbs = m.thumbs; });   // built-in prop pictures for the level editor (debug/thumbs.js)
if (TEST) import('./debug/topdown.js').then(m => { window.__g.topdown = m.topdown; });   // top-down level map with metre grid
if (TEST) import('./effects/flak.js').then(m => { window.__g.flak = m.testBurst; });   // fire a flak burst from site i
// ?aihud: over each soldier near the player, his state, notice meter and earshot (debug/aihud.js; the level editor's AI info box)
// (?aihud=off: there but hidden at the start; P in play shows / hides it)
const aiHudFlag = new URLSearchParams(location.search).get('aihud');
if (TEST && aiHudFlag !== null) { S.aiHud = aiHudFlag !== 'off'; import('./debug/aihud.js').then(m => { aiHud = m.drawAiHud; }); }
if (TEST) import('./logic/items.js').then(m => { window.__g.useItem = m.useItem; });
if (TEST) import('./world/raygrid.js').then(m => { window.__g.sound = (ax, ay, az, bx, by, bz) => { const log = []; return { open: m.soundOpen(ax, ay, az, bx, by, bz, 0.3, log), log }; }; });   // what a sound line goes through (world/raygrid.js soundOpen)   // use a level item now (__g.col.items), as F would: plant a bomb, take, switch
if (TEST) import('./world/flakgun.js').then(m => { window.__g.flakGuns = m.flakGuns; window.__g.flakHeard = m.flakHeard; });   // the placed Flak guns; how loud one is heard where the player stands
if (TEST) import('./save.js').then(m => { window.__g.save = m.saveGame; window.__g.lastSave = m.lastSave; window.__g.checkpoint = m.checkpoint; });   // save to slot i (dying loads the level's latest)
