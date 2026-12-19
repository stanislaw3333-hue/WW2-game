import bpy, bmesh, sys, os, json, base64, math
from array import array
from mathutils import Matrix, Vector

# Bakes the weapon models (player viewmodels and enemy guns share them) from the courtyard-assets weapon zips:
#   blender -b --factory-startup -P tools/bake_guns.py -- k98|mp40|nade OUT.json SOURCE [ALBEDO OUT.png [AO [METALLIC]]]   (AO may be "-")
#   k98:  kar98k-mauser-karabiner-98k-bolt-action-rifle.zip -> source/model.zip -> model/model.dae, first turned into OBJ by
#         tools/dae_to_obj.py (Blender 5 has no Collada importer). Textures: textures/Kar98k_Materials_albedo.jpeg (+ _AO.jpeg, _metallic.jpeg).
#   mp40: mp40.zip -> source/1.zip -> 1/model.fbx (the file holds two guns; the one with the stock folded is kept). textures/MP40_MP40_BaseColor.png
#   luger: luger.zip -> source/2.zip -> 2/model.fbx. Textures: textures/Luger_Luger_BaseColor.png, AO "-", textures/Luger_Luger_Metallic.png.
#   nade: m24-stielhandgranate.zip -> source/Grenade_LP.fbx. Textures: textures/DefaultMaterial_Base_color.png (+ DefaultMaterial_Mixed_AO.png).
#   mg42 / mg34: see their CFG entries below (belt-fed MGs: placed in the levels on their bipods, world/mg.js, or carried).
#   "islands" (one-mesh models of loose parts): whole parts picked by box, see the MG 42.
#   stg44: stg-44.zip -> source/model.zip -> model/model.dae, turned into OBJ by tools/dae_to_obj.py. ALBEDO = the model/textures folder
#         (four sets, packed into a 2x2 atlas), then OUT.png:  ... -- stg44 OUT.json stg44.obj <model/textures> OUT.png
# Output: the usual baked JSON (base64 Float32 pos/nrm/uv per mesh key, as tools/bake_models.py), game axes: metres, +Y up, muzzle
# along -Z, +X the gun's right side. Each moving part is its own key; "pivots" gives the point each part turns about.
# The gun is placed so its muzzle tip and barrel axis sit where the old models had them (the hands and flashes are tuned to that).
argv = sys.argv[sys.argv.index("--") + 1:]
NAME, OUT, SRC = argv[0], argv[1], argv[2]
ALBEDO, TEX_OUT, AO, METAL = (argv[3:] + [None, None, None, None])[:4]
METAL_TINT = (0.36, 0.38, 0.42)   # what the metallic map multiplies steel by (darker, a little blue)

