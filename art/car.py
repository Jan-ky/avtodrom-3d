# Учебный седан для «Автодрома 3D». Запуск:
#   blender -b --python art/car.py -- [папка для превью]
# Пишет public/models/car.glb. Оси: X — вперёд, Y — влево, Z — вверх, начало — под серединой задней оси.
# Размеры совпадают с src/core/config.js.
import bpy, bmesh, math, os, sys
from mathutils import Vector as V, Matrix
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
WHEELBASE, RADIUS, TRACK = 2.6, 0.31, 1.5

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ------------------------------------------------------------------ материалы

def material(name, color, rough=0.5, metal=0.0, alpha=1.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Alpha'].default_value = alpha
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 1
    return m


M = {
    'paint': material('paint', (0.80, 0.82, 0.84), 0.28, 0.0),
    'glass': material('glass', (0.02, 0.03, 0.035), 0.05, 0.0, 0.62),
    'trim': material('trim', (0.012, 0.012, 0.013), 0.55),
    'plastic': material('plastic', (0.025, 0.026, 0.028), 0.7),
    'chrome': material('chrome', (0.75, 0.76, 0.78), 0.18, 1.0),
    'head': material('head', (0.72, 0.76, 0.8), 0.12, 0.6),
    'headDark': material('headDark', (0.03, 0.03, 0.035), 0.2, 0.3),
    'drl': material('drl', (0.95, 0.96, 1.0), 0.2),
    'tail': material('tail', (0.42, 0.012, 0.015), 0.16),
    'turnFL': material('turnFL', (0.75, 0.30, 0.02), 0.2),
    'turnFR': material('turnFR', (0.75, 0.30, 0.02), 0.2),
    'turnRL': material('turnRL', (0.70, 0.26, 0.02), 0.2),
    'turnRR': material('turnRR', (0.70, 0.26, 0.02), 0.2),
    'reverse': material('reverse', (0.85, 0.86, 0.88), 0.2),
    'brakeTop': material('brakeTop', (0.45, 0.012, 0.015), 0.2),
    'plate': material('plate', (0.92, 0.92, 0.9), 0.5),
    'sign': material('sign', (0.95, 0.95, 0.95), 0.4),
    'tire': material('tire', (0.018, 0.018, 0.019), 0.85),
    'rim': material('rim', (0.62, 0.64, 0.67), 0.3, 0.9),
    'rimDark': material('rimDark', (0.05, 0.05, 0.055), 0.6, 0.4),
    'cabin': material('cabin', (0.055, 0.058, 0.064), 0.85),
    'cabinSoft': material('cabinSoft', (0.10, 0.105, 0.115), 0.92),
    'seat': material('seat', (0.15, 0.155, 0.17), 0.95),
    'liner': material('liner', (0.52, 0.52, 0.50), 0.95),
    'cluster': material('cluster', (0.01, 0.01, 0.012), 0.4),
    'mirror': material('mirror', (0.6, 0.65, 0.7), 0.05, 1.0),
}


def obj(name, bm, mats, smooth_angle=35, parent=None):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(M[m])
    me.shade_smooth()
    if smooth_angle:
        me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    if parent:
        o.parent = parent
    return o


def apply_all(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me
    return o


def lerp(a, b, t):
    return a + (b - a) * t


def spline(keys, n):
    """Катмулл-Ром через точки: по n отрезков между соседними."""
    out = []
    for i in range(len(keys) - 1):
        p0 = keys[max(i - 1, 0)]
        p1, p2 = keys[i], keys[i + 1]
        p3 = keys[min(i + 2, len(keys) - 1)]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(keys[-1])
    return out


# ------------------------------------------------------------------ нижняя часть кузова: клетка под сабдив

# столбцы — от середины передка вдоль левого борта к середине кормы; строки — снизу вверх и по капоту к оси
# для каждой строки: профиль носа (x), кормы (x), ширина борта (y) и высота (z) по столбцам
SIDE_X = [3.02, 2.6, 2.12, 1.5, 0.9, 0.4, 0.0, -0.42]


def body_cage():
    #        низ    юбка   порог  борт   ребро  плечо
    nose = [3.36, 3.455, 3.488, 3.482, 3.455, 3.375]
    tail = [-0.80, -0.905, -0.930, -0.915, -0.900, -0.860]
    half = [0.770, 0.850, 0.888, 0.888, 0.868, 0.800]
    z_nose = [0.200, 0.250, 0.400, 0.570, 0.715, 0.800]
    z_side = [0.175, 0.225, 0.400, 0.610, 0.800, 0.905]
    z_tail = [0.260, 0.315, 0.480, 0.690, 0.880, 1.035]
    # высота плеча вдоль борта: капот, подоконная линия, багажник
    shoulder = [0.880, 0.915, 0.945, 0.955, 0.965, 0.985, 1.005, 1.035]
    rib = [0.745, 0.775, 0.795, 0.805, 0.815, 0.828, 0.842, 0.868]

    rows = []
    for r in range(6):
        w = half[r]
        n, t = nose[r], tail[r]
        row = [
            V((n, 0, z_nose[r])),
            V((n - 0.012, 0.30, z_nose[r])),
            V((n - 0.055, 0.56, z_nose[r])),
            V((n - 0.17, 0.745 * w / 0.888, z_nose[r] + 0.004)),
            V((n - 0.30, w * 0.965, lerp(z_nose[r], z_side[r], 0.35) + 0.004)),
        ]
        for i, x in enumerate(SIDE_X):
            z = z_side[r]
            if r == 5:
                z = shoulder[i]
            elif r == 4:
                z = rib[i]
            if i == 0:
                z = lerp(z, z_nose[r], 0.12) if r < 4 else z
            if i == len(SIDE_X) - 1 and r < 4:
                z = lerp(z, z_tail[r], 0.6)
            taper = [0.992, 1.0, 1.0, 1.0, 1.0, 1.0, 0.998, 0.985][i]
            row.append(V((x, w * taper, z)))
        row += [
            V((t + 0.21, w * 0.945, z_tail[r])),
            V((t + 0.075, 0.70 * w / 0.888, z_tail[r])),
            V((t + 0.02, 0.42, z_tail[r])),
            V((t, 0, z_tail[r])),
        ]
        rows.append(row)
    # капот, «крыша» под остеклением и крышка багажника: от плеча к оси симметрии
    top = rows[-1]
    center_x = [3.18, 3.13, 3.06, 2.94, 2.86, 2.72, 2.48, 2.10, 1.5, 0.9, 0.4, 0.0, -0.34, -0.55, -0.66, -0.74, -0.80]
    crown = [0.842, 0.845, 0.850, 0.856, 0.864, 0.878, 0.905, 0.950, 0.965, 0.975, 0.985, 1.00, 1.045, 1.058, 1.060, 1.058, 1.052]
    for f in (0.16, 0.55, 1.0):
        row = []
        for i, p in enumerate(top):
            c = V((center_x[i], 0, crown[i] + 0.012))
            q = p.lerp(c, f)
            # поверхность выпуклая: у плеча поднимается быстрее
            q.z = lerp(p.z, c.z, math.sin(f * math.pi / 2) ** 0.8)
            row.append(q)
        rows.append(row)

    bm = bmesh.new()
    grid = [[bm.verts.new(q) for q in row] for row in rows]
    crease = bm.edges.layers.float.new('crease_edge')
    n = len(rows[0])
    for r in range(len(rows) - 1):
        for i in range(n - 1):
            bm.faces.new((grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]))
    bm.edges.ensure_lookup_table()

    def set_crease(r, i0, i1, value):
        for i in range(i0, i1):
            e = bm.edges.get((grid[r][i], grid[r][i + 1]))
            if e:
                e[crease] = value

    set_crease(4, 4, n - 5, 0.45)   # ребро вдоль борта
    set_crease(5, 0, 6, 0.72)       # кромка капота
    set_crease(5, n - 5, n - 1, 0.7)  # кромка багажника
    set_crease(1, 0, n - 1, 0.35)
    # зеркальная половина
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.mirror(bm, geom=geom, axis='Y', merge_dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


body = obj('body', body_cage(), ['paint', 'plastic'], 0)
sub = body.modifiers.new('sub', 'SUBSURF')
sub.levels = sub.render_levels = 3
apply_all(body)
SKIN = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())  # до вырезов: на неё ложатся фары и швы


# ------------------------------------------------------------------ остекление и крыша

# пары точек: у подоконной линии и у края крыши
GREEN = [
    ((2.060, 0.00), (1.130, 0.00)), ((2.045, 0.26), (1.122, 0.21)), ((1.990, 0.50), (1.090, 0.40)),
    ((1.878, 0.684), (1.026, 0.529)),  # край лобового стекла
    ((1.832, 0.720), (0.988, 0.554)),
    ((1.786, 0.746), (0.948, 0.574)),  # начало передней двери
    ((1.200, 0.795), (0.740, 0.602)),
    ((0.800, 0.798), (0.605, 0.606)),  # средняя стойка
    ((0.700, 0.798), (0.510, 0.606)),
    ((0.250, 0.792), (0.300, 0.604)),
    ((-0.150, 0.778), (0.110, 0.596)),  # конец задней двери
    ((-0.350, 0.742), (0.000, 0.576)),
    ((-0.510, 0.640), (-0.090, 0.512)),  # край заднего стекла
    ((-0.590, 0.420), (-0.150, 0.360)), ((-0.615, 0.00), (-0.172, 0.00)),
]
Z_BELT, Z_EDGE, Z_ROOF = 0.935, 1.392, 1.468
SUBCOL = 3
WINDOWS = {'windshield': (0, 3), 'front': (5, 7), 'rear': (8, 10), 'back': (12, 14)}


def greenhouse():
    low = spline([V((a[0], a[1], 0)) for a, _ in GREEN], SUBCOL)
    top = spline([V((b[0], b[1], 0)) for _, b in GREEN], SUBCOL)
    # подоконная линия поднимается к корме
    belt = lambda x: Z_BELT + 0.012 + max(0, 1.4 - x) * 0.034
    edge_z = lambda x: Z_EDGE + 0.006 - 0.055 * ((x - 0.66) / 0.80) ** 2
    ts = [0.0, 0.07, 0.25, 0.45, 0.66, 0.86, 0.94, 1.0]
    rows = []
    for t in ts:
        row = []
        for a, b in zip(low, top):
            f = t ** 1.22  # борта выпуклые: внизу почти отвесные
            z0 = belt(a.x)
            row.append(V((lerp(a.x, b.x, lerp(t, f, 0.55)), lerp(a.y, b.y, f), lerp(z0, edge_z(b.x), t))))
        rows.append(row)
    edge = rows[-1]
    cx = 0.40
    for f, z in ((0.10, 1.418), (0.30, 1.445), (0.62, 1.463), (1.0, Z_ROOF)):
        drop = lambda p: (edge_z(p.x) - Z_EDGE) * (1 - f) ** 0.7
        rows.append([V((lerp(p.x, cx + (p.x - cx) * 0.12, f), lerp(p.y, 0, f), z + drop(p))) for p in edge])
    n = len(low)
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in row] for row in rows]
    glass = []
    for r in range(len(rows) - 1):
        for i in range(n - 1):
            f = bm.faces.new((grid[r][i], grid[r + 1][i], grid[r + 1][i + 1], grid[r][i + 1]))
            f.material_index = 0
            if 1 <= r <= 4 and any(a * SUBCOL <= i < b * SUBCOL for a, b in WINDOWS.values()):
                glass.append(f)
    # чёрная окантовка: стекло чуть утоплено
    for f in glass:
        f.material_index = 1
    groups = {}
    for f in glass:
        i = next(k for k, v in enumerate(f.verts) if v)  # грань всегда целиком в одном окне
        c = f.calc_center_median()
        key = 'windshield' if c.x > 1.02 + (1.392 - c.z) * 1.25 and c.y < 0.62 else 'side' if c.y > 0.53 and c.x > -0.20 else 'back'
        if key == 'side':
            key = 'front' if c.x > 0.62 + (c.z - 1.17) * -0.35 else 'rear'
        groups.setdefault(key, []).append(f)
    for fs in groups.values():
        res = bmesh.ops.inset_region(bm, faces=fs, thickness=0.02, depth=-0.006, use_boundary=True, use_even_offset=True)
        for f in res['faces']:
            f.material_index = 2
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.mirror(bm, geom=geom, axis='Y', merge_dist=0.0008)
    # у оси симметрии окантовку убираем: стекло цельное
    for f in bm.faces:
        c = f.calc_center_median()
        if f.material_index == 2 and abs(c.y) < 0.021 and c.z < 1.36 and c.z > 0.99:
            f.material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces if f.calc_center_median().z > 1.45) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


