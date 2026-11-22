# Converts an ASCII FBX (7.x) to Wavefront OBJ + MTL: Blender's FBX importer reads binary FBX only. Used by tools/import_model.py.
# Keeps meshes (positions, the first UV set, per-polygon materials), each object's place (Lcl Translation / Rotation (XYZ) / Scaling,
# PreRotation, the Geometric offsets, the parent chain), materials and their diffuse pictures. One OBJ object per mesh object, and
# <out>.groups.json {object: [ancestor names, root first]} so the importer can rebuild the object tree (split mode groups by it).
# Y up in the output (a Z-up file is turned). Units as in the file.
#   python tools/fbx_ascii_to_obj.py <in.fbx> <out.obj>      (any Python 3 with numpy, e.g. Blender's: python -I)
import sys, re, json, os
import numpy as np

ARGS = re.compile(r'"[^"]*"|[^,]+')


def parse(path):
    """the FBX text as nested nodes {k, args, props: {key: [rest, ...]}, arr: {key: ndarray}, kids: [nodes]}"""
    root = {"k": "", "args": [], "props": {}, "arr": {}, "kids": []}
    stack, arr_key, buf = [root], None, None
    with open(path, encoding="utf8", errors="replace") as f:
        for line in f:
            s = line.strip()
            if not s or s[0] == ";": continue
            if buf is not None:   # inside an array: "a: 1,2,3" and continuation lines, up to the closing brace
                if s == "}":
                    stack[-1]["arr"][arr_key] = np.array(re.split(r"[,\s]+", "".join(buf).strip(", ")), dtype=np.float64) if "".join(buf).strip() else np.zeros(0)
                    buf = None; continue
                buf.append(s[2:] if s.startswith("a:") else s); continue
            if s == "}": stack.pop(); continue
            k, _, rest = s.partition(":")
            rest = rest.strip()
            if rest.endswith("{"):
                head = rest[:-1].strip()
                if head.startswith("*"): arr_key, buf = k, []; continue   # Vertices: *1234 {
                n = {"k": k, "args": [a.strip() for a in ARGS.findall(head)], "props": {}, "arr": {}, "kids": []}
                stack[-1]["kids"].append(n); stack.append(n); continue
            stack[-1]["props"].setdefault(k, []).append(rest)
    return root


def unq(s): return s.strip().strip('"')
def kid(n, k): return next((c for c in n["kids"] if c["k"] == k), None)


def p70(n):
    """Properties70 P lines: name -> list of the trailing values"""
    out = {}
    pr = kid(n, "Properties70")
    for v in (pr["props"].get("P", []) if pr else []):
        a = [x.strip() for x in ARGS.findall(v)]
        out[unq(a[0])] = [unq(x) for x in a[4:]]
    return out


def vec(P, k, d):
    try: return [float(x) for x in P[k][:3]]
    except Exception: return d


def rot(e):
    x, y, z = np.radians(e)
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    Rx = np.array([[1, 0, 0, 0], [0, cx, -sx, 0], [0, sx, cx, 0], [0, 0, 0, 1]])
    Ry = np.array([[cy, 0, sy, 0], [0, 1, 0, 0], [-sy, 0, cy, 0], [0, 0, 0, 1]])
    Rz = np.array([[cz, -sz, 0, 0], [sz, cz, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]])
    return Rz @ Ry @ Rx   # FBX eEulerXYZ: X first


def trs(t, r, s, pre=(0, 0, 0)):
    T = np.eye(4); T[:3, 3] = t
    S = np.diag([*s, 1.0])
    return T @ rot(pre) @ rot(r) @ S


