"""(Blender) Renderiza vistas isométrica + perfil de los 5 autos para inspección visual."""
from pathlib import Path
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
PREVIEW = HERE / '_preview'
CARS = ['car_compact', 'car_van', 'car_pickup', 'car_convertible', 'car_police']


def aim_camera(cam: bpy.types.Object, pos: tuple[float, float, float], target: tuple[float, float, float]) -> None:
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()


def main() -> None:
    PREVIEW.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 480
    world = bpy.data.worlds.new('preview_world')
    world.use_nodes = False
    world.color = (0.96, 0.91, 0.85)
    scene.world = world

    cam_data = bpy.data.cameras.new('preview_cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 3.8
    cam = bpy.data.objects.new('preview_cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    for name in CARS:
        for col in bpy.data.collections:
            col.hide_render = (col.name != name)
        aim_camera(cam, (3.8, -3.8, 3.0), (0.0, 0.0, 0.72))
        scene.render.filepath = str(PREVIEW / f'{name}_iso.png')
        bpy.ops.render.render(write_still=True)

    print('RENDER', CARS)


if __name__ == '__main__':
    main()
