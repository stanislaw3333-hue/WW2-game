import bpy, bmesh, sys, json, base64, math, os, re, zipfile, tempfile, subprocess, importlib.util
import numpy as np
from array import array
from mathutils import Vector, Matrix

# Generic model import: any downloaded model -> a baked game prop in src/models/props/ (run through tools/import_model.mjs, which finds
# Blender, then rebuilds the prop list src/models/props/index.js). Direct use:
#   blender -b --factory-startup -P tools/import_model.py -- <model file or .zip> <name> <out dir> [key=value ...]
# Sources: .glb .gltf .fbx .obj .blend, or a .zip holding one (inner=<path in zip> picks which). Collada (.dae): convert with tools/dae_to_obj.py first.
# Options:
#   length=<m>  longest side across the ground becomes this long   height=<m>  height becomes this   scale=<s>  plain scale (default 1)
#   turn=<deg>  turn about the vertical after import (the front of a model faces game +Z, glTF's forward)
#   tris=<n>    triangle budget (default 30000): flat panels are merged first (no change of shape); only a model still over it is
#               decimated, never below 0.35 of its triangles (the quality floor)   ratio=<0.35..1> decimate to this share instead
#   tex=<px>    largest texture side (default 1024)   collide=circles|none (default circles)
#   drop=a,b,c* leave out parts by object name (the log's PARTS line lists them; c* = every name starting with c)
#   paint=0     a material with no picture stays one flat colour (default: worn paint in its colour, laid on from each face's side)
#   keep=a,b*   only these parts (the opposite of drop=)   cat=<name>  the editor's category (vehicles, structures, furniture_house, ...)
#   collide=walls  wall lines cut through the model 1 m up (buildings you walk into, planes) instead of a row of pillars
# Archives: .zip / .rar / .7z, also nested ones (zips in zips: Sketchfab "source" downloads); .rar/.7z unpack with Windows' tar.exe.
# Collada (.dae) is converted with tools/dae_to_obj.py (Blender 5 has no Collada importer). Missing texture files are looked up by
# name anywhere in the unpacked folder, and a material with no picture takes one named after it (<material>_BaseColor.png etc.).
# Each model: transforms applied, welded, flat panels merged, decimated only when over budget (parts under 40 triangles kept whole), triangulated; Blender (x, y, z up) -> game
# (x, z, -y), bottom at y 0, footprint centred. Textures: per material, the picture behind Base Color (x ambient occlusion and
# darkened where metallic when the material has them; alpha kept for cut-outs), or the flat base colour; one PNG per picture.
# Output: <name>.json {meshes: [{name, mat, count, pos, nrm, uv}], size: [x, y, z]}, <name>_<mat>.png, <name>.meta.json, <name>_thumb.png.

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, NAME, OUTDIR = argv[:3]
OPT = dict(a.split("=", 1) for a in argv[3:] if "=" in a)
num = lambda k, d=None: float(OPT[k]) if k in OPT else d
TEX = int(num("tex", 1024))

bpy.ops.wm.read_factory_settings(use_empty=True)

# ------------------------------------------------------------------ find and import the model
EXT = [".glb", ".gltf", ".fbx", ".obj", ".blend", ".dae"]
ARCH = (".zip", ".rar", ".7z")
TAR = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "tar.exe")   # bsdtar: reads rar and 7z
def unpack(arc, dest):
    os.makedirs(dest, exist_ok=True)
    if arc.lower().endswith(".zip"):
        with zipfile.ZipFile(arc) as z:
            for i in z.infolist():   # unpack safely: no absolute paths or .. in names
                p = os.path.normpath(i.filename)
                if p.startswith("..") or os.path.isabs(p): continue
                z.extract(i, dest)
    else: subprocess.run([TAR, "-xf", arc, "-C", dest], check=True, capture_output=True)   # bsdtar refuses .. and absolute paths
