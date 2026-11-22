// Combat music driver (MUSIC in core/config.js): each frame, counts the soldiers fighting (alerted, alive, within MUSIC.range) and eases
// the intensity toward the fight: up quickly as it starts and grows, down slowly once it calms. audio/audio.js setMusic plays it.
import { S, player, enemies } from '../core/state.js';
import { MUSIC } from '../core/config.js';
import { setMusic } from './audio.js';

let k = 0, nE = 0;   // eased intensity, and the eased count of soldiers fighting (notes leave one by one as the fight thins)
export function updateMusic(dt) {
  let n = 0;
  if (S.state === 'play' || S.state === 'dead') {
    for (const e of enemies) if (e.alive && e.alert && Math.hypot(e.x - player.x, e.z - player.z) < MUSIC.range) n++;
  }
  const want = n ? Math.min(1, MUSIC.base + MUSIC.perSoldier * (n - 1)) : 0;
  k += (want - k) * (1 - Math.exp(-dt / (want > k ? MUSIC.rise : MUSIC.fall)));
  nE += (n - nE) * (1 - Math.exp(-dt / (n > nE ? 0.3 : MUSIC.fall * 0.5)));
  setMusic(k < 0.01 ? 0 : k, Math.max(Math.round(nE), k > 0.05 ? 1 : 0));
}
