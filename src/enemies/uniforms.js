// Soldier types and how each uniform sheet is laid onto the body. Data only, no imports.
// A level spawn names its type (levels/<id>/data.js: `type: 'infantry'`); enemies/rig.js maps the sheet with LAYOUTS.
//
// SOLDIER_TYPES: name -> { sheet (T key, from packtex.js), tint ([r, g, b] multiplier), layout (key of LAYOUTS),
//   skill (AI rating 1-10, ENEMY_SKILL in core/config.js; a spawn's own `skill` wins),
//   weapons (guns this type may carry: 'k98', 'mp40', 'luger', 'stg44' (a spawn may also name 'mg42' / 'mg34'); [] = none assigned yet; a spawn without its own weapon gets the first),
//   weaponMix (optional: chance of each of `weapons` for a spawn without its own weapon, instead of always the first), kit (belt pouches, shovel and bayonet shown),
//   hat ('helmet' = steel helmet, 'cap' = officer's peaked cap, 'none' = bare head), capModel ('cap' = the peaked cap, 'cap2' = the old-style cap, tools/bake_cap2.py; default 'cap'),
//   capTint (optional cap colour multiplier; default none),
//   helmetSteel (optional [r, g, b] tint: the helmet is the gunmetal-black steel picture times this, instead of the grey helmet picture),
//   helmetUv (optional [x0, x1, y0, y1] in sheet pixels: the steel helmet is painted from that patch of the type's own sheet instead of the grey helmet picture),
//   decals (optional { L, R, mirrorR }: the emblem on each side of his steel helmet, keys of DECALS.cells; L = his left; mirrorR flips the right one
//     so both face forward; shown whenever he wears the helmet. None on the camouflage covers: a cover hides them),
//   armbandSheet (optional T key: every other soldier of the types that have one, in spawn order and the first included, wears
//     this sheet instead: the same uniform with the armband on his left upper sleeve),
//   altHat (optional 'helmet' | 'cap' | 'none': every other soldier of the types that have one, counted the same way, wears this
//     instead of hat), helmetTint (optional [r, g, b]: the grey helmet picture times this, e.g. the Luftwaffe's blue-grey) }.
//   Every soldier gets one of the baked faces at random (top in shadow). KIT_TINT colours the belt kit (leather).
export const KIT_TINT = [0.62, 0.56, 0.5];
const PANZER_SMOCK = [600, 860, 560, 800];   // a plain stretch of camouflage on the Panzergrenadier sheet's tunic front
const CAMO_COVER = [660, 1000, 20, 140];     // a plain stretch of camouflage on the camo sheets (the smock skirt, back)
// helmet emblems (DECALS.cells): army eagle left, national colours right; SS party shield left, SS runes right; Luftwaffe eagle both sides
const HEER = { L: 'heerEagle', R: 'heerFlag' }, SS = { L: 'ssParty', R: 'ssRunes' }, LUFTWAFFE = { L: 'lwEagle', R: 'lwEagle', mirrorR: true };
// DECALS: the helmet emblems (enemies/rig.js decalGeo). atlas: cells across and down in src/pack/soldier_decals.png (128 px each,
//   tools/bake_soldiers.ps1); cells: name -> [column, row]. Each picture covers a square of size metres on the side of the helmet,
//   centred at height y and forwardness z (body space, rest pose), on the helmet's own triangles that face that side (normal x past
//   facing), lifted off the steel by out metres (outward along x). The emblem fills about the middle half of its square.
export const DECALS = {
  atlas: [4, 2], cells: { heerEagle: [0, 0], heerFlag: [1, 0], ssParty: [2, 0], ssRunes: [3, 0], lwEagle: [0, 1] },
  size: 0.078, y: 1.708, z: 0.045, facing: 0.3, out: 0.0015,   // emblems about 4 cm tall, as the real ones
};
// grenades: how many a soldier of the type carries unless his spawn gives a number (a layout point's grenades, 0 too; enemies/grenadier.js)
export const SOLDIER_TYPES = {
  infantry:             { name: 'Infantry',                   skill: 3, grenades: 0, sheet: 'sheetInfantry',        tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['k98', 'mp40'], kit: true,  hat: 'helmet', decals: HEER },
  infantryNoKit:        { name: 'Infantry (no kit)',          skill: 3, grenades: 0, sheet: 'sheetInfantry',        tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['k98', 'mp40'], kit: false, hat: 'helmet', decals: HEER },
  // infantry officer: the Infantry uniform without the belt kit, the officer's peaked cap, the MP40
  infantryOfficer:      { name: 'Infantry Officer',           skill: 4, grenades: 1, sheet: 'sheetInfantry',        tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['mp40'],        kit: false, hat: 'cap', capModel: 'cap2', capTint: [1.12, 1.12, 1.12], decals: HEER },
  // Panzergrenadiers: some carry the StG 44 (weaponMix: a spawn without its own weapon picks at random)
  panzergrenadier:      { name: 'Panzergrenadier',            skill: 6, grenades: 2, sheet: 'sheetPanzergrenadier', tint: [0.9, 0.9, 0.9],  layout: 'panzergrenadier', weapons: ['k98', 'stg44', 'mp40'], weaponMix: [0.5, 0.35, 0.15], kit: true,  hat: 'helmet', helmetUv: PANZER_SMOCK },
  panzergrenadierNoKit: { name: 'Panzergrenadier (no kit)',   skill: 6, grenades: 1, sheet: 'sheetPanzergrenadier', tint: [0.9, 0.9, 0.9],  layout: 'panzergrenadier', weapons: ['k98', 'stg44', 'mp40'], weaponMix: [0.5, 0.35, 0.15], kit: false, hat: 'helmet', helmetUv: PANZER_SMOCK },
  // the SS and the Knight's Cross holders carry the StG 44
  ssOfficer:            { name: 'SS Officer',                 skill: 9, grenades: 2, sheet: 'sheetSSOfficer',        tint: [0.9, 0.9, 0.9],  layout: 'officer',   weapons: ['stg44', 'luger'], kit: false, hat: 'cap', decals: SS, armbandSheet: 'sheetSSOfficerArmband' },
  // SS soldier with a steel helmet instead of the cap: metallic black (the gunmetal gradient, lightened by helmetSteel)
  ssHelmet:             { name: 'SS (helmet)',                skill: 8, grenades: 2, sheet: 'sheetSSOfficer',        tint: [0.9, 0.9, 0.9],  layout: 'officer',   weapons: ['stg44', 'mp40'], kit: false, hat: 'helmet', helmetSteel: [0.92, 0.92, 0.92], decals: SS, armbandSheet: 'sheetSSOfficerArmband' },
  luftwaffeOfficer:     { name: 'Luftwaffe Officer',          skill: 6, grenades: 2, sheet: 'sheetLuftwaffeOfficer', tint: [0.9, 0.9, 0.9],  layout: 'luftwaffe', weapons: ['luger'], kit: false, hat: 'cap', decals: LUFTWAFFE },
  colonel:              { name: 'Colonel',                    skill: 6, grenades: 1, sheet: 'sheetColonel',          tint: [0.9, 0.9, 0.9],  layout: 'colonel',   weapons: ['luger'], kit: false, hat: 'cap', decals: HEER },
  // camouflage smock over field-grey trousers and the infantry's jackboots (two colourings of the same sheet layout), with and
  // without the belt kit; helmet in a camouflage cover
  camoInfantry:         { name: 'Camo Infantry',              skill: 6, grenades: 3, sheet: 'sheetCamo',             tint: [0.9, 0.9, 0.9],  layout: 'camo',      weapons: ['k98', 'mp40'], kit: true, hat: 'helmet', helmetUv: CAMO_COVER },
  camoInfantry2:        { name: 'Camo Infantry 2',            skill: 6, grenades: 3, sheet: 'sheetCamo2',            tint: [0.9, 0.9, 0.9],  layout: 'camo',      weapons: ['k98', 'mp40'], kit: true, hat: 'helmet', helmetUv: CAMO_COVER },
  camoInfantryNoKit:    { name: 'Camo Infantry (no kit)',     skill: 6, grenades: 2, sheet: 'sheetCamo',             tint: [0.9, 0.9, 0.9],  layout: 'camo',      weapons: ['k98', 'mp40'], kit: false, hat: 'helmet', helmetUv: CAMO_COVER },
  camoInfantry2NoKit:   { name: 'Camo Infantry 2 (no kit)',   skill: 6, grenades: 2, sheet: 'sheetCamo2',            tint: [0.9, 0.9, 0.9],  layout: 'camo',      weapons: ['k98', 'mp40'], kit: false, hat: 'helmet', helmetUv: CAMO_COVER },
  // black-uniformed officer with the Knight's Cross at the collar
  knightsCross:         { name: "Knight's Cross Holder",      skill: 10, grenades: 4, sheet: 'sheetKnightsCross',     tint: [0.9, 0.9, 0.9],  layout: 'knightsCross', weapons: ['stg44', 'luger'], kit: false, hat: 'cap' },
  // Luftwaffe pilot in his flying jacket; every other one wears a blue-grey steel helmet (with the Luftwaffe eagle)
  pilot:                { name: 'Pilot',                      skill: 2, grenades: 0, sheet: 'sheetPilot',            tint: [0.9, 0.9, 0.9],  layout: 'pilot',     weapons: ['luger'], kit: false, hat: 'none', altHat: 'helmet', helmetTint: [0.5, 0.56, 0.7], decals: LUFTWAFFE },
};

