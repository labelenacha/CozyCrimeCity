"""Valida las piezas de ciudad exportadas en public/models/city/*.glb (Python del sistema, sin dependencias).

Uso: python3 art/blender/city/validate_glb.py [pieza ...]
Revisa, en el espacio del juego (+Y arriba, N = -Z, E = +X):
  - triángulos dentro del presupuesto (calle, árbol y farol ≤ 500; casa ≤ 5000);
  - base en el suelo (min Y ≈ 0 ± 0,01) y centrado en X/Z (± 0,05; la casa, por la huella `walls_tint`);
  - un solo material con la textura de paleta incrustada (`baseColorTexture`);
  - calles de 6,00 × 6,00 m (± 0,01) con vereda a 0,15 m, y su orientación base
    (straight N-S, corner N+E, tee N+E+S, end N, cross todo): en cada lado cerrado la franja de vereda
    cubre el medio del borde; en cada lado abierto no; las cuatro esquinas son vereda; la calzada no;
  - casa: malla `walls_tint`, huella 4 × 4, ≈ 3 m de alto y la puerta hacia +Z;
  - árbol y farol: ≈ 3 m de alto.
"""
import json
import math
import struct
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
MODELS = REPO / 'public/models/city'

ROADS = {
    'road_straight': {'N', 'S'},
    'road_corner': {'N', 'E'},
    'road_tee': {'N', 'E', 'S'},
    'road_cross': {'N', 'E', 'S', 'W'},
    'road_end': {'N'},
}
BUILDINGS = {
    'house_small': (2.7, 3.3, True),
    'police_station': (4.8, 6.2, False),
    'farm_barn': (3.8, 5.5, False),
    'farm_cottage': (2.8, 3.8, True),
    'farm_windmill': (5.2, 6.4, False),
    'ind_factory': (5.5, 7.2, True),
    'ind_silo': (4.8, 6.2, False),
    'ind_yard': (2.8, 3.9, True),
    'city_tower_a': (10.5, 13.0, True),
    'city_tower_b': (14.5, 18.0, True),
    'mil_hangar': (4.2, 4.8, False),
    'mil_tower': (7.4, 8.2, False),
}
PROPS = {
    # nombre: (alto_min, alto_max, necesita_tint, presupuesto_tris, tol_centro)
    'tree_autumn': (2.6, 3.4, False, 2400, 0.45),
    'street_lamp': (2.8, 3.3, False, 2000, 0.20),
    'bench': (0.70, 1.00, False, 2400, 0.25),
    'palm_tree': (3.4, 4.3, False, 2400, 0.65),
    'beach_umbrella': (2.1, 2.6, True, 1600, 0.20),
    'beach_towel': (0.10, 0.30, True, 1600, 0.25),
    'beach_volleyball_net': (1.6, 2.1, False, 2400, 0.30),
    'farm_fence': (0.80, 1.05, False, 2400, 0.25),
    'farm_pasture': (0.80, 1.25, False, 2400, 2.50),
    'mil_fence': (1.5, 1.9, False, 1400, 0.25),
}
PIECES = [*ROADS, *BUILDINGS, *PROPS]
BUDGET = {
    **{name: 5000 for name in BUILDINGS},
    **{name: spec[3] for name, spec in PROPS.items()},
}
CELL = 6.0
CURB = 0.15
SIDEWALK = 0.8

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


# --- Lectura del GLB --------------------------------------------------------------------------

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


def meshes(gl: dict, binary: bytes) -> dict:
    """{nombre de nodo: (vértices en mundo, triángulos como índices, n.º de primitivos)}."""
    out = {}
    ident = [[1 if i == j else 0 for j in range(4)] for i in range(4)]

    def walk(ni: int, parent: list) -> None:
        node = gl['nodes'][ni]
        m = mat_mul(parent, node_matrix(node))
        if 'mesh' in node:
            verts, tris = [], []
            prims = gl['meshes'][node['mesh']]['primitives']
            for prim in prims:
                base = len(verts)
                for x, y, z in accessor(gl, binary, prim['attributes']['POSITION']):
                    verts.append(tuple(m[i][0] * x + m[i][1] * y + m[i][2] * z + m[i][3] for i in range(3)))
                idx = accessor(gl, binary, prim['indices']) if 'indices' in prim else list(range(len(verts) - base))
                tris += [(base + idx[k], base + idx[k + 1], base + idx[k + 2]) for k in range(0, len(idx), 3)]
            out[node.get('name', f'node{ni}')] = (verts, tris, len(prims))
        for c in node.get('children', []):
            walk(c, m)

    for ni in gl['scenes'][gl.get('scene', 0)]['nodes']:
        walk(ni, ident)
    return out