green = obj('cabinShell', greenhouse(), ['paint', 'glass', 'trim'], 30)


def liner():
    """Обивка: та же скорлупа без стёкол, чуть внутрь и лицом в салон."""
    bm = bmesh.new()
    bm.from_mesh(green.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == 1], context='FACES')
    c = V((0.55, 0, 1.0))
    for v in bm.verts:
        d = v.co - c
        v.co = c + V((d.x * 0.985, d.y * 0.965, d.z * 0.955 if d.z > 0.3 else d.z))
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = 0
    return bm


# ------------------------------------------------------------------ вырезы: арки колёс и проём салона

ARCH = 0.366


def split_low(bm):
    """Ровная линия чёрного низа: бамперы и пороги."""
    for x0, x1, z in ((WHEELBASE, 9, 0.262), (0, WHEELBASE, 0.232), (-9, 0, 0.335)):
        fs = [f for f in bm.faces if x0 <= f.calc_center_median().x < x1]
        geom = fs + list({e for f in fs for e in f.edges}) + list({v for f in fs for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), dist=0.0008)
    for f in bm.faces:
        c = f.calc_center_median()
        if c.z < (0.262 if c.x >= WHEELBASE else 0.232 if c.x >= 0 else 0.335):
            f.material_index = 1


def cut_arches(bm):
    for x in (0, WHEELBASE):
        dist = lambda v: math.hypot(v.co.x - x, v.co.z - RADIUS)
        near = [v for v in bm.verts if abs(v.co.y) > 0.5 and abs(v.co.x - x) < 0.6 and v.co.z < 0.9]
        inside = {v for v in near if dist(v) < ARCH + 0.010}
        doomed = [f for f in bm.faces if all(v in inside for v in f.verts)]
        bmesh.ops.delete(bm, geom=doomed, context='FACES')
        rim = {v for v in inside if v.is_valid}
        for v in rim:
            k = ARCH / dist(v)
            v.co.x, v.co.z = x + (v.co.x - x) * k, RADIUS + (v.co.z - RADIUS) * k
        edges = [e for e in bm.edges if e.is_boundary and all(v in rim for v in e.verts)]
        for shrink, dy, mat in ((0.012, 0.006, 0), (0.0, None, 1)):
            ext = bmesh.ops.extrude_edge_only(bm, edges=edges)['geom']
            for v in (g for g in ext if isinstance(g, bmesh.types.BMVert)):
                side = 1 if v.co.y > 0 else -1
                k = 1 - shrink / ARCH
                v.co.x, v.co.z = x + (v.co.x - x) * k, RADIUS + (v.co.z - RADIUS) * k
                v.co.y = v.co.y + side * dy if dy else side * 0.50
            for f in (g for g in ext if isinstance(g, bmesh.types.BMFace)):
                f.material_index = mat
            edges = [g for g in ext if isinstance(g, bmesh.types.BMEdge) and g.is_boundary and all(abs(dist(v) - (ARCH - 0.012)) < 0.004 for v in g.verts)]
        for side in (1, -1):
            c = bm.verts.new((x, side * 0.50, RADIUS))
            ring = [bm.verts.new((x + math.cos(i / 32 * math.tau) * ARCH, side * 0.50, max(0.25, RADIUS + math.sin(i / 32 * math.tau) * ARCH))) for i in range(32)]
            for i in range(32):
                pair = (ring[i], ring[(i + 1) % 32]) if side < 0 else (ring[(i + 1) % 32], ring[i])
                bm.faces.new((c, *pair)).material_index = 1


