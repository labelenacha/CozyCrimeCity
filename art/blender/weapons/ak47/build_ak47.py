"""(Blender) Modela el rifle de asalto AK-47 estilizado low-poly en art/blender/weapons/ak47/ak47.blend.

Basado en las proporciones y paleta de art/references/weapons/ak47_ref.jpg:
  - Culata, empuñadura y guardamanos en tonos madera cálida.
  - Cajón de mecanismos, tapa superior, cargador curvo, cañón, tubo de gas y mira frontal en grises metálicos.
  - Origen (0, 0, 0) en la empuñadura (mano del gato), cañón apuntando a -Y en Blender (→ +Z en glTF),
    arriba en +Z (→ +Y en glTF). Presupuesto ≤ 1500 triángulos.

Uso (headless):
  flatpak run org.blender.Blender -b --factory-startup --python art/blender/weapons/ak47/build_ak47.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_BLEND = Path(__file__).resolve().parent / 'ak47.blend'

# Paleta fiel a art/references/weapons/ak47_ref.jpg adaptada al toon shading del juego.
COLORS = {
    'wood_main': '#C4733B',     # madera cálida naranja-marrón (culata, guardamanos, empuñadura)
    'wood_dark': '#8B4A24',     # madera más oscura (borde inferior, acentos)
    'metal_light': '#AEB4BA',   # gris metálico claro (cañón, lomo superior, brillo)
    'metal_mid': '#73787E',     # gris acero medio (cajón de mecanismos, cargador)
    'metal_dark': '#3B3D42',    # gris carbón oscuro (cantonera, mira, boca, gatillo, abrazaderas)
    'muzzle_hole': '#1F1E22',   # interior del cañón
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
        rgba = hex_rgba(COLORS[name])
        m.diffuse_color = rgba
        if bsdf:
            bsdf.inputs['Base Color'].default_value = rgba
            bsdf.inputs['Roughness'].default_value = 0.85 if 'wood' in name else 0.55
            if 'Metallic' in bsdf.inputs:
                bsdf.inputs['Metallic'].default_value = 0.0 if 'wood' in name else 0.35
        MATS[name] = m
    return MATS[name]


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def new_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def finish_mesh(bm: bmesh.types.BMesh, name: str, mat_name: str, smooth: bool = False) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth
    mesh.materials.append(get_mat(mat_name))
    return bpy.data.objects.new(name, mesh)


def add_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    scale_m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.transform(sub, matrix=scale_m, verts=sub.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            sub,
            geom=list(sub.edges),
            offset=bevel,
            segments=1,
            affect='EDGES',
            clamp_overlap=True,
        )
    rot_m = Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ').to_matrix().to_4x4()
    trans_m = Matrix.Translation(center)
    bmesh.ops.transform(sub, matrix=trans_m @ rot_m, verts=sub.verts)
    _merge_bm(bm, sub)


def add_cylinder(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segs: int = 12,
) -> None:
    if r1 is None:
        r1 = r0
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-6:
        return
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    mid = (v0 + v1) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    bmesh.ops.transform(sub, matrix=Matrix.Translation(mid) @ q.to_matrix().to_4x4(), verts=sub.verts)
    _merge_bm(bm, sub)


def add_loft_quads(
    bm: bmesh.types.BMesh,
    rings: list[list[tuple[float, float, float]]],
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Conecta anillos de 4 vértices formando una forma extruida/curvada limpia."""
    sub = bmesh.new()
    v_rings = [[sub.verts.new(pt) for pt in ring] for ring in rings]
    n = len(rings[0])
    for i in range(len(v_rings) - 1):
        a = v_rings[i]
        b = v_rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            sub.faces.new((a[j], a[jn], b[jn], b[j]))
    if cap_start:
        sub.faces.new(tuple(reversed(v_rings[0])))
    if cap_end:
        sub.faces.new(tuple(v_rings[-1]))
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    _merge_bm(bm, sub)


def _merge_bm(dst: bmesh.types.BMesh, src: bmesh.types.BMesh) -> None:
    vmap = {v: dst.verts.new(v.co) for v in src.verts}
    for f in src.faces:
        try:
            dst.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            pass
    src.free()


