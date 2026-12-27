"""(Blender) Exporta cada colección de city.blend a public/models/city/<pieza>.glb.

Uso (headless):
  flatpak run org.blender.Blender -b <repo>/art/blender/city/city.blend --python <repo>/art/blender/city/export_glb.py
La textura de paleta va incrustada en cada glb. Después del export se fuerza el filtro NEAREST
(mag y min, sin mipmaps) en el sampler: las celdas del atlas son colores planos.
"""
import json
import struct
from pathlib import Path

import bpy


def _repo() -> Path:
    """Raíz del repo: desde `__file__`; en exec() por MCP sin `__file__`, desde el .blend abierto."""
    f = globals().get('__file__')
    if f:
        return Path(f).resolve().parents[3]
    if bpy.data.filepath:
        return Path(bpy.data.filepath).resolve().parents[3]
    raise RuntimeError("Sin __file__ ni .blend abierto: usar exec(código, {'__file__': ruta})")


REPO = _repo()
OUT = REPO / 'public/models/city'
PIECES = [
    'road_straight', 'road_corner', 'road_tee', 'road_cross', 'road_end',
    'house_small', 'police_station', 'farm_barn', 'farm_cottage', 'farm_windmill',
    'ind_factory', 'ind_silo', 'ind_yard', 'city_tower_a', 'city_tower_b',
    'tree_autumn', 'street_lamp', 'bench', 'palm_tree',
    'beach_umbrella', 'beach_towel', 'beach_volleyball_net',
    'farm_fence', 'farm_pasture',
    'mil_hangar', 'mil_tower', 'mil_fence',
]
NEAREST = 9728


def patch_samplers(path: Path) -> None:
    data = bytearray(path.read_bytes())
    jlen, _ = struct.unpack_from('<II', data, 12)
    gl = json.loads(data[20:20 + jlen])
    for s in gl.get('samplers', []):
        s['magFilter'] = NEAREST
        s['minFilter'] = NEAREST
    text = json.dumps(gl, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    rest = data[20 + jlen:]
    out = bytearray(data[:12]) + struct.pack('<II', len(text), 0x4E4F534A) + text + rest
    struct.pack_into('<I', out, 8, len(out))
    path.write_bytes(bytes(out))


def main() -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name in PIECES:
        for o in bpy.context.scene.objects:
            o.select_set(False)
        objs = list(bpy.data.collections[name].objects)
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        path = OUT / f'{name}.glb'
        bpy.ops.export_scene.gltf(
            filepath=str(path), export_format='GLB', use_selection=True, export_yup=True,
            export_apply=True, export_texcoords=True, export_normals=True, export_tangents=False,
            export_materials='EXPORT', export_image_format='AUTO', export_animations=False,
            export_extras=False, export_cameras=False, export_lights=False)
        patch_samplers(path)
        sizes[name] = path.stat().st_size // 1024
    return sizes


result = main()
print('EXPORT', result)
