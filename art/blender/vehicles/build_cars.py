"""(Blender) Modela los 5 vehículos de 4 ruedas cozy low-poly en art/blender/vehicles/cars.blend:
  1. car_compact     — Auto compacto retro (Mini hatchback redondeado, techo crema, faros redondos).
  2. car_van         — Camioneta Cozy tipo Combi (dos tonos menta/crema, frente en V, portaequipajes).
  3. car_pickup      — Mini Pickup retro (cabina redondeada, caja abierta con barandas de madera y cajitas).
  4. car_convertible — Descapotable / Roadster chibi (cabina abierta, asientos caramelo, capota plegada).
  5. car_police      — Patrulla de policía cozy (crema y azul pastel, estrella lateral, tumbaburros y sirena).

Directrices del gato (CLAUDE.md / art/GUIA_PERSONAJE_BLENDER.md):
  - Formas redondeadas y suaves, ≤ 5000 tris por vehículo (apuntando a ~2400–3800 tris).
  - Colores planos de la paleta pastel cálida.
  - Origen en el suelo (min Z = 0 en Blender → min Y = 0 en glTF), mirando a -Y (→ +Z en glTF).
  - Nodos estándar por colección:
      body, body_tint, wheel_fl, wheel_fr, wheel_rl, wheel_rr (+ siren en car_police).
"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_BLEND = Path(__file__).resolve().parent / 'cars.blend'

COLORS = {
    'compact_tint': '#F2A699',      # coral durazno pastel
    'van_tint': '#9FD4BD',          # menta pastel
    'pickup_tint': '#E8A088',       # terracota suave
    'convertible_tint': '#F4A8BE',  # rosa frutilla pastel
    'police_body': '#FFF6EA',       # crema patrulla
    'police_blue': '#6F8FCF',       # azul pastel policía
    'siren_pink': '#FF9EC8',        # sirena rosa pastel
    'siren_blue': '#8FD3FF',        # sirena celeste pastel
    'trim': '#FFF6EA',              # crema claro (techos, paragolpes, llantas, parrilla)
    'trim_warm': '#F3E5D0',         # crema cálido secundario
    'glass': '#A9D0E2',             # vidrios celeste pastel
    'tire': '#4E4441',              # neumático carbón cálido
    'hub': '#8D827C',               # buje / detalles metálicos suaves
    'dark': '#5D534F',              # interior piso / bajos oscuros
    'seat': '#8C6652',              # cuero caramelo
    'wood': '#C99A6B',              # madera barandas pickup
    'crate_a': '#E3B982',           # cajita madera clara
    'crate_b': '#F2A699',           # cajita pastel coral
    'headlight': '#FFE29A',         # faros y estrella policía
    'taillight': '#F07B7B',         # luces traseras coral
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


MATS: dict[str, bpy.types.Material] = {}


def get_mat(name: str) -> bpy.types.Material:
    if name not in MATS:
        m = bpy.data.materials.new(name=f'mat_{name}')
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = hex_rgba(COLORS[name])
            bsdf.inputs['Roughness'].default_value = 0.95
            if 'Specular IOR Level' in bsdf.inputs:
                bsdf.inputs['Specular IOR Level'].default_value = 0.05
        MATS[name] = m
    return MATS[name]


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def new_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def _finish(bm: bmesh.types.BMesh, name: str, mat_name: str) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(get_mat(mat_name))
    return bpy.data.objects.new(name, mesh)


def make_rounded_box(
    name: str,
    mat: str,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    bevel: float = 0.08,
    bevel_segs: int = 2,
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    top_taper: tuple[float, float] = (1.0, 1.0),
) -> bpy.types.Object:
    """Caja redondeada con estrechamiento opcional en la parte superior (`top_taper = (tx, ty)`)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=bm.verts)
    if top_taper != (1.0, 1.0):
        tx, ty = top_taper
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= tx
                v.co.y *= ty
    b = min(bevel, min(size) * 0.44)
    if b > 1e-4:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=b,
            segments=bevel_segs,
            profile=0.5,
            affect='EDGES',
            clamp_overlap=True,
        )
    rot_m = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ').to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rot_m, verts=bm.verts)
    return _finish(bm, name, mat)


