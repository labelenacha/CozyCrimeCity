import { roadMask, resolveRoad } from './roads';
import type { CityGrid, NavGraph, Side } from './types';

/**
 * Red de carriles para el tráfico, armada sobre los nodos de carril de `buildNavGraph`.
 * Una **maniobra** (`Movement`) recorre una celda de calle entrando por un lado (`from`) y
 * saliendo por otro (`to`): recta, curva o vuelta en U en un fin de calle. Su trazo es una
 * curva de Bézier cúbica muestreada con tabla de longitud de arco, para avanzar a velocidad
 * constante. Pura: sin Three.js ni Rapier.
 */

export interface Point2 {
  x: number;
  z: number;
}

export interface Movement {
  /** `col,row:from>to` */
  readonly key: string;
  /** Celda (`col,row`): clave de reserva en cruces. */
  readonly cell: string;
  readonly col: number;
  readonly row: number;
  readonly from: Side;
  readonly to: Side;
  /** Cruce en T, cruz o fin de calle: hay que reservarlo para entrar. */
  readonly junction: boolean;
  /** `straight`, giro (`left`/`right`) o vuelta en U. */
  readonly turn: 'straight' | 'left' | 'right' | 'uturn';
  readonly points: readonly Point2[];
  /** Distancia acumulada en cada punto. */
  readonly cum: readonly number[];
  readonly length: number;
}

export interface PathSample {
  x: number;
  z: number;
  /** Tangente unitaria (sentido de marcha). */
  tx: number;
  tz: number;
}

export const OPPOSITE: Record<Side, Side> = { N: 'S', E: 'W', S: 'N', W: 'E' };
/** Dirección (dx, dz) de cada lado; norte = −Z. */
export const SIDE_DIR: Record<Side, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
/** Muestras por maniobra (las rectas también, para que todo use el mismo camino). */
const SAMPLES = 16;
/** Largo de los brazos de la vuelta en U (m). */
const UTURN_REACH = 3;

export const movementKey = (col: number, row: number, from: Side, to: Side): string => `${col},${row}:${from}>${to}`;

function turnOf(from: Side, to: Side): Movement['turn'] {
  if (from === to) return 'uturn';
  if (OPPOSITE[from] === to) return 'straight';
  // Entrando por `from` se marcha hacia −DIR[from]; girar a la derecha (vista desde arriba con
  // N = −Z) lleva de marcha (dx, dz) a (−dz, dx).
  const [fx, fz] = SIDE_DIR[from];
  const hx = -fx;
  const hz = -fz;
  const [tx, tz] = SIDE_DIR[to];
  return tx === -hz && tz === hx ? 'right' : 'left';
}

function cubic(p0: Point2, p1: Point2, p2: Point2, p3: Point2, t: number): Point2 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, z: a * p0.z + b * p1.z + c * p2.z + d * p3.z };
}

export class LaneNetwork {
  private readonly movements = new Map<string, Movement>();
  private readonly outsByEntry = new Map<string, Side[]>();

  constructor(
    readonly grid: CityGrid,
    nav: NavGraph,
  ) {
    const nodes = new Map(nav.lanes.nodes.map((n) => [n.id, n]));
    for (const e of nav.lanes.edges) {
      // Solo las aristas internas de una celda (in → out); las de frontera miden 0.
      const a = /^lane:(\d+),(\d+):([NESW]):in$/.exec(e.from);
      const b = /^lane:(\d+),(\d+):([NESW]):out$/.exec(e.to);
      if (!a || !b || a[1] !== b[1] || a[2] !== b[2]) continue;
      const col = Number(a[1]);
      const row = Number(a[2]);
      const from = a[3] as Side;
      const to = b[3] as Side;
      const start = nodes.get(e.from)!;
      const end = nodes.get(e.to)!;
      const mask = roadMask(grid, col, row);
      const kind = resolveRoad(mask).kind;
      this.add(col, row, from, to, { x: start.x, z: start.z }, { x: end.x, z: end.z }, kind !== 'straight' && kind !== 'corner');
      const entry = `${col},${row}:${from}`;
      const list = this.outsByEntry.get(entry) ?? [];
      list.push(to);
      this.outsByEntry.set(entry, list);
    }
  }

