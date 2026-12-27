"""(Blender) Modelos detallados con estética cozy/diorama para los 9 edificios del juego.

Importado por `build_pieces.py`. Todas las formas se construyen en coordenadas del JUEGO
(x, y arriba, z; N = -Z, E = +X, frente = +Z) con base en y = 0 y centradas en X/Z,
respetando las huellas de colisión de `src/data/city-pieces.ts` y presupuesto ≤ 5 000 tris.
"""
import math

import bmesh
from mathutils import Matrix, Vector


# --- Primitivas geométricas compartidas (coordenadas del juego) ---------------------------------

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
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def rect(x0: float, z0: float, x1: float, z1: float) -> list:
    return [(x1, z0), (x1, z1), (x0, z1), (x0, z0)]


def rect_xy(x0: float, y0: float, x1: float, y1: float) -> list:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def round_rect(x0: float, z0: float, x1: float, z1: float, r: float, n: int = 2,
               corners: tuple = (True, True, True, True)) -> list:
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
    area = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1]
               for i in range(len(poly)))
    if area > 0:
        poly = poly[::-1]
        n = len(flags)
        flags = [flags[(n - 2 - k) % n] for k in range(n)]
    return poly, flags


def _inset(poly: list, d: list) -> list:
    n = len(poly)
    out = []
    for i in range(n):
        p_prev, p, p_next = poly[i - 1], poly[i], poly[(i + 1) % n]
        lines = []
        for a, b, dist in ((p_prev, p, d[i - 1]), (p, p_next, d[i])):
            ex, ez = b[0] - a[0], b[1] - a[1]
            ln = math.hypot(ex, ez) or 1.0
            nx, nz = ez / ln, -ex / ln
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


def prism(poly: list, y0: float, h: float, color: str, chamfer: float = 0.03, flags=True,
          side_color: str | None = None, top: bool = True, bottom: bool = False) -> list:
    flags = [flags] * len(poly) if isinstance(flags, bool) else list(flags)
    poly, flags = _orient(list(poly), flags)
    b = min(chamfer, h * 0.45) if any(flags) else 0.0
    inner = _inset(poly, [b if f else 0.0 for f in flags]) if b else poly
    yt, yc = y0 + h, y0 + h - b
    side_color = side_color or color
    faces = []
    if top:
        faces.append(([(x, yt, z) for x, z in inner], color, False))
    if bottom:
        faces.append(([(x, y0, z) for x, z in reversed(poly)], side_color, False))
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        (xi, zi), (xj, zj) = poly[i], poly[j]
        if b:
            (ix, iz), (jx, jz) = inner[i], inner[j]
            faces.append(([(ix, yt, iz), (xi, yc, zi), (xj, yc, zj), (jx, yt, jz)], color, False))
        faces.append(([(xi, yc, zi), (xi, y0, zi), (xj, y0, zj), (xj, yc, zj)], side_color, False))
    return faces


def box(cx: float, y0: float, cz: float, w: float, h: float, d: float, color: str,
        chamfer: float = 0.025, r: float = 0.0, bottom: bool = False) -> list:
    poly = (round_rect(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, r, 2)
            if r > 0 else rect(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2))
    return prism(poly, y0, h, color, chamfer, chamfer > 0, bottom=bottom)


def facing_front(shape: list) -> list:
    return transform(shape, rot_x(90))


def front_prism(poly_xy: list, depth: float, color: str, chamfer: float = 0.02, flags=True) -> list:
    return facing_front(prism([(x, -y) for x, y in poly_xy], 0.0, depth, color, chamfer, flags))


def frustum(r0: float, r1: float, y0: float, h: float, color: str, segs: int = 10, smooth: bool = True,
            cap: bool = True, bottom: bool = False, start: float = 0.0) -> list:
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
    if bottom and r0 > 0:
        faces.append(([(c * r0, y0, s * r0) for c, s in reversed(ring)], color, False))
    return faces


def dome(cx: float, y0: float, cz: float, r: float, h: float, color: str,
         segs: int = 12, rings: int = 4) -> list:
    """Cúpula semiesférica (base en y0, altura h)."""
    faces = []
    for ri in range(rings):
        a0 = (math.pi / 2) * (ri / rings)
        a1 = (math.pi / 2) * ((ri + 1) / rings)
        r0, y_a = r * math.cos(a0), y0 + h * math.sin(a0)
        r1, y_b = r * math.cos(a1), y0 + h * math.sin(a1)
        for i in range(segs):
            t0 = 2 * math.pi * i / segs
            t1 = 2 * math.pi * ((i + 1) % segs) / segs
            c0, s0 = math.cos(t0), math.sin(t0)
            c1, s1 = math.cos(t1), math.sin(t1)
            if ri == rings - 1:
                faces.append(([(cx, y0 + h, cz), (cx + c1 * r0, y_a, cz + s1 * r0),
                               (cx + c0 * r0, y_a, cz + s0 * r0)], color, True))
            else:
                faces.append(([(cx + c0 * r1, y_b, cz + s0 * r1), (cx + c1 * r1, y_b, cz + s1 * r1),
                               (cx + c1 * r0, y_a, cz + s1 * r0), (cx + c0 * r0, y_a, cz + s0 * r0)], color, True))
    return faces


def blob(cx: float, cy: float, cz: float, r: float, color: str, squash: float = 0.88, subdiv: int = 1) -> list:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    m = move(cx, cy, cz) @ Matrix.Diagonal((r, r * squash, r, 1))
    faces = []
    for f in bm.faces:
        pts = [tuple(m @ Vector((v.co.x, v.co.z, -v.co.y))) for v in f.verts]
        faces.append((pts, color, True))
    bm.free()
    return faces


def arch_profile(w: float, y0: float, straight: float, n: int = 6) -> list:
    r = w / 2
    pts = [(-r, y0), (r, y0)]
    pts += [(r * math.cos(math.radians(180 * i / n)), y0 + straight + r * math.sin(math.radians(180 * i / n)))
            for i in range(n + 1)]
    return pts


def circle_xy(cx: float, cy: float, r: float, n: int = 10) -> list:
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def cozy_window(depth_z: float, yc: float = 1.0, w: float = 0.62, h: float = 0.62,
                glass: str = 'windowGlass', frame: str = 'windowFrame',
                shutters: str | None = 'shutterMint', flowerbox: bool = True,
                box_color: str = 'lampPost') -> list:
    """Ventana cozy con marco grueso, parteluces, postigos opcionales y jardinera con flores (+Z)."""
    t = 0.065
    shapes = [
        transform(front_prism(rect_xy(-w / 2, yc - h / 2, w / 2, yc + h / 2), 0.025, glass, 0.0, False),
                  move(0, 0, depth_z)),
    ]
    bars = [
        rect_xy(-w / 2 - t, yc + h / 2, w / 2 + t, yc + h / 2 + t),
        rect_xy(-w / 2 - t, yc - h / 2 - t, w / 2 + t, yc - h / 2),
        rect_xy(-w / 2 - t, yc - h / 2, -w / 2, yc + h / 2),
        rect_xy(w / 2, yc - h / 2, w / 2 + t, yc + h / 2),
    ]
    for b in bars:
        shapes.append(transform(front_prism(b, 0.055, frame, 0.014), move(0, 0, depth_z)))
    # Parteluces
    shapes.append(transform(front_prism(rect_xy(-0.024, yc - h / 2, 0.024, yc + h / 2), 0.042, frame, 0.0, False),
                            move(0, 0, depth_z)))
    shapes.append(transform(front_prism(rect_xy(-w / 2, yc - 0.024, w / 2, yc + 0.024), 0.042, frame, 0.0, False),
                            move(0, 0, depth_z)))
    # Postigos laterales
    if shutters:
        sw = 0.21
        for side in (-1, 1):
            x0 = side * (w / 2 + t + 0.015)
            x1 = x0 + side * sw
            xa, xb = sorted((x0, x1))
            shapes.append(transform(front_prism(rect_xy(xa, yc - h / 2 - 0.02, xb, yc + h / 2 + 0.02),
                                                0.045, shutters, 0.012), move(0, 0, depth_z)))
    # Jardinera o alféizar
    box_y = yc - h / 2 - t
    if flowerbox:
        shapes.append(transform(front_prism(rect_xy(-w / 2 - 0.1, box_y - 0.19, w / 2 + 0.1, box_y + 0.01),
                                            0.21, box_color, 0.025), move(0, 0, depth_z)))
        shapes.append(transform(box(0, box_y - 0.02, 0.11, w + 0.14, 0.07, 0.14, 'bushGreen', 0.02),
                                move(0, 0, depth_z)))
        for i, fx in enumerate((-0.24, -0.08, 0.08, 0.24)):
            col = ('flower', 'flowerPink', 'foliageCoral', 'flower')[i]
            shapes.append(transform(blob(fx, box_y + 0.08, 0.12, 0.062, col, 0.85, 1), move(0, 0, depth_z)))
    else:
        shapes.append(transform(front_prism(rect_xy(-w / 2 - t - 0.04, box_y - 0.06, w / 2 + t + 0.04, box_y),
                                            0.09, frame, 0.018), move(0, 0, depth_z)))
    return shapes


def round_window(depth_z: float, yc: float, r: float = 0.24, glass: str = 'windowWarm',
                 frame: str = 'windowFrame') -> list:
    """Ventana circular de buhardilla con marco y cruz."""
    shapes = [
        transform(front_prism(circle_xy(0, yc, r + 0.055, 12), 0.05, frame, 0.015), move(0, 0, depth_z)),
        transform(front_prism(circle_xy(0, yc, r, 12), 0.062, glass, 0.0, False), move(0, 0, depth_z)),
        transform(front_prism(rect_xy(-0.022, yc - r, 0.022, yc + r), 0.072, frame, 0.0, False), move(0, 0, depth_z)),
        transform(front_prism(rect_xy(-r, yc - 0.022, r, yc + 0.022), 0.072, frame, 0.0, False), move(0, 0, depth_z)),
    ]
    return shapes


