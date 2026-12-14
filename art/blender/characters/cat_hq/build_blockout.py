"""Blockout del gato protagonista a partir de la hoja de modelado (checkpoint 1: silueta).

Se ejecuta dentro de Blender (vía MCP):
    exec(open('<repo>/art/blender/characters/cat_hq/build_blockout.py').read())

Convenciones: 1 unidad = 1 m, +Z arriba, el gato mira hacia -Y (al exportar a glTF queda mirando a +Z),
origen en el suelo entre las patas. Medidas tomadas de refs/side.png y refs/front.png con
K = 0,9/602 m/px (make_refs.py). Todas las cifras de PARTS están en metros.
"""
import math
from pathlib import Path

import bpy

REPO = Path(bpy.path.abspath('//')).parents[3] if bpy.data.filepath else Path('/home/labelenacha/CrimeCozyCity')
HERE = REPO / 'art/blender/characters/cat_hq'
K = 0.9 / 602

# ---------------------------------------------------------------- medidas (m)
HEAD = dict(loc=(0, -0.245, 0.630), r=(0.262, 0.215, 0.190))
CRANIUM = dict(loc=(0, -0.215, 0.705), r=(0.250, 0.190, 0.130))  # cabeza ancha arriba (forma de "pan")
MUZZLE = dict(loc=(0, -0.360, 0.535), r=(0.115, 0.068, 0.062))
CHEEKS = dict(loc=(0, -0.275, 0.580), r=(0.262, 0.175, 0.125))  # ensancha la cara a la altura de las mejillas
BODY_FRONT = dict(loc=(0, -0.110, 0.330), r=(0.205, 0.200, 0.180))
BODY_REAR = dict(loc=(0, 0.125, 0.330), r=(0.200, 0.175, 0.180))
BACK = dict(loc=(0, 0.020, 0.360), r=(0.185, 0.250, 0.150))  # rellena la silla entre pecho y cadera: lomo recto
CHEST = dict(loc=(0, -0.225, 0.415), r=(0.165, 0.105, 0.125))
LEG_R = (0.054, 0.072)  # radio abajo / arriba (patas que se ensanchan hacia el cuerpo)
LEGS = [  # (x, y) del pie; las patas suben hasta dentro del cuerpo
    (-0.100, -0.180), (0.100, -0.180),
    (-0.125, 0.195), (0.125, 0.195),
]
PAW = (0.062, 0.066, 0.036)  # radios del pie (achatado, un poco más largo hacia adelante)
TAIL = [(0.255, 0.405), (0.295, 0.480), (0.320, 0.540), (0.316, 0.600), (0.303, 0.660),
        (0.310, 0.720), (0.335, 0.775)]  # (y, z) a lo largo de la cola
TAIL_R = 0.038
EAR = dict(base=0.100, height=0.165, depth=0.070, x=0.165, y=-0.210, z=0.765, tilt=10)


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


def leg(name: str, x: float, y: float, z0: float, z1: float) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=LEG_R[0], radius2=LEG_R[1], depth=z1 - z0,
                                    location=(x, y, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.name = name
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
        ellipsoid('body_front', **BODY_FRONT),
        ellipsoid('body_rear', **BODY_REAR),
        ellipsoid('back', **BACK),
        ellipsoid('chest', **CHEST),
        ear(1), ear(-1),
    ]
    for i, (x, y) in enumerate(LEGS):
        parts.append(leg(f'leg_{i}', x, y, PAW[2], 0.30))
        # hombro / anca redondeados donde la pata entra al cuerpo (evita bordes duros)
        hr = (0.080, 0.095, 0.110) if y > 0 else (0.072, 0.080, 0.100)
        parts.append(ellipsoid(f'haunch_{i}', (x * 0.92, y, 0.30), hr, 20))
        parts.append(ellipsoid(f'paw_{i}', (x + math.copysign(0.008, x), y - 0.012, PAW[2]), PAW, 20))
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
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'cat_hq.blend'))
    dims = cat.dimensions
    return {'tris': sum(len(p.vertices) - 2 for p in cat.data.polygons),
            'dims_m': [round(v, 3) for v in dims], 'blend': str(HERE / 'cat_hq.blend')}


result = main()
