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
#   up=x,y,z front=x,y,z  a model tilted in its file: these directions (game axes of a plain import) become up and front, before turn=
#   tris=<n>    triangle budget (default 30000): flat panels are merged first (no change of shape); only a model still over it is
#               decimated, never below 0.35 of its triangles (the quality floor)   ratio=<0.02..1> decimate to this share instead (below 0.35: dense downloads only)
#   tex=<px>    largest texture side (default 1024)   collide=circles|none (default circles)
#   drop=a,b,c* leave out parts by object name (the log's PARTS line lists them; c* = every name starting with c)
#   paint=0     a material with no picture stays one flat colour (default: worn paint in its colour, laid on from each face's side)
#   keep=a,b*   only these parts (the opposite of drop=); whole=1 sizes and centres them as the whole file (pieces that stand in place together)
#   cat=<name>  the editor's category (vehicles, structures, furniture_house, ...)
#   pic=<file>  a picture in the download (file name) for every material that has none or whose own is missing (its link was lost or it
#               has another name);  pic.<missing picture or material name>=<file>  the same for one (the log's "TEX missing <name>")
#   col.<material>=r,g,b  a material with no picture painted this colour instead of its own (as Blender's Base Color, 0..1; the log's
#               "TEX mats" lines show each material's colour): opel_flak's near-black Metal_painted gun
#   dust.<material>=r,g,b,share  a flat-painted material caked in dust of that colour in blotches over about share of it (0..1):
#               opel_flak's gun as the flak18's (its picture: grey-green, tan dust over about 13%)
#   autotex=0   no guessing of pictures for materials without one (the AUTOTEX lines; e.g. a lone decal picture spread over every part)
#   blast=<r>   a destroyed variant: a ragged hole through the front (radius r x its shorter side, e.g. 0.28; blast_depth= share of the depth, scorch= ring size), black inside, the picture scorched round it
#   collide=walls  wall lines cut through the model 1 m up (buildings you walk into, planes) instead of a row of pillars
#   box=a,b*    those parts replaced by one plain box (their combined bounds) painted boxcol=#rrggbb (default dark green): the time bomb's
#               circuit board (time_bomb_box)
#   burnt=1     a burnt-out wreck: every picture charred near black (soot, a little rust), the top (turret, barrel: parts whose middle is
#               above turret= share of the height, default 0.55) knocked askew (droop= degrees, default 22), some parts loose (loose= share
#               of the rest, default 0.18: tipped and sunk) or gone (gone= share, default 0.08). seed= another breakage. turret=2: nothing knocked askew.
#               turret_only=1: of the top only the biggest part and those centred over it (no rear deck parts). slump=1: tipped about
#               a bottom edge (no side lifted off its mount). settle=1: parts left hanging lowered onto what is under them
#               pieces=1: every part first broken into its loose pieces (each piece of mesh not joined to the rest), so a model that comes as
#               one mesh (or a few) breaks up too; pieces under pieces_min= share of the model's size (default 0.04) stay with their part.
#               bend=<degrees>: the barrel (the longest thin piece, bend_thin= times longer than wide (2.5), 0.3 of the model long) bent down from bend_at= share of its
#               length (default 0.45, from the end nearest the mount), curving over bend_len= share (default 0.25)
#               char=<share>: only that share of each picture charred (default 1); the rest faded, sooty paint with rust and scuffs
#   dropmat=a,b* leave out every face painted with these materials (material name or picture file name, e.g. Lona_caminhao.jpg)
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
PICS = {k[4:].lower(): v for k, v in OPT.items() if k.startswith("pic.")}   # pic.<name>=<file> (below)
COLS = {k[4:].lower(): tuple(float(x) for x in v.split(",")) for k, v in OPT.items() if k.startswith("col.")}   # col.<material>=r,g,b (below)
DUST = {k[5:].lower(): tuple(float(x) for x in v.split(",")) for k, v in OPT.items() if k.startswith("dust.")}   # dust.<material>=r,g,b,share (below)
# Blender 5.2's FBX importer sets lamp.cycles.cast_shadow, which Cycles no longer has, so an FBX holding a light failed to import:
# the importer's light reader is redefined without that line (lights are left out of the bake anyway)
try:
    import inspect, io_scene_fbx.import_fbx as _fbx
    _src = inspect.getsource(_fbx.blen_read_light)
    if "lamp.cycles.cast_shadow" in _src:
        exec(re.sub(r"^(\s*)lamp\.cycles\.cast_shadow\s*=.*$", r"\1pass", _src, flags=re.M), _fbx.__dict__)
except Exception as e: print("light patch:", e)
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
            # upscaled copies ("potato_c_4X.png", "mkfrag_upscayl_c_4X.png") stand in for the file the model names ("potato_c.dds")
            stems.setdefault(re.sub(r"upscayl|upscaled|[248]x$", "", re.sub(r"[^a-z0-9]", "", os.path.splitext(f)[0].lower())), os.path.join(r_, f))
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
MAPS = re.compile(r"(normal|norm|nrm|nm|rough|roughness|rougness|metal|metallic|metalness|spec|specular|gloss|ao|occlusion|ambientocclusion|bump|height|disp|displacement|opacity|alpha|emission|emissive|emit|mask|orm|bm)$")
SUFFIX = ("basecolor", "basecolour", "diffuse", "albedo", "color", "colour", "diff", "col", "d")
colour = {}   # stem (no map suffix) -> file, colour pictures only
for f, p in sorted(files.items()):
    st = norm(os.path.splitext(os.path.splitext(f)[0])[0])
    if MAPS.search(st): continue
    for t in SUFFIX:
        if st.endswith(t) and len(st) > len(t) + 1: st = st[:-len(t)]; break
    colour.setdefault(st, p)
