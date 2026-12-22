"""(Blender) Exporta la bazuca de bazooka.blend a public/models/weapons/bazooka.glb."""
from pathlib import Path
import bpy

REPO = Path(__file__).resolve().parents[4]
OUT = REPO / 'public/models/weapons'


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    objs = list(bpy.data.collections['bazooka'].objects)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = OUT / 'bazooka.glb'
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_animations=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
    )
    return path.stat().st_size


if __name__ == '__main__':
    print('EXPORT bazooka.glb bytes:', main())