# --- 1. house_small (Casa del poblado — 4×4 m, eave 1.4, peak 2.8, alto ≤ 3.28 m) ---------------

def build_house_small() -> tuple[list, list]:
    eave, peak, wall = 1.4, 2.8, 2.0
    slope = math.degrees(math.atan2(peak - eave, wall))

    # Paredes con tint (huella exacta 4 × 4 para colisiones y validador)
    profile = [(-wall, 0.12), (wall, 0.12), (wall, eave), (0.0, peak), (-wall, eave)]
    flags = [False, True, True, True, True]
    half = facing_front(prism([(x, -y) for x, y in profile], 0.0, wall, 'white', 0.06, flags))
    walls = [half, transform(half, rot_y(180))]

    rest = []
    # Zócalo de piedra redondeado + reborde superior crema
    rest.append(prism(round_rect(-2.12, -2.12, 2.12, 2.12, 0.1, 2), 0.0, 0.15, 'stoneBase', 0.025))
    rest.append(prism(round_rect(-2.07, -2.07, 2.07, 2.07, 0.08, 2), 0.13, 0.05, 'trim', 0.015))
    # Pilastras esquineras crema
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * 1.97, 0.15, sz * 1.97, 0.16, eave - 0.13, 0.16, 'trim', 0.02))

    # Tejado a dos aguas (misma pendiente que HOUSE_ROOF para caminar encima)
    run = math.hypot(wall, peak - eave)
    length = run + 0.35
    board = prism(rect(0.0, -2.26, length, 2.26), 0.0, 0.16, 'roof', 0.04)
    soffit = prism(rect(0.0, -2.14, length - 0.06, 2.14), 0.0, 0.075, 'trim', 0.02)
    # 3 listones sutiles de tejas por faldón
    ribs = [prism(rect(t, -2.24, t + 0.09, 2.24), 0.155, 0.03, 'roofDark', 0.01) for t in (0.55, 1.35, 2.15)]
    for spin in (0, 180):
        m_roof = rot_y(spin) @ move(0, peak, 0) @ rot_z(-slope)
        rest.append(transform(board, m_roof))
        rest.append(transform(soffit, rot_y(spin) @ move(0, peak - 0.072 / math.cos(math.radians(slope)), 0)
                              @ rot_z(-slope)))
        for rb in ribs:
            rest.append(transform(rb, m_roof))
    # Cumbrera gruesa con tejas oscuras y remates redondeados
    ridge = frustum(0.11, 0.11, -2.3, 4.6, 'roofDark', 8, True, True, True, 22.5)
    rest.append(transform(ridge, move(0, peak + 0.16, 0) @ rot_x(90)))
    for rz in (-2.26, 2.26):
        rest.append(blob(0, peak + 0.17, rz, 0.125, 'roofDark', 1.0, 1))

    # Chimenea acogedora en el faldón derecho-trasero (altura máx ~3.22 ≤ 3.30)
    rest.append(box(1.05, 1.85, -0.95, 0.52, 1.18, 0.52, 'brickSoft', 0.025, 0.05))
    rest.append(box(1.05, 3.0, -0.95, 0.62, 0.12, 0.62, 'brickDark', 0.025, 0.05))
    rest.append(box(1.05, 3.12, -0.95, 0.44, 0.1, 0.44, 'stoneDark', 0.02, 0.04))

    # Puerta principal en arco (+Z) con marco, paneles, ventanita redonda, pomo dorado y escalones
    rest.append(transform(front_prism(arch_profile(1.06, 0.18, 0.96), 0.05, 'trim', 0.018), move(0, 0, wall)))
    rest.append(transform(front_prism(arch_profile(0.82, 0.18, 0.96), 0.08, 'houseDoor', 0.02), move(0, 0, wall)))
    rest.append(transform(front_prism(rect_xy(-0.26, 0.3, 0.26, 0.72), 0.095, 'shutterBlue', 0.012),
                          move(0, 0, wall)))
    rest.append(transform(front_prism(circle_xy(0, 1.08, 0.16, 10), 0.095, 'windowFrame', 0.01), move(0, 0, wall)))
    rest.append(transform(front_prism(circle_xy(0, 1.08, 0.115, 10), 0.105, 'windowWarm', 0.0, False),
                          move(0, 0, wall)))
    rest.append(transform(blob(0.26, 0.76, wall + 0.11, 0.042, 'brassGold', 1.0, 1), Matrix.Identity(4)))
    # Escalones redondeados
    rest.append(prism(round_rect(-0.68, wall - 0.04, 0.68, wall + 0.46, 0.08, 2), 0.0, 0.14, 'stoneBase', 0.025))
    rest.append(prism(round_rect(-0.56, wall - 0.04, 0.56, wall + 0.24, 0.06, 2), 0.12, 0.12, 'trim', 0.02))
    # Tejadillo / porche sobre la puerta con ménsulas y farolito cálido
    porch = prism(round_rect(-0.66, 0.0, 0.66, 0.48, 0.04, 2), 0.0, 0.08, 'roofDark', 0.02)
    rest.append(transform(porch, move(0, 1.62, wall - 0.02) @ rot_x(16)))
    for sx in (-0.52, 0.52):
        rest.append(box(sx, 1.38, wall + 0.16, 0.08, 0.22, 0.28, 'woodDark', 0.015))
    # Farolito al costado derecho de la puerta
    rest.append(box(0.62, 1.18, wall + 0.07, 0.09, 0.15, 0.09, 'windowWarm', 0.01))
    rest.append(box(0.62, 1.32, wall + 0.07, 0.13, 0.04, 0.13, 'metalDark', 0.01))

    # Ventana circular en el frontón delantero y trasero
    rest += round_window(wall, 2.12, 0.21, 'windowWarm', 'windowFrame')
    rest += [transform(s, rot_y(180)) for s in round_window(wall, 2.12, 0.21, 'windowGlass', 'windowFrame')]

    # Ventanas delanteras (con postigos y jardineras), laterales (2 por lado) y traseras (fuera de |x| < 0.5)
    for x in (-1.3, 1.3):
        rest += [transform(s, move(x, 0, 0)) for s in cozy_window(wall, 0.92, 0.54, 0.56, 'windowWarm',
                                                                   shutters='shutterMint', flowerbox=True)]
    for spin in (90, -90):
        for ox in (-0.88, 0.88):
            rest += [transform(s, rot_y(spin) @ move(ox, 0, 0))
                     for s in cozy_window(wall, 0.92, 0.54, 0.54, 'windowGlass',
                                          shutters='shutterMint', flowerbox=True)]
    for x in (-1.12, 1.12):
        rest += [transform(s, rot_y(180) @ move(x, 0, 0))
                 for s in cozy_window(wall, 0.92, 0.54, 0.54, 'windowGlass',
                                      shutters='shutterMint', flowerbox=False)]

    # Arbustos bajitos en las esquinas frontales
    for sx in (-1.85, 1.85):
        rest.append(blob(sx, 0.26, wall + 0.12, 0.22, 'bushGreen', 0.8, 1))
        rest.append(blob(sx - math.copysign(0.14, sx), 0.22, wall + 0.18, 0.15, 'bushLight', 0.85, 1))

    return walls, rest


# --- 2. farm_barn (Granero rojo con techo mansarda/gambrel y cúpula — 4.6×4.2 m) ----------------