for mat in (bpy.data.materials if OPT.get("autotex") != "0" else []):   # autotex=0: none of this (flat-colour parts stay flat)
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
_us = lambda t: t.replace(" ", "_")   # options are split at spaces: a part name's spaces are written as _ (keep=Christmas_tree_LOD1)
match = lambda o, L: any(_us(o.name) == _us(d) or (d.endswith("*") and _us(o.name).startswith(_us(d[:-1]))) for d in L)
KEEPSET = set(json.load(open(OPT["keepfile"], encoding="utf8"))) if "keepfile" in OPT else None   # one piece of a split pack: exact part names
dropped = lambda o: match(o, DROP) or (bool(KEEP) and not match(o, KEEP)) or (KEEPSET is not None and o.name not in KEEPSET)
print("PARTS", ", ".join(sorted(o.name for o in bpy.context.scene.objects if o.type == 'MESH')))
# whole=1: sized and centred as the whole file (every part, keep= / drop= or not), so pieces baked one by one from it stand in place
# together (the searchlight: stand and turning head, world/spotlight.js; the firing Flak 18: mount and barrel, world/flakgun.js)
WHOLE_PTS = None
if OPT.get("whole", "0") not in ("0", ""):
    _all = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.visible_get()]
    _pts = [o.matrix_world @ Vector(c) for o in _all for c in o.bound_box]
    WHOLE_PTS = [Vector((x, y, z)) for x in (min(p.x for p in _pts), max(p.x for p in _pts)) for y in (min(p.y for p in _pts), max(p.y for p in _pts)) for z in (min(p.z for p in _pts), max(p.z for p in _pts))]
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

# ------------------------------------------------------------------ box=a,b*: those parts become one plain box (their combined bounds), painted boxcol=
BOXP = [d for d in OPT.get("box", "").split(",") if d]
if BOXP:
    inb = [o for o in objs if match(o, BOXP)]
    if inb:
        pb = [v.co for o in inb for v in o.data.vertices]
        lo_x = Vector((min(p.x for p in pb), min(p.y for p in pb), min(p.z for p in pb))); hi_x = Vector((max(p.x for p in pb), max(p.y for p in pb), max(p.z for p in pb)))
        hx = OPT.get("boxcol", "#24331c").lstrip("#"); colx = tuple(int(hx[i:i + 2], 16) / 255 for i in (0, 2, 4))
        mx = bpy.data.materials.new("box_paint"); mx.use_nodes = True; mx.diffuse_color = (*colx, 1)
        mx.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*colx, 1)
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co = Vector((lo_x.x + (v.co.x + 0.5) * (hi_x.x - lo_x.x), lo_x.y + (v.co.y + 0.5) * (hi_x.y - lo_x.y), lo_x.z + (v.co.z + 0.5) * (hi_x.z - lo_x.z)))
        bme = bpy.data.meshes.new("box_part"); bm.to_mesh(bme); bm.free(); bme.materials.append(mx)
        bo = bpy.data.objects.new("box_part", bme); bpy.context.scene.collection.objects.link(bo)
        for o in inb: objs.remove(o); o.hide_render = True; o.hide_set(True)
        objs.append(bo)
        print("BOX", len(inb), "parts ->", [round(v, 4) for v in (*lo_x, *hi_x)], "#" + hx)
    else: print("BOX no part matched", BOXP)

# ------------------------------------------------------------------ burnt=1: a burnt-out wreck (pictures charred in the texture loop below)
BURNT = OPT.get("burnt", "0") not in ("0", "")
CHAR = float(OPT.get("char", "1"))   # burnt: share of each picture charred black (1: all of it; less: the paint shows between the burns)
PRE_PTS = WHOLE_PTS   # burnt: the unbroken model's corners, so the wreck is sized and placed as the model it replaces (whole=1: the file's)
def split_pieces(o, min_d):
    """pieces=1: part o broken into its loose pieces (faces joined by edges), each at least min_d m across its box; the smaller ones stay in o"""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
    seen, comps = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        seen.add(f.index); stack, comp = [f], []
        while stack:
            g = stack.pop(); comp.append(g.index)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        comps.append(comp)
    def diag(c):
        vs = [v.co for i in c for v in bm.faces[i].verts]
        return (Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs))) - Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))).length
    big = [c for c in comps if diag(c) >= min_d]
    if len(comps) < 2 or not big or (len(big) == 1 and len(comps) == 1): bm.free(); return [o]
    out = []
    small = set(i for c in comps if diag(c) < min_d for i in c)
    for k, c in enumerate(big + ([sorted(small)] if small else [])):
        keep = set(c); b2 = bm.copy(); b2.faces.ensure_lookup_table()
        bmesh.ops.delete(b2, geom=[f for f in b2.faces if f.index not in keep], context='FACES')
        me = o.data.copy(); b2.to_mesh(me); b2.free()
        po = bpy.data.objects.new(o.name + "_p%d" % k, me); bpy.context.scene.collection.objects.link(po); out.append(po)
    bm.free(); o.hide_render = True; o.hide_set(True)
    return out

