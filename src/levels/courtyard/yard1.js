// Manor yard (east courtyard): manor, stable, west wall + tower, south wall + gate, fountain, props, ammo crates.
import * as THREE from 'three';
import { V3 } from '../../core/util.js';
import { shootables, lightDefs, boxes, circles } from '../../core/state.js';
import { placeTruck, placeProp } from '../../world/vehicles.js';
import { scene, mat } from '../../render/renderer.js';
import { M, T } from '../../render/materials.js';
import { worldUV, addBox, addCyl, quad, tri, wallQuad, win, addArch, addWallLamp, addLampPost, addGate } from '../../world/geo.js';
import { R, crate, crateLong, sandbagLine } from '../../world/props.js';
import { placeTree } from '../../world/tree.js';

export function buildYard1() {
  // ground
  {
    const g = new THREE.PlaneGeometry(48, 48, 24, 24); g.rotateX(-Math.PI / 2);
    worldUV(g, 4, 0, 0, 0, M.ground.userData.aspect);
    const m = new THREE.Mesh(g, M.ground); scene.add(m); shootables.push(m);
  }
  // --- north manor
  // the west part (x -20..2) is hollow: the house in layout.json (x -20..2, front wall z -20.4) is the inside, so this is only the look of the front (a 0.4 m slab)
  // (no collision, not shootable: the house's own walls stop bullets); the east part stays solid. The door at x 0 lines up with the house's doorway.
  // with a hole for the door (x +-0.75, up to 2.85): the real door is the layout's door s8 at z -20.4 (F opens it)
  for (const [cx, w, y0, h] of [[-10.375, 19.25, 0, 9], [1.375, 1.25, 0, 9], [0, 1.5, 2.85, 6.15]]) addBox(cx, y0, -20.2, w, h, 0.4, M.facade, { tile: 2.8, solid: false, shoot: false });
  addBox(11, 0, -23, 18, 9, 6, M.facade, { tile: 2.8 });
  // low plinth along the manor front, broken either side of the door so it does not hide the bottom of the door
  addBox(-10.45, 0, -19.9, 19.1, 1.0, 0.2, M.stone, { solid: false });
  addBox(10.45, 0, -19.9, 19.1, 1.0, 0.2, M.stone, { solid: false });
  addBox(0, 6.1, -19.92, 40, 0.3, 0.16, M.stoneDark, { solid: false, shoot: false });
  quad([-20.6, 8.9, -19.3], [20.6, 8.9, -19.3], [20.6, 12.2, -23], [-20.6, 12.2, -23], M.roof, { nu: 16, nv: 2, tile: 1.6 });
  for (const cx of [-13, 9]) addBox(cx, 10, -21.6, 1.1, 3.2, 1.1, M.stone, { solid: false, shoot: false });
  // windows. Hollow west part: only where the house s32 behind it has its windows, 1.1 wide, over the house's 0.9 x 1.5 panes:
  // ground floor 1.0-2.5 m (s46-s51, sill 0.9, lit; the plinth hides the bottom 1 m), upstairs 4.3-5.8 m (c9-c13, sill 1.3, x -18
  // and -15 lit). Solid east part: two rows (the upper at the same height), the ground-right room lit; the ground window beside the
  // door (x 4) is left out for the flag. The stone band runs above the upper row (6.1 m)
  for (const x of [-18, -15, -12, -9, -3.5]) {
    win('S', x, -19.95, 1.1, 1.0, 2.5, M.winLit);
    win('S', x, -19.95, 1.1, 4.3, 5.8, x === -18 || x === -15 ? M.winLit : M.winDark);
  }
  for (const x of [4, 8, 12, 16]) {   // (the back, z -26, facing the meadow: the same two rows, dark)
    win('N', x, -26.05, 1.1, 4.3, 5.8, M.winDark); win('N', x, -26.05, 1.1, 1.6, 3.3, M.winDark);
    win('S', x, -19.95, 1.1, 4.3, 5.8, M.winDark);
    if (x !== 4) win('S', x, -19.95, 1.1, 1.6, 3.3, (x === 8 || x === 12) ? M.winLit : M.winDark);
  }
  // flags hang either side of the entrance (the west one clear of the x -3.5 window)
  for (const x of [-2.45, 2.45]) wallQuad('S', x, -19.93, 0.9, 1.1, 3.2, M.flagBanner, { rot: true });
  addBox(0, 0, -19.3, 3.2, 0.25, 1.2, M.stone, { solid: false });
  addBox(0, 2.85, -19.85, 2.6, 0.3, 0.4, M.stoneDark, { solid: false, shoot: false });   // lintel over the shortened door
  addWallLamp(-1.9, 2.75, -19.93); addWallLamp(1.9, 2.75, -19.93);
  lightDefs.push({ pos: new V3(0, 3.0, -18.2), col: [1.5, 0.95, 0.42] });

  // --- east stable, with a cobbled passage straight through it (z PZ0..PZ1) from the west gate to the east approach (east.js).
  // Locked stall doors line the passage; the west gate's south leaf stands ajar into the yard, wide enough to slip through.
  const PZ0 = -14.7, PZ1 = -11.3, PH = 3.4;
  addBox(23, 0, (-20 + PZ0) / 2, 6, 5.5, PZ0 + 20, M.facade, { tile: 2.1 });
  addBox(23, 0, (PZ1 + 12) / 2, 6, 5.5, 12 - PZ1, M.facade, { tile: 2.1 });
  addBox(23, PH, (PZ0 + PZ1) / 2, 6, 5.5 - PH, PZ1 - PZ0, M.facade, { tile: 2.1, solid: false });
  quad([19.6, 0.008, PZ1], [26.4, 0.008, PZ1], [26.4, 0.008, PZ0], [19.6, 0.008, PZ0], M.cobble, { nu: 7, nv: 4, tile: 2.5, shoot: true });
  quad([20, PH - 0.01, PZ0], [26, PH - 0.01, PZ0], [26, PH - 0.01, PZ1], [20, PH - 0.01, PZ1], M.planks, { nu: 6, nv: 3, tile: 1.6 });
  for (const x of [21.5, 24.4]) { wallQuad('S', x, PZ0 + 0.01, 1.3, 0, 2.3, M.stallDoor); wallQuad('N', x, PZ1 - 0.01, 1.3, 0, 2.3, M.stallDoor); }
  addBox(26.1, PH - 0.3, (PZ0 + PZ1) / 2, 0.3, 0.3, PZ1 - PZ0 + 0.6, M.planks, { solid: false, shoot: false });   // east lintel
  quad([19.4, 5.4, -20], [19.4, 5.4, 12.5], [23, 8, 12.5], [23, 8, -20], M.roof, { nu: 12, nv: 2, tile: 1.6 });
  tri([20, 5.5, 12.01], [26, 5.5, 12.01], [23, 8, 12.01], M.planks);
  // the east slope and the north gable, seen from the east approach
  quad([23, 8, -20], [23, 8, 12.5], [26.6, 5.4, 12.5], [26.6, 5.4, -20], M.roof, { nu: 12, nv: 2, tile: 1.6 });
  tri([26, 5.5, -20.01], [20, 5.5, -20.01], [23, 8, -20.01], M.planks);
  addGate(19.95, 3, false, 3.4, 3.3, 0.12);
  for (const z of [-13, 3]) addBox(19.9, 3.3, z, 0.25, 0.3, 3.8, M.planks, { solid: false, shoot: false });
  {
    const leafW = (PZ1 - PZ0) / 2, leaf = (g, solid) => {
      addBox(0, 0, 0, 0.12, 3.3, leafW, M.gateWood, { parent: g, solid, tile: 1.6, wood: true });
      for (const y of [0.4, 2.5]) addBox(0, y, 0, 0.2, 0.3, leafW, M.gateBars, { parent: g, solid: false, shoot: false, tile: 0.9, seg: 0.9 });
    };
    const shut = new THREE.Group(); shut.position.set(19.95, 0, PZ0 + leafW / 2); scene.add(shut); leaf(shut, false);
    boxes.push({ x0: 19.89, x1: 20.01, z0: PZ0, z1: PZ0 + leafW });
    // the ajar leaf hangs on the south jamb and is swung a rad out into the yard (its free end toward -x, -z)
    const a = 0.8, dx = -Math.sin(a), dz = -Math.cos(a), open = new THREE.Group();
    open.position.set(19.95 + dx * leafW / 2, 0, PZ1 + dz * leafW / 2); open.rotation.y = a; scene.add(open); leaf(open, false);
    for (let t = 0.15; t < leafW; t += 0.3) circles.push({ cx: 19.95 + dx * t, cz: PZ1 + dz * t, r: 0.09 });
  }
  addWallLamp(19.93, 3.15, -5, -Math.PI / 2);
  lightDefs.push({ pos: new V3(18.6, 3.2, -5), col: [1.35, 0.85, 0.38] });
  addBox(20.5, 0, 16, 1, 4.5, 8, M.brick, { tile: 3 });
  addBox(20.5, 4.5, 16, 1.3, 0.25, 8, M.stoneDark, { solid: false, shoot: false });

  // --- west wall (with archway at z 9..12) + tower
  addBox(-20.5, 0, -5.5, 1, 4.5, 29, M.brick, { tile: 3 });
  addBox(-20.5, 0, 12.75, 1, 4.5, 1.5, M.brick, { tile: 3 });
  addArch(-20.5, 10.5, true);
  addBox(-20.5, 4.5, -3.25, 1.3, 0.25, 33.5, M.stoneDark, { solid: false, shoot: false });
  addBox(-20, 0, 17, 7, 11, 7, M.facade, { tile: 2.1 });
  addBox(-20, 11, 17, 7.6, 0.4, 7.6, M.stoneDark, { solid: false, shoot: false });
  { const c = new THREE.Mesh(new THREE.ConeGeometry(5.6, 4, 4, 1), M.roof); c.rotation.y = Math.PI / 4; c.position.set(-20, 13.4, 17); scene.add(c); }
  wallQuad('E', -16.45, 17, 1.2, 0, 2.5, M.door, { rot: true });
  win('E', -16.45, 17, 0.9, 6.5, 8, M.winLit);
  win('N', -19, 13.45, 0.9, 6.5, 8, M.winDark);

  // --- south wall + gate
  addBox(-10.5, 0, 20.5, 12.2, 4.5, 1, M.brick, { tile: 3 });
  addBox(12.5, 0, 20.5, 16.6, 4.5, 1, M.brick, { tile: 3 });
  addBox(-10.5, 4.5, 20.5, 12.2, 0.25, 1.3, M.stoneDark, { solid: false, shoot: false });
  addBox(12.5, 4.5, 20.5, 16.6, 0.25, 1.3, M.stoneDark, { solid: false, shoot: false });
  for (const x of [-3.7, 3.7]) { addBox(x, 0, 20.5, 1.4, 5.4, 1.4, M.brick, { tile: 3 }); addBox(x, 5.4, 20.5, 1.7, 0.3, 1.7, M.stoneDark, { solid: false, shoot: false }); }
  addBox(0, 4.3, 20.5, 6, 0.9, 1.0, M.brick, { solid: false, tile: 3 });
  wallQuad('S', -11, 21.03, 7, 0, 2.4, M.ivy);   // a sparse patch of ivy growing up from the foot of the outside of the south wall
  addGate(0, 20.6, true, 6, 4.3);

  // --- distant poplars beyond the walls
  for (const [x, z] of [[-27, -12], [-28.5, -3], [-26.5, 3], [-27, 17]]) wallQuad('E', x, z, 5, 0, 13 + R() * 3, M.poplar);
  for (const [x, z] of [[-12, 27], [-5, 29], [7, 27.5], [15, 28], [22, 26.5]]) wallQuad('N', x, z, 5, 0, 12 + R() * 4, M.poplar);

  // --- fountain
  const fz = -3;
  addCyl(0, 0, fz, 3, 0.75, M.stone, { open: true, us: 8, vs: 0.4, cr: 3.05 });
  { const m = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.55, 0.75, 8, 1, true), mat(T.stone, { side: THREE.BackSide })); m.position.set(0, 0.375, fz); scene.add(m); }
  { const g = new THREE.RingGeometry(2.55, 3, 8, 1); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, M.stoneDark); m.position.set(0, 0.75, fz); scene.add(m); shootables.push(m); }
  // water: planar UVs from the x/z position, so the texture runs flat across the surface with no radial seam
  { const g = new THREE.CircleGeometry(2.55, 8); g.rotateX(-Math.PI / 2); const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 2.04 + 0.5, p.getZ(i) / 2.04 + 0.5); const m = new THREE.Mesh(g, M.water); m.position.set(0, 0.5, fz); scene.add(m); shootables.push(m); }
  addCyl(0, 0, fz, 0.45, 1.9, M.stone, { solid: false, us: 2 });
  addCyl(0, 1.9, fz, 0.35, 0.45, M.stoneDark, { solid: false, rTop: 1.2, us: 3 });
  addCyl(0, 2.35, fz, 0.2, 0.5, M.stone, { solid: false, rTop: 0.12 });

  // --- lamp posts
  for (const [x, z] of [[-13, 9], [8.5, 5]]) {   // (-13, 9) was standing in line with the manor door
    addLampPost(x, z);
    lightDefs.push({ pos: new V3(x, 3.45, z), col: [1.45, 0.92, 0.4] });
  }

  // --- trees
  for (const [x, z] of [[-11, -11], [12, -11.5]]) placeTree(x, z, { bed: true });   // world/tree.js (TREE in core/config.js)

  // --- crates
  crate(-17.8, 0, 6, 1.4); crate(-17.9, 1.4, 6.1, 1.0, 0.3); crate(-18, 0, 7.7, 1.2, 0.15); crate(-16.3, 0, 6.6, 1.0, -0.2);
  crateLong(-14.6, 0, 12.8, 0.05); crate(-14.9, 0.9, 12.8, 0.9, 0.5); crate(-12.9, 0, 12.9, 1.0);   // the eagle crates are the long kind, like the wide one by the tower
  crateLong(4.3, 0, -17.6); crate(6.1, 0, -18, 1.3, 0.2, M.crateB); crate(4.4, 0.9, -17.6, 1.0, 0.4, M.crateB);
  crate(-5.5, 0, 17.8, 1.1, 0.25);
  addBox(-8, 0, 15.5, 2.0, 0.9, 1.0, M.crateWide, { fit: true, wood: true });   // long wide crate
  // --- 'Halt! Sicherheitskontrolle' sign on the wall just south of the archway into the second courtyard (the picture is turned upright in the file)
  wallQuad('E', -19.98, 7.8, 0.5, 1.1, 2.1, M.signHalt);
  // --- Polish truck, parked against the stable's west wall (long axis along Z)
  placeTruck('polish', 17.3, -8, Math.PI / 2);
  // --- the Triumph motorcycle parked beside the manor entrance
  placeProp('bike', -5.4, -18.3, 0.5);
  // --- sandbag walls (sketch): an L in front of the manor's west wing, and a U inside the south gate
  sandbagLine([[-8, -17], [-8, -16], [-8, -15], [-8, -14], [-7, -14], [-7, -13], [-6, -13], [-6, -12], [-5, -12], [-4, -12], [-3, -12], [-2, -12]]);
  sandbagLine([[-5, 13], [-5, 14], [-5, 15], [-4, 15], [-3, 15], [-3, 16], [-2, 16], [-1, 16], [0, 16], [1, 16], [2, 16], [2, 15], [3, 15], [4, 15], [4, 14], [4, 13]]);
}