src, tmp = SRC, None
if src.lower().endswith(ARCH):
    tmp = tempfile.mkdtemp(prefix="model_")
    unpack(src, tmp)
    for _ in range(3):   # archives inside the archive (Sketchfab source/model.zip, source/x.rar)
        inner = [os.path.join(r, f) for r, _, fs in os.walk(tmp) for f in fs if f.lower().endswith(ARCH)]
        if not inner: break
        for arc in inner:
            try: unpack(arc, arc + "_x")
            except Exception as e: print("UNPACK failed", os.path.relpath(arc, tmp), e)
            os.remove(arc)
    found = []
    for root, _, files in os.walk(tmp):
        for f in files:
            if os.path.splitext(f)[1].lower() in EXT: found.append(os.path.join(root, f))
    if "inner" in OPT:
        found = [f for f in found if f.replace("\\", "/").endswith(OPT["inner"].replace("\\", "/"))]
    found.sort(key=lambda f: (EXT.index(os.path.splitext(f)[1].lower()), len(f)))
    print("MODELS IN ZIP", [os.path.relpath(f, tmp) for f in found])
    if not found: raise SystemExit("IMPORT ERROR: no .glb/.gltf/.fbx/.obj/.blend/.dae in the archive")
    src = found[0]
ext = os.path.splitext(src)[1].lower()
if ext == ".dae":   # Collada: to OBJ (+ .mtl with its pictures) first
    spec = importlib.util.spec_from_file_location("dae_to_obj", os.path.join(os.path.dirname(os.path.abspath(__file__)), "dae_to_obj.py"))
    d2o = importlib.util.module_from_spec(spec); spec.loader.exec_module(d2o)
    obj = os.path.splitext(src)[0] + "_dae.obj"; d2o.main(src, obj); src, ext = obj, ".obj"
