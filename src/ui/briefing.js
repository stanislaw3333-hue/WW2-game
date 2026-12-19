// The mission briefing: a full-screen picture with the narration track over it. It opens before a mission starts (ui/menu.js
// beginMission), for a level that names one (`briefing` in levels/<id>/data.js, a key of BRIEFINGS here). Any key or click skips it at
// once; the "press any button to continue" line (ui/hud.js) shows only once the narration has finished.
// The picture is shown near its own resolution (a page layer under the HUD canvas, smooth scaling), not through the low-res HUD buffer.
// The mission's own sounds stay silent until the mission starts (audio.js setWorldSound, from game.js).
import { S } from '../core/state.js';
import { LEVEL } from '../levels/index.js';
import { start } from '../session.js';
import krzesinyPicture from '../levels/courtyard/briefing.jpg';   // courtyard-assets/Briefing/Loading screen – Krzesiny briefing@2x.png, 2560 px JPEG
import nightRaid1 from '../audio/clips/night_raid_1.mp3';          // courtyard-assets/Briefing/Night Raid 1.mp3

const BRIEFINGS = { nightRaid: { picture: krzesinyPicture, narration: nightRaid1 } };

let voice = null, layer = null;
// the picture layer: covers the screen (cropped to fill, centred), sits between the game canvas and the HUD canvas
function showLayer(picture) {
  if (!layer) {
    layer = document.createElement('div');
    Object.assign(layer.style, { position: 'absolute', left: 0, top: 0, width: '100vw', height: '100vh', background: '#000 center / cover no-repeat', pointerEvents: 'none' });
    const hudCanvas = document.getElementById('hud');
    hudCanvas.parentNode.insertBefore(layer, hudCanvas);
  }
  layer.style.backgroundImage = `url("${picture}")`;
  layer.style.display = 'block';
}
const hideLayer = () => { if (layer) layer.style.display = 'none'; };

export const hasBriefing = () => !!BRIEFINGS[LEVEL.briefing];
export function openBriefing() {
  const b = BRIEFINGS[LEVEL.briefing];
  S.menu = 'briefing'; S.briefDone = false;
  showLayer(b.picture);
  stopVoice();
  try {
    voice = new window.Audio(b.narration);
    voice.onended = voice.onerror = () => { S.briefDone = true; };   // (a track that cannot play must not hold the screen without its prompt)
    const p = voice.play(); if (p && p.catch) p.catch(() => { S.briefDone = true; });
  } catch { S.briefDone = true; }
}
function stopVoice() { if (voice) { voice.onended = voice.onerror = null; voice.pause(); voice = null; } }
// any key or click: the briefing is over, the mission starts
export function endBriefing() { stopVoice(); hideLayer(); S.menu = 'main'; start(); }
