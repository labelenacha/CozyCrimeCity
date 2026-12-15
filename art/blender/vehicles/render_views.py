"""(Blender) Renderiza vistas isométrica + perfil de las 3 motos para inspección visual.

Uso (headless):
  flatpak run org.blender.Blender -b art/blender/vehicles/motos.blend --python art/blender/vehicles/render_views.py
"""
import math
from pathlib import Path
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
PREVIEW = HERE / '_preview'
MOTOS = ['scooter', 'moto_sport', 'moto_cruiser']


def setup_render(scene: bpy.types.Scene) -> None:
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 480
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('preview_world')
    world.use_nodes = False
    world.color = (0.96, 0.91, 0.85)
    scene.world = world


def aim_camera(cam: bpy.types.Object, pos: tuple[float, float, float], target: tuple[float, float, float]) -> None:
    cam.location = Vector(pos)
    direction = Vector(target) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def main() -> None:
    PREVIEW.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    setup_render(scene)

    cam_data = bpy.data.cameras.new('preview_cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 2.4
    cam = bpy.data.objects.new('preview_cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    for name in MOTOS:
        for col in bpy.data.collections:
            col.hide_render = (col.name != name)
        # Vista isométrica 3/4 frente (como en el juego).
        aim_camera(cam, (2.6, -2.6, 2.2), (0.0, 0.0, 0.48))
        scene.render.filepath = str(PREVIEW / f'{name}_iso.png')
        bpy.ops.render.render(write_still=True)

        # Vista perfil estricto.
        aim_camera(cam, (3.2, 0.0, 0.50), (0.0, 0.0, 0.50))
        scene.render.filepath = str(PREVIEW / f'{name}_side.png')
        bpy.ops.render.render(write_still=True)

    print('RENDER', MOTOS)


if __name__ == '__main__':
    main()