groups_file = None
if ext == ".fbx":
    with open(src, "rb") as f: ascii_fbx = not f.read(23).startswith(b"Kaydara FBX Binary")
    if ascii_fbx:   # Blender reads binary FBX only: through tools/fbx_ascii_to_obj.py
        spec = importlib.util.spec_from_file_location("fbx_ascii_to_obj", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fbx_ascii_to_obj.py"))
        fa = importlib.util.module_from_spec(spec); spec.loader.exec_module(fa)
        obj = os.path.splitext(src)[0] + "_fbx.obj"; fa.main(src, obj); src, ext, groups_file = obj, ".obj", obj + ".groups.json"
if ext in (".glb", ".gltf"): bpy.ops.import_scene.gltf(filepath=src)
elif ext == ".fbx": bpy.ops.import_scene.fbx(filepath=src)
elif ext == ".obj": bpy.ops.wm.obj_import(filepath=src)
elif ext == ".blend":
    with bpy.data.libraries.load(src, link=False) as (a, b): b.objects = a.objects
    for o in b.objects:
        if o is not None: bpy.context.scene.collection.objects.link(o)
else: raise SystemExit("IMPORT ERROR: unsupported file " + src)
print("IMPORTED", src)
if groups_file and os.path.exists(groups_file):   # the converted file's object tree: empties for the parent chains
    empt = {}
    for on, chain in json.load(open(groups_file, encoding="utf8")).items():
        o = bpy.data.objects.get(on)
        if not o or not chain: continue
        par = None
        for i in range(len(chain)):
            key = "/".join(chain[:i + 1])
            if key not in empt:
                e = bpy.data.objects.new(chain[i], None); bpy.context.scene.collection.objects.link(e); e.parent = par; empt[key] = e
            par = empt[key]
        o.parent = par

def find_image(node_input, seen=None):
    """the first image texture feeding this socket, through any chain of nodes"""
    if not node_input or not node_input.is_linked: return None
    seen = seen or set()
    n = node_input.links[0].from_node
    if n in seen: return None
    seen.add(n)
    if n.type == 'TEX_IMAGE' and n.image: return n.image
    for i in n.inputs:
        im = find_image(i, seen)
        if im: return im
    return None
def principled(mat):
    if not mat or not mat.node_tree: return None
    return next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
# pictures the model file names but that sit elsewhere in the download (textures/ beside source/), found by file name
IMG = (".png", ".jpg", ".jpeg", ".tga", ".bmp", ".tif", ".tiff", ".webp")
look = tmp or os.path.dirname(os.path.abspath(src))
files, stems, loose = {}, {}, {}   # by file name, and by name without extension or punctuation ("Panzer II_x.png" finds Panzer_II_x.png, a.dds finds a.png)
for r_, _, fs in os.walk(look):
    for f in fs:
        if f.lower().endswith(IMG):
            files.setdefault(f.lower(), os.path.join(r_, f))
            stems.setdefault(re.sub(r"[^a-z0-9]", "", os.path.splitext(f)[0].lower()), os.path.join(r_, f))
            loose.setdefault(re.sub(r"\d+$", "", re.sub(r"[^a-z0-9]", "", os.path.splitext(f)[0].lower())), os.path.join(r_, f))   # x_DIFF01 for x_DIFF
for im in bpy.data.images:
    if im.source != 'FILE' or im.packed_file: continue
    if not os.path.exists(bpy.path.abspath(im.filepath)):
        fn = os.path.basename(im.filepath.replace("\\", "/")) or im.name
        hit = files.get(fn.lower()) or stems.get(re.sub(r"[^a-z0-9]", "", os.path.splitext(fn)[0].lower())) or stems.get(re.sub(r"[^a-z0-9]", "", re.sub(r"\.\d{3}$", "", os.path.splitext(fn)[0]).lower()))
        hit = hit or loose.get(re.sub(r"\d+$", "", re.sub(r"[^a-z0-9]", "", re.sub(r"\.\d{3}$", "", os.path.splitext(fn)[0]).lower())))
        if hit: im.filepath = hit; im.reload(); print("RELINK", im.name, "->", os.path.relpath(hit, look))
norm = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
# a material with no picture takes one from the download: named after it (<model>_<material>_BaseColor.jpeg), or sharing its name
# (material "Wings" -> Wings_splinter.jpeg), or the download's only colour picture (one-texture models whose file lost the link)
MAPS = re.compile(r"(normal|norm|nrm|nm|rough|roughness|metal|metallic|metalness|spec|specular|gloss|ao|occlusion|ambientocclusion|bump|height|disp|displacement|opacity|alpha|emission|emissive|emit|mask|orm|bm)$")
SUFFIX = ("basecolor", "basecolour", "diffuse", "albedo", "color", "colour", "diff", "col", "d")
colour = {}   # stem (no map suffix) -> file, colour pictures only
for f, p in sorted(files.items()):
    st = norm(os.path.splitext(os.path.splitext(f)[0])[0])
    if MAPS.search(st): continue
    for t in SUFFIX:
        if st.endswith(t) and len(st) > len(t) + 1: st = st[:-len(t)]; break
    colour.setdefault(st, p)
for mat in bpy.data.materials:
    bs = principled(mat)
    if not bs or bs.inputs["Base Color"].is_linked: continue
    k = norm(re.sub(r"\.\d{3}$", "", mat.name))
    hit = next((p for st, p in colour.items() if k and (st.endswith(k) or (len(k) >= 4 and k in st) or (len(st) >= 4 and st in k))), None)
    if not hit and len(set(colour.values())) == 1: hit = next(iter(colour.values()))
    if hit:
        n = mat.node_tree.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(hit, check_existing=True)
        mat.node_tree.links.new(n.outputs["Color"], bs.inputs["Base Color"]); print("AUTOTEX", mat.name, "->", os.path.relpath(hit, look))

bpy.context.view_layer.update()   # world placements of appended / parented parts are only worked out here
DROP = [d for d in OPT.get("drop", "").split(",") if d]   # parts left out by name (exact, or a name starting with one ending in *)
KEEP = [d for d in OPT.get("keep", "").split(",") if d]   # only these parts (same patterns)
match = lambda o, L: any(o.name == d or (d.endswith("*") and o.name.startswith(d[:-1])) for d in L)
KEEPSET = set(json.load(open(OPT["keepfile"], encoding="utf8"))) if "keepfile" in OPT else None   # one piece of a split pack: exact part names
dropped = lambda o: match(o, DROP) or (bool(KEEP) and not match(o, KEEP)) or (KEEPSET is not None and o.name not in KEEPSET)
print("PARTS", ", ".join(sorted(o.name for o in bpy.context.scene.objects if o.type == 'MESH')))
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.visible_get() and not dropped(o)]
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and dropped(o): o.hide_render = True; o.hide_set(True)
if not objs: raise SystemExit("IMPORT ERROR: no meshes")

