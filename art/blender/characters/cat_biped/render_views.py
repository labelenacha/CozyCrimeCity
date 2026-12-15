"""Render ortográfico del gato en las mismas vistas y encuadre que refs/*.png (700×720, K m/px).

Se ejecuta dentro de Blender. Escribe en _preview/:
  sil_<vista>.png    silueta negra sobre blanco (para comparar con la referencia)
  shade_<vista>.png  sombreado simple (para mirar formas)
  iso.png            cámara del juego (isométrica, yaw 45°, pitch 35,26°)
"""
import math
from pathlib import Path

import bpy
from mathutils import Euler

HERE = Path('/home/labelenacha/CrimeCozyCity/art/blender/characters/cat_biped')
OUT = HERE / '_preview'
K = 1.0 / 682
ZC = (700 - 360) * K

VIEWS = {
    'front': ((0, -5, ZC), (90, 0, 0)),
    'side': ((5, 0, ZC), (90, 0, 90)),
    'back': ((0, 5, ZC), (90, 0, 180)),
}


def camera() -> bpy.types.Object:
    cam = bpy.data.objects.get('view_cam')
    if not cam:
        cam = bpy.data.objects.new('view_cam', bpy.data.cameras.new('view_cam'))
        bpy.context.scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 720 * K
    cam.data.clip_end = 50
    return cam


def setup(silhouette: bool) -> None:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.film_transparent = False
    sc.world = sc.world or bpy.data.worlds.new('World')
    sh = sc.display.shading
    sh.color_type = 'SINGLE'
    sh.background_type = 'VIEWPORT'
    sh.background_color = (1, 1, 1)
    sc.view_settings.view_transform = 'Standard'
    if silhouette:
        sh.light = 'FLAT'
        sh.single_color = (0, 0, 0)
    else:
        sh.light = 'STUDIO'
        sh.single_color = (1.0, 0.55, 0.22)
    sh.show_cavity = False
    sh.show_object_outline = not silhouette
    sh.show_shadows = False
    for o in bpy.data.objects:
        if o.type == 'EMPTY':
            o.hide_render = True


def render(name: str, cam: bpy.types.Object, w: int, h: int) -> None:
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = 100
    sc.render.filepath = str(OUT / f'{name}.png')
    bpy.ops.render.render(write_still=True)


def main() -> dict:
    OUT.mkdir(exist_ok=True)
    cam = camera()
    for sil in (True, False):
        setup(sil)
        for name, (loc, rot) in VIEWS.items():
            cam.location = loc
            cam.rotation_euler = Euler([math.radians(a) for a in rot])
            render(('sil_' if sil else 'shade_') + name, cam, 700, 720)
    # Cámara del juego: isométrica.
    setup(False)
    yaw, pitch = math.radians(45), math.radians(35.264)
    d = 6
    cam.location = (d * math.cos(pitch) * math.sin(yaw), -d * math.cos(pitch) * math.cos(yaw), 0.4 + d * math.sin(pitch))
    cam.rotation_euler = Euler((math.radians(90) - pitch, 0, yaw))
    cam.data.ortho_scale = 1.6
    render('iso', cam, 600, 600)
    cam.data.ortho_scale = 720 * K
    return {'out': str(OUT)}


result = main()