# --- Geometría auxiliar ----------------------------------------------------------------------

def bbox(verts: list) -> tuple[list, list]:
    return [min(v[i] for v in verts) for i in range(3)], [max(v[i] for v in verts) for i in range(3)]


def covered_at(verts: list, tris: list, x: float, z: float, y: float, tol: float = 0.01) -> bool:
    """¿Hay un triángulo horizontal a la altura `y` que cubra el punto (x, z)?"""
    for a, b, c in tris:
        pa, pb, pc = verts[a], verts[b], verts[c]
        if any(abs(p[1] - y) > tol for p in (pa, pb, pc)):
            continue
        d1 = (x - pb[0]) * (pa[2] - pb[2]) - (pa[0] - pb[0]) * (z - pb[2])
        d2 = (x - pc[0]) * (pb[2] - pc[2]) - (pb[0] - pc[0]) * (z - pc[2])
        d3 = (x - pa[0]) * (pc[2] - pa[2]) - (pc[0] - pa[0]) * (z - pa[2])
        if not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0)):
            return True
    return False


SIDE_DIR = {'N': (0, -1), 'S': (0, 1), 'E': (1, 0), 'W': (-1, 0)}


def check_road(name: str, verts: list, tris: list, lo: list, hi: list, errors: list) -> None:
    open_sides = ROADS[name]
    sx, sz = hi[0] - lo[0], hi[2] - lo[2]
    if abs(sx - CELL) > 0.01 or abs(sz - CELL) > 0.01:
        errors.append(f'mide {sx:.3f} × {sz:.3f} m (debe ser 6,00 × 6,00)')
    if abs(hi[1] - CURB) > 0.01:
        errors.append(f'la vereda llega a y = {hi[1]:.3f} (debe ser 0,15)')
    half = CELL / 2
    inside = half - SIDEWALK * 0.85  # dentro de la franja de vereda (deja margen al bisel)
    outside = half - SIDEWALK - 0.1  # ya en la calzada
    for side, (dx, dz) in SIDE_DIR.items():
        on_strip = covered_at(verts, tris, dx * inside, dz * inside, CURB)
        if side in open_sides and on_strip:
            errors.append(f'lado {side} debería estar abierto (hay vereda en medio del borde)')
        if side not in open_sides and not on_strip:
            errors.append(f'lado {side} debería estar cerrado (falta vereda en medio del borde)')
        if covered_at(verts, tris, dx * outside, dz * outside, CURB):
            errors.append(f'la vereda del lado {side} invade la calzada (más de 0,8 m)')
    for cx in (-1, 1):
        for cz in (-1, 1):
            p = half - SIDEWALK / 2
            if not covered_at(verts, tris, cx * p, cz * p, CURB):
                errors.append(f'la esquina ({cx:+d}, {cz:+d}) no es vereda')
    if covered_at(verts, tris, 0, 0, CURB) or not covered_at(verts, tris, 0.3, 0.3, 0, 0.02):
        errors.append('el centro de la celda no es calzada a y = 0')


