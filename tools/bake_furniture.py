import bpy, bmesh, sys, json, base64, os, shutil
import numpy as np
from array import array
from mathutils import Vector, Matrix

# Bakes the house furniture from ../courtyard-assets/models/Environment/House (unpack the zips into a scratch folder first):
#   blender -b --factory-startup -P tools/bake_furniture.py -- <scratch>/house <out dir>
#   Chairs&Tables_PSX_Asset_Pack.zip -> chairs_tables_psx_asset_pack.blend (chairs, tables, wardrobes; modelled at about twice real size: PSX_SCALE)
#   wooden-bed.zip                   -> source/bed_finish.fbx (the bed; unpack into <scratch>/house/wooden-bed)
#   abandoned-furniture.zip          -> source/All.obj + textures (unpack into <scratch>/house/abandoned)
#   old-lowpoly-furniture.zip        -> source/OldForniture.fbx (stove, cabinet, bookcase, wardrobe, dresser, table; real size)
# Each item is welded, triangulated, scaled, turned into game axes (+Y up, front toward +z) and set down on y = 0 with its footprint centred.
# Output: <out>/furniture.json {"items": {name: {"size": [x, y, z], "meshes": [{"mat": key, "count", "pos", "nrm", "uv"}]}}}
# and one picture per material, <out>/furn_<key>.png (the PSX ones as they are, 128 px; the Old furniture atlases kept at their own 512 px).
argv = sys.argv[sys.argv.index("--") + 1:]
HOUSE, OUT = argv[:2]
MUD = "I:/Documents/AI/Repo/courtyard-game/src/pack/ground_dirt_mud.png"
DIRT = {"bed": 0.6}   # pictures that get mud (0 clean .. 1 caked)
PSX_SCALE = 0.46
PSX = os.path.join(HOUSE, "Chairs&Tables_PSX_Asset_Pack")
OLD = os.path.join(HOUSE, "old-lowpoly-furniture")
# game name -> (source object, scale)
PSX_ITEMS = {"chair": ("wood_chair03", PSX_SCALE), "chair2": ("wood_chair05", PSX_SCALE), "table": ("wood_table07", PSX_SCALE),
             "table_small": ("wood_table05", PSX_SCALE), "wardrobe": ("wood_wardrobe01", PSX_SCALE)}
OLD_ITEMS = {"stove": ("antique_iron_stove", 1.0), "kitchen_cabinet": ("Kitchen_Cabinet", 1.0),
             "bookcase": ("old_Bookcase", 1.0), "wardrobe_old": ("old_Wardrobe", 1.0), "dresser": ("small_Dresser", 1.0),
             "bookshelf_small": ("small_Bookshelf", 1.0), "table_rustic": ("rustic_Wood_Table", 1.0)}
OLD_TEX = {"OLD_FURNITURE _01": "old1", "OLD_FURNITURE _02": "old2"}

items, used = {}, {}
b64 = lambda a: base64.b64encode(a.tobytes()).decode("ascii")


