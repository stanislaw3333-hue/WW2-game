import bpy, bmesh, sys, os, json, base64
from array import array
from mathutils import Vector, Matrix
import numpy as np

# Bakes ONE extra headgear mesh, the old-style officer's cap (german-cap-outdated.zip), for the game's rig: same output format as the
# cap in tools/bake_rig.py, so the soldier rig does not need a re-bake. Used by types with `capModel: 'cap2'` (enemies/uniforms.js).
#   blender -b --factory-startup -P tools/bake_cap2.py -- src/models/soldier_cap2.json <extracted zip dir> src/pack src/models/soldier_rig.json
# <extracted zip dir> holds source/ger hat.blend and textures/ (g_cap_a_2.png albedo, g_hat_occlusion.png).
# The rig json is only read, for the index of the Head bone (every headgear vertex rides it).
argv = sys.argv[sys.argv.index("--") + 1:]
OUT, ASSETS, PACK, RIG = (os.path.abspath(p) for p in argv[:4])
BLEND = os.path.join(ASSETS, "source", "ger hat.blend")
TEX_ALBEDO, TEX_AO = os.path.join(ASSETS, "textures", "g_cap_a_2.png"), os.path.join(ASSETS, "textures", "g_hat_occlusion.png")
FIT = {"width": 0.185, "bottom": 1.655, "zc": 0.06}   # like CAP_FIT in bake_rig.py: width of the cap (m), height of its lower rim, z shift
TRIS = 420
GAMMA = 0.75          # the albedo is dark grey cloth: albedo * sqrt(AO), raised to this
TEX = (256, 256)
AXES = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))   # Blender (z up, faces -y) -> game (y up, faces +z)

bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(BLEND) as (src_d, dst_d): dst_d.objects = list(src_d.objects)
objs = []
for o in dst_d.objects:
    if o is not None and o.type == 'MESH':
        bpy.context.scene.collection.objects.link(o); objs.append(o)
for o in objs:
    Mw = o.matrix_world.copy(); o.parent = None
    o.data.transform(AXES @ Mw); o.matrix_world = Matrix.Identity(4); o.modifiers.clear()
for o in bpy.context.view_layer.objects: o.select_set(o in objs)
bpy.context.view_layer.objects.active = objs[0]
if len(objs) > 1: bpy.ops.object.join()
cap = bpy.context.view_layer.objects.active

# weld, drop the small loose bits (badge, buttons, cord)
vs = [v.co for v in cap.data.vertices]
size = lambda pts: Vector([max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3)])
diag = size(vs).length
bm = bmesh.new(); bm.from_mesh(cap.data)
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
    sz = size([v.co for c in comp for v in c.verts])
    if sz.length < diag * 0.3 or sorted(sz)[1] < diag * 0.12: drop += comp
bmesh.ops.delete(bm, geom=drop, context='FACES')
bm.to_mesh(cap.data); bm.free(); cap.data.update()
print("CAP2", len(cap.data.polygons), "faces after weld and clean-up", [round(x, 3) for x in size([v.co for v in cap.data.vertices])])

n = sum(len(p.vertices) - 2 for p in cap.data.polygons)
if n > TRIS:
    m = cap.modifiers.new("dec", 'DECIMATE'); m.ratio = TRIS / n
    bpy.ops.object.modifier_apply(modifier=m.name)

# fit on the head: width, lower rim height, centred on x / z
vs = [v.co for v in cap.data.vertices]
mn = Vector([min(v[i] for v in vs) for i in range(3)]); mx = Vector([max(v[i] for v in vs) for i in range(3)])
s = FIT["width"] / (mx.x - mn.x); zc = (mn.z + mx.z) / 2; xc = (mn.x + mx.x) / 2
for v in cap.data.vertices:
    p = (v.co - Vector((xc, 0, zc))) * s
    v.co = Vector((p.x, p.y - mn.y * s + FIT["bottom"], p.z + FIT["zc"]))
cap.data.update()

# export (same layout as bake_rig.py export(): pos, nrm, uv, skin, wt per triangle corner)
head = [b["name"] for b in json.load(open(RIG))["bones"]].index("Head")
me = cap.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles()
uvl = me.uv_layers.active.data; cn = me.corner_normals
P, N, U, Jn, Wt = array('f'), array('f'), array('f'), array('f'), array('f')
for tri in me.loop_triangles:
    for li in tri.loops:
        P.extend(me.vertices[me.loops[li].vertex_index].co); N.extend(cn[li].vector.normalized()); U.extend(uvl[li].uv)
        Jn.extend((float(head), 0.0, 0.0, 0.0)); Wt.extend((1.0, 0.0, 0.0, 0.0))
print("MESH cap2", len(P) // 9, "tris")
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
json.dump({"mat": "cap2", "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U), "skin": b64(Jn), "wt": b64(Wt)}, open(OUT, "w"))

# texture: albedo * sqrt(AO), brightened with a gamma curve, shrunk to PS1 size
def load_px(path, size):
    img = bpy.data.images.load(path); img.scale(*size)
    a = np.empty(size[0] * size[1] * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(size[1], size[0], 4)
col = load_px(TEX_ALBEDO, TEX); ao = load_px(TEX_AO, TEX)
col[..., :3] = np.clip(col[..., :3] * np.sqrt(ao[..., :3]), 0, 1) ** GAMMA; col[..., 3] = 1
out = bpy.data.images.new("cap2", *TEX, alpha=False); out.pixels.foreach_set(col.ravel()); out.filepath_raw = os.path.join(PACK, "soldier_cap2.png"); out.file_format = 'PNG'; out.save()
print("DONE", OUT)
