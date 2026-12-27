"""(Blender) Modela los vehículos de la base militar en military.blend y exporta sus .glb:
tank, quad, moto_military y plane (avioneta de 2 plazas).

Reutiliza las primitivas y la moto chopper de build_motos.py. Mismas reglas: origen en el suelo, frente a -Y
(→ +Z en glTF), `*_tint` se tiñe con el color del vehículo. Nodos: `steer`, `wheel_*` y `prop` (hélice).
Uso: bash art/blender/vehicles/run_military_pipeline.sh
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import build_motos as m  # noqa: E402
import export_glb  # noqa: E402
import render_views  # noqa: E402

NAMES = ['tank', 'quad', 'moto_military', 'plane']
m.COLORS.update({'olive': '#9AA878', 'olive_dark': '#6F7D57', 'cream': '#FFF6EA', 'star': '#FFF6EA', 'coral': '#E87D6B'})
box, ell, cyl, tube = m.make_rounded_box, m.make_ellipsoid, m.make_cylinder, m.make_tube


def star(name, center, radius, rot_deg=(0, 0, 0), color='star'):
    """Estrella plana de 5 puntas, apenas en relieve (mira a +Z antes de rotar)."""
    bm = bmesh.new()
    pts = [(radius * (1 if i % 2 == 0 else 0.42) * math.sin(i * math.pi / 5),
            radius * (1 if i % 2 == 0 else 0.42) * math.cos(i * math.pi / 5)) for i in range(10)]
    low = [bm.verts.new((x, y, 0)) for x, y in pts]
    top = [bm.verts.new((x, y, 0.02)) for x, y in pts]
    mid = bm.verts.new((0, 0, 0.02))
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((mid, top[j], top[i]))
        bm.faces.new((low[i], low[j], top[j], top[i]))
    rot = m.Euler(tuple(math.radians(a) for a in rot_deg), 'XYZ').to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=m.Matrix.Translation(center) @ rot, verts=bm.verts)
    return m._finish_mesh(bm, name, color)


def add(col, name, parts, parent=None, location=None):
    obj = m.join_objects(parts, f'{col.name}__{name}')
    if location:
        obj.location = location
    if parent:
        obj.parent = parent
    m.link_to_collection(col, obj)


def wheels4(col, x, front_y, rear_y, r, w):
    for tag, sx, y in (('fl', -1, front_y), ('fr', 1, front_y), ('rl', -1, rear_y), ('rr', 1, rear_y)):
        wheel = m.make_wheel(f'{col.name}__wheel_{tag}', r, w)
        wheel.location = (sx * x, y, r)
        m.link_to_collection(col, wheel)


def build_tank():
    col = m.new_collection('tank')
    tint, body = [], []
    # Orugas gorditas con ruedas y zapatas.
    for s in (-1, 1):
        x = s * 0.8
        body.append(box(f'track{s}', 'tire', (x, 0, 0.32), (0.42, 3.2, 0.64), bevel=0.24, bevel_segs=3))
        for i in range(5):
            y = -1.16 + i * 0.58
            body.append(cyl(f'road{s}{i}', 'olive_dark', (s * 0.98, y, 0.28), (s * 1.05, y, 0.28), 0.21, segs=12, cap_bevel=0.02))
            body.append(cyl(f'hub{s}{i}', 'rim', (s * 1.03, y, 0.28), (s * 1.07, y, 0.28), 0.075, segs=8))
        for i in range(9):
            body.append(box(f'shoe{s}{i}', 'engine_dark', (x, -1.12 + i * 0.28, 0.64), (0.44, 0.1, 0.05), bevel=0.012))
        tint.append(box(f'fender{s}', tint_mat, (x, 0.02, 0.74), (0.5, 3.0, 0.09), bevel=0.035))
    # Casco, rejilla del motor y faros.
    tint.append(box('hull', tint_mat, (0, 0.05, 0.7), (1.3, 2.9, 0.6), bevel=0.14, bevel_segs=2))
    tint.append(box('glacis', tint_mat, (0, -1.2, 0.78), (1.24, 0.6, 0.34), bevel=0.1, rot_deg=(24, 0, 0)))
    for i in range(4):
        body.append(box(f'vent{i}', 'olive_dark', (0, 1.0 + i * 0.13, 1.0), (0.8, 0.06, 0.05), bevel=0.012))
    for s in (-1, 1):
        body.append(cyl(f'lamp{s}', 'headlight', (s * 0.5, -1.4, 0.86), (s * 0.5, -1.5, 0.86), 0.09, segs=10, cap_bevel=0.015))
        body.append(box(f'tail{s}', 'taillight', (s * 0.5, 1.5, 0.78), (0.18, 0.06, 0.09), bevel=0.02))
        body.append(cyl(f'exhaust{s}', 'engine_dark', (s * 0.4, 1.4, 0.95), (s * 0.4, 1.66, 1.02), 0.065, segs=8, cap_bevel=0.01))
    # Torreta redondeada, cañón con freno de boca y escotilla.
    tint.append(ell('turret', tint_mat, (0, 0.05, 1.18), (0.72, 0.86, 0.4), segs=16, rings=10))
    tint.append(box('mantlet', tint_mat, (0, -0.72, 1.22), (0.46, 0.3, 0.32), bevel=0.09, bevel_segs=2))
    body.append(cyl('barrel', 'olive_dark', (0, -0.8, 1.24), (0, -2.25, 1.24), 0.095, 0.08, segs=12))
    body.append(cyl('muzzle', 'engine_dark', (0, -2.2, 1.24), (0, -2.46, 1.24), 0.13, segs=12, cap_bevel=0.025))
    body.append(cyl('hatch', 'olive_dark', (0.2, 0.2, 1.5), (0.2, 0.2, 1.62), 0.26, segs=14, cap_bevel=0.03))
    body.append(cyl('antenna', 'engine_dark', (-0.36, 0.5, 1.4), (-0.42, 0.62, 2.1), 0.014, segs=6))
    body.append(ell('antenna_tip', 'coral', (-0.42, 0.62, 2.12), (0.045, 0.045, 0.045), segs=8, rings=6))
    body.append(star('star_top', (-0.2, -0.05, 1.555), 0.2, (4, -14, 0)))
    for s in (-1, 1):
        body.append(box(f'crate{s}', 'seat', (s * 0.78, 1.1, 0.9), (0.34, 0.5, 0.24), bevel=0.04))
    add(col, 'body_tint', tint)
    add(col, 'body', body)


def build_quad():
    col = m.new_collection('quad')
    tint, body = [], []
    body.append(box('frame', 'engine_dark', (0, 0.02, 0.34), (0.36, 1.1, 0.16), bevel=0.05))
    body.append(box('engine', 'engine', (0, 0.0, 0.42), (0.4, 0.42, 0.24), bevel=0.06))
    for s in (-1, 1):
        body.append(box(f'foot{s}', 'engine_dark', (s * 0.32, 0.0, 0.3), (0.26, 0.5, 0.05), bevel=0.015))
        for y, tag in ((-0.54, 'f'), (0.5, 'r')):
            body.append(cyl(f'axle{s}{tag}', 'engine_dark', (0, y, 0.27), (s * 0.42, y, 0.27), 0.04, segs=8))
            tint.append(m.make_fender_arc(f'fender{s}{tag}', tint_mat, (y, 0.27), 0.34, 0.32, 0.05, -62, 62, segs=8))
            for v in tint[-1].data.vertices:
                v.co.x += s * 0.42
    tint.append(box('nose', tint_mat, (0, -0.5, 0.62), (0.5, 0.42, 0.24), bevel=0.09, bevel_segs=2, rot_deg=(12, 0, 0)))
    tint.append(box('tank', tint_mat, (0, -0.12, 0.6), (0.32, 0.42, 0.2), bevel=0.08, bevel_segs=2))
    tint.append(box('rear', tint_mat, (0, 0.45, 0.55), (0.56, 0.44, 0.16), bevel=0.06))
    body.append(box('seat', 'seat', (0, 0.26, 0.62), (0.34, 0.62, 0.12), bevel=0.05, bevel_segs=2))
    for s in (-1, 1):
        body.append(cyl(f'lamp{s}', 'headlight', (s * 0.15, -0.68, 0.66), (s * 0.15, -0.75, 0.65), 0.065, segs=10, cap_bevel=0.012))
    body.append(box('tail', 'taillight', (0, 0.69, 0.57), (0.22, 0.05, 0.06), bevel=0.015))
    # Parrilla con bidón y caja.
    for x in (-0.24, 0, 0.24):
        body.append(cyl(f'rack{x}', 'olive_dark', (x, 0.38, 0.72), (x, 0.8, 0.72), 0.018, segs=6))
    for y in (0.42, 0.76):
        body.append(cyl(f'rackx{y}', 'olive_dark', (-0.28, y, 0.72), (0.28, y, 0.72), 0.018, segs=6))
    body.append(box('jerry', 'olive_dark', (0.13, 0.66, 0.85), (0.2, 0.16, 0.26), bevel=0.035))
    body.append(box('ammo', 'seat_dark', (-0.13, 0.66, 0.82), (0.24, 0.2, 0.18), bevel=0.03))
    body.append(star('star', (0, -0.5, 0.735), 0.13, (12, 0, 180)))
    add(col, 'body_tint', tint)
    add(col, 'body', body)
    # Dirección: los puños quedan donde los espera la pose de manejo de la scooter.
    steer = bpy.data.objects.new('quad__steer', None)
    steer.location = (0, -0.54, 0)
    m.link_to_collection(col, steer)
    add(col, 'steer_body', [
        cyl('column', 'engine_dark', (0, 0.16, 0.6), (0, 0.26, 0.86), 0.035, segs=8),
        tube('bar', 'engine_dark', [(-0.36, 0.28, 0.89), (-0.16, 0.25, 0.88), (0.16, 0.25, 0.88), (0.36, 0.28, 0.89)], 0.022),
        cyl('grip_l', 'tire', (-0.22, 0.27, 0.89), (-0.37, 0.28, 0.89), 0.034, segs=8, cap_bevel=0.01),
        cyl('grip_r', 'tire', (0.22, 0.27, 0.89), (0.37, 0.28, 0.89), 0.034, segs=8, cap_bevel=0.01),
    ], parent=steer)
    wheels4(col, 0.42, -0.54, 0.5, 0.27, 0.24)


def build_moto_military():
    """La chopper en verde militar, con bidones, rollo y estrella."""
    normal = dict(m.COLORS)
    m.COLORS.update(seat='#6E5B45', seat_dark='#4F4234', trim='#6F7D57', rim='#C9BFA4')
    m.MATS.clear()
    m.build_moto_cruiser()
    col = bpy.data.collections['moto_cruiser']
    col.name = 'moto_military'
    for o in col.objects:
        o.name = o.name.replace('moto_cruiser__', 'moto_military__')
    extra = [cyl('roll', 'olive', (-0.24, 0.72, 0.64), (0.24, 0.72, 0.64), 0.09, segs=10, cap_bevel=0.02)]
    for s in (-1, 1):
        extra.append(box(f'jerry{s}', 'olive_dark', (s * 0.34, 0.56, 0.44), (0.09, 0.22, 0.28), bevel=0.03))
        extra.append(star(f'star{s}', (s * 0.225, -0.08, 0.66), 0.09, (90, 0, s * 90)))
    add(col, 'gear', extra)
    m.COLORS.update(normal)
    m.MATS.clear()


def build_plane():
    col = m.new_collection('plane')
    tint, body = [], []
    z = 0.82
    # Fuselaje: nariz, cuerpo y cola que se afina; los dos puestos van abiertos, uno detrás del otro.
    tint.append(cyl('nose', tint_mat, (0, -1.0, z), (0, -1.62, z), 0.44, 0.33, segs=14, cap_bevel=0.06))
    tint.append(box('cabin', tint_mat, (0, -0.1, z - 0.06), (0.9, 1.86, 0.66), bevel=0.2, bevel_segs=3))
    tint.append(cyl('tail', tint_mat, (0, 0.72, z), (0, 2.05, z + 0.14), 0.38, 0.12, segs=14, cap_bevel=0.03))
    body.append(cyl('cowl', 'cream', (0, -1.56, z), (0, -1.68, z), 0.35, 0.3, segs=14, cap_bevel=0.03))
    for s in (-1, 1):
        for i in range(2):
            body.append(cyl(f'pipe{s}{i}', 'engine_dark', (s * 0.36, -1.2 + i * 0.16, z - 0.12), (s * 0.48, -1.12 + i * 0.16, z - 0.2), 0.04, segs=8))
    for tag, y in (('front', -0.15), ('back', 0.62)):
        body.append(box(f'pit_{tag}', 'engine_dark', (0, y, z + 0.26), (0.6, 0.6, 0.05), bevel=0.02))
        body.append(box(f'rest_{tag}', 'seat', (0, y + 0.34, z + 0.38), (0.54, 0.12, 0.34), bevel=0.05, bevel_segs=2))
        body.append(box(f'glass_{tag}', 'glass', (0, y - 0.36, z + 0.4), (0.58, 0.05, 0.28), bevel=0.02, rot_deg=(-28, 0, 0)))
    # Volante del piloto, en el punto que usa la pose de manejo.
    body.append(tube('yoke', 'engine_dark', [(0.14 * math.sin(a), -0.245 - 0.07 * math.cos(a), z + 0.34 + 0.12 * math.cos(a))
                                              for a in [i * math.pi / 5 for i in range(11)]], 0.018, segs=6))
    # Alas bajas con puntas y franjas teñidas; cola.
    body.append(box('wing', 'cream', (0, -0.42, z - 0.24), (5.0, 0.95, 0.13), bevel=0.055, bevel_segs=2))
    for s in (-1, 1):
        tint.append(box(f'tip{s}', tint_mat, (s * 2.38, -0.42, z - 0.24), (0.36, 0.99, 0.16), bevel=0.06, bevel_segs=2))
        tint.append(box(f'band{s}', tint_mat, (s * 1.0, -0.42, z - 0.24), (0.16, 0.97, 0.15), bevel=0.04))
        body.append(star(f'star{s}', (s * 1.65, -0.42, z - 0.178), 0.3, (0, 0, 180), 'coral'))
        body.append(cyl(f'leg{s}', 'engine_dark', (s * 0.5, -0.5, z - 0.26), (s * 0.62, -0.55, 0.24), 0.04, segs=8))
    body.append(box('stab', 'cream', (0, 1.86, z + 0.16), (1.7, 0.5, 0.09), bevel=0.035))
    tint.append(box('fin', tint_mat, (0, 1.88, z + 0.5), (0.09, 0.52, 0.72), bevel=0.035, rot_deg=(-14, 0, 0)))
    body.append(box('rudder', 'cream', (0, 2.1, z + 0.52), (0.08, 0.16, 0.6), bevel=0.03, rot_deg=(-14, 0, 0)))
    body.append(cyl('tail_leg', 'engine_dark', (0, 1.6, z), (0, 1.75, 0.12), 0.03, segs=6))
    body.append(cyl('tail_wheel', 'tire', (-0.05, 1.77, 0.1), (0.05, 1.77, 0.1), 0.1, segs=10, cap_bevel=0.02))
    add(col, 'body_tint', tint)
    add(col, 'body', body)
    for tag, s in (('fl', -1), ('fr', 1)):
        wheel = m.make_wheel(f'plane__wheel_{tag}', 0.24, 0.17)
        wheel.location = (s * 0.66, -0.56, 0.24)
        m.link_to_collection(col, wheel)
    add(col, 'prop', [
        ell('spinner', 'coral', (0, -0.05, 0), (0.13, 0.2, 0.13), segs=12, rings=8),
        box('blade_a', 'seat_dark', (0, -0.04, 0.33), (0.13, 0.035, 0.6), bevel=0.015, rot_deg=(0, 0, 18)),
        box('blade_b', 'seat_dark', (0, -0.04, -0.33), (0.13, 0.035, 0.6), bevel=0.015, rot_deg=(0, 0, -18)),
    ], location=(0, -1.72, z))


tint_mat = 'olive'
if __name__ == '__main__':
    m.reset_scene()
    build_moto_military()
    build_tank()
    build_quad()
    build_plane()
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'military.blend'))
    print('BUILD', m.stats())
    export_glb.MOTOS = NAMES
    print('EXPORT', export_glb.main())
    # Vistas de control, cada una encuadrada a su tamaño.
    render_views.PREVIEW.mkdir(exist_ok=True)
    scene = bpy.context.scene
    render_views.setup_render(scene)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    scene.collection.objects.link(cam)
    scene.camera = cam
    for name, scale in (('tank', 5.4), ('quad', 2.4), ('moto_military', 2.6), ('plane', 6.4)):
        for c in bpy.data.collections:
            c.hide_render = c.name != name
        cam.data.ortho_scale = scale
        render_views.aim_camera(cam, (6, -6, 5.2), (0, 0, 0.7))
        scene.render.filepath = str(render_views.PREVIEW / f'{name}_iso.png')
        bpy.ops.render.render(write_still=True)
    print('RENDER', NAMES)