// LAYOUTS: where each body part's picture is on a sheet, in sheet PIXELS (1024 x 1024; x from the left, y from the TOP).
//   front: tunic front, edges by HIS side: right / left = the block's outer edges, faceRight / faceLeft = the front face's edges
//          (between face edge and outer edge is the side of the torso). top = collar, belt = belt line, hem = bottom edge.
//          centre (optional) = the column of the garment's centre line (collar opening); default: midway between the face edges.
//          Shoulders (optional; enemies/rig.js): topLeft / topRight = the column where the cloth ends at each shoulder seam on the
//          top rows (the shoulder boards run out to it; default: BODY.topPx pixels per metre out from the centre); topTo = a row
//          above which no column goes past topLeft / topRight (background beside the shoulders); padFront = how far the top band
//          (shoulder boards, drawn as seen from above) reaches round onto the shoulder tops (default BODY.padFront; more = a
//          deeper band, for boards drawn lower on the sheet; retune it when rows changes the rows per metre up there).
//          rows (optional): [[sheet row, height in m], ...] pinned anywhere between hem and top (the belt row stays at the belt,
//          BODY.belt 1.06), each stretch between them even (else one stretch belt -> top, one hem -> belt); the torso is cut at
//          those heights so the picture bends exactly there. One stretch belt -> collar put the breast pockets too low, so each
//          front is the old picture moved up, at its old size: infantry pockets 8 cm (flap top and bottom pinned; the plain
//          cloth above his kit belt takes the stretch), the officers' whole front 6 cm, belt included (belt = the row now at
//          BODY.belt; the skirt below takes the stretch: no plain cloth between their pockets and belts, and a stretch over
//          painted detail smears it). The collar and upper chest above the flaps get smaller: retune padFront after a move.
//   back:  tunic back: left / right = his left / right side; top, belt, hem as above (top > hem = drawn upside down);
//          topWiden (optional) spreads the picture that much wider at the top, from the belt up; padBack (optional) = BODY.padBack.
//   sleeve, hand, thigh, shin: { L, R } strips laid along the limb. along: [start, end] (shoulder -> wrist, wrist -> fingertips,
//          hip -> boot top, boot top -> sole: thigh = the whole trouser leg, shin = the boot; enemies/rig.js BOOT_TOP), around: [a, b]
//          across the strip (round the limb). dir 'h' = along runs left/right on the
//          sheet (x), 'v' = along runs up/down (y). Swap start and end to turn a strip round.
//   armScale (optional): the sleeves drawn in to this much of the model's girth (enemies/rig.js thinArms); the Panzergrenadier's and
//          the camouflage smocks' baggy sleeves keep the full size.
const strip = (dir, along, around) => ({ dir, along, around });
const both = s => ({ L: s, R: s });
const THIN = 0.82;   // armScale of the close-fitting tunics
export const LAYOUTS = {
  // soldier_sheet_clean.png (pack soldier_sheet.png, tex1_256x256_ce1e2eb5faa0f5c0_14; tools/bake_soldiers.ps1: plain sleeves, black boots)
  infantry: {
    armScale: THIN,
    front: { right: 0, faceRight: 120, faceLeft: 490, left: 590, top: 0, belt: 505, hem: 700, rows: [[252, 1.375], [430, 1.21]],   // pockets 8 cm up at their old size (flap tops, bottoms); the kit belt keeps the belt down
      topLeft: 483, topRight: 122, topTo: 165, padFront: 0.85 },   // brown background beside both shoulders down to row 160; straps rows 10-100
    back: { left: 590, right: 1015, top: 740, belt: 465, hem: 325 },   // top inside the panel's ragged edge (dark background past 750)
    sleeve: { L: strip('h', [470, 845], [165, 305]), R: strip('h', [1015, 700], [8, 158]) },
    hand: { L: strip('h', [845, 1015], [165, 305]), R: strip('h', [700, 485], [8, 158]) },
    thigh: both(strip('v', [515, 755], [600, 1010])),
    shin: both(strip('h', [269, 630], [708, 858])),   // the jackboots' lower part: the boot starts where the leg narrows (rig.js BOOT_TOP)
  },
  // camouflage smock over field-grey trousers
  panzergrenadier: {
    front: { right: 540, faceRight: 575, faceLeft: 885, left: 1010, centre: 730, top: 482, belt: 818, hem: 1000 },
    back: { left: 0, right: 465, top: 600, belt: 870, hem: 1010 },   // top below a white line and the black above it
    sleeve: { L: strip('h', [540, 1000], [238, 472]), R: strip('h', [1005, 545], [6, 172]) },
    hand: { L: strip('h', [312, 462], [428, 572]), R: strip('h', [158, 4], [402, 572]) },
    thigh: { L: strip('v', [12, 398], [268, 524]), R: strip('v', [12, 395], [12, 292]) },
    shin: both(strip('v', [404, 572], [162, 308])),   // black boots baked between the hands (tools/bake_soldiers.ps1)
  },
  // SS officer sheet; the Luftwaffe officer uses the same layout (its back collar sits a little higher)
  officer: {
    armScale: THIN,
    front: { right: 0, faceRight: 110, faceLeft: 455, left: 520, top: 0, belt: 549, hem: 720, rows: [[222, 1.379], [495, 1.12]], padFront: 1.55 },   // the whole front 6 cm up (pocket flaps, belt); boards at rows 40-110
    back: { left: 525, right: 1000, top: 360, belt: 612, hem: 800 },   // its right edge had a standing boot in it: cloth baked over
    sleeve: { L: strip('h', [235, 700], [872, 1005]), R: strip('h', [235, 700], [748, 866]) },
    hand: { L: strip('h', [12, 210], [762, 888]), R: strip('h', [12, 210], [890, 1015]) },
    thigh: { L: strip('v', [15, 312], [760, 1015]), R: strip('v', [15, 312], [505, 755]) },   // knees above the belt end and collar below
    shin: both(strip('h', [707, 1013], [812, 1010])),   // black boots baked bottom right (the old strip ran through the back panel)
  },
  // blue-grey Luftwaffe officer: shirt collar and tie, the SS officer's layout with the front's sides drawn in
  luftwaffe: {
    armScale: THIN,
    front: { right: 45, faceRight: 110, faceLeft: 455, left: 485, top: 0, belt: 549, hem: 720, rows: [[237, 1.365], [495, 1.12]], padFront: 1.1 },   // the whole front 6 cm up (pocket flaps, belt); sides inside the cloth (past it: dark stripes down his sides)
    back: { left: 525, right: 1000, top: 400, belt: 615, hem: 800 },   // top on plain cloth below the shirt collar, its piping and the belt end (the collar ring above the shoulders takes this row)
    sleeve: { L: strip('h', [235, 700], [872, 1005]), R: strip('h', [235, 700], [748, 866]) },
    hand: { L: strip('h', [12, 210], [762, 888]), R: strip('h', [12, 210], [890, 1015]) },
    thigh: { L: strip('v', [15, 312], [760, 1015]), R: strip('v', [15, 312], [505, 755]) },   // knees above the belt end and collar below
    shin: both(strip('h', [707, 1013], [812, 1010])),   // black boots baked bottom right (the old strip ran through the back panel)
  },
  // colonel: red collar tabs, silver brocade belt, dark breeches; black leather (gloves and boots) at the left middle
  colonel: {
    armScale: THIN,
    front: { right: 495, faceRight: 520, faceLeft: 990, left: 1010, top: 445, belt: 904, hem: 1010, rows: [[700, 1.308], [870, 1.12], [892, 1.081]],   // the whole front 6 cm up (pocket flaps, brocade middle, bottom)
      topLeft: 995, topRight: 510, padFront: 1.55 },   // the braided boards' outer ends
    back: { left: 60, right: 460, top: 650, belt: 885, hem: 1010 },   // top below the black gap above the panel
    sleeve: { L: strip('h', [690, 1005], [212, 438]), R: strip('h', [600, 945], [10, 195]) },
    hand: { L: strip('h', [380, 490], [432, 610]), R: strip('h', [55, 230], [432, 610]) },
    thigh: { L: strip('v', [10, 410], [300, 590]), R: strip('v', [10, 410], [10, 300]) },
    shin: both(strip('v', [420, 612], [240, 372])),   // black boots baked between the gloves (the shins used the gloves)
  },
  // camo infantry sheets: smock front at the bottom right, back (upside down) at the top right, grey sleeves top middle,
  // dark grey trousers bottom left (one leg per strip, hip at the left)
  camo: {
    front: { right: 420, faceRight: 470, faceLeft: 965, left: 1010, centre: 715, top: 478, belt: 830, hem: 1005 },
    back: { left: 650, right: 1010, top: 410, belt: 170, hem: 15, topWiden: 0.6 },   // upside down; top below the black collar triangle (420-480), spread wider towards the top
    sleeve: { L: strip('h', [215, 640], [235, 460]), R: strip('h', [215, 640], [15, 228]) },
    hand: { L: strip('v', [20, 170], [15, 205]), R: strip('v', [300, 460], [15, 205]) },
    thigh: { L: strip('h', [15, 283], [470, 735]), R: strip('h', [15, 283], [745, 1005]) },   // hip -> boot top: the trouser strips run hip -> sole
    shin: { L: strip('h', [283, 410], [470, 735]), R: strip('h', [283, 410], [745, 1005]) },   // the infantry's boots, baked in (tools/bake_soldiers.ps1)
  },
  // Knight's Cross holder: the officer sheet layout (front left, back right, sleeves bottom middle, boots bottom right)
  knightsCross: {
    armScale: THIN,
    front: { right: 0, faceRight: 110, faceLeft: 440, left: 515, top: 0, belt: 526, hem: 720, rows: [[255, 1.332], [465, 1.12]], padFront: 2.45 },   // the whole front 6 cm up (pocket flaps, belt); board at rows 70-120
    back: { left: 525, right: 1010, top: 350, belt: 625, hem: 750 },
    sleeve: { L: strip('h', [230, 650], [870, 1005]), R: strip('h', [230, 650], [745, 866]) },
    hand: { L: strip('h', [12, 200], [762, 888]), R: strip('h', [12, 200], [890, 1015]) },
    thigh: { L: strip('v', [15, 300], [760, 1015]), R: strip('v', [15, 300], [505, 755]) },
    shin: both(strip('h', [667, 1013], [767, 1010])),   // black boots baked bottom right
  },
  // Luftwaffe pilot: jacket front at the bottom left, sleeves at the top right, glove right middle; the back is the plain
  // jacket cloth at the top left (the sheet's own back panel is mostly holster and a sloping belt)
  pilot: {
    armScale: THIN,
    front: { right: 0, faceRight: 60, faceLeft: 540, left: 590, centre: 310, top: 410, belt: 800, hem: 1000 },
    back: { left: 20, right: 470, top: 30, belt: 290, hem: 380 },
    sleeve: { L: strip('h', [480, 1000], [290, 470]), R: strip('h', [480, 1000], [290, 470]) },
    hand: both(strip('h', [740, 1010], [480, 610])),
    thigh: { L: strip('v', [10, 270], [10, 490]), R: strip('v', [10, 270], [510, 1000]) },
    shin: both(strip('h', [612, 1013], [642, 1010])),   // flying boots baked bottom right (the old strip was a wrist watch picture)
  },
};