def make_ellipsoid(
    name: str,
    mat: str,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    segs: int = 12,
    rings: int = 8,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    scale_m = Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    rot_m = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ').to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ rot_m @ scale_m, verts=bm.verts)
    return _finish(bm, name, mat)


def make_cylinder(
    name: str,
    mat: str,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segs: int = 10,
    cap_bevel: float = 0.0,
) -> bpy.types.Object:
    if r1 is None:
        r1 = r0
    v0, v1 = Vector(p0), Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return make_ellipsoid(name, mat, p0, (r0, r0, r0), segs=8, rings=6)
    mid = (v0 + v1) * 0.5
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=length)
    if cap_bevel > 1e-4:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        if cap_edges:
            bmesh.ops.bevel(
                bm, geom=cap_edges, offset=min(cap_bevel, min(r0, r1) * 0.35, length * 0.25),
                segments=1, profile=0.5, affect='EDGES', clamp_overlap=True,
            )
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation(mid) @ quat.to_matrix().to_4x4(), verts=bm.verts)
    return _finish(bm, name, mat)


def make_star_badge(
    name: str,
    mat: str,
    center: tuple[float, float, float],
    r_outer: float,
    r_inner: float,
    thickness: float,
    side_sign: int,
) -> bpy.types.Object:
    """Estrellita de 5 puntas extruida en el plano YZ (para las puertas de la patrulla)."""
    bm = bmesh.new()
    cx, cy, cz = center
    hx = thickness * 0.5
    front_v = []
    back_v = []
    for i in range(10):
        ang = math.radians(90 + i * 36)
        r = r_outer if i % 2 == 0 else r_inner
        py = cy + math.cos(ang) * r
        pz = cz + math.sin(ang) * r
        front_v.append(bm.verts.new((cx + side_sign * hx, py, pz)))
        back_v.append(bm.verts.new((cx - side_sign * hx, py, pz)))
    bm.faces.new(front_v if side_sign > 0 else list(reversed(front_v)))
    bm.faces.new(list(reversed(back_v)) if side_sign > 0 else back_v)
    for i in range(10):
        ni = (i + 1) % 10
        if side_sign > 0:
            bm.faces.new((front_v[i], back_v[i], back_v[ni], front_v[ni]))
        else:
            bm.faces.new((front_v[ni], back_v[ni], back_v[i], front_v[i]))
    return _finish(bm, name, mat)


def make_wheel(name: str, radius: float, width: float) -> bpy.types.Object:
    """Rueda gordita estilo chibi centrada en (0, 0, 0), eje X."""
    parts: list[bpy.types.Object] = []
    minor_r = width * 0.45
    major_r = radius - minor_r
    u_segs = 14
    v_segs = 7
    bm = bmesh.new()
    rings = []
    for i in range(u_segs):
        u = 2.0 * math.pi * i / u_segs
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(v_segs):
            v = 2.0 * math.pi * j / v_segs
            rr = major_r + minor_r * math.cos(v)
            xx = (width * 0.5) * math.sin(v)
            ring.append(bm.verts.new((xx, rr * cu, rr * su)))
        rings.append(ring)
    for i in range(u_segs):
        ni = (i + 1) % u_segs
        for j in range(v_segs):
            nj = (j + 1) % v_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    parts.append(_finish(bm, f'{name}_tire', 'tire'))

    rim_r = radius * 0.58
    rim_w = width * 0.80
    parts.append(make_cylinder(f'{name}_rim', 'trim', (-rim_w * 0.5, 0, 0), (rim_w * 0.5, 0, 0), rim_r, rim_r, segs=12, cap_bevel=0.015))
    return join_objects(parts, name)


def add_four_wheels(
    col: bpy.types.Collection,
    prefix: str,
    track_half_w: float,
    front_z: float,
    rear_z: float,
    radius: float,
    width: float,
) -> None:
    """Coloca las 4 ruedas en Blender (-Y = frente → +Z en glTF)."""
    specs = [
        ('wheel_fl', -track_half_w, -front_z),
        ('wheel_fr', track_half_w, -front_z),
        ('wheel_rl', -track_half_w, -rear_z),
        ('wheel_rr', track_half_w, -rear_z),
    ]
    for role, x, y in specs:
        w = make_wheel(f'{prefix}__{role}', radius, width)
        w.location = (x, y, radius)
        col.objects.link(w)