def build_farm_barn() -> list:
    hw, hd = 2.28, 2.08
    # Perfil gambrel (techo clásico de granero en 2 quiebres)
    y_eave, y_knee, y_peak = 2.05, 3.18, 3.82
    x_knee = 1.48
    profile = [(-hw, 0.18), (hw, 0.18), (hw, y_eave), (x_knee, y_knee), (0.0, y_peak),
               (-x_knee, y_knee), (-hw, y_eave)]
    half = facing_front(prism([(x, -y) for x, y in profile], 0.0, hd, 'barnRed', 0.05,
                              [False, True, True, True, True, True, True]))
    shapes = [half, transform(half, rot_y(180))]

    # Zócalo de piedra
    shapes.append(prism(round_rect(-hw - 0.12, -hd - 0.12, hw + 0.12, hd + 0.12, 0.1, 2),
                        0.0, 0.22, 'stoneBase', 0.03))
    shapes.append(prism(round_rect(-hw - 0.06, -hd - 0.06, hw + 0.06, hd + 0.06, 0.08, 2),
                        0.19, 0.05, 'stoneDark', 0.015))
    # Esquineros crema y listones verticales sutiles en costados
    for sx in (-1, 1):
        for sz in (-1, 1):
            shapes.append(box(sx * (hw - 0.03), 0.22, sz * (hd - 0.03), 0.18, y_eave - 0.18, 0.18, 'trim', 0.02))
        for lz in (-1.2, -0.4, 0.4, 1.2):
            shapes.append(box(sx * (hw + 0.015), 0.24, lz, 0.04, y_eave - 0.24, 0.06, 'barnRoof', 0.008))

    # Faldones del techo gambrel (tramo bajo empinado + tramo alto suave)
    roof_d = hd + 0.28
    for sx in (-1, 1):
        # Tramo superior: (0, y_peak) → (sx * x_knee, y_knee)
        dx1, dy1 = x_knee, y_peak - y_knee
        len1 = math.hypot(dx1, dy1) + 0.08
        ang1 = math.degrees(math.atan2(dy1, dx1))
        b1 = prism(rect(0.0, -roof_d, len1, roof_d), 0.0, 0.15, 'barnRoof', 0.035)
        t1 = prism(rect(0.0, -roof_d + 0.08, len1 - 0.04, roof_d - 0.08), 0.0, 0.06, 'trim', 0.015)
        spin = 0 if sx > 0 else 180
        shapes.append(transform(b1, rot_y(spin) @ move(0, y_peak, 0) @ rot_z(-ang1)))
        shapes.append(transform(t1, rot_y(spin) @ move(0, y_peak - 0.06, 0) @ rot_z(-ang1)))

        # Tramo inferior: (sx * x_knee, y_knee) → (sx * hw, y_eave) + alero
        dx2, dy2 = hw - x_knee, y_knee - y_eave
        len2 = math.hypot(dx2, dy2) + 0.28
        ang2 = math.degrees(math.atan2(dy2, dx2))
        b2 = prism(rect(0.0, -roof_d, len2, roof_d), 0.0, 0.15, 'barnRoof', 0.035)
        t2 = prism(rect(0.0, -roof_d + 0.08, len2 - 0.05, roof_d - 0.08), 0.0, 0.06, 'trim', 0.015)
        shapes.append(transform(b2, rot_y(spin) @ move(x_knee, y_knee, 0) @ rot_z(-ang2)))
        shapes.append(transform(t2, rot_y(spin) @ move(x_knee, y_knee - 0.06, 0) @ rot_z(-ang2)))

    # Cumbrera
    ridge = frustum(0.1, 0.1, -roof_d - 0.04, 2 * roof_d + 0.08, 'roofDark', 8, True, True, True, 22.5)
    shapes.append(transform(ridge, move(0, y_peak + 0.15, 0) @ rot_x(90)))

    # Cúpula / ventilador clásico sobre el techo
    shapes.append(box(0, y_peak + 0.02, 0, 0.86, 0.56, 0.86, 'trim', 0.025, 0.05))
    for spin in (0, 90, 180, 270):
        for ly in (y_peak + 0.2, y_peak + 0.34, y_peak + 0.46):
            shapes.append(transform(box(0, ly, 0.43, 0.54, 0.05, 0.05, 'woodDark', 0.008), rot_y(spin)))
    cupola_roof = frustum(0.72, 0.04, y_peak + 0.56, 0.46, 'barnRoof', 4, False, True, False, 45)
    shapes.append(cupola_roof)
    shapes.append(frustum(0.035, 0.02, y_peak + 1.0, 0.22, 'brassGold', 6, True, True))
    shapes.append(blob(0, y_peak + 1.24, 0, 0.06, 'brassGold', 1.0, 1))

    # Puerta doble del granero (+Z) con marco crema y aspas en X
    dw, dh = 1.92, 1.78
    shapes.append(transform(front_prism(rect_xy(-dw / 2 - 0.1, 0.18, dw / 2 + 0.1, 0.18 + dh + 0.1),
                                        0.06, 'trim', 0.018), move(0, 0, hd)))
    shapes.append(transform(front_prism(rect_xy(-dw / 2, 0.18, dw / 2, 0.18 + dh),
                                        0.08, 'barnRed', 0.012), move(0, 0, hd)))
    # Divisor central, travesaño horizontal y 2 cruces en X en cada hoja
    shapes.append(transform(front_prism(rect_xy(-0.055, 0.18, 0.055, 0.18 + dh), 0.105, 'trim', 0.01),
                            move(0, 0, hd)))
    shapes.append(transform(front_prism(rect_xy(-dw / 2, 0.18 + dh * 0.48, dw / 2, 0.18 + dh * 0.54),
                                        0.105, 'trim', 0.01), move(0, 0, hd)))
    for side in (-1, 1):
        cx_leaf = side * (dw / 4)
        for ang in (34, -34):
            bar = box(0, 0, 0, 0.075, 0.86, 0.045, 'trim', 0.01)
            shapes.append(transform(bar, move(cx_leaf, 0.18 + dh * 0.5, hd + 0.085) @ rot_z(ang)))
        # Bisagras de hierro
        for hy in (0.48, 1.56):
            shapes.append(box(side * (dw / 2 - 0.12), hy, hd + 0.095, 0.22, 0.07, 0.04, 'metalDark', 0.008))
    # Rampa/umbral de entrada
    shapes.append(prism(round_rect(-1.12, hd - 0.04, 1.12, hd + 0.34, 0.06, 2), 0.0, 0.18, 'stoneBase', 0.025))

    # Ventana del pajar + viga con polea bajo el vértice del frontón
    shapes.append(transform(front_prism(rect_xy(-0.48, 2.26, 0.48, 3.06), 0.06, 'trim', 0.015), move(0, 0, hd)))
    shapes.append(transform(front_prism(rect_xy(-0.38, 2.34, 0.38, 2.98), 0.08, 'woodDark', 0.01), move(0, 0, hd)))
    for ang in (42, -42):
        shapes.append(transform(box(0, 0, 0, 0.055, 0.58, 0.04, 'trim', 0.008),
                                move(0, 2.66, hd + 0.085) @ rot_z(ang)))
    # Viga sobresaliente de la polea
    shapes.append(box(0, 3.36, hd + 0.28, 0.14, 0.14, 0.78, 'woodDark', 0.02))
    shapes.append(transform(frustum(0.11, 0.11, -0.04, 0.08, 'metalDark', 10, True, True, True),
                            move(0, 3.22, hd + 0.56) @ rot_z(90)))

    # Ventanas laterales (2 por costado) y traseras
    for spin in (90, -90):
        for ox in (-0.95, 0.95):
            shapes += [transform(s, rot_y(spin) @ move(ox, 0, 0))
                       for s in cozy_window(hw, 1.15, 0.56, 0.56, 'windowWarm', 'trim',
                                            shutters=None, flowerbox=False)]
    shapes += [transform(s, rot_y(180)) for s in round_window(hd, 2.75, 0.28, 'windowWarm', 'trim')]
    for x in (-1.1, 1.1):
        shapes += [transform(s, rot_y(180) @ move(x, 0, 0))
                   for s in cozy_window(hd, 1.15, 0.56, 0.56, 'windowGlass', 'trim',
                                        shutters=None, flowerbox=False)]

    # Fardos de heno acogedores junto a la esquina derecha
    shapes.append(box(hw + 0.24, 0.0, 0.85, 0.44, 0.36, 0.68, 'hay', 0.03, 0.06))
    shapes.append(box(hw + 0.22, 0.35, 0.78, 0.38, 0.32, 0.58, 'wheat', 0.03, 0.05))
    return shapes


# --- 3. farm_cottage (Casita rural acogedora con porche y leñera — 3.2×3.2 m) -------------------

def build_farm_cottage() -> tuple[list, list]:
    wall = 1.6
    eave, peak = 1.68, 2.95
    slope = math.degrees(math.atan2(peak - eave, wall))

    profile = [(-wall, 0.16), (wall, 0.16), (wall, eave), (0.0, peak), (-wall, eave)]
    half = facing_front(prism([(x, -y) for x, y in profile], 0.0, wall, 'white', 0.06,
                              [False, True, True, True, True]))
    walls = [half, transform(half, rot_y(180))]

    rest = []
    # Base de piedra rústica y esquineros de madera cálida
    rest.append(prism(round_rect(-1.72, -1.72, 1.72, 1.72, 0.1, 2), 0.0, 0.2, 'stoneBase', 0.03))
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * 1.57, 0.18, sz * 1.57, 0.16, eave - 0.16, 0.16, 'woodLight', 0.02))

    # Techo empinado con tejas acentuadas y cumbrera
    run = math.hypot(wall, peak - eave)
    length = run + 0.34
    board = prism(rect(0.0, -1.88, length, 1.88), 0.0, 0.15, 'roof', 0.038)
    soffit = prism(rect(0.0, -1.78, length - 0.05, 1.78), 0.0, 0.065, 'woodLight', 0.018)
    ribs = [prism(rect(t, -1.86, t + 0.08, 1.86), 0.145, 0.028, 'roofDark', 0.01) for t in (0.55, 1.25, 1.95)]
    for spin in (0, 180):
        m_roof = rot_y(spin) @ move(0, peak, 0) @ rot_z(-slope)
        rest.append(transform(board, m_roof))
        rest.append(transform(soffit, rot_y(spin) @ move(0, peak - 0.065 / math.cos(math.radians(slope)), 0)
                              @ rot_z(-slope)))
        for rb in ribs:
            rest.append(transform(rb, m_roof))
    ridge = frustum(0.095, 0.095, -1.92, 3.84, 'roofDark', 8, True, True, True, 22.5)
    rest.append(transform(ridge, move(0, peak + 0.15, 0) @ rot_x(90)))

    # Chimenea de piedra en el costado derecho
    rest.append(box(1.15, 1.75, -0.65, 0.48, 1.45, 0.48, 'stoneBase', 0.025, 0.05))
    rest.append(box(1.15, 3.16, -0.65, 0.58, 0.12, 0.58, 'stoneDark', 0.025, 0.05))

    # Puerta rural de madera con porche de postes (+Z)
    px = -0.35
    rest.append(transform(front_prism(arch_profile(0.92, 0.2, 0.88), 0.045, 'trim', 0.015), move(px, 0, wall)))
    rest.append(transform(front_prism(arch_profile(0.72, 0.2, 0.88), 0.075, 'woodDark', 0.018), move(px, 0, wall)))
    rest.append(transform(blob(px + 0.22, 0.76, wall + 0.095, 0.036, 'brassGold', 1.0, 1), Matrix.Identity(4)))
    # Escalón de piedra + techo de porche + 2 postes de madera
    rest.append(prism(round_rect(px - 0.62, wall - 0.04, px + 0.62, wall + 0.56, 0.07, 2),
                      0.0, 0.18, 'stoneBase', 0.025))
    for post_x in (px - 0.5, px + 0.5):
        rest.append(box(post_x, 0.18, wall + 0.44, 0.1, 1.16, 0.1, 'woodDark', 0.015))
    canopy = prism(round_rect(px - 0.66, 0.0, px + 0.66, 0.64, 0.04, 2), 0.0, 0.08, 'roofDark', 0.02)
    rest.append(transform(canopy, move(0, 1.56, wall - 0.02) @ rot_x(18)))

    # Ventanas acogedoras (frente derecho, buhardilla, costados y trasera)
    rest += [transform(s, move(0.78, 0, 0))
             for s in cozy_window(wall, 0.96, 0.52, 0.54, 'windowWarm', 'windowFrame',
                                  shutters='shutterMint', flowerbox=True, box_color='woodLight')]
    rest += round_window(wall, 2.25, 0.2, 'windowWarm', 'windowFrame')
    for spin in (90, -90, 180):
        rest += [transform(s, rot_y(spin))
                 for s in cozy_window(wall, 0.98, 0.54, 0.54, 'windowGlass', 'windowFrame',
                                      shutters='shutterMint', flowerbox=(spin != 180), box_color='woodLight')]

    # Leñera con troncos apilados en el costado izquierdo (-X)
    rest.append(box(-wall - 0.2, 0.0, -0.78, 0.36, 0.08, 0.72, 'woodDark', 0.01))
    for rz in (-0.98, -0.78, -0.58):
        for ly in (0.14, 0.28):
            log = frustum(0.068, 0.068, -0.17, 0.34, 'trunk' if (ly > 0.2) else 'woodLight', 6, True, True, True)
            rest.append(transform(log, move(-wall - 0.2, ly, rz) @ rot_z(90)))
    lean = prism(rect(-0.24, -0.42, 0.24, 0.42), 0.0, 0.06, 'roofDark', 0.015)
    rest.append(transform(lean, move(-wall - 0.22, 0.56, -0.78) @ rot_z(22)))

    return walls, rest


