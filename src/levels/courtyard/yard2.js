// Enemy yard (west courtyard) and the archway passage: walls, west gateway, barracks, lamps, cover, props, Panzer I.
import * as THREE from 'three';
import { V3 } from '../../core/util.js';
import { boxes, circles, shootables, lightDefs, gates } from '../../core/state.js';
import PZ1_MODEL from '../../models/pz1.json';
import { scene, mat } from '../../render/renderer.js';
import { M, T } from '../../render/materials.js';
import { addBaked } from '../../render/baked.js';
import { worldUV, addBox, quad, wallQuad, win, addArch, addWallLamp, addLampPost, addGate } from '../../world/geo.js';
import { R, crate, crateX, crateAmmo } from '../../world/props.js';
import { RADIO, gates as GATES } from './data.js';
import { capture, takeOut, putBack } from '../../world/swap.js';
import { placeTruck } from '../../world/vehicles.js';

// the west gate standing open: each 3 m leaf hangs on its jamb (z 2 and z 8) at the wall's inner face, swung a rad past square into
// the courtyard. Circles along it stop bodies
function openLeaves() {
  const W = 3, H = 4.3, T = 0.3, a = 1.75, hx = -62 + T / 2;
  for (const [hz, side] of [[2, 1], [8, -1]]) {
    const dx = Math.sin(a), dz = side * Math.cos(a), g = new THREE.Group();
    g.position.set(hx + dx * W / 2, 0, hz + dz * W / 2); g.rotation.y = Math.atan2(dx, dz); scene.add(g);
    addBox(0, 0, 0, T, H, W, M.gateWood, { parent: g, solid: false, tile: 1.6, wood: true });
    for (const y of [0.45, 1.95, 3.45]) addBox(0, y, 0, T + 0.1, 0.3, W, M.gateBars, { parent: g, solid: false, shoot: false, tile: 0.9, seg: 0.9 });
    for (let t = 0.15; t < W; t += 0.3) circles.push({ cx: hx + dx * t, cz: hz + dz * t, r: T / 2 });
  }
}

