"""(Blender) Construye las 8 piezas de ciudad y guarda art/blender/city/city.blend.

Uso (headless):
  flatpak run org.blender.Blender -b --factory-startup --python <repo>/art/blender/city/build_pieces.py
o por MCP: exec(open(ruta).read(), {'__file__': ruta}) (sin `__file__` se usa la ruta del .blend abierto).

Todo se modela en coordenadas del JUEGO (x, y arriba, z; N = -Z, E = +X, frente de la casa = +Z) y se
convierte a Blender (x, -z, y) al crear los vértices: el exportador glTF (+Y arriba) lo devuelve tal cual.
Cada cara toma un color de la paleta: sus UV apuntan al centro de la celda del atlas (palette.json).
Un solo material por pieza (Principled BSDF + palette.png con filtro Closest).
Medidas iguales al greybox (src/render/city-greybox.ts) y a las colisiones (src/world/city/colliders.ts).
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector


def _repo() -> Path:
    """Raíz del repo: desde `__file__`; en exec() por MCP sin `__file__`, desde el .blend abierto."""
    f = globals().get('__file__')
    if f:
        return Path(f).resolve().parents[3]
    if bpy.data.filepath:
        return Path(bpy.data.filepath).resolve().parents[3]
    raise RuntimeError("Sin __file__ ni .blend abierto: usar exec(código, {'__file__': ruta})")


REPO = _repo()
HERE = REPO / 'art/blender/city'
PALETTE_PNG = REPO / 'public/textures/palette.png'
UV = {k: tuple(v['uv']) for k, v in json.loads((HERE / 'palette.json').read_text()).items()}

CELL = 6.0
HALF = CELL / 2
SIDEWALK = 0.8
CURB = 0.15
CHAMFER = 0.04
MARK_Y = 0.006  # pintura sobre la calzada

# --- Geometría en coordenadas del juego ---------------------------------------------------------
# Una "forma" es una lista de caras: (puntos [(x, y, z)], color, suave). Los vértices se sueldan solo
# dentro de la misma forma.


def rot_x(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'X')


def rot_y(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'Y')


def rot_z(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 4, 'Z')


def move(x: float, y: float, z: float) -> Matrix:
    return Matrix.Translation((x, y, z))


def transform(shape: list, m: Matrix) -> list:
    return [([tuple(m @ Vector(p)) for p in pts], col, smooth) for pts, col, smooth in shape]


def arc(cx: float, cz: float, r: float, a0: float, a1: float, n: int) -> list:
    """Puntos (x, z) de un arco, ángulos en grados (x = cx + r cos a, z = cz + r sin a)."""
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def round_rect(x0: float, z0: float, x1: float, z1: float, r: float, n: int = 2,
               corners: tuple = (True, True, True, True)) -> list:
    """Rectángulo (x, z) con esquinas redondeadas (orden: (x1,z0), (x1,z1), (x0,z1), (x0,z0))."""
    pts = []
    spec = [((x1, z0), (x1 - r, z0 + r), -90, 0), ((x1, z1), (x1 - r, z1 - r), 0, 90),
            ((x0, z1), (x0 + r, z1 - r), 90, 180), ((x0, z0), (x0 + r, z0 + r), 180, 270)]
    for (corner, centre, a0, a1), rounded in zip(spec, corners):
        if rounded and r > 0:
            pts += arc(centre[0], centre[1], r, a0, a1, n)
        else:
            pts.append(corner)
    return pts


def _orient(poly: list, flags: list) -> tuple[list, list]:
    """Ordena el polígono para que su cara superior mire a +Y (área con signo negativo en x-z)."""
    area = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1]
               for i in range(len(poly)))
    if area > 0:
        poly = poly[::-1]
        # la arista i iba de i a i+1; al invertir, la arista k (de k a k+1) era la n-2-k original
        n = len(flags)
        flags = [flags[(n - 2 - k) % n] for k in range(n)]
    return poly, flags


def _inset(poly: list, d: list) -> list:
    """Desplaza cada arista hacia adentro `d[i]` y corta las rectas vecinas."""
    n = len(poly)
    out = []
    for i in range(n):
        p_prev, p, p_next = poly[i - 1], poly[i], poly[(i + 1) % n]
        lines = []
        for a, b, dist in ((p_prev, p, d[i - 1]), (p, p_next, d[i])):
            ex, ez = b[0] - a[0], b[1] - a[1]
            ln = math.hypot(ex, ez) or 1.0
            nx, nz = ez / ln, -ex / ln  # normal hacia adentro
            lines.append(((a[0] + nx * dist, a[1] + nz * dist), (ex / ln, ez / ln)))
        (a1, t1), (a2, t2) = lines
        det = t1[0] * -t2[1] - t1[1] * -t2[0]
        if abs(det) < 1e-6:
            out.append(a2 if d[i] else a1)
            continue
        rx, rz = a2[0] - a1[0], a2[1] - a1[1]
        s = (rx * -t2[1] - rz * -t2[0]) / det
        out.append((a1[0] + s * t1[0], a1[1] + s * t1[1]))
    return out


def prism(poly: list, y0: float, h: float, color: str, chamfer: float = CHAMFER, flags=True,
          side_color: str | None = None, top: bool = True) -> list:
    """Polígono (x, z) extruido de y0 a y0+h, sin tapa inferior. `flags`: aristas con chafán arriba."""
    flags = [flags] * len(poly) if isinstance(flags, bool) else list(flags)
    poly, flags = _orient(list(poly), flags)
    b = min(chamfer, h * 0.5) if any(flags) else 0.0
    inner = _inset(poly, [b if f else 0.0 for f in flags]) if b else poly
    yt, yc = y0 + h, y0 + h - b
    side_color = side_color or color
    faces = []
    if top:
        faces.append(([(x, yt, z) for x, z in inner], color, False))
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        (xi, zi), (xj, zj) = poly[i], poly[j]
        if b:
            (ix, iz), (jx, jz) = inner[i], inner[j]
            faces.append(([(ix, yt, iz), (xi, yc, zi), (xj, yc, zj), (jx, yt, jz)], color, False))
        faces.append(([(xi, yc, zi), (xi, y0, zi), (xj, y0, zj), (xj, yc, zj)], side_color, False))
    return faces


def rect(x0: float, z0: float, x1: float, z1: float) -> list:
    return [(x1, z0), (x1, z1), (x0, z1), (x0, z0)]


def flat(poly: list, y: float, color: str) -> list:
    """Cara horizontal (pintura) a la altura y."""
    poly, _ = _orient(list(poly), [False] * len(poly))
    return [([(x, y, z) for x, z in poly], color, False)]


def frustum(r0: float, r1: float, y0: float, h: float, color: str, segs: int = 8, smooth: bool = True,
            cap: bool = True, start: float = 0.0) -> list:
    """Tronco de cono vertical centrado en el eje Y (r1 = 0 → cono)."""
    ring = [(math.cos(math.radians(start + 360 * i / segs)), math.sin(math.radians(start + 360 * i / segs)))
            for i in range(segs)]
    ring, _ = _orient(ring, [False] * segs)
    faces = []
    for i in range(segs):
        (ci, si), (cj, sj) = ring[i], ring[(i + 1) % segs]
        faces.append(([(ci * r1, y0 + h, si * r1), (ci * r0, y0, si * r0), (cj * r0, y0, sj * r0), (cj * r1, y0 + h, sj * r1)]
                      if r1 > 0 else [(0, y0 + h, 0), (ci * r0, y0, si * r0), (cj * r0, y0, sj * r0)], color, smooth))
    if cap and r1 > 0:
        faces.append(([(c * r1, y0 + h, s * r1) for c, s in ring], color, False))
    return faces


def blob(cx: float, cy: float, cz: float, r: float, color: str, squash: float = 0.92, subdiv: int = 2,
         spin: float = 0.0) -> list:
    """Icosfera (forma redondeada de follaje) en coordenadas del juego."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    m = move(cx, cy, cz) @ rot_y(spin) @ Matrix.Diagonal((r, r * squash, r, 1))
    faces = []
    for f in bm.faces:
        # icosfera de bmesh: (x, y, z) de Blender → juego (x, z, -y)
        pts = [tuple(m @ Vector((v.co.x, v.co.z, -v.co.y))) for v in f.verts]
        faces.append((pts, color, True))
    bm.free()
    return faces