def bake(obj, scale, name, keyfor):
    me = obj.data.copy(); me.transform(obj.matrix_world)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    me.calc_loop_triangles()
    axes = lambda v: Vector((v.x, v.z, -v.y)) * scale
    pts = [axes(v.co) for v in me.vertices]
    mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
    c = Vector(((mn.x + mx.x) / 2, mn.y, (mn.z + mx.z) / 2))
    uvl = me.uv_layers.active.data
    buckets = {}
    for t in me.loop_triangles:
        mat = me.materials[t.material_index] if me.materials else None
        key = keyfor(mat.name if mat else "")
        P, N, U = buckets.setdefault(key, (array('f'), array('f'), array('f')))
        for li in t.loops:
            v = me.vertices[me.loops[li].vertex_index]
            P.extend(axes(v.co) - c)
            n = Vector((v.normal.x, v.normal.z, -v.normal.y)) if t.use_smooth else Vector((t.normal.x, t.normal.z, -t.normal.y))
            n.normalize(); N.extend(n); U.extend(uvl[li].uv)
    items[name] = {"size": [round(mx[i] - mn[i], 3) for i in range(3)],
                   "meshes": [{"mat": k, "count": len(v[0]) // 3, "pos": b64(v[0]), "nrm": b64(v[1]), "uv": b64(v[2])} for k, v in buckets.items()]}
    print("ITEM", name, "tris", sum(len(v[0]) // 9 for v in buckets.values()), "size", items[name]["size"], "mats", list(buckets))


# PSX pack: materials are named wood01.. / wood_wardrobe01..; each has its own 128 px picture
bpy.ops.wm.open_mainfile(filepath=os.path.join(PSX, "chairs_tables_psx_asset_pack.blend"))
def psx_key(m):
    k = "psx_" + m
    f = os.path.join(PSX, "128_textures", (m + "_128x128.png") if m.startswith("wood_ward") else (m + "_tex_128x128.png"))
    used[k] = ("copy", f)
    return k
for name, (src, sc) in PSX_ITEMS.items(): bake(bpy.data.objects[src], sc, name, psx_key)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.join(OLD, "source", "OldForniture.fbx"))
def old_key(m):
    k = OLD_TEX.get(m, "old1")
    used[k] = ("scale", os.path.join(OLD, "textures", "OLD_FURNITURE__%s_DIFF01.png" % k[-1].zfill(2)))
    return k
for name, (src, sc) in OLD_ITEMS.items(): bake(bpy.data.objects[src], sc, name, old_key)

# wooden bed (wooden-bed.zip, real size, one 4096 px picture scaled to 1024)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.join(HOUSE, "wooden-bed", "source", "bed_finish.fbx"))
def bed_key(m):
    used["bed"] = ("scale", os.path.join(HOUSE, "wooden-bed", "textures", "bed_lowpoly_DefaultMaterial_BaseColor.png"))
    return "bed"
bake(bpy.data.objects["low_matratze001"], 1.0, "bed", bed_key)

# abandoned furniture (Ruins/abandoned-furniture.zip -> source/All.obj, unpack into <scratch>/house/abandoned): two sideboards in one mesh, cut into
# loose parts and joined again per material (old = Botiquin picture, Normal = Botiquin2); the stray bits on the floor (z < 5) are dropped. Scaled to ABAND_H high.
ABAND_H = 0.95
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=os.path.join(HOUSE, "abandoned", "source", "All.obj"))
whole = [o for o in bpy.data.objects if o.type == 'MESH'][0]
bpy.context.view_layer.objects.active = whole; whole.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
groups = {"old": [], "Normal": []}
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    zs = [(o.matrix_world @ v.co).z for v in o.data.vertices]
    if min(zs) < 5: continue
    groups[o.material_slots[o.data.polygons[0].material_index].material.name].append(o)
ab_h = None
for key, name in (('old', 'abandoned_a'), ('Normal', 'abandoned_b')):
    bpy.ops.object.select_all(action='DESELECT')
    for o in groups[key]: o.select_set(True)
    bpy.context.view_layer.objects.active = groups[key][0]; bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    if ab_h is None:   # the importer turns the object, so measure the height in world space
        zs = [(j.matrix_world @ v.co).z for v in j.data.vertices]; ab_h = ABAND_H / (max(zs) - min(zs))
    def ab_key(m, key=key):
        k = 'aband_' + ('a' if key == 'old' else 'b')
        used[k] = ('scale', os.path.join(HOUSE, 'abandoned', 'textures', 'Botiquin_BaseColor.png' if key == 'old' else 'Botiquin2_BaseColor.png'))
        return k
    bake(j, ab_h, name, ab_key)

with open(os.path.join(OUT, "furniture.json"), "w") as f: json.dump({"items": items}, f)
for k, (how, path) in used.items():
    dst = os.path.join(OUT, "furn_%s.png" % k)
    if how == "copy": shutil.copy(path, dst)
    else:
        im = bpy.data.images.load(path); print("TEXSRC", path, im.size[:])
        n = min(1024, im.size[0]); im.scale(n, n); px = np.array(im.pixels[:], dtype=np.float32).reshape(n, n, 4); px[..., 3] = 1
        if k in DIRT:   # mud: the game's mud picture tiled over the atlas, brown-tinted, laid on in patches (blurred random mask), plus a general dulling
            mim = bpy.data.images.load(MUD); mw, mh = mim.size
            mud = np.tile(np.array(mim.pixels[:], dtype=np.float32).reshape(mh, mw, 4)[..., :3], (n // mh, n // mw, 1)) * np.array([1.6, 1.2, 0.8], np.float32)
            m = np.random.default_rng(11).random((24, 24)).astype(np.float32); m = np.kron(m, np.ones((n // 24 + 1, n // 24 + 1), np.float32))[:n, :n]
            for _ in range(3): m = (m + np.roll(m, 9, 0) + np.roll(m, -9, 0) + np.roll(m, 9, 1) + np.roll(m, -9, 1)) / 5
            m = np.clip((m - m.min()) / (m.max() - m.min()) * 1.6 - 0.2 + (DIRT[k] - 0.5), 0, 1)[..., None] * min(1.0, DIRT[k] + 0.25)
            px[..., :3] = px[..., :3] * 0.85; px[..., :3] = px[..., :3] * (1 - m) + (px[..., :3] * 0.35 + mud * 0.65) * m
        out = bpy.data.images.new(k, n, n, alpha=False); out.pixels[:] = px.ravel(); out.filepath_raw = dst; out.file_format = 'PNG'; out.save()
    print("TEX", dst)
