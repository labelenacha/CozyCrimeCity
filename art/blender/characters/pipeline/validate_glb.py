"""Valida cualquier public/models/characters/<id>.glb contra las reglas de CLAUDE.md."""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[4]
CLIPS = {'idle', 'walk', 'run', 'jump', 'fall', 'land'}


def validate_one(cid: str) -> list[str]:
    glb = REPO / 'public/models/characters' / f'{cid}.glb'
    if not glb.exists():
        return [f'{cid}: no existe {glb}']
    data = glb.read_bytes()
    magic, _, _ = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67:
        return [f'{cid}: no es GLB válido']
    jlen, _ = struct.unpack_from('<II', data, 12)
    gl = json.loads(data[20 : 20 + jlen])
    errors: list[str] = []

    tris = 0
    pos_min = pos_max = None
    for mesh in gl.get('meshes', []):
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
        errors.append(f'materiales={len(mats)}, textura={has_tex}')
    if pos_min is None or abs(pos_min[1]) > 0.025:
        errors.append(f'origen fuera del suelo (min Y = {pos_min[1] if pos_min else None})')

    size = [round(b - a, 3) for a, b in zip(pos_min, pos_max)] if pos_min and pos_max else []
    status = 'OK' if not errors else 'FAIL'
    print(f'[validate_glb] {cid}: {status} · tris={tris} · bones={joints} · clips={len(clips)} · size={size} m · {glb.stat().st_size // 1024} KB')
    for e in errors:
        print(f'  ERROR ({cid}): {e}')
    return errors


if __name__ == '__main__':
    ids = sys.argv[1:]
    all_errs: list[str] = []
    for cid in ids:
        all_errs.extend(validate_one(cid))
    sys.exit(1 if all_errs else 0)