if "list" in OPT:   # split mode, phase 1 (tools/import_model.mjs splitModel): the pieces of a pack or scene, written as JSON, nothing baked
    inset = set(objs)
    def meshes_under(o): return [m for m in [o, *o.children_recursive] if m in inset]
    level, own = [o for o in bpy.context.scene.objects if o.parent is None and meshes_under(o)], set()   # own: a mesh standing for itself only
    while len(level) == 1 and [c for c in level[0].children if meshes_under(c)]:   # one root (RootNode, a Unity scene): its children are the pieces
        r = level[0]; level = [c for c in r.children if meshes_under(c)]
        if r in inset: level.append(r); own.add(r)
    def box(ms):
        pts = [m.matrix_world @ Vector(c) for m in ms for c in m.bound_box]
        lo = [min(p[i] for p in pts) for i in range(3)]; hi = [max(p[i] for p in pts) for i in range(3)]
        return lo, hi
    groups = []
    for o in level:
        ms = [o] if o in own else meshes_under(o)
        lo, hi = box(ms)
        groups.append({"name": o.name, "parts": [m.name for m in ms], "tris": sum(len(p.vertices) - 2 for m in ms for p in m.data.polygons), "lo": lo, "hi": hi})
    base = lambda n: re.sub(r"(__\d+_|\.\d{3})$", "", n)   # copies: chair.001, chair__2_ -> chair (wood_01 stays wood_01)
    overlap = lambda a, b: all(a["lo"][i] <= b["hi"][i] + 0.01 and b["lo"][i] <= a["hi"][i] + 0.01 for i in range(3))
    groups.sort(key=lambda g: len(g["name"]))
    merged = []
    for g in groups:   # a part named after a bigger one and touching it (lockers_1_door_2 on lockers_1) belongs to it
        sub = lambda h: g["name"].lower().startswith(h["name"].lower()) and g["name"][len(h["name"]):][:1] in "_." and not re.fullmatch(r"__\d+_|[._ ]\d+", g["name"][len(h["name"]):])   # a copy (chair__2_, chair.001) is not a sub-part
        host = next((h for h in merged if len(g["name"]) > len(h["name"]) and sub(h)), None)
        if host and overlap(host, g):
            host["parts"] += g["parts"]; host["tris"] += g["tris"]
            host["lo"] = [min(host["lo"][i], g["lo"][i]) for i in range(3)]; host["hi"] = [max(host["hi"][i], g["hi"][i]) for i in range(3)]
        else: merged.append(g)
    vol = lambda g: max(1e-9, (g["hi"][0] - g["lo"][0]) * (g["hi"][1] - g["lo"][1]) * (g["hi"][2] - g["lo"][2]))
    def inside(a, b):   # the share of a's box inside b's
        d = [max(0, min(a["hi"][i], b["hi"][i]) - max(a["lo"][i], b["lo"][i])) for i in range(3)]
        return d[0] * d[1] * d[2] / vol(a)
    named = [g for g in merged if not re.search(r"(?i)^(object|mesh|box|cylinder|plane)\d*$|door", g["name"])]
    for g in [g for g in merged if g not in named]:   # unnamed bits (3ds Max Object034...) and doors belong to the piece that holds them
        host = max((h for h in named if vol(h) > vol(g)), key=lambda h: inside(g, h), default=None)
        if host and inside(g, host) > 0.6:
            host["parts"] += g["parts"]; host["tris"] += g["tris"]; merged.remove(g)
    seen, out = {}, []
    for g in merged:   # copies of one piece placed around a scene (chair.001, chair.002 with the same triangles) count once
        k = (base(g["name"]).lower(), g["tris"])
        if k in seen: seen[k]["copies"] += 1; continue
        g["copies"] = 1; seen[k] = g; out.append(g)
    lo, hi = box(objs)
    with open(OPT["list"], "w", encoding="utf8") as f: json.dump({"groups": out, "lo": lo, "hi": hi}, f)
    print("GROUPS", len(out), "pieces from", len(groups))
    if tmp: import shutil; shutil.rmtree(tmp, ignore_errors=True)
    raise SystemExit(0)
world = {o.name: o.matrix_world.copy() for o in objs}   # every part's place first: unparenting a part would move its children
for o in objs:
    o.data = o.data.copy(); o.data.transform(world[o.name])