export function buildYard2() {
  // paving, ending at the west wall's outer face (x -63): past the gate there is no floor here (the user lays their own in the layout)
  {
    const g = new THREE.PlaneGeometry(39, 44, 20, 22); g.rotateX(-Math.PI / 2);
    worldUV(g, 4, -43.5, 0, 2, M.ground.userData.aspect);
    const m = new THREE.Mesh(g, M.ground); m.position.set(-43.5, 0, 2); scene.add(m); shootables.push(m);
  }
  const cap = (cx, cz, w, d) => addBox(cx, 4.5, cz, w, 0.25, d, M.stoneDark, { solid: false, shoot: false });
  const crateB = (x, y, z, s, rot) => crate(x, y, z, s, rot, M.crateB);   // this yard's crates use the second square crate face
  // passage walls (x -32..-21, opening z 9..12)
  addBox(-26.5, 0, 8.5, 11, 4.5, 1, M.brick, { tile: 3 }); cap(-26.5, 8.5, 11, 1.3);
  addBox(-26.5, 0, 12.5, 11, 4.5, 1, M.brick, { tile: 3 }); cap(-26.5, 12.5, 11, 1.3);
  addWallLamp(-26.5, 3.15, 9.0);
  lightDefs.push({ pos: new V3(-26.5, 3.0, 10.4), col: [1.35, 0.85, 0.38] });
  // courtyard 2 walls: x -62..-32, z -10..20
  // (the east and west walls start at z -9.1, the front of the barracks facade: further north they stood inside the barracks house)
  addBox(-31.5, 0, -0.55, 1, 4.5, 17.1, M.brick, { tile: 3 }); cap(-31.5, -0.55, 1.3, 17.1);
  addBox(-31.5, 0, 16.5, 1, 4.5, 7, M.brick, { tile: 3 }); cap(-31.5, 16.5, 1.3, 7);
  addArch(-31.5, 10.5, true);
  // west wall with a big gate (z 2..8) set into it, same construction as the manor's south gate. Both ways are built: shut, and its
  // two leaves swung into the courtyard; the level logic's open / close westGate swaps them (gates; how it starts: data.js gates)
  addBox(-62.5, 0, -3.55, 1, 4.5, 11.1, M.brick, { tile: 3 });
  addBox(-62.5, 0, 14, 1, 4.5, 12, M.brick, { tile: 3 });
  addBox(-62.5, 4.3, 5, 1, 0.9, 6, M.brick, { solid: false, tile: 3 });
  {
    const shut = capture(() => addGate(-62.5, 5, false, 6, 4.3)), open = capture(openLeaves);
    const g = { name: 'westGate', x: -62.5, z: 5, open: true, set(o) { this.open = o; if (o) { takeOut(shut); putBack(open); } else { takeOut(open); putBack(shut); } } };
    g.set(GATES.find(x => x.name === g.name).open); gates.push(g);
  }
  cap(-62.5, 5.45, 1.3, 29.1);
  addBox(-47, 0, 20.5, 32, 4.5, 1, M.brick, { tile: 3 }); cap(-47, 20.5, 32, 1.3);
  // barracks on the north side: hollow, as the north manor in yard1.js. The house s79 in layout.json (x -63.5..-30.5, z -20..-9.5, flat
  // roof at 6 m) is the inside; this is only the look of its front: a 0.4 m slab over the house's front wall (its wall face hidden in it),
  // as wide as the house (x -63.7..-30.3), with a hole for the house's door s80 (x -47.5, 1.5 wide, 2.2 high; F opens it). No collision,
  // not shootable: the house's own walls stop bodies and bullets
  for (const [cx, w, y0, h] of [[-55.975, 15.45, 0, 7], [-38.525, 16.45, 0, 7], [-47.5, 1.5, 2.2, 4.8]]) addBox(cx, y0, -9.3, w, h, 0.4, M.facade, { tile: 2.8, solid: false, shoot: false });
  addBox(-47.5, 2.2, -9.0, 2.1, 0.25, 0.25, M.stoneDark, { solid: false, shoot: false });   // lintel over the door
  // low plinth along the barracks front, broken either side of the door
  addBox(-55.975, 0, -9.0, 15.45, 1.0, 0.2, M.stone, { solid: false });
  addBox(-38.525, 0, -9.0, 16.45, 1.0, 0.2, M.stone, { solid: false });
  quad([-63.8, 6.9, -9.1], [-30.2, 6.9, -9.1], [-30.2, 9.8, -13], [-63.8, 9.8, -13], M.roof, { nu: 12, nv: 2, tile: 1.6 });
  // the roof's back: from the ridge (z -13, 9.8 m) down over the house's flat roof to just past its back wall (z -20, 6 m), so it is a
  // whole roof seen from the meadow behind; and the gable ends closing both sides from the eaves up to the ridge
  quad([-30.2, 6.0, -20.4], [-63.8, 6.0, -20.4], [-63.8, 9.8, -13], [-30.2, 9.8, -13], M.roof, { nu: 12, nv: 3, tile: 1.6 });
  quad([-63.8, 6.0, -20.4], [-63.8, 6.0, -9.1], [-63.8, 6.9, -9.1], [-63.8, 9.8, -13], M.facade, { tile: 2.8 });
  quad([-30.2, 6.0, -9.1], [-30.2, 6.0, -20.4], [-30.2, 9.8, -13], [-30.2, 6.9, -9.1], M.facade, { tile: 2.8 });
  // barracks windows: only where the house s79 behind it has its windows, 1.1 wide, over the house's 0.9 x 1.5 panes (sill 0.9 above
  // each floor): ground floor 1.0-2.5 m (s81-s86, not lit; the plinth hides the bottom 1 m), upstairs 3.9-5.4 m (c3-c8: x -59.5, -56
  // and -39 lit)
  for (const x of [-59.5, -56, -52, -43, -39, -34.5]) {
    win('S', x, -9.05, 1.1, 1.0, 2.5, M.winDark);
    win('S', x, -9.05, 1.1, 3.9, 5.4, x === -59.5 || x === -56 || x === -39 ? M.winLit : M.winDark);
  }
  // one flag above the barracks door (the door would hide flags either side): the red flag with the white disc
  wallQuad('S', -47.5, -9.03, 0.9, 4.7, 6.1, M.flagDisc, { rot: true });
  addBox(-47.5, 0, -8.5, 3.2, 0.25, 1.2, M.stone, { solid: false });   // the step
  addWallLamp(-45.6, 2.75, -9.03); addWallLamp(-49.4, 2.75, -9.03);
  lightDefs.push({ pos: new V3(-47.5, 3.0, -7.6), col: [1.5, 0.95, 0.42] });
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
  crateB(RADIO.x, 0, RADIO.z, 1.2, 0.3);   // the radio sits on this one, near the middle of the yard
  // German radio station (the chatter is positioned from RADIO in audio/audio.js): two sets stacked on this crate and a third on a second
  // crate beside it, the dials facing east (toward the two soldiers listening), and an aerial mast with a cross-bar. The sets are the imported
  // radio_tornister models, placed in layout.json (courtyard layout points: radio1 here, s45 in the manor); radio_tornister_destroyed is the wrecked one
  crate(RADIO.x + 0.15, 0, RADIO.z + 1.25, 1.0, 0.1, M.crateB);
  addBox(RADIO.x - 0.35, RADIO.y, RADIO.z - 0.3, 0.05, 2.8, 0.05, M.emetal, { solid: false, shoot: false });
  addBox(RADIO.x - 0.35, RADIO.y + 2.6, RADIO.z - 0.3, 0.03, 0.03, 0.9, M.emetal, { solid: false, shoot: false });
  // Panzer I moved from the manor yard: angled towards the middle of the yard, near the enemies (hull collision, shootable)
  {
    const tx = -51.8, tz = 0.6, ta = Math.atan2(-(5 - tz), -47 - tx) + Math.PI;   // the nose points at the middle of the yard (-47, 5)
    const tank = new THREE.Group(); tank.position.set(tx, 0, tz); tank.rotation.y = ta; scene.add(tank);
    for (const m of addBaked(PZ1_MODEL, tank, { armor: mat(T.gunmetal, { tint: [0.8, 0.82, 0.78] }), tire: M.tire })) shootables.push(m);
    // hull as three squares along its length, each as high as the tank at its middle (a ray down onto the model), so grenades fly over
    // it and can land on the deck or turret instead of hitting a wall that goes up forever
    tank.updateMatrixWorld(true);
    const top = new THREE.Box3().setFromObject(tank).max.y, ray = new THREE.Raycaster(); ray.layers.enableAll();
    for (const k of [-1.8, 0, 1.8]) {
      const cx = tx + Math.cos(ta) * k, cz = tz - Math.sin(ta) * k;
      ray.set(new V3(cx, top + 1, cz), new V3(0, -1, 0));
      const hit = ray.intersectObject(tank, true)[0];
      boxes.push({ x0: cx - 1.4, x1: cx + 1.4, z0: cz - 1.4, z1: cz + 1.4, y1: hit ? hit.point.y : top });
    }
  }
  // canopy truck parked in the enemy yard, against the wall at z 20.5
  placeTruck('canopy', -44, 16.5, 0);
  for (const x of [-58, -50, -41, -34]) wallQuad('N', x, 27, 5, 0, 12 + R() * 4, M.poplar);
}