def build_ak47() -> dict[str, int]:
    reset_scene()
    col = new_collection('ak47')

    # Acumuladores por material para minimizar draw calls en Three.js (1 malla por tono).
    bms = {k: bmesh.new() for k in COLORS}

    # --- 1. Culata de madera (trapezoide descendente hacia +Y, como en ak47_ref.jpg) ---
    # Anillos de 4 esquinas: (izq-abajo, der-abajo, der-arriba, izq-arriba)
    def rect_ring(y: float, z_bot: float, z_top: float, half_w: float) -> list[tuple[float, float, float]]:
        return [
            (-half_w, y, z_bot),
            (half_w, y, z_bot),
            (half_w, y, z_top),
            (-half_w, y, z_top),
        ]

    stock_rings = [
        rect_ring(0.042, 0.016, 0.062, 0.019),
        rect_ring(0.110, -0.002, 0.056, 0.018),
        rect_ring(0.185, -0.032, 0.050, 0.020),
        rect_ring(0.225, -0.054, 0.046, 0.021),
    ]
    add_loft_quads(bms['wood_main'], stock_rings)
    # Tira inferior más oscura de la culata (da el sombreado cálido del pixel art)
    stock_dark = [
        rect_ring(0.055, 0.006, 0.020, 0.020),
        rect_ring(0.140, -0.020, 0.004, 0.020),
        rect_ring(0.223, -0.056, -0.026, 0.022),
    ]
    add_loft_quads(bms['wood_dark'], stock_dark)
    # Cantonera metálica trasera (al ras con la culata)
    add_box(bms['metal_dark'], (0.0, 0.227, -0.005), (0.045, 0.014, 0.105), rot_deg=(0.0, 0.0, 0.0), bevel=0.002)

    # --- 2. Empuñadura de madera (centrada en el origen para la mano del gato) ---
    grip_rings = [
        rect_ring(0.006, 0.018, 0.024, 0.016),
        rect_ring(0.016, -0.020, 0.018, 0.016),
        rect_ring(0.036, -0.088, -0.020, 0.017),
    ]
    # Empuñadura como prisma inclinado limpio
    add_box(bms['wood_main'], (0.0, 0.018, -0.034), (0.031, 0.036, 0.105), rot_deg=(18.0, 0.0, 0.0), bevel=0.004)
    add_box(bms['wood_dark'], (0.0, 0.033, -0.084), (0.033, 0.038, 0.014), rot_deg=(18.0, 0.0, 0.0), bevel=0.002)

    # --- 3. Cajón de mecanismos (receiver) + tapa superior + alza trasera ---
    # Cuerpo principal del cajón (y: +0.045 a -0.155)
    add_box(bms['metal_mid'], (0.0, -0.055, 0.041), (0.046, 0.200, 0.054), bevel=0.004)
    # Paneles laterales inferiores del cajón en tono oscuro (efecto relieve/borde)
    add_box(bms['metal_dark'], (0.0, -0.055, 0.021), (0.048, 0.194, 0.016), bevel=0.002)
    # Tapa superior ligeramente abombada (highlight gris claro como en el diseño)
    add_box(bms['metal_light'], (0.0, -0.042, 0.070), (0.038, 0.165, 0.018), bevel=0.005)
    # Alza trasera prominente (el escalón superior del medio en ak47_ref.jpg)
    add_box(bms['metal_dark'], (0.0, -0.145, 0.083), (0.032, 0.046, 0.024), bevel=0.003)
    # Palanca de carga (lado derecho +X) y selector
    add_box(bms['metal_light'], (0.033, -0.068, 0.056), (0.024, 0.014, 0.012), bevel=0.002)
    add_box(bms['metal_dark'], (0.025, -0.015, 0.044), (0.006, 0.072, 0.012), rot_deg=(-8.0, 0.0, 0.0))

    # Guardamonte y gatillo
    add_box(bms['metal_dark'], (0.0, -0.025, -0.009), (0.018, 0.056, 0.008), bevel=0.001)
    add_box(bms['metal_dark'], (0.0, -0.052, 0.004), (0.018, 0.009, 0.028), bevel=0.001)
    add_box(bms['metal_dark'], (0.0, -0.020, 0.004), (0.009, 0.008, 0.024), rot_deg=(-18.0, 0.0, 0.0))

    # --- 4. Cargador curvo tipo banana (icónico del AK-47) ---
    # Curva hacia adelante (-Y) y abajo (-Z) en 6 segmentos suaves
    mag_center_y = -0.088
    mag_steps = [
        (0.016, -0.088, 0.0),
        (-0.022, -0.094, 8.0),
        (-0.062, -0.106, 17.0),
        (-0.102, -0.125, 25.0),
        (-0.142, -0.150, 32.0),
        (-0.178, -0.179, 38.0),
    ]
    mag_w = 0.0165
    mag_depth = 0.027  # medio grosor a lo largo del cargador (total ~5.4 cm)
    mag_rings: list[list[tuple[float, float, float]]] = []
    for zc, yc, deg in mag_steps:
        rad = math.radians(deg)
        # Vector hacia atrás/adelante perpendicular a la curva del cargador
        dy = math.cos(rad) * mag_depth
        dz = math.sin(rad) * mag_depth
        mag_rings.append([
            (-mag_w, yc + dy, zc - dz),
            (mag_w, yc + dy, zc - dz),
            (mag_w, yc - dy, zc + dz),
            (-mag_w, yc - dy, zc + dz),
        ])
    add_loft_quads(bms['metal_mid'], mag_rings)
    # Base y borde delantero del cargador en metal oscuro
    add_box(bms['metal_dark'], (0.0, -0.181, -0.182), (0.037, 0.062, 0.014), rot_deg=(-38.0, 0.0, 0.0), bevel=0.002)
    # Alojamiento del cargador (magwell)
    add_box(bms['metal_dark'], (0.0, mag_center_y, 0.012), (0.040, 0.066, 0.018), bevel=0.002)

    # --- 5. Guardamanos de madera (superior e inferior, delante del cajón) ---
    # Guardamanos inferior (madera cálida)
    add_box(bms['wood_main'], (0.0, -0.220, 0.042), (0.042, 0.130, 0.036), bevel=0.005)
    # Guardamanos superior del tubo de gas (tono ligeramente más cálido/claro o igual con surco oscuro)
    add_box(bms['wood_main'], (0.0, -0.212, 0.072), (0.036, 0.112, 0.024), bevel=0.005)
    # Línea divisoria y sombra inferior del guardamanos
    add_box(bms['wood_dark'], (0.0, -0.220, 0.026), (0.043, 0.126, 0.012), bevel=0.002)
    # Abrazadera metálica delantera del guardamanos
    add_box(bms['metal_dark'], (0.0, -0.285, 0.056), (0.044, 0.014, 0.056), bevel=0.002)

    # --- 6. Tubo de gas, bloque de gas, cañón, varilla y mira frontal ---
    # Tubo de gas superior desde el guardamanos hasta el bloque de gas
    add_cylinder(bms['metal_mid'], (0.0, -0.270, 0.073), (0.0, -0.335, 0.073), 0.010, 0.010, segs=10)
    # Bloque de gas inclinado conectando el tubo de gas con el cañón
    add_box(bms['metal_dark'], (0.0, -0.338, 0.059), (0.024, 0.026, 0.042), rot_deg=(20.0, 0.0, 0.0), bevel=0.002)
    # Cañón principal (gris metálico claro, destacado en el perfil del diseño)
    add_cylinder(bms['metal_light'], (0.0, -0.275, 0.046), (0.0, -0.455, 0.046), 0.0125, 0.0115, segs=12)
    # Varilla de limpieza debajo del cañón
    add_cylinder(bms['metal_dark'], (0.0, -0.275, 0.029), (0.0, -0.405, 0.029), 0.0045, 0.0045, segs=8)
    # Base de la mira frontal y poste alto (muy reconocible en ak47_ref.jpg)
    add_box(bms['metal_dark'], (0.0, -0.408, 0.068), (0.020, 0.036, 0.048), bevel=0.002)
    # Orejas laterales y poste central de la mira frontal
    add_box(bms['metal_dark'], (-0.008, -0.415, 0.098), (0.005, 0.018, 0.026), bevel=0.001)
    add_box(bms['metal_dark'], (0.008, -0.415, 0.098), (0.005, 0.018, 0.026), bevel=0.001)
    add_box(bms['metal_light'], (0.0, -0.415, 0.096), (0.004, 0.008, 0.022))
    # Freno de boca inclinado (slant muzzle brake típico del AKM/AK-47)
    add_cylinder(bms['metal_dark'], (0.0, -0.448, 0.046), (0.0, -0.472, 0.046), 0.014, 0.0135, segs=12)
    add_cylinder(bms['muzzle_hole'], (0.0, -0.468, 0.046), (0.0, -0.473, 0.046), 0.008, 0.008, segs=10)

    # Crear objetos finales (uno por material) en la colección `ak47`.
    counts: dict[str, int] = {}
    for mat_name, bm in bms.items():
        if len(bm.verts) == 0:
            bm.free()
            continue
        smooth = mat_name in ('metal_light', 'muzzle_hole')
        obj = finish_mesh(bm, f'ak47_{mat_name}', mat_name, smooth=smooth)
        col.objects.link(obj)
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        counts[mat_name] = tris

    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    return counts


if __name__ == '__main__':
    counts = build_ak47()
    print('BUILD', counts, 'total_tris:', sum(counts.values()))
