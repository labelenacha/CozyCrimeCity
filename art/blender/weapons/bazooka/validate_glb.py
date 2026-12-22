"""Valida public/models/weapons/bazooka.glb en el espacio del juego (+Y arriba, +Z ojiva)."""
import json
import struct
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
PATH = REPO / 'public/models/weapons/bazooka.glb'
BUDGET = 1500

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    magic, _, _ = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67:
        raise ValueError('no es GLB')
    jlen, _ = struct.unpack_from('<II', data, 12)
    gl = json.loads(data[20:20 + jlen])
    blen, _ = struct.unpack_from('<II', data, 20 + jlen)
    return gl, data[28 + jlen:28 + jlen + blen]


def accessor(gl: dict, binary: bytes, idx: int) -> list:
    acc = gl['accessors'][idx]
    view = gl['bufferViews'][acc['bufferView']]
    fmt, size = COMP[acc['componentType']]
    n = NCOMP[acc['type']]
    stride = view.get('byteStride', size * n)
    base = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    out = []
    for i in range(acc['count']):
        vals = struct.unpack_from('<' + fmt * n, binary, base + i * stride)
        out.append(vals if n > 1 else vals[0])
    return out


def main() -> int:
    if not PATH.exists():
        print(f'ERROR: no existe {PATH}')
        return 1
    gl, binary = read_glb(PATH)
    verts: list[tuple[float, float, float]] = []
    tris = 0
    for mesh in gl.get('meshes', []):
        for prim in mesh['primitives']:
            pos = accessor(gl, binary, prim['attributes']['POSITION'])
            verts.extend(pos)
            if 'indices' in prim:
                tris += len(accessor(gl, binary, prim['indices'])) // 3
            else:
                tris += len(pos) // 3
    lo = [min(v[i] for v in verts) for i in range(3)]
    hi = [max(v[i] for v in verts) for i in range(3)]
    size = [round(b - a, 3) for a, b in zip(lo, hi)]
    print(f'bazooka.glb tris={tris} size(x,y,z)={size} z=[{lo[2]:+.3f},{hi[2]:+.3f}] bytes={PATH.stat().st_size}')
    errors: list[str] = []
    if tris > BUDGET:
        errors.append(f'excede presupuesto ({tris} > {BUDGET})')
    if hi[2] < 0.35:
        errors.append(f'ojiva no apunta hacia +Z (max Z = {hi[2]:.3f})')
    if lo[2] > -0.35:
        errors.append(f'tobera trasera demasiado corta hacia -Z (min Z = {lo[2]:.3f})')
    for e in errors:
        print('ERROR:', e)
    print('OK' if not errors else 'FAIL')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