def add_headlights_and_taillights(
    body_parts: list[bpy.types.Object],
    x_off: float,
    front_y: float,
    rear_y: float,
    head_z: float,
    tail_z: float,
    head_r: float = 0.135,
) -> None:
    for side in (-1, 1):
        # Faros redondos adelante (-Y) con bisel crema.
        body_parts.append(
            make_cylinder(
                f'head_bezel_{side}', 'trim',
                (side * x_off, front_y + 0.04, head_z),
                (side * x_off, front_y - 0.03, head_z),
                head_r * 1.12, head_r * 1.05, segs=12, cap_bevel=0.014,
            )
        )
        body_parts.append(
            make_ellipsoid(
                f'head_lens_{side}', 'headlight',
                (side * x_off, front_y - 0.035, head_z),
                (head_r * 0.92, 0.035, head_r * 0.92), segs=10, rings=6,
            )
        )
        # Luces traseras (+Y) coral redondeadas.
        body_parts.append(
            make_rounded_box(
                f'tail_{side}', 'taillight',
                (side * x_off, rear_y + 0.02, tail_z),
                (0.18, 0.07, 0.14), bevel=0.028, bevel_segs=1,
            )
        )


def add_side_mirrors(
    parts: list[bpy.types.Object],
    mat: str,
    x_base: float,
    y_pos: float,
    z_pos: float,
) -> None:
    for side in (-1, 1):
        parts.append(make_cylinder(f'm_stem_{side}', mat, (side * x_base, y_pos, z_pos), (side * (x_base + 0.12), y_pos, z_pos + 0.05), 0.024, segs=6))
        parts.append(make_ellipsoid(f'm_head_{side}', mat, (side * (x_base + 0.15), y_pos, z_pos + 0.06), (0.07, 0.045, 0.06), segs=10, rings=6))


def join_objects(objs: list[bpy.types.Object], name: str) -> bpy.types.Object:
    scene_col = bpy.context.scene.collection
    for o in objs:
        if o.name not in scene_col.objects:
            scene_col.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    scene_col.objects.unlink(joined)
    return joined


# ==============================================================================================
# 1. AUTO COMPACTO RETRO (`car_compact` — Mini hatchback redondeado)
# ==============================================================================================
def build_car_compact() -> None:
    col = new_collection('car_compact')
    tint = 'compact_tint'
    body_tint: list[bpy.types.Object] = []
    body: list[bpy.types.Object] = []

    # Carrocería inferior gordita + cabina redondeada (tipo Mini).
    body_tint.append(make_rounded_box('lower_body', tint, (0, 0.04, 0.56), (1.52, 2.74, 0.60), bevel=0.14, bevel_segs=2, top_taper=(0.96, 0.96)))

    # Cabina redondeada (más angosta arriba, tipo Mini).
    body_tint.append(make_rounded_box('cabin', tint, (0, 0.24, 1.04), (1.36, 1.62, 0.54), bevel=0.12, bevel_segs=2, top_taper=(0.82, 0.84)))
    # Techo crema redondeado.
    body.append(make_rounded_box('roof_cap', 'trim', (0, 0.26, 1.32), (1.16, 1.40, 0.11), bevel=0.05, bevel_segs=2))

    # Vidrios celeste pastel (sobresalen 0.02 m fuera de los pilares para verse nítidos).
    body.append(make_rounded_box('win_fb', 'glass', (0, 0.24, 1.04), (0.98, 1.66, 0.34), bevel=0.035, bevel_segs=1, top_taper=(0.82, 0.84)))
    body.append(make_rounded_box('win_lr', 'glass', (0, 0.25, 1.04), (1.40, 1.18, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.82, 0.86)))

    # Paragolpes crema delantero y trasero + parrilla ovalada crema.
    body.append(make_rounded_box('bumper_f', 'trim', (0, -1.36, 0.34), (1.46, 0.18, 0.14), bevel=0.055, bevel_segs=2))
    body.append(make_rounded_box('bumper_r', 'trim', (0, 1.42, 0.34), (1.44, 0.18, 0.14), bevel=0.055, bevel_segs=2))
    body.append(make_rounded_box('grille', 'trim', (0, -1.33, 0.50), (0.64, 0.10, 0.18), bevel=0.045, bevel_segs=1))

    # Manijas de puertas crema + espejitos redondos.
    for side in (-1, 1):
        body.append(make_rounded_box(f'handle_{side}', 'trim', (side * 0.76, 0.08, 0.74), (0.04, 0.16, 0.045), bevel=0.015, bevel_segs=1))
    add_side_mirrors(body, 'trim', 0.70, -0.36, 0.86)
    add_headlights_and_taillights(body, 0.50, -1.32, 1.38, 0.62, 0.58, head_r=0.14)

    col.objects.link(join_objects(body_tint, 'car_compact__body_tint'))
    col.objects.link(join_objects(body, 'car_compact__body'))
    add_four_wheels(col, 'car_compact', 0.74, 0.88, -0.88, 0.28, 0.21)


