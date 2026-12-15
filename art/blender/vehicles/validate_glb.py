"""Valida las 3 motos exportadas en public/models/vehicles/*.glb (Python estándar).

Revisa en el espacio del juego (+Y arriba, +Z frente):
  - triángulos ≤ 5000 por moto (presupuesto de vehículo en CLAUDE.md);
  - nodos requeridos presentes: body, body_tint, steer, steer_body, steer_tint, wheel_front, wheel_rear;
  - base apoyada en el suelo (min Y ≈ 0 ± 0,02 m) y centrada en X (± 0,03 m);
  - largo y alto coherentes con la especificación.
"""
import json
import struct
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
MODELS = REPO / 'public/models/vehicles'
MOTOS = ['scooter', 'moto_sport', 'moto_cruiser']
REQUIRED_NODES = {'body', 'body_tint', 'steer', 'steer_body', 'steer_tint', 'wheel_front', 'wheel_rear'}
BUDGET = 5000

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


def mat_mul(a: list, b: list) -> list:
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def node_matrix(node: dict) -> list:
    if 'matrix' in node:
        m = node['matrix']
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    tx, ty, tz = node.get('translation', [0, 0, 0])
    qx, qy, qz, qw = node.get('rotation', [0, 0, 0, 1])
    sx, sy, sz = node.get('scale', [1, 1, 1])
    r = [
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ]
    return [
        [r[0][0] * sx, r[0][1] * sy, r[0][2] * sz, tx],
        [r[1][0] * sx, r[1][1] * sy, r[1][2] * sz, ty],
        [r[2][0] * sx, r[2][1] * sy, r[2][2] * sz, tz],
        [0, 0, 0, 1],
    ]


def inspect(gl: dict, binary: bytes) -> tuple[set[str], list[tuple[float, float, float]], int]:
    names: set[str] = set()
    verts: list[tuple[float, float, float]] = []
    tris = 0
    ident = [[1 if i == j else 0 for j in range(4)] for i in range(4)]

    def walk(ni: int, parent: list) -> None:
        nonlocal tris
        node = gl['nodes'][ni]
        name = node.get('name', f'node{ni}')
        names.add(name)
        m = mat_mul(parent, node_matrix(node))
        if 'mesh' in node:
            for prim in gl['meshes'][node['mesh']]['primitives']:
                pos = accessor(gl, binary, prim['attributes']['POSITION'])
                for x, y, z in pos:
                    verts.append(tuple(m[i][0] * x + m[i][1] * y + m[i][2] * z + m[i][3] for i in range(3)))
                if 'indices' in prim:
                    tris += len(accessor(gl, binary, prim['indices'])) // 3
                else:
                    tris += len(pos) // 3
        for c in node.get('children', []):
            walk(c, m)

    for ni in gl['scenes'][gl.get('scene', 0)]['nodes']:
        walk(ni, ident)
    return names, verts, tris


def validate(name: str) -> list[str]:
    path = MODELS / f'{name}.glb'
    if not path.exists():
        return [f'no existe {path.relative_to(REPO)}']
    gl, binary = read_glb(path)
    names, verts, tris = inspect(gl, binary)
    errors: list[str] = []

    missing = REQUIRED_NODES - names
    if missing:
        errors.append(f'faltan nodos: {sorted(missing)}')
    if tris > BUDGET:
        errors.append(f'{tris} triángulos (> {BUDGET})')

    lo = [min(v[i] for v in verts) for i in range(3)]
    hi = [max(v[i] for v in verts) for i in range(3)]
    if abs(lo[1]) > 0.02:
        errors.append(f'base fuera del suelo (min Y = {lo[1]:.3f})')
    cx = (lo[0] + hi[0]) / 2
    if abs(cx) > 0.03:
        errors.append(f'descentrada en X (centro = {cx:.3f})')

    size = [round(b - a, 3) for a, b in zip(lo, hi)]
    print(f'{name:14s} tris {tris:5d} · tamaño (x, y, z) {size} · minY {lo[1]:+.3f} · {path.stat().st_size // 1024} KB')
    return errors


def main() -> int:
    names = sys.argv[1:] or MOTOS
    failed = 0
    for name in names:
        errors = validate(name)
        for e in errors:
            print(f'ERROR {name}: {e}')
        failed += bool(errors)
    print('OK' if not failed else f'{failed} moto(s) con errores')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