foot = [a for a, _ in GREEN]


def inside_cabin(p):
    if not (-0.52 < p.x < 1.98):
        return False
    for (x0, y0), (x1, y1) in zip(foot, foot[1:]):
        if min(x0, x1) <= p.x <= max(x0, x1) and abs(x1 - x0) > 1e-6:
            y = lerp(y0, y1, (p.x - x0) / (x1 - x0))
            if abs(p.y) < y - 0.035:
                return True
    return False


bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > 0.86 and inside_cabin(f.calc_center_median())], context='FACES')
split_low(bm)
cut_arches(bm)
bm.to_mesh(body.data)
bm.free()
body.data.shade_smooth()
body.data.set_sharp_from_angle(angle=math.radians(32))


# ------------------------------------------------------------------ детали, лежащие на кузове

def cast(origin, direction):
    hit, normal, _, _ = SKIN.ray_cast(origin, direction, 6)
    return hit, normal


def patch(name_mat, outline, eye, offset=0.004, nu=10, nv=6, mirror=True):
    """Накладка: четырёхугольник outline (4 точки в плоскости, перпендикулярной взгляду eye) проецируется на кузов.
    outline задаётся точками в пространстве; луч идёт по направлению eye."""
    d = V(eye).normalized()
    a, b, c, e = [V(p) for p in outline]
    bm = bmesh.new()
    g = []
    for j in range(nv + 1):
        row = []
        for i in range(nu + 1):
            u, v = i / nu, j / nv
            p = a.lerp(b, u).lerp(e.lerp(c, u), v)
            hit, normal = cast(p - d * 2, d)
            if hit is None:
                row.append(None)
                continue
            row.append(bm.verts.new(hit + normal * offset))
        g.append(row)
    for j in range(nv):
        for i in range(nu):
            q = (g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i])
            if None not in q:
                bm.faces.new(q)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    faces = list(bm.faces)
    if faces and sum(f.normal.dot(-d) for f in faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=faces)
    out = [obj(name_mat if isinstance(name_mat, str) else name_mat[0], bm, [name_mat if isinstance(name_mat, str) else name_mat[0]], 0)]
    if mirror:
        other = name_mat if isinstance(name_mat, str) else name_mat[1]
        bm = bmesh.new()
        bm.from_mesh(out[0].data)
        for v in bm.verts:
            v.co.y = -v.co.y
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        out.append(obj(other, bm, [other], 0))
    return out


