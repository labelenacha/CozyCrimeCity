"""(Blender) Modela las 3 motos cozy low-poly en art/blender/vehicles/motos.blend:
  1. scooter      — Scooter Cozy retro italiana (Vespa redondeada, faro redondo, espejos, parrilla).
  2. moto_sport   — Moto Deportiva / Cafe Racer chibi (carenado frontal + cúpula celeste, tanque gota, colín).
  3. moto_cruiser — Moto Chopper / Cruiser retro (horquilla lanzada, manubrio alto, respaldo, alforjas, doble escape).

Directrices del gato (CLAUDE.md / art/GUIA_PERSONAJE_BLENDER.md):
  - Formas redondeadas y suaves (low-poly estilizado, ≤ 5000 tris por moto, apuntando a ~1800–3200 tris).
  - Materiales de colores planos de la paleta pastel cálida (sin sombras ni texturas ruidosas).
  - Origen en el suelo (min Z = 0 en Blender → min Y = 0 en glTF), mirando a -Y (→ +Z en glTF).
  - Jerarquía limpia por colección para animación y tinte por instancia en Three.js:
      body         (partes fijas sin tinte: asiento, motor, escapes, luz trasera, detalles crema)
      body_tint    (carrocería fija teñible por instancia con `vehicle.color`)
      steer        (Empty pivote de dirección en `(0, -frontAxleZ, 0)`)
        ├── steer_body  (horquilla, manubrio, puños, faro, espejos, cúpula)
        ├── steer_tint  (escudo / carenado / guardabarros delantero teñible)
        └── wheel_front (rueda delantera centrada en `(0, 0, wheelRadius)` local)
      wheel_rear   (rueda trasera centrada en `(0, -rearAxleZ, wheelRadius)`)

Uso (headless):
  flatpak run org.blender.Blender -b --factory-startup --python art/blender/vehicles/build_motos.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO = Path(__file__).resolve().parents[3]
OUT_BLEND = Path(__file__).resolve().parent / 'motos.blend'

# Paleta pastel cálida compartida con el juego y el gato.
COLORS = {
    'scooter_tint': '#FFE08A',   # amarillo manteca pastel
    'sport_tint': '#F29482',     # coral durazno pastel
    'cruiser_tint': '#9BC7D8',   # celeste retro pastel
    'seat': '#8C6652',           # cuero caramelo cálido
    'seat_dark': '#6E4D3C',      # sombra/costura cuero (alforjas / puños)
    'tire': '#4E4441',           # carbón cálido
    'rim': '#FFF6EA',            # crema claro
    'trim': '#FBF0DC',           # cromo / crema cálido
    'engine': '#8D827C',         # metal gris cálido suave
    'engine_dark': '#5D534F',    # chasis / puños oscuros
    'headlight': '#FFE29A',      # faro amarillo cálido
    'taillight': '#F07B7B',      # luz trasera coral
    'glass': '#A9D0E2',          # cúpula/parabrisas celeste pastel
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


# --- Constructores de primitivas suaves -------------------------------------------------------

def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def new_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def _finish_mesh(bm: bmesh.types.BMesh, name: str, mat_name: str) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(get_mat(mat_name))
    obj = bpy.data.objects.new(name, mesh)
    return obj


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
    trans_m = Matrix.Translation(center)
    bmesh.ops.transform(bm, matrix=trans_m @ rot_m @ scale_m, verts=bm.verts)
    return _finish_mesh(bm, name, mat)


def make_rounded_box(
    name: str,
    mat: str,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    bevel: float = 0.04,
    bevel_segs: int = 1,
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=bm.verts)
    max_b = min(size) * 0.45
    b = min(bevel, max_b)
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
    trans_m = Matrix.Translation(center)
    bmesh.ops.transform(bm, matrix=trans_m @ rot_m, verts=bm.verts)
    return _finish_mesh(bm, name, mat)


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
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return make_ellipsoid(name, mat, p0, (r0, r0, r0), segs=10, rings=8)
    mid = (v0 + v1) * 0.5
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    if cap_bevel > 1e-4:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        if cap_edges:
            bmesh.ops.bevel(
                bm,
                geom=cap_edges,
                offset=min(cap_bevel, min(r0, r1) * 0.4, length * 0.3),
                segments=1,
                profile=0.5,
                affect='EDGES',
                clamp_overlap=True,
            )
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation(mid) @ quat.to_matrix().to_4x4(), verts=bm.verts)
    return _finish_mesh(bm, name, mat)


def make_tube(
    name: str,
    mat: str,
    points: list[tuple[float, float, float]],
    radius: float,
    segs: int = 8,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Tubo redondeado suave siguiendo una polilínea 3D."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    rings = []
    prev_up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            tangent = (t1 + t2)
            tangent = tangent.normalized() if tangent.length > 1e-4 else t1
        if abs(tangent.dot(prev_up)) > 0.95:
            prev_up = Vector((1, 0, 0)) if abs(tangent.x) < 0.9 else Vector((0, 1, 0))
        right = tangent.cross(prev_up).normalized()
        up = right.cross(tangent).normalized()
        prev_up = up
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            offset = (right * math.cos(ang) + up * math.sin(ang)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))

    if cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    return _finish_mesh(bm, name, mat)


def make_fender_arc(
    name: str,
    mat: str,
    center_yz: tuple[float, float],
    radius: float,
    width: float,
    thickness: float,
    ang_start_deg: float,
    ang_end_deg: float,
    segs: int = 12,
) -> bpy.types.Object:
    """Guardabarros curvo alrededor de un eje X (en el plano YZ).
    Ángulo 0° = arriba (+Z), +90° = adelante (-Y), -90° = atrás (+Y).
    """
    bm = bmesh.new()
    cy, cz = center_yz
    hw = width * 0.5
    ht = thickness * 0.5
    # Perfil transversal redondeado (6 puntos formando un arco suave).
    profile = [
        (-hw, -ht * 0.6),
        (-hw * 0.82, ht * 0.7),
        (-hw * 0.35, ht),
        (hw * 0.35, ht),
        (hw * 0.82, ht * 0.7),
        (hw, -ht * 0.6),
        (hw * 0.65, -ht),
        (-hw * 0.65, -ht),
    ]
    n_p = len(profile)
    rings = []
    for i in range(segs + 1):
        t = i / segs
        ang = math.radians(ang_start_deg + (ang_end_deg - ang_start_deg) * t)
        # Dirección radial en YZ: 0° -> (0, +1), +90° -> (-1, 0)
        ry = -math.sin(ang)
        rz = math.cos(ang)
        # Estrechar suavemente en las puntas del guardabarros.
        end_taper = 0.78 + 0.22 * math.sin(t * math.pi)
        ring = []
        for px, pr in profile:
            r_cur = radius + pr
            x = px * end_taper
            y = cy + ry * r_cur
            z = cz + rz * r_cur
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_p):
            nj = (j + 1) % n_p
            bm.faces.new((r0[j], r0[nj], r1[nj], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return _finish_mesh(bm, name, mat)


def make_wheel(name: str, radius: float, width: float) -> bpy.types.Object:
    """Rueda gordita estilo chibi centrada en (0, 0, 0), eje X.
    Combina neumático tipo toro regordete, llanta crema y buje central.
    """
    parts: list[bpy.types.Object] = []

    # Neumático (toro elíptico alrededor del eje X).
    minor_r = width * 0.48
    major_r = radius - minor_r
    u_segs = 14
    v_segs = 8
    bm = bmesh.new()
    rings = []
    for i in range(u_segs):
        u = 2.0 * math.pi * i / u_segs
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(v_segs):
            v = 2.0 * math.pi * j / v_segs
            # Perfil ligeramente más ancho en la banda de rodadura
            rr = major_r + minor_r * math.cos(v)
            xx = (width * 0.5) * math.sin(v)
            ring.append(bm.verts.new((xx, rr * cu, rr * su)))
        rings.append(ring)
    for i in range(u_segs):
        ni = (i + 1) % u_segs
        for j in range(v_segs):
            nj = (j + 1) % v_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    parts.append(_finish_mesh(bm, f'{name}_tire', 'tire'))

    # Llanta crema redondeada.
    rim_r = radius * 0.58
    rim_w = width * 0.72
    parts.append(make_cylinder(f'{name}_rim', 'rim', (-rim_w * 0.5, 0, 0), (rim_w * 0.5, 0, 0), rim_r, rim_r, segs=12, cap_bevel=0.015))

    # Buje central oscuro.
    hub_r = radius * 0.24
    hub_w = width * 0.88
    parts.append(make_cylinder(f'{name}_hub', 'engine', (-hub_w * 0.5, 0, 0), (hub_w * 0.5, 0, 0), hub_r, hub_r, segs=10, cap_bevel=0.01))

    return join_objects(parts, name)


def join_objects(objs: list[bpy.types.Object], name: str) -> bpy.types.Object:
    """Une una lista de objetos mesh en uno solo preservando sus materiales y transformaciones."""
    if not objs:
        raise ValueError(f'join_objects({name}): lista vacía')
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


def link_to_collection(col: bpy.types.Collection, obj: bpy.types.Object) -> None:
    col.objects.link(obj)


# ==============================================================================================
# DISEÑO 1: SCOOTER COZY (Vespa retro italiana, gordita y tierna)
# ==============================================================================================
def build_scooter() -> None:
    col = new_collection('scooter')
    tint = 'scooter_tint'
    r = 0.22
    w = 0.15
    front_y = -0.54  # en Blender -Y = frente (+Z en glTF)
    rear_y = 0.52

    body_tint_parts: list[bpy.types.Object] = []
    body_parts: list[bpy.types.Object] = []

    # Piso redondeado (floorboard) + curva inferior hacia el escudo (conecta sin huecos).
    body_tint_parts.append(make_rounded_box('floor', tint, (0, -0.01, 0.22), (0.44, 0.78, 0.095), bevel=0.042))
    # Ribete de goma oscuro sobre el piso.
    body_parts.append(make_rounded_box('mat', 'seat', (0, 0.01, 0.272), (0.34, 0.48, 0.03), bevel=0.012))

    # Colín trasero abombado estilo Vespa (cuerpo central + 2 cachetes laterales redondeados).
    body_tint_parts.append(make_ellipsoid('rear_core', tint, (0, 0.42, 0.42), (0.23, 0.36, 0.21), rot_deg=(6, 0, 0), segs=14, rings=9))
    for side in (-1, 1):
        body_tint_parts.append(
            make_ellipsoid(
                f'cowl_{side}',
                tint,
                (side * 0.16, 0.45, 0.37),
                (0.11, 0.30, 0.16),
                rot_deg=(10, side * -8, side * 6),
                segs=12,
                rings=8,
            )
        )

    # Guardabarros trasero suave integrado bajo el colín.
    body_tint_parts.append(make_fender_arc('rear_fender', tint, (rear_y, r), r + 0.045, 0.22, 0.035, -75, 10, segs=10))

    # Motor / caballete bajo oscuro.
    body_parts.append(make_rounded_box('under_engine', 'engine_dark', (0, 0.30, 0.21), (0.20, 0.32, 0.12), bevel=0.04))

    # Asiento mullido caramelo redondeado.
    body_parts.append(make_ellipsoid('seat_main', 'seat', (0, 0.34, 0.61), (0.19, 0.29, 0.095), rot_deg=(4, 0, 0), segs=12, rings=8))
    body_parts.append(make_ellipsoid('seat_front', 'seat', (0, 0.16, 0.59), (0.15, 0.14, 0.075), segs=10, rings=7))

    # Parrilla portaequipajes trasera en crema.
    rack_pts = [
        (-0.11, 0.60, 0.56),
        (-0.12, 0.80, 0.58),
        (0.0, 0.82, 0.58),
        (0.12, 0.80, 0.58),
        (0.11, 0.60, 0.56),
    ]
    body_parts.append(make_tube('rack_outer', 'trim', rack_pts, 0.016, segs=8))
    body_parts.append(make_cylinder('rack_bar', 'trim', (-0.11, 0.71, 0.57), (0.11, 0.71, 0.57), 0.014, segs=8))
    for side in (-1, 1):
        body_parts.append(make_cylinder(f'rack_stay_{side}', 'trim', (side * 0.10, 0.68, 0.48), (side * 0.11, 0.74, 0.57), 0.013, segs=8))

    # Luz trasera redondita coral con bisel crema.
    body_parts.append(make_cylinder('tail_bezel', 'trim', (0, 0.73, 0.44), (0, 0.77, 0.45), 0.055, 0.05, segs=12))
    body_parts.append(make_ellipsoid('tail_lens', 'taillight', (0, 0.78, 0.455), (0.045, 0.032, 0.045), segs=12, rings=8))

    # Pequeño escape lateral derecho crema.
    body_parts.append(make_cylinder('exhaust', 'trim', (-0.17, 0.34, 0.20), (-0.18, 0.62, 0.24), 0.032, 0.042, segs=10, cap_bevel=0.01))

    body_tint_obj = join_objects(body_tint_parts, 'scooter__body_tint')
    body_obj = join_objects(body_parts, 'scooter__body')
    link_to_collection(col, body_tint_obj)
    link_to_collection(col, body_obj)

    # --- Conjunto de dirección (pivote en (0, front_y, 0)) ---
    steer_empty = bpy.data.objects.new('scooter__steer', None)
    steer_empty.location = (0.0, front_y, 0.0)
    link_to_collection(col, steer_empty)

    # Las coordenadas dentro de steer son locales respecto a (0, front_y, 0).
    steer_tint_parts: list[bpy.types.Object] = []
    steer_body_parts: list[bpy.types.Object] = []

    # Escudo delantero abombado y redondeado (inclinado hacia atrás).
    steer_tint_parts.append(
        make_rounded_box('leg_shield', tint, (0, 0.16, 0.52), (0.44, 0.13, 0.54), bevel=0.06, bevel_segs=2, rot_deg=(-16, 0, 0))
    )
    # Nariz/corbata frontal típica de Vespa.
    steer_tint_parts.append(
        make_ellipsoid('shield_nose', tint, (0, 0.08, 0.54), (0.09, 0.065, 0.22), rot_deg=(-16, 0, 0), segs=12, rings=8)
    )
    # Emblema crema en el escudo.
    steer_body_parts.append(make_ellipsoid('shield_badge', 'trim', (0, 0.03, 0.53), (0.045, 0.02, 0.055), rot_deg=(-16, 0, 0), segs=10, rings=8))

    # Guardabarros delantero gordito sobre la rueda.
    steer_tint_parts.append(make_fender_arc('front_fender', tint, (0.0, r), r + 0.05, 0.24, 0.045, -20, 75, segs=12))

    # Horquilla delantera crema.
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'fork_{side}', 'trim', (side * 0.09, 0.0, r), (side * 0.07, 0.10, 0.52), 0.022, segs=8))

    # Cabezal del manubrio redondeado (teñible) + faro redondo grande.
    steer_tint_parts.append(make_ellipsoid('head_pod', tint, (0, 0.19, 0.85), (0.17, 0.11, 0.095), segs=14, rings=10))
    steer_body_parts.append(make_cylinder('lamp_bezel', 'trim', (0, 0.11, 0.85), (0, 0.055, 0.85), 0.10, 0.095, segs=16, cap_bevel=0.012))
    steer_body_parts.append(make_ellipsoid('lamp_lens', 'headlight', (0, 0.05, 0.85), (0.085, 0.03, 0.085), segs=14, rings=8))

    # Manubrio + puños caramelo + espejitos redondos crema.
    steer_body_parts.append(make_cylinder('bar_l', 'trim', (-0.12, 0.21, 0.86), (-0.28, 0.25, 0.86), 0.022, segs=10))
    steer_body_parts.append(make_cylinder('bar_r', 'trim', (0.12, 0.21, 0.86), (0.28, 0.25, 0.86), 0.022, segs=10))
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'grip_{side}', 'seat', (side * 0.24, 0.24, 0.86), (side * 0.36, 0.27, 0.855), 0.029, segs=10, cap_bevel=0.01))
        # Tallo y espejo redondo tierno.
        steer_body_parts.append(make_cylinder(f'mirror_stem_{side}', 'trim', (side * 0.19, 0.22, 0.89), (side * 0.27, 0.23, 1.03), 0.011, segs=8))
        steer_body_parts.append(make_ellipsoid(f'mirror_{side}', 'trim', (side * 0.29, 0.23, 1.07), (0.055, 0.022, 0.055), segs=12, rings=8))

    steer_tint_obj = join_objects(steer_tint_parts, 'scooter__steer_tint')
    steer_body_obj = join_objects(steer_body_parts, 'scooter__steer_body')
    steer_tint_obj.parent = steer_empty
    steer_body_obj.parent = steer_empty
    link_to_collection(col, steer_tint_obj)
    link_to_collection(col, steer_body_obj)

    # Ruedas.
    wf = make_wheel('scooter__wheel_front', r, w)
    wf.location = (0.0, 0.0, r)
    wf.parent = steer_empty
    link_to_collection(col, wf)

    wr = make_wheel('scooter__wheel_rear', r, w)
    wr.location = (0.0, rear_y, r)
    link_to_collection(col, wr)


# ==============================================================================================
# DISEÑO 2: MOTO DEPORTIVA / CAFE RACER CHIBI (coral durazno + cúpula celeste)
# ==============================================================================================
def build_moto_sport() -> None:
    col = new_collection('moto_sport')
    tint = 'sport_tint'
    r = 0.25
    w = 0.17
    front_y = -0.58
    rear_y = 0.58

    body_tint_parts: list[bpy.types.Object] = []
    body_parts: list[bpy.types.Object] = []

    # Chasis tubular oscuro + bloque motor gordito + tapas crema.
    body_parts.append(make_rounded_box('frame_core', 'engine_dark', (0, 0.02, 0.38), (0.26, 0.62, 0.24), bevel=0.05))
    body_parts.append(make_rounded_box('engine_block', 'engine', (0, -0.02, 0.34), (0.32, 0.34, 0.22), bevel=0.045))
    for side in (-1, 1):
        body_parts.append(make_cylinder(f'clutch_{side}', 'trim', (side * 0.15, 0.02, 0.30), (side * 0.19, 0.02, 0.30), 0.09, 0.085, segs=14, cap_bevel=0.015))
        # Amortiguadores traseros inclinados crema.
        body_parts.append(make_cylinder(f'shock_{side}', 'trim', (side * 0.14, rear_y, r + 0.02), (side * 0.13, 0.42, 0.55), 0.024, segs=10))
        # Tapas laterales pequeñas teñibles bajo el asiento.
        body_tint_parts.append(make_rounded_box(f'side_panel_{side}', tint, (side * 0.15, 0.28, 0.46), (0.06, 0.22, 0.15), bevel=0.025))

    # Tanque de combustible esculpido tipo gota con franja crema central.
    body_tint_parts.append(make_ellipsoid('tank', tint, (0, -0.06, 0.64), (0.21, 0.28, 0.155), rot_deg=(-8, 0, 0), segs=14, rings=9))
    body_parts.append(make_ellipsoid('tank_stripe', 'trim', (0, -0.06, 0.655), (0.065, 0.26, 0.145), rot_deg=(-8, 0, 0), segs=12, rings=8))
    body_parts.append(make_cylinder('tank_cap', 'trim', (0, -0.07, 0.78), (0, -0.07, 0.81), 0.045, 0.042, segs=10, cap_bevel=0.008))

    # Asiento deportivo caramelo + colín cafe racer redondeado.
    body_parts.append(make_ellipsoid('seat_pad', 'seat', (0, 0.27, 0.58), (0.165, 0.21, 0.075), rot_deg=(-4, 0, 0), segs=12, rings=8))
    body_parts.append(make_ellipsoid('seat_bump', 'seat', (0, 0.42, 0.63), (0.155, 0.10, 0.085), segs=10, rings=7))
    body_tint_parts.append(make_ellipsoid('tail_cowl', tint, (0, 0.55, 0.63), (0.165, 0.19, 0.115), rot_deg=(12, 0, 0), segs=12, rings=8))
    body_tint_parts.append(make_fender_arc('rear_fender', tint, (rear_y, r), r + 0.045, 0.20, 0.032, -68, 5, segs=8))

    # Luz trasera tipo cápsula coral.
    body_parts.append(make_ellipsoid('tail_light', 'taillight', (0, 0.73, 0.60), (0.055, 0.035, 0.04), segs=10, rings=7))

    # Escapes deportivos laterales (izquierdo y derecho) inclinados hacia arriba.
    for side in (-1, 1):
        pipe_pts = [
            (side * 0.13, -0.18, 0.34),
            (side * 0.17, -0.14, 0.20),
            (side * 0.19, 0.22, 0.20),
            (side * 0.20, 0.56, 0.32),
        ]
        body_parts.append(make_tube(f'pipe_{side}', 'trim', pipe_pts, 0.024, segs=8))
        body_parts.append(make_cylinder(f'muffler_{side}', 'trim', (side * 0.20, 0.36, 0.24), (side * 0.21, 0.64, 0.36), 0.042, 0.052, segs=10, cap_bevel=0.012))

    body_tint_obj = join_objects(body_tint_parts, 'moto_sport__body_tint')
    body_obj = join_objects(body_parts, 'moto_sport__body')
    link_to_collection(col, body_tint_obj)
    link_to_collection(col, body_obj)

    # --- Conjunto de dirección (pivote en (0, front_y, 0)) ---
    steer_empty = bpy.data.objects.new('moto_sport__steer', None)
    steer_empty.location = (0.0, front_y, 0.0)
    link_to_collection(col, steer_empty)

    steer_tint_parts: list[bpy.types.Object] = []
    steer_body_parts: list[bpy.types.Object] = []

    # Horquilla telescópica doble inclinada hacia atrás.
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'fork_{side}', 'trim', (side * 0.11, 0.0, r), (side * 0.10, 0.19, 0.72), 0.025, 0.027, segs=8))
    steer_body_parts.append(make_rounded_box('triple_clamp', 'engine_dark', (0, 0.17, 0.68), (0.26, 0.08, 0.05), bevel=0.018))

    # Guardabarros delantero deportivo compacto.
    steer_tint_parts.append(make_fender_arc('front_fender', tint, (0.0, r), r + 0.045, 0.20, 0.032, -25, 58, segs=8))

    # Carenado frontal cafe racer redondeado + cúpula celeste pastel + gran faro redondo.
    steer_tint_parts.append(make_ellipsoid('nose_fairing', tint, (0, 0.12, 0.74), (0.20, 0.24, 0.165), rot_deg=(-16, 0, 0), segs=14, rings=9))
    steer_body_parts.append(make_ellipsoid('windshield', 'glass', (0, 0.16, 0.87), (0.16, 0.17, 0.115), rot_deg=(-26, 0, 0), segs=12, rings=8))
    steer_body_parts.append(make_cylinder('lamp_bezel', 'trim', (0, -0.06, 0.73), (0, -0.11, 0.73), 0.105, 0.098, segs=12, cap_bevel=0.012))
    steer_body_parts.append(make_ellipsoid('lamp_lens', 'headlight', (0, -0.115, 0.73), (0.09, 0.03, 0.09), segs=12, rings=7))

    # Semimanubrios deportivos bajos.
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'clipon_{side}', 'engine_dark', (side * 0.12, 0.20, 0.73), (side * 0.34, 0.27, 0.69), 0.025, segs=8, cap_bevel=0.008))

    steer_tint_obj = join_objects(steer_tint_parts, 'moto_sport__steer_tint')
    steer_body_obj = join_objects(steer_body_parts, 'moto_sport__steer_body')
    steer_tint_obj.parent = steer_empty
    steer_body_obj.parent = steer_empty
    link_to_collection(col, steer_tint_obj)
    link_to_collection(col, steer_body_obj)

    wf = make_wheel('moto_sport__wheel_front', r, w)
    wf.location = (0.0, 0.0, r)
    wf.parent = steer_empty
    link_to_collection(col, wf)

    wr = make_wheel('moto_sport__wheel_rear', r, w)
    wr.location = (0.0, rear_y, r)
    link_to_collection(col, wr)


# ==============================================================================================
# DISEÑO 3: MOTO CHOPPER / CRUISER RETRO (celeste pastel + alforjas + manubrio alto + respaldo)
# ==============================================================================================
def build_moto_cruiser() -> None:
    col = new_collection('moto_cruiser')
    tint = 'cruiser_tint'
    r = 0.25
    w = 0.18
    front_y = -0.66
    rear_y = 0.60

    body_tint_parts: list[bpy.types.Object] = []
    body_parts: list[bpy.types.Object] = []

    # Chasis bajo y largo + motor V-twin gordito y tierno.
    body_parts.append(make_rounded_box('cradle', 'engine_dark', (0, 0.05, 0.28), (0.28, 0.88, 0.18), bevel=0.05))
    body_parts.append(make_rounded_box('vtwin_base', 'engine', (0, -0.02, 0.34), (0.34, 0.32, 0.18), bevel=0.04))
    # Dos cilindros en V inclinados.
    body_parts.append(make_cylinder('cyl_f', 'engine', (0, -0.06, 0.36), (0, -0.15, 0.56), 0.095, 0.088, segs=12, cap_bevel=0.015))
    body_parts.append(make_cylinder('cyl_r', 'engine', (0, 0.04, 0.36), (0, 0.13, 0.56), 0.095, 0.088, segs=12, cap_bevel=0.015))
    # Filtro de aire ovalado crema al costado.
    for side in (-1, 1):
        body_parts.append(make_ellipsoid(f'airbox_{side}', 'trim', (side * 0.19, -0.01, 0.45), (0.05, 0.10, 0.075), segs=12, rings=8))
        # Estribos adelantados.
        body_parts.append(make_cylinder(f'peg_{side}', 'engine_dark', (side * 0.14, -0.26, 0.22), (side * 0.28, -0.26, 0.22), 0.022, segs=8, cap_bevel=0.008))

    # Tanque ancho en forma de lágrima inclinado.
    body_tint_parts.append(make_ellipsoid('tank', tint, (0, -0.08, 0.64), (0.23, 0.30, 0.15), rot_deg=(-16, 0, 0), segs=14, rings=9))
    body_parts.append(make_ellipsoid('tank_console', 'trim', (0, -0.10, 0.77), (0.065, 0.14, 0.03), rot_deg=(-16, 0, 0), segs=10, rings=7))

    # Asiento bajo bien mullido + respaldo pequeño (sissy bar) redondeado.
    body_parts.append(make_ellipsoid('seat_low', 'seat', (0, 0.28, 0.52), (0.20, 0.22, 0.08), rot_deg=(6, 0, 0), segs=12, rings=8))
    body_parts.append(make_ellipsoid('seat_pillion', 'seat', (0, 0.50, 0.57), (0.16, 0.16, 0.07), segs=10, rings=7))
    # Barras del sissy bar + almohadilla caramelo.
    for side in (-1, 1):
        body_parts.append(make_cylinder(f'sissy_bar_{side}', 'trim', (side * 0.11, 0.58, 0.54), (side * 0.09, 0.64, 0.80), 0.015, segs=8))
    body_parts.append(make_ellipsoid('backrest', 'seat', (0, 0.63, 0.79), (0.12, 0.055, 0.105), rot_deg=(12, 0, 0), segs=12, rings=7))

    # Guardabarros trasero envolvente + luz trasera.
    body_tint_parts.append(make_fender_arc('rear_fender', tint, (rear_y, r), r + 0.05, 0.24, 0.04, -85, 25, segs=10))
    body_parts.append(make_ellipsoid('tail_light', 'taillight', (0, 0.88, 0.42), (0.05, 0.035, 0.045), segs=10, rings=7))

    # Alforjas laterales gorditas de cuero caramelo.
    for side in (-1, 1):
        body_parts.append(make_rounded_box(f'bag_{side}', 'seat', (side * 0.23, 0.56, 0.42), (0.14, 0.30, 0.22), bevel=0.05, bevel_segs=2))
        body_parts.append(make_rounded_box(f'bag_flap_{side}', 'seat_dark', (side * 0.245, 0.56, 0.48), (0.13, 0.28, 0.08), bevel=0.03))

    # Doble escape bajo crema a cada lado.
    for side in (-1, 1):
        for dz, y0 in ((0.0, -0.14), (0.075, 0.02)):
            pts = [
                (side * 0.15, y0, 0.36),
                (side * 0.19, y0 + 0.10, 0.19 + dz),
                (side * 0.21, 0.68, 0.19 + dz),
            ]
            body_parts.append(make_tube(f'pipe_{side}_{dz:.2f}', 'trim', pts, 0.028, segs=8))

    body_tint_obj = join_objects(body_tint_parts, 'moto_cruiser__body_tint')
    body_obj = join_objects(body_parts, 'moto_cruiser__body')
    link_to_collection(col, body_tint_obj)
    link_to_collection(col, body_obj)

    # --- Conjunto de dirección (pivote en (0, front_y, 0)) ---
    steer_empty = bpy.data.objects.new('moto_cruiser__steer', None)
    steer_empty.location = (0.0, front_y, 0.0)
    link_to_collection(col, steer_empty)

    steer_tint_parts: list[bpy.types.Object] = []
    steer_body_parts: list[bpy.types.Object] = []

    # Horquilla lanzada (rake más pronunciado estilo cruiser) en crema.
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'fork_{side}', 'trim', (side * 0.12, 0.0, r), (side * 0.11, 0.29, 0.80), 0.027, 0.029, segs=8))
    steer_body_parts.append(make_rounded_box('clamp_top', 'trim', (0, 0.28, 0.78), (0.28, 0.08, 0.05), bevel=0.018))
    steer_body_parts.append(make_rounded_box('clamp_mid', 'trim', (0, 0.19, 0.60), (0.28, 0.07, 0.045), bevel=0.016))

    # Guardabarros delantero envolvente celeste.
    steer_tint_parts.append(make_fender_arc('front_fender', tint, (0.0, r), r + 0.05, 0.23, 0.04, -35, 72, segs=10))

    # Gran faro redondo cromado/crema + carcasa celeste.
    steer_tint_parts.append(make_ellipsoid('lamp_shell', tint, (0, 0.16, 0.72), (0.11, 0.12, 0.11), segs=12, rings=8))
    steer_body_parts.append(make_cylinder('lamp_bezel', 'trim', (0, 0.10, 0.72), (0, 0.05, 0.72), 0.115, 0.108, segs=12, cap_bevel=0.014))
    steer_body_parts.append(make_ellipsoid('lamp_lens', 'headlight', (0, 0.045, 0.72), (0.098, 0.032, 0.098), segs=12, rings=7))

    # Manubrio alto curvo estilo chopper/cruiser + puños oscuros.
    bar_pts = [
        (-0.42, 0.44, 0.98),
        (-0.30, 0.36, 1.03),
        (-0.18, 0.30, 0.90),
        (-0.10, 0.28, 0.82),
        (0.10, 0.28, 0.82),
        (0.18, 0.30, 0.90),
        (0.30, 0.36, 1.03),
        (0.42, 0.44, 0.98),
    ]
    steer_body_parts.append(make_tube('ape_bar', 'trim', bar_pts, 0.022, segs=8))
    for side in (-1, 1):
        steer_body_parts.append(make_cylinder(f'grip_{side}', 'engine_dark', (side * 0.33, 0.38, 1.015), (side * 0.45, 0.46, 0.965), 0.031, segs=8, cap_bevel=0.01))

    steer_tint_obj = join_objects(steer_tint_parts, 'moto_cruiser__steer_tint')
    steer_body_obj = join_objects(steer_body_parts, 'moto_cruiser__steer_body')
    steer_tint_obj.parent = steer_empty
    steer_body_obj.parent = steer_empty
    link_to_collection(col, steer_tint_obj)
    link_to_collection(col, steer_body_obj)

    wf = make_wheel('moto_cruiser__wheel_front', r, w)
    wf.location = (0.0, 0.0, r)
    wf.parent = steer_empty
    link_to_collection(col, wf)

    wr = make_wheel('moto_cruiser__wheel_rear', r, w)
    wr.location = (0.0, rear_y, r)
    link_to_collection(col, wr)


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
    build_scooter()
    build_moto_sport()
    build_moto_cruiser()
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print('BUILD', stats())


if __name__ == '__main__':
    main()