for o in objs:
    o.parent = None; o.matrix_world = Matrix.Identity(4)
    for m in list(o.modifiers):
        if m.type in ('ARMATURE',): o.modifiers.remove(m)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(o.data); bm.free()

# ------------------------------------------------------------------ thumbnail (Workbench, textured), before decimation
def thumbnail():
    sc = bpy.context.scene
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    mid, r = (lo + hi) / 2, max((hi - lo).length / 2, 1e-3)
    cam = bpy.data.objects.new("thumbcam", bpy.data.cameras.new("thumbcam")); sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = r * 1.55
    d = Vector((1.0, -1.3, 0.8)).normalized(); cam.location = mid + d * r * 4
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.camera = cam
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = sc.render.resolution_y = 160; sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = os.path.join(OUTDIR, NAME + "_thumb.png")
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
try: thumbnail(); print("THUMB ok")
except Exception as e: print("THUMB failed:", e)

# ------------------------------------------------------------------ simplify, triangulate
# First flat panels are merged (planar dissolve: no change of shape, within picture and material borders). Only if the model is still
# over the triangle budget (tris=, default 30000) does an edge-collapse decimation follow, and never below MIN_RATIO of the triangles
# (the asset quality level, docs/baking.md: 0.35-0.7): harder cuts shred hard-surface models into spikes.
MIN_RATIO = 0.35
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
before = sum(tri(o) for o in objs)
for o in objs:
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.0), use_dissolve_boundaries=False, verts=bm.verts, edges=bm.edges, delimit={'MATERIAL', 'SEAM', 'UV', 'SHARP'})
    bm.to_mesh(o.data); bm.free()
print("SIMPLIFY planar", before, "->", sum(tri(o) for o in objs), "triangles")
big = [o for o in objs if tri(o) >= 40]
small_total = sum(tri(o) for o in objs if tri(o) < 40); big_total = sum(tri(o) for o in big)
budget = num("tris", 30000)
if "ratio" in OPT: ratio = min(1.0, num("ratio"))
else: ratio = min(1.0, (budget - small_total) / max(1, big_total))
if ratio < MIN_RATIO: print("SIMPLIFY ratio", round(ratio, 3), "raised to", MIN_RATIO, "(quality floor)"); ratio = MIN_RATIO
for o in objs:
    if o in big and ratio < 1:
        dm = o.modifiers.new("dec", 'DECIMATE'); dm.ratio = ratio; dm.use_collapse_triangulate = True
    o.modifiers.new("tri", 'TRIANGULATE')
dg = bpy.context.evaluated_depsgraph_get()
ev = []
for o in objs:
    e = o.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles(); ev.append((o, e, me))

# ------------------------------------------------------------------ axes, scale, origin
turn = math.radians(num("turn", 0)); ct, st = math.cos(turn), math.sin(turn)
def axes(v):   # Blender -> game (x, z, -y), then turned about the vertical
    x, y, z = v.x, v.z, -v.y
    return Vector((x * ct + z * st, y, -x * st + z * ct))
P = [axes(o.matrix_world @ v.co) for (o, _, me) in ev for v in me.vertices]
mnx, mxx = min(p.x for p in P), max(p.x for p in P); mny, mxy = min(p.y for p in P), max(p.y for p in P); mnz, mxz = min(p.z for p in P), max(p.z for p in P)
if "length" in OPT: sc = num("length") / max(1e-6, max(mxx - mnx, mxz - mnz))
elif "height" in OPT: sc = num("height") / max(1e-6, mxy - mny)
else: sc = num("scale", 1.0)
c = Vector(((mnx + mxx) / 2, mny, (mnz + mxz) / 2))

# ------------------------------------------------------------------ materials: one picture each
def readable(im):   # a picture whose file is missing (and was not found above) has no pixels: the material falls back to paint
    try: return im.size[0] > 0 and len(im.pixels) > 0
    except Exception: return False
def pixels(im, n):
    im = im.copy(); im.scale(n, n)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(n, n, 4); bpy.data.images.remove(im); return a

