// AI rating: a soldier's skill (1-10) turned into the numbers and behaviours the AI reads from e.sk (ENEMY_SKILL in core/config.js).
// Values between the ratings listed in ENEMY_SKILL.at are blended; behaviours switch on at the ratings in ENEMY_SKILL.from.
import { ENEMY_SKILL as K, ENEMY_WARY as WARY } from '../core/config.js';
import { SOLDIER_TYPES } from './uniforms.js';

const KEYS = Object.keys(K.at).map(Number).sort((a, b) => a - b);
const mix = (a, b, t) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * t) : a + (b - a) * t;

// the rating a spawn gets: its own skill, else its type's, else the default; whole numbers 1..10
export function skillOf(spawnSkill, type) {
  const s = spawnSkill || SOLDIER_TYPES[type]?.skill || K.default;
  return Math.max(1, Math.min(10, Math.round(s)));
}
// the stats for rating s
export function skillStats(s) {
  let i = 0; while (i < KEYS.length - 2 && s > KEYS[i + 1]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = Math.max(0, Math.min(1, (s - a) / (b - a)));
  const A = K.at[a], B = K.at[b], o = { skill: s };
  for (const k in A) o[k] = mix(A[k], B[k], t);
  o.coneCos = Math.cos(o.cone * Math.PI / 360); o.halfCone = o.cone * Math.PI / 360;
  o.wideCos = Math.cos(Math.min(360, o.cone * WARY.cone) * Math.PI / 360);   // on edge (ENEMY_WARY.cone): a wider view cone
  for (const k in K.from) o[k] = s >= K.from[k];
  return o;
}
