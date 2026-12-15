import { kindAt } from './map';
import type { CityGrid, QuarterTurns, RoadKind, Side } from './types';

export type { QuarterTurns, RoadKind } from './types';

/** Lados en sentido antihorario visto desde arriba: un cuarto de vuelta avanza un lugar. */
const CCW: readonly Side[] = ['N', 'W', 'S', 'E'];
const SIDES: readonly Side[] = ['N', 'E', 'S', 'W'];
const TURNS: readonly QuarterTurns[] = [0, 1, 2, 3];

/** Lados con calle de cada pieza en su orientación base (rot 0); los modelos de Blender la respetan. */
const BASE_SIDES: Record<RoadKind, readonly Side[]> = {
  straight: ['N', 'S'],
  corner: ['N', 'E'],
  tee: ['N', 'E', 'S'],
  end: ['N'],
  cross: ['N', 'E', 'S', 'W'],
};

/** Orden de prueba; los tipos no se solapan salvo por rotación, así que el orden no importa. */
const KINDS: readonly RoadKind[] = ['cross', 'tee', 'straight', 'corner', 'end'];

/** Gira un lado `q` cuartos de vuelta antihorarios: N→W, E→N, S→E, W→S con q = 1. */
export function rotateSide(side: Side, q: QuarterTurns): Side {
  const i = CCW.indexOf(side);
  return CCW[(i + q) % 4] as Side;
}

/** Qué vecinas de la celda son calle (fuera del mapa no cuenta como calle). */
export function roadMask(grid: CityGrid, col: number, row: number): Record<Side, boolean> {
  return {
    N: kindAt(grid, col, row - 1) === 'road',
    E: kindAt(grid, col + 1, row) === 'road',
    S: kindAt(grid, col, row + 1) === 'road',
    W: kindAt(grid, col - 1, row) === 'road',
  };
}

/** Pieza y rotación que reproducen la máscara; lanza si no hay ninguna (máscara vacía). */
export function resolveRoad(mask: Record<Side, boolean>): { kind: RoadKind; rot: QuarterTurns } {
  for (const kind of KINDS) {
    for (const rot of TURNS) {
      const rotated = new Set(BASE_SIDES[kind].map((s) => rotateSide(s, rot)));
      if (SIDES.every((s) => rotated.has(s) === mask[s])) return { kind, rot };
    }
  }
  throw new Error('Calle sin vecinas: la máscara no corresponde a ninguna pieza');
}
