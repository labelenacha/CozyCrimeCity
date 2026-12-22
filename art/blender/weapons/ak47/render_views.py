"""(Blender) Renderiza vistas ortográficas e isométrica del AK-47 para inspección visual."""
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
    cam_data.ortho_scale = 0.85
    cam = bpy.data.objects.new('preview_cam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    center = (0.0, -0.12, -0.02)

    # Perfil izquierdo (cañón hacia la derecha, igual que ak47_ref.jpg)
    aim_camera(cam, (-1.5, -0.12, -0.02), center)
    scene.render.filepath = str(PREVIEW / 'ak47_side_left.png')
    bpy.ops.render.render(write_still=True)

    # Perfil derecho (palanca de carga visible)
    aim_camera(cam, (1.5, -0.12, -0.02), center)
    scene.render.filepath = str(PREVIEW / 'ak47_side_right.png')
    bpy.ops.render.render(write_still=True)

    # Vista isométrica 3/4
    cam_data.ortho_scale = 0.78
    aim_camera(cam, (1.1, -1.1, 0.65), center)
    scene.render.filepath = str(PREVIEW / 'ak47_iso.png')
    bpy.ops.render.render(write_still=True)

    # Vista superior
    cam_data.ortho_scale = 0.85
    aim_camera(cam, (0.0, -0.12, 1.5), center)
    scene.render.filepath = str(PREVIEW / 'ak47_top.png')
    bpy.ops.render.render(write_still=True)

    print('RENDER ak47 previews ok')


if __name__ == '__main__':
    main()