def facing_front(shape: list) -> list:
    """Pasa una forma modelada en (x, -alto) extruida en +Y local a una que sale hacia +Z."""
    return transform(shape, rot_x(90))


def front_prism(poly_xy: list, depth: float, color: str, chamfer: float = 0.02, flags=True) -> list:
    """Polígono en (x, alto) extruido hacia +Z desde z = 0 una profundidad `depth`."""
    return facing_front(prism([(x, -y) for x, y in poly_xy], 0.0, depth, color, chamfer, flags))


def rect_xy(x0: float, y0: float, x1: float, y1: float) -> list:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


# --- Malla y material ---------------------------------------------------------------------------

def palette_material() -> bpy.types.Material:
    mat = bpy.data.materials.get('city_palette')
    if mat:
        return mat
    img = bpy.data.images.load(str(PALETTE_PNG), check_existing=True)
    img.name = 'palette'
    mat = bpy.data.materials.new('city_palette')
    if mat.node_tree is None:  # Blender < 5 creaba el material sin nodos
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.interpolation = 'Closest'
    tex.location = (-400, 200)
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def make_object(name: str, shapes: list, collection: bpy.types.Collection) -> bpy.types.Object:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    for shape in shapes:
        weld: dict = {}

        def vert(p: tuple) -> bmesh.types.BMVert:
            key = tuple(round(c, 5) for c in p)
            v = weld.get(key)
            if v is None:
                x, y, z = p
                v = bm.verts.new((x, -z, y))  # juego → Blender
                weld[key] = v
            return v

        for pts, color, smooth in shape:
            vs = []
            for p in pts:
                v = vert(p)
                if not vs or vs[-1] is not v:
                    vs.append(v)
            if len(vs) > 1 and vs[0] is vs[-1]:
                vs.pop()
            if len(vs) < 3 or len(set(vs)) != len(vs):
                continue
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue  # cara repetida
            f.smooth = smooth
            for loop in f.loops:
                loop[uv_layer].uv = UV[color]
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(palette_material())
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


