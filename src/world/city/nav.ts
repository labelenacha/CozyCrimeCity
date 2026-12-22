import { CURB, LANE, SIDEWALK } from '../../data/city-pieces';
import { cellCenter, kindAt } from './map';
import { resolveRoad, roadMask } from './roads';
import type { CityGrid, NavEdge, NavGraph, NavNode, Side } from './types';

const SIDES: readonly Side[] = ['N', 'E', 'S', 'W'];
const OPPOSITE: Record<Side, Side> = { N: 'S', E: 'W', S: 'N', W: 'E' };
/** Dirección (dx, dz) de cada lado; norte = −Z. */
const DIR: Record<Side, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

type Corner = 'NE' | 'NW' | 'SE' | 'SW';
/** Esquinas de cada lado, y la esquina equivalente al otro lado de la frontera. */
const SIDE_CORNERS: Record<Side, readonly [Corner, Corner]> = {
  N: ['NW', 'NE'],
  E: ['NE', 'SE'],
  S: ['SW', 'SE'],
  W: ['NW', 'SW'],
};
const ACROSS: Record<Corner, Record<Side, Corner>> = {
  NE: { N: 'SE', E: 'NW', S: 'SE', W: 'NW' },
  NW: { N: 'SW', E: 'NE', S: 'SW', W: 'NE' },
  SE: { N: 'NE', E: 'SW', S: 'NE', W: 'SW' },
  SW: { N: 'NW', E: 'SE', S: 'NW', W: 'SE' },
};

const laneId = (col: number, row: number, side: Side, dir: 'in' | 'out'): string =>
  `lane:${col},${row}:${side}:${dir}`;
const walkId = (col: number, row: number, tag: Corner | 'center'): string =>
  `walk:${col},${row}:${tag}`;

/**
 * Grafo de navegación del barrio. Carriles: nodos en el borde de cada celda, a la derecha del
 * sentido de marcha; `out(celda, lado)` e `in(vecina, lado opuesto)` coinciden en el espacio
 * (arista de largo 0). Senderos: esquinas de vereda por celda de calle y un nodo por lote.
 * Orden estable: celdas en row-major.
 */
export function buildNavGraph(grid: CityGrid): NavGraph {
  const laneNodes: NavNode[] = [];
  const laneEdges: NavEdge[] = [];
  const walkNodes: NavNode[] = [];
  const walkEdges: NavEdge[] = [];
  const seen = new Set<string>();
  const walkEdge = (a: string, b: string, crosswalk?: boolean): void => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    walkEdges.push(crosswalk ? { from: a, to: b, crosswalk: true } : { from: a, to: b });
  };

  const cornerOff = grid.cell / 2 - SIDEWALK / 2;
  const half = grid.cell / 2;

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const { x: cx, z: cz } = cellCenter(grid, col, row);
      if (kindAt(grid, col, row) !== 'road') {
        walkNodes.push({ id: walkId(col, row, 'center'), x: cx, y: CURB, z: cz });
        continue;
      }
      const mask = roadMask(grid, col, row);
      const open = SIDES.filter((s) => mask[s]);

      // Carriles: in entra a la celda (marcha −d), out sale (marcha d); derecha = (−dz, dx).
      for (const s of open) {
        const [dx, dz] = DIR[s];
        const bx = cx + dx * half;
        const bz = cz + dz * half;
        laneNodes.push({
          id: laneId(col, row, s, 'in'),
          x: bx + dz * (LANE / 2),
          y: 0,
          z: bz - dx * (LANE / 2),
        });
        laneNodes.push({
          id: laneId(col, row, s, 'out'),
          x: bx - dz * (LANE / 2),
          y: 0,
          z: bz + dx * (LANE / 2),
        });
      }
      for (const a of open) {
        for (const b of open) {
          if (a !== b || open.length === 1) {
            laneEdges.push({ from: laneId(col, row, a, 'in'), to: laneId(col, row, b, 'out') });
          }
        }
      }
      for (const s of open) {
        const [dx, dz] = DIR[s];
        laneEdges.push({
          from: laneId(col, row, s, 'out'),
          to: laneId(col + dx, row + dz, OPPOSITE[s], 'in'),
        });
      }

      // Senderos: una esquina por cuadrante.
      const corners: Record<Corner, readonly [number, number]> = {
        NE: [1, -1],
        NW: [-1, -1],
        SE: [1, 1],
        SW: [-1, 1],
      };
      for (const c of ['NE', 'NW', 'SE', 'SW'] as const) {
        const [sx, sz] = corners[c];
        walkNodes.push({
          id: walkId(col, row, c),
          x: cx + sx * cornerOff,
          y: CURB,
          z: cz + sz * cornerOff,
        });
      }
    }
  }

  // Aristas de senderos (después de crear los nodos, en row-major).
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (kindAt(grid, col, row) !== 'road') continue;
      const mask = roadMask(grid, col, row);
      const crossable = ['tee', 'cross'].includes(resolveRoad(mask).kind);
      for (const s of SIDES) {
        const [c1, c2] = SIDE_CORNERS[s];
        const [dx, dz] = DIR[s];
        const ncol = col + dx;
        const nrow = row + dz;
        if (mask[s]) {
          if (crossable) walkEdge(walkId(col, row, c1), walkId(col, row, c2), true);
          for (const c of [c1, c2]) {
            walkEdge(walkId(col, row, c), walkId(ncol, nrow, ACROSS[c][s]));
          }
        } else {
          walkEdge(walkId(col, row, c1), walkId(col, row, c2));
          if (kindAt(grid, ncol, nrow) !== null) {
            for (const c of [c1, c2]) walkEdge(walkId(col, row, c), walkId(ncol, nrow, 'center'));
          }
        }
      }
    }
  }

  // Aristas entre celdas de playa vecinas: permite que los NPCs caminen por toda la arena.
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (kindAt(grid, col, row) !== 'beach') continue;
      if (kindAt(grid, col + 1, row) === 'beach') {
        walkEdge(walkId(col, row, 'center'), walkId(col + 1, row, 'center'));
      }
      if (kindAt(grid, col, row + 1) === 'beach') {
        walkEdge(walkId(col, row, 'center'), walkId(col, row + 1, 'center'));
      }
    }
  }

  return {
    lanes: { nodes: laneNodes, edges: laneEdges },
    walkways: { nodes: walkNodes, edges: walkEdges },
  };
}