# ==============================================================================================
# 2. CAMIONETA COZY TIPO COMBI (`car_van` — dos tonos + frente en V + portaequipajes)
# ==============================================================================================
def build_car_van() -> None:
    col = new_collection('car_van')
    tint = 'van_tint'
    body_tint: list[bpy.types.Object] = []
    body: list[bpy.types.Object] = []

    # Mitad inferior teñible (menta pastel) bien redondeada.
    body_tint.append(make_rounded_box('lower_van', tint, (0, 0.0, 0.58), (1.58, 3.06, 0.64), bevel=0.14, bevel_segs=2))
    # Mitad superior crema (cabina panorámica redondeada).
    body.append(make_rounded_box('upper_van', 'trim', (0, 0.02, 1.14), (1.52, 2.94, 0.62), bevel=0.16, bevel_segs=2, top_taper=(0.90, 0.92)))

    # Acabado frontal en V crema + emblema circular crema.
    body.append(make_ellipsoid('nose_v', 'trim', (0, -1.49, 0.68), (0.36, 0.08, 0.28), segs=10, rings=6))
    body.append(make_cylinder('badge', 'trim_warm', (0, -1.53, 0.74), (0, -1.58, 0.74), 0.11, 0.10, segs=12, cap_bevel=0.015))

    # Ventanas panorámicas celeste pastel (sobresalen 0.02 m fuera de la cabina).
    body.append(make_rounded_box('win_fb', 'glass', (0, 0.02, 1.13), (1.18, 2.98, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.90, 0.92)))
    body.append(make_rounded_box('win_side_f', 'glass', (0, -0.78, 1.13), (1.56, 0.78, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.90, 0.96)))
    body.append(make_rounded_box('win_side_r', 'glass', (0, 0.56, 1.13), (1.56, 1.36, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.90, 0.96)))

    # Paragolpes crema gorditos.
    body.append(make_rounded_box('bumper_f', 'trim', (0, -1.54, 0.32), (1.54, 0.18, 0.15), bevel=0.055, bevel_segs=2))
    body.append(make_rounded_box('bumper_r', 'trim', (0, 1.54, 0.32), (1.54, 0.18, 0.15), bevel=0.055, bevel_segs=2))

    # Portaequipajes crema sobre el techo.
    rz = 1.56
    for side in (-1, 1):
        body.append(make_cylinder(f'rack_l_{side}', 'trim_warm', (side * 0.54, -0.75, rz), (side * 0.54, 0.92, rz), 0.028, segs=8))
        for ly in (-0.65, 0.12, 0.82):
            body.append(make_cylinder(f'rack_leg_{side}_{ly:.1f}', 'trim_warm', (side * 0.56, ly, 1.40), (side * 0.54, ly, rz), 0.022, segs=6))
    for ly in (-0.75, 0.08, 0.92):
        body.append(make_cylinder(f'rack_c_{ly:.1f}', 'trim_warm', (-0.54, ly, rz), (0.54, ly, rz), 0.026, segs=8))

    add_headlights_and_taillights(body, 0.50, -1.50, 1.51, 0.58, 0.54, head_r=0.145)

    col.objects.link(join_objects(body_tint, 'car_van__body_tint'))
    col.objects.link(join_objects(body, 'car_van__body'))
    add_four_wheels(col, 'car_van', 0.76, 0.96, -0.96, 0.29, 0.22)