# axes: game (x, y, z) from blender (x, y, z) for each source
CFG = {
    # OBJ from the dae: length along +X (muzzle +X), +Z up, the bolt handle (right side) on -Y
    "k98": dict(axes=lambda v: Vector((-v.y, v.z, -v.x)), length=1.23, muzzle_z=-0.767, axis_y=0.004, tex=1024,
                parts={"Body Parts": "body", "Kar98k Wood Parts": "body", "Kar98k Trigger": "body", "Trigger Guard": "body",
                       "Safety Catch": "body", "Magazine Follower": "body",
                       "Bolt Assembly": "bolt", "Bolt Sleeve": "bolt", "Cocking Piece": "bolt",
                       "Ammunition Strip": "clip", "Rifle Bullets": "clip"},
                ratio={"Body Parts": 0.35, "Kar98k Wood Parts": 0.35, "Bolt Assembly": 1.0, "Bolt Sleeve": 1.0, "Cocking Piece": 1.0,   # the bolt is not decimated: its small UV islands smear
                       "Rifle Bullets": 0.2, "Safety Catch": 0.5},
                pivot={"bolt": "Bolt Assembly"}),        # the bolt turns about its own axis (the bolt body)
    # FBX: muzzle -Y, +Z up, the cocking handle (left side) on +X. Gun "B" (x near -2) has the stock folded under it.
    # scale = the old 0.80 m for the gun with its stock out (6.331 units), so the folded gun keeps the same size
    "mp40": dict(axes=lambda v: Vector((-v.x, v.z, v.y)), scale=0.80 / 6.331, muzzle_z=-0.466, axis_y=0.0, tex=1024,
                 parts={"Cube.004": "body", "Cube.005": "body", "Cylinder.001": "body", "Circle.001": "body", "Cube.003": "mag"},
                 ratio={"Cube.004": 0.5, "Cylinder.001": 0.6, "Circle.001": 0.7, "Cube.003": 0.6},
                 # the cocking knob and its stem, cut out of the receiver mesh by triangle centre (blender coords)
                 moving_boxes={"Cube.004": ("bolt", (-1.835, 0.06, 0.79), (-1.67, 0.205, 0.93))}),
    # FBX: long axis +Z, head at +Z, 7.81 units long -> the real 0.365 m. Game: the nade group's own frame (guns.js turns it
    # upright): head toward -Z, centred on the head's axis, handle bottom at z = -0.02 (the old procedural handle started there)
    "nade": dict(axes=lambda v: Vector((v.x, v.y, -v.z)), length=None, scale=0.365 / 7.811, bottom_z=-0.02, tex=1024,
                 parts={"Grenade_LP": "body"}, ratio={}),
    # FBX: muzzle -Y, +Z up, +X the pistol's left side (as the MP40); the file also holds two spare magazines (not listed, dropped).
    # 3.95 units long -> the real 0.222 m. The toggle is three parts: 'block' (breechblock, slides along the axis), 'link' (front link,
    # breechblock pin to the knee) and 'rear' (rear link with the knurled knobs, knee to the frame pin). "joints" gives the pin centres
    # (the round end of a part: its end band's centre, one radius in from the end) so the game can solve the knee rising.
    "luger": dict(axes=lambda v: Vector((-v.x, v.z, v.y)), length=0.222, muzzle_z=-0.13, axis_y=0.0, tex=1024,
                  parts={"Circle": "body", "Circle.003": "body", "Cube.007": "block", "Cylinder.010": "link", "Cylinder.012": "rear",
                         "Circle.001": "mag"},
                  ratio={"Circle": 0.5, "Circle.001": 0.6},   # same range as the MP40; the toggle parts are not decimated (small UV islands smear, as the Kar98 bolt)
                  joints={"pinA": ("Cylinder.010", "front"), "pinK": ("Cylinder.010", "back"), "pinB": ("Cylinder.012", "back")}),
    # stg44: stg-44.zip -> source/model.zip -> model/model.dae, turned into OBJ by tools/dae_to_obj.py (as the Kar98). Muzzle -Y, +Z up,
    # the cocking handle (left side) on +X, as the MP40. 2.0 units long -> the real 0.94 m. Four texture sets (model/textures/
    # "NN - Default_albedo.jpg", _AO, _metallic): ALBEDO is that folder, and the bake packs them into one 2x2 atlas (atlas: material
    # name prefix -> (column, row)), each set at `tex` px, so the gun keeps one picture and one material like the others.
    # Moving parts: 'bolt' = the cocking handle (rides on the bolt carrier: slides back on each shot), 'mag' = the magazine.
    # muzzle_z: the pistol grip lands where the MP40's is (same baked hands). axis_y: the muzzle band also takes in the front sight
    # hood, which lifts the measured axis by 0.031 m; this puts the barrel's own axis back on y 0
    "stg44": dict(axes=lambda v: Vector((-v.x, v.z, v.y)), length=0.94, muzzle_z=-0.55, axis_y=0.0313, tex=1024,
                  parts={"Low_STG": "body", "Low_STG.001": "body", "Low_Ceve": "body", "Low_Gazoviu_Porshen": "body", "Low_Karabin": "body",
                         "Low_Knopka_S_Rebram": "body", "Low_Kolco_Vozle_Priklada": "body", "Low_Koleso_Planka": "body", "Low_Krishka": "body",
                         "Low_Krishka_Osnovnaya": "body", "Low_Malaya_Knopochka": "body", "Low_Nachalo_Gazovogo_Porshnya": "body",
                         "Low_Planka": "body", "Low_Predoxranitel": "body", "Low_Priklad": "body", "Low_Pruzina_Malaya": "body",
                         "Low_Pruzina_Osnovnaya": "body", "Low_Stvol": "body", "Low_Stvolniy_Pricel": "body", "Low_Val": "body",
                         "Low__Kyrok": "body", "Low_Zatvor": "bolt", "Low_Magazin": "mag"},
                  ratio={"Low_STG": 0.6, "Low_Ceve": 0.6, "Low_Magazin": 0.7, "Low_Priklad": 0.7, "Low_Nachalo_Gazovogo_Porshnya": 0.7,
                         "Low_Gazoviu_Porshen": 0.6},   # already a low-poly model: the large parts lightly, the small ones and the handle kept whole
                  atlas={"09": (0, 0), "08": (1, 0), "07": (0, 1), "03": (1, 1)}),
    # mg42: mg42.zip -> source/mg42 sketchfab.zip -> mg42 sketchfab/mg42-low.fbx. Muzzle +X, +Z up, +Y the gun's left (as the Kar98's OBJ).
    # Textures (one set, both materials): textures/mg42-low_MG42-2k_BaseColor_sRGB.png, AO "-", textures/mg42-low_MG42-2k_Metallic_Raw.png.
    # 1.23 units long -> the real 1.22 m. Moving parts: 'bolt' = the cocking handle (right side, forward at rest), 'mag' = the 50-round
    # belt drum (left side), 'cover' = the feed cover (hinged at its front), 'bipodL' / 'bipodR' = the folded bipod's legs (the bipod
    # meshes split down their middle, "split"; turned down about their hinge and spread to stand the gun on them, world/mg.js).
    # "marks": points the game needs, as shares of a part's placed box (x, y, z: 0 = min, 1 = max).
    # "recolor": its picture is a rusted relic: painted in the colours of mg42_2.zip's (the better kept gun), by part: the stock and
    # pistol grip (wood_parts: their orange) the brown of its bakelite, all else blued grey steel, the drum ('mag' meshes) its olive
    # green; each [colour, the source light level it maps to]; shade: how much of the picture's light and dark stays. The picture is
    # 2048 x 1024 (tools/build.mjs KEEP_TEX): those parts get a half of their own
    "mg42": dict(axes=lambda v: Vector((-v.y, v.z, -v.x)), length=1.22, muzzle_z=-0.78, axis_y=0.0, tex=1024,
                 parts={**{n: "body" for n in ["Barrel", "Cube.033", "Cube.034", "Cube.035", "Cube.036", "Cube.039", "Cube.040", "Cube.041",
                                               "Cube.042", "Cube.043", "Cube.044", "Cube.045", "Cylinder.066", "Cylinder.067", "Cylinder.068",
                                               "Cylinder.070", "Cylinder.073", "Cylinder.074", "Cylinder.080", "Cylinder.086", "Cylinder.087",
                                               "Cylinder.088", "Cylinder.089", "Cylinder.090", "Cylinder.091", "Cylinder.092", "Cylinder.093",
                                               "Cylinder.094", "Cylinder.095", "Cylinder.096", "Cylinder.097", "Cylinder.098", "Cylinder.099",
                                               "Cylinder.101", "Cylinder.102", "Cylinder.103", "Cylinder.104", "Plane.003"]},
                        "Cube.037": "bolt", "Cylinder.100": "bolt",
                        **{n: "mag" for n in ["Cylinder.063", "Cylinder.064", "Cylinder.065", "Cylinder.075", "Cylinder.076", "Cylinder.077",
                                              "Cylinder.078", "Cylinder.079"]},
                        **{n: "cover" for n in ["Cube.038", "Cylinder.081", "Cylinder.082", "Cylinder.083", "Cylinder.084", "Cylinder.085"]},
                        **{n: "bipod" for n in ["Cylinder.069", "Cylinder.071", "Cylinder.072"]}},
                 ratio={"Barrel": 0.5, "Cube.033": 0.6, "Cube.034": 0.5, "Cube.036": 0.6, "Cube.038": 0.6, "Cylinder.063": 0.6},
                 split={"bipod": ("bipodL", "bipodR")},
                 marks={"bolt": ("bolt", (0.5, 0.5, 0.5)), "mag": ("mag", (0.5, 0.5, 0.5)), "cover": ("cover", (0.5, 1.0, 0.0)),
                        "bipod": (("bipodL", "bipodR"), (0.5, 0.75, 0.04))},
                 recolor={"steel": ((0.105, 0.105, 0.113), 0.167), "wood": ((0.31, 0.21, 0.154), 0.243), "mag": (0.193, 0.217, 0.16),
                          "wood_parts": ["Cube.036", "Cube.039"], "shade": 0.6}),
    # mg34: mg34.zip -> source/MG34_low.fbx: one mesh. Muzzle -Y, +Z up, +X the gun's left (as the MP40). Textures: textures/MG34_BaseColor.png,
    # textures/MG34_AO.png, textures/MG34_Metallic.png. The moving parts are whole islands (loose parts) picked by box (blender coords; cut
    # by triangle centre they took stray bits of the jacket and the bipod's latch, which stuck out when the legs turned down):
    # 'bolt' the cocking handle (a rod out of the right side, forward at rest), 'cover' the feed cover box (hinge ring at its front),
    # 'bipodL' / 'bipodR' the folded legs under the barrel jacket (hinge at the front), split down the middle. It has no belt drum: the
    # game hangs the MG 42's on it (the same 50-round drum, made for the MG 34). muzzle_z: its pistol grip lands where the MG 42's is (5.5 cm further forward than the gun alone would put it), so both share the hands
    "mg34": dict(axes=lambda v: Vector((-v.x, v.z, v.y)), length=1.22, muzzle_z=-0.835, axis_y=0.0, tex=1024,
                 parts={"MG34": "body"}, ratio={"MG34": 0.35},
                 islands=[("body", (-0.0075, -0.735, -0.019), (0.0075, -0.689, 0.014)),   # the bipod's hinge pin and latch stay put
                          ("bolt", (-0.09, -0.06, 0.0), (-0.01, -0.035, 0.025)),
                          ("cover", (-0.037, -0.186, 0.02), (0.045, -0.068, 0.08)),
                          ("cover", (-0.035, -0.18, 0.039), (0.035, 0.125, 0.08)),   # the lid's rear, back to its latch
                          ("bipodL", (-0.0065, -0.736, -0.031), (0.029, -0.489, 0.019)),
                          ("bipodR", (-0.031, -0.736, -0.031), (0.0065, -0.489, 0.019))],
                 marks={"bolt": ("bolt", (0.5, 0.5, 0.5)), "cover": ("cover", (0.5, 1.0, 0.0)), "bipod": (("bipodL", "bipodR"), (0.5, 0.75, 0.04))}),
    # raygun (dev weapon): raygun.zip -> source/raygun.fbx. Muzzle (the emitter 'Head') +Y, +Z up, +X the gun's right. Textures:
    # textures/GAM632_M5_ZWen_Raygun_D.tga.png, AO "-", textures/GAM632_M5_ZWen_Raygun_M.tga.png; "emit" (the glowing tubes, _E) is
    # added on top of the albedo. One part, no moving parts. 0.156 units long -> 0.24 m (drawn x GUN_SCALE 1.3, as the Luger);
    # muzzle_z: its grip lands about where the Luger's is (the Luger's right hand holds it)
    "raygun": dict(axes=lambda v: Vector((v.x, v.z, -v.y)), length=0.24, muzzle_z=-0.14, axis_y=0.0, tex=1024,
                   parts={n: "body" for n in ["accelerator_lo", "base01", "base02", "bottle_lo", "butts_lo", "crown", "ear", "handle2",
                                              "handle_lo", "handle_lo1", "head", "Head", "headPipe", "light_lo", "mainHandle_lo", "pipe",
                                              "pSphere1", "reel", "ring_lo", "roller", "sheel", "source1", "trigger", "trigger1"]},
                   ratio={"accelerator_lo": 0.5, "base01": 0.6, "reel": 0.6, "head": 0.6, "sheel": 0.6, "bottle_lo": 0.7},
                   emit="GAM632_M5_ZWen_Raygun_E.tga.png"),
}[NAME]