# --- Calles -------------------------------------------------------------------------------------

OPEN = {
    'road_straight': {'N', 'S'},
    'road_corner': {'N', 'E'},
    'road_tee': {'N', 'E', 'S'},
    'road_cross': {'N', 'E', 'S', 'W'},
    'road_end': {'N'},
}
INNER = HALF - SIDEWALK  # 2.2: borde de la vereda hacia la calzada
CORNER_R = 0.3  # redondeo de las esquinas interiores (vereda convexa)
FILLET_R = 0.35  # relleno de las esquinas cóncavas (dos lados cerrados)


def sidewalk_strip(side: str) -> list:
    """Franja de 0,8 m a lo largo de un lado cerrado; chafán solo en la arista hacia la calzada."""
    if side == 'N':
        poly = rect(-HALF, -HALF, HALF, -INNER)
    elif side == 'S':
        poly = rect(-HALF, INNER, HALF, HALF)
    elif side == 'E':
        poly = rect(INNER, -HALF, HALF, HALF)
    else:
        poly = rect(-HALF, -HALF, -INNER, HALF)
    poly, _ = _orient(poly, [False] * 4)
    flags = []
    for i in range(4):
        a, b = poly[i], poly[(i + 1) % 4]
        on_road = (abs(a[0] - b[0]) < 1e-6 and abs(abs(a[0]) - INNER) < 1e-6) or \
                  (abs(a[1] - b[1]) < 1e-6 and abs(abs(a[1]) - INNER) < 1e-6)
        flags.append(on_road)
    return prism(poly, 0.0, CURB, 'sidewalk', CHAMFER, flags)