# ==============================================================================================
# 3. MINI PICKUP RETRO (`car_pickup` — cabina redondeada + caja con barandas de madera y cajitas)
# ==============================================================================================
def build_car_pickup() -> None:
    col = new_collection('car_pickup')
    tint = 'pickup_tint'
    body_tint: list[bpy.types.Object] = []
    body: list[bpy.types.Object] = []

    # Trompa + cabina redondeada adelante.
    body_tint.append(make_rounded_box('hood', tint, (0, -0.96, 0.62), (1.46, 0.96, 0.56), bevel=0.14, bevel_segs=2, top_taper=(0.92, 0.92)))
    body_tint.append(make_rounded_box('cab_base', tint, (0, -0.22, 0.60), (1.54, 0.98, 0.62), bevel=0.12, bevel_segs=2))
    body_tint.append(make_rounded_box('cab_top', tint, (0, -0.18, 1.12), (1.40, 0.92, 0.54), bevel=0.11, bevel_segs=2, top_taper=(0.86, 0.86)))
    body.append(make_rounded_box('roof_cap', 'trim', (0, -0.17, 1.39), (1.18, 0.76, 0.09), bevel=0.04, bevel_segs=2))

    # Vidrios de la cabina (sobresalen 0.02 m).
    body.append(make_rounded_box('win_fb', 'glass', (0, -0.18, 1.12), (1.06, 0.96, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.86, 0.86)))
    body.append(make_rounded_box('win_lr', 'glass', (0, -0.18, 1.12), (1.44, 0.54, 0.31), bevel=0.035, bevel_segs=1, top_taper=(0.86, 0.92)))

    # Caja trasera abierta (piso + laterales + portón trasero).
    body_tint.append(make_rounded_box('bed_floor', tint, (0, 0.86, 0.42), (1.50, 1.24, 0.24), bevel=0.06, bevel_segs=1))
    for side in (-1, 1):
        body_tint.append(make_rounded_box(f'bed_side_{side}', tint, (side * 0.69, 0.86, 0.66), (0.14, 1.24, 0.38), bevel=0.04, bevel_segs=1))
    body_tint.append(make_rounded_box('bed_tail', tint, (0, 1.42, 0.66), (1.50, 0.14, 0.38), bevel=0.04, bevel_segs=1))
    body.append(make_rounded_box('bed_liner', 'wood', (0, 0.84, 0.54), (1.24, 1.08, 0.05), bevel=0.015, bevel_segs=1))

    # Barandas de madera caramelo en los costados de la caja.
    for side in (-1, 1):
        for py in (0.40, 0.86, 1.32):
            body.append(make_rounded_box(f'post_{side}_{py:.1f}', 'wood', (side * 0.68, py, 0.98), (0.055, 0.055, 0.32), bevel=0.015, bevel_segs=1))
        for rz in (0.93, 1.07):
            body.append(make_rounded_box(f'rail_{side}_{rz:.2f}', 'wood', (side * 0.69, 0.86, rz), (0.045, 1.16, 0.065), bevel=0.015, bevel_segs=1))

    # Dos cajitas cozy en la caja.
    body.append(make_rounded_box('crate_1', 'crate_a', (-0.24, 0.72, 0.82), (0.48, 0.48, 0.48), bevel=0.04, bevel_segs=1, rot_deg=(0, 0, 8)))
    body.append(make_rounded_box('crate_2', 'crate_b', (0.28, 1.00, 0.76), (0.42, 0.44, 0.36), bevel=0.04, bevel_segs=1, rot_deg=(0, 0, -10)))

    # Parrilla y paragolpes crema + espejos + luces.
    body.append(make_rounded_box('bumper_f', 'trim', (0, -1.48, 0.35), (1.48, 0.18, 0.15), bevel=0.055, bevel_segs=2))
    body.append(make_rounded_box('bumper_r', 'trim', (0, 1.52, 0.36), (1.48, 0.18, 0.15), bevel=0.055, bevel_segs=2))
    body.append(make_rounded_box('grille', 'trim', (0, -1.43, 0.56), (0.68, 0.10, 0.20), bevel=0.045, bevel_segs=1))
    add_side_mirrors(body_tint, tint, 0.72, -0.50, 0.96)
    add_headlights_and_taillights(body, 0.50, -1.42, 1.48, 0.64, 0.66, head_r=0.14)

    col.objects.link(join_objects(body_tint, 'car_pickup__body_tint'))
    col.objects.link(join_objects(body, 'car_pickup__body'))
    add_four_wheels(col, 'car_pickup', 0.76, 0.94, -0.92, 0.30, 0.22)


