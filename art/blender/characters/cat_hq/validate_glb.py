"""Valida public/models/characters/cat.glb contra las reglas de CLAUDE.md.

Uso: python3 art/blender/characters/cat_hq/validate_glb.py
Revisa: triángulos ≤ 3000, clips requeridos, esqueleto, un solo material con textura,
origen en el suelo (min Y ≈ 0), mira a +Z (hocico en Z positivo) y tamaño.
"""
import json
import struct
import sys
from pathlib import Path

GLB = Path(__file__).resolve().parents[4] / 'public/models/characters/cat.glb'
CLIPS = {'idle', 'walk', 'run', 'jump', 'fall', 'land'}


def main() -> int:
    data = GLB.read_bytes()
    magic, _, _ = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'no es GLB'
    jlen, _ = struct.unpack_from('<II', data, 12)
    gl = json.loads(data[20:20 + jlen])
    errors = []

    tris = 0
    pos_min, pos_max = None, None
    for mesh in gl['meshes']:
        for prim in mesh['primitives']:
            tris += gl['accessors'][prim['indices']]['count'] // 3
            acc = gl['accessors'][prim['attributes']['POSITION']]
            pos_min, pos_max = acc['min'], acc['max']
            for attr in ('JOINTS_0', 'WEIGHTS_0', 'TEXCOORD_0', 'NORMAL'):
                if attr not in prim['attributes']:
                    errors.append(f'falta atributo {attr}')
    clips = {a['name'] for a in gl.get('animations', [])}
    joints = len(gl['skins'][0]['joints']) if gl.get('skins') else 0
    mats = gl.get('materials', [])
    has_tex = bool(mats) and 'baseColorTexture' in mats[0].get('pbrMetallicRoughness', {})

    if tris > 3000:
        errors.append(f'{tris} triángulos (> 3000)')
    if CLIPS - clips:
        errors.append(f'faltan clips: {sorted(CLIPS - clips)}')
    if joints < 10:
        errors.append(f'esqueleto con {joints} huesos')
    if len(mats) != 1 or not has_tex:
        errors.append(f'materiales: {len(mats)}, textura: {has_tex}')
    if abs(pos_min[1]) > 0.02:
        errors.append(f'el origen no está en el suelo (min Y = {pos_min[1]:.3f})')
    if pos_max[2] < -pos_min[2]:
        # La cabeza (hocico, +Z) sobresale más del origen que la grupa/cola (-Z).
        errors.append('el gato no parece mirar hacia +Z')
    size = [round(b - a, 3) for a, b in zip(pos_min, pos_max)]
    print(f'triángulos {tris} · huesos {joints} · clips {sorted(clips)} · tamaño (x, y, z) {size} m')
    print(f'min {[round(v, 3) for v in pos_min]} · max {[round(v, 3) for v in pos_max]} · {GLB.stat().st_size // 1024} KB')
    for e in errors:
        print('ERROR:', e)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
