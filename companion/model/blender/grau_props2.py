# Builds every other prop (book, cushion, blanket, mug, crown, teddy, glasses, laptop, ball, seasonal set, headphones, bubble wand).
# Run (bpy from pip):  python grau_props2.py ../src/grau_props2.bin [name ...]
# three.js axes, y up, front = +z. Mesh names are "<prop>_<material class>"; classes are mapped to materials in grau.js:
#   m matte  g glazed/glossy  c cloth (uv)  f fur  M metal  e glowing
import bpy, bmesh, sys, math, struct, random
import numpy as np
from mathutils import Vector, Matrix, Euler, noise
from math import sin, cos, pi, hypot

OUT = sys.argv[1]; ONLY = sys.argv[2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 128; scn.render.bake.target = 'VERTEX_COLORS'
scn.world = bpy.data.worlds.new('w'); random.seed(5)
def srgb(h): return np.array([(((h >> s) & 255) / 255) ** 2.2 for s in (16, 8, 0)])
def nz(p, s, o=0.0): return noise.noise(Vector((p[0] * s + o, p[1] * s + o * 2, p[2] * s - o)))

class Part:
    def __init__(s, V, F, col=0xffffff, cls='m', uv=None):
        s.V = np.asarray(V, float); s.F = np.asarray(F, int); s.cls = cls; s.uv = uv; c = srgb(col) if isinstance(col, int) else np.asarray(col, float)
        s.C = np.tile(c, (len(s.V), 1)) if c.ndim == 1 else c
    def move(s, loc=(0, 0, 0), rot=(0, 0, 0), scale=1):
        M = np.array(Euler(rot, 'XYZ').to_matrix()); s.V = (s.V * scale) @ M.T + np.array(loc); return s
    def tint(s, fn): s.C = np.array([fn(v, c) for v, c in zip(s.V, s.C)]); return s
    def warp(s, fn): s.V = np.array([fn(v) for v in s.V]); return s
    def copy(s): q = Part(s.V.copy(), s.F.copy(), s.C.copy(), s.cls, s.uv); return q
def from_obj(o, col, cls):
    dg = bpy.context.evaluated_depsgraph_get(); me = o.evaluated_get(dg).to_mesh(); bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.ensure_lookup_table(); bm.verts.index_update()
    V = [v.co[:] for v in bm.verts]; F = [[v.index for v in f.verts] for f in bm.faces]; bm.free(); bpy.data.objects.remove(o); return Part(V, F, col, cls)
def obj(V, F):
    me = bpy.data.meshes.new('x'); me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(int(i) for i in f) for f in F]); me.update()
    o = bpy.data.objects.new('x', me); scn.collection.objects.link(o); return o
def grid(NA, NB, fn, closeb=True, uvs=None):   # rows a, columns b (b wraps geometrically; seam vertices are duplicated)
    V = [fn(a / NA, b / NB) for a in range(NA + 1) for b in range(NB + 1)]; W = NB + 1; F = []
    for a in range(NA):
        for b in range(NB): p, q, r, s = a * W + b, a * W + b + 1, (a + 1) * W + b, (a + 1) * W + b + 1; F += [(p, q, r), (q, s, r)]
    uv = [(b / NB * uvs[0], a / NA * uvs[1]) for a in range(NA + 1) for b in range(NB + 1)] if uvs else None
    return V, F, uv
def lathe(prof, n=48, col=0xffffff, cls='m', fn=None, sub=1, uvs=None):   # prof from bottom to top: outward winding
    P = np.array(prof, float)
    for _ in range(sub):   # Chaikin rounding
        Q = [P[0]];
        for a, b in zip(P[:-1], P[1:]): Q += [a * .75 + b * .25, a * .25 + b * .75]
        P = np.array(Q + [P[-1]])
    def f(a, b):
        r, y = P[round(a * (len(P) - 1))]; g = -b * 2 * pi; v = (r * cos(g), y, r * sin(g)); return fn(v, g, a) if fn else v
    V, F, uv = grid(len(P) - 1, n, f, uvs=uvs); return Part(V, [(p, r, q) for p, q, r in F] if False else F, col, cls, uv).__fix__()
def __fix__(s):   # outward winding by signed volume
    a, b, c = (s.V[s.F[:, k]] for k in range(3)); vol = (a * np.cross(b, c)).sum()
    if vol < 0: s.F = s.F[:, ::-1]
    return s
Part.__fix__ = __fix__
def ell(c, r, col, cls='m', n=20, uvs=None):
    r = (r, r, r) if np.isscalar(r) else r
    V, F, uv = grid(n * 2 // 3, n, lambda a, b: (c[0] + r[0] * sin(a * pi) * cos(b * 2 * pi), c[1] + r[1] * cos(a * pi), c[2] + r[2] * sin(a * pi) * sin(b * 2 * pi)), uvs=uvs); 
    p = Part(V, F, col, cls, uv); p.V -= c; p.__fix__(); p.V += c; return p
def tube(pts, rad, col, cls='m', n=10, closed=False):
    P = [Vector(p) for p in pts]; N = len(P); V, F = [], []; up = None
    for i, p in enumerate(P):
        t = ((P[(i + 1) % N] if closed or i < N - 1 else p) - (P[i - 1] if closed or i > 0 else p)).normalized()
        if up is None: up = t.orthogonal().normalized()
        up = (up - t * up.dot(t)).normalized(); s = t.cross(up); r = rad[i] if hasattr(rad, '__len__') else rad
        for k in range(n): g = k / n * 2 * pi; V.append(p + (up * cos(g) + s * sin(g)) * r)
    for i in range(N if closed else N - 1):
        j = (i + 1) % N
        for k in range(n): a, b, c, d = i * n + k, i * n + (k + 1) % n, j * n + k, j * n + (k + 1) % n; F += [(a, b, c), (b, d, c)]
    if closed and N > 2:   # hide any twist by reconnecting to the nearest vertex
        k0 = min(range(n), key=lambda k: (V[k] - V[(N - 1) * n]).length); F = F[:-(2 * n)]
        for k in range(n): a, b, c, d = (N - 1) * n + k, (N - 1) * n + (k + 1) % n, (k0 + k) % n, (k0 + k + 1) % n; F += [(a, b, c), (b, d, c)]
    if not closed:
        for k in range(1, n - 1): F += [(0, k + 1, k), ((N - 1) * n, (N - 1) * n + k, (N - 1) * n + k + 1)]
    return Part([tuple(v) for v in V], F, col, cls)
def box(w, h, d, bev, col, cls='m', seg=2):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.active_object; o.scale = (w, h, d); bpy.ops.object.transform_apply(scale=True)
    m = o.modifiers.new('b', 'BEVEL'); m.width = bev; m.segments = seg; m.limit_method = 'NONE'; return from_obj(o, col, cls)
def slab(pts, depth, bev, col, cls='m', seg=2):   # extruded outline in xy, centred on z=0
    bm = bmesh.new(); vs = [bm.verts.new((x, y, -depth / 2)) for x, y in pts]; f = bm.faces.new(vs); r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in r['geom']:
        if isinstance(v, bmesh.types.BMVert): v.co.z = depth / 2
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); me = bpy.data.meshes.new('x'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('x', me); scn.collection.objects.link(o)
    if bev: m = o.modifiers.new('b', 'BEVEL'); m.width = bev; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = 0.9
    return from_obj(o, col, cls)
def star(n, R, r, rot=pi / 2): return [((R if i % 2 == 0 else r) * cos(rot + i * pi / n), (R if i % 2 == 0 else r) * sin(rot + i * pi / n)) for i in range(2 * n)]
def fuse(parts, vox, smooth, tris, cls='m'):       # union by voxel remesh, colours from the nearest source part
    V = np.vstack([p.V for p in parts]); off = 0; F = []
    for p in parts: F.append(p.F + off); off += len(p.V)
    o = obj(V, np.vstack(F)); bpy.context.view_layer.objects.active = o; o.select_set(True); o.data.remesh_voxel_size = vox; bpy.ops.object.voxel_remesh()
    m = o.modifiers.new('s', 'SMOOTH'); m.factor = 0.5; m.iterations = smooth; t = sum(len(p.vertices) - 2 for p in o.data.polygons); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / t)
    q = from_obj(o, 0xffffff, cls); from mathutils.kdtree import KDTree; kd = KDTree(len(V)); [kd.insert(Vector(v), i) for i, v in enumerate(V)]; kd.balance(); C = np.vstack([p.C for p in parts]); q.C = np.array([C[kd.find(Vector(v))[1]] for v in q.V]); return q

