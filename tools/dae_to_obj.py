# Converts a Collada (.dae) file to Wavefront OBJ: Blender 5 has no Collada importer any more.
# Handles <polylist>/<triangles> with shared-index inputs (Assimp exports) and nested <node> matrices.
# Keeps positions and the first UV set; one OBJ object per node. Z_UP files are turned to OBJ's Y up.
#   python tools/dae_to_obj.py <in.dae> <out.obj>      (any Python 3, e.g. Blender's: blender -b --python-expr ... or python -I)
import sys
import xml.etree.ElementTree as ET

NS = {"c": "http://www.collada.org/2005/11/COLLADASchema"}


def floats(el):
    return [float(x) for x in el.text.split()]


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def main(src, dst):
    root = ET.parse(src).getroot()
    geos = {}
    for g in root.iterfind(".//c:library_geometries/c:geometry", NS):
        mesh = g.find("c:mesh", NS)
        srcs = {s.get("id"): floats(s.find("c:float_array", NS)) for s in mesh.iterfind("c:source", NS)}
        strides = {s.get("id"): int(a.get("stride")) for s in mesh.iterfind("c:source", NS) for a in s.iterfind(".//c:accessor", NS) if a.get("stride")}   # floats per entry, as the file says
        vert = mesh.find("c:vertices", NS)
        vmap = {vert.get("id"): srcs[vert.find("c:input[@semantic='POSITION']", NS).get("source")[1:]]}
        vuv = vert.find("c:input[@semantic='TEXCOORD']", NS)   # some exports keep the UVs inside <vertices> (indexed like the positions)
        faces = []
        for prim in list(mesh.iterfind("c:polylist", NS)) + list(mesh.iterfind("c:triangles", NS)):
            inputs = prim.findall("c:input", NS)
            stride = max(int(i.get("offset")) for i in inputs) + 1
            pos_in = next(i for i in inputs if i.get("semantic") == "VERTEX")
            uv_in = next((i for i in inputs if i.get("semantic") == "TEXCOORD"), None)
            P = vmap[pos_in.get("source")[1:]]
            uv_id = uv_in.get("source")[1:] if uv_in is not None else None
            if uv_in is None and vuv is not None: uv_in, uv_id = pos_in, vuv.get("source")[1:]
            UV = srcs[uv_id] if uv_id else None
            uv_stride = strides.get(uv_id) or (3 if UV and len(UV) % 3 == 0 and len(UV) // 3 == len(P) // 3 else 2)
            idx = [int(x) for x in prim.find("c:p", NS).text.split()]
            vc = prim.find("c:vcount", NS)
            counts = [int(x) for x in vc.text.split()] if vc is not None else [3] * (len(idx) // (3 * stride))
            k = 0
            for n in counts:
                f = []
                for _ in range(n):
                    pi = idx[k + int(pos_in.get("offset"))]
                    ti = idx[k + int(uv_in.get("offset"))] if uv_in is not None else None
                    f.append((P[pi * 3:pi * 3 + 3], UV[ti * uv_stride:ti * uv_stride + 2] if ti is not None and ti * uv_stride + 1 < len(UV) else (0, 0)))
                    k += stride
                faces.append(f)
        geos[g.get("id")] = faces

    out, vi = [], 1
    ua = root.find("c:asset/c:up_axis", NS)
    zup = ua is not None and (ua.text or "").strip().upper() == "Z_UP"   # OBJ is Y up: a Z-up file (SketchUp) is turned upright
    ident = [[1 if i == j else 0 for j in range(4)] for i in range(4)]

    def walk(node, M):
        nonlocal vi
        m = node.find("c:matrix", NS)
        if m is not None:
            v = floats(m)
            M = mat_mul(M, [v[0:4], v[4:8], v[8:12], v[12:16]])
        for ig in node.iterfind("c:instance_geometry", NS):
            out.append("o " + (node.get("name") or "mesh"))
            im = ig.find(".//c:instance_material", NS)
            if im is not None:
                out.append("usemtl " + im.get("target").lstrip("#"))   # the material each node uses (the bake maps textures by name)
            for f in geos[ig.get("url")[1:]]:
                ids = []
                for p, uv in f:
                    x, y, z = (sum(M[r][c] * (list(p) + [1])[c] for c in range(4)) for r in range(3))
                    out.append("v %f %f %f" % ((x, z, -y) if zup else (x, y, z)))
                    out.append("vt %f %f" % (uv[0], uv[1]))
                    ids.append(vi); vi += 1
                out.append("f " + " ".join("%d/%d" % (i, i) for i in ids))
        for ch in node.iterfind("c:node", NS):
            walk(ch, M)

    for scene in root.iterfind(".//c:library_visual_scenes/c:visual_scene", NS):
        for n in scene.iterfind("c:node", NS):
            walk(n, ident)
    # materials -> their picture (material -> effect -> sampler -> surface -> image file), written as an .mtl beside the OBJ
    images = {i.get("id"): (i.findtext(".//c:init_from", "", NS) or "").strip() for i in root.iterfind(".//c:library_images/c:image", NS)}
    effects = {}
    for e in root.iterfind(".//c:library_effects/c:effect", NS):
        params = {p.get("sid"): p for p in e.iterfind(".//c:newparam", NS)}
        t = e.find(".//c:diffuse/c:texture", NS)
        img = None
        if t is not None:
            ref = t.get("texture")
            for _ in range(3):   # sampler -> surface -> image id (or the image id directly)
                if ref in images: img = images[ref]; break
                p = params.get(ref)
                if p is None: break
                ref = (p.findtext(".//c:source", "", NS) or p.findtext(".//c:init_from", "", NS) or "").strip()
        effects[e.get("id")] = img
    mtl = []
    for m in root.iterfind(".//c:library_materials/c:material", NS):
        ie = m.find("c:instance_effect", NS)
        img = effects.get(ie.get("url", "")[1:]) if ie is not None else None
        mtl.append("newmtl " + m.get("id")); mtl.append("Kd 0.8 0.8 0.8")
        if img: mtl.append("map_Kd " + img.replace("file:///", "").replace("file://", ""))
    if mtl:
        base = dst.rsplit(".", 1)[0] + ".mtl"
        with open(base, "w") as fh: fh.write("\n".join(mtl) + "\n")
        out.insert(0, "mtllib " + base.replace("\\", "/").rsplit("/", 1)[-1])
    with open(dst, "w") as fh:
        fh.write("\n".join(out) + "\n")
    print("wrote", dst, sum(len(f) for f in geos.values()), "faces")


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(a[0], a[1])