def inner_corner(sx: int, sz: int) -> list:
    """Cuadrado de 0,8 × 0,8 en la esquina (sx, sz) con la punta hacia la calzada redondeada."""
    x0, x1 = sorted((sx * INNER, sx * HALF))
    z0, z1 = sorted((sz * INNER, sz * HALF))
    # se redondea la esquina más cercana al centro, (sx*INNER, sz*INNER); orden de round_rect: (x1,z0), (x1,z1), (x0,z1), (x0,z0)
    corners = ((x1, z0) == (sx * INNER, sz * INNER), (x1, z1) == (sx * INNER, sz * INNER),
               (x0, z1) == (sx * INNER, sz * INNER), (x0, z0) == (sx * INNER, sz * INNER))
    poly = round_rect(x0, z0, x1, z1, CORNER_R, 3, corners)
    poly, _ = _orient(poly, [False] * len(poly))
    flags = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        on_edge = any(abs(a[k] - b[k]) < 1e-6 and abs(abs(a[k]) - HALF) < 1e-6 for k in (0, 1))
        flags.append(not on_edge)
    return prism(poly, 0.0, CURB, 'sidewalk', CHAMFER, flags)


def fillet(sx: int, sz: int) -> list:
    """Relleno curvo en la esquina cóncava (sx*2.2, sz*2.2) entre dos franjas cerradas."""
    cx, cz = sx * INNER, sz * INNER
    centre = (cx - sx * FILLET_R, cz - sz * FILLET_R)
    a_x = 0 if sx > 0 else 180
    a_z = 90 if sz > 0 else 270
    # arco de (cx, centre_z) a (centre_x, cz)
    a0, a1 = a_x, a_z
    if abs(a1 - a0) > 180:
        a1 -= 360 if a1 > a0 else -360
    pts = arc(centre[0], centre[1], FILLET_R, a0, a1, 4)
    poly = pts + [(cx, cz)]
    poly, _ = _orient(poly, [False] * len(poly))
    flags = [not (abs(a[0] - cx) < 1e-6 and abs(a[1] - cz) < 1e-6 or abs(b[0] - cx) < 1e-6 and abs(b[1] - cz) < 1e-6)
             for a, b in zip(poly, poly[1:] + poly[:1])]
    return prism(poly, 0.0, CURB, 'sidewalk', CHAMFER, flags)


def dash_ns(zc: float, length: float = 0.8, x: float = 0.0) -> list:
    return flat(rect(x - 0.06, zc - length / 2, x + 0.06, zc + length / 2), MARK_Y, 'crosswalk')


def dash_ew(xc: float, length: float = 0.8, z: float = 0.0) -> list:
    return flat(rect(xc - length / 2, z - 0.06, xc + length / 2, z + 0.06), MARK_Y, 'crosswalk')


def corner_dashes() -> list:
    """Línea central en curva de (0, -3) a (3, 0): arco de radio 3 con centro en (3, -3)."""
    r, w = HALF, 0.06
    total = r * math.pi / 2
    end_gap, dash = 0.35, 0.8
    gap = (total - 2 * end_gap - 3 * dash) / 2
    out = []
    for k in range(3):
        s0 = end_gap + k * (dash + gap)
        a0 = 180 - math.degrees(s0 / r)
        a1 = 180 - math.degrees((s0 + dash) / r)
        outer = arc(HALF, -HALF, r + w, a0, a1, 2)
        inner = arc(HALF, -HALF, r - w, a1, a0, 2)
        out += flat(outer + inner, MARK_Y, 'crosswalk')
    return out


def crosswalk(side: str) -> list:
    """Cinco franjas de cebra en un lado abierto."""
    out = []
    # franjas de 0,8 m de largo entre z = 1,8 y 2,6 (hacia el borde): no se tocan con las del lado vecino
    mid, depth, w = HALF - 0.8, 0.4, 0.2
    sign = -1 if side in ('N', 'W') else 1
    for i in range(-2, 3):
        along = i * 0.75
        if side in ('N', 'S'):
            poly = rect(along - w, sign * mid - depth, along + w, sign * mid + depth)
        else:
            poly = rect(sign * mid - depth, along - w, sign * mid + depth, along + w)
        out += flat(poly, MARK_Y, 'crosswalk')
    return out


