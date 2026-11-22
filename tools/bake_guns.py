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
pivot_src = {}
for o in objs:
    eo = o.evaluated_get(dg); me = eo.to_mesh(); me.calc_loop_triangles()
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    cn = me.corner_normals if hasattr(me, "corner_normals") else None
    box = CFG.get("moving_boxes", {}).get(o.name)
    for tri in me.loop_triangles:
        key = CFG["parts"][o.name]
        if "mats" in CFG:
            slot = o.material_slots[tri.material_index] if tri.material_index < len(o.material_slots) else None
            key = CFG["mats"].get(slot.material.name if slot and slot.material else "", "metal")
        if box:
            c = sum((me.vertices[me.loops[li].vertex_index].co for li in tri.loops), Vector()) / 3
            if all(box[1][i] <= c[i] <= box[2][i] for i in range(3)): key = box[0]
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
            vs.append((CFG["axes"](p), CFG["axes"](n).normalized(), (uv[0], uv[1])))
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

groups = {}
for key, vs in tris:
    P, N, U = groups.setdefault(key, (array('f'), array('f'), array('f')))
    for p, n, uv in vs:
        P.extend(place(p)); N.extend(n); U.extend(uv)
b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
data = {"meshes": [{"mat": k, "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U)} for k, (P, N, U) in groups.items()],
        "pivots": {k: [round(x, 5) for x in place(v)] for k, v in pivot_src.items()}}
with open(OUT, "w") as f: json.dump(data, f)

q = [place(p) for p in pts]
for i, a in enumerate("xyz"): print("BBOX", a, round(min(p[i] for p in q), 4), round(max(p[i] for p in q), 4))
for k, (P, _, _) in groups.items():
    kp = [P[i:i + 3] for i in range(0, len(P), 3)]
    print("PART", k, len(P) // 9, "tris", [(round(min(p[i] for p in kp), 3), round(max(p[i] for p in kp), 3)) for i in range(3)])
print("PIVOTS", data["pivots"])

# ---- texture: albedo (times AO when given), shrunk to tex x tex with nearest sampling, saved as PNG
if ALBEDO and CFG["tex"]:
    import numpy as np
    def load(path, size):
        im = bpy.data.images.load(path); im.scale(size, size)
        return np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
    T = CFG["tex"]
    def picture(albedo, ao_path, metal_path):
        px = load(albedo, T)
        if ao_path and ao_path != "-":
            ao = load(ao_path, T); px[..., :3] *= np.sqrt(ao[..., :1])
        if metal_path:
            # the albedo's steel is ~37% grey, made for a PBR metal shader that draws it dark; the game's plain lit shader would show
            # it as bright silver, so metallic areas are darkened and cooled to blued steel
            mt = load(metal_path, T)[..., :1]
            px[..., :3] *= 1.0 - mt * (1.0 - np.array(METAL_TINT, dtype=np.float32))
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
    out = bpy.data.images.new("gun", T, T, alpha=False); out.pixels[:] = px.ravel()
    out.filepath_raw = TEX_OUT; out.file_format = 'PNG'; out.save()
    print("TEX", TEX_OUT)
print("DONE", OUT)