# --- 4. farm_windmill (Molino de piedra con balcón de madera y cúpula — hub en (0, 4.12, 1.28)) -

def build_farm_windmill() -> list:
    shapes = []
    # Base de piedra octogonal/dodecagonal gruesa
    shapes.append(frustum(1.5, 1.42, 0.0, 0.45, 'stoneDark', 12, True, True))
    shapes.append(frustum(1.44, 1.38, 0.45, 0.14, 'stoneBase', 12, True, True))
    # Torre de piedra cónica suave
    shapes.append(frustum(1.36, 0.94, 0.55, 4.05, 'windmillStone', 12, True, True))
    # Anillos decorativos de piedra y madera
    shapes.append(frustum(1.22, 1.2, 2.05, 0.12, 'stoneBase', 12, True, True))
    shapes.append(frustum(1.02, 1.0, 4.42, 0.18, 'trim', 12, True, True))

    # Galería / balcón de madera rodeando el molino a media altura (y = 2.55)
    bal_y = 2.55
    shapes.append(frustum(1.48, 1.5, bal_y, 0.12, 'woodLight', 12, True, True, True))
    for i in range(12):
        ang = math.radians(i * 30)
        px, pz = math.cos(ang) * 1.42, math.sin(ang) * 1.42
        shapes.append(box(px, bal_y + 0.1, pz, 0.075, 0.48, 0.075, 'woodDark', 0.01))
        # Ménsulas debajo del balcón cada 60°
        if i % 2 == 0:
            corbel = box(0, 0, 0, 0.1, 0.26, 0.36, 'woodDark', 0.015)
            shapes.append(transform(corbel, rot_y(-i * 30 + 90) @ move(0, bal_y - 0.18, 1.25)))
    # Baranda superior del balcón (segmentos rectos en anillo)
    for i in range(12):
        a0, a1 = math.radians(i * 30), math.radians((i + 1) * 30)
        mx, mz = (math.cos(a0) + math.cos(a1)) * 0.71, (math.sin(a0) + math.sin(a1)) * 0.71
        seg = box(0, 0, 0, 0.76, 0.07, 0.07, 'woodDark', 0.012)
        shapes.append(transform(seg, move(mx, bal_y + 0.54, mz) @ rot_y(-i * 30 - 15 + 90)))

    # Techo cónico de terracota con faldón, anillos de tejas y veleta dorada
    shapes.append(frustum(1.26, 0.08, 4.58, 1.2, 'roof', 12, True, True, True))
    shapes.append(frustum(1.28, 1.24, 4.56, 0.08, 'roofDark', 12, True, False))
    shapes.append(frustum(0.86, 0.82, 4.98, 0.06, 'roofDark', 12, True, False))
    shapes.append(frustum(0.05, 0.025, 5.74, 0.28, 'brassGold', 8, True, True))
    shapes.append(blob(0, 6.02, 0, 0.075, 'brassGold', 1.0, 1))

    # Caja y cuello del eje donde encajan las aspas animadas en WorldProps (y = 4.12, z = 1.28)
    shapes.append(box(0, 3.92, 0.96, 0.42, 0.4, 0.5, 'woodDark', 0.03, 0.04))
    axle = frustum(0.16, 0.14, 0.0, 0.28, 'metalDark', 10, True, True)
    shapes.append(transform(axle, move(0, 4.12, 1.02) @ rot_x(90)))

    # Puerta en arco en la base (+Z) con escalones
    shapes.append(transform(front_prism(arch_profile(0.96, 0.16, 0.86), 0.18, 'trim', 0.02), move(0, 0, 1.26)))
    shapes.append(transform(front_prism(arch_profile(0.76, 0.16, 0.86), 0.21, 'woodDark', 0.02), move(0, 0, 1.26)))
    shapes.append(transform(blob(0.22, 0.72, 1.48, 0.035, 'brassGold', 1.0, 1), Matrix.Identity(4)))
    shapes.append(prism(round_rect(-0.56, 1.32, 0.56, 1.72, 0.08, 2), 0.0, 0.16, 'stoneBase', 0.025))

    # Ventanas cálidas repartidas alrededor de la torre
    for spin, wy, rad in ((90, 1.55, 1.22), (-90, 1.55, 1.22), (0, 3.05, 1.08), (180, 3.05, 1.08)):
        shapes += [transform(s, rot_y(spin))
                   for s in cozy_window(rad, wy, 0.42, 0.48, 'windowWarm', 'trim',
                                        shutters=None, flowerbox=(wy < 2.0), box_color='woodLight')]
    return shapes


# --- 5. ind_factory (Fábrica estilo maqueta con techo diente de sierra y chimenea — 4.8×4.6 m) --

def build_ind_factory() -> tuple[list, list]:
    hw, hd, wh = 2.4, 2.3, 3.2
    walls = [prism(round_rect(-hw, -hd, hw, hd, 0.1, 2), 0.24, wh - 0.24, 'white', 0.05)]

    rest = []
    # Base de hormigón gruesa y pilastras
    rest.append(prism(round_rect(-hw - 0.1, -hd - 0.1, hw + 0.1, hd + 0.1, 0.1, 2),
                      0.0, 0.26, 'stoneDark', 0.03))
    rest.append(prism(round_rect(-hw - 0.04, -hd - 0.04, hw + 0.04, hd + 0.04, 0.08, 2),
                      wh - 0.14, 0.18, 'indSteel', 0.025))
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * (hw - 0.04), 0.24, sz * (hd - 0.04), 0.22, wh - 0.24, 0.22, 'indConcrete', 0.02))

    # Techo diente de sierra (3 naves con tragaluces celestes orientados al frente +Z)
    for zc in (-1.45, 0.0, 1.45):
        # Cuña directa en coordenadas del juego: sube hacia +Z de y = wh a wh + 0.96
        x0, x1 = -hw - 0.04, hw + 0.04
        z0, z1 = zc - 0.68, zc + 0.68
        y0, y1 = wh, wh + 0.96
        wedge = [
            # Cara inclinada mirando arriba y -Z (normal hacia afuera)
            ([(x0, y1, z1), (x1, y1, z1), (x1, y0, z0), (x0, y0, z0)], 'indSteel', False),
            # Cara vertical frontal mirando +Z (normal hacia afuera)
            ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], 'metalDark', False),
            # Tapa derecha (+X)
            ([(x1, y1, z1), (x1, y0, z1), (x1, y0, z0)], 'indSteel', False),
            # Tapa izquierda (-X)
            ([(x0, y1, z1), (x0, y0, z0), (x0, y0, z1)], 'indSteel', False),
        ]
        rest.append(wedge)
        # Tragaluz de vidrio en la cara vertical (+Z de cada diente)
        rest.append(box(0, wh + 0.16, z1 + 0.025, 4.2, 0.64, 0.05, 'windowGlass', 0.01))
        for mx in (-1.4, 0.0, 1.4):
            rest.append(box(mx, wh + 0.14, z1 + 0.04, 0.08, 0.68, 0.05, 'metalDark', 0.01))

    # Portón de carga metálico corrugado (+Z) con marquesina amarilla de seguridad y rampa
    gx = 0.55
    rest.append(box(gx, 0.22, hd + 0.03, 2.16, 2.24, 0.08, 'metalDark', 0.02))
    rest.append(box(gx, 0.24, hd + 0.06, 1.94, 2.08, 0.06, 'metalLight', 0.01))
    for ly in (0.55, 0.9, 1.25, 1.6, 1.95):
        rest.append(box(gx, ly, hd + 0.09, 1.9, 0.05, 0.03, 'indSteel', 0.008))
    # Marquesina amarilla de carga
    rest.append(box(gx, 2.48, hd + 0.28, 2.32, 0.14, 0.56, 'indAccent', 0.025, 0.04))
    for sx in (-0.98, 0.98):
        rest.append(box(gx + sx, 2.24, hd + 0.24, 0.08, 0.26, 0.4, 'metalDark', 0.01))
    rest.append(prism(round_rect(gx - 1.1, hd - 0.02, gx + 1.1, hd + 0.42, 0.06, 2),
                      0.0, 0.22, 'indConcrete', 0.025))

    # Ventana industrial grande en frente izquierdo y ventanas laterales
    rest += [transform(s, move(-1.35, 0, 0))
             for s in cozy_window(hd, 1.85, 1.05, 0.78, 'windowWarm', 'metalDark',
                                  shutters=None, flowerbox=False)]
    for spin in (90, -90):
        for ox in (-1.05, 1.05):
            rest += [transform(s, rot_y(spin) @ move(ox, 0, 0))
                     for s in cozy_window(hw, 1.85, 0.96, 0.72, 'windowGlass', 'metalDark',
                                          shutters=None, flowerbox=False)]

    # Chimenea alta de ladrillo con aros metálicos y remate
    cx, cz = -1.68, -1.52
    rest.append(box(cx, 0.0, cz, 1.1, 1.1, 1.1, 'brickDark', 0.03, 0.06))
    rest.append(transform(frustum(0.46, 0.31, 0.9, 5.75, 'indChimney', 10, True, True), move(cx, 0, cz)))
    for by, br in ((2.6, 0.42), (4.2, 0.37), (5.6, 0.33)):
        rest.append(transform(frustum(br + 0.035, br + 0.035, by, 0.12, 'metalDark', 10, True, True),
                              move(cx, 0, cz)))
    rest.append(transform(frustum(0.38, 0.4, 6.55, 0.22, 'brickDark', 10, True, True), move(cx, 0, cz)))
    rest.append(transform(frustum(0.24, 0.24, 6.72, 0.08, 'metalDark', 10, True, True), move(cx, 0, cz)))

    # Unidad de ventilación / HVAC en el costado derecho del techo
    rest.append(box(1.55, wh + 0.05, -0.5, 0.9, 0.56, 0.76, 'metalLight', 0.03, 0.05))
    rest.append(box(1.55, wh + 0.2, -0.1, 0.62, 0.3, 0.05, 'metalDark', 0.01))
    return walls, rest


