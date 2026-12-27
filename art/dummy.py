# Манекен пешехода на тележке: такие ездят по переходу на автоматических автодромах. Запуск:
#   blender -b --python art/dummy.py -- [папка для превью]
# Пишет public/models/dummy.glb. Идёт в сторону +X, рост 1,76 м, начало — под ногами.
import bpy, bmesh, math, os, sys
from mathutils import Vector as V, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    return m


M = {
    'jacket': material('jacket', (0.03, 0.07, 0.17)),
    'vest': material('vest', (0.72, 0.62, 0.02)),
    'stripe': material('stripe', (0.75, 0.77, 0.78), 0.4),
    'trousers': material('trousers', (0.045, 0.047, 0.055)),
    'skin': material('skin', (0.48, 0.36, 0.29)),
    'hat': material('hat', (0.035, 0.036, 0.04)),
    'shoes': material('shoes', (0.02, 0.018, 0.016), 0.6),
    'sled': material('sled', (0.06, 0.06, 0.065), 0.7),
    'edge': material('edge', (0.85, 0.55, 0.01), 0.6),
}


def loft(bm, sections, seg=20):
    """sections: [(центр, направление, полуширина поперёк хода, полуглубина по ходу)] — замкнутое тело."""
    rings = []
    for c, d, w, dep in sections:
        d = V(d).normalized()
        side = V((0, 1, 0)) - d * d.y
        side.normalize()
        fwd = side.cross(d).normalized()
        rings.append([bm.verts.new(V(c) + side * math.cos(a) * w + fwd * math.sin(a) * dep) for a in (i / seg * math.tau for i in range(seg))])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))


def limb(bm, pts, radii, seg=16):
    secs = []
    for i, p in enumerate(pts):
        a = V(pts[max(i - 1, 0)])
        b = V(pts[min(i + 1, len(pts) - 1)])
        r = radii[i]
        w, d = r if isinstance(r, tuple) else (r, r)
        secs.append((p, b - a, w, d))
    loft(bm, secs, seg)


def solid(name, build, mat, voxel=0.017, wrinkle=0.0, ratio=0.3, smooth=6):
    bm = bmesh.new()
    build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    m = o.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    m = o.modifiers.new('s', 'SMOOTH')
    m.factor, m.iterations = 0.6, smooth
    if wrinkle:
        t = bpy.data.textures.new(name, 'CLOUDS')
        t.noise_scale, t.noise_depth = 0.085, 2
        m = o.modifiers.new('w', 'DISPLACE')
        m.texture, m.strength, m.mid_level = t, wrinkle, 0.5
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me
    me.materials.clear()
    me.materials.append(M[mat])
    me.shade_smooth()
    return o


# шаг: левая нога впереди, правая сзади, руки навстречу
HIP = {1: V((0.01, 0.092, 0.93)), -1: V((-0.01, -0.092, 0.93))}
KNEE = {1: V((0.20, 0.098, 0.525)), -1: V((-0.075, -0.095, 0.50))}
ANKLE = {1: V((0.33, 0.10, 0.125)), -1: V((-0.36, -0.10, 0.20))}
SHOULDER = {1: V((0.0, 0.19, 1.425)), -1: V((0.0, -0.19, 1.425))}
ELBOW = {1: V((-0.13, 0.235, 1.165)), -1: V((0.06, -0.24, 1.15))}
WRIST = {1: V((-0.09, 0.225, 0.915)), -1: V((0.255, -0.215, 0.98))}


def trousers(bm):
    loft(bm, [((0, 0, 1.03), (0, 0, 1), 0.158, 0.118), ((0, 0, 0.95), (0, 0, 1), 0.172, 0.13), ((0, 0, 0.86), (0, 0, 1), 0.165, 0.125)])
    for s in (1, -1):
        a, k, f = HIP[s], KNEE[s], ANKLE[s]
        limb(bm, [a, a.lerp(k, 0.45), k, k.lerp(f, 0.4), k.lerp(f, 0.85), f], [(0.092, 0.105), (0.083, 0.095), (0.066, 0.075), (0.064, 0.074), (0.060, 0.068), (0.062, 0.072)])


def jacket(bm):
    loft(bm, [((0, 0, 0.90), (0, 0, 1), 0.182, 0.142), ((0, 0, 0.98), (0, 0, 1), 0.182, 0.142), ((0, 0, 1.12), (0, 0, 1), 0.170, 0.132),
              ((0.005, 0, 1.27), (0, 0, 1), 0.183, 0.140), ((0.005, 0, 1.38), (0, 0, 1), 0.196, 0.130), ((0, 0, 1.455), (0, 0, 1), 0.150, 0.098),
              ((0.005, 0, 1.505), (0, 0, 1), 0.075, 0.075), ((0.012, 0, 1.545), (0, 0, 1), 0.072, 0.072)])
    for s in (1, -1):
        a, e, w = SHOULDER[s], ELBOW[s], WRIST[s]
        limb(bm, [a + V((0, -0.03 * s, 0.01)), a.lerp(e, 0.4), e, e.lerp(w, 0.5), w], [0.070, 0.062, 0.053, 0.050, 0.044])