if BURNT:
    rng_w = np.random.default_rng(int(num("seed", 5)))
    if OPT.get("pieces", "0") not in ("0", ""):
        av = [v.co for o in objs for v in o.data.vertices]
        size_m = (Vector((max(v.x for v in av), max(v.y for v in av), max(v.z for v in av))) - Vector((min(v.x for v in av), min(v.y for v in av), min(v.z for v in av)))).length
        was_n = len(objs); objs[:] = [q for o in list(objs) for q in split_pieces(o, size_m * num("pieces_min", 0.04))]
        print("BURNT pieces", was_n, "parts ->", len(objs))
    def pbox(o):
        vs = [v.co for v in o.data.vertices]
        if not vs: return None
        return Vector((min(p.x for p in vs), min(p.y for p in vs), min(p.z for p in vs))), Vector((max(p.x for p in vs), max(p.y for p in vs), max(p.z for p in vs)))
    boxes_w = {o.name: pbox(o) for o in objs}
    allp = [b for b in boxes_w.values() if b]
    lo_w = Vector((min(b[0].x for b in allp), min(b[0].y for b in allp), min(b[0].z for b in allp))); hi_w = Vector((max(b[1].x for b in allp), max(b[1].y for b in allp), max(b[1].z for b in allp)))
    H_w = hi_w.z - lo_w.z
    PRE_PTS = [Vector((x, y, z)) for x in (lo_w.x, hi_w.x) for y in (lo_w.y, hi_w.y) for z in (lo_w.z, hi_w.z)]
    if "up" in OPT and "front" in OPT: PRE_PTS = [v.co.copy() for o in objs for v in o.data.vertices]   # levelled: the box's corners turn with it, the model's own points don't
    mid = lambda b: (b[0] + b[1]) / 2
    top = [o for o in objs if boxes_w[o.name] and mid(boxes_w[o.name]).z > lo_w.z + H_w * num("turret", 0.55)]
    if top and num("turret_only", 0):   # turret_only=1: of those, only the biggest (the turret) and the parts centred over it, no lower than
        # its bottom (its guns, hatches): other high parts (a rear deck's exhausts, the back plates it overhangs) stay in place
        big = max(top, key=lambda o: (boxes_w[o.name][1] - boxes_w[o.name][0]).length); bl, bh = boxes_w[big.name]
        top = [o for o in top if bl.x <= mid(boxes_w[o.name]).x <= bh.x and bl.y <= mid(boxes_w[o.name]).y <= bh.y and boxes_w[o.name][0].z >= bl.z - 0.02 * H_w]
        print("BURNT turret only:", len(top), "parts over the turret", big.name)
    if top:   # the turret and barrel: tipped about the bottom middle of the group, across its longer side, and pushed a little aside
        tl = Vector((min(boxes_w[o.name][0].x for o in top), min(boxes_w[o.name][0].y for o in top), min(boxes_w[o.name][0].z for o in top)))
        th = Vector((max(boxes_w[o.name][1].x for o in top), max(boxes_w[o.name][1].y for o in top), max(boxes_w[o.name][1].z for o in top)))
        piv = Vector(((tl.x + th.x) / 2, (tl.y + th.y) / 2, tl.z))
        axis = 'Y' if th.x - tl.x >= th.y - tl.y else 'X'   # the long side droops
        twist = math.radians(15 + 20 * rng_w.random()) * (1 if rng_w.random() < 0.5 else -1)   # and turned on its mount
        push = Vector(((rng_w.random() - 0.5) * 0.08 * H_w, (rng_w.random() - 0.5) * 0.08 * H_w, -0.04 * H_w))
        tv = [v.co.copy() for o in top for v in o.data.vertices]
        def tipped(sg, pv=piv):
            return Matrix.Translation(pv + push) @ Matrix.Rotation(twist, 4, 'Z') @ Matrix.Rotation(math.radians(num("droop", 22)) * sg, 4, axis) @ Matrix.Translation(-pv)
        # the way that brings its highest point down (the barrel droops; tipped the other way it would rear up)
        T = min((tipped(1), tipped(-1)), key=lambda M: max((M @ v).z for v in tv))
        if num("slump", 0):   # slump=1: tipped about a bottom edge instead, the one that keeps every point at or under where it was (the gun
            # sinks into the bed on one side, no side lifted off its mount)
            edges = [Vector((e, piv.y, tl.z)) for e in (tl.x, th.x)] if axis == 'Y' else [Vector((piv.x, e, tl.z)) for e in (tl.y, th.y)]
            sub = tv[::max(1, len(tv) // 3000)]
            T = min((tipped(sg, e) for e in edges for sg in (1, -1)), key=lambda M: max((M @ v).z - v.z for v in sub))
        for o in top: o.data.transform(T)
    if top:   # (the log: what was knocked, by size: middle x, y, z and box size, in the file's units)
        print("BURNT top", sorted(([round(v, 2) for v in mid(boxes_w[o.name])] + [round((boxes_w[o.name][1] - boxes_w[o.name][0]).length, 2)] for o in top), key=lambda r: -r[3])[:14], "model x", round(lo_w.x, 2), round(hi_w.x, 2), "y", round(lo_w.y, 2), round(hi_w.y, 2), "z", round(lo_w.z, 2), round(hi_w.z, 2))
    if top and num("settle", 0):   # settle=1: the knocked top lowered straight down onto what is under it (it was left hanging in the air)
        from mathutils.bvhtree import BVHTree
        vs_b, ps_b = [], []
        for o in objs:
            if o in top: continue
            base = len(vs_b); vs_b += [v.co.copy() for v in o.data.vertices]; ps_b += [[base + i for i in p.vertices] for p in o.data.polygons]
        tree_b = BVHTree.FromPolygons(vs_b, ps_b) if ps_b else None
        # each knocked part's least gap down to what is under it; a part already resting there (within 1% of the height) stays, the rest
        # (the gun left hanging over it) is lowered as one piece by the least gap of those, onto the bed or the parts left resting
        def gap(o, tr):
            g = [h[3] for v in o.data.vertices for h in [tr.ray_cast(v.co, Vector((0, 0, -1)), H_w)] if h[0] is not None]
            return min(g) if g else None
        part_gap = {o.name: gap(o, tree_b) if tree_b else None for o in top}
        resting = [o for o in top if part_gap[o.name] is not None and part_gap[o.name] < 0.01 * H_w]
        hanging = [o for o in top if o not in resting]
        if resting and hanging:   # (what they could land on now: the rest and the parts left resting)
            for o in resting:
                base = len(vs_b); vs_b += [v.co.copy() for v in o.data.vertices]; ps_b += [[base + i for i in p.vertices] for p in o.data.polygons]
            tree_b = BVHTree.FromPolygons(vs_b, ps_b)
        gs = [g for g in (gap(o, tree_b) for o in hanging) if g is not None] if tree_b else []
        print("BURNT top hanging gaps", sorted((round(gap(o, tree_b), 3), o.name, len(o.data.vertices)) for o in hanging if gap(o, tree_b) is not None)[:12])
        drop = min(gs) if gs else 0
        if drop > 0.005 * H_w:
            for o in hanging: o.data.transform(Matrix.Translation((0, 0, -drop)))
        print("BURNT top settled:", len(hanging), "hanging parts", round(drop, 3), "down;", len(resting), "resting stayed")
    bent = None
    if num("bend", 0):   # the barrel bent down part of the way along: the longest thin piece, at least a quarter of the model long
        thin_c = {}
        def thin(o):   # (length / width, length) along the piece's own axes (a slanted barrel too)
            if o.name not in thin_c:
                a_ = np.array([[v.co.x, v.co.y, v.co.z] for v in o.data.vertices]); a_ = a_ - a_.mean(0)
                _, ev_ = np.linalg.eigh(np.cov(a_.T)) if len(a_) > 3 else (None, np.eye(3))
                ext = [float(np.ptp(a_ @ ev_[:, i])) for i in range(3)]
                thin_c[o.name] = (ext[2] / max(ext[1], 1e-6), ext[2])
            return thin_c[o.name]
        span = max(hi_w.x - lo_w.x, hi_w.y - lo_w.y); cand = [o for o in objs if len(o.data.vertices) > 3 and thin(o)[0] >= num("bend_thin", 2.5) and thin(o)[1] >= 0.3 * span]
        if not cand: print("BURNT no barrel; longest pieces (length m, length / width):", sorted(((round(thin(o)[1], 2), round(thin(o)[0], 1)) for o in objs if o.data.vertices), reverse=True)[:6], "span", round(span, 2))
        if cand:
            bo = max(cand, key=lambda o: thin(o)[1]); vs = [v.co for v in bo.data.vertices]; c_b = sum(vs, Vector()) / len(vs)
            # its axis: the direction of the greatest spread (the barrel's length), from the end nearest the mount's middle
            cov = np.cov(np.array([[v.x, v.y, v.z] for v in vs]).T); w_, ev = np.linalg.eigh(cov); ax_b = Vector(ev[:, 2]).normalized()
            ts = [(v - c_b).dot(ax_b) for v in vs]; t0, t1 = min(ts), max(ts)
            mid_w = (lo_w + hi_w) / 2
            if ((c_b + ax_b * t0) - mid_w).length > ((c_b + ax_b * t1) - mid_w).length: ax_b = -ax_b; t0, t1 = -t1, -t0
            L = t1 - t0; h = t0 + L * num("bend_at", 0.45); ramp = max(L * num("bend_len", 0.25), 1e-3)
            side = ax_b.cross(Vector((0, 0, 1)))
            if side.length < 1e-3: side = Vector((1, 0, 0))
            side.normalize(); hinge = c_b + ax_b * h
            rot_dir = 1 if (Matrix.Rotation(0.3, 3, side) @ ax_b).z < ax_b.z else -1   # the way that brings the muzzle down
            for v in bo.data.vertices:
                t = (v.co - c_b).dot(ax_b)
                if t <= h: continue
                a = math.radians(num("bend")) * min(1.0, (t - h) / ramp) * rot_dir
                v.co = hinge + Matrix.Rotation(a, 3, side) @ (v.co - hinge)
            print("BURNT bent", bo.name, round(L, 2), "long"); bent = bo
    rest = [o for o in objs if o not in top and o is not bent and boxes_w[o.name]]   # (the bent barrel stays on)
    gone = 0; loose = 0
    for o in rest:
        r = rng_w.random(); b = boxes_w[o.name]; size_o = (b[1] - b[0]).length
        if size_o > 0.35 * (hi_w - lo_w).length: continue   # the big frame and wheels stay put
        if r < num("gone", 0.08): objs.remove(o); o.hide_render = True; o.hide_set(True); gone += 1
        elif r < num("gone", 0.08) + num("loose", 0.18):   # knocked loose: tipped about its own middle and sunk toward the ground
            c_o = mid(b); ax_o = Vector((rng_w.random() - 0.5, rng_w.random() - 0.5, rng_w.random() - 0.5)).normalized()
            drop = min((b[0].z - lo_w.z) * 0.5, 0.15 * H_w)
            o.data.transform(Matrix.Translation(c_o + Vector((0, 0, -drop))) @ Matrix.Rotation(math.radians(15 + 30 * rng_w.random()), 4, ax_o) @ Matrix.Translation(-c_o)); loose += 1
    print("BURNT top parts", len(top), "loose", loose, "gone", gone)
    # floating bits (float=0: kept): after the breakage a piece may hang in the air, its support gone or left behind where the gun was
    # knocked askew. Every loose piece of mesh (faces joined by edges) that neither reaches the ground (within float_ground= share of the
    # height of the lowest point) nor touches, through others, one that does (boxes within float_tol= share of the model's size) is taken out
    if OPT.get("float", "1") not in ("0", ""):
        comps = []   # [object, bmesh, face indices, box lo, box hi]
        bms = {}
        for o in objs:
            if not o.data.polygons: continue
            bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); bms[o.name] = (o, bm)
            seen = set()
            for f in bm.faces:
                if f.index in seen: continue
                seen.add(f.index); stack, comp = [f], []
                while stack:
                    g = stack.pop(); comp.append(g.index)
                    for e in g.edges:
                        for h in e.link_faces:
                            if h.index not in seen: seen.add(h.index); stack.append(h)
                vs = np.array([[v.co.x, v.co.y, v.co.z] for i in comp for v in bm.faces[i].verts])
                comps.append([o, bm, comp, vs.min(0), vs.max(0)])
        if comps:
            los = np.array([c[3] for c in comps]); his = np.array([c[4] for c in comps])
            g0 = los[:, 2].min(); Hn = his[:, 2].max() - g0
            tol = float(np.linalg.norm(his.max(0) - los.min(0))) * num("float_tol", 0.004)
            held = los[:, 2] <= g0 + Hn * num("float_ground", 0.03)
            # touching = boxes within tol and (float_touch=1, the default) a point of one within tol of the other's surface: boxes alone
            # let a piece hanging in the air inside a big part's box (over the gun's mount, where the barrel was) count as held
            from mathutils.bvhtree import BVHTree
            trees, pts = {}, {}
            def tree(i):
                if i not in trees:
                    o, bm, comp = comps[i][0], comps[i][1], comps[i][2]
                    vi, vs_, ps_ = {}, [], []
                    for fi in comp:
                        row = []
                        for v in bm.faces[fi].verts:
                            if v.index not in vi: vi[v.index] = len(vs_); vs_.append(v.co.copy())
                            row.append(vi[v.index])
                        ps_.append(row)
                    trees[i] = BVHTree.FromPolygons(vs_, ps_)
                    # its corners and face middles (a piece lying on a big face has no corner near the face's corners), at most 400
                    ps2 = vs_ + [sum((vs_[k] for k in r), Vector()) / len(r) for r in ps_]
                    pts[i] = ps2[::max(1, len(ps2) // 400)]
                return trees[i]
            big = float(np.linalg.norm(his.max(0) - los.min(0))) * num("float_big", 0.15)
            def touch(i, j):   # (a big piece, over float_big share of the model across: boxes are enough; floating bits are small)
                if OPT.get("float_touch", "1") in ("0", "") or float(np.linalg.norm(his[j] - los[j])) > big: return True
                ti, tj = tree(i), tree(j)
                return any(ti.find_nearest(p, tol)[0] is not None for p in pts[j]) or any(tj.find_nearest(p, tol)[0] is not None for p in pts[i])
            todo = list(np.nonzero(held)[0])
            while todo:
                i = todo.pop()
                near = ~held & np.all(los <= his[i] + tol, axis=1) & np.all(his >= los[i] - tol, axis=1)
                for j in np.nonzero(near)[0]:
                    if touch(i, j): held[j] = True; todo.append(j)
            drop = {}
            for c, h in zip(comps, held):
                if not h: drop.setdefault(c[0].name, set()).update(c[2])
            gone_ = sorted(((float(np.linalg.norm(c[4] - c[3])), float(c[3][2] - g0), len(c[2])) for c, h in zip(comps, held) if not h), reverse=True)
            print("BURNT floating taken out, biggest (size m, height off the ground m, faces):", [(round(a, 2), round(b, 2), n) for a, b, n in gone_[:12]])
            n_f = 0
            for name, (o, bm) in bms.items():
                if name in drop:
                    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in drop[name]], context='FACES'); n_f += len(drop[name])
                    bm.to_mesh(o.data); o.data.update()
                bm.free()
            print("BURNT floating pieces", int((~held).sum()), "of", len(comps), "taken out,", n_f, "faces")
# ------------------------------------------------------------------ dropmat=a,b*: the faces painted with those materials left out (by material
# name or the file name of a picture it uses, same patterns as drop=): a truck's canvas burnt away, its frame left. After burnt=, so the
# wreck is still sized and placed as the whole model
DROPM = [_us(d).lower() for d in OPT.get("dropmat", "").split(",") if d]
if DROPM:
    def mat_names(m):
        out = [m.name]
        if m.use_nodes:
            out += [x for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image for x in (n.image.name, os.path.basename(n.image.filepath))]
        return [_us(x).lower() for x in out if x]
    hit_m = lambda m: m is not None and any(x == d or (d.endswith("*") and x.startswith(d[:-1])) for x in mat_names(m) for d in DROPM)
    gone_f = 0
    for o in list(objs):
        bad = {i for i, m in enumerate(o.data.materials) if hit_m(m)}
        if not bad: continue
        bm = bmesh.new(); bm.from_mesh(o.data)
        fs = [f for f in bm.faces if f.material_index in bad]; gone_f += len(fs)
        bmesh.ops.delete(bm, geom=fs, context='FACES'); bm.to_mesh(o.data); bm.free()
        if not o.data.polygons: objs.remove(o); o.hide_render = True; o.hide_set(True)
    print("DROPMAT", gone_f, "faces", DROPM)
def burn(rgb, n, key):
    """BURNT: a picture charred near black: its detail kept faintly, soot mottling, a few rust-brown and grey ash patches"""
    rng_b = np.random.default_rng(sum(ord(ch) for ch in key + NAME))
    def sm(c):
        g = rng_b.random((c, c)).astype(np.float32); ys = np.arange(n) * c / n; i0 = np.floor(ys).astype(int); t = ys - i0; t = t * t * (3 - 2 * t)
        a, b2 = g[i0 % c][:, i0 % c], g[i0 % c][:, (i0 + 1) % c]; c2, d = g[(i0 + 1) % c][:, i0 % c], g[(i0 + 1) % c][:, (i0 + 1) % c]
        top_, bot = a + (b2 - a) * t, c2 + (d - c2) * t
        return top_ + (bot - top_) * t[:, None]
    lum = rgb.mean(axis=2, keepdims=True)
    soot = 0.55 + 0.45 * sm(6) + 0.25 * (sm(23) - 0.5)
    out = (0.35 * rgb + 0.65 * lum) * 0.26 * soot[..., None] + 0.015
    rust = np.clip((sm(9) - 0.68) * 5, 0, 1)[..., None]; ash = np.clip((sm(13) - 0.75) * 5, 0, 1)[..., None]
    out = out * (1 - 0.6 * rust) + np.array([0.16, 0.07, 0.03], np.float32) * 0.6 * rust * (0.6 + lum)
    out = out * (1 - 0.5 * ash) + np.array([0.22, 0.21, 0.2], np.float32) * 0.5 * ash * soot[..., None]
    if CHAR < 1:
        # char=<share>: only about that share of each picture burnt black, in big blotches with soft edges; elsewhere the paint shows,
        # faded and grimy, soot-smudged toward the burns, with rust patches and a few bare grey scuffs (the damage reads as damage)
        m = 0.65 * sm(5) + 0.35 * sm(17)
        burnt_ = np.clip((CHAR - m) * 6 + 0.5, 0, 1)[..., None]
        near = np.clip((CHAR + 0.18 - m) * 4, 0, 1)[..., None]   # 1 next to a burn, fading out from it: the soot spreads onto the paint
        paint = rgb * (0.6 + 0.2 * sm(31))[..., None] * (1 - 0.55 * near) + 0.01
        rust2 = np.clip((sm(11) - 0.62) * 4, 0, 1)[..., None]; scuff = np.clip((sm(41) - 0.8) * 6, 0, 1)[..., None]
        paint = paint * (1 - 0.7 * rust2) + np.array([0.3, 0.13, 0.05], np.float32) * 0.7 * rust2 * (0.5 + lum)
        paint = paint * (1 - 0.6 * scuff) + np.array([0.42, 0.41, 0.4], np.float32) * 0.6 * scuff
        out = paint * (1 - burnt_) + out * burnt_
    return np.clip(out, 0, 1)

# ------------------------------------------------------------------ blast=<r>: a destroyed variant (a ragged hole through the front, scorched round it)
# The front is the side that faces game +Z (Blender -Y). The hole is centred on it, r x the front's shorter side in radius, blown through
# the outer shell (blast_depth= share of the model's depth, default 0.3); its walls and a plate behind it are black, and the pictures
# of the faces round the hole are darkened with a soft, uneven ring (SCORCH, painted into the textures below). The model must close
# round the hole for the Boolean to work; a part it fails on is left whole (the log says so).
SCORCH = {}   # picture name -> [(uv triangle, world triangle)] of the faces near the hole, painted dark in the texture loop
BLAST = None
if "blast" in OPT:
    rng_b = np.random.default_rng(7)
    pts_b = [v.co.copy() for o in objs for v in o.data.vertices]
    lo_b = Vector((min(p.x for p in pts_b), min(p.y for p in pts_b), min(p.z for p in pts_b))); hi_b = Vector((max(p.x for p in pts_b), max(p.y for p in pts_b), max(p.z for p in pts_b)))
    W_b, D_b, H_b = hi_b.x - lo_b.x, hi_b.y - lo_b.y, hi_b.z - lo_b.z
    r_b = num("blast") * min(W_b, H_b); cut_b = D_b * num("blast_depth", 0.3)
    ctr_b = Vector(((lo_b.x + hi_b.x) / 2, lo_b.y, (lo_b.z + hi_b.z) / 2))
    BLAST = (ctr_b, r_b)
    black = bpy.data.materials.new("blast_black"); black.use_nodes = True; black.diffuse_color = (0.012, 0.011, 0.010, 1)   # (the thumbnail shows diffuse_color)
    black.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.012, 0.011, 0.010, 1)
    # the cutter: a jagged star-shaped prism through the front
    n_b = 13; bm = bmesh.new(); rings = []
    rr = [r_b * (0.72 + 0.5 * rng_b.random()) for _ in range(n_b)]
    for y in (lo_b.y - 0.05 * D_b, lo_b.y + cut_b):
        rings.append([bm.verts.new((ctr_b.x + math.cos(2 * math.pi * i / n_b) * rr[i], y, ctr_b.z + math.sin(2 * math.pi * i / n_b) * rr[i])) for i in range(n_b)])
    for i in range(n_b): bm.faces.new((rings[0][i], rings[0][(i + 1) % n_b], rings[1][(i + 1) % n_b], rings[1][i]))
    bm.faces.new(rings[0]); bm.faces.new(rings[1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces[:])
    cme = bpy.data.meshes.new("blast_cutter"); bm.to_mesh(cme); bm.free(); cme.materials.append(black)
    cutter = bpy.data.objects.new("blast_cutter", cme); bpy.context.scene.collection.objects.link(cutter)
    for o in objs:
        m = o.modifiers.new("blast", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.operand_type = 'OBJECT'; m.object = cutter; m.solver = 'EXACT'
        m.use_self = True; m.use_hole_tolerant = True
        try: m.material_mode = 'TRANSFER'
        except Exception: pass
        bpy.context.view_layer.objects.active = o
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print("BLAST failed on", o.name, e); o.modifiers.remove(m)
    bpy.data.objects.remove(cutter)
    for o in objs:   # a Boolean on a shell that is not a closed solid can leave the cutter's part outside the model: cut that away
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, lo_b.y - 0.002 * D_b, 0), plane_no=(0, 1, 0), clear_inner=True)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(o.data); bm.free()
    # a black plate behind the hole (the shell may be hollow): faces the front
    bm = bmesh.new(); pl = [bm.verts.new((ctr_b.x + math.cos(2 * math.pi * i / 24) * r_b * 1.5, lo_b.y + cut_b - 0.003 * D_b, ctr_b.z + math.sin(2 * math.pi * i / 24) * r_b * 1.5)) for i in range(24)]
    bm.faces.new(pl); pme = bpy.data.meshes.new("blast_plate"); bm.to_mesh(pme); bm.free(); pme.materials.append(black)
    plate = bpy.data.objects.new("blast_plate", pme); bpy.context.scene.collection.objects.link(plate); objs.append(plate)
    # which faces get the scorch: the ones within SCORCH_R of the hole's middle on the front (a plain distance test per triangle)
    from mathutils.geometry import closest_point_on_tri
    RS = r_b * num("scorch", 2.4)
    for o in objs:
        if o is plate: continue
        me = o.data; me.calc_loop_triangles(); uvl = me.uv_layers.active
        if not uvl: continue
        for t in me.loop_triangles:
            slot = o.material_slots[t.material_index].material if t.material_index < len(o.material_slots) else None
            bs = principled(slot); im = find_image(bs.inputs.get("Base Color")) if bs else None
            if not im: continue
            P3 = [me.vertices[v].co for v in t.vertices]
            q = closest_point_on_tri(ctr_b, *P3)   # the triangle's nearest point to the hole's middle
            if (q - ctr_b).length < RS or min((p - ctr_b).length for p in P3) < RS:
                SCORCH.setdefault(im.name, []).append(([tuple(uvl.data[li].uv) for li in t.loops], [tuple(p) for p in P3]))
    print("BLAST hole r", round(r_b, 4), "scorched faces", sum(len(v) for v in SCORCH.values()))

