"""Blockout del gato protagonista BÍPEDO a partir de la hoja de modelado (checkpoint 1: silueta).

Se ejecuta dentro de Blender (vía MCP):
    exec(open('<repo>/art/blender/characters/cat_biped/build_blockout.py').read())

Convenciones: 1 unidad = 1 m, +Z arriba, el gato mira hacia -Y (al exportar a glTF queda mirando a +Z),
origen en el suelo entre los pies. Medidas tomadas de refs/side.png y refs/front.png con
K = 1,0/682 m/px (make_refs.py). Todas las cifras de PARTS están en metros.
"""
import math
from pathlib import Path

import bpy

REPO = Path(bpy.path.abspath('//')).parents[3] if bpy.data.filepath else Path('/home/labelenacha/CrimeCozyCity')
HERE = REPO / 'art/blender/characters/cat_biped'
K = 1.0 / 682

# ---------------------------------------------------------------- medidas (m)
# Gato BÍPEDO (de pie): medidas de refs/front.png y refs/side.png con K = 1,0/682 m/px.
HEAD = dict(loc=(0, -0.040, 0.745), r=(0.240, 0.185, 0.195))  # redonda: sin alargarse hacia la nuca
CRANIUM = dict(loc=(0, -0.030, 0.825), r=(0.230, 0.160, 0.125))  # cabeza ancha arriba (forma de "pan")
CHEEKS = dict(loc=(0, -0.070, 0.675), r=(0.250, 0.170, 0.110))
MUZZLE = dict(loc=(0, -0.195, 0.660), r=(0.100, 0.065, 0.060))
NECK = dict(loc=(0, -0.015, 0.555), r=(0.132, 0.105, 0.070))
# Torso unificado (superelipsoide suave): estómago con inflado uniforme y continuo, sin pliegue ni panza baja.
TORSO = dict(zc=0.365, rz=0.215, rx=0.184, rx_slope=-0.022, px=2.5,
             yc=-0.012, yc_slope=-0.012, ry=0.158, ry_slope=-0.012, py=2.35)
LEG_R = (0.058, 0.070)  # radio abajo / arriba
LEGS = [(-0.095, 0.010), (0.095, 0.010)]  # (x, y) de cada pierna
FOOT = (0.055, 0.098, 0.040)  # radios del pie (largo hacia adelante)
ARMS = [((-0.155, -0.010, 0.485), (-0.278, -0.095, 0.325)),
        ((0.155, -0.010, 0.485), (0.278, -0.095, 0.325))]  # (hombro, mano)
ARM_R = 0.048
HAND = (0.042, 0.052, 0.056)  # palma más plana orientada hacia el centro del cuerpo (±X)
TAIL = [(0.150, 0.200), (0.200, 0.240), (0.232, 0.310), (0.255, 0.380), (0.268, 0.450),
        (0.300, 0.515), (0.330, 0.550)]  # (y, z) a lo largo de la cola
TAIL_R = 0.040
EAR = dict(base=0.095, height=0.130, depth=0.070, x=0.172, y=-0.040, z=0.895, tilt=12)


def clear_scene() -> None:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.cameras, bpy.data.lights, bpy.data.images):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def ellipsoid(name: str, loc, r, segs=32) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=segs // 2, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = r
    return o


def torso_bean() -> bpy.types.Object:
    t = TORSO
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = 'torso'
    for v in o.data.vertices:
        u = max(-1.0, min(1.0, v.co.z))
        r_xy = math.hypot(v.co.x, v.co.y)
        ca, sa = (v.co.x / r_xy, v.co.y / r_xy) if r_xy > 1e-6 else (1.0, 0.0)
        env_x = max(0.0, 1.0 - abs(u) ** t['px']) ** (1.0 / t['px'])
        env_y = max(0.0, 1.0 - abs(u) ** t['py']) ** (1.0 / t['py'])
        rx = (t['rx'] + t['rx_slope'] * u) * env_x
        ry = (t['ry'] + t['ry_slope'] * u) * env_y
        yc = t['yc'] + t['yc_slope'] * u
        v.co.x = rx * ca
        v.co.y = yc + ry * sa
        v.co.z = t['zc'] + t['rz'] * u
    return o


def leg(name: str, x: float, y: float, z0: float, z1: float) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=LEG_R[0], radius2=LEG_R[1], depth=z1 - z0,
                                    location=(x, y, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.name = name
    return o


def capsule(name: str, a, b, r: float) -> bpy.types.Object:
    from mathutils import Vector
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r, depth=d.length, location=(a + b) / 2)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return o


def ear(side: int) -> bpy.types.Object:
    e = EAR
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=e['base'], radius2=0.006, depth=e['height'],
                                    location=(side * e['x'], e['y'], e['z'] + e['height'] / 2 - 0.02))
    o = bpy.context.active_object
    o.name = f'ear_{"l" if side > 0 else "r"}'
    o.scale = (1, e['depth'] / e['base'], 1)
    o.rotation_euler = (math.radians(-6), 0, 0)
    o.rotation_euler.y = math.radians(side * e['tilt'])
    return o


