// ?aihud (?test only; the level editor's "AI info" box): over every living soldier within AI_HUD.range m of the player, drawn on the HUD
// each frame (game.js) while S.aiHud is on (P in play toggles it; ?aihud=off starts it hidden), fading out with distance:
//   line 1: his state, idle / alerted (on edge, or turned to a noise) / COMBAT (fighting), his AI level lv1..lv10 and how far off he is, m;
//   line 2: his earshot now (enemies/hearing.js earMult, HEARING), m: walk / run / gun = how far off he hears the player walk / sprint / fire a rifle, then
//     x<share> when the loud things round him (HEARING_MASK: a firing flak gun, a radio, talking) cut his hearing to that share;
//   the bar: his notice meter (enemies/sight.js noticeStep, ENEMY_NOTICE), filling while he sees the player; full (red): noticed.
import { S, player, enemies } from '../core/state.js';
import { HEARING as H, AI_HUD as A } from '../core/config.js';
import { LOW_H, V3 } from '../core/util.js';
import { camera, hud } from '../render/renderer.js';
import { earMult, earMask } from '../enemies/hearing.js';

const p = new V3();
export function drawAiHud() {
  if (S.state !== 'play' && S.state !== 'dead') return;
  const W = S.lowW, Hh = LOW_H, f = A.font;
  hud.save();
  hud.font = f + 'px monospace'; hud.textBaseline = 'top';
  for (const e of enemies) {
    const d = Math.hypot(e.x - player.x, e.z - player.z);
    if (!e.alive || d > A.range) continue;
    p.set(e.x, (e.y || 0) + A.over, e.z).project(camera);
    if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;   // (behind the view or off it)
    hud.globalAlpha = d <= A.fade ? 1 : Math.max(A.minAlpha, 1 - (d - A.fade) / (A.range - A.fade) * (1 - A.minAlpha));
    const x = Math.round((p.x + 1) / 2 * W - A.w / 2), y = Math.round((1 - p.y) / 2 * Hh) - f * 2 - 5;
    const ear = earMult(e), mask = earMask(e);
    const state = e.alert ? 'COMBAT' : e.wary || e.awareT > 0 ? 'alerted' : 'idle';
    const col = e.alert ? A.cols.combat : state === 'alerted' ? A.cols.alerted : A.cols.idle;
    const lines = [`${state} lv${e.sk?.skill ?? e.skill ?? '?'} ${d.toFixed(0)}m`,
      `walk${(H.walk * ear).toFixed(0)} run${(H.sprint * ear).toFixed(0)} gun${(H.rifle * ear).toFixed(0)}${mask < 0.99 ? ' x' + mask.toFixed(1) : ''}`];
    hud.fillStyle = 'rgba(0,0,0,0.5)'; hud.fillRect(x - 1, y - 1, A.w + 2, f * 2 + 5);
    lines.forEach((l, i) => { hud.fillStyle = i ? A.cols.ear : col; hud.fillText(l, x, y + i * f); });
    // the notice meter: empty .. full (he notices the player); a soldier in combat's is full
    const k = e.alert ? 1 : Math.max(0, Math.min(1, e.noticeK || 0)), by = y + f * 2 + 1;
    hud.fillStyle = '#000'; hud.fillRect(x, by, A.w, 2);
    hud.fillStyle = k >= 1 ? A.cols.combat : A.cols.notice; hud.fillRect(x, by, Math.round(A.w * k), 2);
  }
  hud.restore();
}
