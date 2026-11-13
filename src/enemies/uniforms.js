// Soldier types and how each uniform sheet is laid onto the body. Data only, no imports.
// A level spawn names its type (levels/<id>/data.js: `type: 'infantry'`); enemies/rig.js maps the sheet with LAYOUTS.
//
// SOLDIER_TYPES: name -> { sheet (T key, from packtex.js), tint ([r, g, b] multiplier), layout (key of LAYOUTS),
//   weapons (guns this type may carry: 'k98', 'mp40', 'luger'; [] = none assigned yet; a spawn without its own weapon gets the first), kit (belt pouches, shovel and bayonet shown),
//   hat ('helmet' = steel helmet, 'cap' = officer's peaked cap), capModel ('cap' = the peaked cap, 'cap2' = the old-style cap, tools/bake_cap2.py; default 'cap'),
//   capTint (optional cap colour multiplier; default none),
//   helmetSteel (optional [r, g, b] tint: the helmet is the gunmetal-black steel picture times this, instead of the grey helmet picture),
//   helmetUv (optional [x0, x1, y0, y1] in sheet pixels: the steel helmet is painted from that patch of the type's own sheet instead of the grey helmet picture) }.
//   Every soldier gets one of the baked faces at random (top in shadow). KIT_TINT colours the belt kit (leather).
export const KIT_TINT = [0.62, 0.56, 0.5];
const PANZER_SMOCK = [600, 860, 560, 800];   // a plain stretch of camouflage on the Panzergrenadier sheet's tunic front
export const SOLDIER_TYPES = {
  infantry:             { name: 'Infantry',                   sheet: 'soldierSheet',         tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['k98', 'mp40'], kit: true,  hat: 'helmet' },
  infantryNoKit:        { name: 'Infantry (no kit)',          sheet: 'soldierSheet',         tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['k98', 'mp40'], kit: false, hat: 'helmet' },
  // infantry officer: the Infantry uniform without the belt kit, the officer's peaked cap, the MP40
  infantryOfficer:      { name: 'Infantry Officer',           sheet: 'soldierSheet',         tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['mp40'],        kit: false, hat: 'cap', capModel: 'cap2', capTint: [1.12, 1.12, 1.12] },
  // the same officer with the Luger P08 instead of the MP40
  infantryOfficerLuger: { name: 'Infantry Officer (Luger)',   sheet: 'soldierSheet',         tint: [0.9, 0.98, 0.9], layout: 'infantry',        weapons: ['luger'],       kit: false, hat: 'cap', capModel: 'cap2', capTint: [1.12, 1.12, 1.12] },
  panzergrenadier:      { name: 'Panzergrenadier',            sheet: 'sheetPanzergrenadier', tint: [0.9, 0.9, 0.9],  layout: 'panzergrenadier', weapons: [], kit: true,  hat: 'helmet', helmetUv: PANZER_SMOCK },
  panzergrenadierNoKit: { name: 'Panzergrenadier (no kit)',   sheet: 'sheetPanzergrenadier', tint: [0.9, 0.9, 0.9],  layout: 'panzergrenadier', weapons: [], kit: false, hat: 'helmet', helmetUv: PANZER_SMOCK },
  ssOfficer:            { name: 'SS Officer',                 sheet: 'sheetSSOfficer',        tint: [0.9, 0.9, 0.9],  layout: 'officer',   weapons: [], kit: false, hat: 'cap' },
  // SS soldier with a steel helmet instead of the cap: metallic black (the gunmetal gradient, lightened by helmetSteel)
  ssHelmet:             { name: 'SS (helmet)',                sheet: 'sheetSSOfficer',        tint: [0.9, 0.9, 0.9],  layout: 'officer',   weapons: [], kit: false, hat: 'helmet', helmetSteel: [0.92, 0.92, 0.92] },
  luftwaffeOfficer:     { name: 'Luftwaffe Officer',          sheet: 'sheetLuftwaffeOfficer', tint: [0.9, 0.9, 0.9],  layout: 'luftwaffe', weapons: ['luger'], kit: false, hat: 'cap' },
  colonel:              { name: 'Colonel',                    sheet: 'sheetColonel',          tint: [0.9, 0.9, 0.9],  layout: 'colonel',   weapons: ['luger'], kit: false, hat: 'cap' },
};