def tail() -> bpy.types.Object:
    cu = bpy.data.curves.new('tail', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = TAIL_R
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(TAIL) - 1)
    for p, (y, z) in zip(sp.points, TAIL):
        p.co = (0, y, z, 1)
    sp.use_endpoint_u = True
    sp.order_u = 3
    sp.resolution_u = 8
    o = bpy.data.objects.new('tail', cu)
    bpy.context.collection.objects.link(o)
    # punta redondeada
    ellipsoid('tail_tip', (0, TAIL[-1][0], TAIL[-1][1]), (TAIL_R * 1.15,) * 3, 16)
    return o


def build() -> bpy.types.Object:
    parts = [
        ellipsoid('head', **HEAD),
        ellipsoid('cranium', **CRANIUM),
        ellipsoid('cheeks', **CHEEKS),
        ellipsoid('muzzle', **MUZZLE),
        ellipsoid('neck', **NECK),
        torso_bean(),
        ear(1), ear(-1),
    ]
    for i, (x, y) in enumerate(LEGS):
        parts.append(leg(f'leg_{i}', x, y, FOOT[2], 0.22))
        parts.append(ellipsoid(f'thigh_{i}', (x * 0.95, y, 0.20), (0.075, 0.080, 0.080), 20))
        parts.append(ellipsoid(f'foot_{i}', (x + math.copysign(0.008, x), y - 0.045, FOOT[2]), FOOT, 20))
    for i, (sh, hd) in enumerate(ARMS):
        parts.append(capsule(f'arm_{i}', sh, hd, ARM_R))
        parts.append(ellipsoid(f'shoulder_{i}', sh, (0.060, 0.060, 0.060), 20))
        parts.append(ellipsoid(f'hand_{i}', hd, HAND, 20))
    parts.append(tail())
    parts.append(bpy.data.objects['tail_tip'])

    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    cat = bpy.context.active_object
    # Origen en el suelo entre las patas (0, 0, 0): aplica la posición heredada de la cabeza.
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    cat.name = 'cat'
    cat.data.name = 'cat'

    # Unión suave: remesh por vóxeles + suavizado (redondea las uniones), luego bajar polígonos.
    rm = cat.modifiers.new('remesh', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = 0.008
    sm = cat.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
    sm.factor = 0.8
    sm.iterations = 12
    sm.smooth_type = 'LENGTH_WEIGHTED'
    sm.use_only_smooth = True
    for m in list(cat.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    dec = cat.modifiers.new('decimate', 'DECIMATE')
    dec.ratio = 0.5
    bpy.context.view_layer.update()
    tris = sum(len(p.vertices) - 2 for p in cat.data.polygons)
    dec.ratio = min(1.0, 2800 / max(tris, 1))
    bpy.ops.object.modifier_apply(modifier='decimate')
    cat.data.validate()
    bpy.ops.object.shade_smooth()

    mat = bpy.data.materials.get('cat_fur') or bpy.data.materials.new('cat_fur')
    mat.diffuse_color = (1.0, 0.47, 0.12, 1)  # #FEB660 en lineal aprox.
    cat.data.materials.clear()
    cat.data.materials.append(mat)
    return cat


def setup_refs() -> None:
    """Imágenes de referencia como empties, alineadas con las cámaras ortográficas."""
    size = 720 * K
    zc = (700 - 360) * K  # centro vertical del recorte
    specs = {
        'front': ((0, 0.6, zc), (math.radians(90), 0, 0)),
        'side': ((-0.6, 0, zc), (math.radians(90), 0, math.radians(90))),
        'back': ((0, -0.6, zc), (math.radians(90), 0, math.radians(180))),
    }
    for name, (loc, rot) in specs.items():
        img = bpy.data.images.load(str(HERE / 'refs' / f'{name}.png'), check_existing=True)
        e = bpy.data.objects.new(f'ref_{name}', None)
        e.empty_display_type = 'IMAGE'
        e.data = img
        e.empty_display_size = size
        e.location = loc
        e.rotation_euler = rot
        e.use_empty_image_alpha = True
        e.color[3] = 0.5
        e.empty_image_side = 'FRONT'
        e.hide_render = True
        bpy.context.collection.objects.link(e)


def main() -> dict:
    clear_scene()
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0
    cat = build()
    setup_refs()
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'cat_biped.blend'))
    dims = cat.dimensions
    return {'tris': sum(len(p.vertices) - 2 for p in cat.data.polygons),
            'dims_m': [round(v, 3) for v in dims], 'blend': str(HERE / 'cat_biped.blend')}


result = main()
