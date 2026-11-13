import bpy, bmesh, sys, json, base64, math
import numpy as np
from array import array
from mathutils import Vector, Matrix

# Bakes the courtyard lamps from ../courtyard-assets/models/Environment (zips, unpack into a scratch folder first):
#   blender -b --factory-startup -P tools/bake_lamps.py -- pole OUT.json POSTE.obj OUT_TEX.png
#       light-pole.zip -> source/Poste+material.zip -> poste_01.obj. The pack has no colour texture (only opacity / emission masks), so
#       the picture is a plain dark iron 16 px square. Only the metal stand is kept (everything above z 7.35: the old bracket and
#       lantern are cut off); the street lamp's lantern is the wall lamp's ("head" below).
#   blender -b --factory-startup -P tools/bake_lamps.py -- wall OUT.json streetWallLamp_low.fbx OUT_TEX.png
#   blender -b --factory-startup -P tools/bake_lamps.py -- head OUT.json streetWallLamp_low.fbx SCRATCH_TEX.png
#       street-wall-lamp.zip -> source/streetWallLamp.rar (WinRAR UnRAR.exe) -> tex2/. Texture: notGlass albedo + emission (1024 px).
#       The glass pane is dropped (the game's materials only alpha-cut), so the bulb shows through the frame.
#       "wall" is the whole lamp (bracket arm and wall plate included); "head" is the same lantern with the arm, plate and bolts cut off,
#       for the top of the street lamp stand. Both share one picture (lamp_wall_tex.png); the "head" run's picture is thrown away.
# Output: base64 Float32 pos/nrm/uv per mesh key (as bake_guns.py), game axes (metres, +Y up).
#   pole: base centred on the origin, foot at y = 0, the stand's top at ~3.12 m.
#   wall: the plate's back face at z = 0, the lamp reaching out along +Z, centred on the glass in y, ~0.55 m tall.
#   head: the lantern standing on its own: its bottom knob at y = 0, on the vertical axis, ~0.63 m tall.
argv = sys.argv[sys.argv.index("--") + 1:]
NAME, OUT, SRC, TEX_OUT = argv[:4]

POLE_TOP_Z = 7.35   # pole (Blender z): faces above this are the old bracket and lantern, cut off
HEAD_AXIS_X = -0.245   # head (Blender x): the lantern's vertical axis (middle of its glass)
CFG = {
    # OBJ imported Z-up: foot at z ~ 0, 9.4 units tall, cross-arm along x. game = (x, z, -y)
    "pole": dict(axes=lambda v: Vector((v.x, v.z, -v.y)), height=4.0, tex=16, keep=None),
    # FBX imported as-is: up = +Y, the wall plate on the +X side, the lamp reaching toward -X. game = (z, y, -x)
    "wall": dict(axes=lambda v: Vector((v.z, v.y, -v.x)), scale=0.12, tex=1024, keep={"body_low", "bolt_low", "bulb_low", "bulbBody_low"}, ratio={"body_low": 0.5}),
    "head": dict(axes=lambda v: Vector((v.z, v.y, -(v.x - HEAD_AXIS_X))), scale=0.14, tex=1024, keep={"body_low", "bulb_low", "bulbBody_low"}, ratio={"body_low": 0.5}),
}[NAME]

bpy.ops.wm.read_factory_settings(use_empty=True)
if SRC.endswith(".fbx"): bpy.ops.import_scene.fbx(filepath=SRC)
else: bpy.ops.wm.obj_import(filepath=SRC)
objs = [o for o in bpy.data.objects if o.type == 'MESH' and (CFG["keep"] is None or o.name in CFG["keep"])]
for o in list(bpy.data.objects):
    if o not in objs: bpy.data.objects.remove(o)