# ==============================================================================================
# 4. DESCAPOTABLE / ROADSTER CHIBI (`car_convertible` — cabina abierta + asientos caramelo)
# ==============================================================================================
def build_car_convertible() -> None:
    col = new_collection('car_convertible')
    tint = 'convertible_tint'
    body_tint: list[bpy.types.Object] = []
    body: list[bpy.types.Object] = []

    # Cuerpo principal deportivo redondeado (frente + cola + costados dejando hueco de cabina).
    body_tint.append(make_rounded_box('chassis_floor', tint, (0, 0.0, 0.40), (1.50, 2.74, 0.34), bevel=0.10, bevel_segs=2))
    body_tint.append(make_rounded_box('hood', tint, (0, -0.84, 0.60), (1.46, 1.06, 0.38), bevel=0.14, bevel_segs=2, top_taper=(0.94, 0.94)))
    body_tint.append(make_rounded_box('trunk', tint, (0, 0.92, 0.60), (1.46, 0.92, 0.38), bevel=0.14, bevel_segs=2, top_taper=(0.94, 0.94)))
    for side in (-1, 1):
        body_tint.append(make_rounded_box(f'door_{side}', tint, (side * 0.66, 0.06, 0.60), (0.20, 1.06, 0.36), bevel=0.07, bevel_segs=1))

    # Interior abierto: piso oscuro, 2 asientos caramelo, tablero y volante crema.
    body.append(make_rounded_box('cockpit_floor', 'dark', (0, 0.08, 0.48), (1.14, 0.92, 0.08), bevel=0.02, bevel_segs=1))
    for side in (-1, 1):
        body.append(make_ellipsoid(f'seat_c_{side}', 'seat', (side * 0.28, 0.20, 0.58), (0.22, 0.22, 0.09), segs=10, rings=6))
        body.append(make_rounded_box(f'seat_b_{side}', 'seat', (side * 0.28, 0.38, 0.78), (0.38, 0.14, 0.34), bevel=0.055, bevel_segs=1, rot_deg=(12, 0, 0)))
    body.append(make_cylinder('steer_col', 'dark', (-0.28, -0.34, 0.68), (-0.28, -0.14, 0.80), 0.032, segs=8))
    body.append(make_cylinder('steer_wheel', 'trim', (-0.28, -0.15, 0.80), (-0.28, -0.10, 0.83), 0.14, 0.14, segs=12, cap_bevel=0.015))

    # Capota plegada crema detrás de los asientos.
    body.append(make_rounded_box('soft_top', 'trim', (0, 0.64, 0.82), (1.22, 0.34, 0.16), bevel=0.065, bevel_segs=2))

    # Parabrisas inclinado celeste con marco crema.
    body.append(make_rounded_box('ws_frame', 'trim', (0, -0.44, 0.94), (1.30, 0.08, 0.40), bevel=0.035, bevel_segs=1, rot_deg=(-26, 0, 0)))
    body.append(make_rounded_box('ws_glass', 'glass', (0, -0.44, 0.94), (1.16, 0.09, 0.30), bevel=0.02, bevel_segs=1, rot_deg=(-26, 0, 0)))

    # Paragolpes, parrilla ovalada y escapes dobles crema.
    body.append(make_rounded_box('bumper_f', 'trim', (0, -1.40, 0.32), (1.46, 0.16, 0.13), bevel=0.05, bevel_segs=2))
    body.append(make_rounded_box('bumper_r', 'trim', (0, 1.40, 0.32), (1.46, 0.16, 0.13), bevel=0.05, bevel_segs=2))
    body.append(make_rounded_box('grille', 'trim', (0, -1.36, 0.48), (0.62, 0.08, 0.14), bevel=0.04, bevel_segs=1))
    for side in (-1, 1):
        body.append(make_cylinder(f'exh_{side}', 'trim_warm', (side * 0.36, 1.26, 0.25), (side * 0.36, 1.46, 0.25), 0.042, segs=8, cap_bevel=0.01))
    add_headlights_and_taillights(body, 0.50, -1.34, 1.36, 0.58, 0.56, head_r=0.14)

    col.objects.link(join_objects(body_tint, 'car_convertible__body_tint'))
    col.objects.link(join_objects(body, 'car_convertible__body'))
    add_four_wheels(col, 'car_convertible', 0.74, 0.88, -0.88, 0.27, 0.21)


