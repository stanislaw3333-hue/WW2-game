import bpy, bmesh, sys, json, base64, math
import numpy as np
from array import array
from mathutils import Vector, Matrix

# Bakes single sandbags from ../courtyard-assets/models/Environment/sandbag-wall-24mb.zip (unpack into a scratch folder first):
#   blender -b --factory-startup -P tools/bake_sandbag.py -- OUT.json source/03.fbx textures/BaseColor.png OUT_TEX.png
# The pack is one 8 m wall of 21 separate bags (each ~8.9k triangles, the same UV layout). Three of them are kept as variants
# (BAGS), each decimated to RATIO, laid flat and centred on the origin: long side along game x, bottom at y = 0.
# The game stacks them along any line (world/props.js sandbagLine). Texture: BaseColor scaled to 1024 px (the normal and
# roughness maps are not used: the game's materials have no use for them).
# Output: {"meshes": [{"name": "bag0".., "mat": "bag", pos/nrm/uv base64 Float32}]}, game axes (metres, +Y up).
argv = sys.argv[sys.argv.index("--") + 1:]
OUT, SRC, TEX_IN, TEX_OUT = argv[:4]
BAGS = ["Cube", "Cube_1", "Cube_16"]   # three bags lying flat in the bottom row (no tilt)
RATIO = 0.05                            # ~445 triangles per bag
TEX = 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=SRC)
meshes = []
for name in BAGS:
    o = bpy.data.objects[name]
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4); o.modifiers.clear()
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(o.data); bm.free()
    d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = RATIO; d.use_collapse_triangulate = True
    o.modifiers.new("tri", 'TRIANGULATE')
    dg = bpy.context.evaluated_depsgraph_get()
    me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles()
    uvl = me.uv_layers.active.data
    axes = lambda v: Vector((v.x, v.z, -v.y))   # Blender z-up -> game y-up
    pts = [axes(v.co) for v in me.vertices]
    c = Vector(((min(p.x for p in pts) + max(p.x for p in pts)) / 2, min(p.y for p in pts), (min(p.z for p in pts) + max(p.z for p in pts)) / 2))
    P, N, U = array('f'), array('f'), array('f')
    for tri in me.loop_triangles:
        for li in tri.loops:
            p = axes(me.vertices[me.loops[li].vertex_index].co) - c
            n = axes(tri.normal).normalized() if not tri.use_smooth else axes(me.vertices[me.loops[li].vertex_index].normal).normalized()
            P.extend(p); N.extend(n); U.extend(uvl[li].uv)
    b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
    meshes.append({"name": "bag%d" % len(meshes), "mat": "bag", "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U)})
    q = [p - c for p in pts]
    print("BAG", name, "tris", len(me.loop_triangles), "size", [round(max(p[i] for p in q) - min(p[i] for p in q), 3) for i in range(3)])
with open(OUT, "w") as f: json.dump({"meshes": meshes}, f)

im = bpy.data.images.load(TEX_IN); im.scale(TEX, TEX)
px = np.array(im.pixels[:], dtype=np.float32).reshape(TEX, TEX, 4); px[..., 3] = 1
out = bpy.data.images.new("bag", TEX, TEX, alpha=False); out.pixels[:] = px.ravel()
out.filepath_raw = TEX_OUT; out.file_format = 'PNG'; out.save()
print("DONE", OUT)
