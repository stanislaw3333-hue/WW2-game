import bpy, bmesh, sys, os, json, base64, math
from array import array
from mathutils import Vector, Matrix, kdtree
import numpy as np

# Bakes the enemy soldier ONCE as a rigged (skinned) model for runtime posing, plus the textures it needs.
# Every stance and animation is made in the game (src/enemies/rig.js + src/enemies/poses.js): no re-bake for a new pose.
#   blender -b --factory-startup -P tools/bake_rig.py -- src/models/soldier_rig.json <assets dir> src/pack
# <assets dir> holds the extracted sources (see SRC below and docs/soldiers.md):
#   mohea_american_infantry/   from courtyard-assets/models/Enemy/mohea_american_infantry.rar (body mesh, face sheets)
#   helmet.obj                 tools/dae_to_obj.py of ww2-german-helmet.zip > source/model.zip > model/model.dae
#   ww2-german-helmet/textures/, lowpoly-german-military-cap/  from those zips
#
# What it does
# 1. Body: the source OBJ split into loose parts. The two biggest parts and the hands are the body, parts above the neck are
#    the source's own helmet (dropped), the rest is the belt kit (pouches, shovel, bayonet: its own mesh, shown per type).
# 2. Skeleton: the game's 49 bones (names and hierarchy are what rig.js / poses.js use) placed on the body's joints (JOINTS),
#    weighted with Blender's automatic weights. The source stands with its arms 45 degrees down; the arms are raised to a
#    T-pose here, because the game's rest pose is a T-pose (arms straight out sideways, palms down, thumbs forward).
# 3. Headgear: the steel helmet and the officer's cap, decimated to a few hundred triangles, fitted on the head, Head bone.
# 4. Textures (written to <pack dir>, git-ignored): each face sheet's face cut out with the top in shadow (under the helmet),
#    the kit's part of a sheet, the helmet and the cap, all shrunk to PS1 sizes.
# Output space is the game's: metres, +Y up, the soldier faces +z, origin between the feet. Bones keep no rest rotation: in the
# game every bone's rest frame is the body axes, so a pose turn [x, y, z] means the same on every bone.
#
# To use another body mesh: change SRC, SCALE, PARTS, JOINTS, FACE_UV, KIT_UV and BODY (all below), re-run, check the line-up.
argv = sys.argv[sys.argv.index("--") + 1:]
OUT, ASSETS, PACK = (os.path.abspath(p) for p in argv[:3])   # absolute: Blender saves images relative to its own folder
A = lambda p: os.path.join(ASSETS, p)

SRC = {
    "body": "mohea_american_infantry/Body_MAairborne.obj",
    # face sheets (1024 x 512, same UV layout): one face texture each, picked per soldier in the game
    "faces": ["mohea_american_infantry/textures/%s1024x512.tga" % n for n in ("01", "02", "03", "17", "71")],
    "kitSheet": "mohea_american_infantry/textures/171024x512.tga",
    "helmet": "helmet.obj", "helmetTex": ["ww2-german-helmet/textures/helmet_mat_albedo.jpeg", "ww2-german-helmet/textures/helmet_mat_AO.jpeg"],
    "helmetKeep": "helmet_low",   # drop the rivet / lug objects
    "cap": "lowpoly-german-military-cap/source/Sketchfab_2023_06_07_14_36_41.blend",
    "capTex": ["lowpoly-german-military-cap/textures/Muetze_baked_PBR_Diffuse.png", "lowpoly-german-military-cap/textures/Muetze_baked_PBR_Ambient_Occlusion.png"],
}
SCALE = 1.8 / 17.38          # source units -> metres (17.38 = top of the source helmet)
PARTS = {"hands_minX": 0.45, "headgear_minY": 1.45}   # loose parts beyond |x| > 0.45 m = hands; starting above 1.45 m = source helmet