meshes = []
def finish(name, parts, lo=0.18, gain=1.0, dist=0.5, floor=False):
    groups = {}
    for p in parts: groups.setdefault(p.cls, []).append(p)
    objs = []
    for cls, ps in groups.items():
        off = 0; F = []
        for p in ps: F.append(p.F + off); off += len(p.V)
        V = np.vstack([p.V for p in ps]); F = np.vstack(F); C = np.vstack([p.C for p in ps]); uv = np.vstack([np.asarray(p.uv) if p.uv is not None else p.V[:, :2] * 5 for p in ps]) if cls == 'c' else None
        a, b, c = (V[F[:, k]] for k in range(3)); keep = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-9; F = F[keep]; objs.append((cls, V, F, C, uv, obj(V, F), [len(p.V) for p in ps]))
    fl = None
    if floor: bpy.ops.mesh.primitive_plane_add(size=6); fl = bpy.context.active_object; fl.rotation_euler = (pi / 2, 0, 0); fl.location = (0, floor, 0)
    scn.world.light_settings.distance = dist
    for cls, V, F, C, uv, o, lens in objs:
        me = o.data; me.materials.append(bpy.data.materials.new('m')); at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); me.attributes.active_color = at
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO')
        A = np.array([c.color[0] for c in me.color_attributes['Col'].data]); E = np.array([e.vertices[:] for e in me.edges])
        for _ in range(2): S, N_ = A * 2, np.full(len(A), 2.0); np.add.at(S, E[:, 0], A[E[:, 1]]); np.add.at(S, E[:, 1], A[E[:, 0]]); np.add.at(N_, E[:, 0], 1); np.add.at(N_, E[:, 1], 1); A = S / N_
        A = np.clip(lo + A * gain, 0, 1)
        key = {}; off = 0; idx = []                    # weld normals per part
        for pi_, n in enumerate(lens): idx += [key.setdefault((pi_,) + tuple(np.round(v, 5)), len(key)) for v in V[off:off + n]]; off += n
        idx = np.array(idx); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros((len(key), 3))
        for k in range(3): np.add.at(N, idx[F[:, k]], fn)
        N /= np.maximum(1e-12, np.linalg.norm(N, axis=1))[:, None]; N = N[idx]; nm = f'{name}_{cls}'; assert len(nm) <= 8 and len(V) < 65536 and np.abs(V).max() < 2.04, (nm, len(V), np.abs(V).max())
        b = nm.encode().ljust(8, b'\0') + struct.pack('<3I', len(V), F.size, int(uv is not None)) + np.round(V * 16000).astype('<i2').tobytes() + np.round(N * 127).astype('i1').tobytes()
        b += np.round(np.clip(C * (1 if cls == 'e' else A[:, None]), 0, 1) * 255).astype('u1').tobytes() + (uv.astype('<f4').tobytes() if uv is not None else b'') + F.astype('<u2').tobytes(); meshes.append(b); print('mesh', nm, len(V), 'v', len(F), 't', len(b) // 1024, 'KB')
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
def prop(f):
    if not ONLY or f.__name__ in ONLY: f()

# ------------------------------------------------------------------ props
@prop
def book():
    P = []; NAVY, GOLD = 0x2c4666, 0xd9b35a
    for s in (-1, 1):
        H = []
        H.append(box(0.43, 0.58, 0.028, 0.011, NAVY).move((0.225, 0, 0)))
        def page(a, b):       # page block, swelling toward the gutter; thin layers give the leaf edges
            g = b * 2 * pi; return 0
        L = 9
        for i in range(L):
            z = -0.018 - i * 0.0068; w = 0.385 - 0.0016 * i
            q = box(w, 0.535, 0.0056, 0.0018, 0xf2ead8 if i % 2 else 0xdccfb4, seg=1); q.move((0.012 + w / 2, 0, z)); q.warp(lambda v: (v[0], v[1], v[2] - 0.022 * math.exp(-((v[0] - 0.07) / 0.09) ** 2) * (i / L))); H.append(q)
        fr = [(x, y) for x, y in ((0.05, -0.25), (0.405, -0.25), (0.405, 0.25), (0.05, 0.25))]
        H.append(tube([(x, y, 0.0155) for (x0, y0), (x1, y1) in zip(fr, fr[1:] + fr[:1]) for k in range(6) for x, y in [(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6)]], 0.0042, GOLD, 'M', 6, True))
        for x, y in fr: H.append(ell((x, y, 0.015), (0.02, 0.02, 0.008), GOLD, 'M', 10))
        if s > 0: H.append(slab(star(4, 0.1, 0.03), 0.012, 0.003, GOLD, 'M').move((0.227, 0.03, 0.017))); H.append(tube([(0.227 + 0.13 * cos(a / 30 * 2 * pi), 0.03 + 0.13 * sin(a / 30 * 2 * pi), 0.0155) for a in range(30)], 0.0035, GOLD, 'M', 6, True))
        else: H += [slab(star(4, 0.035, 0.011), 0.01, 0.002, GOLD, 'M').move((0.227, y, 0.016)) for y in (0.1, 0, -0.1)]
        for h in H:
            if s < 0: h.V[:, 0] *= -1; h.F = h.F[:, ::-1]
            P.append(h.move(rot=(0, s * 0.35, 0)))
    P.append(tube([(0, y, 0.004) for y in np.linspace(-0.289, 0.289, 12)], 0.03, NAVY, n=14))
    for y in (-0.19, -0.07, 0.07, 0.19): P.append(tube([(0.031 * cos(a), y, 0.004 + 0.031 * sin(a)) for a in np.linspace(-0.2, pi + 0.2, 12)], 0.005, GOLD, 'M', 6))
    r = [(0.02 + 0.012 * sin(k * 5), -0.24 - k * 0.17, -0.03 + 0.012 * sin(k * 4)) for k in np.linspace(0, 1, 14)]
    rb = grid(13, 1, lambda a, b: tuple(np.array(r[round(a * 13)]) + ((b - 0.5) * 0.034, 0, 0))); P += [Part(rb[0], rb[1], 0xb8404c), Part(np.array(rb[0]) - (0, 0, 0.001), np.array(rb[1])[:, ::-1], 0xb8404c)]
    finish('book', P, dist=0.3)

@prop
def cushion():
    SX, SZ, H = 1.52, 1.18, 0.25
    def se(g, p=0.42): c, s = cos(g), sin(g); return math.copysign(abs(c) ** p, c), math.copysign(abs(s) ** p, s)
    def f(a, b):
        g = -b * 2 * pi; x, z = se(g); up = a < 0.5; k = 1 - abs(a * 2 - 1); r = k ** 0.62     # bottom pole -> rim -> top pole
        corner = abs(sin(2 * g)) ** 3; pinch = 1 - 0.07 * (1 - corner) * r ** 6
        h = H * (1 - r ** 3.2) ** 0.62; w = 0.016 * sin(g * 26 + 3 * sin(g * 3)) * r ** 5 * (1 - r ** 14) * 2
        dent = 0.055 * math.exp(-((r * 1.5) ** 2)) if not up else 0
        return (SX * x * r * pinch, (h - dent + w) * (-0.55 if up else 1), SZ * z * r * pinch)
    V, F, uv = grid(44, 120, f, uvs=(34, 26)); c = Part(V, F, 0xb9cde4, 'c', [(v[0] * 6, v[2] * 6) for v in V]).__fix__()
    c.tint(lambda v, q: srgb(0xe9eff6) if (abs(v[0]) / SX > 0.70 and abs(v[0]) / SX < 0.76) or (abs(v[2]) / SZ > 0.70 and abs(v[2]) / SZ < 0.77) else q)
    rim = []
    for i in range(140): g = i / 140 * 2 * pi; x, z = se(g); pinch = 1 - 0.07 * (1 - abs(sin(2 * g)) ** 3); rim.append((SX * x * pinch, 0.0, SZ * z * pinch))
    P = [c, tube(rim, 0.026, 0x5f86ad, 'm', 8, True)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            b = np.array([sx * SX * 0.88, 0.0, sz * SZ * 0.88]); d = np.array([sx * 0.8, -0.2, sz * 0.6]); P.append(ell(b, 0.045, 0x5f86ad, n=12))
            for k in range(9): o = np.array([sin(k * 2.4), cos(k * 1.7) * 0.6, cos(k * 2.4)]) * 0.026; P.append(tube([b + d * t * 0.17 + o * (0.5 + t) + (0, -0.07 * t * t, 0) for t in np.linspace(0.1, 1, 5)], [0.013, 0.014, 0.013, 0.012, 0.006], 0xe9eff6, 'm', 6))
    finish('cush', P, dist=0.4)

@prop
def blanket():
    # one cloak with a face opening, parametrised around the +z axis; body-local space (body scale 1, .96, .98)
    AH, AV, CY = 0.92, 0.42, 0.045; YF = -1.02
    def surf(al, be, off=0.0):
        d = np.array([sin(al) * cos(be), sin(al) * sin(be), cos(al)]); c = np.array([0, CY, 0]); b_ = d.dot(c); r = -b_ + math.sqrt(b_ * b_ - c.dot(c) + 1); p = c + d * r
        k = min(1, (al - edge(be)) / 0.35); p = p * (1.045 + 0.075 * k * (2 - k) + off); az = math.atan2(p[2], p[0]); h = hypot(p[0], p[2]); low = min(1, max(0, (-p[1] - 0.12) / 0.75)); s = low * low * (3 - 2 * low)
        if p[1] < 0.1: want = 1.12 + 0.13 * s + 0.045 * s * sin(az * 13 + 2 * sin(az * 2)) + 0.02 * s * sin(az * 29); p[0] *= 1 + s * (want / max(h, 0.25) - 1) if h > 0.25 else 1; p[2] *= 1 + s * (want / max(h, 0.25) - 1) if h > 0.25 else 1
        top = max(0, p[1] - 0.75); p[1] += top * 0.22; p[2] -= top * 0.30; p += p * 0.010 * nz(p, 3.2, 2) * (1 + 2 * k); p[1] = max(YF, p[1]); return p
    def edge(be): c, s = cos(be) / AH, sin(be) / AV; return (abs(c) ** 2.6 + abs(s) ** 2.6) ** (-1 / 2.6)
    NA, NB = 60, 132
    V, F, uv = grid(NA, NB, lambda a, b: surf(edge(b * 2 * pi) + (pi - 0.02 - edge(b * 2 * pi)) * a, b * 2 * pi)); c = Part(V, F, 0x5d7fa8, 'c', None); c.uv = [(math.atan2(v[1], v[0]) * 6, v[2] * 6) for v in c.V]
    fn = np.cross(c.V[c.F[:, 1]] - c.V[c.F[:, 0]], c.V[c.F[:, 2]] - c.V[c.F[:, 0]]); 
    if (fn * c.V[c.F].mean(1)).sum() < 0: c.F = c.F[:, ::-1]
    P = [c, tube([surf(edge(i / 110 * 2 * pi) + 0.012, i / 110 * 2 * pi) for i in range(110)], 0.048, 0xdbe6f2, 'f', 12, True)]
    done = []
    for i in range(1500):                                   # appliqué stars following the cloth
        al, be = random.uniform(0.5, 2.9), random.uniform(0, 2 * pi); R = random.choice((0.055, 0.075, 0.095))
        if al < edge(be) + 0.2: continue
        p = surf(al, be)
        if p[1] < -0.86 or any(np.linalg.norm(p - q) < 0.26 for q in done): continue
        done.append(p); e = 1e-2; u = surf(al + e, be) - p; w = surf(al, be + e) - p; u /= np.linalg.norm(u); n = np.cross(u, w); n /= np.linalg.norm(n); n = n if n.dot(p) > 0 else -n; w = np.cross(n, u); a0 = random.uniform(0, 1)
        S = star(5, R, R * 0.47, a0); top = [];
        for x, y in S: q = p + u * x + w * y; top.append(q)
        VV = [p + n * 0.022] + [q * 1.0 + n * 0.014 for q in top] + [q - n * 0.03 for q in top]; FF = [(0, 1 + k, 1 + (k + 1) % 10) for k in range(10)] + [t for k in range(10) for t in ((1 + k, 11 + k, 1 + (k + 1) % 10), (1 + (k + 1) % 10, 11 + k, 11 + (k + 1) % 10))]
        s = Part(VV, FF, 0xeef3f8, 'm'); s.V -= p; s.__fix__(); s.V += p; P.append(s)
    finish('blan', P, dist=0.35)

def mugshape(P, col=0x34506e):
    P.append(lathe([(0, -0.17), (0.13, -0.17), (0.165, -0.168), (0.175, -0.15), (0.2, -0.08), (0.214, 0.02), (0.219, 0.12), (0.224, 0.165), (0.221, 0.178), (0.21, 0.178), (0.203, 0.165), (0.2, 0.1), (0.195, 0.0)], 56, col, 'g', sub=2).tint(lambda v, c: srgb(0xefe7d8) if hypot(v[0], v[2]) < 0.2065 and v[1] > -0.02 else c))
    P.append(tube([(0.205 + 0.115 * sin(t) * 1.0, 0.015 + 0.098 * cos(t), 0) for t in np.linspace(0.12, pi - 0.12, 18)], [0.03 - 0.006 * sin(i / 17 * pi) for i in range(18)], col, 'g', 14))
    s = slab(star(4, 0.1, 0.032), 0.05, 0.006, 0xe9f3fa, 'g'); s.warp(lambda v: (v[0], v[1], math.sqrt(max(0, 0.2125 ** 2 - v[0] ** 2)) + v[2] * 0.4 - 0.002)); P.append(s)
    P.append(lathe([(0.0, 0.118), (0.12, 0.118), (0.19, 0.1175), (0.2025, 0.123)], 40, 0x7a4a26, 'g', lambda v, g, a: (v[0], v[1] + 0.002 * sin(g * 3), v[2])).tint(lambda v, c: c * (0.75 + 0.9 * min(1, hypot(v[0], v[2]) / 0.2) ** 6)))
    return P
@prop
def mug(): finish('mug', mugshape([]), dist=0.3)

@prop
def crown():
    P = []; N = 5; G = 0xeab54c
    def top(g): u = (g / (2 * pi) * N) % 1; k = abs(u - 0.5) * 2; return 0.05 + 0.17 * k ** 1.7
    prof = [(-1, 0), (0, 0), (1, 0), (1, 1), (0.6, 1.0), (-0.6, 1.0), (-1, 1), (-1, 0)]
    def f(a, b):
        i = round(a * 28); g = b * 2 * pi; T = top(g); 
        if i <= 14: k = i / 14; r = 0.228 + 0.020 * k + 0.010; y = -0.07 + (T + 0.07) * k
        else: k = 1 - (i - 14) / 14; r = 0.228 + 0.020 * k - 0.010; y = -0.07 + (T + 0.07) * k
        if i in (0, 28): r = 0.228
        if i == 14: r = 0.248; y += 0.008
        return (r * cos(g), y, r * sin(g))
    V, F, _ = grid(28, 150, f); c = Part(V, F, G, 'M').__fix__(); P.append(c)
    for y, r, t in ((-0.062, 0.229, 0.017), (0.018, 0.24, 0.0085)): P.append(tube([(r * cos(i / 60 * 2 * pi), y, r * sin(i / 60 * 2 * pi)) for i in range(60)], t, G, 'M', 10, True))
    for i in range(N):
        g = i / N * 2 * pi; P.append(ell((0.25 * cos(g), 0.245, 0.25 * sin(g)), 0.031, G, 'M', 16)); h = g + pi / N
        for a, col, rr in ((g, 0xc23a4a, 0.028), (h, 0x3f7fc0, 0.023)): n = np.array([cos(a), 0, sin(a)]); q = ell((0, 0, 0), (rr, rr * 1.05, rr * 0.6), col, 'g', 14).move(rot=(0, pi / 2 - a, 0)); P.append(q.move(n * 0.245 + (0, -0.022, 0))); P.append(tube([n * 0.243 + np.array([-sin(a) * cos(t), 0, cos(a) * cos(t)]) * rr * 1.12 + (0, -0.022 + sin(t) * rr * 1.15, 0) for t in np.linspace(0, 2 * pi, 20, endpoint=False)], 0.0052, G, 'M', 6, True))
    P.append(lathe([(0.215, -0.05), (0.21, 0.04), (0.17, 0.11), (0.08, 0.125), (0, 0.105)], 48, 0x8f2f3d, 'c', lambda v, g, a: (v[0], v[1] + 0.012 * sin(g * 6) * sin(a * pi), v[2]), 2, (12, 4)))
    finish('crwn', P, dist=0.25)

@prop
def teddy():
    W, PAD, DK = 0xefe8dc, 0xd3b89c, 0x20242c; B = []
    for c, r in (((0, -0.01, 0), (0.2, 0.215, 0.17)), ((0, 0.265, 0.02), (0.178, 0.165, 0.16)), ((-0.135, 0.395, 0), (0.07, 0.07, 0.042)), ((0.135, 0.395, 0), (0.07, 0.07, 0.042))): B.append(ell(c, r, W, 'f', 40))
    for s in (-1, 1): B += [ell((0, 0, 0), (0.064, 0.115, 0.064), W, 'f', 30).move((s * 0.205, 0.045, 0.06), (-0.5, 0, s * 0.85)), ell((0, 0, 0), (0.078, 0.078, 0.125), W, 'f', 30).move((s * 0.115, -0.165, 0.1), (0.12, s * 0.28, 0))]
    b = fuse(B, 0.0085, 6, 11000, 'f')
    b.warp(lambda v: v * (1 + 0.012 * nz(v, 26, 1) + 0.010 * nz(v, 60, 3)))
    P = [b, ell((0, 0.232, 0.158), (0.075, 0.056, 0.048), 0xfbf6ee, 'f', 24)]
    for s in (-1, 1):
        P += [ell((s * 0.062, 0.305, 0.163), (0.0215, 0.024, 0.016), DK, 'g', 16), ell((s * 0.056, 0.313, 0.177), 0.0055, 0xffffff, 'g', 8), ell((s * 0.135, 0.398, 0.031), (0.042, 0.042, 0.016), PAD, 'm', 18)]
        d = np.array([s * 0.147, -0.176, 0.216]); P.append(ell((0, 0, 0), (0.05, 0.05, 0.016), PAD, 'm', 18).move(d, (0.12, s * 0.28, 0)))
        P += [ell(d + (x, y, 0.012), 0.013, PAD, 'm', 8) for x, y in ()]
    P.append(ell((0, 0.256, 0.204), (0.027, 0.019, 0.013), DK, 'g', 16)); P.append(tube([(0, 0.24, 0.207), (0, 0.225, 0.207), (0, 0.213, 0.203)], 0.0036, DK, n=6))
    P.append(tube([(x, 0.213 - 0.012 * (1 - (abs(x) / 0.034 * 2 - 1) ** 2), 0.202 - abs(x) * 0.2) for x in np.linspace(-0.034, 0.034, 13)], 0.0036, DK, n=6))
    P.append(tube([(0.148 * cos(g), 0.127 + 0.01 * sin(g), 0.012 + 0.132 * sin(g)) for g in np.linspace(0, 2 * pi, 40, endpoint=False)], 0.019, 0x5f93c0, 'm', 10, True))
    for s in (-1, 1):
        P.append(ell((0, 0, 0), (0.05, 0.034, 0.021), 0x6ea3cf, 'm', 18).warp(lambda v: (v[0], v[1] * (0.45 + 0.75 * min(1, abs(v[0] * s + 0.05) / 0.09)), v[2])).move((s * 0.05, 0.13, 0.158), (0, s * 0.25, s * 0.2)))
        q = slab([(-0.016, 0), (0.016, 0), (0.026, -0.085), (0, -0.068), (-0.024, -0.09)], 0.008, 0.002, 0x5f93c0).move((s * 0.014, 0.12, 0.163), (-0.12, 0, s * 0.35)); P.append(q)
    P.append(ell((0, 0.13, 0.164), (0.019, 0.021, 0.018), 0x4f82ae, 'm', 14)); finish('tedy', P, dist=0.2)

@prop
def glasses():
    P = []; C = 0x22304a
    for s in (-1, 1):
        r = tube([(0.205 * cos(t), 0.198 * sin(t), 0) for t in np.linspace(0, 2 * pi, 56, endpoint=False)], 0.0195, C, 'g', 12, True); P.append(r.move((s * 0.37, 0.05, 0.99), (0, s * 0.38, 0)))
        P.append(tube([(s * 0.555, 0.085, 0.918), (s * 0.6, 0.09, 0.89), (s * 0.72, 0.092, 0.775), (s * 0.85, 0.09, 0.61), (s * 0.95, 0.075, 0.42), (s * 1.0, 0.05, 0.24), (s * 1.02, 0.0, 0.1), (s * 1.02, -0.06, 0.02)], [0.02, 0.018, 0.016, 0.015, 0.015, 0.017, 0.021, 0.018], C, 'g', 10)); P.append(ell((s * 0.572, 0.087, 0.915), (0.03, 0.02, 0.02), 0xd9b35a, 'M', 10))
        P.append(ell((s * 0.172, 0.0, 1.05), (0.012, 0.026, 0.012), 0xdfe8f0, 'g', 10))
    P.append(tube([(x, 0.09 + 0.03 * (1 - (x / 0.18) ** 2), 1.055 + 0.015 * (1 - (x / 0.18) ** 2)) for x in np.linspace(-0.18, 0.18, 13)], 0.017, C, 'g', 10)); finish('glas', P, dist=0.15)

@prop
def laptop():
    S = 0x9aa5b8; P = [box(1.0, 0.042, 0.64, 0.018, S, 'M', 3)]
    P.append(box(0.88, 0.006, 0.30, 0.002, 0x1b202b).move((0, 0.0195, -0.09)))
    for r in range(5):
        n = 12 if r else 12
        for k in range(n): P.append(box(0.062, 0.012, 0.047, 0.005, 0x343c4c, seg=1).move((-0.396 + k * 0.072, 0.027, -0.205 + r * 0.056))) if not (r == 4 and 3 < k < 8) else None
    P.append(box(0.27, 0.012, 0.047, 0.005, 0x343c4c, seg=1).move((0, 0.027, 0.019))); P.append(box(0.3, 0.004, 0.15, 0.0015, 0x838ea2, 'M').move((0, 0.0205, 0.2)))
    for x in (-0.42, 0.42):
        for z in (-0.25, 0.25): P.append(ell((x, -0.022, z), (0.03, 0.01, 0.03), 0x15181f, n=10))
    lid = [box(1.0, 0.64, 0.03, 0.013, S, 'M', 3).move((0, 0.325, 0)), box(0.94, 0.57, 0.004, 0.0015, 0x12161e, 'g').move((0, 0.33, 0.0155)), ell((0, 0.622, 0.0165), 0.006, 0x3b4252, n=8)]     # screen faces +z (toward Grau after the prop is turned round)
    lid += [slab(star(4, 0.075, 0.024), 0.008, 0.002, 0xeaf4fb, 'e').move((0, 0.33, -0.017))]; P.append(tube([(x, 0.024, -0.3) for x in np.linspace(-0.42, 0.42, 8)], 0.017, 0x5b6577, 'M', 12))
    P += [q.move((0, 0.02, -0.3), (-0.28, 0, 0)) for q in lid]; finish('lapt', P, dist=0.3)

@prop
def ball():
    R = 0.225; cols = [srgb(c) for c in (0xd94f60, 0xf6f1e6, 0x4f8fc4, 0xf6f1e6, 0xe9b64a, 0xf6f1e6)]
    def f(a, b): th, g = a * pi, b * 2 * pi; u = (b * 6) % 1; e = min(u, 1 - u) * 2 * pi / 6 * sin(th) * R; r = R * (1 - 0.045 * math.exp(-(e / 0.007) ** 2) + 0.018 * (sin(u * pi) * sin(th)) ** 1.0); return (r * sin(th) * cos(g), r * cos(th), r * sin(th) * sin(g))
    V, F, _ = grid(44, 144, f); C = np.array([cols[int((b / 144 * 6)) % 6] for a in range(45) for b in range(145)]); p = Part(V, F, C, 'g').__fix__()
    P = [p] + [lathe([(0, 0), (0.045, 0), (0.052, 0.006), (0.045, 0.012), (0.02, 0.016), (0, 0.016)], 24, 0xf6f1e6, 'g').move((0, s * (R - 0.006), 0), (0 if s > 0 else pi, 0, 0)) for s in (-1, 1)]; finish('ball', P, lo=0.3, dist=0.05)

@prop
def hat():
    cx = lambda k: (0.05 * k + 0.30 * k ** 2.6, 0.02 + 0.56 * k - 0.24 * k ** 3.4, 0.03 * sin(k * 3))
    def f(a, b):
        k = a; g = b * 2 * pi; c = np.array(cx(k)); c2 = np.array(cx(k + 0.01)); t = c2 - c; t /= np.linalg.norm(t); s = np.cross(t, (0, 0, 1)); s /= np.linalg.norm(s); w = np.cross(s, t)
        r = 0.335 * (1 - k) ** 0.86 + 0.028; r *= 1 + 0.035 * sin(k * 21 + 1.6 * cos(g)) * min(1, k * 4) + 0.03 * sin(g * 5 + k * 7) * (1 - k); return tuple(c + s * r * cos(g) + w * r * sin(g))
    V, F, uv = grid(46, 56, f, uvs=(14, 9)); P = [Part(V, F, 0xc2343f, 'c', uv).__fix__()]
    t = tube([(0.342 * cos(g), 0.012 + 0.012 * sin(g * 2), 0.342 * sin(g)) for g in np.linspace(0, 2 * pi, 72, endpoint=False)], [0.082 + 0.006 * sin(i * 0.7) for i in range(72)], 0xf8f6f1, 'f', 22, True); t.warp(lambda v: v + (np.array(v) - np.array([v[0], 0.0, v[2]]) + np.array([v[0], 0, v[2]]) * 0.1) * 0) ; 
    def fluff(p, c, amp): n = p.V - c(p.V); L = np.linalg.norm(n, axis=1)[:, None]; n = n / np.maximum(L, 1e-6); d = np.array([abs(nz(v, 22, 1)) + 0.7 * abs(nz(v, 48, 2)) for v in p.V]); p.V = p.V + n * (d[:, None] * amp); return p
    P.append(fluff(t, lambda V: np.stack([V[:, 0] / np.hypot(V[:, 0], V[:, 2]) * 0.342, V[:, 1] * 0, V[:, 2] / np.hypot(V[:, 0], V[:, 2]) * 0.342], 1), 0.034))
    e = np.array(cx(1)); P.append(fluff(ell(e + (0.02, -0.02, 0), 0.088, 0xf8f6f1, 'f', 44), lambda V: np.tile(e + (0.02, -0.02, 0), (len(V), 1)), 0.038)); finish('hat', P, dist=0.25)

def sanpo(P, w, h):   # wooden offering stand
    wood = lambda v, c: c * (0.88 + 0.16 * sin(v[1] * 150 + 9 * nz(v, 3)) * 0.5 + 0.12 * nz((v[0] * 0.3, v[1] * 5, v[2] * 0.3), 8))
    for q in [box(w * 0.74, h * 0.72, w * 0.74, 0.008, 0xd9b27c).move((0, h * 0.36, 0)), box(w, 0.022, w, 0.006, 0xe2be8a).move((0, h * 0.74, 0))] + [box(w if i < 2 else 0.018, 0.062, 0.018 if i < 2 else w, 0.005, 0xdcb581).move([(0, h * 0.74 + 0.03, w / 2), (0, h * 0.74 + 0.03, -w / 2), (w / 2, h * 0.74 + 0.03, 0), (-w / 2, h * 0.74 + 0.03, 0)][i]) for i in range(4)]: P.append(q.tint(wood))
    P.append(lathe([(0, 0), (0.06, 0), (0.064, 0.003), (0.06, 0.006), (0, 0.006)], 28, 0x4a3420).move((0, h * 0.4, w * 0.37 - 0.002), (pi / 2, 0, 0))); return h * 0.74 + 0.011
def leaf(col, L, W, bend=0.3):
    V, F, _ = grid(10, 6, lambda a, b: ((b - 0.5) * 2 * W * sin(min(1, a * 1.02) * pi) ** 0.8, L * a, 0.03 * abs(b - 0.5) * 2 * sin(a * pi) - bend * L * a * a)); return [Part(V, F, col, 'g'), Part(np.array(V) - (0, 0, 0.001), np.array(F)[:, ::-1], col, 'g')]
@prop
def mochi():
    P = []; y = sanpo(P, 0.62, 0.17); soft = lambda s: (lambda v, g, a: (v[0] * (1 + 0.012 * sin(g * 2 + s)), v[1] + 0.006 * sin(g + s) * a, v[2] * (1 + 0.012 * sin(g * 3 + s))))
    P.append(slab([(-0.27, 0), (0, -0.27), (0.27, 0), (0, 0.27)], 0.006, 0, 0xfaf8f3).move((0, y + 0.004, 0), (pi / 2, 0, 0)))
    for s, r, h, y0 in ((0, 0.262, 0.17, y + 0.007), (2, 0.195, 0.145, y + 0.163)): P.append(lathe([(0, 0), (r * 0.8, 0), (r * 0.98, h * 0.18), (r, h * 0.42), (r * 0.9, h * 0.75), (r * 0.62, h * 0.96), (0, h)], 52, 0xf8f5ee, 'm', soft(s), 2).move((0, y0, 0)))
    yt = y + 0.30; P.append(ell((0, yt + 0.075, 0), (0.093, 0.083, 0.093), 0xee8a22, 'g', 40).warp(lambda v: v + (np.array(v) - (0, yt + 0.075, 0)) * 0.03 * nz(v, 70, 1))); P.append(tube([(0, yt + 0.15, 0), (0.004, yt + 0.178, 0.002)], 0.009, 0x5d6b2e, n=8))
    for q in leaf(0x3f7a35, 0.13, 0.034): P.append(q.move((0.0, yt + 0.158, 0), (0.5, 0, -1.05)))
    for s in (-1, 1):                                    # shide paper streamers
        for k in range(4): P.append(box(0.058, 0.062, 0.003, 0.0006, 0xffffff if k % 2 == 0 else 0xf3f0ea, seg=1).move((s * (0.12 + 0.028 * k), y + 0.005 - 0.05 * k, 0.318 + 0.006 * (k % 2)), (0, 0, s * 0.22)))
        P.append(box(0.05, 0.05, 0.004, 0.001, 0xd2404c, seg=1).move((s * 0.105, y + 0.045, 0.317), (0, 0, s * 0.22)))
    finish('moch', P, dist=0.3, floor=0.0)

@prop
def choco():
    def heart(s, n=56): return [(s * 16 * sin(t) ** 3 / 17, s * (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t) + 2.5) / 17) for t in np.linspace(0, 2 * pi, n, endpoint=False)][::-1]
    P = []; Q = [slab(heart(0.33), 0.09, 0.016, 0xa52f42, 'g', 3), slab(heart(0.285), 0.012, 0.004, 0xf4dfe2).move((0, 0, 0.042)), tube([(x, y, 0.047) for x, y in heart(0.318, 72)], 0.0085, 0xe3bd62, 'M', 8, True)]
    D, M, Wt = 0x35180d, 0x6b3a1e, 0xf2e2c6
    for i, (x, y, k, c) in enumerate(((-0.15, 0.115, 0, D), (0.0, 0.05, 1, M), (0.15, 0.115, 2, Wt), (-0.105, -0.015, 2, M), (0.105, -0.015, 0, D), (0, -0.115, 3, 0xc2445c), (-0.215, 0.03, 1, Wt), (0.215, 0.03, 1, D))):
        q = {0: lambda: lathe([(0, 0), (0.046, 0), (0.05, 0.02), (0.044, 0.05), (0.022, 0.066), (0, 0.068)], 24, c, 'g', sub=2), 1: lambda: box(0.078, 0.045, 0.078, 0.013, c, 'g', 3).move((0, 0.024, 0)), 2: lambda: lathe([(0, 0), (0.044, 0), (0.05, 0.012), (0.046, 0.035), (0.03, 0.05), (0, 0.052)], 24, c, 'g', lambda v, g, a: (v[0] * (1 + 0.07 * cos(g * 8)), v[1], v[2] * (1 + 0.07 * cos(g * 8))), 2), 3: lambda: slab(heart(0.055, 32), 0.05, 0.013, c, 'g', 3).move((0, 0.025, 0), (-pi / 2, 0, 0))}[k]()
        W2 = 0xf6ead6 if c != Wt else D
        if k == 0: q2 = [ell((0, 0.071, 0), (0.012, 0.009, 0.012), 0xd9a45a, 'm', 8)]
        elif k == 1: q2 = [tube([(-0.035 + 0.07 * t, 0.049, 0.026 * sin(t * 19)) for t in np.linspace(0, 1, 26)], 0.0042, W2, 'g', 6)]
        else: q2 = []
        cup = lathe([(0.04, -0.002), (0.056, 0.002), (0.066, 0.026)], 48, 0x5a3322, 'm', lambda v, g, a: (v[0] * (1 + 0.05 * cos(g * 16) * a), v[1], v[2] * (1 + 0.05 * cos(g * 16) * a)), 0)
        for r in [q, cup] + q2: Q.append(r.move((x, y, 0.047), (pi / 2, 0, i * 0.4)))
    P += [q.move((0, 0.275, 0.09), (-0.42, 0, 0)) for q in Q]
    lid = [slab(heart(0.345), 0.07, 0.016, 0xb53a4e, 'g', 3)] + [ell((0, 0, 0), (0.075, 0.042, 0.026), 0xf3b9c6, 'g', 18).move((s * 0.068, 0.06, 0.055), (0, 0, s * 0.35)) for s in (-1, 1)] + [ell((0, 0.055, 0.06), 0.024, 0xeaa3b4, 'g', 14)] + [box(0.05, 0.62, 0.006, 0.002, 0xf3b9c6, 'g').move((0, 0.02, 0.036))]
    P += [q.move((0.20, 0.31, -0.13), (-0.30, 0, -0.35)) for q in lid]; finish('chco', P, dist=0.2, floor=0.0)

@prop
def pumpkin():
    def body(R, H, col, sd, n=10):
        def f(a, b): th, g = a * pi, b * 2 * pi; rib = abs(sin(g * n / 2 + sd)) ** 0.55; s = sin(th) ** 0.8; r = R * s * (0.86 + 0.14 * rib) * (1 + 0.02 * sin(g * 2 + sd)); y = H * cos(th) * (1 - 0.0 * rib); y -= 0.30 * H * math.exp(-(s / 0.28) ** 2) * (1 if cos(th) > 0 else -0.7); return (r * cos(g), y + H * 0.93, r * sin(g))
        V, F, _ = grid(34, 140, f); p = Part(V, F, col, 'g').__fix__(); return p.tint(lambda v, c: c * (0.80 + 0.25 * abs(sin(math.atan2(v[2], v[0]) * n / 2 + sd)) + 0.10 * nz(v, 14, 2))), f
    def stem(y, L, r): return [tube([(0.05 * t * t * L / 0.1, y + L * t, 0.02 * t) for t in np.linspace(0, 1, 9)], [r * (1.7 - 1.0 * min(1, t * 3)) if t < 0.34 else r * (0.72 + 0.3 * t) for t in np.linspace(0, 1, 9)], 0x6b7440, 'm', 9)]
    b, f = body(0.32, 0.235, 0xe07a1c, 0.0); P = [b] + stem(0.39, 0.13, 0.026)
    from mathutils.bvhtree import BVHTree; T = BVHTree.FromPolygons([Vector(v) for v in b.V], [tuple(map(int, q)) for q in b.F])
    def carve(pts):   # glowing cut-outs hugging the front, with a dark cut rim
        for grow, cls, col, lift in ((1.0, 'm', 0x5c2408, 0.0035), (0.80, 'e', 0xffc24a, 0.0065)):
            c = np.mean(pts, 0); bm = bmesh.new(); vs = [bm.verts.new((*(c + (np.array(p) - c) * grow), 0)) for p in pts]; bm.faces.new(vs); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=5, use_grid_fill=True); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.index_update(); V = []
            for v in bm.verts: h = T.ray_cast(Vector((v.co.x, v.co.y, 1)), Vector((0, 0, -1))); V.append((v.co.x, v.co.y, (h[0].z if h[0] else 0.2) + lift))
            F = [[v.index for v in q.verts] for q in bm.faces]; bm.free(); q = Part(V, F, col, cls); n = np.cross(q.V[q.F[:, 1]] - q.V[q.F[:, 0]], q.V[q.F[:, 2]] - q.V[q.F[:, 0]])[:, 2]; q.F[n < 0] = q.F[n < 0][:, ::-1]; P.append(q)
    for s in (-1, 1): carve([(s * 0.05, 0.245), (s * 0.155, 0.275), (s * 0.145, 0.205)])
    carve([(-0.022, 0.185), (0.022, 0.185), (0, 0.222)]); carve([(-0.17, 0.165), (-0.10, 0.135), (-0.085, 0.155), (-0.05, 0.128), (0.05, 0.128), (0.085, 0.155), (0.10, 0.135), (0.17, 0.165), (0.12, 0.092), (0.045, 0.072), (0.03, 0.095), (-0.03, 0.095), (-0.045, 0.072), (-0.12, 0.092)])
    P += [q.move((0.02, 0.41, 0.03), (1.2, 0, -1.1)) for q in leaf(0x56793a, 0.17, 0.06)]; P.append(tube([(-0.03 - 0.10 * t + 0.022 * cos(t * 17), 0.405 + 0.035 * sin(t * 3), 0.05 + 0.10 * t + 0.022 * sin(t * 17)) for t in np.linspace(0, 1, 44)], 0.0055, 0x6f8c45, n=6))
    s, _ = body(0.17, 0.13, 0xecab4c, 0.6, 8); P += [q.move((-0.36, 0, 0.20)) for q in [s] + stem(0.215, 0.075, 0.016)]; finish('pump', P, dist=0.3, floor=0.0)

