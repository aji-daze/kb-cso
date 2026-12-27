# Builds the scarf (draped on Grau's real body surface) and the cookie (whole + bitten stages), AO baked by Cycles.
# Run (bpy from pip), after grau_body.py:  python grau_props.py ../src/grau_body.bin ../src/grau_props.bin
# Everything here is in three.js axes ("turn" space for the scarf, local space for the cookie, front = +z).
import bpy, sys, math, struct, random
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

BODY, OUT = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 256; scn.render.bake.target = 'VERTEX_COLORS'
scn.world = bpy.data.worlds.new('w')

def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces]); me.update()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
def activate(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def bake_ao(o, lo=0.25, gain=0.95, dist=0.6):
    activate(o); me = o.data
    if not me.materials: m = bpy.data.materials.new('m'); me.materials.append(m)
    scn.world.light_settings.distance = dist
    at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); me.attributes.active_color = at
    bpy.ops.object.bake(type='AO')
    a = np.array([c.color[0] for c in me.color_attributes['Col'].data])
    nb = [[] for _ in a]
    for e in me.edges: i, j = e.vertices; nb[i].append(j); nb[j].append(i)
    for _ in range(3): a = np.array([(a[i] * 2 + sum(a[j] for j in nb[i])) / (2 + len(nb[i])) for i in range(len(a))])
    return np.clip(lo + a * gain, 0, 1)
def normals(V, F):
    # smooth normals, welded across duplicated (uv seam) vertices
    V = np.asarray(V, float); F = np.asarray(F); key = {}; idx = np.array([key.setdefault(tuple(np.round(v, 5)), len(key)) for v in V])
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros((len(key), 3))
    for k in range(3): np.add.at(N, idx[F[:, k]], fn)
    N /= np.maximum(1e-9, np.linalg.norm(N, axis=1))[:, None]; return N[idx]
meshes = []
def emit(name, V, F, rgb, uv=None, N=None):
    V = np.asarray(V, float); F = np.asarray(F); N = normals(V, F) if N is None else N; hasuv = uv is not None
    assert len(V) < 65536
    b = name.encode().ljust(8, b'\0') + struct.pack('<3I', len(V), F.size, int(hasuv))
    b += np.round(V * 16000).astype('<i2').tobytes() + np.round(N * 127).astype('i1').tobytes()
    b += np.round(np.clip(rgb, 0, 1) * 255).astype('u1').tobytes() + (np.asarray(uv).astype('<f4').tobytes() if hasuv else b'') + F.astype('<u2').tobytes()
    meshes.append(b); print('mesh', name, len(V), 'v', len(F), 't')

# ---------------------------------------------------------------- body surface
raw = open(BODY, 'rb').read(); nV, nI = struct.unpack_from('<2I', raw, 4)
bv = np.frombuffer(raw, '<i2', nV * 3, 12).reshape(-1, 3) / 16000.0
o = 12 + nV * 10; o += o % 2; bf = np.frombuffer(raw, '<u2', nI, o).reshape(-1, 3)
bvh = BVHTree.FromPolygons([Vector(v) for v in bv], [tuple(int(i) for i in f) for f in bf])
body = mesh_obj('body', bv, bf)
def surf(phi, y):   # outermost radius of the body at this height, looking in from outside
    d = Vector((math.cos(phi), 0, math.sin(phi))); hit = bvh.ray_cast(d * 3 + Vector((0, y, 0)), -d)
    return 3 - hit[3]

# ---------------------------------------------------------------- scarf: loop
ARM = [math.atan2(0.38, 0.92), math.pi - math.atan2(0.38, 0.92)]
def adist(a, b): return abs((a - b + math.pi) % (2 * math.pi) - math.pi)
def cy(phi):        # centre line: dips under both arms so they can swing freely
    return -0.575 - sum(0.07 * math.exp(-(adist(phi, a) / 0.5) ** 2) for a in ARM) + 0.24 * math.exp(-(adist(phi, -math.pi / 2) / 0.7) ** 2)   # and rises over the tail at the back