# ------------------------------------------------------------------ thumbnail (Workbench, textured), before decimation
def thumbnail():
    sc = bpy.context.scene; bpy.context.view_layer.update()   # (the parts' bounds: pieces made or bent above are not boxed until then)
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
# ratio= given: that share, down to 0.02 (for a very dense download that stays far over budget at the floor, e.g. a farm trailer
# of 236k triangles: an explicit choice, checked by eye); the floor only holds for the budget's own ratio
if "ratio" in OPT: ratio = max(0.02, min(1.0, num("ratio")))
else: ratio = min(1.0, (budget - small_total) / max(1, big_total))
if ratio < MIN_RATIO and "ratio" not in OPT: print("SIMPLIFY ratio", round(ratio, 3), "raised to", MIN_RATIO, "(quality floor)"); ratio = MIN_RATIO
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
# up= / front= (both, x,y,z): a model that comes tilted in its file (the Spitfire, banked and diving): these directions, in game axes as
# a plain import bakes it, become up (+Y) and front (+Z) before the turn
LEVEL = None
if "up" in OPT and "front" in OPT:
    _u = Vector([float(t) for t in OPT["up"].split(",")]).normalized(); _f = Vector([float(t) for t in OPT["front"].split(",")])
    _f = (_f - _u * _f.dot(_u)).normalized(); LEVEL = (_u.cross(_f), _u, _f)
