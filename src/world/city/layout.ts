import { CURB, HOUSE_VARIANTS, PLAYGROUND_STAIRS, SIDEWALK } from '../../data/city-pieces';
import { cellCenter, kindAt } from './map';
import { mulberry32 } from './rng';
import { resolveRoad, roadMask } from './roads';
import type { CityGrid, CityLayout, PieceId, PieceInstance, RoadKind, Side } from './types';

const ROAD_PIECE: Record<RoadKind, PieceId> = {
  straight: 'road_straight',
  corner: 'road_corner',
  tee: 'road_tee',
  cross: 'road_cross',
  end: 'road_end',
};

/** Orden de búsqueda de la calle vecina de una casa, con su dirección (N = −Z, E = +X, S = +Z, O = −X). */
const FACING: readonly { side: Side; dx: number; dz: number }[] = [
  { side: 'N', dx: 0, dz: -1 },
  { side: 'E', dx: 1, dz: 0 },
  { side: 'S', dx: 0, dz: 1 },
  { side: 'W', dx: -1, dz: 0 },
];

/** Radio máximo del jitter de props dentro de una celda de parque (deja margen a la vereda). */
const PARK_RANGE = 2.4;
/** Radio del jitter del banco: su caja (1,6 m, girada) debe quedar dentro de la celda (3 − 0,84). */
const BENCH_RANGE = 2.1;
const TREE_MIN_DISTANCE = 1.5;
/** Distancia de los bancos al centro del bloque de plaza. */
const PLAZA_BENCH_OFFSET = 2.2;

/**
 * Rotación Y (convención de Three.js: (x, z) → (x cosθ + z sinθ, −x sinθ + z cosθ)) que lleva
 * +Z local hacia la dirección (dx, dz).
 */
function facing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/**
 * Convierte la grilla en instancias de piezas y props. Determinista: el RNG se consume en
 * orden de filas (fila 0 primero), una celda tras otra.
 */
export function layoutCity(grid: CityGrid): CityLayout {
  const rng = mulberry32(grid.seed);
  const instances: PieceInstance[] = [];
  const landmarks: CityLayout['landmarks'] = {};
  const add = (piece: PieceId, x: number, y: number, z: number, rotY = 0, variant = 0): void => {
    instances.push({ piece, x, y, z, rotY, variant });
  };

  // Bloques de plaza 2×2 (greedy, en orden de filas); el resto de celdas de plaza queda suelto.
  const inBlock = new Set<number>();
  const blocks: { col: number; row: number }[] = [];
  const isFreePlaza = (c: number, r: number): boolean =>
    kindAt(grid, c, r) === 'plaza' && !inBlock.has(r * grid.cols + c);
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (
        isFreePlaza(col, row) &&
        isFreePlaza(col + 1, row) &&
        isFreePlaza(col, row + 1) &&
        isFreePlaza(col + 1, row + 1)
      ) {
        for (const [c, r] of [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]] as const) {
          inBlock.add(r * grid.cols + c);
        }
        blocks.push({ col, row });
      }
    }
  }

  let station: CityLayout['station'] | null = null;
  const lampsPerStreet = new Map<string, number>();
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const kind = kindAt(grid, col, row);
      const { x, z } = cellCenter(grid, col, row);
      if (kind === 'road') {
        const mask = roadMask(grid, col, row);
        const { kind: roadKind, rot } = resolveRoad(mask);
        add(ROAD_PIECE[roadKind], x, 0, z, (rot * Math.PI) / 2);
        if (roadKind === 'straight' && (col + row) % 2 === 0) {
          // Calle norte-sur (rot 0): veredas en ±X; este-oeste (rot 1): veredas en ±Z.
          // El lado alterna con cada farol de la misma calle (columna o fila), en orden de recorrido.
          const street = rot === 0 ? `ns${col}` : `ew${row}`;
          const n = lampsPerStreet.get(street) ?? 0;
          lampsPerStreet.set(street, n + 1);
          const side = n % 2 === 0 ? 1 : -1;
          const off = 3 - SIDEWALK / 2;
          if (rot === 0) add('street_lamp', x + side * off, CURB, z);
          else add('street_lamp', x, CURB, z + side * off);
        }
        continue;
      }
      if (kind === null) continue;

      add('lot_ground', x, 0, z);
      if (kind === 'house') {
        const roadMaskHere = roadMask(grid, col, row);
        const dir = FACING.find((f) => roadMaskHere[f.side]) ?? FACING[0];
        const variant = Math.floor(rng() * HOUSE_VARIANTS);
        add('house_small', x, CURB, z, facing(dir?.dx ?? 0, dir?.dz ?? 1), variant);
        if (grid.station && grid.station.col === col && grid.station.row === row) {
          // Mitad de la vereda de la calle a la que da la puerta.
          const out = grid.cell / 2 + SIDEWALK / 2;
          const dx = dir?.dx ?? 0;
          const dz = dir?.dz ?? 1;
          station = { x: x + dx * out, y: CURB, z: z + dz * out, yaw: facing(dx, dz) };
        }
      } else if (kind === 'park') {
        const jitter = (): number => (rng() * 2 - 1) * PARK_RANGE;
        const bench = { x: (jitter() * BENCH_RANGE) / PARK_RANGE, z: (jitter() * BENCH_RANGE) / PARK_RANGE };
        const placed: { x: number; z: number }[] = [bench];
        const wanted = 2 + Math.floor(rng() * 3);
        for (let attempt = 0; attempt < 200 && placed.length < wanted + 1; attempt++) {
          const p = { x: jitter(), z: jitter() };
          if (placed.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= TREE_MIN_DISTANCE)) placed.push(p);
        }
        add('bench', x + bench.x, CURB, z + bench.z, rng() * Math.PI * 2);
        for (const p of placed.slice(1)) add('tree_autumn', x + p.x, CURB, z + p.z, rng() * Math.PI * 2);
      } else if (kind === 'plaza') {
        add('plaza_floor', x, CURB, z);
        if (!inBlock.has(row * grid.cols + col)) add('bench', x, CURB, z + 1.5);
      } else if (kind === 'playground') {
        add('playground', x, CURB, z);
        // Marco local: +Z local = frente, rotY = 0.
        landmarks.playground = { x: x + PLAYGROUND_STAIRS.x, y: CURB, z: z + PLAYGROUND_STAIRS.z };
      }
    }
  }

  for (const b of blocks) {
    const a = cellCenter(grid, b.col, b.row);
    const d = cellCenter(grid, b.col + 1, b.row + 1);
    const cx = (a.x + d.x) / 2;
    const cz = (a.z + d.z) / 2;
    for (const f of FACING) {
      // El banco mira al centro del bloque.
      add('bench', cx + f.dx * PLAZA_BENCH_OFFSET, CURB, cz + f.dz * PLAZA_BENCH_OFFSET, facing(-f.dx, -f.dz));
    }
  }

  const s = cellCenter(grid, grid.spawn.col, grid.spawn.row);
  const spawn = { x: s.x, y: CURB, z: s.z };
  return { grid, instances, spawn, station: station ?? { ...spawn, yaw: 0 }, landmarks };
}
