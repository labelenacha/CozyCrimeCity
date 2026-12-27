import type { CellKind, CityGrid, CityMapDef } from './types';

/** Carácter de cada tipo de celda en el mapa. */
export const CELL_CHARS: Record<CellKind, string> = {
  road: '#',
  house: 'H',
  plaza: 'P',
  park: 'T',
  playground: 'J',
  empty: '.',
  barn: 'B',
  crop: 'C',
  cottage: 'c',
  windmill: 'M',
  pasture: 'G',
  factory: 'F',
  silo: 'I',
  yard: 'K',
  tower: 'D',
  beach: 'S',
  water: 'W',
  apron: 'A',
  gate: 'E',
  runway: 'R',
  hangar: 'U',
  control: 'O',
};

const KIND_BY_CHAR = new Map<string, CellKind>(
  (Object.entries(CELL_CHARS) as [CellKind, string][]).map(([kind, ch]) => [ch, kind]),
);

/** Vecinas en 4-vecindad como [dcol, drow]. */
const NEIGHBORS_4: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Lotes que necesitan una calle vecina. */
const NEEDS_ROAD: ReadonlySet<CellKind> = new Set<CellKind>(['house', 'playground']);

/** Celdas donde puede aparecer el gatito. */
const SPAWNABLE: ReadonlySet<CellKind> = new Set<CellKind>(['plaza', 'park', 'empty']);

/**
 * Valida el mapa y lo convierte en grilla. Lanza `Error` con fila y columna (desde 0)
 * para que un mapa mal escrito falle con un mensaje claro y no con un barrio roto.
 * Orden: forma, caracteres, calle aislada, calles conectadas, lotes sin calle, spawn.
 */
export function parseMap(def: CityMapDef): CityGrid {
  const rows = def.rows.length;
  if (rows === 0) throw new Error(`Mapa "${def.name}": no tiene filas`);
  const cols = def.rows[0]?.length ?? 0;
  if (cols === 0) throw new Error(`Mapa "${def.name}": fila 0 vacía`);
  def.rows.forEach((line, row) => {
    if (line.length !== cols) {
      throw new Error(
        `Mapa "${def.name}": la fila ${row} mide ${line.length} y debería medir ${cols}`,
      );
    }
  });

  const kinds: CellKind[] = [];
  def.rows.forEach((line, row) => {
    for (let col = 0; col < cols; col++) {
      const ch = line[col] ?? '';
      const kind = KIND_BY_CHAR.get(ch);
      if (!kind) {
        throw new Error(
          `Mapa "${def.name}": carácter desconocido "${ch}" en fila ${row}, columna ${col}`,
        );
      }
      kinds.push(kind);
    }
  });

  const grid: CityGrid = { cols, rows, cell: def.cell, seed: def.seed, kinds, spawn: def.spawn, ...(def.station ? { station: def.station } : {}) };

  const roadNeighbors = (col: number, row: number): number =>
    NEIGHBORS_4.filter(([dc, dr]) => kindAt(grid, col + dc, row + dr) === 'road').length;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (kindAt(grid, col, row) === 'road' && roadNeighbors(col, row) === 0) {
        throw new Error(`Mapa "${def.name}": calle aislada en fila ${row}, columna ${col}`);
      }
    }
  }

  checkRoadsConnected(grid, def.name);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const kind = kindAt(grid, col, row);
      if (kind && NEEDS_ROAD.has(kind) && roadNeighbors(col, row) === 0) {
        throw new Error(`Mapa "${def.name}": lote sin calle vecina en fila ${row}, columna ${col}`);
      }
    }
  }

  const { col, row } = def.spawn;
  const spawnKind = kindAt(grid, col, row);
  if (!spawnKind) {
    throw new Error(`Mapa "${def.name}": el spawn (fila ${row}, columna ${col}) está fuera del mapa`);
  }
  if (!SPAWNABLE.has(spawnKind)) {
    throw new Error(
      `Mapa "${def.name}": el spawn (fila ${row}, columna ${col}) cae sobre ${spawnKind}; ` +
        'debe ser plaza, parque o baldío',
    );
  }
  if (def.station && kindAt(grid, def.station.col, def.station.row) !== 'house') {
    throw new Error(`Mapa "${def.name}": la comisaría (fila ${def.station.row}, columna ${def.station.col}) debe ser una casa`);
  }
  return grid;
}

/** BFS sobre las celdas de calle: todas deben formar una sola red. */
function checkRoadsConnected(grid: CityGrid, name: string): void {
  const roads: number[] = [];
  grid.kinds.forEach((k, i) => {
    if (k === 'road') roads.push(i);
  });
  if (roads.length === 0) return;
  const first = roads[0] as number;
  const seen = new Set<number>([first]);
  const queue = [first];
  while (queue.length > 0) {
    const i = queue.pop() as number;
    const col = i % grid.cols;
    const row = Math.floor(i / grid.cols);
    for (const [dc, dr] of NEIGHBORS_4) {
      if (kindAt(grid, col + dc, row + dr) !== 'road') continue;
      const j = (row + dr) * grid.cols + (col + dc);
      if (!seen.has(j)) {
        seen.add(j);
        queue.push(j);
      }
    }
  }
  const lost = roads.find((i) => !seen.has(i));
  if (lost !== undefined) {
    throw new Error(
      `Mapa "${name}": calles no conectadas (por ejemplo fila ${Math.floor(lost / grid.cols)}, ` +
        `columna ${lost % grid.cols})`,
    );
  }
}

/** Tipo de la celda, o `null` fuera del mapa. */
export function kindAt(grid: CityGrid, col: number, row: number): CellKind | null {
  if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return null;
  return grid.kinds[row * grid.cols + col] ?? null;
}

/** Centro de la celda en el mundo; el mapa queda centrado en el origen. */
export function cellCenter(grid: CityGrid, col: number, row: number): { x: number; z: number } {
  return {
    x: (col - (grid.cols - 1) / 2) * grid.cell,
    z: (row - (grid.rows - 1) / 2) * grid.cell,
  };
}

/** Semiancho y semialto del mapa, en metros. */
export function mapBounds(grid: CityGrid): { halfX: number; halfZ: number } {
  return { halfX: (grid.cols * grid.cell) / 2, halfZ: (grid.rows * grid.cell) / 2 };
}
