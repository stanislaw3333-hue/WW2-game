import bpy, bmesh, sys, json, base64, math, os
import numpy as np
from array import array
from mathutils import Vector

# Bakes the scenery vehicles (Vehicles/*.zip in ../courtyard-assets/models) into src/models/<name>.json + <name>_<mat>.png:
#   blender -b --factory-startup -P tools/bake_prop.py -- car|bike|tractor <scratch dir> <out dir>
# <scratch dir> holds the unpacked sources (see CFG for the exact paths). The two Collada ones go through tools/dae_to_obj.py first
# (Blender 5 has no Collada importer; it writes the material of each node as `usemtl`), with Blender's own python:
#   "<blender>/5.2/python/bin/python.exe" -I tools/dae_to_obj.py model.dae out.obj
# Each model: welded, decimated to about `tris` triangles (parts below 40 triangles are kept whole), scaled so its length is
# `length` metres, laid along game X with the bottom at y = 0 and the footprint centred. Game axes (+Y up).
# Textures: albedo x ambient occlusion (and darkened where metallic), scaled to `size` px; one picture per material.
# Output: {"meshes": [{"name", "mat": "<key>", "count", "pos", "nrm", "uv"}], "size": [x, y, z]}.
CFG = {
    "car": dict(src="destroyed-car-from-fps-creator-classic/source/x/destroyed_car.fbx", length=4.6, tris=0, flip=False,
                mats={"destroyed_car": dict(key="car", albedo="destroyed-car-from-fps-creator-classic/source/x/destoyed_car_D2.tga", size=1024)}),
    "bike": dict(src="triumph.obj", length=2.7, tris=12000, flip=False,
                 mats={"Same_Mat": dict(key="bike", albedo="1942-triumph-3hw/source/x/model/textures/Same Mat_albedo.jpg",
                                        ao="1942-triumph-3hw/source/x/model/textures/Same Mat_AO.jpg",
                                        metal="1942-triumph-3hw/source/x/model/textures/Same Mat_metallic.jpg", size=1024)}),
    "tractor": dict(src="tractor.obj", length=3.3, tris=22000, flip=False,
                    mats={m: dict(key=m.lower(), albedo="old-tractor-ferguson-te20/source/x/model/textures/%s_albedo.jpg" % m,
                                  ao="old-tractor-ferguson-te20/source/x/model/textures/%s_AO.jpg" % m,
                                  metal="old-tractor-ferguson-te20/source/x/model/textures/%s_metallic.jpg" % m, size=sz,
                                  recolor="tex_body.png" if m in ("Frame1", "Engine1", "Front1") else None)
                          for m, sz in [("Frame1", 1024), ("Engine1", 1024), ("Wheels1", 1024), ("Dash1", 512), ("Front1", 512)]}),
}
DIRT = {"bike": 0, "tractor": 0.6}   # how muddy each model is (0 clean .. 1 caked)
argv = sys.argv[sys.argv.index("--") + 1:]
NAME, SCRATCH, OUTDIR = argv[:3]
cfg = CFG[NAME]

bpy.ops.wm.read_factory_settings(use_empty=True)
src = os.path.join(SCRATCH, cfg["src"])
if src.endswith(".fbx"): bpy.ops.import_scene.fbx(filepath=src)
else: bpy.ops.wm.obj_import(filepath=src)
objs = [o for o in bpy.data.objects if o.type == 'MESH']
for o in objs:
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = o.matrix_world.__class__.Identity(4); o.modifiers.clear()
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(o.data); bm.free()

# decimation: parts of fewer than 40 triangles stay whole, the rest share one ratio that lands near the triangle budget
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
big = [o for o in objs if tri(o) >= 40]
small_total = sum(tri(o) for o in objs if tri(o) < 40)
big_total = sum(tri(o) for o in big)
ratio = 1.0 if not cfg["tris"] else min(1.0, max(0.02, (cfg["tris"] - small_total) / max(1, big_total)))
for o in big:
    if ratio < 1:
        d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = ratio; d.use_collapse_triangulate = True
    o.modifiers.new("tri", 'TRIANGULATE')
for o in objs:
    if o not in big: o.modifiers.new("tri", 'TRIANGULATE')
dg = bpy.context.evaluated_depsgraph_get()

# Blender (x, y, z up) -> game: the longer horizontal axis becomes game X
def collect():
    ev = []
    for o in objs:
        e = o.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles(); ev.append((o, e, me))
    return ev
ev = collect()
pts = [v.co for (_, _, me) in ev for v in me.vertices]
spanx = max(p.x for p in pts) - min(p.x for p in pts); spany = max(p.y for p in pts) - min(p.y for p in pts)
along_y = spany > spanx
def axes(v):
    gx, gy, gz = (v.y, v.z, v.x) if along_y else (v.x, v.z, -v.y)
    return Vector((-gx, gy, -gz)) if cfg["flip"] else Vector((gx, gy, gz))