HH, TH = 0.118, 0.062  # half height / half thickness
def sup(a, p=0.62): c, s = math.cos(a), math.sin(a); return math.copysign(abs(c) ** p, c), math.copysign(abs(s) ** p, s)
NA, NC = 220, 28
def frame(phi):
    y = cy(phi); d = np.array([math.cos(phi), 0, math.sin(phi)]); e = 0.09
    r0 = surf(phi, y); up = d * surf(phi, y + e) + [0, y + e, 0]; dn = d * surf(phi, y - e) + [0, y - e, 0]
    t = up - dn; t /= np.linalg.norm(t); n = d - t * d.dot(t); n /= np.linalg.norm(n)
    return d * r0 + [0, y, 0], t, n
fr = [frame(i / NA * 2 * math.pi) for i in range(NA)]
def blur(k, w=5): a = np.array([f[k] for f in fr]); return sum(np.roll(a, s, 0) for s in range(-w, w + 1)) / (2 * w + 1)
P, T, Nn = blur(0, 2), blur(1), blur(2)
V, uv, F = [], [], []
seg = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1); arc = np.concatenate([[0], np.cumsum(seg)]); reps = round(arc[-1] / 0.2); arc *= reps / arc[-1]
for i in range(NA + 1):
    p, t, n = P[i % NA], T[i % NA], Nn[i % NA]; phi = i / NA * 2 * math.pi
    fold = 1 + 0.10 * math.sin(phi * 5 + 0.6) + 0.06 * math.sin(phi * 11 + 2)       # soft bunching
    for j in range(NC + 1):
        u, w = sup(j / NC * 2 * math.pi); crease = 0.016 * math.exp(-((u - 0.15 - 0.2 * math.sin(phi * 2)) / 0.16) ** 2) * (w > 0)
        q = p + t * u * HH * (0.96 + 0.04 * fold) + n * (0.045 + w * TH * fold - crease)
        V.append(q); uv.append((arc[i], j / NC * 2.4))
W = NC + 1
for i in range(NA):
    for j in range(NC): a, b, c, d = i * W + j, i * W + j + 1, (i + 1) * W + j, (i + 1) * W + j + 1; F += [(a, c, b), (b, c, d)]
V = np.array(V); F = np.array(F)
def outward(V, F, ref):  # make the winding face away from the local centre line
    c = V[F].mean(1); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); return F if (fn * (c - ref(c))).sum() > 0 else F[:, ::-1]
F = outward(V, F, lambda c: np.array([(P + Nn * 0.045)[np.argmin(((P + Nn * 0.045 - x) ** 2).sum(1))] for x in c]))
# proof: every outer-half vertex must be outside the body
worst = 9
for v, k in zip(V, range(len(V))):
    if sup((k % W) / NC * 2 * math.pi)[1] > 0.3:
        loc, nn, _, dist = bvh.find_nearest(Vector(v)); sd = dist * (1 if (Vector(v) - loc).dot(nn) > 0 else -1)
        if sd < worst: worst, wp = sd, v
print('scarf outer clearance from body: %.3f' % worst, 'at', np.round(wp, 2)); assert worst > 0.03
# cloth between the outer surface and the skin: no body triangle may stick through the band
sb = BVHTree.FromPolygons([Vector(v) for v in V], [tuple(int(x) for x in f) for f in F]); bad = 0
for i in range(NA):
    for u in (-0.6, -0.3, 0, 0.3, 0.6):
        a = P[i] + T[i] * u * HH + Nn[i] * 0.5; h1 = sb.ray_cast(Vector(a), -Vector(Nn[i])); h2 = bvh.ray_cast(Vector(a), -Vector(Nn[i]))
        if h1[0] is None or (h2[0] is not None and h2[3] < h1[3]): bad += 1
print('body poking through scarf:', bad); assert bad == 0
loop = mesh_obj('loop', V, F); LV, LF, LUV = V, F, uv
lb = sb