# joints in the SOURCE pose (game space, metres), his left side; the right side is mirrored (x -> -x)
JOINTS = {
    "Hips": (0, 1.00, 0.0), "Spine": (0, 1.10, -0.005), "Spine1": (0, 1.24, -0.01), "Spine2": (0, 1.38, -0.01),
    "Neck": (0, 1.535, 0.0), "Head": (0, 1.59, 0.02), "HeadTop_End": (0, 1.78, 0.02),
    "LeftShoulder": (0.05, 1.50, -0.01), "LeftArm": (0.185, 1.415, -0.015), "LeftForeArm": (0.355, 1.24, -0.01), "LeftHand": (0.53, 1.065, 0.0),
    "LeftUpLeg": (0.11, 0.93, 0.01), "LeftLeg": (0.135, 0.50, 0.02), "LeftFoot": (0.152, 0.085, 0.0),
    "LeftToeBase": (0.155, 0.015, 0.11), "LeftToe_End": (0.155, 0.01, 0.19),
}
# finger joints relative to the wrist in the T-pose (his left hand: +x along the hand, +z forward = thumb side), metres
FINGERS = {
    "Thumb": [(0.015, -0.008, 0.019), (0.027, -0.015, 0.035), (0.044, -0.027, 0.054), (0.069, -0.038, 0.060)],
    "Index": [(0.050, -0.006, 0.031), (0.082, -0.013, 0.037), (0.111, -0.018, 0.042), (0.134, -0.022, 0.046)],
    "Middle": [(0.045, -0.001, -0.013), (0.080, -0.006, -0.008), (0.116, -0.015, -0.003), (0.136, -0.020, 0.000)],
}
FINGER_SCALE = 1.3           # the source's gloved hands are bigger than the reference hand
# source UV boxes (u0, u1, v0, v1; v from the bottom; u taken mod 1): the face on every face sheet, the kit on its sheet
FACE_UV = (0.5, 0.752, 0.5, 1.0)
KIT_UV = (0.74, 1.0, 0.0, 1.0)
# face shadow (under the helmet brim): full light below SHADE_Y0, SHADE_DARK above SHADE_Y1 (game y, metres)
SHADE_Y0, SHADE_Y1, SHADE_DARK, SHADE_LOW = 1.60, 1.672, 0.16, 0.9
# headgear fit: width across (x), top height, centre front-back (z), metres
HELMET_FIT = {"width": 0.25, "top": 1.795, "zc": 0.045}
CAP_FIT = {"width": 0.222, "bottom": 1.672, "zc": 0.035, "tilt": 0.0}
HEADGEAR_TRIS = {"helmet": 320, "cap": 360}
CAP_GAMMA = 0.45             # cap picture: albedo * sqrt(AO), raised to this (the albedo is near black); shown untinted in the game
TEX = {"face": (128, 128), "kit": (64, 256), "helmet": (128, 128), "cap": (128, 128)}
# body measurements for the uniform mapping in the game (rig.js uniformUV), in the T-pose
# collar = top of the torso at the neck edge (|x| neckX); shoulderY = top of the shoulders at |x| shoulderX: the sheet's top row
# (shoulder straps) follows that line; topWiden spreads its upper corners (collar patches) out over the shoulders. knee: no longer used (enemies/rig.js splits trousers and boots at the knee joint's ring of the mesh).
BODY = {"halfW": 0.215, "halfD": 0.15, "cz": 0.03, "hem": 0.81, "belt": 1.06, "collar": 1.53, "neckX": 0.09, "shoulderX": 0.2,
        "shoulderY": 1.52, "faceDeg": 53, "sideDeg": 100, "hip": 0.90, "knee": 0.42, "handLen": 0.2,
        "topWiden": 0, "topSide": 10, "topBack": 1.0, "topPx": 970, "topWidenFrom": 1.36, "padFront": 2.3, "padBack": 0.3}