P = [axes(p) for p in pts]
mnx, mxx = min(p.x for p in P), max(p.x for p in P); mnz, mxz = min(p.z for p in P), max(p.z for p in P); mny = min(p.y for p in P)
sc = cfg["length"] / (mxx - mnx)
c = Vector(((mnx + mxx) / 2, mny, (mnz + mxz) / 2))

buckets = {}
total = 0
for o, e, me in ev:
    uvl = me.uv_layers.active.data
    for t in me.loop_triangles:
        mname = o.material_slots[t.material_index].material.name if o.material_slots and o.material_slots[t.material_index].material else None
        mc = cfg["mats"].get(mname) or next(iter(cfg["mats"].values()))
        b = buckets.setdefault(mc["key"], (array('f'), array('f'), array('f')))
        flipw = cfg["flip"]
        for li in t.loops:
            v = me.vertices[me.loops[li].vertex_index]
            b[0].extend((axes(v.co) - c) * sc)
            nv = axes(v.normal if t.use_smooth else t.normal); nv.normalize()
            b[1].extend(nv); b[2].extend(uvl[li].uv)
        total += 1
uvs = [u for v in buckets.values() for u in v[2]]; print("UVRANGE", min(uvs), max(uvs))
b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
meshes = [{"name": k, "mat": k, "count": len(v[0]) // 3, "pos": b64(v[0]), "nrm": b64(v[1]), "uv": b64(v[2])} for k, v in buckets.items()]
size = [round((mxx - mnx) * sc, 3), round((max(p.y for p in P) - mny) * sc, 3), round((mxz - mnz) * sc, 3)]
with open(os.path.join(OUTDIR, NAME + ".json"), "w") as f: json.dump({"meshes": meshes, "size": size}, f)
print("PROP", NAME, "tris", total, "ratio", round(ratio, 3), "size", size, "along_y", along_y)

# textures
def load(rel, n):
    im = bpy.data.images.load(os.path.join(SCRATCH, rel)); im.scale(n, n)
    return np.array(im.pixels[:], dtype=np.float32).reshape(n, n, 4)[..., :3]
for mname, mc in cfg["mats"].items():
    n = mc["size"]
    px = load(mc["albedo"], n)
    if mc.get("ao"): px = px * (0.35 + 0.65 * load(mc["ao"], n)[..., :1])
    if mc.get("metal"): px = px * (1 - 0.35 * load(mc["metal"], n)[..., :1])
    if mc.get("recolor"):   # the grey paint becomes one solid colour: the middle of the given picture, with the existing shading kept
        im = bpy.data.images.load(os.path.join(SCRATCH, mc["recolor"])); w, h = im.size
        rc = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[h // 4:3 * h // 4, w // 4:3 * w // 4, :3].reshape(-1, 3).mean(axis=0)
        lum = px.mean(axis=2, keepdims=True); px = rc * (lum / lum.mean())
        print("RECOLOR", mc["key"], rc)
    amt = DIRT.get(NAME, 0) * (1.4 if mc['key'] == 'wheels1' else 1.0)
    if amt:   # mud: the pack's mud picture tiled over the atlas, brown-tinted, laid on in patches (a blurred random mask) over the colour
        im = bpy.data.images.load(os.path.join(SCRATCH, 'tex_mud.png')); w, h = im.size
        mud = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[..., :3]
        mud = np.tile(mud, (n // h, n // w, 1)) * np.array([1.6, 1.2, 0.8], np.float32)
        rng = np.random.default_rng(7); m = rng.random((24, 24)).astype(np.float32)
        m = np.kron(m, np.ones((n // 24 + 1, n // 24 + 1), np.float32))[:n, :n]
        for _ in range(3): m = (m + np.roll(m, 9, 0) + np.roll(m, -9, 0) + np.roll(m, 9, 1) + np.roll(m, -9, 1)) / 5
        m = np.clip((m - m.min()) / (m.max() - m.min()) * 1.6 - 0.2 + (amt - 0.5), 0, 1)[..., None] * min(1.0, amt + 0.25)
        px = px * (1 - m) + (px * 0.35 + mud * 0.65) * m
        print('DIRT', mc['key'], round(float(m.mean()), 2))
    out = bpy.data.images.new(mc["key"], n, n, alpha=False)
    rgba = np.concatenate([np.clip(px, 0, 1), np.ones((n, n, 1), np.float32)], axis=2)
    out.pixels[:] = rgba.ravel()
    out.filepath_raw = os.path.join(OUTDIR, "%s_%s.png" % (NAME, mc["key"])); out.file_format = 'PNG'; out.save()
    print("TEX", out.filepath_raw)