bpy.ops.wm.read_factory_settings(use_empty=True)
if SRC.endswith(".fbx"): bpy.ops.import_scene.fbx(filepath=SRC)
elif SRC.endswith(".obj"): bpy.ops.wm.obj_import(filepath=SRC)
else: bpy.ops.wm.open_mainfile(filepath=SRC)

objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.name in CFG["parts"]]
for o in list(bpy.data.objects):
    if o not in objs: bpy.data.objects.remove(o)
# bake the world transform into each mesh, then decimate and triangulate it (PS1 budget)
for o in objs:
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4); o.modifiers.clear()
    # weld: the OBJ from the dae is loose triangles (decimating those deletes faces); UVs are per corner so their seams survive
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(o.data); bm.free()
    o.data.set_sharp_from_angle(angle=math.radians(35))   # hard edges stay hard once welded
    r = CFG["ratio"].get(o.name, 1.0)
    if r < 1:
        d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = r; d.use_collapse_triangulate = True
    o.modifiers.new("tri", 'TRIANGULATE')
dg = bpy.context.evaluated_depsgraph_get()

tris = []   # (key, [(pos, nrm, uv)] * 3) in game axes, source units
src_uv = {}   # source mesh name -> its triangles' UVs (flat), for "recolor"
RECOLOR_ALT = set(CFG["recolor"]["wood_parts"]) | {n for n, k in CFG["parts"].items() if k == "mag"} if "recolor" in CFG else set()
pivot_src = {}
for o in objs:
    eo = o.evaluated_get(dg); me = eo.to_mesh(); me.calc_loop_triangles()
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    cn = me.corner_normals if hasattr(me, "corner_normals") else None
    box = CFG.get("moving_boxes", {}).get(o.name)
    isl = None
    if "islands" in CFG:
        # loose parts of the mesh (welded above): each whole island goes to the first entry whose box holds its box: (key, lo, hi) or
        # (key, lo, hi, hinge, deg): turned deg about the blender X axis through hinge first (a folded sight stood up). key "drop": left out
        par = list(range(len(me.vertices)))
        def root(i):
            while par[i] != i: par[i] = par[par[i]]; i = par[i]
            return i
        for e in me.edges:
            a, b = root(e.vertices[0]), root(e.vertices[1])
            if a != b: par[a] = b
        lo, hi = {}, {}
        for v in me.vertices:
            r = root(v.index)
            if r not in lo: lo[r] = list(v.co); hi[r] = list(v.co)
            else:
                for i in range(3): lo[r][i] = min(lo[r][i], v.co[i]); hi[r][i] = max(hi[r][i], v.co[i])
        hit = {}
        for r in lo:
            for ent in CFG["islands"]:
                if all(ent[1][i] <= lo[r][i] and hi[r][i] <= ent[2][i] for i in range(3)): hit[r] = ent; break
        isl = lambda vi: hit.get(root(vi))
    for tri in me.loop_triangles:
        key = CFG["parts"][o.name]
        if "mats" in CFG:
            slot = o.material_slots[tri.material_index] if tri.material_index < len(o.material_slots) else None
            key = CFG["mats"].get(slot.material.name if slot and slot.material else "", "metal")
        if box:   # one box, or a list of them (the first that holds the triangle's centre wins)
            c = sum((me.vertices[me.loops[li].vertex_index].co for li in tri.loops), Vector()) / 3
            for bx in (box if isinstance(box, list) else [box]):
                if all(bx[1][i] <= c[i] <= bx[2][i] for i in range(3)): key = bx[0]; break
        turn = None
        if isl:
            ent = isl(me.loops[tri.loops[0]].vertex_index)
            if ent:
                if ent[0] == "drop": continue
                key = ent[0]
                if len(ent) > 3: turn = (Vector(ent[3]), Matrix.Rotation(math.radians(ent[4]), 3, 'X'))
        cell = None
        if "atlas" in CFG:   # this triangle's texture set -> its quarter of the atlas
            mt = me.materials[tri.material_index] if tri.material_index < len(me.materials) else None
            cell = CFG["atlas"][(mt.name if mt else "")[:2]]
        vs = []
        for li in tri.loops:
            p = me.vertices[me.loops[li].vertex_index].co
            n = cn[li].vector if cn is not None else tri.normal
            uv = uvl[li].uv if uvl else (0.0, 0.0)
            if cell: uv = ((uv[0] + cell[0]) / 2, (uv[1] + cell[1]) / 2)
            if turn: p = turn[1] @ (p - turn[0]) + turn[0]; n = turn[1] @ Vector(n)
            vs.append((CFG["axes"](p), CFG["axes"](n).normalized(), (uv[0], uv[1])))
        if "recolor" in CFG:   # a 2 x 1 picture: the steel parts on its left half, the wood and the drum on its right (painted apart)
            src_uv.setdefault(o.name, array('f')).extend(c for v in vs for c in v[2])
            alt = 1.0 if o.name in RECOLOR_ALT else 0.0
            vs = [(p, n, ((uv[0] + alt) / 2, uv[1])) for p, n, uv in vs]
        tris.append((key, vs))
    for part, src_name in CFG.get("pivot", {}).items():
        if src_name == o.name:
            # the axis is the centre of the part's front end (the bolt face: a plain cylinder, no handle or lugs); z = its middle
            ps = [CFG["axes"](v.co) for v in me.vertices]
            z0 = min(p.z for p in ps); f = [p for p in ps if p.z < z0 + 0.02]
            pivot_src[part] = Vector(((min(p.x for p in f) + max(p.x for p in f)) / 2, (min(p.y for p in f) + max(p.y for p in f)) / 2,
                                      (min(p.z for p in ps) + max(p.z for p in ps)) / 2))
    for part, (src_name, end) in CFG.get("joints", {}).items():
        if src_name == o.name:
            # a pin at a round part end: centre of the end band in x and y, one radius (half the band's height) in from the end in z
            ps = [CFG["axes"](v.co) for v in me.vertices]
            ze = min(p.z for p in ps) if end == "front" else max(p.z for p in ps)
            f = [p for p in ps if abs(p.z - ze) < 0.12]
            r = (max(p.y for p in f) - min(p.y for p in f)) / 2
            pivot_src[part] = Vector(((min(p.x for p in f) + max(p.x for p in f)) / 2, (min(p.y for p in f) + max(p.y for p in f)) / 2,
                                      ze + (r if end == "front" else -r)))