// LAYOUTS: where each body part's picture is on a sheet, in sheet PIXELS (1024 x 1024; x from the left, y from the TOP).
//   front: tunic front, edges by HIS side: right / left = the block's outer edges, faceRight / faceLeft = the front face's edges
//          (between face edge and outer edge is the side of the torso). top = collar, belt = belt line, hem = bottom edge.
//          centre (optional) = the column of the garment's centre line (collar opening); default: midway between the face edges.
//   back:  tunic back: left / right = his left / right side; top, belt, hem as above (top > hem = drawn upside down).
//   sleeve, hand, thigh, shin: { L, R } strips laid along the limb. along: [start, end] (shoulder -> wrist, wrist -> fingertips,
//          hip -> knee, knee -> sole), around: [a, b] across the strip (round the limb). dir 'h' = along runs left/right on the
//          sheet (x), 'v' = along runs up/down (y). Swap start and end to turn a strip round.
const strip = (dir, along, around) => ({ dir, along, around });
const both = s => ({ L: s, R: s });
export const LAYOUTS = {
  // pack soldier_sheet.png (tex1_256x256_ce1e2eb5faa0f5c0_14)
  infantry: {
    front: { right: 0, faceRight: 120, faceLeft: 490, left: 590, top: 0, belt: 505, hem: 700 },
    back: { left: 590, right: 1015, top: 765, belt: 465, hem: 325 },
    sleeve: { L: strip('h', [470, 845], [165, 305]), R: strip('h', [1015, 700], [8, 158]) },
    hand: { L: strip('h', [845, 1015], [165, 305]), R: strip('h', [700, 485], [8, 158]) },
    thigh: both(strip('v', [515, 755], [600, 1010])),
    shin: both(strip('h', [20, 630], [708, 858])),
  },
  // camouflage smock over field-grey trousers
  panzergrenadier: {
    front: { right: 540, faceRight: 575, faceLeft: 885, left: 1010, centre: 730, top: 482, belt: 818, hem: 1000 },
    back: { left: 0, right: 465, top: 580, belt: 870, hem: 1010 },
    sleeve: { L: strip('h', [540, 1000], [238, 472]), R: strip('h', [1005, 545], [6, 172]) },
    hand: { L: strip('h', [312, 462], [428, 572]), R: strip('h', [158, 4], [402, 572]) },
    thigh: { L: strip('v', [12, 398], [268, 524]), R: strip('v', [12, 395], [12, 292]) },
    shin: { L: strip('v', [428, 545], [168, 305]), R: strip('v', [428, 492], [440, 540]) },
  },
  // SS officer sheet; the Luftwaffe officer uses the same layout (its back collar sits a little higher)
  officer: {
    front: { right: 0, faceRight: 110, faceLeft: 455, left: 520, top: 0, belt: 495, hem: 720 },
    back: { left: 525, right: 1000, top: 360, belt: 612, hem: 800 },
    sleeve: { L: strip('h', [235, 700], [872, 1005]), R: strip('h', [235, 700], [748, 866]) },
    hand: { L: strip('h', [12, 210], [762, 888]), R: strip('h', [12, 210], [890, 1015]) },
    thigh: { L: strip('v', [15, 340], [760, 1015]), R: strip('v', [15, 340], [505, 755]) },
    shin: both(strip('v', [420, 1000], [885, 1015])),
  },
  // blue-grey Luftwaffe officer: shirt collar and tie, same model layout as the SS officer
  luftwaffe: {
    front: { right: 0, faceRight: 110, faceLeft: 455, left: 520, top: 0, belt: 495, hem: 720 },
    back: { left: 525, right: 1000, top: 335, belt: 615, hem: 800 },
    sleeve: { L: strip('h', [235, 700], [872, 1005]), R: strip('h', [235, 700], [748, 866]) },
    hand: { L: strip('h', [12, 210], [762, 888]), R: strip('h', [12, 210], [890, 1015]) },
    thigh: { L: strip('v', [15, 340], [760, 1015]), R: strip('v', [15, 340], [505, 755]) },
    shin: both(strip('v', [420, 1000], [885, 1015])),
  },
  // colonel: red collar tabs, silver brocade belt, dark breeches; black leather (gloves and boots) at the left middle
  colonel: {
    front: { right: 495, faceRight: 520, faceLeft: 990, left: 1010, top: 445, belt: 870, hem: 1010 },
    back: { left: 60, right: 460, top: 625, belt: 885, hem: 1010 },
    sleeve: { L: strip('h', [690, 1005], [212, 438]), R: strip('h', [600, 945], [10, 195]) },
    hand: { L: strip('h', [380, 490], [432, 610]), R: strip('h', [55, 230], [432, 610]) },
    thigh: { L: strip('v', [10, 410], [300, 590]), R: strip('v', [10, 410], [10, 300]) },
    shin: { L: strip('v', [425, 615], [360, 490]), R: strip('v', [425, 615], [55, 235]) },
  },
};