def axes(v):   # Blender -> game (x, z, -y), levelled (up= / front=), then turned about the vertical
    x, y, z = v.x, v.z, -v.y
    if LEVEL: g = Vector((x, y, z)); x, y, z = g.dot(LEVEL[0]), g.dot(LEVEL[1]), g.dot(LEVEL[2])
    return Vector((x * ct + z * st, y, -x * st + z * ct))
P = [axes(o.matrix_world @ v.co) for (o, _, me) in ev for v in me.vertices]
if PRE_PTS: P = [axes(v) for v in PRE_PTS]   # burnt: sized and centred as the unbroken model (it stands in its place)
mnx, mxx = min(p.x for p in P), max(p.x for p in P); mny, mxy = min(p.y for p in P), max(p.y for p in P); mnz, mxz = min(p.z for p in P), max(p.z for p in P)
if "length" in OPT: sc = num("length") / max(1e-6, max(mxx - mnx, mxz - mnz))
elif "height" in OPT: sc = num("height") / max(1e-6, mxy - mny)
else: sc = num("scale", 1.0)
c = Vector(((mnx + mxx) / 2, mny, (mnz + mxz) / 2))

# ------------------------------------------------------------------ materials: one picture each
def readable(im):   # a picture whose file is missing (and was not found above) has no pixels: the material falls back to paint
    try: return im.size[0] > 0 and len(im.pixels) > 0
    except Exception: return False
