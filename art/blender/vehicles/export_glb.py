"""(Blender) Exporta cada moto de motos.blend a public/models/vehicles/<moto>.glb.
Quita el prefijo `<moto>__` al exportar para que todos los GLB compartan nombres de nodo
estándar (`body`, `body_tint`, `steer`, `steer_body`, `steer_tint`, `wheel_front`, `wheel_rear`).
"""
from pathlib import Path
import bpy

REPO = Path(__file__).resolve().parents[3]
OUT = REPO / 'public/models/vehicles'
MOTOS = ['scooter', 'moto_sport', 'moto_cruiser']


def main() -> dict[str, int]:
    OUT.mkdir(parents=True, exist_ok=True)
    sizes: dict[str, int] = {}
    for name in MOTOS:
        for o in bpy.context.scene.objects:
            o.select_set(False)
        objs = list(bpy.data.collections[name].objects)
        prefix = f'{name}__'
        saved_names: list[tuple[bpy.types.Object, str]] = []
        for o in objs:
            saved_names.append((o, o.name))
            if o.name.startswith(prefix):
                o.name = o.name[len(prefix):]
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        path = OUT / f'{name}.glb'
        try:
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
        finally:
            for o, orig in saved_names:
                o.name = orig
        sizes[name] = path.stat().st_size // 1024
    return sizes


if __name__ == '__main__':
    print('EXPORT', main())