def road(name: str) -> list:
    open_sides = OPEN[name]
    shapes = [flat(rect(-HALF, -HALF, HALF, HALF), 0.0, 'asphalt')]
    for side in 'NESW':
        if side not in open_sides:
            shapes.append(sidewalk_strip(side))
    for sz, zs in ((-1, 'N'), (1, 'S')):
        for sx, xs in ((1, 'E'), (-1, 'W')):
            if zs in open_sides and xs in open_sides:
                shapes.append(inner_corner(sx, sz))
            elif zs not in open_sides and xs not in open_sides:
                shapes.append(fillet(sx, sz))
    marks = []
    if name == 'road_straight':
        for zc in (-2.25, -0.75, 0.75, 2.25):
            marks += dash_ns(zc)
    elif name == 'road_end':
        for zc in (-2.25, -0.75, 0.75):
            marks += dash_ns(zc)
    elif name == 'road_corner':
        marks += corner_dashes()
    elif name == 'road_tee':
        for zc in (-0.75, 0.75):
            marks += dash_ns(zc)
        marks += dash_ew(0.95)
    if name in ('road_tee', 'road_cross'):
        for side in sorted(open_sides):
            marks += crosswalk(side)
    if marks:
        shapes.append(marks)
    return shapes


# --- Casa ---------------------------------------------------------------------------------------

EAVE = 1.4
PEAK = 2.8
WALL = 2.0  # medio lado de la huella (4 × 4)
SLOPE = math.degrees(math.atan2(PEAK - EAVE, WALL))


def house_walls() -> list:
    """Paredes con frontón: dos mitades (frente y fondo) extruidas desde z = 0 con borde redondeado."""
    profile = [(-WALL, 0.1), (WALL, 0.1), (WALL, EAVE), (0.0, PEAK), (-WALL, EAVE)]
    flags = [False, True, True, True, True]  # sin chafán en la arista del suelo
    half = facing_front(prism([(x, -y) for x, y in profile], 0.0, WALL, 'white', 0.07, flags))
    return [half, transform(half, rot_y(180))]


def roof() -> list:
    run = math.hypot(WALL, PEAK - EAVE)
    length = run + 0.35
    board = prism(rect(0.0, -2.25, length, 2.25), 0.0, 0.16, 'roof', 0.045)
    trim = prism(rect(0.0, -2.12, length - 0.06, 2.12), 0.0, 0.07, 'trim', 0.02)
    shapes = []
    for spin in (0, 180):
        shapes.append(transform(board, rot_y(spin) @ move(0, PEAK, 0) @ rot_z(-SLOPE)))
        shapes.append(transform(trim, rot_y(spin) @ move(0, PEAK - 0.07 / math.cos(math.radians(SLOPE)), 0)
                                @ rot_z(-SLOPE)))
    ridge = frustum(0.1, 0.1, -2.28, 4.56, 'roof', 6, True, True, 30)
    shapes.append(transform(ridge, move(0, PEAK + 0.16, 0) @ rot_x(90)))
    return shapes


def arch_profile(w: float, y0: float, straight: float, n: int = 6) -> list:
    r = w / 2
    pts = [(-r, y0), (r, y0)]
    pts += [(r * math.cos(math.radians(180 * i / n)), y0 + straight + r * math.sin(math.radians(180 * i / n)))
            for i in range(n + 1)]
    return pts