# ---- scale and place: muzzle tip (min z) at muzzle_z, barrel axis (centre of the last 3 cm) at (0, axis_y)
pts = [v[0] for _, vs in tris for v in vs]
zmin, zmax = min(p.z for p in pts), max(p.z for p in pts)
if CFG.get("length") or (CFG.get("scale") and NAME != "nade"):
    s = CFG["scale"] if CFG.get("scale") else CFG["length"] / (zmax - zmin)
    band = [p for p in pts if p.z < zmin + 0.03 / s]
    ax = sum((p.x for p in band)) / len(band); ay = (min(p.y for p in band) + max(p.y for p in band)) / 2
    off = Vector((-ax * s, CFG["axis_y"] - ay * s, CFG["muzzle_z"] - zmin * s))
else:   # grenade: real size, centred on the head's axis (the top 3 cm), handle bottom at bottom_z
    s = CFG.get("scale", 1.0)
    band = [p for p in pts if p.z < zmin + 0.03 / s]
    cx = (min(p.x for p in band) + max(p.x for p in band)) / 2; cy = (min(p.y for p in band) + max(p.y for p in band)) / 2
    off = Vector((-cx * s, -cy * s, CFG["bottom_z"] - zmax * s))
place = lambda p: p * s + off

if "split" in CFG:   # a part split down its middle (x, game axes): -x half the first key (the gun's left), +x the second
    for part, (kl, kr) in CFG["split"].items():
        xs = [v[0].x for k, vs in tris if k == part for v in vs]
        if not xs: continue
        mid = (min(xs) + max(xs)) / 2
        tris = [((kl if sum(v[0].x for v in vs) / 3 < mid else kr) if k == part else k, vs) for k, vs in tris]
