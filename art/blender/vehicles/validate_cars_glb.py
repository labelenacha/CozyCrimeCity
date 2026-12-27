"""Valida los 5 autos exportados en public/models/vehicles/car_*.glb (Python estándar)."""
import sys
from pathlib import Path

from validate_glb import inspect, read_glb

REPO = Path(__file__).resolve().parents[3]
MODELS = REPO / 'public/models/vehicles'
CARS = ['car_compact', 'car_van', 'car_pickup', 'car_convertible', 'car_police']
REQUIRED = {'body', 'body_tint', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'}
# Vehículos de la base militar (build_military.py): no todos llevan las 4 ruedas sueltas.
MILITARY = {
    'tank': {'body', 'body_tint'},
    'quad': REQUIRED | {'steer', 'steer_body'},
    'moto_military': {'body', 'body_tint', 'steer', 'wheel_front', 'wheel_rear'},
    'plane': {'body', 'body_tint', 'wheel_fl', 'wheel_fr', 'prop'},
}
BUDGET = 5000


def validate(name: str) -> list[str]:
    path = MODELS / f'{name}.glb'
    if not path.exists():
        return [f'no existe {path.relative_to(REPO)}']
    gl, binary = read_glb(path)
    names, verts, tris = inspect(gl, binary)
    errors: list[str] = []

    req = set(MILITARY.get(name, REQUIRED))
    if name == 'car_police':
        req.add('siren')
    missing = req - names
    if missing:
        errors.append(f'faltan nodos: {sorted(missing)}')
    if tris > BUDGET:
        errors.append(f'{tris} triángulos (> {BUDGET})')

    lo = [min(v[i] for v in verts) for i in range(3)]
    hi = [max(v[i] for v in verts) for i in range(3)]
    if abs(lo[1]) > 0.025:
        errors.append(f'base fuera del suelo (min Y = {lo[1]:.3f})')
    cx = (lo[0] + hi[0]) / 2
    if abs(cx) > 0.04:
        errors.append(f'descentrado en X (centro = {cx:.3f})')

    size = [round(b - a, 3) for a, b in zip(lo, hi)]
    print(f'{name:16s} tris {tris:5d} · tamaño (x, y, z) {size} · minY {lo[1]:+.3f} · {path.stat().st_size // 1024} KB')
    return errors


def main() -> int:
    names = sys.argv[1:] or CARS
    failed = 0
    for name in names:
        errors = validate(name)
        for e in errors:
            print(f'ERROR {name}: {e}')
        failed += bool(errors)
    print('OK' if not failed else f'{failed} vehículo(s) con errores')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
