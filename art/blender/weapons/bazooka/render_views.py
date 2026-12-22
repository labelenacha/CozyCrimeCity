"""(Blender) Renderiza vistas ortográficas e isométrica de la bazuca para inspección visual."""
from pathlib import Path
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
PREVIEW = HERE / '_preview'


def setup_render(scene: bpy.types.Scene) -> None:
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.render.resolution_x = 800
    scene.render.resolution_y = 480
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('preview_world')
    world.use_nodes = False
    world.color = (0.96, 0.94, 0.91)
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
    cam_data.ortho_scale = 1.0
    cam = bpy.data.objects.new('preview_cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    center = (0.0, 0.02, 0.04)

    # Perfil izquierdo (ojiva hacia la derecha, igual que bazooka_ref.png)
    aim_camera(cam, (-1.8, 0.02, 0.04), center)
    scene.render.filepath = str(PREVIEW / 'bazooka_side_left.png')
    bpy.ops.render.render(write_still=True)

    # Perfil derecho
    aim_camera(cam, (1.8, 0.02, 0.04), center)
    scene.render.filepath = str(PREVIEW / 'bazooka_side_right.png')
    bpy.ops.render.render(write_still=True)

    # Vista isométrica 3/4
    cam_data.ortho_scale = 0.92
    aim_camera(cam, (1.2, -1.2, 0.72), center)
    scene.render.filepath = str(PREVIEW / 'bazooka_iso.png')
    bpy.ops.render.render(write_still=True)

    # Vista superior
    cam_data.ortho_scale = 1.0
    aim_camera(cam, (0.0, 0.02, 1.8), center)
    scene.render.filepath = str(PREVIEW / 'bazooka_top.png')
    bpy.ops.render.render(write_still=True)

    print('RENDER bazooka previews ok')


if __name__ == '__main__':
    main()