groups = {}
for key, vs in tris:
    P, N, U = groups.setdefault(key, (array('f'), array('f'), array('f')))
    for p, n, uv in vs:
        P.extend(place(p)); N.extend(n); U.extend(uv)
b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
data = {"meshes": [{"mat": k, "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U)} for k, (P, N, U) in groups.items()],
        "pivots": {k: [round(x, 5) for x in place(v)] for k, v in pivot_src.items()}}
for mk, (part, f) in CFG.get("marks", {}).items():   # a point at shares f of the placed part's box (or of parts': a tuple) (the MGs: hinges)
    kp = [P[i:i + 3] for pt in (part if isinstance(part, tuple) else (part,)) for P in [groups[pt][0]] for i in range(0, len(P), 3)]
    lo = [min(p[i] for p in kp) for i in range(3)]; hi = [max(p[i] for p in kp) for i in range(3)]
    data["pivots"][mk] = [round(lo[i] + (hi[i] - lo[i]) * f[i], 5) for i in range(3)]
with open(OUT, "w") as f: json.dump(data, f)

q = [place(p) for p in pts]
for i, a in enumerate("xyz"): print("BBOX", a, round(min(p[i] for p in q), 4), round(max(p[i] for p in q), 4))
for k, (P, _, _) in groups.items():
    kp = [P[i:i + 3] for i in range(0, len(P), 3)]
    print("PART", k, len(P) // 9, "tris", [(round(min(p[i] for p in kp), 3), round(max(p[i] for p in kp), 3)) for i in range(3)])
print("PIVOTS", data["pivots"])
if "body" in groups:   # the pistol grip's middle (z) a hand's height under the bore: guns sharing hands are placed so it matches (muzzle_z)
    P = groups["body"][0]; g = [P[i + 2] for i in range(0, len(P), 3) if -0.115 <= P[i + 1] <= -0.095 and abs(P[i]) < 0.04 and P[i + 2] > -0.08]
    if g: print("GRIP z", round(sum(g) / len(g), 4), "n", len(g))
    for y0 in range(4, 15):   # the grip's profile: back edge (max z) and front edge (min z) per 1 cm band down from the bore
        g = [(P[i + 2]) for i in range(0, len(P), 3) if -(y0 + 1) / 100 <= P[i + 1] <= -y0 / 100 and abs(P[i]) < 0.04 and P[i + 2] > -0.08]
        if g: print("GRIP band", -y0 / 100, "z", round(min(g), 3), round(max(g), 3), "n", len(g))

# ---- texture: albedo (times AO when given), shrunk to tex x tex with nearest sampling, saved as PNG
if ALBEDO and CFG["tex"]:
    import numpy as np
    def load(path, size):
        im = bpy.data.images.load(path); im.scale(size, size)
        return np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
    T = CFG["tex"]
    def uv_mask(U, size):   # the texels under UV triangles (flat u, v list; row 0 = v 0, as the pixels)
        m = np.zeros((size, size), dtype=bool)
        for i in range(0, len(U), 6):
            p = np.array(U[i:i + 6], dtype=np.float64).reshape(3, 2) * size
            x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size - 1), min(y1, size - 1)
            if x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = p
            d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-9: continue
            l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / d
            l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / d
            inside = (l1 >= -0.02) & (l2 >= -0.02) & (1 - l1 - l2 >= -0.02)
            m[y0:y1 + 1, x0:x1 + 1] |= inside
        return m
    def picture(albedo, ao_path, metal_path):
        px = load(albedo, T)
        if ao_path and ao_path != "-":
            ao = load(ao_path, T); px[..., :3] *= np.sqrt(ao[..., :1])
        if CFG.get("recolor"):
            # painted anew by part (see the MG 42's CFG), not by colour alone: the source reuses picture areas between parts (the barrel
            # jacket's under the stock's, the drum's under others'), so the picture is two: its left half for the steel parts, all
            # steel; its right for the stock, grip and drum (RECOLOR_ALT, their UVs moved there): the orange under the wooden parts
            # wood, the drum's own area green, the rest steel. Each colour keeps part of the picture's light and dark (shade)
            RC = CFG["recolor"]
            lum = px[..., :3].mean(axis=2, keepdims=True)
            def shade(c, ref): return np.array(c, dtype=np.float32) * np.clip(1.0 - RC["shade"] + RC["shade"] * lum / ref, 0.35, 1.8)
            steel = shade(RC["steel"][0], RC["steel"][1])
            wood_uv = np.zeros((T, T), dtype=bool); mag = np.zeros((T, T), dtype=bool)
            for n in RC["wood_parts"]: wood_uv |= uv_mask(src_uv.get(n, []), T)
            for n, U in src_uv.items():
                if CFG["parts"].get(n) == "mag": mag |= uv_mask(U, T)
            mag &= ~wood_uv
            r, g = px[..., 0:1], px[..., 1:2]
            wood = wood_uv[..., None] * np.clip((r / np.maximum(g, 1e-3) - 1.25) / 0.15, 0.0, 1.0)
            right = steel * (1.0 - wood) + shade(RC["wood"][0], RC["wood"][1]) * wood
            if mag.any(): right = np.where(mag[..., None], shade(RC["mag"], lum[mag].mean()), right)
            out = np.zeros((T, 2 * T, 4), dtype=np.float32)
            out[:, :T, :3] = steel; out[:, T:, :3] = right
            return out
        if metal_path:
            # the albedo's steel is ~37% grey, made for a PBR metal shader that draws it dark; the game's plain lit shader would show
            # it as bright silver, so metallic areas are darkened and cooled to blued steel
            mt = load(metal_path, T)[..., :1]
            px[..., :3] *= 1.0 - mt * (1.0 - np.array(METAL_TINT, dtype=np.float32))
        if CFG.get("emit"):   # an emissive map (next to the albedo) added on top: the glowing parts stay bright
            px[..., :3] = np.clip(px[..., :3] + load(os.path.join(os.path.dirname(albedo), CFG["emit"]), T)[..., :3], 0.0, 1.0)
        if CFG.get("derust"):
            # rust out: the steel (metallic, or dark: the wood is the bright orange) loses its brown, mixed derust of the way to its own
            # grey, a little blue, as the other guns' blued steel
            mt = load(metal_path, T)[..., :1] if metal_path else np.zeros_like(px[..., :1])
            v = px[..., :3].max(axis=2, keepdims=True)
            dark = np.clip((0.34 - v) / 0.14, 0.0, 1.0)
            w = np.maximum(mt, dark) * CFG["derust"]
            grey = px[..., :3].mean(axis=2, keepdims=True) * np.array((0.95, 0.98, 1.06), dtype=np.float32)
            px[..., :3] = px[..., :3] * (1.0 - w) + grey * w
        return px
    if "atlas" in CFG:   # ALBEDO is the textures folder: each set's albedo x AO, metallic darkened, in its quarter (row 0 = the bottom, UV v 0)
        px = np.zeros((2 * T, 2 * T, 4), dtype=np.float32)
        for tag, (cx, cy) in CFG["atlas"].items():
            f = lambda kind: os.path.join(ALBEDO, tag + " - Default_" + kind + ".jpg")
            px[cy * T:(cy + 1) * T, cx * T:(cx + 1) * T] = picture(f("albedo"), f("AO"), f("metallic"))
        T *= 2
    else:
        px = picture(ALBEDO, AO, METAL)
    px[..., 3] = 1.0
    out = bpy.data.images.new("gun", px.shape[1], px.shape[0], alpha=False); out.pixels[:] = px.ravel()
    out.filepath_raw = TEX_OUT; out.file_format = 'PNG'; out.save()
    print("TEX", TEX_OUT)
print("DONE", OUT)