@prop
def dango():
    P = []; y = sanpo(P, 0.56, 0.16); r = 0.082
    for lv, n in ((0, 3), (1, 2), (2, 1)):
        for i in range(n):
            for j in range(n): P.append(ell(((i - (n - 1) / 2) * r * 2.02, y + r * 0.93 + lv * r * 1.42, (j - (n - 1) / 2) * r * 2.02), (r * 1.03 + 0.001 * sin(i + j * 3), r * 0.94, r * 1.03), 0xf9f6ee if (lv, i) != (2, 0) else 0xf7ecc4, 'g', 24))
    X = 0.42; P.append(lathe([(0, 0), (0.055, 0), (0.085, 0.05), (0.095, 0.12), (0.065, 0.2), (0.042, 0.24), (0.052, 0.27), (0.044, 0.27), (0.034, 0.24)], 32, 0x3d5a78, 'g', sub=2).move((X, 0, -0.05)))
    for k, (dx, dz, L) in enumerate(((-0.10, 0.05, 0.62), (0.03, -0.02, 0.74), (0.15, 0.04, 0.58), (0.22, -0.03, 0.42))):
        S = lambda t: np.array([X + dx * t * t * 1.4, 0.2 + L * t, -0.05 + dz * t]); P.append(tube([S(t) for t in np.linspace(0, 0.8, 9)], 0.006, 0x9a9a55, n=6))
        for m in range(26):
            t = 0.60 + 0.40 * m / 26; b = S(t); g = m * 2.4; l = 0.105 * (1.15 - 0.7 * (m / 26)); d = np.array([cos(g) * 0.42 + dx * 1.6, 0.85, sin(g) * 0.42]); P.append(tube([b + d * l * u + (dx * 0.5 * u * u * l * 3, -0.35 * l * u * u, 0) for u in (0, 0.35, 0.7, 1)], [0.0045, 0.0085, 0.0075, 0.002], 0xe9dcb8, 'm', 5))
    finish('dang', P, dist=0.3, floor=0.0)