def validate(name: str) -> list:
    path = MODELS / f'{name}.glb'
    if not path.exists():
        return [f'no existe {path.relative_to(REPO)}']
    gl, binary = read_glb(path)
    errors = []
    parts = meshes(gl, binary)
    verts = [v for vs, _, _ in parts.values() for v in vs]
    tris_n = sum(len(t) for _, t, _ in parts.values())
    budget = BUDGET.get(name, 500)
    if tris_n > budget:
        errors.append(f'{tris_n} triángulos (> {budget})')

    mats = gl.get('materials', [])
    tex = mats[0].get('pbrMetallicRoughness', {}).get('baseColorTexture') if len(mats) == 1 else None
    if len(mats) != 1 or tex is None:
        errors.append(f'materiales: {len(mats)}, textura base: {tex is not None}')
    else:
        image = gl['images'][gl['textures'][tex['index']]['source']]
        if 'bufferView' not in image:
            errors.append('la textura de paleta no está incrustada en el glb')
        if 'palette' not in image.get('name', ''):
            errors.append(f'la textura no es la paleta ({image.get("name")})')
        sampler = gl['samplers'][gl['textures'][tex['index']]['sampler']] if 'sampler' in gl['textures'][tex['index']] else {}
        if sampler.get('magFilter') != 9728:
            errors.append('la textura no usa filtro NEAREST')

    lo, hi = bbox(verts)
    if abs(lo[1]) > 0.01:
        errors.append(f'la base no está en el suelo (min Y = {lo[1]:.3f})')
    ref_lo, ref_hi = (bbox(parts['walls_tint'][0]) if name == 'house_small' and 'walls_tint' in parts else (lo, hi))
    cx, cz = (ref_lo[0] + ref_hi[0]) / 2, (ref_lo[2] + ref_hi[2]) / 2
    center_tol = 0.05 if name in ROADS or name == 'house_small' else (PROPS[name][4] if name in PROPS else 0.45)
    if abs(cx) > center_tol or abs(cz) > center_tol:
        errors.append(f'no está centrada en X/Z (centro {cx:.3f}, {cz:.3f})')

    if name in ROADS:
        all_tris, base = [], 0
        for vs, ts, _ in parts.values():
            all_tris += [(a + base, b + base, c + base) for a, b, c in ts]
            base += len(vs)
        check_road(name, verts, all_tris, lo, hi, errors)
    elif name == 'house_small':
        if 'walls_tint' not in parts:
            errors.append('falta la malla walls_tint')
        else:
            fx, fz = ref_hi[0] - ref_lo[0], ref_hi[2] - ref_lo[2]
            if abs(fx - 4) > 0.05 or abs(fz - 4) > 0.05:
                errors.append(f'la huella de las paredes mide {fx:.2f} × {fz:.2f} (debe ser 4 × 4)')
        if not 2.7 <= hi[1] <= 3.3:
            errors.append(f'alto {hi[1]:.2f} m (≈ 3 m)')
        others = [v for n, (vs, _, _) in parts.items() if n != 'walls_tint' for v in vs]
        door = [v for v in others if abs(v[0]) < 0.5 and 0.3 < v[1] < 1.4]
        if not door or max(v[2] for v in door) < 2.0 or min(v[2] for v in door) < -1.9:
            errors.append('la puerta no está en el frente (+Z)')
    elif name in BUILDINGS:
        h_lo, h_hi, needs_tint = BUILDINGS[name]
        if needs_tint and not any(n.endswith('_tint') for n in parts):
            errors.append('falta una malla *_tint')
        if not h_lo <= hi[1] <= h_hi:
            errors.append(f'alto {hi[1]:.2f} m (esperado {h_lo}–{h_hi} m)')
    elif name in PROPS:
        h_lo, h_hi, needs_tint, _, _ = PROPS[name]
        if needs_tint and not any(n.endswith('_tint') for n in parts):
            errors.append('falta una malla *_tint')
        if not h_lo <= hi[1] <= h_hi:
            errors.append(f'alto {hi[1]:.2f} m (esperado {h_lo}–{h_hi} m)')
    else:
        if not 2.6 <= hi[1] <= 3.4:
            errors.append(f'alto {hi[1]:.2f} m (≈ 3 m)')

    size = [round(b - a, 3) for a, b in zip(lo, hi)]
    print(f'{name:14s} tris {tris_n:5d} · mallas {sorted(parts)} · tamaño (x, y, z) {size} · '
          f'{path.stat().st_size // 1024} KB')
    return errors


def main() -> int:
    names = sys.argv[1:] or PIECES
    failed = 0
    for name in names:
        try:
            errors = validate(name)
        except Exception as exc:  # noqa: BLE001
            errors = [f'no se pudo leer: {exc}']
        for e in errors:
            print(f'ERROR {name}: {e}')
        failed += bool(errors)
    print('OK' if not failed else f'{failed} pieza(s) con errores')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