  private add(col: number, row: number, from: Side, to: Side, p0: Point2, p3: Point2, junction: boolean): void {
    const turn = turnOf(from, to);
    const [fx, fz] = SIDE_DIR[from];
    const hin = { x: -fx, z: -fz };
    const [ox, oz] = SIDE_DIR[to];
    const hout = { x: ox, z: oz };
    let p1: Point2;
    let p2: Point2;
    if (turn === 'straight') {
      const L = Math.hypot(p3.x - p0.x, p3.z - p0.z);
      p1 = { x: p0.x + (hin.x * L) / 3, z: p0.z + (hin.z * L) / 3 };
      p2 = { x: p3.x - (hout.x * L) / 3, z: p3.z - (hout.z * L) / 3 };
    } else if (turn === 'uturn') {
      p1 = { x: p0.x + hin.x * UTURN_REACH, z: p0.z + hin.z * UTURN_REACH };
      p2 = { x: p3.x - hout.x * UTURN_REACH, z: p3.z - hout.z * UTURN_REACH };
    } else {
      // Intersección de la recta de entrada con la de salida: punto de control de la cuadrática
      // equivalente (cúbica con controles a 2/3).
      const den = hin.x * hout.z - hin.z * hout.x;
      const t = ((p3.x - p0.x) * hout.z - (p3.z - p0.z) * hout.x) / den;
      const c = { x: p0.x + hin.x * t, z: p0.z + hin.z * t };
      p1 = { x: p0.x + ((c.x - p0.x) * 2) / 3, z: p0.z + ((c.z - p0.z) * 2) / 3 };
      p2 = { x: p3.x + ((c.x - p3.x) * 2) / 3, z: p3.z + ((c.z - p3.z) * 2) / 3 };
    }
    const points: Point2[] = [];
    const cum: number[] = [];
    let acc = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const p = cubic(p0, p1, p2, p3, i / SAMPLES);
      if (i > 0) acc += Math.hypot(p.x - points[i - 1]!.x, p.z - points[i - 1]!.z);
      points.push(p);
      cum.push(acc);
    }
    const key = movementKey(col, row, from, to);
    this.movements.set(key, { key, cell: `${col},${row}`, col, row, from, to, junction, turn, points, cum, length: acc });
  }

  all(): Movement[] {
    return [...this.movements.values()];
  }

  get(key: string): Movement | undefined {
    return this.movements.get(key);
  }

  /** Maniobras posibles al entrar en la celda vecina por donde sale `m`. */
  successors(m: Movement): Movement[] {
    const [dx, dz] = SIDE_DIR[m.to];
    const col = m.col + dx;
    const row = m.row + dz;
    const from = OPPOSITE[m.to];
    const outs = this.outsByEntry.get(`${col},${row}:${from}`) ?? [];
    return outs.map((to) => this.movements.get(movementKey(col, row, from, to))!);
  }

  /** Elige al azar la siguiente maniobra (la vuelta en U solo existe en los fines de calle). */
  next(m: Movement, rng: () => number): Movement {
    const options = this.successors(m);
    if (options.length === 0) throw new Error(`Carril sin salida tras ${m.key}`);
    return options[Math.floor(rng() * options.length) % options.length]!;
  }
}

/** Punto y tangente a la distancia `s` sobre la maniobra (se recorta a [0, length]). */
export function sampleMovement(m: Movement, s: number): PathSample {
  const { points, cum } = m;
  const d = Math.min(Math.max(s, 0), m.length);
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < d) i++;
  const a = points[i - 1]!;
  const b = points[i]!;
  const seg = cum[i]! - cum[i - 1]!;
  const t = seg > 1e-6 ? (d - cum[i - 1]!) / seg : 0;
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / len, tz: (b.z - a.z) / len };
}