# ==============================================================================================
# 5. PATRULLA DE POLICÍA COZY (`car_police` — sedán crema + azul pastel + estrella + sirena)
# ==============================================================================================
def build_car_police() -> None:
    col = new_collection('car_police')
    body_tint: list[bpy.types.Object] = []
    body: list[bpy.types.Object] = []

    # Sedán retro de 3 volúmenes redondeados (carrocería crema teñible por defecto `#FFF6EA`).
    body_tint.append(make_rounded_box('sedan_lower', 'police_body', (0, 0.0, 0.58), (1.54, 2.90, 0.58), bevel=0.13, bevel_segs=2, top_taper=(0.96, 0.96)))
    body_tint.append(make_rounded_box('sedan_cabin', 'police_body', (0, 0.08, 1.04), (1.36, 1.56, 0.52), bevel=0.12, bevel_segs=2, top_taper=(0.82, 0.82)))

    # Faldón inferior + franja lateral azul pastel policía + parrilla azul.
    body.append(make_rounded_box('blue_skirt', 'police_blue', (0, 0.0, 0.36), (1.58, 2.94, 0.18), bevel=0.055, bevel_segs=1))
    body.append(make_rounded_box('blue_stripe', 'police_blue', (0, 0.0, 0.64), (1.58, 2.86, 0.12), bevel=0.03, bevel_segs=1))
    body.append(make_rounded_box('grille_blue', 'police_blue', (0, -1.44, 0.52), (0.64, 0.08, 0.16), bevel=0.035, bevel_segs=1))

    # Estrellitas amarillas en las dos puertas delanteras.
    for side in (-1, 1):
        body.append(make_star_badge(f'star_{side}', 'headlight', (side * 0.79, 0.02, 0.64), 0.145, 0.068, 0.03, side))

    # Vidrios celeste pastel (sobresalen 0.02 m).
    body.append(make_rounded_box('win_fb', 'glass', (0, 0.08, 1.04), (0.98, 1.60, 0.32), bevel=0.035, bevel_segs=1, top_taper=(0.82, 0.82)))
    body.append(make_rounded_box('win_lr', 'glass', (0, 0.08, 1.04), (1.40, 1.14, 0.31), bevel=0.035, bevel_segs=1, top_taper=(0.82, 0.86)))

    # Tumbaburros (push-bumper) crema adelante.
    for side in (-1, 1):
        body.append(make_cylinder(f'push_v_{side}', 'trim', (side * 0.28, -1.52, 0.28), (side * 0.28, -1.52, 0.66), 0.035, segs=8, cap_bevel=0.01))
    body.append(make_cylinder('push_t', 'trim', (-0.28, -1.52, 0.62), (0.28, -1.52, 0.62), 0.032, segs=8))
    body.append(make_cylinder('push_m', 'trim', (-0.28, -1.52, 0.44), (0.28, -1.52, 0.44), 0.032, segs=8))

    add_side_mirrors(body, 'trim', 0.70, -0.34, 0.86)
    add_headlights_and_taillights(body, 0.52, -1.42, 1.44, 0.60, 0.58, head_r=0.14)

    col.objects.link(join_objects(body_tint, 'car_police__body_tint'))
    col.objects.link(join_objects(body, 'car_police__body'))

    # Sirena giratoria de juguete en el techo (nodo `siren` centrado en (0, 0.06, 1.34)).
    siren_parts: list[bpy.types.Object] = [
        make_rounded_box('siren_base', 'trim', (0, 0, 0.02), (0.64, 0.22, 0.07), bevel=0.025, bevel_segs=1),
        make_ellipsoid('siren_pink', 'siren_pink', (-0.20, 0, 0.11), (0.14, 0.10, 0.095), segs=12, rings=7),
        make_ellipsoid('siren_blue', 'siren_blue', (0.20, 0, 0.11), (0.14, 0.10, 0.095), segs=12, rings=7),
        make_rounded_box('siren_mid', 'trim', (0, 0, 0.10), (0.14, 0.16, 0.14), bevel=0.03, bevel_segs=1),
    ]
    siren_obj = join_objects(siren_parts, 'car_police__siren')
    siren_obj.location = (0.0, 0.06, 1.31)
    col.objects.link(siren_obj)

    add_four_wheels(col, 'car_police', 0.75, 0.90, -0.90, 0.28, 0.21)


def stats() -> dict[str, int]:
    out = {}
    for col in bpy.data.collections:
        tris = 0
        for obj in col.objects:
            if obj.type == 'MESH':
                obj.data.calc_loop_triangles()
                tris += len(obj.data.loop_triangles)
        out[col.name] = tris
    return out


def main() -> None:
    reset_scene()
    build_car_compact()
    build_car_van()
    build_car_pickup()
    build_car_convertible()
    build_car_police()
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print('BUILD', stats())


if __name__ == '__main__':
    main()
