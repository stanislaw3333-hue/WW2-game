import bpy, sys, os
import numpy as np

# Re-bakes ONLY the five soldier face pictures (src/pack/soldier_face_0..4.png) WITHOUT the shadow that tools/bake_rig.py paints over the
# top half of the face (the helmet-brim shade). Same crop, size and brightness as bake_rig.py's faces, uniform light instead of the shade.
#   blender -b --factory-startup -P tools/bake_faces.py -- <dir with mohea_american_infantry/textures/> src/pack
# (the face sheets are in courtyard-assets/models/Enemy/mohea_american_infantry.rar: extract "*1024x512.tga" with UnRAR.)
# Order and crop are bake_rig.py's SRC["faces"] / FACE_UV; LIGHT is its SHADE_LOW (the full-light value below the brim).
argv = sys.argv[sys.argv.index("--") + 1:]
SRC, PACK = (os.path.abspath(p) for p in argv[:2])
FACES = ["01", "02", "03", "17", "71"]
FACE_UV = (0.5, 0.752, 0.5, 1.0)
FW, FH, OUT_SIZE, LIGHT = 256, 256, (128, 128), 0.9

def load_px(path):
    im = bpy.data.images.load(path); w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im); return px
def shrink(px, w, h):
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
def save_px(px, path):
    h, w = px.shape[:2]; im = bpy.data.images.new("out", w, h, alpha=True)
    im.pixels = np.clip(px, 0, 1).ravel(); im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
    print("TEX", path, w, h)

for k, n in enumerate(FACES):
    px = shrink(crop(load_px(os.path.join(SRC, "mohea_american_infantry", "textures", n + "1024x512.tga")), FACE_UV), FW, FH)
    px[..., :3] *= LIGHT; px[..., 3] = 1
    save_px(shrink(px, *OUT_SIZE), os.path.join(PACK, "soldier_face_%d.png" % k))
print("DONE")