OPQ = ("opacity", "alpha", "mask", "transparency", "cutout")
def opacity_image(bs, base):
    """the opacity picture for a colour picture: the one the file links to the Alpha input (when it is not the colour picture itself),
    else a file in the download named like it with Opacity / Alpha / Mask in place of Diffuse / BaseColor / Albedo"""
    im = find_image(bs.inputs.get("Alpha")) if bs else None
    same = lambda a, b: os.path.normcase(bpy.path.abspath(a.filepath)) == os.path.normcase(bpy.path.abspath(b.filepath))
    def grey(i):   # a mask is grey (a colour picture linked to Alpha, as the PSX church's is, means its own alpha channel)
        q = pixels(i, 32); return float(np.abs(q[..., 0] - q[..., 1]).mean() + np.abs(q[..., 1] - q[..., 2]).mean()) < 0.03
    if im is not None and im != base and readable(im) and not same(im, base) and grey(im): return im
    if im is not None or not base: return None
    st = norm(os.path.splitext(os.path.splitext(os.path.basename(bpy.path.abspath(base.filepath)) or base.name)[0])[0])
    for t in SUFFIX:
        if st.endswith(t) and len(st) > len(t) + 1: st = st[:-len(t)]; break
    for fn, p in files.items():
        fs_ = norm(os.path.splitext(os.path.splitext(fn)[0])[0])
        if fs_.startswith(st) and fs_[len(st):] in OPQ:
            return bpy.data.images.load(p, check_existing=True)
    return None

