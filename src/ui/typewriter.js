// The mission's location line, typed letter by letter on the top right of the screen to the sound of a typewriter (TYPEWRITER in
// core/config.js; the level's `location` in levels/<id>/data.js, \n = a new line). session.js starts it with every mission start,
// game.js ticks it while playing (a pause holds it), ui/hud.js draws it.
import { TYPEWRITER as T } from '../core/config.js';
import { LEVEL } from '../levels/index.js';
import { SFX } from '../audio/audio.js';

let tw = null;   // { text, n (letters typed), t (s since it started, negative while waiting), next (t of the next letter), doneT (s since it was finished) }

export function startTypewriter() {
  tw = LEVEL.location ? { text: LEVEL.location, n: 0, t: -T.delay, next: 0, doneT: 0 } : null;
}
export function stopTypewriter() { tw = null; }   // a saved game loaded (save.js restore): no location line
export function tickTypewriter(dt) {
  if (!tw) return;
  tw.t += dt;
  while (tw.n < tw.text.length && tw.t >= tw.next) {
    const ch = tw.text[tw.n++];
    if (ch !== '\n') SFX.typeKey();
    tw.next += T.step * (1 + (Math.random() * 2 - 1) * T.jitter) + (ch === '\n' ? T.lineWait : 0);
  }
  if (tw.n >= tw.text.length) { tw.doneT += dt; if (tw.doneT > T.hold + T.fade) tw = null; }
}
// what to draw now: { lines (every line of the whole text, to place the block), typed (the part typed so far), alpha } or null
export function typewriterView() {
  if (!tw || tw.n <= 0) return null;
  return { full: tw.text.split('\n'), typed: tw.text.slice(0, tw.n).split('\n'), alpha: tw.doneT > T.hold ? Math.max(0, 1 - (tw.doneT - T.hold) / T.fade) : 1 };
}