@prop
def headphones():
    P = []; C, L = 0x2f3b52, 0xe8edf3; R = 1.05
    arc = [(R * sin(t), R * cos(t) * 0.985, 0.0) for t in np.linspace(-1.30, 1.30, 46)]
    b = tube(arc, [0.045 + 0.022 * math.exp(-((i - 22.5) / 14) ** 2) for i in range(46)], C, 'm', 14); b.V[:, 2] *= 1.9; P.append(b); P.append(tube([(x * 1.045, y * 1.045, 0) for x, y, z in arc[3:-3]], 0.013, 0x7fb0d6, 'M', 8))
    for s in (-1, 1):
        def cup(prof, col, cls): return lathe(prof, 44, col, cls, sub=2).move(rot=(0, 0, -s * pi / 2))
        o = np.array([s * 0.985, 0.13, 0.0]); P += [cup([(0, -0.03), (0.17, -0.03), (0.235, -0.01), (0.25, 0.035), (0.225, 0.08), (0.17, 0.09), (0, 0.085)], L, 'c').move(o), cup([(0, 0.08), (0.19, 0.08), (0.215, 0.095), (0.21, 0.135), (0.16, 0.165), (0, 0.17)], C, 'g').move(o), cup([(0.13, 0.155), (0.142, 0.172), (0.13, 0.18), (0.118, 0.172)], 0x7fb0d6, 'M').move(o)]
        P.append(slab(star(4, 0.085, 0.027), 0.014, 0.003, 0xcfe6f2, 'e').move(o + (s * 0.172, 0, 0), (0, s * pi / 2, 0)))
    finish('hphn', P, dist=0.2)

@prop
def wand():
    P = [tube([(0, y, 0) for y in np.linspace(-0.2, 0.17, 10)], [0.02 + 0.004 * sin(i * 1.5) for i in range(10)], 0x5f93c0, 'g', 12), ell((0, -0.2, 0), 0.03, 0xe8edf3, 'g', 14)]
    P.append(tube([(0.088 * cos(t), 0.265 + 0.088 * sin(t), 0) for t in np.linspace(0, 2 * pi, 40, endpoint=False)], [0.0125 + 0.004 * abs(sin(i * 0.63)) for i in range(40)], 0xe8b64a, 'g', 10, True)); finish('wand', P, dist=0.12)

if OUT != '-': buf = b'GRP1' + struct.pack('<I3f', len(meshes), 0, 0, 0) + b''.join(meshes); open(OUT, 'wb').write(buf); print('OK', len(buf), 'bytes')