# --- 6. ind_silo (Silos gemelos con pasarela, escalera y tanque frontal) ------------------------

def build_ind_silo() -> list:
    shapes = []
    # Dos silos cilíndricos en (-1.15, -0.65) y (1.15, -0.65)
    for sx in (-1.15, 1.15):
        shapes.append(transform(frustum(1.06, 1.02, 0.0, 0.35, 'stoneDark', 12, True, True), move(sx, 0, -0.65)))
        shapes.append(transform(frustum(0.95, 0.95, 0.35, 4.45, 'indSteel', 12, True, True), move(sx, 0, -0.65)))
        for ry in (1.2, 2.3, 3.4, 4.5):
            shapes.append(transform(frustum(0.99, 0.99, ry, 0.09, 'metalLight', 12, True, True), move(sx, 0, -0.65)))
        shapes.append(dome(sx, 4.8, -0.65, 0.95, 0.68, 'metalLight', 12, 4))
        # Escotilla superior
        shapes.append(transform(frustum(0.26, 0.22, 5.44, 0.16, 'metalDark', 8, True, True), move(sx, 0, -0.65)))

    # Pasarela amarilla elevada con barandas conectando los silos
    shapes.append(box(0, 4.55, -0.65, 2.55, 0.14, 0.62, 'indAccent', 0.02))
    for bz in (-0.93, -0.37):
        shapes.append(box(0, 5.18, bz, 2.48, 0.06, 0.05, 'metalDark', 0.01))
        for bx in (-1.1, -0.35, 0.35, 1.1):
            shapes.append(box(bx, 4.68, bz, 0.05, 0.52, 0.05, 'metalDark', 0.01))

    # Escalera vertical amarilla en el silo izquierdo
    lx, lz = -1.15, 0.33
    for ox in (-0.18, 0.18):
        shapes.append(box(lx + ox, 0.3, lz, 0.05, 4.35, 0.05, 'indAccent', 0.008))
    for ly in [0.6 + i * 0.45 for i in range(9)]:
        shapes.append(box(lx, ly, lz, 0.36, 0.04, 0.04, 'metalDark', 0.006))

    # Tanque horizontal presurizado frontal en z = 1.45
    tz = 1.45
    for cx in (-1.05, 1.05):
        shapes.append(box(cx, 0.0, tz, 0.34, 0.68, 1.1, 'stoneDark', 0.03, 0.04))
    cyl = frustum(0.62, 0.62, -1.4, 2.8, 'indAccent', 12, True, True, True)
    shapes.append(transform(cyl, move(0, 0.92, tz) @ rot_z(90)))
    # Tapas semiesféricas a cada lado del tanque
    shapes.append(transform(dome(0, 0, 0, 0.62, 0.34, 'indAccent', 12, 3), move(-1.4, 0.92, tz) @ rot_z(90)))
    shapes.append(transform(dome(0, 0, 0, 0.62, 0.34, 'indAccent', 12, 3), move(1.4, 0.92, tz) @ rot_z(-90)))
    # Aros de sujeción metálicos + domo de válvula + tubería hacia el silo derecho
    for bx in (-1.05, 0.0, 1.05):
        band = frustum(0.65, 0.65, -0.045, 0.09, 'metalDark', 12, True, True, True)
        shapes.append(transform(band, move(bx, 0.92, tz) @ rot_z(90)))
    shapes.append(transform(frustum(0.18, 0.16, 1.5, 0.22, 'metalLight', 8, True, True), move(0, 0, tz)))
    shapes.append(transform(frustum(0.16, 0.16, 1.72, 0.05, 'barnRed', 8, True, True), move(0, 0, tz)))
    # Tubería de conexión desde tanque hacia silo derecho
    shapes.append(transform(frustum(0.08, 0.08, 1.45, 0.95, 'metalDark', 8, True, True), move(0.95, 0, tz)))
    pipe_h = frustum(0.08, 0.08, 0.0, 1.55, 'metalDark', 8, True, True)
    shapes.append(transform(pipe_h, move(0.95, 2.35, tz) @ rot_x(-90)))
    return shapes


# --- 7. ind_yard (Contenedores corrugados de carga y cajas de madera — 4.2×2.5 m) ---------------

def _container(cx: float, y0: float, cz: float, w: float, h: float, d: float,
               body_col: str, trim_col: str = 'metalDark') -> list:
    shapes = [box(cx, y0, cz, w, h, d, body_col, 0.03)]
    # Costillas verticales corrugadas en frente y trasera
    n_ribs = max(4, int(w / 0.36))
    for i in range(n_ribs):
        rx = cx - w / 2 + 0.28 + i * ((w - 0.56) / max(1, n_ribs - 1))
        for sz in (-1, 1):
            shapes.append(box(rx, y0 + 0.1, cz + sz * (d / 2 + 0.015), 0.11, h - 0.2, 0.04, body_col, 0.008))
    # Esquineros reforzados
    for sx in (-1, 1):
        for sz in (-1, 1):
            shapes.append(box(cx + sx * (w / 2 - 0.06), y0, cz + sz * (d / 2 - 0.06),
                              0.16, h + 0.02, 0.16, trim_col, 0.015))
    # Barras de cierre en el extremo derecho (+X)
    for lz in (-0.32, 0.32):
        shapes.append(box(cx + w / 2 + 0.02, y0 + 0.12, cz + lz, 0.05, h - 0.24, 0.05, 'metalLight', 0.008))
    return shapes


def build_ind_yard() -> tuple[list, list]:
    # Contenedor inferior con tint para variedad de colores en el patio
    walls = _container(0.0, 0.08, -0.1, 4.18, 1.8, 1.84, 'white', 'white')

    rest = []
    # Losa base de hormigón
    rest.append(prism(round_rect(-2.28, -1.24, 2.28, 1.98, 0.08, 2), 0.0, 0.08, 'indConcrete', 0.02))
    # Marco de puertas / esquineros oscuros del contenedor inferior
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * 2.04, 0.08, -0.1 + sz * 0.88, 0.18, 1.82, 0.18, 'metalDark', 0.015))
    for lz in (-0.32, 0.32):
        rest.append(box(2.12, 0.2, -0.1 + lz, 0.05, 1.56, 0.05, 'metalLight', 0.008))

    # Segundo contenedor más chico arriba en tono acero/amarillo
    rest += _container(-0.68, 1.88, -0.1, 2.42, 1.5, 1.7, 'indAccent', 'metalDark')

    # Cajas de madera con marcos y pallet al frente (+Z)
    rest.append(box(1.1, 0.08, 1.48, 1.92, 0.1, 0.96, 'woodDark', 0.015))
    for bx, bz, bw, bh, bd in ((1.52, 1.48, 0.86, 0.82, 0.84), (0.58, 1.5, 0.72, 0.64, 0.72)):
        rest.append(box(bx, 0.18, bz, bw, bh, bd, 'woodLight', 0.02))
        rest.append(box(bx, 0.18, bz, bw + 0.04, 0.1, bd + 0.04, 'woodDark', 0.012))
        rest.append(box(bx, 0.18 + bh - 0.08, bz, bw + 0.04, 0.1, bd + 0.04, 'woodDark', 0.012))
    return walls, rest


# --- 8. city_tower_a (Edificio urbano pastel de 6 pisos con toldo y azotea — 4.4×4.4 m) ---------