# knot + hanging ends. origin of the ends = knot, so the app can let them swing
KX = -0.2; phiK = math.atan2(0.98, KX / 0.82)
i = min(range(NA), key=lambda i: abs(P[i][0] - KX) + (9 if P[i][2] < 0 else 0)); KP = P[i] + Nn[i] * 0.075; kt, kn = T[i], Nn[i]; ks = np.cross(kt, kn)
V, uv, F = [], [], []; NU, NW = 28, 40
for a in range(NU + 1):
    th = a / NU * math.pi
    for b in range(NW + 1):
        ph = b / NW * 2 * math.pi; s = math.sin(th) ** 0.75; x, y, z = s * math.cos(ph) * 0.115, math.cos(th) * 0.142, s * math.sin(ph) * 0.082
        f = 1 + 0.05 * math.cos(ph * 5 + y * 9)
        V.append(KP + ks * x * f + kt * y + kn * z * f); uv.append((b / NW * 3, a / NU * 1.5))
W2 = NW + 1
for a in range(NU):
    for b in range(NW): p, q, r, s = a * W2 + b, a * W2 + b + 1, (a + 1) * W2 + b, (a + 1) * W2 + b + 1; F += ([(p, q, r)] if a == 0 else []) + ([(p, q, r)] if a == NU - 1 else []) + ([(p, q, r), (q, s, r)] if 0 < a < NU - 1 else [])
    if a == 0: F = [(b, W2 + b + 1, W2 + b) for b in range(NW)]
    if a == NU - 1: F += []
KV = np.array(V); KF = outward(KV, np.array(F), lambda c: KP); KUV = uv; knot = mesh_obj('knot', KV, KF)

def end(cx, length, zoff, width, lean):
    V, uv, C, F = [], [], [], []; NL, NX = 46, 20
    zs = KP[2] + zoff
    for a in range(NL + 1):
        k = a / NL; y = KP[1] - 0.05 - k * length; w = width * (0.62 + 0.38 * min(1, k * 3.2)); x0 = cx + lean * k
        for b in range(NX + 1):
            u, v = sup(b / NX * 2 * math.pi, 0.55); wave = 0.012 * math.sin(k * 5 + u * 1.5 + cx * 20)
            V.append((x0 + u * w, y, zs + v * 0.026 + wave * k)); uv.append((k * length / 0.2, u * 0.6 + (0 if v >= 0 else 3)))
            C.append(1 if 0.70 < k < 0.79 or 0.86 < k < 0.95 else 0)
    W = NX + 1
    for a in range(NL):
        for b in range(NX): p, q, r, s = a * W + b, a * W + b + 1, (a + 1) * W + b, (a + 1) * W + b + 1; F += [(p, q, r), (q, s, r)]
    for ring in (0, NL * W):                       # caps
        for b in range(1, NX - 1): F.append((ring, ring + b, ring + b + 1) if ring else (ring, ring + b + 1, ring + b))
    yb = KP[1] - 0.05 - length                    # fringe
    for f in range(7):
        fx = cx + lean + (f / 6 * 2 - 1) * width * 0.86; o = len(V); L = 0.055 + 0.008 * math.sin(f * 2.3)
        for a in range(5):
            r = 0.0125 * (1 + 0.35 * math.sin(a / 4 * math.pi)) * (0.35 if a == 4 else 1)
            for b in range(8): g = b / 8 * 2 * math.pi; V.append((fx + math.cos(g) * r + 0.004 * math.sin(f + a), yb + 0.008 - a / 4 * L, zs + math.sin(g) * r + 0.012 * math.sin(5 + cx * 20))); uv.append((0, 0)); C.append(1)
        for a in range(4):
            for b in range(8): p, q, r, s = o + a * 8 + b, o + a * 8 + (b + 1) % 8, o + a * 8 + 8 + b, o + a * 8 + 8 + (b + 1) % 8; F += [(p, q, r), (q, s, r)]
        for b in range(1, 7): F.append((o + 32, o + 32 + b, o + 33 + b))
    V = np.array(V); return V, np.array(F), uv, C
E = [end(KX - 0.045, 0.25, 0.015, 0.088, -0.035), end(KX + 0.055, 0.19, -0.035, 0.084, 0.03)]
EV, EF, EUV, EC, off = [], [], [], [], 0
for v, f, u, c in E: EV.append(v); EF.append(f + off); EUV += u; EC += c; off += len(v)
EV = np.vstack(EV); EF = np.vstack(EF); ends = mesh_obj('ends', EV, EF)
fn = normals(EV, EF); print('ends winding ok:', float(((fn[:21] * (EV[:21] - EV[:21].mean(0)))).sum()) > 0)
print('ends min clearance: %.3f' % min(bvh.find_nearest(Vector(v))[3] for v in EV))