DETAILS = []
fwd, back = (-1, 0, 0), (1, 0, 0)
corner = (-1, -0.62, 0)      # на фары смотрим под углом: они заходят на крыло
corner_r = (1, -0.75, 0)

# передок: решётка, воздухозаборник, фары
DETAILS += patch('trim', [(3.6, -0.44, 0.60), (3.6, 0.44, 0.60), (3.6, 0.47, 0.715), (3.6, -0.47, 0.715)], fwd, 0.004, 14, 5, False)
for z in (0.625, 0.655, 0.685):
    w = 0.43 + (z - 0.6) * 0.25
    DETAILS += patch('chrome', [(3.6, -w, z), (3.6, w, z), (3.6, w, z + 0.009), (3.6, -w, z + 0.009)], fwd, 0.011, 14, 1, False)
DETAILS += patch('trim', [(3.6, -0.50, 0.285), (3.6, 0.50, 0.285), (3.6, 0.42, 0.395), (3.6, -0.42, 0.395)], fwd, 0.004, 14, 4, False)
for z in (0.315, 0.345, 0.372):
    DETAILS += patch('plastic', [(3.6, -0.44, z), (3.6, 0.44, z), (3.6, 0.44, z + 0.008), (3.6, -0.44, z + 0.008)], fwd, 0.010, 14, 1, False)
DETAILS += patch('trim', [(3.6, 0.56, 0.30), (3.6, 0.73, 0.315), (3.6, 0.73, 0.40), (3.6, 0.58, 0.39)], fwd, 0.004, 5, 4)
DETAILS += patch('head', [(3.6, 0.625, 0.332), (3.6, 0.675, 0.332), (3.6, 0.675, 0.372), (3.6, 0.625, 0.372)], fwd, 0.009, 3, 3)


def head_quad(u0, u1, z00, z01, z11, z10):
    # u — вдоль фары: от решётки к крылу; точки в плоскости, перпендикулярной взгляду corner
    side = V((0.62, -1, 0)).normalized() * -1
    base = V((3.40, 0.62, 0))
    return [tuple(base + side * u0 + V((0, 0, z00))), tuple(base + side * u1 + V((0, 0, z01))),
            tuple(base + side * u1 + V((0, 0, z11))), tuple(base + side * u0 + V((0, 0, z10)))]


DETAILS += patch('headDark', head_quad(-0.165, 0.335, 0.622, 0.672, 0.790, 0.722), corner, 0.004, 14, 6)
DETAILS += patch('head', head_quad(-0.115, 0.030, 0.640, 0.655, 0.728, 0.712), corner, 0.009, 6, 5)
DETAILS += patch('head', head_quad(0.055, 0.170, 0.660, 0.672, 0.748, 0.733), corner, 0.009, 6, 5)
DETAILS += patch(('turnFL', 'turnFR'), head_quad(0.200, 0.300, 0.678, 0.688, 0.768, 0.754), corner, 0.009, 5, 4)
DETAILS += patch('drl', head_quad(-0.155, 0.325, 0.626, 0.676, 0.688, 0.638), corner, 0.012, 14, 1)


def tail_quad(u0, u1, z00, z01, z11, z10):
    side = V((0.75, 1, 0)).normalized()
    base = V((-0.80, 0.62, 0))
    return [tuple(base + side * u0 + V((0, 0, z00))), tuple(base + side * u1 + V((0, 0, z01))),
            tuple(base + side * u1 + V((0, 0, z11))), tuple(base + side * u0 + V((0, 0, z10)))]


DETAILS += patch('tail', tail_quad(-0.200, 0.300, 0.775, 0.800, 0.955, 0.940), corner_r, 0.004, 14, 6)
DETAILS += patch(('turnRL', 'turnRR'), tail_quad(0.040, 0.165, 0.800, 0.806, 0.860, 0.856), corner_r, 0.009, 5, 3)
DETAILS += patch('reverse', tail_quad(-0.110, 0.025, 0.796, 0.800, 0.856, 0.852), corner_r, 0.009, 5, 3)
# корма: ниша номера, чёрный низ бампера, отражатели
DETAILS += patch('trim', [(-1.2, -0.30, 0.735), (-1.2, 0.30, 0.735), (-1.2, 0.33, 0.885), (-1.2, -0.33, 0.885)], back, 0.003, 10, 4, False)
DETAILS += patch('plastic', [(-1.2, -0.62, 0.330), (-1.2, 0.62, 0.330), (-1.2, 0.56, 0.430), (-1.2, -0.56, 0.430)], back, 0.004, 14, 4, False)
DETAILS += patch('tail', [(-1.2, 0.60, 0.450), (-1.2, 0.72, 0.455), (-1.2, 0.72, 0.480), (-1.2, 0.60, 0.475)], back, 0.005, 5, 1)
DETAILS += patch('chrome', [(-1.2, -0.31, 0.893), (-1.2, 0.31, 0.893), (-1.2, 0.31, 0.908), (-1.2, -0.31, 0.908)], back, 0.012, 10, 1, False)


def seam(points, width=0.007, mirror=True):
    """Шов двери: тонкая чёрная лента по точкам (x, z) борта."""
    pts = []
    for (x0, z0), (x1, z1) in zip(points, points[1:]):
        k = max(2, int(math.hypot(x1 - x0, z1 - z0) / 0.04))
        pts += [(lerp(x0, x1, i / k), lerp(z0, z1, i / k)) for i in range(k)]
    pts.append(points[-1])
    bm = bmesh.new()
    prev = None
    for i, (x, z) in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        d = V((b[0] - a[0], 0, b[1] - a[1])).normalized()
        side = V((-d.z, 0, d.x)) * width / 2
        pair = []
        for s in (1, -1):
            hit, normal = cast(V((x, 2, z)) + side * s, V((0, -1, 0)))
            if hit is None:
                pair = None
                break
            pair.append(bm.verts.new(hit + normal * 0.0015))
        if pair and prev:
            bm.faces.new((prev[0], pair[0], pair[1], prev[1]))
        prev = pair
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.y for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if mirror:
        bmesh.ops.mirror(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], axis='Y', merge_dist=0)
    for f in bm.faces:
        if f.normal.y * f.calc_center_median().y < 0:
            f.normal_flip()
    return obj('trim', bm, ['trim'], 0)