def main(src, dst):
    root = parse(src)
    G = p70(kid(root, "GlobalSettings") or {"kids": []})
    up = int(float(G.get("UpAxis", ["1"])[0]))
    objs = {}
    for n in (kid(root, "Objects") or {"kids": []})["kids"]:
        try: objs[int(n["args"][0])] = n
        except Exception: pass
    parent, kids_of = {}, {}   # model -> parent model; any -> its connected children in order
    props_to = {}   # texture -> (material, property)
    for c in (kid(root, "Connections") or {"props": {}})["props"].get("C", []):
        a = [unq(x) for x in ARGS.findall(c)]
        ch, pa = int(a[1]), int(a[2])
        kids_of.setdefault(pa, []).append(ch)
        if a[0] == "OO" and ch in objs and objs[ch]["k"] == "Model": parent[ch] = pa
        if a[0] == "OP" and len(a) > 3: props_to.setdefault(pa, {})[a[3]] = ch
    name = lambda n: unq(n["args"][1]).split("::")[-1] if len(n["args"]) > 1 else "obj"
    local, glob = {}, {}
    def L(m):
        if m not in local:
            P = p70(objs[m])
            local[m] = trs(vec(P, "Lcl Translation", [0, 0, 0]), vec(P, "Lcl Rotation", [0, 0, 0]), vec(P, "Lcl Scaling", [1, 1, 1]), vec(P, "PreRotation", [0, 0, 0]))
        return local[m]
    def W(m):
        if m not in glob:
            p = parent.get(m, 0)
            glob[m] = (W(p) if p in objs and objs[p]["k"] == "Model" else np.eye(4)) @ L(m)
        return glob[m]
    def tex_of(mat):
        for prop in ("DiffuseColor", "Maps|base_color_map", "3dsMax|Parameters|base_color_map"):
            t = props_to.get(mat, {}).get(prop)
            if t and t in objs:
                pr = objs[t]["props"]
                f = unq((pr.get("RelativeFilename") or pr.get("FileName") or [""])[0])
                if f: return f.replace("\\", "/").split("/")[-1]
        for t in kids_of.get(mat, []):   # any picture hooked to the material
            if t in objs and objs[t]["k"] == "Texture":
                pr = objs[t]["props"]; f = unq((pr.get("RelativeFilename") or pr.get("FileName") or [""])[0])
                if f: return f.replace("\\", "/").split("/")[-1]
        return None

    out, mtl, mats_done, groups, vi = ["mtllib " + os.path.basename(os.path.splitext(dst)[0] + ".mtl")], [], set(), {}, 1
    used = set()
    for m, n in objs.items():
        if n["k"] != "Model": continue
        geo = next((objs[g] for g in kids_of.get(m, []) if g in objs and objs[g]["k"] == "Geometry"), None)
        if geo is None or "Vertices" not in geo["arr"]: continue
        mats = [g for g in kids_of.get(m, []) if g in objs and objs[g]["k"] == "Material"]
        P = p70(n)
        M = W(m) @ trs(vec(P, "GeometricTranslation", [0, 0, 0]), vec(P, "GeometricRotation", [0, 0, 0]), vec(P, "GeometricScaling", [1, 1, 1]))
        V = geo["arr"]["Vertices"].reshape(-1, 3)
        V = (np.c_[V, np.ones(len(V))] @ M.T)[:, :3]
        if up == 2: V = np.c_[V[:, 0], V[:, 2], -V[:, 1]]
        idx = geo["arr"]["PolygonVertexIndex"].astype(np.int64)
        uvn = kid(geo, "LayerElementUV")
        UV = uvi = None; uvmap = ""
        if uvn is not None and "UV" in uvn["arr"]:
            UV = uvn["arr"]["UV"].reshape(-1, 2)
            uvi = uvn["arr"].get("UVIndex")
            uvmap = unq(uvn["props"].get("MappingInformationType", ['"ByPolygonVertex"'])[0])
            if unq(uvn["props"].get("ReferenceInformationType", ['"Direct"'])[0]) == "Direct": uvi = None
        mn = kid(geo, "LayerElementMaterial")
        pm = mn["arr"].get("Materials").astype(np.int64) if mn is not None and "Materials" in mn["arr"] else None
        allsame = mn is None or unq(mn["props"].get("MappingInformationType", ['"AllSame"'])[0]) == "AllSame"
        nm = name(n)
        while nm in used: nm += "_"
        used.add(nm)
        chain, p = [], parent.get(m, 0)
        while p in objs and objs[p]["k"] == "Model": chain.insert(0, name(objs[p])); p = parent.get(p, 0)
        groups[nm] = chain
        out.append("o " + nm)
        poly, pi, cur, k = [], 0, None, 0
        for j, raw in enumerate(idx):
            v = int(~raw) if raw < 0 else int(raw)
            if UV is not None:
                if uvmap == "ByPolygonVertex": t = int(uvi[j]) if uvi is not None else j
                else: t = int(uvi[v]) if uvi is not None else v   # ByVertice / ByControlPoint
                uv = UV[t] if t < len(UV) else (0, 0)
            else: uv = (0, 0)
            poly.append((V[v], uv))
            if raw < 0:
                mi = 0 if allsame or pm is None else int(pm[min(pi, len(pm) - 1)])
                mat = mats[mi] if mi < len(mats) else (mats[0] if mats else None)
                mname = name(objs[mat]) if mat else "default"
                if mname != cur:
                    out.append("usemtl " + mname); cur = mname
                    if mname not in mats_done:
                        mats_done.add(mname); mtl.append("newmtl " + mname); mtl.append("Kd 0.8 0.8 0.8")
                        tf = tex_of(mat) if mat else None
                        if tf: mtl.append("map_Kd " + tf)
                ids = []
                for (x, y, z), (u, w) in poly:
                    out.append("v %.5f %.5f %.5f" % (x, y, z)); out.append("vt %.5f %.5f" % (u, w)); ids.append(vi); vi += 1
                out.append("f " + " ".join("%d/%d" % (i, i) for i in ids))
                poly = []; pi += 1; k += 1
    with open(dst, "w", encoding="utf8") as f: f.write("\n".join(out) + "\n")
    with open(os.path.splitext(dst)[0] + ".mtl", "w", encoding="utf8") as f: f.write("\n".join(mtl) + "\n")
    with open(dst + ".groups.json", "w", encoding="utf8") as f: json.dump(groups, f)
    print("wrote", dst, len(groups), "objects,", vi - 1, "corners, up axis", up)


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(a[0], a[1])