def build_city_tower_a() -> tuple[list, list]:
    hw, h_total = 2.2, 10.4
    # Cuerpo principal teñido (desde piso 1 hasta azotea)
    walls = [prism(round_rect(-hw, -hw, hw, hw, 0.12, 2), 1.85, h_total - 1.85, 'white', 0.05)]

    rest = []
    # Planta baja de piedra cálida con zócalo y cornisa
    rest.append(prism(round_rect(-hw - 0.08, -hw - 0.08, hw + 0.08, hw + 0.08, 0.12, 2),
                      0.0, 0.25, 'stoneDark', 0.03))
    rest.append(prism(round_rect(-hw - 0.02, -hw - 0.02, hw + 0.02, hw + 0.02, 0.12, 2),
                      0.24, 1.62, 'stoneBase', 0.03))
    rest.append(prism(round_rect(-hw - 0.12, -hw - 0.12, hw + 0.12, hw + 0.12, 0.1, 2),
                      1.8, 0.16, 'trim', 0.025))

    # Entrada vidriada + toldo rayado coral/crema (+Z) + maceteros
    rest.append(box(0, 0.24, hw + 0.03, 1.56, 1.38, 0.08, 'windowFrame', 0.015))
    rest.append(box(0, 0.26, hw + 0.06, 1.36, 1.24, 0.06, 'windowWarm', 0.01))
    rest.append(box(0, 0.26, hw + 0.09, 0.07, 1.24, 0.04, 'windowFrame', 0.008))
    for i in range(5):
        col = 'awningCoral' if i % 2 == 0 else 'awningCream'
        stripe = prism(rect(-0.85 + i * 0.34, 0.0, -0.51 + i * 0.34, 0.54), 0.0, 0.1, col, 0.018)
        rest.append(transform(stripe, move(0, 1.72, hw) @ rot_x(20)))
    for sx in (-1.38, 1.38):
        rest.append(box(sx, 0.24, hw + 0.22, 0.56, 0.26, 0.34, 'stoneDark', 0.02, 0.04))
        rest.append(blob(sx, 0.58, hw + 0.22, 0.2, 'bushGreen', 0.85, 1))

    # Pilastras esquineras y cornisas intermedias
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * (hw - 0.04), 1.9, sz * (hw - 0.04), 0.22, h_total - 1.9, 0.22, 'trim', 0.02))
    for cy in (5.0, 8.0):
        rest.append(prism(round_rect(-hw - 0.08, -hw - 0.08, hw + 0.08, hw + 0.08, 0.1, 2),
                          cy, 0.12, 'trim', 0.02))

    # Ventanas con marco en 5 pisos × 4 fachadas
    for fi, wy in enumerate((2.7, 4.15, 5.75, 7.2, 8.85)):
        for spin in (0, 90, 180, 270):
            for ox in (-1.05, 0.0, 1.05):
                gcol = 'windowWarm' if (fi + int(ox + 2) + spin // 90) % 3 == 0 else 'windowGlass'
                rest.append(transform(box(ox, wy, hw + 0.02, 0.68, 0.84, 0.07, 'windowFrame', 0.015), rot_y(spin)))
                rest.append(transform(box(ox, wy + 0.06, hw + 0.05, 0.54, 0.72, 0.04, gcol, 0.008), rot_y(spin)))
                rest.append(transform(box(ox, wy - 0.05, hw + 0.06, 0.78, 0.08, 0.12, 'trim', 0.015), rot_y(spin)))

    # Remate de azotea + parapeto + caseta + tanque de agua
    rest.append(prism(round_rect(-hw - 0.14, -hw - 0.14, hw + 0.14, hw + 0.14, 0.12, 2),
                      h_total, 0.28, 'trim', 0.03))
    rest.append(prism(round_rect(-hw, -hw, hw, hw, 0.1, 2), h_total + 0.24, 0.14, 'towerRoof', 0.02))
    rest.append(box(-0.75, h_total + 0.36, -0.7, 1.5, 1.0, 1.35, 'stoneBase', 0.03, 0.05))
    rest.append(box(-0.75, h_total + 1.34, -0.7, 1.62, 0.12, 1.48, 'roofDark', 0.02, 0.05))
    rest.append(box(-0.75, h_total + 0.38, 0.0, 0.48, 0.82, 0.06, 'woodDark', 0.01))
    # Tanque de agua cozy en la esquina derecha de la azotea
    wx, wz = 1.05, -0.95
    for ox in (-0.28, 0.28):
        for oz in (-0.28, 0.28):
            rest.append(box(wx + ox, h_total + 0.36, wz + oz, 0.07, 0.46, 0.07, 'woodDark', 0.01))
    rest.append(transform(frustum(0.46, 0.46, h_total + 0.8, 0.72, 'woodLight', 10, True, True), move(wx, 0, wz)))
    rest.append(transform(frustum(0.52, 0.04, h_total + 1.52, 0.34, 'roofDark', 10, True, True), move(wx, 0, wz)))
    return walls, rest


# --- 9. city_tower_b (Torre Art-Deco escalonada con terraza y aguja — 4.6×4.6 m) ----------------

def build_city_tower_b() -> tuple[list, list]:
    hw1, h1 = 2.3, 7.6
    hw2, h2 = 1.7, 5.8
    walls = [
        prism(round_rect(-hw1, -hw1, hw1, hw1, 0.14, 2), 1.9, h1 - 1.9, 'white', 0.05),
        prism(round_rect(-hw2, -hw2, hw2, hw2, 0.12, 2), h1, h2, 'white', 0.05),
    ]

    rest = []
    # Base Art-Deco de piedra + entrada con marquesina
    rest.append(prism(round_rect(-hw1 - 0.1, -hw1 - 0.1, hw1 + 0.1, hw1 + 0.1, 0.14, 2),
                      0.0, 0.26, 'stoneDark', 0.03))
    rest.append(prism(round_rect(-hw1 - 0.02, -hw1 - 0.02, hw1 + 0.02, hw1 + 0.02, 0.14, 2),
                      0.24, 1.68, 'stoneBase', 0.03))
    rest.append(prism(round_rect(-hw1 - 0.12, -hw1 - 0.12, hw1 + 0.12, hw1 + 0.12, 0.12, 2),
                      1.86, 0.18, 'trim', 0.025))
    # Entrada principal (+Z)
    rest.append(transform(front_prism(arch_profile(1.48, 0.24, 0.88), 0.08, 'trim', 0.02), move(0, 0, hw1)))
    rest.append(transform(front_prism(arch_profile(1.24, 0.24, 0.86), 0.11, 'windowWarm', 0.01), move(0, 0, hw1)))
    rest.append(box(0, 1.72, hw1 + 0.34, 1.9, 0.14, 0.68, 'awningCoral', 0.025, 0.05))
    rest.append(box(0, 1.84, hw1 + 0.34, 1.96, 0.05, 0.74, 'brassGold', 0.01, 0.04))

    # Pilastras verticales y ventanas del cuerpo inferior
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(box(sx * (hw1 - 0.04), 1.9, sz * (hw1 - 0.04), 0.24, h1 - 1.9, 0.24, 'trim', 0.02))
            rest.append(box(sx * (hw2 - 0.04), h1, sz * (hw2 - 0.04), 0.2, h2, 0.2, 'trim', 0.02))
    for fi, wy in enumerate((2.7, 4.2, 5.7)):
        for spin in (0, 90, 180, 270):
            for ox in (-1.12, 0.0, 1.12):
                gcol = 'windowWarm' if (fi + int(ox + 2)) % 3 == 0 else 'windowGlass'
                rest.append(transform(box(ox, wy, hw1 + 0.02, 0.7, 0.86, 0.07, 'windowFrame', 0.015), rot_y(spin)))
                rest.append(transform(box(ox, wy + 0.06, hw1 + 0.05, 0.56, 0.74, 0.04, gcol, 0.008), rot_y(spin)))

    # Terraza en el escalón (y = 7.6) con baranda y arbustos esquineros
    rest.append(prism(round_rect(-hw1 - 0.14, -hw1 - 0.14, hw1 + 0.14, hw1 + 0.14, 0.12, 2),
                      h1, 0.24, 'trim', 0.03))
    for sx in (-1, 1):
        for sz in (-1, 1):
            rest.append(blob(sx * 1.96, h1 + 0.42, sz * 1.96, 0.2, 'bushGreen', 0.85, 1))

    # Ventanas del cuerpo superior
    for fi, wy in enumerate((8.55, 10.05, 11.55)):
        for spin in (0, 90, 180, 270):
            for ox in (-0.72, 0.72):
                gcol = 'windowWarm' if (fi + (spin // 90)) % 2 == 0 else 'windowGlass'
                rest.append(transform(box(ox, wy, hw2 + 0.02, 0.66, 0.84, 0.07, 'windowFrame', 0.015), rot_y(spin)))
                rest.append(transform(box(ox, wy + 0.06, hw2 + 0.05, 0.52, 0.72, 0.04, gcol, 0.008), rot_y(spin)))

    # Cornisa superior + remate escalonado + aguja Art-Deco con baliza coral
    top_y = h1 + h2
    rest.append(prism(round_rect(-hw2 - 0.14, -hw2 - 0.14, hw2 + 0.14, hw2 + 0.14, 0.12, 2),
                      top_y, 0.28, 'trim', 0.03))
    rest.append(prism(round_rect(-1.15, -1.15, 1.15, 1.15, 0.1, 2), top_y + 0.26, 0.65, 'stoneBase', 0.03))
    rest.append(prism(round_rect(-0.68, -0.68, 0.68, 0.68, 0.08, 2), top_y + 0.9, 0.45, 'towerRoof', 0.025))
    rest.append(frustum(0.14, 0.05, top_y + 1.35, 2.2, 'metalLight', 8, True, True))
    rest.append(frustum(0.2, 0.2, top_y + 1.95, 0.08, 'brassGold', 8, True, True))
    rest.append(blob(0, top_y + 3.62, 0, 0.12, 'awningCoral', 1.0, 1))
    return walls, rest


# --- 10. police_station (Comisaría estilo estadounidense, cuadrada de 2 pisos — 4.4×4.4 m) ------

def _star_xy(cx: float, cy: float, r_out: float, r_in: float, points: int = 5) -> list:
    """Estrella 2D en el plano XY (para la insignia policial en relieve)."""
    pts = []
    for i in range(points * 2):
        r = r_out if i % 2 == 0 else r_in
        a = math.pi / 2 + i * math.pi / points
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def _civic_window(ox: float, yc: float, depth_z: float, w: float, h: float, glass: str) -> list:
    """Ventana municipal con marco, alféizar de piedra, dintel azul y parteluz central (+Z)."""
    shapes = [
        box(ox, yc - h / 2, depth_z + 0.02, w + 0.14, h + 0.12, 0.07, 'windowFrame', 0.015),
        box(ox, yc - h / 2 + 0.06, depth_z + 0.05, w, h, 0.04, glass, 0.008),
        # Parteluz horizontal y vertical
        box(ox, yc + 0.03, depth_z + 0.068, w, 0.045, 0.025, 'windowFrame', 0.0),
        box(ox, yc - h / 2 + 0.06, depth_z + 0.068, 0.045, h, 0.025, 'windowFrame', 0.0),
        # Alféizar y dintel
        box(ox, yc - h / 2 - 0.05, depth_z + 0.055, w + 0.24, 0.08, 0.13, 'trim', 0.015),
        box(ox, yc + h / 2 + 0.1, depth_z + 0.045, w + 0.2, 0.08, 0.1, 'policeBlue', 0.015),
    ]
    return shapes


def build_police_station() -> list:
    hw, h_floor1, h_total = 2.2, 2.22, 4.32
    shapes = []

    # Zócalo de piedra oscura + planta baja de piedra caliza + faja divisoria crema
    shapes.append(prism(round_rect(-hw - 0.1, -hw - 0.1, hw + 0.1, hw + 0.1, 0.1, 2),
                        0.0, 0.26, 'stoneDark', 0.03))
    shapes.append(prism(round_rect(-hw - 0.02, -hw - 0.02, hw + 0.02, hw + 0.02, 0.1, 2),
                        0.24, h_floor1 - 0.24, 'stoneBase', 0.03))
    shapes.append(prism(round_rect(-hw - 0.11, -hw - 0.11, hw + 0.11, hw + 0.11, 0.09, 2),
                        h_floor1 - 0.02, 0.16, 'trim', 0.025))

    # Segundo piso cuadrado en piedra clara + franja azul policial bajo la cornisa
    shapes.append(prism(round_rect(-hw, -hw, hw, hw, 0.1, 2),
                        h_floor1 + 0.12, h_total - (h_floor1 + 0.12), 'windmillStone', 0.035))
    shapes.append(prism(round_rect(-hw - 0.045, -hw - 0.045, hw + 0.045, hw + 0.045, 0.09, 2),
                        h_total - 0.36, 0.34, 'policeBlue', 0.02))

    # Pilastras esquineras crema (cuerpo cúbico municipal)
    for sx in (-1, 1):
        for sz in (-1, 1):
            shapes.append(box(sx * (hw - 0.02), 0.24, sz * (hw - 0.02),
                              0.26, h_total - 0.22, 0.26, 'trim', 0.02))

    # Cornisa superior + parapeto perimetral + techo plano
    shapes.append(prism(round_rect(-hw - 0.16, -hw - 0.16, hw + 0.16, hw + 0.16, 0.1, 2),
                        h_total - 0.04, 0.22, 'trim', 0.03))
    shapes.append(prism(round_rect(-hw - 0.06, -hw - 0.06, hw + 0.06, hw + 0.06, 0.08, 2),
                        h_total + 0.16, 0.28, 'stoneBase', 0.025))
    # Techo plano levemente hundido dentro del parapeto (simulado con borde elevado)
    shapes.append(prism(round_rect(-hw + 0.14, -hw + 0.14, hw - 0.14, hw - 0.14, 0.06, 2),
                        h_total + 0.42, 0.05, 'towerRoof', 0.01))
    # Remate superior del parapeto (4 muros perimetrales)
    p_y, p_h, p_t = h_total + 0.42, 0.22, 0.2
    for sz in (-1, 1):
        shapes.append(box(0, p_y, sz * (hw - p_t / 2 + 0.04), hw * 2 + 0.12, p_h, p_t, 'stoneBase', 0.02))
        shapes.append(box(0, p_y + p_h - 0.02, sz * (hw - p_t / 2 + 0.04),
                          hw * 2 + 0.18, 0.07, p_t + 0.06, 'trim', 0.015))
    for sx in (-1, 1):
        shapes.append(box(sx * (hw - p_t / 2 + 0.04), p_y, 0, p_t, p_h, hw * 2 - 0.24, 'stoneBase', 0.02))
        shapes.append(box(sx * (hw - p_t / 2 + 0.04), p_y + p_h - 0.02, 0,
                          p_t + 0.06, 0.07, hw * 2 - 0.18, 'trim', 0.015))

    # Frontón / cartel central del parapeto frontal (+Z) con placa azul, estrella dorada y balizas
    sign_y = h_total + 0.2
    shapes.append(box(0, sign_y, hw - 0.02, 2.75, 0.86, 0.28, 'trim', 0.025, 0.04))
    shapes.append(box(0, sign_y + 0.1, hw + 0.05, 2.52, 0.66, 0.2, 'policeBlueDark', 0.02))
    # Estrella policial dorada en relieve al centro del cartel
    star_main = _star_xy(0.0, sign_y + 0.43, 0.25, 0.11, 5)
    shapes.append(transform(front_prism(star_main, 0.07, 'brassGold', 0.012), move(0, 0, hw + 0.15)))
    # Bandas estilizadas tipo rótulo "POLICE" a ambos lados de la estrella
    for sx in (-0.78, 0.78):
        shapes.append(box(sx, sign_y + 0.46, hw + 0.16, 0.76, 0.11, 0.05, 'trim', 0.01))
        shapes.append(box(sx, sign_y + 0.3, hw + 0.16, 0.6, 0.07, 0.05, 'policeBlueLight', 0.008))
    # Balizas roja y azul sobre el cartel frontal
    for sx, bcol in ((-1.05, 'policeRed'), (1.05, 'policeBlueLight')):
        shapes.append(transform(frustum(0.11, 0.1, sign_y + 0.86, 0.07, 'metalDark', 10), move(sx, 0, hw - 0.02)))
        shapes.append(dome(sx, sign_y + 0.92, hw - 0.02, 0.095, 0.14, bcol, 10, 3))

    # Entrada principal (+Z): escalinata municipal, doble puerta azul, pórtico con columnas y globos azules
    shapes.append(prism(round_rect(-1.26, hw - 0.04, 1.26, hw + 0.62, 0.06, 2), 0.0, 0.11, 'stoneDark', 0.02))
    shapes.append(prism(round_rect(-1.16, hw - 0.04, 1.16, hw + 0.45, 0.05, 2), 0.1, 0.11, 'stoneBase', 0.02))
    shapes.append(prism(round_rect(-1.06, hw - 0.04, 1.06, hw + 0.28, 0.04, 2), 0.2, 0.11, 'trim', 0.02))
    # Marco y doble puerta azul con vidrios cálidos y manijas doradas
    shapes.append(box(0, 0.3, hw + 0.02, 1.48, 1.66, 0.09, 'trim', 0.02))
    shapes.append(box(0, 0.31, hw + 0.05, 1.28, 1.38, 0.06, 'policeBlueDark', 0.015))
    shapes.append(box(0, 0.31, hw + 0.085, 0.06, 1.38, 0.03, 'trim', 0.008))
    for sx in (-0.32, 0.32):
        shapes.append(box(sx, 0.96, hw + 0.08, 0.44, 0.56, 0.035, 'windowWarm', 0.008))
        shapes.append(box(sx * 0.28, 0.82, hw + 0.1, 0.04, 0.22, 0.04, 'brassGold', 0.006))
    # Montante vidriado sobre las puertas
    shapes.append(box(0, 1.72, hw + 0.06, 1.28, 0.2, 0.05, 'windowGlass', 0.008))
    # Marquesina / pórtico con columnas clásicas
    shapes.append(box(0, 2.04, hw + 0.34, 1.96, 0.2, 0.72, 'policeBlue', 0.025, 0.04))
    shapes.append(box(0, 2.22, hw + 0.34, 2.06, 0.08, 0.8, 'trim', 0.02, 0.04))
    star_door = _star_xy(0.0, 2.14, 0.12, 0.055, 5)
    shapes.append(transform(front_prism(star_door, 0.04, 'brassGold', 0.008), move(0, 0, hw + 0.7)))
    for sx in (-0.82, 0.82):
        shapes.append(box(sx, 0.2, hw + 0.52, 0.26, 0.22, 0.26, 'stoneDark', 0.02))
        shapes.append(transform(frustum(0.095, 0.085, 0.42, 1.56, 'trim', 10), move(sx, 0, hw + 0.52)))
        shapes.append(box(sx, 1.96, hw + 0.52, 0.24, 0.1, 0.24, 'trim', 0.015))
    # Dos faroles icónicos de globo azul a los lados de la escalinata
    for sx in (-1.46, 1.46):
        shapes.append(box(sx, 0.0, hw + 0.32, 0.34, 0.16, 0.34, 'stoneDark', 0.02))
        shapes.append(box(sx, 0.16, hw + 0.32, 0.26, 0.56, 0.26, 'stoneBase', 0.02))
        shapes.append(box(sx, 0.7, hw + 0.32, 0.32, 0.08, 0.32, 'trim', 0.015))
        shapes.append(transform(frustum(0.065, 0.055, 0.78, 0.14, 'metalDark', 8), move(sx, 0, hw + 0.32)))
        shapes.append(blob(sx, 1.03, hw + 0.32, 0.145, 'policeBlueLight', 1.0, 1))

    # Ventanas planta baja: 2 a los costados de la entrada (+Z) y 3 en las otras 3 fachadas
    for sx in (-1.56, 1.56):
        shapes += _civic_window(sx, 1.24, hw, 0.54, 0.82, 'windowGlass')
    for spin in (90, 180, 270):
        for i, ox in enumerate((-1.22, 0.0, 1.22)):
            gcol = 'windowWarm' if (i + spin // 90) % 3 == 0 else 'windowGlass'
            shapes += [transform(s, rot_y(spin)) for s in _civic_window(ox, 1.24, hw, 0.58, 0.82, gcol)]

    # Ventanas segundo piso: 3 por fachada en las 4 caras
    for spin in (0, 90, 180, 270):
        for i, ox in enumerate((-1.22, 0.0, 1.22)):
            gcol = 'windowWarm' if (i + 1 + spin // 90) % 3 == 0 else 'windowGlass'
            shapes += [transform(s, rot_y(spin)) for s in _civic_window(ox, 3.12, hw, 0.6, 0.82, gcol)]

    # Detalles de azotea (muy visibles desde la cámara isométrica)
    roof_y = h_total + 0.45
    # Caseta de acceso a la azotea (atrás-izquierda)
    shapes.append(box(-0.92, roof_y, -0.88, 1.28, 0.86, 1.15, 'stoneBase', 0.025, 0.04))
    shapes.append(box(-0.92, roof_y + 0.84, -0.88, 1.38, 0.11, 1.25, 'policeBlue', 0.02, 0.04))
    shapes.append(box(-0.92, roof_y + 0.04, -0.29, 0.46, 0.74, 0.06, 'policeBlueDark', 0.01))
    # Unidad de aire acondicionado / HVAC (adelante-derecha)
    shapes.append(box(0.98, roof_y, 0.72, 0.92, 0.44, 0.78, 'metalLight', 0.02, 0.03))
    shapes.append(transform(frustum(0.24, 0.24, roof_y + 0.43, 0.05, 'metalDark', 10), move(0.98, 0, 0.72)))
    # Antena de radio policial (atrás-derecha)
    ax, az = 1.08, -0.98
    shapes.append(box(ax, roof_y, az, 0.34, 0.14, 0.34, 'metalDark', 0.015))
    shapes.append(transform(frustum(0.06, 0.025, roof_y + 0.12, 1.05, 'metalLight', 8), move(ax, 0, az)))
    for cy, cw in ((roof_y + 0.64, 0.56), (roof_y + 0.9, 0.38)):
        shapes.append(box(ax, cy, az, cw, 0.04, 0.04, 'metalLight', 0.008))
        shapes.append(box(ax, cy, az, 0.04, 0.04, cw, 'metalLight', 0.008))
    shapes.append(blob(ax, roof_y + 1.21, az, 0.075, 'policeRed', 1.0, 1))
    return shapes


# --- 11. Base militar: hangar 2×2 celdas, torre de control y cerca -----------------------------

def build_mil_hangar() -> list:
    """Hangar de chapa en arco, abierto al frente (+Z): los vehículos entran."""
    shapes = [box(0, 0.0, 0, 9.0, 0.03, 9.0, 'stoneDark', 0.0)]
    rx, ry, base = 4.6, 3.0, 1.4

    def rib(cz: float, depth: float, thick: float, grow: float, color: str, n: int = 12) -> None:
        """Arco de paneles entre los dos muros, con el espesor hacia afuera."""
        for i in range(n):
            a0, a1 = math.pi * i / n, math.pi * (i + 1) / n
            x0, y0 = (rx + grow) * math.cos(a0), (ry + grow) * math.sin(a0)
            x1, y1 = (rx + grow) * math.cos(a1), (ry + grow) * math.sin(a1)
            length = math.hypot(x1 - x0, y1 - y0) + 0.05
            tilt = math.degrees(math.atan2(y0 - y1, x0 - x1))
            panel = box(0, 0, 0, length, thick, depth, color, 0.0, bottom=True)
            shapes.append(transform(panel, move((x0 + x1) / 2, base + (y0 + y1) / 2, cz) @ rot_z(tilt)))

    rib(0, 9.1, 0.1, 0.0, 'milOlive')
    for cz in (-4.45, -1.5, 1.5, 4.45):
        rib(cz, 0.32, 0.12, 0.08, 'milOliveDark')
    for sx in (-1, 1):
        shapes.append(box(sx * 4.6, 0, 0, 0.26, 1.5, 9.1, 'milOlive', 0.0))
        shapes.append(box(sx * 4.6, 0, 0, 0.4, 0.4, 9.3, 'indConcrete', 0.03))
        for cz in (-4.45, -1.5, 1.5, 4.45):
            shapes.append(box(sx * 4.66, 0, cz, 0.4, 1.5, 0.32, 'milOliveDark', 0.02))
        # Marcas amarillas y faroles de la entrada.
        shapes.append(box(sx * 4.6, 0, 4.66, 0.46, 1.1, 0.16, 'indAccent', 0.02))
        shapes.append(box(sx * 4.6, 1.56, 4.7, 0.24, 0.24, 0.2, 'lampLight', 0.04))
    back = [(rx * math.cos(math.pi * i / 12), base + ry * math.sin(math.pi * i / 12)) for i in range(13)]
    shapes.append(transform(front_prism([(-rx, 0), (rx, 0), *back], 0.2, 'stoneBase', 0.0), move(0, 0, -4.55)))
    shapes.append(transform(front_prism(_star_xy(0, 2.4, 0.9, 0.38), 0.06, 'milOliveDark', 0.0), move(0, 0, -4.34)))
    # Cajas y tambores al fondo.
    for cx, y0, cz, s in ((-3.4, 0.03, -3.6, 0.9), (-2.4, 0.03, -3.7, 0.7), (-3.3, 0.93, -3.65, 0.6)):
        shapes.append(box(cx, y0, cz, s, s, s, 'benchWood', 0.04))
        shapes.append(box(cx, y0 + s * 0.42, cz, s + 0.04, s * 0.14, s + 0.04, 'woodDark', 0.01))
    for cx, cz, color in ((3.5, -3.7, 'barnRed'), (2.8, -3.8, 'milOliveDark'), (3.6, -3.0, 'shutterBlue')):
        shapes.append(transform(frustum(0.3, 0.3, 0.03, 0.85, color, 10), move(cx, 0, cz)))
    return shapes


def build_mil_tower() -> list:
    """Torre de control: fuste crema, cabina vidriada octogonal, balcón, radar y antena (7,9 m)."""
    shapes = [
        prism(round_rect(-1.6, -1.6, 1.6, 1.6, 0.2, 2), 0.0, 0.3, 'stoneDark', 0.04),
        transform(frustum(1.55, 1.2, 0.3, 4.9, 'windmillStone', 8, False, True, False, 22.5), move(0, 0, 0)),
        frustum(1.51, 1.475, 1.5, 0.5, 'barnRed', 8, False, True, False, 22.5),
        frustum(1.38, 1.345, 3.3, 0.5, 'barnRed', 8, False, True, False, 22.5),
        frustum(1.3, 1.95, 4.8, 0.42, 'stoneBase', 8, False, True, True, 22.5),
        frustum(2.1, 2.1, 5.2, 0.14, 'milOliveDark', 8, False, True, True, 22.5),
        frustum(1.62, 1.62, 5.34, 0.45, 'milOlive', 8, False, True, False, 22.5),
        frustum(1.58, 1.8, 5.79, 0.8, 'windowGlass', 8, False, True, False, 22.5),
        frustum(2.05, 1.9, 6.59, 0.26, 'milOlive', 8, False, True, True, 22.5),
        frustum(1.5, 1.2, 6.85, 0.14, 'milOliveDark', 8, False, True, False, 22.5),
        box(0, 0.3, 1.42, 0.8, 1.25, 0.14, 'milOliveDark', 0.02),
        box(0, 0.35, 1.48, 0.62, 1.1, 0.1, 'milOlive', 0.02),
    ]
    for i in range(8):
        a = math.radians(22.5 + 45 * i)
        c, s = math.cos(a), math.sin(a)
        # Parantes de la cabina (siguen la inclinación del vidrio) y baranda del balcón.
        post = transform(box(0, 0, 0, 0.09, 0.86, 0.09, 'windowFrame', 0.0), rot_z(-15))
        shapes.append(transform(post, move(c * 1.6, 5.77, s * 1.6) @ rot_y(-math.degrees(a))))
        shapes.append(box(c * 2.02, 5.34, s * 2.02, 0.06, 0.42, 0.06, 'metalDark', 0.0))
        b = math.radians(45 * i)
        rail = box(0, 0, 0, 0.05, 0.05, 1.56, 'metalLight', 0.0, bottom=True)
        shapes.append(transform(rail, move(math.cos(b) * 1.87, 5.72, math.sin(b) * 1.87) @ rot_y(-45 * i)))
    shapes.append(transform(frustum(0.05, 0.03, 6.95, 0.85, 'metalDark', 6), move(-0.55, 0, -0.4)))
    shapes.append(blob(-0.55, 7.84, -0.4, 0.09, 'policeRed'))
    shapes.append(transform(frustum(0.07, 0.07, 6.95, 0.35, 'metalDark', 6), move(0.45, 0, 0.2)))
    dish = frustum(0.12, 0.5, 0, 0.22, 'metalLight', 10, True, True, True)
    shapes.append(transform(dish, move(0.45, 7.36, 0.2) @ rot_y(45) @ rot_x(60)))
    return shapes


def build_mil_fence() -> list:
    """Tramo de cerca de 6 m: postes, rieles, malla de alambre y tope inclinado."""
    shapes = []
    for px in (-2.94, -0.98, 0.98, 2.94):
        shapes.append(box(px, 0, 0, 0.1, 1.5, 0.1, 'metalDark', 0.01))
        shapes.append(transform(box(0, 0, 0, 0.05, 0.3, 0.05, 'metalDark', 0.0), move(px, 1.46, 0) @ rot_x(35)))
    for y, z in ((0.12, 0), (1.4, 0), (1.58, 0.08), (1.7, 0.16)):
        shapes.append(box(0, y, z, 6.0, 0.035, 0.035, 'metalLight', 0.0, bottom=True))
    for i in range(19):
        x = -2.7 + i * 0.3
        for deg in (-35, 35):
            wire = box(0, -0.78, 0, 0.018, 1.56, 0.018, 'metalLight', 0.0)
            shapes.append(transform(wire, move(x, 0.77, 0) @ rot_z(deg)))
    shapes.append(box(0, 0.75, 0.05, 0.6, 0.4, 0.04, 'indAccent', 0.01))
    shapes.append(box(0, 0.92, 0.075, 0.36, 0.07, 0.02, 'metalDark', 0.0))
    return shapes