DETAILS.append(seam([(1.70, 0.955), (1.76, 0.80), (1.75, 0.42), (1.70, 0.262), (0.76, 0.250), (0.74, 0.60), (0.745, 0.975)]))
DETAILS.append(seam([(0.74, 0.252), (0.46, 0.255), (0.395, 0.40), (0.34, 0.55), (0.10, 0.735), (-0.02, 0.82), (-0.10, 0.99)]))
DETAILS.append(seam([(2.845, 0.595), (2.95, 0.665), (3.10, 0.705)]))
DETAILS.append(seam([(-0.245, 0.590), (-0.42, 0.72), (-0.64, 0.80)]))


def decal(name, x0, x1, side):
    """Полоса на дверях с развёрткой: рисунок накладывает игра."""
    z0, z1, n = 0.485, 0.625, 40
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    cols = []
    for i in range(n + 1):
        x = lerp(x0, x1, i / n)
        col = []
        for z in (z0, (z0 + z1) / 2, z1):
            hit, normal = cast(V((x, side * 2, z)), V((0, -side, 0)))
            col.append(bm.verts.new(hit + normal * 0.0025))
        cols.append(col)
    for i in range(n):
        for j in range(2):
            f = bm.faces.new((cols[i][j], cols[i + 1][j], cols[i + 1][j + 1], cols[i][j + 1]))
            for loop, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uv].uv = (u / n, v / 2)
            f.normal_update()
            if f.normal.y * side < 0:
                f.normal_flip()
    return obj(name, bm, ['sign'], 0)


DETAILS.append(decal('decalL', 2.17, 0.43, 1))
DETAILS.append(decal('decalR', 0.43, 2.17, -1))
# капот и крышка багажника
for y in (0.60,):
    bm = bmesh.new()
    prev = None
    for i in range(24):
        t = i / 23
        x = lerp(3.22, 1.98, t)
        yy = lerp(0.60, 0.735, t ** 0.7)
        pair = []
        for s in (0.0035, -0.0035):
            hit, normal = cast(V((x, yy + s, 2)), V((0, 0, -1)))
            pair.append(bm.verts.new(hit + normal * 0.0015))
        if prev:
            bm.faces.new((prev[0], pair[0], pair[1], prev[1]))
        prev = pair
    bmesh.ops.mirror(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], axis='Y', merge_dist=0)
    for f in bm.faces:
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    DETAILS.append(obj('trim', bm, ['trim'], 0))


# ------------------------------------------------------------------ навесные детали