matkeys, mats_out = {}, {}   # material name -> key; key -> info
def key_for(mat):
    name = mat.name if mat else "__none__"
    if name in matkeys: return matkeys[name]
    bs = principled(mat)
    base = find_image(bs.inputs.get("Base Color")) if bs else None
    if base and not readable(base): print("TEX missing", base.name, "-> paint"); base = None
    sig = ("img", base.name) if base else ("col", tuple(round(x, 3) for x in (bs.inputs["Base Color"].default_value[:3] if bs else (mat.diffuse_color[:3] if mat else (0.6, 0.6, 0.6)))))
    for k, v in mats_out.items():
        if v["sig"] == sig: matkeys[name] = k; return k
    k = "m%d" % len(mats_out); matkeys[name] = k
    mats_out[k] = {"sig": sig, "mat": mat, "base": base, "bsdf": bs}
    return k

buckets, total = {}, 0
for o, e, me in ev:
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    for t in me.loop_triangles:
        slot = o.material_slots[t.material_index] if o.material_slots and t.material_index < len(o.material_slots) else None
        k = key_for(slot.material if slot else None)
        b = buckets.setdefault(k, (array('f'), array('f'), array('f')))
        flat = mats_out[k]["base"] is None
        fn = axes(t.normal)
        for li in t.loops:
            v = me.vertices[me.loops[li].vertex_index]
            gp = (axes(o.matrix_world @ v.co) - c) * sc
            b[0].extend(gp)
            nv = axes(o.matrix_world.to_3x3() @ (v.normal if t.use_smooth else t.normal)); nv.normalize(); b[1].extend(nv)
            if flat:   # no picture: the worn paint below is laid on from the side the face looks to, 2 m per repeat
                ax_, ay_, az_ = abs(fn.x), abs(fn.y), abs(fn.z)
                b[2].extend((gp.x / 2, gp.z / 2) if ay_ >= ax_ and ay_ >= az_ else (gp.z / 2, gp.y / 2) if ax_ >= az_ else (gp.x / 2, gp.y / 2))
            else: b[2].extend(uvl[li].uv if uvl else (0.5, 0.5))
        total += 1