for o in objs:
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4); o.modifiers.clear()
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(o.data); bm.free()
    o.data.set_sharp_from_angle(angle=math.radians(35))
    r = CFG.get("ratio", {}).get(o.name, 1.0)
    if r < 1:
        d = o.modifiers.new("dec", 'DECIMATE'); d.ratio = r; d.use_collapse_triangulate = True
    o.modifiers.new("tri", 'TRIANGULATE')
dg = bpy.context.evaluated_depsgraph_get()

def cut(c):
    """True for a face (Blender centroid c) that is thrown away"""
    if NAME == "pole": return c.z > POLE_TOP_Z
    if NAME == "head": return c.x > 0.85 or (c.y < -0.9 and c.x > 0.0)   # the wall plate / arm: right of the lantern, or the arm under its knob
    return False

tris = []
for o in objs:
    eo = o.evaluated_get(dg); me = eo.to_mesh(); me.calc_loop_triangles()
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    cn = me.corner_normals if hasattr(me, "corner_normals") else None
    for tri in me.loop_triangles:
        P = [me.vertices[me.loops[li].vertex_index].co for li in tri.loops]
        if cut(sum(P, Vector()) / 3): continue
        vs = []
        for li, p in zip(tri.loops, P):
            n = cn[li].vector if cn is not None else tri.normal
            uv = uvl[li].uv if uvl else (0.0, 0.0)
            if NAME == "pole": uv = (0.5, 0.5)
            vs.append((CFG["axes"](p), CFG["axes"](n).normalized(), (uv[0], uv[1])))
        tris.append(vs)

pts = [v[0] for vs in tris for v in vs]
if NAME == "pole":
    s = CFG["height"] / (9.396 + 0.076)    # the whole source pole is 9.47 units tall (the lantern is cut off, so scale by that known size)
    base = [p for p in pts if p.y < min(q.y for q in pts) + 0.1]
    off = Vector((-(min(p.x for p in base) + max(p.x for p in base)) / 2 * s, -min(p.y for p in pts) * s, -(min(p.z for p in base) + max(p.z for p in base)) / 2 * s))
elif NAME == "head":
    s = CFG["scale"]
    off = Vector((0, -min(p.y for p in pts) * s, 0))   # bottom knob at y = 0, axis on x = z = 0
else:
    s = CFG["scale"]
    # plate back face = the most -Z game point (the wall plate); lamp centre in y = the glass centre (bulb body middle)
    zmin = min(p.z for p in pts)
    off = Vector((0, -0.1 * s, -zmin * s))   # y: the glass spans -1.0 .. 1.18 in source, so its middle is ~0.1
place = lambda p: p * s + off

P, N, U = array('f'), array('f'), array('f')
for vs in tris:
    for p, n, uv in vs:
        P.extend(place(p)); N.extend(n); U.extend(uv)
b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
with open(OUT, "w") as f: json.dump({"meshes": [{"mat": "lamp", "count": len(P) // 3, "pos": b64(P), "nrm": b64(N), "uv": b64(U)}]}, f)
q = [place(p) for p in pts]
for i, a in enumerate("xyz"): print("BBOX", a, round(min(p[i] for p in q), 4), round(max(p[i] for p in q), 4))
print("TRIS", len(tris))

T = CFG["tex"]
if NAME == "pole":
    px = np.zeros((T, T, 4), dtype=np.float32); px[..., 3] = 1
    px[..., :3] = (0.2, 0.21, 0.2)                 # dark iron
else:
    def load(path, size):
        im = bpy.data.images.load(path); im.scale(size, size)
        return np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)
    base = SRC.rsplit("/", 1)[0] + "/streetWallLamp_low_notGlass_"
    px = load(base + "AlbedoTransparency.png", T); px[..., :3] = np.clip(px[..., :3] + load(base + "Emission.png", T)[..., :3], 0, 1); px[..., 3] = 1
out = bpy.data.images.new("lamp", T, T, alpha=False); out.pixels[:] = px.ravel()
out.filepath_raw = TEX_OUT; out.file_format = 'PNG'; out.save()
print("DONE", OUT)