def pixels(im, n):
    im = im.copy(); im.scale(n, n)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(n, n, 4); bpy.data.images.remove(im); return a

def scorch(rgb, n, tris):
    """BLAST: darken the picture where its faces lie near the hole: every texel of each near triangle gets its world position
    (barycentric), and a soft uneven ring round the hole's middle paints it dark with a brown fringe"""
    ctr, r = BLAST
    rgb = rgb.copy()
    for uvs, ps in tris:
        U = np.array(uvs, np.float64) * n; Pw = np.array([tuple(p) for p in ps], np.float64)
        x0, x1 = max(0, int(math.floor(U[:, 0].min()))), min(n - 1, int(math.ceil(U[:, 0].max())))
        y0, y1 = max(0, int(math.floor(U[:, 1].min()))), min(n - 1, int(math.ceil(U[:, 1].max())))
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (U[1, 1] - U[2, 1]) * (U[0, 0] - U[2, 0]) + (U[2, 0] - U[1, 0]) * (U[0, 1] - U[2, 1])
        if abs(d) < 1e-9: continue
        l0 = ((U[1, 1] - U[2, 1]) * (gx - U[2, 0]) + (U[2, 0] - U[1, 0]) * (gy - U[2, 1])) / d
        l1 = ((U[2, 1] - U[0, 1]) * (gx - U[2, 0]) + (U[0, 0] - U[2, 0]) * (gy - U[2, 1])) / d
        l2 = 1 - l0 - l1
        inside = (l0 > -0.04) & (l1 > -0.04) & (l2 > -0.04)   # a little over the edge: no seams
        if not inside.any(): continue
        wp = l0[..., None] * Pw[0] + l1[..., None] * Pw[1] + l2[..., None] * Pw[2]
        dx, dz, dy = wp[..., 0] - ctr.x, wp[..., 2] - ctr.z, wp[..., 1] - ctr.y
        ang = np.arctan2(dz, dx)
        wob = 1 + 0.22 * np.sin(ang * 3 + 1.3) + 0.14 * np.sin(ang * 7 + 0.4) + 0.08 * np.sin(ang * 13)   # an uneven ring
        dist = np.sqrt(dx * dx + dz * dz + dy * dy * 0.6) / (wob * r)
        k = np.clip((2.3 - dist) / 1.5, 0, 1); k = k * k * (3 - 2 * k)   # 1 at the hole, fading out to about 2.3 radii
        k = np.where(inside, k, 0)[..., None]
        sub = rgb[y0:y1 + 1, x0:x1 + 1]
        fringe = np.clip(1 - np.abs(k - 0.35) * 4, 0, 1) * 0.5   # brown soot at the ring's outer edge
        dark = sub * (1 - 0.93 * k) * (1 - fringe * 0.4) + np.array([0.05, 0.03, 0.015], np.float32) * fringe * (k > 0)
        rgb[y0:y1 + 1, x0:x1 + 1] = np.where(k > 0, dark, sub)
    return rgb