WOOL, CREAM = np.array([0.105, 0.225, 0.40]), np.array([0.80, 0.83, 0.86])
aoL, aoK, aoE = bake_ao(loop, 0.12, 1.0), bake_ao(knot, 0.12, 1.0), bake_ao(ends, 0.2, 1.0)
emit('loop', LV, LF, WOOL * aoL[:, None], LUV); emit('knot', KV, KF, WOOL * aoK[:, None], KUV)
emit('ends', EV - KP, EF, np.where(np.array(EC)[:, None] == 1, CREAM, WOOL) * aoE[:, None], EUV)
KNOT = KP
for o in (body, loop, knot, ends): bpy.data.objects.remove(o)

# ---------------------------------------------------------------- cookie
R = 0.235
random.seed(11)
def nz(p, s, o=0): return noise.noise(Vector((p[0] * s + o, p[1] * s + o * 2, p[2] * s - o)))
BITES = [[], [(0.10, 0.235, 0.085), (0.0, 0.255, 0.075), (0.185, 0.165, 0.075)],
         [(0.10, 0.20, 0.10), (-0.03, 0.17, 0.095), (0.20, 0.10, 0.09), (-0.155, 0.185, 0.09), (0.08, 0.10, 0.08), (0.21, 0.21, 0.1), (0.0, 0.27, 0.1)]]
