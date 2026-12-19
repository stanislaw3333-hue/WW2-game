// the footstep surface at a spot ('dirt' | 'wood' | 'concrete'): the first of the level's `footsteps` entries that matches (an area,
// with an optional minY), default concrete. Used by the player's steps (player/update.js) and the soldiers' (enemies/gait.js).
import { inArea } from '../core/util.js';
import { LEVEL } from '../levels/index.js';

export function surfaceAt(x, y, z) {
  const e = (LEVEL.footsteps || []).find(f => (f.minY === undefined || y >= f.minY) && inArea(f, x, z));
  return e ? e.sound : 'concrete';
}
