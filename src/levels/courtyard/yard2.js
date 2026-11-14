// Enemy yard (west courtyard) and the archway passage: walls, shut west gate, barracks, lamps, cover, props, Panzer I.
import * as THREE from 'three';
import { V3 } from '../../core/util.js';
import { boxes, shootables, lightDefs } from '../../core/state.js';
import PZ1_MODEL from '../../models/pz1.json';
import { scene, mat } from '../../render/renderer.js';
import { M, T } from '../../render/materials.js';
import { addBaked } from '../../render/baked.js';
import { worldUV, addBox, quad, wallQuad, win, addArch, addWallLamp, addLampPost, addGate } from '../../world/geo.js';
import { R, crate, crateX, crateAmmo, sandbagLine } from '../../world/props.js';
import { RADIO } from './data.js';
import { placeTruck } from '../../world/vehicles.js';

export function buildYard2() {
  {
    const g = new THREE.PlaneGeometry(44, 44, 22, 22); g.rotateX(-Math.PI / 2);
    worldUV(g, 4, -46, 0, 2, M.ground.userData.aspect);
    const m = new THREE.Mesh(g, M.ground); m.position.set(-46, 0, 2); scene.add(m); shootables.push(m);
  }
  const cap = (cx, cz, w, d) => addBox(cx, 4.5, cz, w, 0.25, d, M.stoneDark, { solid: false, shoot: false });
  const crateB = (x, y, z, s, rot) => crate(x, y, z, s, rot, M.crateB);   // this yard's crates use the second square crate face
  // passage walls (x -32..-21, opening z 9..12)
  addBox(-26.5, 0, 8.5, 11, 4.5, 1, M.brick, { tile: 3 }); cap(-26.5, 8.5, 11, 1.3);
  addBox(-26.5, 0, 12.5, 11, 4.5, 1, M.brick, { tile: 3 }); cap(-26.5, 12.5, 11, 1.3);
  addWallLamp(-26.5, 3.15, 9.0);
  lightDefs.push({ pos: new V3(-26.5, 3.0, 10.4), col: [1.35, 0.85, 0.38] });
  // courtyard 2 walls: x -62..-32, z -10..20
  addBox(-31.5, 0, -1, 1, 4.5, 18, M.brick, { tile: 3 }); cap(-31.5, -1, 1.3, 18);
  addBox(-31.5, 0, 16.5, 1, 4.5, 7, M.brick, { tile: 3 }); cap(-31.5, 16.5, 1.3, 7);
  addArch(-31.5, 10.5, true);
  // west wall with a big shut gate (z 2..8) set into it, same construction as the manor's south gate
  addBox(-62.5, 0, -4, 1, 4.5, 12, M.brick, { tile: 3 });
  addBox(-62.5, 0, 14, 1, 4.5, 12, M.brick, { tile: 3 });
  addBox(-62.5, 4.3, 5, 1, 0.9, 6, M.brick, { solid: false, tile: 3 });
  addGate(-62.5, 5, false, 6, 4.3);
  cap(-62.5, 5, 1.3, 30);
  addBox(-47, 0, 20.5, 32, 4.5, 1, M.brick, { tile: 3 }); cap(-47, 20.5, 32, 1.3);
  // barracks on the north side
  addBox(-47, 0, -13, 32, 7, 6, M.facade, { tile: 2.8 });
  // low plinth along the barracks front, broken either side of the door
  addBox(-55.45, 0, -9.9, 15.1, 1.0, 0.2, M.stone, { solid: false });
  addBox(-38.55, 0, -9.9, 15.1, 1.0, 0.2, M.stone, { solid: false });
  quad([-63.6, 6.9, -9.3], [-30.4, 6.9, -9.3], [-30.4, 9.8, -13], [-63.6, 9.8, -13], M.roof, { nu: 12, nv: 2, tile: 1.6 });
  // barracks windows are grouped by room: the west room (x -59, -55) is lit on both floors, the rest are dark
  for (const x of [-59, -55, -51, -43, -39, -35]) {
    const lit = x === -59 || x === -55;
    win('S', x, -9.95, 1.3, 4.3, 6.1, lit ? M.winLit : M.winDark);
    win('S', x, -9.95, 1.3, 1.5, 3.4, lit ? M.winLit : M.winDark);
  }
  // the same door as the manor's: 2.85 m tall, top third of the picture cut off, lintel above
  wallQuad('S', -47, -9.94, 1.5, 0.25, 2.85, M.door, { rot: true, vmax: 2 / 3 });
  addBox(-47, 2.85, -9.85, 2.6, 0.3, 0.4, M.stoneDark, { solid: false, shoot: false });
  // one flag above the barracks door (the door would hide flags either side): the red flag with the white disc
  wallQuad('S', -47, -9.93, 0.9, 4.7, 6.1, M.flagDisc, { rot: true });
  addBox(-47, 0, -9.3, 3.2, 0.25, 1.2, M.stone, { solid: false });
  addWallLamp(-45.1, 2.75, -9.93); addWallLamp(-48.9, 2.75, -9.93);
  lightDefs.push({ pos: new V3(-47, 3.0, -8.2), col: [1.5, 0.95, 0.42] });
  for (const [x, z] of [[-39.5, 3], [-55, 12]]) {
    addLampPost(x, z);
    lightDefs.push({ pos: new V3(x, 3.45, z), col: [1.45, 0.92, 0.4] });
  }
  // cover: crates and barrels
  crateB(-36.4, 0, 14.6, 1.4, 0.1); crateB(-36.5, 1.4, 14.5, 0.9, 0.5); crateB(-36.2, 0, 16.2, 1.1, -0.2);
  crateB(-38, 0, -5.5, 1.3, 0.2); crateB(-39.5, 0, -5.9, 1.0); crateB(-38.2, 1.3, -5.6, 0.9, 0.6);
  crateB(-57.5, 0, 15.5, 1.4); crateB(-58.9, 0, 15.2, 1.1, 0.3); crateB(-57.6, 1.4, 15.4, 1.0, 0.4);
  // cover just inside the passage on the right (north) side, between the entrance (x -32, z 10.5) and the soldiers, off their patrol lines
  // cover round the passage exit: mixed crate types, sizes, turns and stacks (the top crates are shifted and turned), spaced so no two overlap
  // right (north) side
  crateX(-33.7, 0, 6.4, 1.3, 0.12); crateX(-33.6, 1.3, 6.5, 0.9, 0.5);
  crateX(-33.9, 0, 4.7, 1.0, -0.2);
  crate(-36.2, 0, 5.3, 1.2, 0.3, M.crateB);
  crateAmmo(-36.6, 0, 7.6, -0.25); crateX(-36.2, 0.9, 7.6, 0.8, 0.6);
  crate(-34.4, 0, 9.1, 1.4, 0.15); crate(-34.5, 1.4, 9.0, 1.0, 0.5, M.crateB);
  crateX(-38.6, 0, 8.6, 1.1, 0.1);
  crate(-40.2, 0, 6.4, 1.0, 0.4);
  crate(-41.6, 0, 7.9, 0.9, -0.3, M.crateB); crateX(-41.5, 0.9, 7.9, 0.7, 0.2);
  // a few more right at the entrance (x -33..-37), in the line between the soldiers and the opening
  // (no crate in front of the opening: the way in stays clear) crateAmmo(-37.0, 0, 3.3, 0.2); crate(-33.8, 0, 3.2, 1.1, 0.3); crateX(-33.8, 1.1, 3.2, 0.8, -0.2);
  // left (south) side of the opening
  crateX(-34.9, 0, 12.9, 1.3, 0.1); crate(-35.1, 1.3, 13.0, 0.9, 0.7);
  crate(-37.8, 0, 12.5, 1.1, -0.25);
  crate(-36.4, 0, 12.2, 0.9, 0.2, M.crateB);
  wallQuad('S', -29, 9.02, 1.3, 1.1, 2.4, M.posterSieg);
  sandbagLine([[-58, 2], [-57, 2], [-59, 3], [-58, 3], [-59, 4], [-59, 5], [-59, 6], [-58, 6], [-58, 7], [-57, 7]]);   // a sandbag arc by the west wall (sketch)   // poster on the passage's north wall (passage walls x -32..-21)
  crateB(RADIO.x, 0, RADIO.z, 1.2, 0.3);   // the radio sits on this one, near the middle of the yard
  // German radio station (the chatter is positioned from RADIO in audio/audio.js): a two-unit set on this crate and a third set on a
  // second crate beside it, the dials facing east (toward the two soldiers listening), and an aerial mast with a cross-bar
  const set = (x, y, z, w, h, d, face, rot) => addBox(x, y, z, d, h, w, [face, M.iron, M.iron, M.iron, M.iron, M.iron], { solid: false, fit: true, rotY: rot });
  set(RADIO.x + 0.05, RADIO.y, RADIO.z, 0.9, 0.55, 0.5, M.radioA, 0.3);
  set(RADIO.x + 0.02, RADIO.y + 0.55, RADIO.z + 0.05, 0.7, 0.36, 0.42, M.radioB, 0.3);
  crate(RADIO.x + 0.15, 0, RADIO.z + 1.25, 1.0, 0.1, M.crateB);
  set(RADIO.x + 0.15, 1.0, RADIO.z + 1.25, 0.75, 0.45, 0.45, M.radioC, 0.1);
  addBox(RADIO.x - 0.35, RADIO.y, RADIO.z - 0.3, 0.05, 2.8, 0.05, M.emetal, { solid: false, shoot: false });
  addBox(RADIO.x - 0.35, RADIO.y + 2.6, RADIO.z - 0.3, 0.03, 0.03, 0.9, M.emetal, { solid: false, shoot: false });
  // Panzer I moved from the manor yard: angled towards the middle of the yard, near the enemies (hull collision, shootable)
  {
    const tx = -51.8, tz = 0.6, ta = Math.atan2(-(5 - tz), -47 - tx) + Math.PI;   // the nose points at the middle of the yard (-47, 5)
    const tank = new THREE.Group(); tank.position.set(tx, 0, tz); tank.rotation.y = ta; scene.add(tank);
    for (const m of addBaked(PZ1_MODEL, tank, { armor: mat(T.gunmetal, { tint: [0.8, 0.82, 0.78] }), tire: M.tire })) shootables.push(m);
    for (const k of [-1.8, 0, 1.8]) boxes.push({ x0: tx + Math.cos(ta) * k - 1.4, x1: tx + Math.cos(ta) * k + 1.4, z0: tz - Math.sin(ta) * k - 1.4, z1: tz - Math.sin(ta) * k + 1.4 });   // hull as three squares along its length
  }
  // canopy truck parked in the enemy yard, against the wall at z 20.5
  placeTruck('canopy', -44, 16.5, 0);
  for (const z of [-6, 2, 9, 17]) wallQuad('E', -69, z, 5, 0, 12 + R() * 4, M.poplar);
  for (const x of [-58, -50, -41, -34]) wallQuad('N', x, 27, 5, 0, 12 + R() * 4, M.poplar);
}
