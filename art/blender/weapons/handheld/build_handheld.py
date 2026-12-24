"""(Blender) Modela pistola 9 mm, molotov y katana; guarda handheld.blend, exporta los .glb y renderiza vistas.

Origen (0,0,0) en el agarre de la mano, punta/cañón a -Y en Blender (→ +Z en glTF), arriba +Z (→ +Y).
Reutiliza los helpers de malla de la bazuca. Presupuesto ≤ 1500 triángulos por arma.

Uso: flatpak run org.blender.Blender -b --factory-startup --python "$PWD/art/blender/weapons/handheld/build_handheld.py"
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
sys.path.insert(0, str(HERE.parent / 'bazooka'))
sys.dont_write_bytecode = True
import build_bazooka as bz  # noqa: E402

BUDGET = 1500
bz.COLORS.update({
    'steel': '#4a4e55', 'steel_light': '#8f969e', 'polymer': '#2e3036', 'brass': '#d9a441',
    'glass': '#5f8f4e', 'glass_dark': '#3f6b39', 'label': '#f4e6c8', 'rag': '#efe3d0',
    'flame': '#ff7a2a', 'flame_core': '#ffd95a',
    'blade': '#dfe6ec', 'blade_edge': '#ffffff', 'wrap': '#b23a48', 'wrap_dark': '#33262b', 'gold': '#e0b04c',
})


def pistol(b):
    # Corredera, con frente biselado, y armazón.
    bz.add_box(b['steel'], (0, -0.072, 0.060), (0.036, 0.250, 0.042), bevel=0.005)
    bz.add_box(b['polymer'], (0, -0.074, 0.029), (0.031, 0.222, 0.024), bevel=0.003)
    for i in range(4):  # estrías traseras
        for s in (-1, 1):
            bz.add_box(b['polymer'], (s * 0.0178, 0.036 - i * 0.012, 0.060), (0.002, 0.005, 0.030))
    bz.add_box(b['steel_light'], (0.0172, -0.070, 0.070), (0.004, 0.050, 0.016))  # ventana de expulsión
    bz.add_cylinder(b['steel_light'], (0, -0.190, 0.060), (0, -0.204, 0.060), 0.0115, segs=10)
    bz.add_cylinder(b['bore_dark'], (0, -0.200, 0.060), (0, -0.2055, 0.060), 0.0075, segs=8)
    bz.add_box(b['steel_light'], (0, -0.182, 0.085), (0.007, 0.012, 0.010))
    for s in (-1, 1):
        bz.add_box(b['steel_light'], (s * 0.009, 0.040, 0.085), (0.007, 0.012, 0.010))
    # Empuñadura, base del cargador, guardamonte, gatillo.
    bz.add_box(b['polymer'], (0, 0.018, -0.030), (0.034, 0.056, 0.112), rot_deg=(12, 0, 0), bevel=0.005)
    bz.add_box(b['wood_dark'], (0, 0.018, -0.030), (0.038, 0.036, 0.076), rot_deg=(12, 0, 0), bevel=0.004)
    bz.add_box(b['steel'], (0, 0.031, -0.090), (0.036, 0.060, 0.012), rot_deg=(12, 0, 0))
    bz.add_box(b['polymer'], (0, -0.044, -0.020), (0.012, 0.062, 0.007))
    bz.add_box(b['polymer'], (0, -0.074, 0.000), (0.012, 0.007, 0.042))
    bz.add_box(b['steel_light'], (0, -0.038, 0.002), (0.007, 0.007, 0.028), rot_deg=(-16, 0, 0))


def molotov(b):
    def cyl(m, z0, z1, r0, r1=None, segs=12):
        bz.add_cylinder(b[m], (0, 0, z0), (0, 0, z1), r0, r1, segs)
    cyl('glass_dark', -0.105, -0.095, 0.036, 0.042)
    cyl('glass', -0.095, 0.035, 0.042)
    cyl('label', -0.070, 0.010, 0.0435)
    cyl('glass', 0.035, 0.078, 0.042, 0.016)
    cyl('glass', 0.078, 0.128, 0.016, 0.015)
    cyl('glass_dark', 0.122, 0.134, 0.019)
    cyl('rag', 0.132, 0.156, 0.013, 0.018, 8)
    bz.add_box(b['rag'], (0.018, 0, 0.122), (0.007, 0.022, 0.056), rot_deg=(0, 14, 0))
    cyl('flame', 0.150, 0.180, 0.014, 0.026, 8)
    cyl('flame', 0.180, 0.250, 0.026, 0.001, 8)
    bz.add_cylinder(b['flame_core'], (0, -0.018, 0.160), (0, -0.012, 0.215), 0.015, 0.001, 8)


def katana(b):
    # Empuñadura trenzada, pomo y tsuba.
    bz.add_cylinder(b['wrap_dark'], (0, 0.130, 0), (0, -0.100, 0), 0.0150, segs=8)
    for i in range(7):
        y = 0.112 - i * 0.031
        bz.add_box(b['wrap'], (0, y, 0), (0.0345, 0.015, 0.0345), rot_deg=(0, 45 if i % 2 else 0, 0), bevel=0.003)
    bz.add_cylinder(b['gold'], (0, 0.146, 0), (0, 0.126, 0), 0.018, segs=8)
    bz.add_cylinder(b['gold'], (0, -0.098, 0), (0, -0.110, 0), 0.046, segs=14)
    bz.add_cylinder(b['gold'], (0, -0.110, 0), (0, -0.132, 0), 0.018, 0.015, segs=8)
    # Hoja curva: lomo arriba, filo abajo; el filo claro es una segunda tira.
    n, y0, length = 12, -0.118, 0.66
    rows = []
    for i in range(n + 1):
        t = i / n
        z = 0.055 * t * t
        h = 0.036 * (1 - 0.22 * t)
        rows.append((y0 - length * t, z + h / 2, z - h * 0.18, z - h / 2))
    y, top, mid, low = rows[-1]
    for mat, hi, lo, w_hi, w_lo in (('blade', 1, 2, 0.0065, 0.0075), ('blade_edge', 2, 3, 0.0075, 0.0008)):
        bm = b[mat]
        rings = [[bm.verts.new((s * w, r[0], r[k])) for k, w, s in ((hi, w_hi, -1), (hi, w_hi, 1), (lo, w_lo, 1), (lo, w_lo, -1))]
                 for r in rows]
        for ra, rb in zip(rings, rings[1:]):
            for i in range(4):
                bm.faces.new((ra[i], ra[(i + 1) % 4], rb[(i + 1) % 4], rb[i]))
        bm.faces.new(rings[0])
        tip = bm.verts.new((0, y - 0.055, top + 0.006))  # punta (kissaki)
        for i in range(4):
            bm.faces.new((rings[-1][i], rings[-1][(i + 1) % 4], tip))


def build(name, fn):
    col = bz.new_collection(name)
    bms = {k: bmesh.new() for k in bz.COLORS}
    fn(bms)
    tris = 0
    for mat, bm in bms.items():
        if not bm.verts:
            bm.free()
            continue
        obj = bz.finish_mesh(bm, f'{name}_{mat}', mat)
        col.objects.link(obj)
        tris += sum(len(p.vertices) - 2 for p in obj.data.polygons)
    assert tris <= BUDGET, f'{name} excede el presupuesto: {tris}'
    return col, tris


def export(name, col):
    for o in bpy.context.scene.objects:
        o.select_set(o.name in col.objects)
    path = REPO / f'public/models/weapons/{name}.glb'
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True, export_yup=True,
                              export_apply=True, export_texcoords=False, export_animations=False)
    return path.stat().st_size


def render(name, cols, scale, center):
    scene = bpy.context.scene
    for n, c in cols.items():
        c.hide_render = n != name
    cam = scene.camera
    cam.data.ortho_scale = scale
    for view, off in (('side', (-2, 0, 0)), ('iso', (-1.3, -1.3, 0.9))):
        cam.location = Vector(center) + Vector(off)
        cam.rotation_euler = (-Vector(off)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(HERE / '_preview' / f'{name}_{view}.png')
        bpy.ops.render.render(write_still=True)


bz.reset_scene()
cols = {}
for name, fn in (('pistol', pistol), ('molotov', molotov), ('katana', katana)):
    cols[name], tris = build(name, fn)
    print('BUILD', name, 'tris:', tris, 'bytes:', export(name, cols[name]))
bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'handheld.blend'))

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.color_type = 'MATERIAL'
scene.render.resolution_x, scene.render.resolution_y = 600, 400
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
scene.collection.objects.link(cam)
scene.camera = cam
render('pistol', cols, 0.36, (0, -0.07, 0))
render('molotov', cols, 0.6, (0, 0, 0.07))
render('katana', cols, 1.1, (0, -0.34, 0))
print('RENDER ok')