b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")
meshes = [{"name": k, "mat": k, "count": len(v[0]) // 3, "pos": b64(v[0]), "nrm": b64(v[1]), "uv": b64(v[2])} for k, v in buckets.items()]
size = [round((mxx - mnx) * sc, 3), round((mxy - mny) * sc, 3), round((mxz - mnz) * sc, 3)]

meta_mats = {}
for k, m in mats_out.items():
    if k not in buckets: continue
    bs, base = m["bsdf"], m["base"]
    alpha = False
    if base:
        n = 1 << int(math.log2(max(8, min(TEX, max(base.size[0], base.size[1]) or TEX))))
        px = pixels(base, n)
        rgb = px[..., :3]
        if bs:
            ao = None
            for nd in m["mat"].node_tree.nodes:   # glTF imports put ambient occlusion into a "glTF Material Output" group's Occlusion input
                if nd.type == 'GROUP' and nd.inputs.get("Occlusion"): ao = find_image(nd.inputs["Occlusion"])
            if ao and readable(ao): rgb = rgb * (0.35 + 0.65 * pixels(ao, n)[..., :1])
            metal = find_image(bs.inputs.get("Metallic"))
            if metal and metal != base and readable(metal): rgb = rgb * (1 - 0.35 * pixels(metal, n)[..., 2:3])   # glTF metallic is the blue channel
            alpha = bool(bs.inputs["Alpha"].is_linked) or (m["mat"] is not None and getattr(m["mat"], "surface_render_method", "") == 'BLENDED' and float(px[..., 3].min()) < 0.5)
        a = px[..., 3:4] if alpha else np.ones((n, n, 1), np.float32)
    else:   # a flat colour: worn paint in that colour (mottled, with darker grime streaks running down), unless paint=0
        col = np.array(m["sig"][1] if m["sig"][0] == "col" else (0.6, 0.6, 0.6), np.float32)
        if OPT.get("paint", "1") == "0":
            n = 8; rgb = np.ones((n, n, 3), np.float32) * col
        else:
            # 1024 px of smooth, repeating wear (no pixel-sized speckle: at game distance that read as blocky noise)
            n = TEX; rng = np.random.default_rng(sum(ord(ch) * (i + 1) for i, ch in enumerate(k + NAME)))
            def smooth(cx, cy):   # tileable value noise: a cx x cy random grid, interpolated smoothly (and wrapped) to n x n
                g = rng.random((cy, cx)).astype(np.float32)
                ys, xs = np.arange(n) * cy / n, np.arange(n) * cx / n
                y0, x0 = np.floor(ys).astype(int), np.floor(xs).astype(int); ty, tx = ys - y0, xs - x0
                ty, tx = ty * ty * (3 - 2 * ty), tx * tx * (3 - 2 * tx)
                a, b = g[y0 % cy][:, x0 % cx], g[y0 % cy][:, (x0 + 1) % cx]; c, d = g[(y0 + 1) % cy][:, x0 % cx], g[(y0 + 1) % cy][:, (x0 + 1) % cx]
                top, bot = a + (b - a) * tx, c + (d - c) * tx
                return top + (bot - top) * ty[:, None]
            mott = sum(w * (smooth(c, c) - 0.5) for c, w in ((3, 0.5), (7, 0.3), (16, 0.15), (40, 0.06)))
            streak = smooth(48, 2) * np.linspace(0.35, 1.0, n, dtype=np.float32)[:, None]   # grime running down, stronger low on the panel
            lum = 1 + 0.16 * mott - 0.14 * np.clip(streak - 0.55, 0, 1) * 2.2
            rgb = np.clip(col * lum[..., None] + 0.01, 0, 1)
        a = np.ones((n, n, 1), np.float32)
    out = bpy.data.images.new(NAME + "_" + k, n, n, alpha=alpha)
    out.pixels[:] = np.concatenate([np.clip(rgb, 0, 1), a], axis=2).ravel()
    out.filepath_raw = os.path.join(OUTDIR, "%s_%s.png" % (NAME, k)); out.file_format = 'PNG'; out.save()
    meta_mats[k] = {"file": "%s_%s.png" % (NAME, k), "px": n, "alpha": alpha, "from": (base.name if base else "flat colour")}
    print("TEX", k, n, "px", meta_mats[k]["from"], "alpha" if alpha else "")

out = {"meshes": meshes, "size": size}
if OPT.get("collide") == "walls":   # wall lines: every steep triangle cut by the plane 1 m above the bottom, game metres [ax, az, bx, bz]
    cut, walls, seen = 1.0, [], set()
    for v in buckets.values():
        p = v[0]
        for t in range(0, len(p), 9):
            tr = [(p[t + 3 * i], p[t + 3 * i + 1], p[t + 3 * i + 2]) for i in range(3)]
            hits = []
            for i in range(3):
                a, b = tr[i], tr[(i + 1) % 3]
                if (a[1] - cut) * (b[1] - cut) < 0:
                    f = (cut - a[1]) / (b[1] - a[1]); hits.append((a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f))
            if len(hits) == 2 and math.dist(*hits) > 0.05:
                key = tuple(sorted(((round(hits[0][0], 1), round(hits[0][1], 1)), (round(hits[1][0], 1), round(hits[1][1], 1)))))
                if key not in seen: seen.add(key); walls.append([round(x, 3) for x in (*hits[0], *hits[1])])
    out["walls"] = walls; print("WALLS", len(walls), "lines 1 m up")
with open(os.path.join(OUTDIR, NAME + ".json"), "w") as f: json.dump(out, f)
meta = {"name": NAME, "size": size, "tris": total, "ratio": round(ratio, 3), "mats": meta_mats, "collide": OPT.get("collide", "circles"), "cat": OPT.get("cat", "misc"),
        "source": os.path.basename(SRC) + ((" : " + os.path.relpath(src, tmp)) if tmp else ""), "options": OPT,
        "thumb": os.path.exists(os.path.join(OUTDIR, NAME + "_thumb.png"))}
with open(os.path.join(OUTDIR, NAME + ".meta.json"), "w") as f: json.dump(meta, f, indent=1)
print("PROP", json.dumps({k: meta[k] for k in ("name", "size", "tris", "ratio")}))
if tmp:   # the unpacked copy is no longer needed
    import shutil; shutil.rmtree(tmp, ignore_errors=True)