def head(bm):
    loft(bm, [((0.012, 0, 1.52), (0, 0, 1), 0.048, 0.050), ((0.018, 0, 1.585), (0, 0, 1), 0.052, 0.062), ((0.026, 0, 1.625), (0, 0, 1), 0.066, 0.088),
              ((0.024, 0, 1.675), (0, 0, 1), 0.074, 0.096), ((0.016, 0, 1.725), (0, 0, 1), 0.072, 0.092), ((0.012, 0, 1.757), (0, 0, 1), 0.045, 0.058)])
    loft(bm, [((0.112, 0, 1.655), (1, 0, 0.3), 0.012, 0.016), ((0.132, 0, 1.652), (1, 0, 0.3), 0.009, 0.010)], 8)


def hat(bm):
    loft(bm, [((0.012, 0, 1.690), (0.15, 0, 1), 0.083, 0.106), ((0.010, 0, 1.722), (0.1, 0, 1), 0.083, 0.105), ((0.004, 0, 1.762), (0, 0, 1), 0.068, 0.084), ((0.0, 0, 1.788), (0, 0, 1), 0.030, 0.036)])


def hands(bm):
    for s in (1, -1):
        d = (WRIST[s] - ELBOW[s]).normalized()
        w = WRIST[s]
        limb(bm, [w - d * 0.02, w + d * 0.045, w + d * 0.10, w + d * 0.155], [(0.022, 0.030), (0.020, 0.043), (0.019, 0.038), (0.014, 0.022)], 12)


def shoes(bm):
    for s, pitch in ((1, 14), (-1, -34)):
        f = ANKLE[s]
        rot = Matrix.Rotation(math.radians(-pitch), 3, 'Y')
        pts = [(-0.075, 0.0), (-0.03, 0.004), (0.06, 0.0), (0.14, -0.012), (0.185, -0.022)]
        rad = [(0.034, 0.040), (0.043, 0.056), (0.046, 0.046), (0.047, 0.033), (0.030, 0.022)]
        limb(bm, [f + rot @ V((x, 0, z - 0.055)) for x, z in pts], rad, 14)


parts = [
    solid('trousers', trousers, 'trousers', wrinkle=0.022, ratio=0.26),
    solid('jacket', jacket, 'jacket', wrinkle=0.024, ratio=0.26),
    solid('head', head, 'skin', voxel=0.010, ratio=0.2, smooth=4),
    solid('hat', hat, 'hat', voxel=0.012, wrinkle=0.006, ratio=0.25),
    solid('hands', hands, 'skin', voxel=0.008, ratio=0.2, smooth=3),
    solid('shoes', shoes, 'shoes', voxel=0.010, ratio=0.2, smooth=3),
]

# сигнальный жилет: отдельное тело чуть шире куртки, со светлыми полосами
def vest_shape(bm):
    loft(bm, [((0, 0, 0.985), (0, 0, 1), 0.192, 0.152), ((0, 0, 1.12), (0, 0, 1), 0.182, 0.144), ((0.005, 0, 1.27), (0, 0, 1), 0.192, 0.151),
              ((0.005, 0, 1.38), (0, 0, 1), 0.192, 0.141), ((0, 0, 1.455), (0, 0, 1), 0.150, 0.112), ((0.004, 0, 1.485), (0, 0, 1), 0.105, 0.090)], 28)


base = solid('vestBase', vest_shape, 'vest', voxel=0.014, wrinkle=0.014, ratio=0.35)
bm = bmesh.new()
bm.from_mesh(base.data)
bpy.data.objects.remove(base)
for z in (1.075, 1.135, 1.235, 1.295):
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1))
for f in bm.faces:
    z = f.calc_center_median().z
    f.material_index = 1 if 1.075 < z < 1.135 or 1.235 < z < 1.295 else 0
me = bpy.data.meshes.new('vest')
bm.to_mesh(me)
bm.free()
me.materials.append(M['vest'])
me.materials.append(M['stripe'])
me.shade_smooth()
vest = bpy.data.objects.new('vest', me)
scene.collection.objects.link(vest)
parts.append(vest)


def box(name, center, size, mat, bevel=0.008):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + V(center)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, profile=0.5, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[mat])
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


parts.append(box('sled', (0, 0, 0.022), (1.12, 0.52, 0.032), 'sled'))
for s in (1, -1):
    parts.append(box('edge', (0, s * 0.25, 0.024), (1.14, 0.03, 0.036), 'edge', 0.005))
    parts.append(box('edge', (s * 0.555, 0, 0.024), (0.03, 0.52, 0.036), 'edge', 0.005))

bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = body.data.name = 'dummy'
print('TRIS dummy', sum(len(p.vertices) - 2 for p in body.data.polygons))
out = os.path.join(ROOT, 'public', 'models', 'dummy.glb')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False)
print('GLB', os.path.getsize(out) // 1024, 'KB')

if ARGS:
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.55, 0.66, 0.80, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(48), 0, math.radians(120))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (3.1, 3.6, 1.5)
    cam.data.lens = 58
    cam.rotation_euler = (V((0, 0, 0.88)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 480, 640
    scene.render.filepath = os.path.join(ARGS[0], 'dummy.png')
    bpy.ops.render.render(write_still=True)
