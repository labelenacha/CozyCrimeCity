"""(Blender) Modela la bazuca RPG-7 estilizada low-poly en art/blender/weapons/bazooka/bazooka.blend.

Basado en las proporciones y paleta de art/references/weapons/bazooka_ref.png:
  - Tobera trasera acampanada con brida en gris acero medio/oscuro.
  - Protector térmico trasero de madera marrón cálida con abrazaderas metálicas.
  - Tubo lanzador central y delantero de acero gris, con mira óptica PGO-7 superior y alza frontal.
  - Dos empuñaduras de madera (trasera vertical y delantera inclinada con cajón y guardamonte).
  - Ojiva de cohete PG-7V verde oliva militar sobresaliendo por la boca, con espoleta metálica en la punta.
  - Origen (0, 0, 0) en la empuñadura delantera (mano del gato), boca apuntando a -Y en Blender
    (→ +Z en glTF), arriba en +Z (→ +Y en glTF). Presupuesto ≤ 1500 triángulos.

Uso (headless):
  flatpak run org.blender.Blender -b --factory-startup --python art/blender/weapons/bazooka/build_bazooka.py
"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT_BLEND = Path(__file__).resolve().parent / 'bazooka.blend'

# Paleta fiel a art/references/weapons/bazooka_ref.png adaptada al toon shading del juego.
COLORS = {
    'wood_main': '#A66246',     # madera cálida rojiza (protector térmico y empuñaduras)
    'wood_dark': '#7E452F',     # madera oscura (sombras y remates)
    'metal_light': '#8A9096',   # acero claro (brillos superiores del tubo y tobera)
    'metal_mid': '#666B70',     # acero medio (tubo lanzador, tobera, cajón del gatillo)
    'metal_dark': '#43474C',    # gris carbón (mira óptica, abrazaderas, guardamonte, espoleta)
    'olive_main': '#777F63',    # verde oliva militar (cuerpo de la ojiva PG-7V)
    'olive_dark': '#596049',    # verde oliva oscuro (banda central y collarín de la ojiva)
    'bore_dark': '#222428',     # interior de la tobera trasera y lente de la mira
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
            bsdf.inputs['Roughness'].default_value = 0.85 if 'wood' in name else 0.6
            if 'Metallic' in bsdf.inputs:
                bsdf.inputs['Metallic'].default_value = 0.0 if ('wood' in name or 'olive' in name) else 0.35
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


def _merge_bm(dst: bmesh.types.BMesh, src: bmesh.types.BMesh) -> None:
    vmap = {v: dst.verts.new(v.co) for v in src.verts}
    for f in src.faces:
        try:
            dst.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            pass
    src.free()


def add_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    rot_deg: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.transform(sub, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)), verts=sub.verts)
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


def add_lathe_y(
    bm: bmesh.types.BMesh,
    profile: list[tuple[float, float]],
    z_center: float,
    segs: int = 14,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    """Revoluciona un perfil [(y, radio), ...] alrededor del eje Y centrado en (0, y, z_center)."""
    sub = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for y, r in profile:
        ring = []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            ring.append(sub.verts.new((math.cos(a) * r, y, z_center + math.sin(a) * r)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for i in range(segs):
            inext = (i + 1) % segs
            sub.faces.new((ra[i], ra[inext], rb[inext], rb[i]))
    if cap_start:
        sub.faces.new(tuple(reversed(rings[0])))
    if cap_end:
        sub.faces.new(tuple(rings[-1]))
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    _merge_bm(bm, sub)


def build_bazooka() -> dict[str, int]:
    reset_scene()
    col = new_collection('bazooka')
    bms = {k: bmesh.new() for k in COLORS}

    # Altura del eje principal del tubo lanzador (queda cómodamente sobre el hombro/mano del gato).
    zc = 0.068

    # --- 1. Tobera trasera acampanada (izquierda en la referencia, +Y en Blender) ---
    # Brida vertical trasera + cono venturi que se estrecha hacia el protector térmico.
    add_lathe_y(
        bms['metal_mid'],
        [
            (0.438, 0.042),
            (0.340, 0.021),
        ],
        z_center=zc,
        segs=10,
    )
    # Brida/aro trasero sólido en el extremo de la tobera
    add_cylinder(bms['metal_dark'], (0.0, 0.452, zc), (0.0, 0.437, zc), 0.050, 0.050, segs=10)
    # Interior oscuro de la boca trasera
    add_cylinder(bms['bore_dark'], (0.0, 0.453, zc), (0.0, 0.446, zc), 0.039, 0.036, segs=10)

    # --- 2. Protector térmico trasero de madera (+0.340 a +0.105) ---
    # Forma ligeramente abombada hacia el centro, igual que en bazooka_ref.png.
    add_lathe_y(
        bms['wood_main'],
        [
            (0.340, 0.022),
            (0.255, 0.023),
            (0.185, 0.0285),
            (0.105, 0.0295),
        ],
        z_center=zc,
        segs=10,
    )
    # Abrazaderas metálicas oscuras sujetando el protector de madera
    for clamp_y, clamp_r in ((0.338, 0.0245), (0.254, 0.0255), (0.106, 0.0315)):
        add_cylinder(bms['metal_dark'], (0.0, clamp_y + 0.005, zc), (0.0, clamp_y - 0.005, zc), clamp_r, clamp_r, segs=10)

    # --- 3. Sección central reforzada y tubo lanzador delantero (+0.105 a -0.155) ---
    # Collarín central más grueso sobre la empuñadura trasera y la mira óptica
    add_lathe_y(
        bms['metal_mid'],
        [
            (0.105, 0.029),
            (0.024, 0.029),
            (0.014, 0.0235),
            (-0.155, 0.0225),
        ],
        z_center=zc,
        segs=10,
    )
    # Anillo de unión en la transición central (+0.024) y reborde de la boca del tubo (-0.152)
    add_cylinder(bms['metal_dark'], (0.0, 0.027, zc), (0.0, 0.017, zc), 0.031, 0.031, segs=10)
    add_cylinder(bms['metal_dark'], (0.0, -0.146, zc), (0.0, -0.156, zc), 0.0255, 0.0255, segs=10)

    # Alza / bloque de mira delantero sobre el tubo (-0.095 a -0.130)
    add_box(bms['metal_dark'], (0.0, -0.112, zc + 0.029), (0.018, 0.036, 0.018))

    # --- 4. Mira óptica PGO-7 sobre la sección central ---
    # Base/soporte vertical sobre el collarín central
    add_box(bms['metal_dark'], (0.0, 0.056, zc + 0.044), (0.022, 0.044, 0.034))
    # Cuerpo principal de la mira (inclinado hacia arriba y adelante como en la referencia)
    add_box(bms['metal_dark'], (0.0, 0.052, zc + 0.072), (0.022, 0.040, 0.042), rot_deg=(-14.0, 0.0, 0.0))
    # Tubo objetivo delantero apuntando a -Y
    add_cylinder(bms['metal_dark'], (0.0, 0.052, zc + 0.096), (0.0, 0.014, zc + 0.096), 0.015, 0.017, segs=8)
    add_cylinder(bms['bore_dark'], (0.0, 0.015, zc + 0.096), (0.0, 0.012, zc + 0.096), 0.013, 0.013, segs=8)
    # Ocular trasero acampanado mirando hacia +Y
    add_cylinder(bms['metal_dark'], (0.0, 0.068, zc + 0.072), (0.0, 0.105, zc + 0.072), 0.012, 0.022, segs=8)
    add_cylinder(bms['bore_dark'], (0.0, 0.104, zc + 0.072), (0.0, 0.107, zc + 0.072), 0.017, 0.017, segs=8)
    # Pequeña visera/capucha curva conectada encima del ocular (rasgo muy característico del dibujo)
    add_box(bms['metal_dark'], (0.0, 0.080, zc + 0.094), (0.016, 0.028, 0.016), rot_deg=(24.0, 0.0, 0.0))

    # --- 5. Empuñaduras inferiores de madera y mecanismo de disparo ---
    # 5a. Empuñadura trasera vertical (apoyo)
    add_cylinder(bms['wood_dark'], (0.0, 0.078, zc - 0.026), (0.0, 0.078, zc - 0.044), 0.020, 0.015, segs=8)
    add_cylinder(bms['wood_main'], (0.0, 0.078, zc - 0.042), (0.0, 0.078, zc - 0.122), 0.0155, 0.0155, segs=8)
    add_cylinder(bms['wood_dark'], (0.0, 0.078, zc - 0.120), (0.0, 0.078, zc - 0.129), 0.0155, 0.013, segs=8)

    # 5b. Cajón del gatillo, guardamonte y empuñadura delantera (origen (0,0,0) en la mano del gato)
    add_box(bms['metal_mid'], (0.0, -0.026, zc - 0.040), (0.028, 0.062, 0.044), bevel=0.003)
    # Guardamonte y gatillo hacia adelante (-Y)
    add_box(bms['metal_dark'], (0.0, -0.056, zc - 0.064), (0.014, 0.036, 0.007))
    add_box(bms['metal_dark'], (0.0, -0.072, zc - 0.048), (0.014, 0.007, 0.034))
    add_box(bms['metal_dark'], (0.0, -0.050, zc - 0.048), (0.007, 0.006, 0.022), rot_deg=(-18.0, 0.0, 0.0))
    # Empuñadura delantera de madera (inclinada ligeramente hacia atrás, centrada en y≈0)
    add_box(bms['wood_main'], (0.0, -0.010, zc - 0.098), (0.027, 0.033, 0.088), rot_deg=(10.0, 0.0, 0.0), bevel=0.004)
    add_box(bms['wood_dark'], (0.0, -0.002, zc - 0.141), (0.029, 0.035, 0.012), rot_deg=(10.0, 0.0, 0.0))

    # --- 6. Ojiva de cohete PG-7V verde oliva sobresaliendo al frente (-0.155 a -0.415) ---
    # Collarín impulsor que encaja en la boca del tubo
    add_lathe_y(
        bms['olive_dark'],
        [
            (-0.155, 0.026),
            (-0.175, 0.022),
            (-0.195, 0.024),
        ],
        z_center=zc,
        segs=10,
    )
    # Bulbo bicónico característico del cohete RPG-7 (se ensancha y luego afina en punta)
    add_lathe_y(
        bms['olive_main'],
        [
            (-0.195, 0.024),
            (-0.245, 0.040),
            (-0.278, 0.046),
            (-0.294, 0.045),
            (-0.355, 0.023),
            (-0.382, 0.016),
        ],
        z_center=zc,
        segs=12,
    )
    # Banda central oscura en la parte más ancha de la ojiva
    add_cylinder(bms['olive_dark'], (0.0, -0.278, zc), (0.0, -0.292, zc), 0.0472, 0.0465, segs=12)
    # Punta / espoleta piezoeléctrica metálica
    add_cylinder(bms['metal_mid'], (0.0, -0.382, zc), (0.0, -0.412, zc), 0.0125, 0.0105, segs=8)
    add_cylinder(bms['metal_dark'], (0.0, -0.410, zc), (0.0, -0.418, zc), 0.0105, 0.009, segs=8)

    counts: dict[str, int] = {}
    for mat_name, bm in bms.items():
        if len(bm.verts) == 0:
            bm.free()
            continue
        smooth = mat_name in ('metal_mid', 'olive_main', 'olive_dark', 'wood_main')
        obj = finish_mesh(bm, f'bazooka_{mat_name}', mat_name, smooth=smooth)
        col.objects.link(obj)
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        counts[mat_name] = tris

    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    return counts


if __name__ == '__main__':
    counts = build_bazooka()
    print('BUILD', counts, 'total_tris:', sum(counts.values()))