def window(depth_z: float) -> list:
    """Ventana cuadrada con marco crema, vidrio celeste, parteluces y jardinera con flores (frente +Z)."""
    yc, s, t = 1.0, 0.62, 0.07
    shapes = [transform(front_prism(rect_xy(-s / 2, yc - s / 2, s / 2, yc + s / 2), 0.03, 'windowGlass', 0.0, False),
                        move(0, 0, depth_z))]
    bars = [rect_xy(-s / 2 - t, yc + s / 2, s / 2 + t, yc + s / 2 + t),  # arriba
            rect_xy(-s / 2 - t, yc - s / 2 - t, s / 2 + t, yc - s / 2),  # abajo
            rect_xy(-s / 2 - t, yc - s / 2, -s / 2, yc + s / 2),  # izquierda
            rect_xy(s / 2, yc - s / 2, s / 2 + t, yc + s / 2)]  # derecha
    for b in bars:
        shapes.append(transform(front_prism(b, 0.06, 'trim', 0.015), move(0, 0, depth_z)))
    shapes.append(transform(front_prism(rect_xy(-0.025, yc - s / 2, 0.025, yc + s / 2), 0.045, 'trim', 0.0, False),
                            move(0, 0, depth_z)))
    shapes.append(transform(front_prism(rect_xy(-s / 2, yc - 0.025, s / 2, yc + 0.025), 0.045, 'trim', 0.0, False),
                            move(0, 0, depth_z)))
    # jardinera
    box_y = yc - s / 2 - t
    shapes.append(transform(front_prism(rect_xy(-0.42, box_y - 0.2, 0.42, box_y), 0.22, 'lampPost', 0.03),
                            move(0, 0, depth_z)))
    for i, x in enumerate((-0.3, -0.1, 0.1, 0.3)):
        col = 'flower' if i % 2 == 0 else 'foliageCoral'
        shapes.append(transform(prism(round_rect(x - 0.07, -0.07, x + 0.07, 0.07, 0.03, 1), 0.0, 0.1, col, 0.02),
                                move(0, box_y, depth_z + 0.11)))
    return shapes


def house() -> tuple[list, list]:
    walls = house_walls()
    rest = [prism(round_rect(-2.1, -2.1, 2.1, 2.1, 0.08, 2), 0.0, 0.14, 'trim', 0.03)]  # zócalo
    rest += roof()
    # puerta en arco con marco, pomo y escalón (frente +Z)
    rest.append(transform(front_prism(arch_profile(1.0, 0.2, 1.0), 0.04, 'trim', 0.015), move(0, 0, WALL)))
    rest.append(transform(front_prism(arch_profile(0.78, 0.2, 1.0), 0.07, 'houseDoor', 0.02), move(0, 0, WALL)))
    rest.append(transform(front_prism(rect_xy(0.2, 0.72, 0.28, 0.8), 0.1, 'trim', 0.0, False), move(0, 0, WALL)))
    rest.append(prism(round_rect(-0.6, WALL - 0.05, 0.6, WALL + 0.42, 0.06, 2), 0.0, 0.2, 'trim', 0.03))
    rest.append(prism(round_rect(-0.5, WALL - 0.05, 0.5, WALL + 0.2, 0.05, 2), 0.0, 0.3, 'trim', 0.03))
    # ventanas: dos al frente y una en cada costado
    for x in (-1.3, 1.3):
        rest += [transform(s, move(x, 0, 0)) for s in window(WALL)]
    for spin in (90, -90):
        rest += [transform(s, rot_y(spin) @ move(-0.7 if spin == 90 else 0.7, 0, 0)) for s in window(WALL)]
    return walls, rest


# --- Árbol y farol ------------------------------------------------------------------------------

def tree() -> list:
    shapes = [frustum(0.24, 0.17, 0.0, 0.18, 'trunk', 7, True, False),
              frustum(0.17, 0.11, 0.18, 1.5, 'trunk', 7, True, False)]
    for spin, tilt in ((20, 38), (200, 34)):
        branch = frustum(0.07, 0.045, 0.0, 0.65, 'trunk', 5, True, False)
        shapes.append(transform(branch, move(0, 1.05, 0) @ rot_y(spin) @ rot_z(-tilt)))
    shapes += [
        blob(-0.52, 1.72, 0.3, 0.68, 'foliage', 0.93, 2, 10),
        blob(0.55, 1.7, 0.32, 0.68, 'foliageCoral', 0.93, 2, 40),
        blob(0.05, 1.85, -0.36, 0.66, 'foliage', 0.93, 2, 70),
        blob(0.0, 2.3, 0.02, 0.7, 'foliageLight', 0.92, 2, 0),
    ]
    return shapes


