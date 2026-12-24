"""(Blender) Modelos detallados con estética cozy/diorama para todos los props pequeños del juego.

Sigue la guía de diseño establecida para el gato (`art/GUIA_PERSONAJE_BLENDER.md` y `CLAUDE.md`):
- Formas redondeadas, gorditas y suaves ("chibi/maqueta"), con biseles y curvas orgánicas.
- Colores planos de la paleta pastel compartida (`palette.json`), pensados para sombreado toon
  de 3 tonos y contorno marrón cálido (`#502817`) por casco invertido en el motor.
- Escala en metros (1 u = 1 m), base en y = 0, centrado en X/Z, respetando `PIECE_BOXES` de
  `src/data/city-pieces.ts`.

Importado por `build_pieces.py`.
"""
import math

import bmesh
from mathutils import Matrix, Vector

from buildings import (
    arc,
    blob,
    box,
    frustum,
    move,
    prism,
    rect,
    rot_x,
    rot_y,
    rot_z,
    round_rect,
    transform,
)


# --- Primitivas orgánicas extra para props ------------------------------------------------------

def uv_ellipsoid(cx: float, cy: float, cz: float, rx: float, ry: float, rz: float,
                 color: str, segs: int = 10, rings: int = 6) -> list:
    """Elipsoide suave (cocos, cojines, remates esféricos, hojas redondeadas)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    m = move(cx, cy, cz) @ Matrix.Diagonal((rx, ry, rz, 1))
    faces = []
    for f in bm.faces:
        pts = [tuple(m @ Vector((v.co.x, v.co.z, -v.co.y))) for v in f.verts]
        faces.append((pts, color, True))
    bm.free()
    return faces


def torus_ring(cx: float, cy: float, cz: float, major_r: float, minor_r: float,
               color: str, major_segs: int = 10, minor_segs: int = 6) -> list:
    """Anillo/aro redondeado horizontal (anillos de farol, collarines, soportes)."""
    faces = []
    ring_pts = []
    for i in range(major_segs):
        a = 2 * math.pi * i / major_segs
        ca, sa = math.cos(a), math.sin(a)
        sec = []
        for j in range(minor_segs):
            b = 2 * math.pi * j / minor_segs
            r = major_r + minor_r * math.cos(b)
            y = cy + minor_r * math.sin(b)
            sec.append((cx + r * ca, y, cz + r * sa))
        ring_pts.append(sec)
    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            p00 = ring_pts[i][j]
            p10 = ring_pts[ni][j]
            p11 = ring_pts[ni][nj]
            p01 = ring_pts[i][nj]
            faces.append(([p00, p01, p11, p10], color, True))
    return faces


def _tube_segment(p0: Vector, p1: Vector, r0: float, r1: float, color: str,
                  segs: int = 7, smooth: bool = True, cap0: bool = False, cap1: bool = False) -> list:
    """Segmento cilíndrico/troncocónico orientado de `p0` a `p1`."""
    axis = p1 - p0
    length = axis.length
    if length < 1e-5:
        return []
    up = axis.normalized()
    ref = Vector((0, 0, 1)) if abs(up.y) > 0.92 else Vector((0, 1, 0))
    u = up.cross(ref).normalized()
    v = up.cross(u).normalized()
    ring0 = []
    ring1 = []
    for i in range(segs):
        ang = 2 * math.pi * i / segs
        ca, sa = math.cos(ang), math.sin(ang)
        d = u * ca + v * sa
        ring0.append(tuple(p0 + d * r0))
        ring1.append(tuple(p1 + d * r1))
    faces = []
    for i in range(segs):
        j = (i + 1) % segs
        faces.append(([ring1[i], ring0[i], ring0[j], ring1[j]], color, smooth))
    if cap0:
        faces.append((list(reversed(ring0)), color, False))
    if cap1:
        faces.append((list(ring1), color, False))
    return faces


def make_inverted_outline(shapes: list, width: float = 0.012, color: str = 'outlineBrown',
                          min_y: float = 0.0) -> list:
    """Genera un casco invertido marrón cálido (mismo estilo del gato) horneado en la malla del prop.

    Usa caras con bobinado invertido desplazadas a lo largo de la normal promediada por posición
    compartida, logrando contorno cozy con 0 draw calls y 0 InstancedMesh extra en el motor.
    """
    accum: dict[tuple[int, int, int], Vector] = {}
    for shape in shapes:
        for pts, _, _ in shape:
            if len(pts) < 3:
                continue
            v0, v1, v2 = Vector(pts[0]), Vector(pts[1]), Vector(pts[2])
            n = (v1 - v0).cross(v2 - v0)
            if n.length_squared < 1e-12:
                continue
            n.normalize()
            for p in pts:
                k = (round(p[0] * 400), round(p[1] * 400), round(p[2] * 400))
                if k in accum:
                    accum[k] += n
                else:
                    accum[k] = n.copy()
    normals = {k: (v.normalized() if v.length_squared > 1e-10 else Vector((0, 1, 0))) for k, v in accum.items()}
    hull_faces = []
    for shape in shapes:
        for pts, _, _ in shape:
            if len(pts) < 3:
                continue
            out_pts = []
            for p in pts:
                k = (round(p[0] * 400), round(p[1] * 400), round(p[2] * 400))
                n = normals.get(k, Vector((0, 1, 0)))
                nx, ny, nz = p[0] + n.x * width, p[1] + n.y * width, p[2] + n.z * width
                if ny < min_y:
                    ny = min_y
                out_pts.append((nx, ny, nz))
            hull_faces.append((list(reversed(out_pts)), color, False))
    return hull_faces


# --- 1. Palmera de playa (`palm_tree`) ----------------------------------------------------------

def _palm_frond(length: float, width: float, droop: float, color: str, spine_color: str) -> list:
    """Hoja de palmera arqueada y gordita (3 tramos con volumen + nervadura central, mirando +Z)."""
    # Perfil longitudinal (z, y, half_width, thickness)
    stations = [
        (0.00, 0.02, 0.06, 0.035),
        (length * 0.28, 0.14, width * 0.48, 0.045),
        (length * 0.62, 0.06 - droop * 0.35, width * 0.50, 0.038),
        (length * 0.88, -droop * 0.82, width * 0.28, 0.028),
        (length, -droop, 0.03, 0.016),
    ]
    faces = []
    # Cada sección tiene 4 puntos: izquierda, lomo arriba, derecha, vientre abajo (sección en diamante gordito)
    rings = []
    for z, y, hw, th in stations:
        rings.append([
            (-hw, y - th * 0.35, z),   # 0: izq
            (0.0, y + th, z),          # 1: lomo superior
            (hw, y - th * 0.35, z),    # 2: der
            (0.0, y - th * 0.65, z),   # 3: vientre inferior
        ])
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for idx in range(4):
            nxt = (idx + 1) % 4
            col = spine_color if idx in (0, 1) and k == 0 else color
            # Orientación CCW vista desde afuera
            faces.append(([a[idx], b[idx], b[nxt], a[nxt]], col, True))
    # Tapa punta y base
    faces.append((list(rings[0]), spine_color, False))
    faces.append((list(reversed(rings[-1])), color, False))
    return faces


def build_palm_tree() -> list:
    """Palmera tropical cozy: base con raíces suaves, tronco curvo anillado, cocos y 7 hojas arqueadas."""
    shapes = []

    # Montículo/cuello de raíz suave en la base (y = 0)
    shapes.append(frustum(0.28, 0.20, 0.0, 0.16, 'woodDark', 8, True, False))

    # Tronco suavemente curvo en 6 anillos troncocónicos ligeramente solapados (aspecto anillado de palmera)
    trunk_pts = [
        (0.00, 0.10, 0.00, 0.20, 0.175),
        (0.04, 0.68, 0.02, 0.185, 0.160),
        (0.11, 1.26, 0.03, 0.170, 0.145),
        (0.20, 1.84, 0.02, 0.155, 0.132),
        (0.29, 2.42, 0.00, 0.142, 0.120),
        (0.36, 2.98, -0.02, 0.130, 0.112),
    ]
    for i in range(len(trunk_pts)):
        x0, y0, z0, r0, r1 = trunk_pts[i]
        if i + 1 < len(trunk_pts):
            x1, y1, z1 = trunk_pts[i + 1][0], trunk_pts[i + 1][1] + 0.06, trunk_pts[i + 1][2]
        else:
            x1, y1, z1 = 0.40, 3.42, -0.03
        col = 'trunk' if i % 2 == 0 else 'benchWood'
        shapes.append(_tube_segment(Vector((x0, y0, z0)), Vector((x1, y1, z1)),
                                    r0, r1, col, segs=8, smooth=True, cap0=(i == 0), cap1=(i == len(trunk_pts) - 1)))

    # Corona y racimo de 4 cocos gorditos bien visibles bajo las hojas
    crown_x, crown_y, crown_z = 0.39, 3.38, -0.03
    shapes.append(uv_ellipsoid(crown_x, crown_y + 0.06, crown_z, 0.18, 0.15, 0.18, 'woodDark', 8, 5))
    coco_angles = (20, 110, 200, 295)
    for idx, ang in enumerate(coco_angles):
        rad = math.radians(ang)
        cx = crown_x + math.cos(rad) * 0.21
        cz = crown_z + math.sin(rad) * 0.21
        cy = crown_y - 0.16 - (idx % 2) * 0.04
        shapes.append(uv_ellipsoid(cx, cy, cz, 0.135, 0.155, 0.135, 'woodDark', 8, 5))

    # 7 hojas de palmera en dos coronas (5 grandes bajas + 2 más altas y alegres)
    for i in range(5):
        ang = i * 72 + 12
        col = 'palmLeaf' if i % 2 == 0 else 'bushLight'
        frond = _palm_frond(length=1.72, width=0.50, droop=0.72, color=col, spine_color='bushGreen')
        m = move(crown_x, crown_y + 0.06, crown_z) @ rot_y(ang) @ rot_x(-8)
        shapes.append(transform(frond, m))

    for i in range(3):
        ang = i * 120 + 48
        col = 'bushLight' if i % 2 == 0 else 'palmLeaf'
        frond = _palm_frond(length=1.28, width=0.40, droop=0.42, color=col, spine_color='palmLeaf')
        m = move(crown_x, crown_y + 0.14, crown_z) @ rot_y(ang) @ rot_x(-24)
        shapes.append(transform(frond, m))

    shapes.append(make_inverted_outline(shapes, width=0.013))
    return shapes


# --- 2. Poste de luz / Farol (`street_lamp`) ----------------------------------------------------

def build_street_lamp() -> list:
    """Farol urbano cozy estilo maqueta: pedestal moldeado menta, collarines dorados, farola con parteluces y domo."""
    shapes = [
        # Pedestal redondeado de dos escalones
        frustum(0.21, 0.19, 0.00, 0.08, 'shutterMint', 8, True, True),
        frustum(0.18, 0.14, 0.08, 0.07, 'lampPost', 8, True, True),
        frustum(0.135, 0.095, 0.15, 0.40, 'lampPost', 8, True, False),
        torus_ring(0.0, 0.56, 0.0, 0.095, 0.024, 'brassGold', 10, 5),
        # Fuste esbelto con anillo intermedio decorativo
        frustum(0.068, 0.058, 0.56, 0.90, 'lampPost', 8, True, False),
        torus_ring(0.0, 1.46, 0.0, 0.068, 0.020, 'shutterMint', 10, 5),
        frustum(0.058, 0.052, 1.46, 0.90, 'lampPost', 8, True, False),
        # Capitel bajo la linterna
        torus_ring(0.0, 2.36, 0.0, 0.078, 0.024, 'brassGold', 10, 5),
        frustum(0.082, 0.155, 2.38, 0.09, 'shutterMint', 6, False, True, 30),
        # Vidrio cálido hexagonal luminoso
        frustum(0.115, 0.145, 2.47, 0.34, 'windowWarm', 6, False, False, 30),
        # Techo pagodita / cúpula menta con alero
        frustum(0.215, 0.135, 2.81, 0.07, 'shutterMint', 6, False, True, 30),
        frustum(0.145, 0.048, 2.88, 0.13, 'lampPost', 6, False, True, 30),
        # Remate bolita superior dorado
        uv_ellipsoid(0.0, 3.04, 0.0, 0.052, 0.052, 0.052, 'brassGold', 8, 5),
    ]
    # 6 barrotes / parteluces esquineros en la linterna (se leen súper lindos en isométrica)
    for i in range(6):
        ang = math.radians(30 + i * 60)
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = Vector((ca * 0.122, 2.46, sa * 0.122))
        p1 = Vector((ca * 0.152, 2.82, sa * 0.152))
        shapes.append(_tube_segment(p0, p1, 0.015, 0.015, 'shutterMint', segs=4, smooth=False))
    shapes.append(make_inverted_outline(shapes, width=0.011))
    return shapes


# --- 3. Banca de parque (`bench`) ---------------------------------------------------------------

def build_bench() -> list:
    """Banca cozy de parque: listones de madera redondeados, patas y apoyabrazos curvos de hierro oscuro y pernos dorados."""
    shapes = []
    w = 1.56

    # 3 listones redondeados del asiento (y ≈ 0.36..0.43)
    for idx, zc in enumerate((-0.14, 0.0, 0.14)):
        col = 'benchWood' if idx % 2 == 0 else 'woodLight'
        shapes.append(box(0.0, 0.36, zc, w, 0.065, 0.115, col, chamfer=0.022, r=0.03, bottom=True))

    # 2 listones del respaldo ligeramente reclinados hacia -Z
    for idx, (yc, zc) in enumerate(((0.56, -0.22), (0.73, -0.25))):
        slat = box(0.0, 0.0, 0.0, w, 0.125, 0.055, 'benchWood' if idx == 0 else 'woodLight',
                   chamfer=0.02, r=0.025, bottom=True)
        shapes.append(transform(slat, move(0.0, yc, zc) @ rot_x(-11)))

    # Dos marcos laterales de hierro forjado redondeado (patas + barra de asiento + soporte respaldo + apoyabrazos)
    for sx in (-0.64, 0.64):
        # Patas delantera y trasera con zapatas redondeadas en y = 0
        shapes.append(box(sx, 0.0, 0.17, 0.09, 0.05, 0.11, 'metalDark', chamfer=0.015, r=0.02))
        shapes.append(box(sx, 0.0, -0.18, 0.09, 0.05, 0.11, 'metalDark', chamfer=0.015, r=0.02))
        shapes.append(_tube_segment(Vector((sx, 0.03, 0.17)), Vector((sx, 0.38, 0.15)), 0.032, 0.028, 'metalDark', 6))
        shapes.append(_tube_segment(Vector((sx, 0.03, -0.18)), Vector((sx, 0.38, -0.16)), 0.032, 0.028, 'metalDark', 6))
        # Travesaño bajo el asiento y barra diagonal de refuerzo
        shapes.append(_tube_segment(Vector((sx, 0.34, -0.18)), Vector((sx, 0.34, 0.19)), 0.028, 0.028, 'metalDark', 6))
        shapes.append(_tube_segment(Vector((sx, 0.15, -0.16)), Vector((sx, 0.15, 0.15)), 0.022, 0.022, 'metalDark', 6))
        # Montante trasero del respaldo
        shapes.append(_tube_segment(Vector((sx, 0.36, -0.17)), Vector((sx, 0.80, -0.26)), 0.028, 0.024, 'metalDark', 6, cap1=True))
        # Apoyabrazos redondeado acogedor
        shapes.append(_tube_segment(Vector((sx, 0.36, 0.16)), Vector((sx, 0.56, 0.15)), 0.024, 0.024, 'metalDark', 6))
        shapes.append(_tube_segment(Vector((sx, 0.56, 0.16)), Vector((sx, 0.57, -0.20)), 0.028, 0.026, 'metalDark', 6, cap0=True))
        # Detalle de pernos dorados en los extremos de los listones
        for bz in (-0.14, 0.14):
            shapes.append(uv_ellipsoid(sx, 0.43, bz, 0.022, 0.014, 0.022, 'brassGold', 6, 4))

    # Travesaño inferior central que une ambos marcos
    shapes.append(_tube_segment(Vector((-0.64, 0.15, 0.0)), Vector((0.64, 0.15, 0.0)), 0.022, 0.022, 'metalDark', 6))
    shapes.append(make_inverted_outline(shapes, width=0.011))
    return shapes


# --- 4. Sombrilla de playa (`beach_umbrella`) ---------------------------------------------------

def build_beach_umbrella() -> tuple[list, list]:
    """Sombrilla de playa rayada (4 gajos teñibles `beach_umbrella_tint` + 4 crema) con faldón festoneado."""
    tint_shapes = []
    rest_shapes = []

    # Base redonda clavada en la arena + mástil de madera torneada + codo metálico dorado
    rest_shapes.append(frustum(0.14, 0.10, 0.00, 0.09, 'stoneBase', 8, True, True))
    rest_shapes.append(frustum(0.052, 0.045, 0.07, 1.98, 'woodLight', 8, True, False))
    rest_shapes.append(torus_ring(0.0, 1.62, 0.0, 0.055, 0.018, 'brassGold', 8, 5))
    rest_shapes.append(frustum(0.085, 0.065, 1.88, 0.10, 'benchWood', 8, True, True))

    # Cúpula en 8 gajos redondeados con 2 anillos intermedios (perfil abombado cozy) + faldón
    n_panels = 8
    # Perfil (radio, y) desde el ápice hasta el borde y el faldón colgante
    profile = [
        (0.00, 2.34),
        (0.42, 2.26),
        (0.86, 2.08),
        (1.16, 1.86),
    ]
    valance_y = 1.72

    outer_canopy = []
    for i in range(n_panels):
        a0 = math.radians(i * 360 / n_panels)
        a1 = math.radians((i + 1) * 360 / n_panels)
        am = (a0 + a1) * 0.5
        is_tint = (i % 2 == 0)
        col = 'white' if is_tint else 'awningCream'
        target = tint_shapes if is_tint else rest_shapes
        panel_faces = []
        panel_outer = []

        # Triángulo del ápice (cara exterior + cara interior separada 0,022 m)
        r1, y1 = profile[1]
        th = 0.022
        p_top = (0.0, profile[0][1], 0.0)
        p_top_in = (0.0, profile[0][1] - th, 0.0)
        p1a = (r1 * math.cos(a0), y1, r1 * math.sin(a0))
        p1b = (r1 * math.cos(a1), y1, r1 * math.sin(a1))
        p1a_in = (r1 * 0.97 * math.cos(a0), y1 - th, r1 * 0.97 * math.sin(a0))
        p1b_in = (r1 * 0.97 * math.cos(a1), y1 - th, r1 * 0.97 * math.sin(a1))
        panel_outer.append(([p_top, p1b, p1a], col, True))
        panel_faces.append(([p_top, p1b, p1a], col, True))
        panel_faces.append(([p_top_in, p1a_in, p1b_in], col, True))

        # Cuads intermedios de la cúpula
        for k in range(1, len(profile) - 1):
            ra, ya = profile[k]
            rb, yb = profile[k + 1]
            qa0 = (ra * math.cos(a0), ya, ra * math.sin(a0))
            qa1 = (ra * math.cos(a1), ya, ra * math.sin(a1))
            qb0 = (rb * math.cos(a0), yb, rb * math.sin(a0))
            qb1 = (rb * math.cos(a1), yb, rb * math.sin(a1))
            qa0_in = (ra * 0.97 * math.cos(a0), ya - th, ra * 0.97 * math.sin(a0))
            qa1_in = (ra * 0.97 * math.cos(a1), ya - th, ra * 0.97 * math.sin(a1))
            qb0_in = (rb * 0.97 * math.cos(a0), yb - th, rb * 0.97 * math.sin(a0))
            qb1_in = (rb * 0.97 * math.cos(a1), yb - th, rb * 0.97 * math.sin(a1))
            panel_outer.append(([qa0, qa1, qb1, qb0], col, True))
            panel_faces.append(([qa0, qa1, qb1, qb0], col, True))
            panel_faces.append(([qa0_in, qb0_in, qb1_in, qa1_in], col, True))

        # Faldón festoneado colgante
        r_rim, y_rim = profile[-1]
        e0 = (r_rim * math.cos(a0), y_rim, r_rim * math.sin(a0))
        e1 = (r_rim * math.cos(a1), y_rim, r_rim * math.sin(a1))
        v0 = (r_rim * 1.01 * math.cos(a0), valance_y + 0.04, r_rim * 1.01 * math.sin(a0))
        vm = (r_rim * 1.02 * math.cos(am), valance_y, r_rim * 1.02 * math.sin(am))
        v1 = (r_rim * 1.01 * math.cos(a1), valance_y + 0.04, r_rim * 1.01 * math.sin(a1))
        e0_in = (r_rim * 0.96 * math.cos(a0), y_rim - th, r_rim * 0.96 * math.sin(a0))
        e1_in = (r_rim * 0.96 * math.cos(a1), y_rim - th, r_rim * 0.96 * math.sin(a1))
        v0_in = (r_rim * 0.965 * math.cos(a0), valance_y + 0.04, r_rim * 0.965 * math.sin(a0))
        vm_in = (r_rim * 0.975 * math.cos(am), valance_y, r_rim * 0.975 * math.sin(am))
        v1_in = (r_rim * 0.965 * math.cos(a1), valance_y + 0.04, r_rim * 0.965 * math.sin(a1))
        panel_outer.append(([e0, e1, v1, vm, v0], col, False))
        panel_faces.append(([e0, e1, v1, vm, v0], col, False))
        panel_faces.append(([e1_in, e0_in, v0_in, vm_in, v1_in], col, False))

        outer_canopy.append(panel_outer)
        target.append(panel_faces)

    # Bolita de madera en la punta superior
    finial = uv_ellipsoid(0.0, 2.38, 0.0, 0.075, 0.068, 0.075, 'woodLight', 8, 5)
    rest_shapes.append(finial)
    # Contorno marrón solo en mástil, remate y caras exteriores de la cúpula (evita manchas en el faldón)
    rest_shapes.append(make_inverted_outline(rest_shapes[:4] + outer_canopy + [finial], width=0.012))
    return tint_shapes, rest_shapes


# --- 5. Toalla de playa (`beach_towel`) ---------------------------------------------------------

def build_beach_towel() -> tuple[list, list]:
    """Toalla de playa acolchada (`beach_towel_tint`) con franjas crema, flecos y almohadita enrollada en -Z."""
    tint_shapes = []
    rest_shapes = []

    # Cuerpo principal de la toalla: bordes redondeados y bisel suave (se siente como tela gruesa)
    tint_shapes.append(box(0.0, 0.0, 0.0, 0.96, 0.042, 1.72, 'white', chamfer=0.018, r=0.08, bottom=True))

    # Franjas tejidas crema cerca de ambos extremos
    for sz in (-0.64, 0.64):
        rest_shapes.append(box(0.0, 0.008, sz, 0.975, 0.040, 0.14, 'awningCream', chamfer=0.014, r=0.02))
    for sz in (-0.48, 0.48):
        rest_shapes.append(box(0.0, 0.012, sz, 0.97, 0.036, 0.055, 'awningCream', chamfer=0.010, r=0.01))

    # Flecos pequeños y tiernos en ambos bordes cortos (-Z y +Z)
    for side_z in (-0.89, 0.89):
        for i in range(-3, 4):
            fx = i * 0.125
            rest_shapes.append(box(fx, 0.0, side_z, 0.055, 0.022, 0.085, 'trim', chamfer=0.006, r=0.0))

    # Almohadita de playa enrollada en el extremo de la cabeza (-Z, donde apoya la cabeza al tomar sol)
    pillow_z = -0.62
    pillow = uv_ellipsoid(0.0, 0.095, pillow_z, 0.30, 0.085, 0.135, 'awningCream', segs=10, rings=6)
    rest_shapes.append(pillow)
    # Banda central teñida abrazando la almohadita (sin z-fighting)
    band = uv_ellipsoid(0.0, 0.096, pillow_z, 0.115, 0.094, 0.146, 'white', segs=10, rings=6)
    tint_shapes.append(band)

    rest_shapes.append(make_inverted_outline([tint_shapes[0], pillow], width=0.010))
    return tint_shapes, rest_shapes


# --- 6. Red de vóley playa (`beach_volleyball_net`) ---------------------------------------------

def build_beach_volleyball_net() -> list:
    """Cancha y red de vóley playa cozy: postes torneados con remates coral, tensores, red y líneas redondeadas."""
    shapes = []

    # Dos postes de madera en z = ±1.65 (coincide con PIECE_BOXES.beach_volleyball_net)
    for pz in (-1.65, 1.65):
        sign = -1 if pz < 0 else 1
        # Base de soporte en la arena
        shapes.append(transform(frustum(0.12, 0.09, 0.00, 0.10, 'stoneBase', 8, True, True), move(0.0, 0.0, pz)))
        # Poste redondeado de madera cálida
        shapes.append(transform(frustum(0.068, 0.058, 0.08, 1.66, 'benchWood', 8, True, True), move(0.0, 0.0, pz)))
        # Anillo dorado y remate esférico coral
        shapes.append(torus_ring(0.0, 1.68, pz, 0.065, 0.018, 'brassGold', 8, 5))
        shapes.append(uv_ellipsoid(0.0, 1.80, pz, 0.088, 0.085, 0.088, 'awningCoral', 8, 5))
        # Cuerda tensora diagonal + estaca de madera en la arena
        stake_z = pz + sign * 0.58
        shapes.append(_tube_segment(Vector((0.0, 1.56, pz)), Vector((0.0, 0.08, stake_z)),
                                    0.016, 0.016, 'trim', segs=5, smooth=False))
        shapes.append(box(0.0, 0.0, stake_z, 0.08, 0.16, 0.08, 'woodDark', chamfer=0.015, r=0.02))

    # Bandas superior e inferior de lona crema con detalles coral en los extremos
    shapes.append(box(0.0, 1.56, 0.0, 0.065, 0.105, 3.22, 'awningCream', chamfer=0.018, r=0.015, bottom=True))
    shapes.append(box(0.0, 0.94, 0.0, 0.052, 0.065, 3.22, 'awningCream', chamfer=0.014, r=0.012, bottom=True))
    for end_z in (-1.52, 1.52):
        shapes.append(box(0.0, 0.95, end_z, 0.068, 0.70, 0.09, 'awningCoral', chamfer=0.016, r=0.015))

    # Malla interior limpia y legible
    for hy in (1.12, 1.28, 1.44):
        shapes.append(box(0.0, hy, 0.0, 0.028, 0.028, 3.16, 'trim', chamfer=0.0, bottom=True))
    for i in range(-5, 6):
        shapes.append(box(0.0, 0.98, i * 0.27, 0.028, 0.60, 0.028, 'trim', chamfer=0.0))

    # Líneas de cancha sobre la arena (5.0 m × 3.3 m) con esquineros crema
    line_w = 0.075
    line_h = 0.024
    shapes.append(box(-2.45, 0.0, 0.0, line_w, line_h, 3.32, 'awningCoral', chamfer=0.008))
    shapes.append(box(2.45, 0.0, 0.0, line_w, line_h, 3.32, 'awningCoral', chamfer=0.008))
    shapes.append(box(0.0, 0.0, -1.65, 4.96, line_h, line_w, 'awningCoral', chamfer=0.008))
    shapes.append(box(0.0, 0.0, 1.65, 4.96, line_h, line_w, 'awningCoral', chamfer=0.008))
    for cx in (-2.45, 2.45):
        for cz in (-1.65, 1.65):
            shapes.append(uv_ellipsoid(cx, 0.032, cz, 0.065, 0.035, 0.065, 'awningCream', 6, 4))

    # Contorno marrón solo en postes, remates y bandas principales (evita engrosar los hilos finos)
    shapes.append(make_inverted_outline(shapes[:16], width=0.010))
    return shapes


# --- 7. Árbol otoñal (`tree_autumn`) ------------------------------------------------------------

def build_tree_autumn() -> list:
    """Árbol otoñal cozy estilo diorama: raíces suaves, tronco orgánico, 3 ramas y copa esponjosa de 6 nubes cálidas."""
    shapes = [
        # Base con raíz acampanada y collarín de tierra/pasto
        frustum(0.28, 0.19, 0.00, 0.22, 'woodDark', 8, True, False),
        frustum(0.19, 0.125, 0.20, 1.25, 'trunk', 8, True, False),
    ]
    # Pequeñas raíces redondeadas saliendo hacia el suelo
    for ang in (30, 150, 270):
        rad = math.radians(ang)
        rx, rz = math.cos(rad) * 0.22, math.sin(rad) * 0.22
        shapes.append(uv_ellipsoid(rx, 0.07, rz, 0.11, 0.07, 0.11, 'woodDark', 6, 4))

    # 3 ramas visibles sosteniendo los racimos de la copa
    for spin, tilt in ((25, 36), (145, 34), (265, 35)):
        branch = frustum(0.075, 0.048, 0.0, 0.68, 'trunk', 6, True, False)
        shapes.append(transform(branch, move(0.0, 1.02, 0.0) @ rot_y(spin) @ rot_z(-tilt)))

    # Copa esponjosa de 6 puffs redondeados en gradiente cálido otoñal (referencia tree_lamp.jpg)
    shapes += [
        blob(-0.56, 1.78, 0.34, 0.68, 'foliage', 0.90, 2),
        blob(0.56, 1.76, 0.32, 0.67, 'foliageCoral', 0.90, 2),
        blob(0.04, 1.82, -0.48, 0.68, 'foliage', 0.90, 2),
        blob(-0.32, 2.18, -0.10, 0.58, 'foliageCoral', 0.92, 2),
        blob(0.32, 2.20, 0.06, 0.56, 'foliageLight', 0.92, 2),
        blob(0.00, 2.48, 0.02, 0.68, 'foliageLight', 0.88, 2),
    ]

    # Detallito tierno: 3 hojitas/florecitas caídas cerca del tronco
    for fx, fz, col in ((-0.34, 0.28, 'foliageCoral'), (0.32, 0.22, 'flower'), (0.10, -0.34, 'foliageLight')):
        shapes.append(uv_ellipsoid(fx, 0.035, fz, 0.085, 0.038, 0.085, col, 6, 4))

    shapes.append(make_inverted_outline(shapes, width=0.014))
    return shapes


# --- 8. Valla de granja (`farm_fence`) ----------------------------------------------------------

def build_farm_fence() -> list:
    """Tramo de cerca rústica cozy (2,85 m): 3 postes biselados con sombrerito, 2 rieles, clavos y matitas."""
    shapes = []

    # 2 rieles horizontales biselados
    shapes.append(box(0.0, 0.30, 0.0, 2.86, 0.115, 0.075, 'woodLight', chamfer=0.02, r=0.015, bottom=True))
    shapes.append(box(0.0, 0.62, 0.0, 2.86, 0.115, 0.075, 'benchWood', chamfer=0.02, r=0.015, bottom=True))

    # 3 postes robustos redondeados con tapa piramidal/biselada y pernos metálicos
    for px in (-1.36, 0.0, 1.36):
        shapes.append(box(px, 0.0, 0.0, 0.16, 0.84, 0.16, 'benchWood', chamfer=0.025, r=0.035))
        shapes.append(box(px, 0.82, 0.0, 0.19, 0.07, 0.19, 'woodDark', chamfer=0.025, r=0.04, bottom=True))
        for ry in (0.36, 0.68):
            shapes.append(uv_ellipsoid(px, ry, 0.085, 0.022, 0.022, 0.015, 'metalDark', 6, 4))
            shapes.append(uv_ellipsoid(px, ry, -0.085, 0.022, 0.022, 0.015, 'metalDark', 6, 4))

    # Dos pequeñas matitas de pasto en la base de los postes laterales
    for gx, gz in ((-1.26, 0.12), (1.28, -0.11)):
        shapes.append(uv_ellipsoid(gx, 0.07, gz, 0.12, 0.07, 0.10, 'bushGreen', 6, 4))

    shapes.append(make_inverted_outline(shapes, width=0.011))
    return shapes


# --- 9. Elementos del potrero (`farm_pasture`) --------------------------------------------------

def build_farm_pasture() -> list:
    """Fardos de heno dorados con cuerdas y bebedero rústico de madera con agua celeste."""
    shapes = []

    # Dos fardos de heno gorditos con esquinas redondeadas y ataduras de cuerda marrón
    bales = [
        (-1.85, 0.0, -1.85, 0.92, 0.56, 0.66, 8),
        (-1.12, 0.0, -2.05, 0.66, 0.52, 0.88, -12),
        (-1.58, 0.52, -1.96, 0.78, 0.46, 0.58, 22),  # tercer fardo pequeño encima
    ]
    for bx, by, bz, bw, bh, bd, deg in bales:
        bale = [box(0.0, 0.0, 0.0, bw, bh, bd, 'hay', chamfer=0.06, r=0.09, bottom=True)]
        # Dos tiras de cuerda abrazando el fardo a ras del bisel
        for off in (-bw * 0.24, bw * 0.24):
            bale.append(box(off, 0.0, 0.0, 0.045, bh + 0.008, bd + 0.012, 'woodDark', chamfer=0.055, r=0.02))
        m = move(bx, by, bz) @ rot_y(deg)
        for s in bale:
            shapes.append(transform(s, m))

    # Bebedero de madera con patas, tablones, aros de hierro y agua brillante
    tx, tz = 1.80, -2.15
    # Patas
    for lx in (-0.46, 0.46):
        shapes.append(box(tx + lx, 0.0, tz, 0.12, 0.12, 0.52, 'woodDark', chamfer=0.02, r=0.02))
    # Caja exterior y bordes del bebedero
    shapes.append(box(tx, 0.08, tz, 1.24, 0.30, 0.58, 'benchWood', chamfer=0.025, r=0.05, bottom=True))
    # Aros de hierro oscuro abrazando la tina
    for lx in (-0.42, 0.42):
        shapes.append(box(tx + lx, 0.10, tz, 0.06, 0.26, 0.605, 'metalDark', chamfer=0.012, r=0.02))
    # Superficie de agua pastel + destello de espuma
    shapes.append(box(tx, 0.32, tz, 1.06, 0.075, 0.42, 'oceanWater', chamfer=0.012, r=0.04))
    shapes.append(uv_ellipsoid(tx - 0.18, 0.40, tz + 0.04, 0.22, 0.012, 0.08, 'oceanFoam', 6, 4))

    shapes.append(make_inverted_outline(shapes[:-2], width=0.012))
    return shapes