spots = [(0.02, 0.03), (-0.11, 0.07), (0.12, 0.075), (-0.06, -0.09), (0.075, -0.075), (-0.155, -0.035), (0.16, -0.03), (0.02, 0.15), (-0.09, 0.165), (0.0, -0.17), (0.115, -0.155), (-0.13, -0.135), (0.10, 0.175)]
CH = [(x + random.uniform(-.008, .008), y + random.uniform(-.008, .008), random.uniform(0.024, 0.034), random.uniform(0, 6.28), random.uniform(0.75, 1.05)) for x, y in spots]
def top(x, y): r = math.hypot(x, y) / R; return 0.052 * math.sqrt(max(0, 1 - r ** 4)) + 0.010 * math.exp(-(r / 0.5) ** 2)
for stage, bites in enumerate(BITES):
    V, F = [], []; NR, NP = 90, 200                       # dough: superellipsoid disc
    for a in range(NR + 1):
        th = a / NR * math.pi; cr, cz = math.sin(th) ** 0.55, math.copysign(abs(math.cos(th)) ** 0.75, math.cos(th))
        for b in range(NP):
            g = b / NP * 2 * math.pi; rr = R * cr * (1 + 0.035 * nz((math.cos(g), math.sin(g), 0), 1.7, 3) + 0.012 * nz((math.cos(g), math.sin(g), 0), 5, 8))
            V.append((rr * math.cos(g), rr * math.sin(g), cz * (0.052 if cz > 0 else 0.036)))
    for a in range(NR):
        for b in range(NP): p, q, r, s = a * NP + b, a * NP + (b + 1) % NP, (a + 1) * NP + b, (a + 1) * NP + (b + 1) % NP; F += [(p, r, q), (q, r, s)]
    d = mesh_obj('dough', V, F); activate(d)
    d.data.remesh_voxel_size = 0.0045; bpy.ops.object.voxel_remesh()
    for k, (x, y, r) in enumerate(bites):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=0.4, location=(x, y, 0)); c = bpy.context.active_object; activate(d)
        m = d.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'; bpy.ops.object.modifier_apply(modifier='b'); bpy.data.objects.remove(c)
    if bites: bpy.ops.object.voxel_remesh()
    m = d.modifiers.new('s', 'SMOOTH'); m.factor = 0.5; m.iterations = 4; bpy.ops.object.modifier_apply(modifier='s')
    me = d.data; cut = lambda p: min([math.hypot(p[0] - x, p[1] - y) - r for x, y, r in bites] or [9])
    N0 = [Vector(v.normal) for v in me.vertices]; crackv = {}
    for v, n in zip(me.vertices, N0):
        p = v.co.copy(); c = cut(p); inner = max(0.0, 1 - max(0, c) / 0.012)
        ridge = 1 - abs(nz(p, 9, 5) + 0.35 * nz(p, 21, 2)) * 5.5                    # crackle
        front = max(0.0, n.z); r = math.hypot(p.x, p.y) / R; crack = max(0.0, ridge) ** 2 * front * (1 - inner) * min(1, r * 1.6 + 0.25)
        h = 0.007 * nz(p, 13, 1) + 0.0035 * nz(p, 38, 4) - 0.010 * crack + inner * (0.009 * nz(p, 45, 7) + 0.006 * nz(p, 80, 9))
        for cx, cy_, cr, *_ in CH: q = math.hypot(p.x - cx, p.y - cy_); h += 0.006 * math.exp(-((q - cr * 1.15) / 0.008) ** 2) * front   # dough swells round each chip
        v.co = p + n * h; crackv[v.index] = 0
    me.update(); tr = sum(len(p.vertices) - 2 for p in me.polygons)
    m = d.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, 9000 / tr); m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
    m = d.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t')
    CV, CF, off = [], [], 0                                # chocolate chips: soft teardrops / broken chunks
    for x, y, r, rot, hgt in CH:
        if cut((x, y)) < r * 0.55: continue
        A, B = 10, 15; vs = []
        for a in range(A + 1):
            th = a / A * math.pi; s = math.sin(th)
            for b in range(B): g = b / B * 2 * math.pi; q = r * s ** 0.8 * (1 + 0.16 * math.cos(3 * g + rot) + 0.05 * math.sin(5 * g)); vs.append((x + math.cos(g) * q, y + math.sin(g) * q * hgt, top(x, y) - 0.004 + math.cos(th) * r * 0.72 * (1 + 0.10 * math.cos(g + rot))))
        CV += vs
        for a in range(A):
            for b in range(B): p, q, i2, s = a * B + b, a * B + (b + 1) % B, (a + 1) * B + b, (a + 1) * B + (b + 1) % B; CF += [(off + p, off + i2, off + q), (off + q, off + i2, off + s)]
        off += len(vs)
    ch = mesh_obj('chips', CV, CF)
    aoD, aoC = bake_ao(d, 0.12, 1.0, 0.2), bake_ao(ch, 0.35, 0.8, 0.2)
    DV = np.array([v.co[:] for v in d.data.vertices]); DF = np.array([p.vertices[:] for p in d.data.polygons]); NN = np.array([v.normal[:] for v in d.data.vertices])
    gold, brown, pale, dark = map(np.array, ((0.60, 0.315, 0.105), (0.33, 0.125, 0.034), (0.78, 0.53, 0.255), (0.23, 0.085, 0.025))); col = []
    for p, n in zip(DV, NN):
        r = math.hypot(p[0], p[1]) / R; e = min(1, max(0, (r - 0.62) / 0.36)) ** 1.5; toast = min(1, max(0, 0.75 * e + 0.32 * nz(p, 8, 6) + 0.18 * nz(p, 30, 3)))
        c = gold + (brown - gold) * toast; c = c + (dark - c) * (0.35 if n[2] < -0.4 else 0)
        rid = max(0.0, 1 - abs(nz(p, 9, 5) + 0.35 * nz(p, 21, 2)) * 5.5) ** 2 * max(0, n[2]); c = c + (pale - c) * 0.35 * rid
        i_ = max(0.0, 1 - max(0, cut(p)) / 0.012); c = c + (pale * (1 + 0.25 * nz(p, 60, 2)) - c) * i_
        col.append(c)
    emit('dough%d' % stage, DV, DF, np.array(col) * aoD[:, None], N=NN)
    CV = np.array(CV); emit('chips%d' % stage, CV, np.array(CF), np.array([0.062, 0.022, 0.010]) * aoC[:, None])
    bpy.data.objects.remove(d); bpy.data.objects.remove(ch)

buf = b'GRP1' + struct.pack('<I3f', len(meshes), *KNOT) + b''.join(meshes)
open(OUT, 'wb').write(buf); print('OK', OUT, len(buf), 'bytes')
