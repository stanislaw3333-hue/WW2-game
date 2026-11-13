import bpy, bmesh, sys, os, json, base64, math
from array import array
from mathutils import Vector, Matrix
import numpy as np

# Bakes the officer's peaked cap (lowpoly-german-military-cap.zip: SS, Luftwaffe officer, colonel) for the game's rig, replacing the
# cap that tools/bake_rig.py bakes into soldier_rig.json. Why its own bake: the source is a 58k-face sculpt with automatic UVs (many
# small islands on a black sheet, a white cord strip in one corner). Decimating it to a few hundred triangles kept those UVs, so
# triangles spanning islands showed black holes and white seams, and the band above the peak broke open (the hair showed through).
# Here the cap is decimated moderately, unwrapped afresh, and the source's picture (albedo, cord piping and badge included) is baked
# from the full-detail cap onto the new UVs with Cycles, at 1024 px (the Kar98 / MP40 level).
#   blender -b --factory-startup -P tools/bake_cap.py -- src/models/soldier_cap.json <extracted zip dir> src/models/soldier_cap_tex.png src/models/soldier_rig.json
# <extracted zip dir> holds source/Sketchfab_2023_06_07_14_36_41.blend and textures/Muetze_baked_PBR_Diffuse.png.
# The rig json is only read, for the index of the Head bone (every vertex rides it). About a minute.
argv = sys.argv[sys.argv.index("--") + 1:]
OUT, ASSETS, OUT_TEX, RIG = (os.path.abspath(p) for p in argv[:4])
BLEND = os.path.join(ASSETS, "source", "Sketchfab_2023_06_07_14_36_41.blend")
TEX_ALBEDO = os.path.join(ASSETS, "textures", "Muetze_baked_PBR_Diffuse.png")
# (the zip's Ambient_Occlusion picture is not used: it is black over the whole crown and peak)
# fit on the head: crown width (m), height of the lower
# rim, z of the cap's centre
FIT = {"width": 0.237, "bottom": 1.664, "zc": 0.052}
TRIS = 2400            # low mesh (the source has 58k faces)
TEX = 1024
SAT, GAMMA = 0.35, 0.55   # colour: the source albedo is near black navy; keep SAT of its colour (rest grey), then brighten with GAMMA
EXTRUDE, RAY = 0.02, 0.04   # bake rays (m): start this far out from the low surface, reach this far back
AXES = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))   # Blender (z up, faces -y) -> game (y up, faces +z)

def select_only(objs, active):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    for o in bpy.context.view_layer.objects: o.select_set(o in objs)
    bpy.context.view_layer.objects.active = active

# ---------------------------------------------------------------- high: the source cap, in game axes and fitted on the head
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(BLEND) as (src_d, dst_d): dst_d.objects = list(src_d.objects)
objs = []
for o in dst_d.objects:
    if o is not None and o.type == 'MESH':
        bpy.context.scene.collection.objects.link(o); objs.append(o)
for o in objs:
    Mw = o.matrix_world.copy(); o.parent = None
    o.data.transform(AXES @ Mw); o.matrix_world = Matrix.Identity(4); o.modifiers.clear()
select_only(objs, objs[0])
if len(objs) > 1: bpy.ops.object.join()
hi = bpy.context.view_layer.objects.active; hi.name = "CapHigh"
vs = [v.co for v in hi.data.vertices]
size = lambda pts: Vector([max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3)])
diag = size(vs).length
bm = bmesh.new(); bm.from_mesh(hi.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=diag * 2e-4)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)   # the source faces point inwards: the bake would cast from inside and miss the badge
bm.to_mesh(hi.data); bm.free()
# fit: width, lower rim height, centred on x / z
mn = Vector([min(v.co[i] for v in hi.data.vertices) for i in range(3)]); mx = Vector([max(v.co[i] for v in hi.data.vertices) for i in range(3)])
s = FIT["width"] / (mx.x - mn.x); zc = (mn.z + mx.z) / 2; xc = (mn.x + mx.x) / 2
for v in hi.data.vertices:
    p = (v.co - Vector((xc, 0, zc))) * s
    v.co = Vector((p.x, p.y - mn.y * s + FIT["bottom"], p.z + FIT["zc"]))
hi.data.update()

# ---------------------------------------------------------------- low: copy, drop the small loose bits (badge, buttons, cord), decimate
lo = hi.copy(); lo.data = hi.data.copy(); lo.name = "Cap"; bpy.context.scene.collection.objects.link(lo)
bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table(); seen, drop = set(), []
for f in bm.faces:
    if f.index in seen: continue
    st, comp = [f], []; seen.add(f.index)
    while st:
        c = st.pop(); comp.append(c)
        for e in c.edges:
            for g in e.link_faces:
                if g.index not in seen: seen.add(g.index); st.append(g)
    sz = size([v.co for c in comp for v in c.verts])
    if sz.length < diag * s * 0.3 or sorted(sz)[1] < diag * s * 0.12:
        drop += comp
        if os.environ.get("CAP_DEBUG"): print("DROP", len(comp), "faces, centre", [round(sum(v.co[i] for c in comp for v in c.verts) / sum(len(c.verts) for c in comp), 3) for i in range(3)], "size", [round(x, 4) for x in sz])
