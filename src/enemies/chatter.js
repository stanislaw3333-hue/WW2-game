// German soldier conversations: two soldiers standing close together who have not spotted the player keep
// talking, one line at a time, for as long as they stay idle. Lines come a few seconds apart. Any soldier
// alerted to combat (or killed) cuts the conversation off. Only soldiers in the same room talk: a wall (anything shootable)
// between their heads keeps them apart, and a pair that loses that clear line (one walked into another room) stops.
import { S, player, enemies } from '../core/state.js';
import { BATTLE_SHOUT as BS, CHATTER_RADIUS } from '../core/config.js';
import { playConvoLine, stopNodes, heardFrom } from '../audio/audio.js';
import { clearLine, voiceThrough } from './sight.js';
import { shoutFrom } from './combat.js';

const PROX = 13;              // metres: soldiers this close count as a group
const BREAK = 26;             // metres: a pair this far apart stops talking
const CHECK_EVERY = 2;        // seconds between looks for a new group
const GAP_MIN = 3.5, GAP_MAX = 6.5;   // seconds of silence between lines
let nextCheck = 6, nextLine = 0, pair = null, turn = 0, live = [];

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const sameRoom = (a, b) => clearLine(a.x, a.eye || (a.y || 0) + 1.6, a.z, b.x, b.eye || (b.y || 0) + 1.6, b.z);   // head to head, no wall between

// called from combat as soon as any soldier is alerted
// talking with a comrade just now (enemies/hearing.js: he hears less)
export const chatting = e => !!pair && pair.includes(e);
export function stopConversation() {
  stopNodes(live);
  live = [];
  pair = null;
}

// the idle pair nearest the player (their middle) within earshot: one pair talks at a time, so it is the one he could hear (the first
// pair in the level's list, out of earshot, used to keep the talk to itself and the ones round the player stayed silent)
function nearestPair(idle) {
  const near = idle.filter(e => Math.hypot(e.x - player.x, e.z - player.z) < CHATTER_RADIUS + PROX), c = [];
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    const a = near[i], b = near[j];
    if (dist(a, b) < PROX) c.push([Math.hypot((a.x + b.x) / 2 - player.x, (a.z + b.z) / 2 - player.z), a, b]);
  }
  c.sort((p, q) => p[0] - q[0]);
  for (const [, a, b] of c) if (sameRoom(a, b)) return [a, b];
  return null;
}

export function updateChatter() {
  if (S.state !== 'play') { stopConversation(); return; }
  updateBattleShouts();
  const idle = enemies.filter(e => e.alive && !e.alert && !e.wary);   // (on edge: no chatting)
  if (pair && !(pair.every(e => idle.includes(e)) && dist(pair[0], pair[1]) < BREAK)) stopConversation();
  if (!pair) {
    if (S.time < nextCheck) return;
    nextCheck = S.time + CHECK_EVERY;
    pair = nearestPair(idle);
    if (!pair) return;
    turn = 0; nextLine = S.time + 0.5;
  }
  if (S.time < nextLine) return;
  const best = nearestPair(idle);   // between lines: the pair nearest the player now takes over (he walked on to another group)
  if (!best) { stopConversation(); return; }   // one has walked out of the room
  if (!best.every(e => pair.includes(e))) { pair = best; turn = 0; }
  const speaker = pair[turn % 2];
  turn++;
  const line = heardFrom(speaker, () => playConvoLine(Math.hypot(speaker.x - player.x, speaker.z - player.z)), voiceThrough(speaker));   // (muffled through a wall, more through a floor)
  nextLine = S.time + (line ? line.length : 0) + GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN);
  if (line) { live.push(line.node); if (live.length > 6) live.shift(); }
}

// battle shouts (BATTLE_SHOUT): soldiers in combat or alerted (on edge, or turned to a noise) with comrades round them call to each other
// now and then. A group in combat calls about every BS.every s whatever its rating. An alerted group BS.alerted x as often at average
// rating 1, less often the higher its rating (straight down to none), and stays quiet from BS.quietFrom up. Each soldier keeps his own
// clock, the gap x the group's size apart on average, so a group as a whole calls at that rate whatever its size. Heard as any callout
// (combat.js shoutFrom: earshot, shared cooldown)
const inCombat = e => e.alive && e.alert, alerted = e => e.alive && !e.alert && (e.wary || e.awareT > 0);
function updateBattleShouts() {
  for (const e of enemies) {
    const busy = inCombat(e) ? inCombat : alerted(e) ? alerted : null;
    if (!busy || Math.hypot(e.x - player.x, e.z - player.z) > BS.hear) { e.battleT = undefined; continue; }
    const group = enemies.filter(o => busy(o) && Math.hypot(o.x - e.x, o.z - e.z) < BS.near);
    if (group.length < 2) { e.battleT = undefined; continue; }
    const avg = group.reduce((t, o) => t + (o.sk?.skill ?? 5), 0) / group.length;
    const rate = busy === inCombat ? 1 : BS.alerted * Math.max(0, (BS.quietFrom - avg) / (BS.quietFrom - 1));   // (alerted: 1 at rating 1 .. 0)
    if (rate <= 0) { e.battleT = undefined; continue; }
    const gap = () => BS.every * group.length / rate * (0.5 + Math.random());
    if (e.battleT === undefined) { e.battleT = S.time + gap(); continue; }
    if (S.time < e.battleT) continue;
    e.battleT = S.time + gap();
    if (!e.voice) shoutFrom(e, 'battle');
  }
}
