"""(Blender) Render isométrico de cada pieza (cámara del juego: yaw 45°, pitch 35,26°) en _preview/.

Uso (headless):
  flatpak run org.blender.Blender -b <repo>/art/blender/city/city.blend --python <repo>/art/blender/city/render_views.py
Escribe _preview/<pieza>.png (Workbench, colores de la textura) y _preview/top_<pieza>.png (planta,
solo calles). Después, `python3 art/blender/city/preview_sheet.py` las pone junto a su referencia.
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector


def _repo() -> Path:
    """Raíz del repo: desde `__file__`; en exec() por MCP sin `__file__`, desde el .blend abierto."""
    f = globals().get('__file__')
    if f:
        return Path(f).resolve().parents[3]
    if bpy.data.filepath:
        return Path(bpy.data.filepath).resolve().parents[3]
    raise RuntimeError("Sin __file__ ni .blend abierto: usar exec(código, {'__file__': ruta})")


HERE = _repo() / 'art/blender/city'
OUT = HERE / '_preview'
PIECES = [
    'road_straight', 'road_corner', 'road_tee', 'road_cross', 'road_end',
    'house_small', 'police_station', 'farm_barn', 'farm_cottage', 'farm_windmill',
    'ind_factory', 'ind_silo', 'ind_yard', 'city_tower_a', 'city_tower_b',
    'tree_autumn', 'street_lamp', 'bench', 'palm_tree',
    'beach_umbrella', 'beach_towel', 'beach_volleyball_net',
    'farm_fence', 'farm_pasture',
    'mil_hangar', 'mil_tower', 'mil_fence',
]


def setup() -> bpy.types.Object:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.resolution_x = sc.render.resolution_y = 640
    sc.render.film_transparent = False
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'TEXTURE'
    sh.background_type = 'VIEWPORT'
    sh.background_color = (0.97, 0.94, 0.9)
    sh.show_object_outline = False
    sh.show_cavity = False
    sh.show_shadows = False
    sh.show_backface_culling = True
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.get('preview_cam')
    if not cam:
        cam = bpy.data.objects.new('preview_cam', bpy.data.cameras.new('preview_cam'))
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 100
    sc.camera = cam
    return cam


def frame(cam: bpy.types.Object, objs: list, iso: bool) -> None:
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    centre = (lo + hi) / 2
    size = (hi - lo).length
    if iso:
        # dirección hacia la cámara en el juego (1, 1, 1)/√3 → Blender (1, -1, 1)/√3
        d = Vector((1, -1, 1)).normalized()
        cam.location = centre + d * 30
        cam.rotation_euler = (math.radians(90 - 35.264), 0, math.radians(45))
        cam.data.ortho_scale = size * 1.05
    else:
        cam.location = centre + Vector((0, 0, 30))
        cam.rotation_euler = (0, 0, 0)
        cam.data.ortho_scale = max(hi.x - lo.x, hi.y - lo.y) * 1.08


def main() -> list:
    OUT.mkdir(exist_ok=True)
    cam = setup()
    sc = bpy.context.scene
    written = []
    for name in PIECES:
        for col in bpy.data.collections:
            for o in col.objects:
                o.hide_render = col.name != name
        objs = list(bpy.data.collections[name].objects)
        for iso in (True, False) if name.startswith('road') else (True,):
            frame(cam, objs, iso)
            path = OUT / f'{"" if iso else "top_"}{name}.png'
            sc.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            written.append(path.name)
    for col in bpy.data.collections:
        for o in col.objects:
            o.hide_render = False
    return written


result = main()
print('RENDER', result)