bmesh.ops.delete(bm, geom=drop, context='FACES')
bm.to_mesh(lo.data); bm.free(); lo.data.update()
n = sum(len(p.vertices) - 2 for p in lo.data.polygons)
print("CAP", n, "tris after clean-up, high", len(hi.data.polygons), "faces")
select_only([lo], lo)
m = lo.modifiers.new("dec", 'DECIMATE'); m.ratio = TRIS / n; m.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=m.name)
bm = bmesh.new(); bm.from_mesh(lo.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(lo.data); bm.free()
lo.data.shade_smooth(); lo.data.set_sharp_from_angle(angle=math.radians(50))
# fresh UVs: one unwrap of the low mesh, islands kept apart so the bake margin covers every seam
while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
lo.data.uv_layers.new(name="bake")
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.012, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.012, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- bake the source picture from high onto low
def load_px(path):
    img = bpy.data.images.load(path); w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(h, w, 4), (w, h)
col, (w, h) = load_px(TEX_ALBEDO)
rgb = np.clip(col[..., :3], 0, 1)
lum = (rgb * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(-1, keepdims=True)
rgb = np.clip(lum + (rgb - lum) * SAT, 0, 1) ** GAMMA
src = bpy.data.images.new("capSrc", w, h, alpha=False, float_buffer=True)
src.pixels.foreach_set(np.concatenate([rgb, np.ones((h, w, 1), np.float32)], -1).ravel()); src.update(); src.pack()

def emit_mat(img, uv_name):
    mt = bpy.data.materials.new("capHigh"); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear()
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img; tx.interpolation = 'Linear'
    uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = uv_name
    em = nt.nodes.new("ShaderNodeEmission"); outn = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(uvn.outputs["UV"], tx.inputs["Vector"]); nt.links.new(tx.outputs["Color"], em.inputs["Color"]); nt.links.new(em.outputs["Emission"], outn.inputs["Surface"])
    return mt
hi.data.materials.clear(); hi.data.materials.append(emit_mat(src, hi.data.uv_layers.active.name))
out = bpy.data.images.new("capTex", TEX, TEX, alpha=False, float_buffer=True)
lm = bpy.data.materials.new("capLow"); lm.use_nodes = True; lnt = lm.node_tree
tn = lnt.nodes.new("ShaderNodeTexImage"); tn.image = out; lnt.nodes.active = tn
lo.data.materials.clear(); lo.data.materials.append(lm)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1
sc.render.bake.margin = 16; sc.render.bake.margin_type = 'EXTEND'
select_only([hi, lo], lo)
bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=EXTRUDE, max_ray_distance=RAY, margin=16)
a = np.empty(TEX * TEX * 4, np.float32); out.pixels.foreach_get(a); a = a.reshape(TEX, TEX, 4); a[..., 3] = 1
png = bpy.data.images.new("capPng", TEX, TEX, alpha=False); png.pixels.foreach_set(np.clip(a, 0, 1).ravel())
png.filepath_raw = OUT_TEX; png.file_format = 'PNG'; png.save()

# ---------------------------------------------------------------- export (same layout as bake_rig.py export(): pos, nrm, uv, skin, wt per triangle corner)
head = [b["name"] for b in json.load(open(RIG))["bones"]].index("Head")
me = lo.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); me.calc_loop_triangles()
uvl = me.uv_layers["bake"].data; cn = me.corner_normals
P, N, U, Jn, Wt = array('f'), array('f'), array('f'), array('f'), array('f')
for tri in me.loop_triangles:
    for li in tri.loops:
        P.extend(me.vertices[me.loops[li].vertex_index].co); N.extend(cn[li].vector.normalized()); U.extend(uvl[li].uv)
        Jn.extend((float(head), 0.0, 0.0, 0.0)); Wt.extend((1.0, 0.0, 0.0, 0.0))
pv = [me.vertices[i].co for i in range(len(me.vertices))]
print("MESH cap", len(P) // 9, "tris, bounds", [round(min(p[i] for p in pv), 3) for i in range(3)], [round(max(p[i] for p in pv), 3) for i in range(3)])
b64 = lambda x: base64.b64encode(x.tobytes()).decode()
json.dump({"mat": "cap", "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U), "skin": b64(Jn), "wt": b64(Wt)}, open(OUT, "w"))
print("DONE", OUT, OUT_TEX)
if os.environ.get("CAP_DEBUG"):   # debug: the graded source picture and the blend
    s8 = bpy.data.images.new("s8", 512, 512, alpha=False); src.scale(512, 512); s8.pixels.foreach_set(np.array(src.pixels[:], np.float32)); s8.filepath_raw = OUT_TEX + ".src.png"; s8.file_format = 'PNG'; s8.save()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_TEX + ".blend")