# above topWidenFrom (blended in up to the top line) the front picture wraps topSide degrees further back, its rows keep climbing
# topBack m per m as the surface runs back over the flat shoulder tops, and its columns come from the distance out from the centre
# line (topPx sheet pixels per metre): seen from above, the shoulder pads lie on top of the shoulders at about the chest's scale.
# topWiden (0 = off) spreads the top by angle instead, which stretches the pads across the shoulder.
# Over the shoulders (out past neckX) the front picture's rows also drop padFront m per m in front of the centre, so its top band
# (the straps, drawn as seen from above) covers the shoulder tops from their front edge back to the ridge, and the back picture's
# rows drop padBack m per m behind it, so its top band covers the rest (not one row smeared across them).
# hands: the source glove is a mitt with the thumb fused in. Up to KNUCKLE metres from the wrist it rides the Hand bone only;
# past it the fingers (index side / middle side) curl from the knuckles, blended over KNUCKLE_BLEND. No thumb weights.
KNUCKLE, KNUCKLE_BLEND = 0.062, 0.03

# ---------------------------------------------------------------- helpers
def select_only(objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def mesh_obj(name, verts, faces, uvs=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    if uvs is not None:
        uvl = me.uv_layers.new(name="UV")
        for li, l in enumerate(me.loops): uvl.data[li].uv = uvs[li]
    me.update(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def split_loose(obj):
    """loose parts of an object -> list of (face index list) using bmesh flood fill"""
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
    seen, parts = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        st, comp = [f], []; seen.add(f.index)
        while st:
            c = st.pop(); comp.append(c.index)
            for e in c.edges:
                for g in e.link_faces:
                    if g.index not in seen: seen.add(g.index); st.append(g)
        parts.append(comp)
    bm.free(); return parts

def sub_object(src, face_ids, name, xf, tags=None):
    """copy of the listed faces of src (positions through xf, UVs kept) as a new object; tags (one int per face) are kept
    in the face attribute 'part' (survives merging the seams)"""
    me = src.data; uvl = me.uv_layers.active.data
    vmap, verts, faces, uvs = {}, [], [], []
    for fi in face_ids:
        p = me.polygons[fi]; f = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in vmap: vmap[vi] = len(verts); verts.append(xf(me.vertices[vi].co))
            f.append(vmap[vi]); uvs.append(tuple(uvl[li].uv))
        faces.append(f)
    o = mesh_obj(name, verts, faces, uvs)
    if tags is not None:
        a = o.data.attributes.new("part", 'INT', 'FACE')
        a.data.foreach_set("value", tags)
    return o

def load_px(path):
    im = bpy.data.images.load(path); w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)   # rows bottom -> top
    bpy.data.images.remove(im); return px

def save_px(px, path):
    h, w = px.shape[:2]; im = bpy.data.images.new("out", w, h, alpha=True)
    im.pixels = np.clip(px, 0, 1).ravel(); im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
    print("TEX", path, w, h)

def shrink(px, w, h):
    """box-filter resize (any factor) to w x h"""
    H, W = px.shape[:2]
    ys = (np.arange(h + 1) * H / h).astype(int); xs = (np.arange(w + 1) * W / w).astype(int)
    out = np.zeros((h, w, 4), np.float32)
    for j in range(h):
        for i in range(w):
            out[j, i] = px[ys[j]:max(ys[j + 1], ys[j] + 1), xs[i]:max(xs[i + 1], xs[i] + 1)].mean((0, 1))
    return out

def crop(px, box):
    H, W = px.shape[:2]; u0, u1, v0, v1 = box
    return px[int(round(v0 * H)):int(round(v1 * H)), int(round(u0 * W)):int(round(u1 * W))].copy()

def remap_uv(obj, box):
    """UVs (u mod 1) inside box -> 0..1 of the cropped picture"""
    u0, u1, v0, v1 = box
    for d in obj.data.uv_layers.active.data:
        u = d.uv.x % 1.0 if not (u0 <= d.uv.x <= u1) else d.uv.x
        d.uv = ((u - u0) / (u1 - u0), (d.uv.y - v0) / (v1 - v0))

def decimate(obj, tris):
    n = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if n <= tris: return
    m = obj.modifiers.new("dec", 'DECIMATE'); m.ratio = tris / n
    select_only([obj]); bpy.ops.object.modifier_apply(modifier=m.name)

def fit_headgear(obj, fit, top_key):
    vs = [v.co for v in obj.data.vertices]
    mn = Vector([min(v[i] for v in vs) for i in range(3)]); mx = Vector([max(v[i] for v in vs) for i in range(3)])
    s = fit["width"] / (mx.x - mn.x)
    zc = (mn.z + mx.z) / 2; xc = (mn.x + mx.x) / 2
    for v in obj.data.vertices:
        p = (v.co - Vector((xc, 0, zc))) * s
        y = p.y - mx.y * s + fit["top"] if top_key == "top" else p.y - mn.y * s + fit["bottom"]
        v.co = Vector((p.x, y, p.z + fit["zc"]))
    obj.data.update()

# ---------------------------------------------------------------- 1. body
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=A(SRC["body"]))
src = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
to_game = lambda co: (co.x * SCALE, co.y * SCALE, co.z * SCALE)   # the OBJ's own axes are already the game's (y up, faces +z)
parts = split_loose(src)
parts.sort(key=len, reverse=True)
body_ids, body_tags, kit_ids = [], [], []
# body pieces: 0 = the biggest (torso with the tunic skirt, arms, head), 1 = the legs, 2 = the hands. The game maps the
# uniform by the bone that moves each vertex most, but the tunic skirt rides the thigh bones: piece 0 keeps it on the tunic.
for k, ids in enumerate(parts):
    vs = [src.data.vertices[vi].co * SCALE for fi in ids for vi in src.data.polygons[fi].vertices]
    minx, miny = min(abs(v.x) for v in vs), min(v.y for v in vs)
    if k < 2 or minx > PARTS["hands_minX"]: body_ids += ids; body_tags += [min(k, 2)] * len(ids)
    elif miny > PARTS["headgear_minY"]: pass
    else: kit_ids += ids
body = sub_object(src, body_ids, "Body", to_game, body_tags)
kit = sub_object(src, kit_ids, "Kit", to_game)
bpy.data.objects.remove(src)
for o in (body, kit):   # merge the seams the OBJ split (smoothing groups) so weights and normals stay together
    select_only([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0005); bpy.ops.object.mode_set(mode='OBJECT')
print("BODY", len(body.data.polygons), "faces; KIT", len(kit.data.polygons), "faces")

# ---------------------------------------------------------------- 2. skeleton on the source pose
mir = lambda p: (-p[0], p[1], p[2])
J = {}
for n, p in JOINTS.items():
    J[n] = Vector(p)
    if n.startswith("Left"): J["Right" + n[4:]] = Vector(mir(p))
# finger joints: the T-pose offsets turned with the hand onto the source's arm direction
for s, sg in (("Left", 1), ("Right", -1)):
    d = (J[s + "Hand"] - J[s + "Arm"]).normalized()
    R = Vector((sg, 0, 0)).rotation_difference(d).to_matrix()
    for f, pts in FINGERS.items():
        for i, o in enumerate(pts):
            J["%sHand%s%d" % (s, f, i + 1)] = J[s + "Hand"] + R @ (Vector((o[0] * sg, o[1], o[2])) * FINGER_SCALE)
# hierarchy (parents before children), the same names and order as before
HIER = [("Hips", None), ("Spine", "Hips"), ("Spine1", "Spine"), ("Spine2", "Spine1"), ("Neck", "Spine2"), ("Head", "Neck"), ("HeadTop_End", "Head")]
for s in ("Left", "Right"):
    HIER += [(s + "Shoulder", "Spine2"), (s + "Arm", s + "Shoulder"), (s + "ForeArm", s + "Arm"), (s + "Hand", s + "ForeArm")]
    for f in ("Thumb", "Index", "Middle"):
        HIER += [("%sHand%s%d" % (s, f, i), "%sHand%s%d" % (s, f, i - 1) if i > 1 else s + "Hand") for i in range(1, 5)]
for s in ("Left", "Right"):
    HIER += [(s + "UpLeg", "Hips"), (s + "Leg", s + "UpLeg"), (s + "Foot", s + "Leg"), (s + "ToeBase", s + "Foot"), (s + "ToeBase".replace("Base", "_End"), s + "ToeBase")]
MAIN_CHILD = {"Hips": "Spine", "Spine2": "Neck", "LeftHand": "LeftHandMiddle1", "RightHand": "RightHandMiddle1"}

arm_data = bpy.data.armatures.new("Armature"); arm = bpy.data.objects.new("Armature", arm_data)
bpy.context.scene.collection.objects.link(arm)
select_only([arm]); bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for n, par in HIER:
    b = arm_data.edit_bones.new(n); b.head = J[n]; eb[n] = b
    if par: b.parent = eb[par]
for n, par in HIER:
    kids = [c for c, p in HIER if p == n]
    child = MAIN_CHILD.get(n, kids[0] if kids else None)
    tail = J[child] if child else J[n] + (J[n] - J[par]).normalized() * 0.04
    if (tail - J[n]).length < 1e-3: tail = J[n] + Vector((0, 0.03, 0))
    eb[n].tail = tail
bpy.ops.object.mode_set(mode='OBJECT')

# automatic weights on the body; the kit copies the weights of the nearest torso / leg vertex (rides on the belt)
select_only([body, arm], active=arm)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
bnames = [n for n, _ in HIER]
gidx = {g.index: g.name for g in body.vertex_groups}
unweighted = [v.index for v in body.data.vertices if not any(g.weight > 0 for g in v.groups)]
print("UNWEIGHTED body verts", len(unweighted))
# hands: rebuild the weights of every vertex the hand bones move (automatic weights let the thumb take half the palm,
# which twisted the whole mitt when the thumb curled)
VG = body.vertex_groups
for s in ("Left", "Right"):
    wrist = J[s + "Hand"]; d = (wrist - J[s + "Arm"]).normalized()
    side_ax = Vector((0, 0, 1)) - d * d.z; side_ax.normalize()   # across the hand, towards the thumb (forward)
    chains = {f: [(J["%sHand%s%d" % (s, f, i)] - wrist).dot(d) for i in range(1, 5)] for f in ("Index", "Middle")}
    mid = ((J[s + "HandIndex1"] - wrist).dot(side_ax) + (J[s + "HandMiddle1"] - wrist).dot(side_ax)) / 2
    fam = [g.index for g in VG if g.name.startswith(s + "Hand")]
    for v in body.data.vertices:
        hw = sum(g.weight for g in v.groups if g.group in fam)
        if hw <= 0: continue
        for gi in fam: VG[gi].remove([v.index])
        rel = v.co - wrist; along = rel.dot(d)
        t = min(1.0, max(0.0, (along - KNUCKLE) / KNUCKLE_BLEND))
        VG[s + "Hand"].add([v.index], hw * (1 - t), 'REPLACE')
        if t > 0:
            f = "Index" if rel.dot(side_ax) > mid else "Middle"
            k = max([i for i in range(3) if along >= chains[f][i]] or [0])
            VG["%sHand%s%d" % (s, f, k + 1)].add([v.index], hw * t, 'ADD')
gidx = {g.index: g.name for g in body.vertex_groups}
kd = kdtree.KDTree(len(body.data.vertices)); ok = []
for v in body.data.vertices:
    gs = sorted(((g.weight, gidx[g.group]) for g in v.groups), reverse=True)
    if gs and not any(t in gs[0][1] for t in ("Arm", "Hand", "Shoulder")): kd.insert(v.co, v.index); ok.append(v.index)
kd.balance()
for n in bnames: kit.vertex_groups.new(name=n)
for v in kit.data.vertices:
    _, vi, _ = kd.find(v.co)
    for g in body.data.vertices[vi].groups:
        if g.weight > 0: kit.vertex_groups[gidx[g.group]].add([v.index], g.weight, 'REPLACE')
mod = kit.modifiers.new("arm", 'ARMATURE'); mod.object = arm; kit.parent = arm

# ---------------------------------------------------------------- T-pose: raise the arms straight out sideways
select_only([arm]); bpy.ops.object.mode_set(mode='POSE')
for s, sg in (("Left", 1), ("Right", -1)):
    pb = arm.pose.bones[s + "Arm"]; h = J[s + "Arm"]
    d = (J[s + "Hand"] - h).normalized()
    R = d.rotation_difference(Vector((sg, 0, 0))).to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(h) @ R @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT'); bpy.context.view_layer.update()
REST = {n: arm.pose.bones[n].head.copy() for n in bnames}
for n in ("LeftArm", "LeftHand", "LeftHandMiddle4", "RightHand", "Head", "LeftFoot"): print("REST", n, tuple(round(x, 3) for x in REST[n]))

# ---------------------------------------------------------------- 3. headgear
def headgear_from(path_obj=None, blend=None, keep=None, drop_small=True):
    if path_obj:
        bpy.ops.wm.obj_import(filepath=path_obj)
        objs = [o for o in bpy.context.selected_objects if o.type == 'MESH']
        for o in objs:   # use the file's own axes (Y up, faces +z: the game's), not the importer's turn
            o.matrix_world = Matrix.Identity(4)
        objs = [o for o in objs if keep is None or o.name.startswith(keep)]
        for o in bpy.context.selected_objects:
            if o not in objs: bpy.data.objects.remove(o)
    else:
        with bpy.data.libraries.load(blend) as (src_d, dst_d): dst_d.objects = [n for n in src_d.objects]
        objs = []
        for o in dst_d.objects:
            if o is None or o.type != 'MESH': continue
            bpy.context.scene.collection.objects.link(o); objs.append(o)
        for o in objs:   # Blender axes (z up, faces -y) -> game axes
            Mw = o.matrix_world.copy(); o.parent = None
            G = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
            o.data.transform(G @ Mw); o.matrix_world = Matrix.Identity(4)
            o.modifiers.clear()
    if len(objs) > 1:
        select_only(objs); bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active if len(objs) > 1 else objs[0]
    # weld (the OBJ from dae_to_obj.py has every face apart), then drop the small loose bits (badge, cord, buttons, rivets):
    # they would collapse into slivers when decimated
    vs = [v.co for v in o.data.vertices]
    diag = (Vector([max(v[i] for v in vs) for i in range(3)]) - Vector([min(v[i] for v in vs) for i in range(3)])).length
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=diag * 2e-4)
    bm.faces.ensure_lookup_table(); seen, drop = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        st, comp = [f], []; seen.add(f.index)
        while st:
            c = st.pop(); comp.append(c)
            for e in c.edges:
                for g in e.link_faces:
                    if g.index not in seen: seen.add(g.index); st.append(g)
        pv = [v.co for c in comp for v in c.verts]
        size = Vector([max(v[i] for v in pv) for i in range(3)]) - Vector([min(v[i] for v in pv) for i in range(3)])
        mid = sorted(size)[1]   # a cord is long but thin both ways: its middle size is small
        if drop_small and (size.length < diag * 0.3 or mid < diag * 0.12): drop += comp
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    bm.to_mesh(o.data); bm.free(); o.data.update()
    print("HEADGEAR", o.name, len(o.data.polygons), "faces after weld and clean-up")
    return o

helmet = headgear_from(path_obj=A(SRC["helmet"]), keep=SRC["helmetKeep"], drop_small=False)   # rivets already left out by name; small faces here are the shell
decimate(helmet, HEADGEAR_TRIS["helmet"]); fit_headgear(helmet, HELMET_FIT, "top"); helmet.name = "Helmet"
cap = headgear_from(blend=A(SRC["cap"]))
decimate(cap, HEADGEAR_TRIS["cap"]); fit_headgear(cap, CAP_FIT, "bottom"); cap.name = "Cap"
for o in (helmet, cap):
    o.vertex_groups.new(name="Head").add([v.index for v in o.data.vertices], 1.0, 'REPLACE')

# ---------------------------------------------------------------- 4. export
index = {n: i for i, n in enumerate(bnames)}
skel = [{"name": n, "parent": index[p] if p else -1, "pos": [round(x, 5) for x in REST[n]]} for n, p in HIER]

def in_box(uv, box):
    u = uv[0] % 1.0
    return box[0] <= u <= box[1] and box[2] <= uv[1] <= box[3]

def export(o, pick=None, uv_box=None, mat="uniform"):
    """o's triangles (deformed by the T-pose when it has an armature modifier) -> game mesh dict. pick(tri UVs) filters."""
    dg = bpy.context.evaluated_depsgraph_get(); eo = o.evaluated_get(dg); me = eo.to_mesh()
    me.calc_loop_triangles()
    src_me = o.data; gname = {g.index: g.name for g in o.vertex_groups}
    uvl = me.uv_layers.active.data
    P, N, U, Jn, Wt, PT = array('f'), array('f'), array('f'), array('f'), array('f'), array('f')
    cn = me.corner_normals
    part = me.attributes.get("part")
    for tri in me.loop_triangles:
        uvs = [tuple(uvl[li].uv) for li in tri.loops]
        if pick and not pick(uvs): continue
        tag = float(part.data[tri.polygon_index].value) if part else 0.0
        for li, uv in zip(tri.loops, uvs):
            vi = me.loops[li].vertex_index; v = me.vertices[vi]
            P.extend(v.co); N.extend(cn[li].vector.normalized()); PT.append(tag)
            if uv_box:
                u0, u1, v0, v1 = uv_box; u = uv[0] % 1.0
                uv = ((u - u0) / (u1 - u0), (uv[1] - v0) / (v1 - v0))
            U.extend(uv)
            ws = sorted(((g.weight, index[gname[g.group]]) for g in src_me.vertices[vi].groups if g.weight > 0.01 and gname.get(g.group) in index), reverse=True)[:4]
            if not ws: ws = [(1.0, index["Hips"])]
            tot = sum(w for w, _ in ws)
            ws = [(w / tot, j) for w, j in ws] + [(0.0, 0)] * (4 - len(ws))
            Jn.extend(float(j) for _, j in ws); Wt.extend(w for w, _ in ws)
    eo.to_mesh_clear()
    print("MESH", mat, len(P) // 9, "tris")
    b64 = lambda a: base64.b64encode(a.tobytes()).decode()
    out = {"mat": mat, "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U), "skin": b64(Jn), "wt": b64(Wt)}
    if part: out["part"] = b64(PT)   # per vertex: source body piece (0 torso + arms + head, 1 legs, 2 hands)
    return out

is_face = lambda uvs: all(in_box(uv, FACE_UV) for uv in uvs)
meshes = [
    export(body, pick=lambda uvs: not is_face(uvs), mat="uniform"),
    export(body, pick=is_face, uv_box=FACE_UV, mat="face"),
    export(kit, uv_box=KIT_UV, mat="kit"),
    export(helmet, mat="helmet"),
    export(cap, mat="cap"),
]

# ---------------------------------------------------------------- 5. textures
os.makedirs(PACK, exist_ok=True)
# face shadow: rasterise the face triangles in the face picture's UV space with their height, darken by height
dg = bpy.context.evaluated_depsgraph_get(); eb_ = body.evaluated_get(dg); bme = eb_.to_mesh(); bme.calc_loop_triangles()
buv = bme.uv_layers.active.data
FW, FH = 256, 256   # raster size (the face box is 256 x 256 sheet pixels), shrunk to TEX["face"] after
shade = np.full((FH, FW), -1.0, np.float32)
u0, u1, v0, v1 = FACE_UV
for tri in bme.loop_triangles:
    uvs = [tuple(buv[li].uv) for li in tri.loops]
    if not is_face(uvs): continue
    pts = [(((uv[0] % 1.0) - u0) / (u1 - u0) * FW, (uv[1] - v0) / (v1 - v0) * FH) for uv in uvs]
    ys = [bme.vertices[bme.loops[li].vertex_index].co.y for li in tri.loops]
    (x0, y0), (x1, y1), (x2, y2) = pts
    den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    if abs(den) < 1e-9: continue
    for py in range(max(0, int(min(y0, y1, y2)) - 1), min(FH, int(max(y0, y1, y2)) + 2)):
        for px in range(max(0, int(min(x0, x1, x2)) - 1), min(FW, int(max(x0, x1, x2)) + 2)):
            cx, cy = px + 0.5, py + 0.5
            a = ((y1 - y2) * (cx - x2) + (x2 - x1) * (cy - y2)) / den
            b = ((y2 - y0) * (cx - x2) + (x0 - x2) * (cy - y2)) / den
            c = 1 - a - b
            if min(a, b, c) < -0.02: continue
            y = a * ys[0] + b * ys[1] + c * ys[2]
            t = min(1, max(0, (y - SHADE_Y0) / (SHADE_Y1 - SHADE_Y0))); t = t * t * (3 - 2 * t)
            shade[py, px] = max(shade[py, px], SHADE_LOW + (SHADE_DARK - SHADE_LOW) * t) if shade[py, px] >= 0 else SHADE_LOW + (SHADE_DARK - SHADE_LOW) * t
eb_.to_mesh_clear()
for _ in range(6):   # grow into the uncovered texels so nearest filtering never picks an unshaded edge
    m = shade < 0
    if not m.any(): break
    g = shade.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        nb = np.roll(np.roll(shade, dy, 0), dx, 1); fill = m & (nb >= 0) & (g < 0); g[fill] = nb[fill]
    shade = g
shade[shade < 0] = SHADE_DARK
for k, f in enumerate(SRC["faces"]):
    px = crop(load_px(A(f)), FACE_UV)
    px = shrink(px, FW, FH); px[..., :3] *= shade[..., None]; px[..., 3] = 1
    save_px(shrink(px, *TEX["face"]), os.path.join(PACK, "soldier_face_%d.png" % k))
kp = crop(load_px(A(SRC["kitSheet"])), KIT_UV); kp[..., 3] = 1
save_px(shrink(kp, *TEX["kit"]), os.path.join(PACK, "soldier_kit.png"))
for key, files in (("helmet", SRC["helmetTex"]), ("cap", SRC["capTex"])):
    col = load_px(A(files[0])); ao = load_px(A(files[1]))
    if ao.shape != col.shape: ao = shrink(ao, col.shape[1], col.shape[0])
    if key == "cap":   # the source albedo is near black (navy crown): brighten with a gamma curve, keeping its own colours (no tint in the game)
        col[..., :3] = np.clip(col[..., :3] * np.sqrt(ao[..., :3]), 0, 1) ** CAP_GAMMA
    else:
        col[..., :3] *= ao[..., :3]
    col[..., 3] = 1
    save_px(shrink(col, *TEX[key]), os.path.join(PACK, "soldier_%s.png" % key))

with open(OUT, "w") as fh:
    json.dump({"bones": skel, "meshes": meshes, "body": BODY, "faces": len(SRC["faces"]), "src": os.path.basename(SRC["body"])}, fh)
print("DONE", OUT, len(skel), "bones")