matkeys, mats_out = {}, {}   # material name -> key; key -> info
def key_for(mat):
    name = mat.name if mat else "__none__"
    if name in matkeys: return matkeys[name]
    bs = principled(mat)
    base = find_image(bs.inputs.get("Base Color")) if bs else None
    lost = base.name if base and not readable(base) else ""
    if lost: base = None
    if not base:   # pic.<lost picture or material name>=<file> / pic=<file>: a picture from the download for a material that has none
        want = PICS.get(lost.lower()) or PICS.get(name.lower()) or OPT.get("pic")
        hit = want and files.get(os.path.basename(want.replace("\\", "/")).lower())
        if hit: base = bpy.data.images.load(hit, check_existing=True); print("PIC", name, (lost or "(none)"), "->", os.path.relpath(hit, look))
        elif want: print("PIC not found:", want)
    if lost and not base: print("TEX missing", lost, "-> paint")
    sig = ("img", base.name) if base else ("col", tuple(round(x, 3) for x in (bs.inputs["Base Color"].default_value[:3] if bs else (mat.diffuse_color[:3] if mat else (0.6, 0.6, 0.6)))))
    if not base and name.lower() in COLS: sig = ("col", COLS[name.lower()]); print("PIC colour", name, "->", COLS[name.lower()])   # col.<material>=r,g,b: its flat colour instead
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
        if base.name in SCORCH: rgb = scorch(rgb, n, SCORCH[base.name])
        a = px[..., 3:4] if alpha else np.ones((n, n, 1), np.float32)
        op = opacity_image(bs, base)   # a separate opacity picture (leaf cards): its brightness is the cut-out
        if op is not None:
            q = pixels(op, n); a = q[..., 0:1] * q[..., 3:4]; alpha = True; print("OPACITY", k, "<-", op.name)
        elif OPT.get("cutout") == "1" and float((px[..., 3] < 0.5).mean()) > 0.02:   # cutout=1: the picture's own alpha cuts holes even where the file did not link it
            a = px[..., 3:4]; alpha = True
        if alpha and float((a < 0.5).mean()) < 0.002: alpha, a = False, np.ones((n, n, 1), np.float32)   # nothing actually see-through: stays solid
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
            dust = next((DUST[nm.lower()] for nm, kk in matkeys.items() if kk == k and nm.lower() in DUST), None)
            if dust:   # dust.<material>=r,g,b,share: dry dust caked on in blotches over about share of it, speckled at their edges
                blot = smooth(6, 6) * 0.6 + smooth(14, 14) * 0.3 + smooth(60, 60) * 0.25
                cut = float(np.quantile(blot, 1 - dust[3]))
                speck = rng.random((n, n)).astype(np.float32) * 0.18
                d = np.clip((blot + speck - cut) / 0.06, 0, 1)[..., None]
                rgb = rgb * (1 - d) + np.array(dust[:3], np.float32) * (0.85 + 0.3 * smooth(40, 40)[..., None]) * d
        a = np.ones((n, n, 1), np.float32)
    if BURNT: rgb = burn(rgb, n, k)
    out = bpy.data.images.new(NAME + "_" + k, n, n, alpha=alpha)
    out.pixels[:] = np.concatenate([np.clip(rgb, 0, 1), a], axis=2).ravel()
    out.filepath_raw = os.path.join(OUTDIR, "%s_%s.png" % (NAME, k)); out.file_format = 'PNG'; out.save()
    meta_mats[k] = {"file": "%s_%s.png" % (NAME, k), "px": n, "alpha": alpha, "from": (base.name if base else "flat colour")}
    print("TEX", k, n, "px", meta_mats[k]["from"], "alpha" if alpha else "")
    print("TEX mats", k, [nm for nm, kk in matkeys.items() if kk == k], m["sig"])   # (which materials share this picture, and its colour or picture)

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
