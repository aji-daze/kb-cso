# Builds Grau's body (body + feet + tail as one smooth mesh) and bakes ambient occlusion into vertex colors.
# Run (bpy from pip): python grau_body.py ../src/grau_body.glb   -> writes ../src/grau_body.bin
# Coordinates: Blender (x, y, z) = three.js (x, -z, y). Output is in three.js "turn" space (unscaled).
import bpy, bmesh, sys, math
from mathutils import Vector

out = sys.argv[-1] if sys.argv[-1].endswith('.glb') else 'grau_body.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def ellipsoid(name, loc3, scale3, seg=96, rings=64):
    # loc3/scale3 given in three.js axes
    x, y, z = loc3; sx, sy, sz = scale3
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=1, location=(x, -z, y))
    o = bpy.context.active_object; o.name = name; o.scale = (sx, sz, sy)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return o

body = ellipsoid('body', (0, 0, 0), (1.0, 0.96, 0.98), 160, 100)
parts = [ellipsoid('footL', (-0.36, -0.86, 0.34), (0.24, 0.16, 0.26)),
         ellipsoid('footR', (0.36, -0.86, 0.34), (0.24, 0.16, 0.26)),
         ellipsoid('tail', (0, -0.72, -0.9), (0.2, 0.18, 0.18))]
for p in parts:
    m = body.modifiers.new('u_' + p.name, 'BOOLEAN'); m.operation = 'UNION'; m.object = p; m.solver = 'EXACT'
bpy.context.view_layer.objects.active = body
for m in list(body.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
for p in parts: bpy.data.objects.remove(p)

# voxel remesh -> clean single surface, then fillet the creases by smoothing only the lower region
body.data.remesh_voxel_size = 0.013
bpy.ops.object.voxel_remesh()
vg = body.vertex_groups.new(name='fillet')
for v in body.data.vertices:
    tx, ty, tz = v.co.x, v.co.z, -v.co.y          # three axes
    w = min(1.0, max(0.0, (-0.42 - ty) / 0.25))   # bottom (feet joints)
    w = max(w, min(1.0, max(0.0, (-tz - 0.55) / 0.2)) * min(1.0, max(0.0, (-0.35 - ty) / 0.2)))  # tail joint
    if w > 0: vg.add([v.index], w, 'REPLACE')
sm = body.modifiers.new('fillet', 'LAPLACIANSMOOTH'); sm.vertex_group = 'fillet'; sm.iterations = 40; sm.lambda_factor = 0.9; sm.use_volume_preserve = True
cs = body.modifiers.new('relax', 'SMOOTH'); cs.vertex_group = 'fillet'; cs.factor = 0.8; cs.iterations = 25
bpy.ops.object.modifier_apply(modifier='fillet'); bpy.ops.object.modifier_apply(modifier='relax')
dec = body.modifiers.new('dec', 'DECIMATE'); dec.ratio = 1.0
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
dec.ratio = min(1.0, 44000 / max(1, tris)); bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.shade_smooth()

# occluders for the bake only (arms at rest, floor)
occ = [ellipsoid('armL', (-0.92, -0.39, 0.38), (0.2, 0.15, 0.16), 48, 32), ellipsoid('armR', (0.92, -0.39, 0.38), (0.2, 0.15, 0.16), 48, 32)]
bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, -1.0)); occ.append(bpy.context.active_object)

# bake AO into a color attribute with Cycles
mat = bpy.data.materials.new('m'); mat.use_nodes = True; body.data.materials.append(mat)
body.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); body.data.attributes.active_color = body.data.color_attributes['Col']
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 512
scn.render.bake.target = 'VERTEX_COLORS'
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type='AO')
# soften: remap AO so open areas stay 1.0
for c in body.data.color_attributes['Col'].data:
    a = c.color[0]; a = min(1.0, 0.3 + a * 0.85); c.color = (a, a, a, 1)
for o in occ: bpy.data.objects.remove(o)
# denoise the baked AO: a few neighbour-average passes over the mesh edges
import array
me = body.data; ca = me.color_attributes['Col'].data
vals = [c.color[0] for c in ca]; nbr = [[] for _ in vals]
for e in me.edges: a, b = e.vertices; nbr[a].append(b); nbr[b].append(a)
for _ in range(6): vals = [(vals[i] * 2 + sum(vals[j] for j in nbr[i])) / (2 + len(nbr[i])) for i in range(len(vals))]
for i, c in enumerate(ca): c.color = (vals[i], vals[i], vals[i], 1)

def snapw(ty, tz):
    w = min(1.0, max(0.0, (-0.42 - ty) / 0.25)); w = max(w, min(1.0, max(0.0, (-tz - 0.55) / 0.2)) * min(1.0, max(0.0, (-0.35 - ty) / 0.2)))
    return 1.0 - min(1.0, w * 1.6)   # 1 = pure ellipsoid
EA = (1.0, 0.96, 0.98)
# compact binary for the app: "GRB1", nV u32, nI u32, pos int16x3 (/16000, three axes), normal int8x3, ao u8, pad, idx u16
import struct
bm = bmesh.new(); bm.from_mesh(body.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(body.data); bm.free()
me = body.data; col = me.color_attributes['Col'].data
nV = len(me.vertices); assert nV < 65536
pos = bytearray(); nor = bytearray(); ao = bytearray()
for v in me.vertices:
    x, y, z = v.co.x, v.co.z, -v.co.y; nx, ny, nz = v.normal.x, v.normal.z, -v.normal.y
    k = snapw(y, z)
    if k > 0:
        r = math.sqrt((x / EA[0]) ** 2 + (y / EA[1]) ** 2 + (z / EA[2]) ** 2) or 1
        px, py, pz = x / r, y / r, z / r
        ex, ey, ez = px / EA[0] ** 2, py / EA[1] ** 2, pz / EA[2] ** 2; el = math.sqrt(ex * ex + ey * ey + ez * ez)
        x, y, z = x + (px - x) * k, y + (py - y) * k, z + (pz - z) * k
        nx, ny, nz = nx + (ex / el - nx) * k, ny + (ey / el - ny) * k, nz + (ez / el - nz) * k
        nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1; nx, ny, nz = nx / nl, ny / nl, nz / nl
    pos += struct.pack('<3h', *(int(round(c * 16000)) for c in (x, y, z)))
    nor += struct.pack('<3b', *(max(-127, min(127, int(round(c * 127)))) for c in (nx, ny, nz)))
    ao += struct.pack('<B', int(round(max(0.0, min(1.0, col[v.index].color[0])) * 255)))
idx = bytearray()
for f in me.polygons: idx += struct.pack('<3H', *f.vertices)
buf = b'GRB1' + struct.pack('<2I', nV, len(idx) // 2) + pos + nor + ao
buf += b'\0' * ((-len(buf)) % 2) + idx
out_bin = out.replace('.glb', '.bin'); open(out_bin, 'wb').write(buf)
print('OK', out_bin, nV, 'verts', len(me.polygons), 'tris', len(buf), 'bytes')