def rounded_box(name, center, size, mat, bevel=0.02, seg=3, rot=None, seg_smooth=40):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = V((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES')
    mt = Matrix.Translation(center)
    if rot:
        mt = mt @ rot
    bm.transform(mt)
    return obj(name, bm, [mat], seg_smooth)


for s in (1, -1):
    # зеркала: корпус-капля и ножка
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1)
    for v in bm.verts:
        c = v.co
        x = c.x * 0.075 if c.x > 0 else c.x * 0.022
        v.co = V((1.66 + x, s * (0.965 + c.y * 0.118), 1.035 + c.z * 0.075 + c.y * 0.008))
    DETAILS.append(obj('paint', bm, ['paint'], 50))
    DETAILS.append(rounded_box('trim', V((1.665, s * 0.845, 0.985)), (0.055, 0.14, 0.032), 'trim', 0.012, 2))
    # стекло зеркала — отдельный объект, в игре на нём живое отражение
    bm = bmesh.new()
    ring = []
    for i in range(24):
        a = i / 24 * math.tau
        r = 1 / max(abs(math.cos(a)) ** 3.2 + abs(math.sin(a)) ** 3.2, 1e-6) ** (1 / 3.2)
        ring.append(V((1.6355, s * 0.965 + math.cos(a) * r * 0.098, 1.035 + math.sin(a) * r * 0.060)))
    f = bm.faces.new([bm.verts.new(p) for p in ring])
    f.normal_update()
    if f.normal.x > 0:
        f.normal_flip()
    uv = bm.loops.layers.uv.new('UVMap')
    for loop in f.loops:
        loop[uv].uv = ((loop.vert.co.y - s * 0.965) / 0.196 + 0.5, (loop.vert.co.z - 1.035) / 0.12 + 0.5)
    DETAILS.append(obj('mirrorL' if s > 0 else 'mirrorR', bm, ['mirror'], 0))
    # ручки дверей
    for x, z in ((0.92, 0.868), (0.06, 0.893)):
        hit, _ = cast(V((x, s * 2, z)), V((0, -s, 0)))
        DETAILS.append(rounded_box('paint', hit + V((0, s * 0.012, 0)), (0.17, 0.026, 0.026), 'paint', 0.010, 2))

# номера: казахстанский формат, рисунок накладывает игра
for name, x, z, sign in (('plateF', 3.487, 0.475, 1), ('plateR', -0.935, 0.812, -1)):
    bm = bmesh.new()
    pts = [V((x, sign * -0.26, z - 0.056)), V((x, sign * 0.26, z - 0.056)), V((x, sign * 0.26, z + 0.056)), V((x, sign * -0.26, z + 0.056))]
    f = bm.faces.new([bm.verts.new(p + V((sign * 0.012, 0, 0))) for p in pts])
    uv = bm.loops.layers.uv.new('UVMap')
    for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = c
    DETAILS.append(obj(name, bm, ['plate'], 0))
    DETAILS.append(rounded_box('trim', V((x + sign * 0.001, 0, z)), (0.016, 0.535, 0.126), 'trim', 0.004, 1))

# учебный знак на крыше: короб и две картинки
ROOF = [rounded_box('trim', V((0.62, 0, 1.478)), (0.12, 0.66, 0.022), 'trim', 0.006, 1),
        rounded_box('signBox', V((0.62, 0, 1.585)), (0.10, 0.62, 0.19), 'sign', 0.018, 3)]
for sign in (1, -1):
    bm = bmesh.new()
    x = 0.62 + sign * 0.0515
    pts = [V((x, sign * -0.29, 1.505)), V((x, sign * 0.29, 1.505)), V((x, sign * 0.29, 1.665)), V((x, sign * -0.29, 1.665))]
    f = bm.faces.new([bm.verts.new(p) for p in pts])
    uv = bm.loops.layers.uv.new('UVMap')
    for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = c
    DETAILS.append(obj('roofSign', bm, ['sign'], 0))

# третий стоп-сигнал, антенна, дворники, днище, выхлоп
DETAILS.append(rounded_box('brakeTop', V((-0.225, 0, 1.326)), (0.03, 0.26, 0.018), 'brakeTop', 0.004, 1))
DETAILS.append(rounded_box('paint', V((0.06, 0, 1.462)), (0.16, 0.035, 0.05), 'paint', 0.015, 3))
for y0, y1 in ((0.05, 0.62), (-0.52, 0.02)):
    a, b = V((2.045, y0, 0.985)), V((1.93, y1, 1.055))
    d = b - a
    DETAILS.append(rounded_box('trim', (a + b) / 2 + V((0.012, 0, 0.004)), (0.012, d.length, 0.012), 'trim', 0.003, 1,
                               Matrix.Rotation(math.atan2(-d.x, d.y), 4, 'Z') @ Matrix.Rotation(math.atan2(d.z, math.hypot(d.x, d.y)), 4, 'X')))
DETAILS.append(rounded_box('plastic', V((1.25, 0, 0.262)), (3.7, 1.30, 0.02), 'plastic', 0))
DETAILS.append(rounded_box('chrome', V((-0.80, 0.46, 0.306)), (0.10, 0.09, 0.05), 'chrome', 0.018, 3))


# ------------------------------------------------------------------ салон

def tub():
    """Пол, перегородки и двери изнутри."""
    bm = bmesh.new()
    x0, x1, w, z0, z1 = -0.50, 1.98, 0.735, 0.30, 0.975
    quads = [
        [(x0, -w, z0), (x1, -w, z0), (x1, w, z0), (x0, w, z0)],
        [(x1, -w, z0), (x1, -w, z1), (x1, w, z1), (x1, w, z0)],
        [(x0, -w, z0), (x0, w, z0), (x0, w, z1), (x0, -w, z1)],
        [(x0, w, z0), (x1, w, z0), (x1, w + 0.03, z1), (x0, w + 0.03, z1)],
        [(x0, -w, z0), (x0, -w - 0.03, z1), (x1, -w - 0.03, z1), (x1, -w, z0)],
        # подоконники
        [(x0, w + 0.03, z1), (x1, w + 0.03, z1), (x1, w + 0.07, z1 + 0.004), (x0, w + 0.07, z1 + 0.03)],
        [(x0, -w - 0.03, z1), (x0, -w - 0.07, z1 + 0.03), (x1, -w - 0.07, z1 + 0.004), (x1, -w - 0.03, z1)],
    ]
    c = V(((x0 + x1) / 2, 0, 0.7))
    for q in quads:
        f = bm.faces.new([bm.verts.new(V(p)) for p in q])
        f.normal_update()
        if f.normal.dot(c - f.calc_center_median()) < 0:
            f.normal_flip()
    return bm


CABIN = [obj('tub', tub(), ['cabin'], 0), obj('liner', liner(), ['liner'], 45)]


def dash():
    prof = [(1.43, 0.52), (1.40, 0.66), (1.42, 0.80), (1.47, 0.872), (1.56, 0.902), (1.75, 0.925), (1.98, 0.950), (2.03, 0.90)]
    ys = [-0.76, -0.70, -0.45, -0.15, 0.10, 0.30, 0.55, 0.70, 0.76]
    bm = bmesh.new()
    g = []
    for y in ys:
        row = []
        for i, (x, z) in enumerate(prof):
            edge = 1 if abs(y) > 0.73 else 0
            row.append(bm.verts.new(V((x + edge * 0.02, y, z - edge * 0.015))))
        g.append(row)
    for j in range(len(ys) - 1):
        for i in range(len(prof) - 1):
            bm.faces.new((g[j][i], g[j + 1][i], g[j + 1][i + 1], g[j][i + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


d = obj('cabin', dash(), ['cabin'], 60)
sm = d.modifiers.new('s', 'SUBSURF')
sm.levels = sm.render_levels = 1
CABIN.append(apply_all(d))
# козырёк и щиток приборов
CABIN.append(rounded_box('cabin', V((1.56, 0.37, 0.955)), (0.26, 0.40, 0.075), 'cabin', 0.03, 4, Matrix.Rotation(math.radians(-8), 4, 'Y')))
bm = bmesh.new()
tilt = Matrix.Rotation(math.radians(-14), 4, 'Y')
corners = [(-0.17, -0.052), (0.17, -0.052), (0.17, 0.052), (-0.17, 0.052)]
f = bm.faces.new([bm.verts.new(V((1.424, 0.37, 0.945)) + tilt @ V((0, -y, z))) for y, z in corners])
uv = bm.loops.layers.uv.new('UVMap')
for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
    loop[uv].uv = c
f.normal_update()
if f.normal.x > 0:
    f.normal_flip()
CABIN.append(obj('cluster', bm, ['cluster'], 0))
# экран, дефлекторы, тоннель, рычаг
CABIN.append(rounded_box('cluster', V((1.445, -0.02, 0.945)), (0.022, 0.25, 0.145), 'cluster', 0.010, 2, Matrix.Rotation(math.radians(-10), 4, 'Y')))
for y in (0.64, -0.64, -0.22, 0.17):
    CABIN.append(rounded_box('trim', V((1.408, y, 0.775)), (0.03, 0.13, 0.055), 'trim', 0.010, 2))
CABIN.append(rounded_box('cabin', V((1.05, 0, 0.42)), (0.95, 0.24, 0.26), 'cabin', 0.04, 3))
CABIN.append(rounded_box('chrome', V((1.18, 0, 0.60)), (0.018, 0.018, 0.13), 'chrome', 0.005, 1))
CABIN.append(rounded_box('trim', V((1.18, 0, 0.68)), (0.055, 0.045, 0.07), 'trim', 0.018, 3))
for s in (1, -1):
    CABIN.append(rounded_box('cabinSoft', V((0.95, s * 0.72, 0.70)), (0.62, 0.07, 0.07), 'cabinSoft', 0.025, 3))


def seat(x, y, w=0.50):
    parts = []
    lean = Matrix.Rotation(math.radians(-14), 4, 'Y')
    parts.append(rounded_box('seat', V((x + 0.12, y, 0.50)), (0.52, w, 0.17), 'seat', 0.06, 4, Matrix.Rotation(math.radians(-6), 4, 'Y')))
    parts.append(rounded_box('seat', V((x - 0.20, y, 0.82)), (0.15, w, 0.62), 'seat', 0.06, 4, lean))
    parts.append(rounded_box('seat', V((x - 0.305, y, 1.205)), (0.09, w * 0.52, 0.16), 'seat', 0.04, 4, lean))
    return parts


CABIN += seat(0.86, 0.37) + seat(0.86, -0.37)
# полка под задним стеклом
CABIN.append(rounded_box('cabin', V((-0.47, 0, 0.972)), (0.44, 1.40, 0.03), 'cabin', 0.01, 2))
CABIN.append(rounded_box('seat', V((0.02, 0, 0.50)), (0.50, 1.30, 0.18), 'seat', 0.06, 4))
CABIN.append(rounded_box('seat', V((-0.25, 0, 0.77)), (0.15, 1.22, 0.52), 'seat', 0.06, 4, Matrix.Rotation(math.radians(-20), 4, 'Y')))
# салонное зеркало
CABIN.append(rounded_box('trim', V((1.235, 0, 1.318)), (0.030, 0.235, 0.070), 'trim', 0.014, 3))
CABIN.append(rounded_box('trim', V((1.255, 0, 1.365)), (0.03, 0.03, 0.06), 'trim', 0.006, 1))
bm = bmesh.new()
pts = [(-0.108, -0.028), (0.108, -0.028), (0.108, 0.028), (-0.108, 0.028)]
f = bm.faces.new([bm.verts.new(V((1.2185, y, 1.318 + z))) for y, z in pts])
uv = bm.loops.layers.uv.new('UVMap')
for loop, (y, z) in zip(f.loops, pts):
    loop[uv].uv = (y / 0.216 + 0.5, z / 0.056 + 0.5)
f.normal_update()
if f.normal.x > 0:
    f.normal_flip()
CABIN.append(obj('mirrorC', bm, ['mirror'], 0))


# руль — отдельный узел, вращается вокруг своей оси X
def steering():
    bm = bmesh.new()
    R, r = 0.183, 0.0155
    N, K = 40, 10
    ring = []
    for i in range(N):
        a = i / N * math.tau
        row = []
        for k in range(K):
            b = k / K * math.tau
            row.append(bm.verts.new(V((math.sin(b) * r, math.cos(a) * (R + math.cos(b) * r), math.sin(a) * (R + math.cos(b) * r)))))
        ring.append(row)
    for i in range(N):
        for k in range(K):
            bm.faces.new((ring[i][k], ring[(i + 1) % N][k], ring[(i + 1) % N][(k + 1) % K], ring[i][(k + 1) % K]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


pivot = bpy.data.objects.new('steering', None)
scene.collection.objects.link(pivot)
pivot.location = (1.315, 0.37, 0.865)
pivot.rotation_euler = (0, math.radians(-22), 0)
WHEEL_PARTS = [obj('trim', steering(), ['trim'], 0)]
WHEEL_PARTS.append(rounded_box('trim', V((0.010, 0, 0)), (0.045, 0.135, 0.105), 'trim', 0.022, 4))
WHEEL_PARTS.append(rounded_box('chrome', V((-0.0135, 0, 0)), (0.004, 0.034, 0.024), 'chrome', 0.0015, 1))
for a in (0, math.pi, -math.pi / 2):
    WHEEL_PARTS.append(rounded_box('trim', V((0.012, math.cos(a) * 0.115, math.sin(a) * 0.115)),
                                   (0.016, 0.125 if a != -math.pi / 2 else 0.036, 0.036 if a != -math.pi / 2 else 0.125), 'trim', 0.006, 2))
for o in WHEEL_PARTS:
    o.parent = pivot
stalk = rounded_box('trim', V((1.40, 0.37, 0.885)), (0.10, 0.34, 0.018), 'trim', 0.007, 2)
column = rounded_box('trim', V((1.42, 0.37, 0.835)), (0.20, 0.09, 0.09), 'trim', 0.03, 3, Matrix.Rotation(math.radians(-22), 4, 'Y'))
CABIN += [stalk, column]


# ------------------------------------------------------------------ колесо

def lathe(profile, seg, mat):
    """Тело вращения вокруг оси Y: profile — [(r, y)]."""
    bm = bmesh.new()
    rows = []
    for r, y in profile:
        rows.append([bm.verts.new(V((math.sin(i / seg * math.tau) * r, y, math.cos(i / seg * math.tau) * r))) for i in range(seg)])
    for a, b in zip(rows, rows[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


wheel = bpy.data.objects.new('wheel', None)
scene.collection.objects.link(wheel)
tire = lathe([(0.205, -0.094), (0.215, -0.101), (0.262, -0.104), (0.292, -0.094), (0.305, -0.076), (0.31, -0.045), (0.31, 0.045),
              (0.305, 0.076), (0.292, 0.094), (0.262, 0.104), (0.215, 0.101), (0.205, 0.094)], 40, 'tire')
WH = [obj('tire', tire, ['tire'], 50)]
WH.append(obj('rim', lathe([(0.205, 0.095), (0.212, 0.099), (0.206, 0.088), (0.196, 0.070), (0.188, 0.0), (0.188, -0.09)], 40, 'rim'), ['rim'], 40))
WH.append(obj('rimDark', lathe([(0.188, 0.0), (0.06, 0.012), (0.0005, 0.014)], 24, 'rimDark'), ['rimDark'], 40))
WH.append(obj('chrome', lathe([(0.142, 0.022), (0.142, 0.028), (0.08, 0.030)], 28, 'chrome'), ['rimDark'], 30))
bm = bmesh.new()
SP = 7
for k in range(SP):
    rot = Matrix.Rotation(k / SP * math.tau, 4, 'Y')
    for tw in (-1, 1):
        # двойная спица, расходится к ободу
        secs = []
        for t in (0.0, 0.35, 0.7, 1.0):
            r = lerp(0.045, 0.200, t)
            off = tw * lerp(0.010, 0.030, t)
            w = lerp(0.017, 0.012, t)
            y = lerp(0.080, 0.072, t) + math.sin(t * math.pi) * 0.006
            secs.append([rot @ V((off - w, y - 0.030, r)), rot @ V((off - w * 0.7, y, r)), rot @ V((off + w * 0.7, y, r)), rot @ V((off + w, y - 0.030, r))])
        vs = [[bm.verts.new(p) for p in s] for s in secs]
        for a, b in zip(vs, vs[1:]):
            for i in range(3):
                bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
for f in bm.faces:
    c = f.calc_center_median()
    # верхние грани спиц смотрят наружу колеса
    if abs(f.normal.y) > 0.6 and f.normal.y < 0:
        f.normal_flip()
WH.append(obj('rim', bm, ['rim'], 35))
WH.append(obj('rim', lathe([(0.0005, 0.090), (0.030, 0.089), (0.052, 0.080), (0.056, 0.050)], 24, 'rim'), ['rim'], 35))
for o in WH:
    o.parent = wheel


# ------------------------------------------------------------------ сборка: по одному мешу на материал

def join(objects, name, parent=None):
    """Склеивает объекты; материалы остаются отдельными примитивами одного меша."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    if parent:
        o.parent = parent
    return o


special = {'decalL', 'decalR', 'mirrorL', 'mirrorR', 'mirrorC', 'plateF', 'plateR', 'roofSign', 'cluster'}
keep = [o for o in DETAILS + CABIN if o.name.split('.')[0] in special and o.data.uv_layers]
outer = [body, green] + [o for o in DETAILS if o not in keep]
inner = [o for o in CABIN if o not in keep]
tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
ext = join(outer, 'exterior')
cab = join(inner, 'interior')
join(ROOF, 'roofBox')
whl = join(WH, 'wheelMesh', wheel)
stw = join(WHEEL_PARTS, 'steeringMesh', pivot)
for o in keep:
    o.name = o.name.split('.')[0]
signs = [o for o in keep if o.name.startswith('roofSign')]
if len(signs) > 1:
    keep = [o for o in keep if o not in signs] + [join(signs, 'roofSign')]
print('TRIS exterior', tris(ext), 'interior', tris(cab), 'wheel', tris(whl), 'steering', tris(stw))

# упрощённая машина для стоянки: тот же кузов, в десять раз меньше треугольников
copies = [ext.copy()]
copies[0].data = ext.data.copy()
scene.collection.objects.link(copies[0])
for x in (0, WHEELBASE):
    for s in (1, -1):
        c = whl.copy()
        c.data = whl.data.copy()
        c.parent = None
        c.matrix_world = Matrix.Translation((x, s * TRACK / 2, RADIUS)) @ (Matrix.Rotation(math.pi, 4, 'Z') if s < 0 else Matrix.Identity(4))
        scene.collection.objects.link(c)
        copies.append(c)
for c, ratio in zip(copies, (0.11, 0.16, 0.16, 0.16, 0.16)):
    m = c.modifiers.new('less', 'DECIMATE')
    m.ratio = ratio
    apply_all(c)
bpy.context.view_layer.update()
parked = join(copies, 'parked')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# начало координат — середина машины
for v in parked.data.vertices:
    v.co.x -= 1.28
print('TRIS parked', tris(parked))

os.makedirs(os.path.join(ROOT, 'public', 'models'), exist_ok=True)
out = os.path.join(ROOT, 'public', 'models', 'car.glb')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_materials='EXPORT', export_animations=False)
print('GLB', os.path.getsize(out) // 1024, 'KB')

# ------------------------------------------------------------------ превью

if ARGS:
    parked.location = (0, 3.2, 0)
    for x in (0, WHEELBASE):
        for s in (1, -1):
            for ch in [whl]:
                c = ch.copy()
                c.parent = None
                c.matrix_world = Matrix.Translation((x, s * TRACK / 2, RADIUS)) @ (Matrix.Rotation(math.pi, 4, 'Z') if s < 0 else Matrix.Identity(4))
                scene.collection.objects.link(c)
    whl.hide_render = True
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.55, 0.66, 0.80, 1)
    bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle = 3.5, 0.02
    sun.rotation_euler = (math.radians(48), 0, math.radians(120))
    scene.collection.objects.link(sun)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
    g = obj('ground', bm, ['cabinSoft'], 0)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 960, 540
    scene.view_settings.view_transform = 'AgX'
    shots = {
        'front': ((7.2, 3.6, 1.9), (1.35, 0, 0.62), 42),
        'side': ((1.3, 7.4, 1.15), (1.3, 0, 0.70), 45),
        'rear': ((-4.6, 3.4, 2.0), (1.0, 0, 0.62), 42),
        'parked': ((5.5, 8.6, 2.2), (0.6, 3.0, 0.55), 40),
        'cabin': ((0.90, 0.37, 1.185), (3.0, 0.30, 1.02), 17),
    }
    names = ARGS[1].split(',') if len(ARGS) > 1 else shots
    for n in names:
        pos, look, lens = shots[n]
        cam.location = pos
        cam.data.lens = lens
        cam.data.clip_start = 0.02
        cam.rotation_euler = (V(look) - V(pos)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(ARGS[0], f'car_{n}.png')
        bpy.ops.render.render(write_still=True)