def lamp() -> list:
    return [
        frustum(0.18, 0.15, 0.0, 0.1, 'lampPost', 8),
        frustum(0.12, 0.085, 0.1, 0.42, 'lampPost', 8),
        frustum(0.11, 0.11, 0.52, 0.06, 'lampPost', 8),
        frustum(0.055, 0.05, 0.58, 1.84, 'lampPost', 8, True, False),
        frustum(0.09, 0.09, 2.38, 0.06, 'lampPost', 8),
        frustum(0.08, 0.14, 2.44, 0.06, 'lampPost', 8),
        frustum(0.1, 0.13, 2.5, 0.3, 'lampLight', 6, False, False, 30),
        frustum(0.19, 0.05, 2.8, 0.16, 'lampPost', 6, False, True, 30),
        frustum(0.045, 0.0, 2.96, 0.12, 'lampPost', 6),
    ]


# --- Escena -------------------------------------------------------------------------------------

def collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return col


def main() -> dict:
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import buildings
    import props

    for o in list(bpy.data.objects):
        if o.type in ('MESH', 'LIGHT', 'CAMERA'):
            bpy.data.objects.remove(o, do_unlink=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0
    built = {}
    for name in OPEN:
        built[name] = [make_object(name, road(name), collection(name))]

    # Edificios con paredes teñibles (`walls_tint`)
    tinted_buildings = {
        'house_small': buildings.build_house_small,
        'farm_cottage': buildings.build_farm_cottage,
        'ind_factory': buildings.build_ind_factory,
        'ind_yard': buildings.build_ind_yard,
        'city_tower_a': buildings.build_city_tower_a,
        'city_tower_b': buildings.build_city_tower_b,
    }
    for name, builder in tinted_buildings.items():
        walls, rest = builder()
        col = collection(name)
        tint_name = 'walls_tint' if name == 'house_small' else f'{name}_walls_tint'
        built[name] = [make_object(tint_name, walls, col), make_object(name, rest, col)]

    # Edificios con paleta fija (sin tint)
    fixed_buildings = {
        'farm_barn': buildings.build_farm_barn,
        'farm_windmill': buildings.build_farm_windmill,
        'ind_silo': buildings.build_ind_silo,
        'police_station': buildings.build_police_station,
        'mil_hangar': buildings.build_mil_hangar,
        'mil_tower': buildings.build_mil_tower,
        'mil_fence': buildings.build_mil_fence,
    }
    for name, builder in fixed_buildings.items():
        col = collection(name)
        built[name] = [make_object(name, builder(), col)]

    # Props pequeños con malla teñible (`*_tint`)
    tinted_props = {
        'beach_umbrella': props.build_beach_umbrella,
        'beach_towel': props.build_beach_towel,
    }
    for name, builder in tinted_props.items():
        tint_part, rest = builder()
        col = collection(name)
        built[name] = [make_object(f'{name}_tint', tint_part, col), make_object(name, rest, col)]

    # Props pequeños con paleta fija
    fixed_props = {
        'tree_autumn': props.build_tree_autumn,
        'street_lamp': props.build_street_lamp,
        'bench': props.build_bench,
        'palm_tree': props.build_palm_tree,
        'beach_volleyball_net': props.build_beach_volleyball_net,
        'farm_fence': props.build_farm_fence,
        'farm_pasture': props.build_farm_pasture,
    }
    for name, builder in fixed_props.items():
        col = collection(name)
        built[name] = [make_object(name, builder(), col)]
    for m in bpy.data.meshes:
        if m.users == 0:
            bpy.data.meshes.remove(m)
    bpy.data.images['palette'].filepath = '//../../../public/textures/palette.png'
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'city.blend'), relative_remap=True)
    return {k: sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in v) for k, v in built.items()}


result = main()
print('BUILD', result)
