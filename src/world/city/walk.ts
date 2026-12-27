import { CURB } from '../../data/city-pieces';
import { kindAt } from './map';
import type { CellKind, CityGrid, CityLayout, NavGraph } from './types';

/**
 * Senderos de peatones listos para recorrer: vecinos por nodo, cruces peatonales y búsqueda de
 * camino. Los centros de casas y juegos no son caminables (ahí hay paredes o la estructura); las
 * plazas, parques y baldíos sí. Puro, sin Three.js.
 */

export interface WalkLink {
  to: string;
  /** Cruce peatonal: atraviesa la calzada. */
  crosswalk: boolean;
  /** Celda de calle del cruce (`col,row`). */
  cell?: string;
}

export interface WalkNode {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Esquina de vereda o centro de lote. */
  kind: 'corner' | 'lot';
  /** Tipo del lote (si es centro de lote). */
  lot?: CellKind;
  links: WalkLink[];
}

/** Banca donde un peatón puede sentarse. */
export interface Bench {
  x: number;
  z: number;
  /** Hacia dónde mira quien se sienta (0 = +Z). */
  facing: number;
  /** Nodo de lote desde el que se llega caminando. */
  node: string;
}

/** Toalla de playa donde un peatón puede acostarse a tomar sol. */
export interface BeachTowel {
  x: number;
  z: number;
  /** Orientación de la toalla (0 = eje largo en Z, pies hacia +Z y cabeza hacia -Z). */
  facing: number;
  /** Nodo de playa desde el que se llega caminando. */
  node: string;
}

/** Posición de un jugador en una cancha de vóley playa. */
export interface VolleyballSlot {
  x: number;
  z: number;
  /** Lado de la red: -1 = oeste (-X), +1 = este (+X). */
  side: -1 | 1;
  /** Hacia dónde mira el jugador (hacia la red). */
  facing: number;
}

/** Cancha de vóley playa con 4 puestos (2 por lado). */
export interface VolleyballCourt {
  id: string;
  x: number;
  z: number;
  node: string;
  slots: readonly VolleyballSlot[];
}

const NOT_WALKABLE: ReadonlySet<CellKind> = new Set([
  'house',
  'playground',
  'barn',
  'crop',
  'cottage',
  'windmill',
  'pasture',
  'factory',
  'silo',
  'yard',
  'tower',
  'water',
  'apron',
  'gate',
  'runway',
  'hangar',
  'control',
]);

export class WalkGraph {
  readonly nodes = new Map<string, WalkNode>();

  constructor(grid: CityGrid, nav: NavGraph) {
    for (const n of nav.walkways.nodes) {
      const m = /^walk:(\d+),(\d+):(\w+)$/.exec(n.id)!;
      const lot = m[3] === 'center' ? (kindAt(grid, Number(m[1]), Number(m[2])) ?? undefined) : undefined;
      this.nodes.set(n.id, {
        id: n.id,
        x: n.x,
        y: n.y,
        z: n.z,
        kind: lot ? 'lot' : 'corner',
        ...(lot ? { lot } : {}),
        links: [],
      });
    }
    for (const e of nav.walkways.edges) {
      const a = this.nodes.get(e.from)!;
      const b = this.nodes.get(e.to)!;
      const cell = e.crosswalk ? /^walk:(\d+,\d+):/.exec(e.from)![1] : undefined;
      const crosswalk = !!e.crosswalk;
      a.links.push({ to: b.id, crosswalk, ...(cell ? { cell } : {}) });
      b.links.push({ to: a.id, crosswalk, ...(cell ? { cell } : {}) });
    }
  }

  walkable(id: string): boolean {
    const n = this.nodes.get(id);
    return !!n && !(n.lot && NOT_WALKABLE.has(n.lot));
  }

  /** Todos los nodos caminables. */
  walkableIds(): string[] {
    return [...this.nodes.keys()].filter((id) => this.walkable(id));
  }

  link(from: string, to: string): WalkLink | undefined {
    return this.nodes.get(from)?.links.find((l) => l.to === to);
  }

  /** Camino más corto en cantidad de tramos (BFS), sin el nodo inicial. `null` si no hay. */
  path(from: string, to: string): string[] | null {
    if (from === to) return [];
    const prev = new Map<string, string>([[from, from]]);
    const queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]!;
      for (const l of this.nodes.get(id)!.links) {
        if (prev.has(l.to) || !this.walkable(l.to)) continue;
        prev.set(l.to, id);
        if (l.to === to) {
          const out = [to];
          for (let p = id; p !== from; p = prev.get(p)!) out.unshift(p);
          return out;
        }
        queue.push(l.to);
      }
    }
    return null;
  }

  /** Nodo caminable más cercano a un punto. */
  nearest(x: number, z: number): WalkNode {
    let best: WalkNode | null = null;
    let bestD = Infinity;
    for (const n of this.nodes.values()) {
      if (!this.walkable(n.id)) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best!;
  }

  /** Esquinas junto a una casa (para mirar vitrinas), con el centro de la casa a mirar. */
  windowSpots(): { node: string; x: number; z: number }[] {
    const out: { node: string; x: number; z: number }[] = [];
    for (const n of this.nodes.values()) {
      if (n.kind !== 'corner') continue;
      for (const l of n.links) {
        const t = this.nodes.get(l.to)!;
        if (t.lot === 'house') out.push({ node: n.id, x: t.x, z: t.z });
      }
    }
    return out;
  }
}

/** Bancas del barrio a partir del layout (la de cada lote se alcanza desde su centro). */
export function benchesFromLayout(layout: CityLayout, walk: WalkGraph): Bench[] {
  const { grid } = layout;
  const out: Bench[] = [];
  for (const inst of layout.instances) {
    if (inst.piece !== 'bench') continue;
    const col = Math.floor((inst.x + (grid.cols * grid.cell) / 2) / grid.cell);
    const row = Math.floor((inst.z + (grid.rows * grid.cell) / 2) / grid.cell);
    const node = `walk:${col},${row}:center`;
    if (!walk.walkable(node)) continue;
    out.push({ x: inst.x, z: inst.z, facing: inst.rotY, node });
  }
  return out;
}

/** Toallas de playa del layout donde los NPCs pueden acostarse a tomar sol. */
export function towelsFromLayout(layout: CityLayout, walk: WalkGraph): BeachTowel[] {
  const { grid } = layout;
  const out: BeachTowel[] = [];
  for (const inst of layout.instances) {
    if (inst.piece !== 'beach_towel') continue;
    const col = Math.floor((inst.x + (grid.cols * grid.cell) / 2) / grid.cell);
    const row = Math.floor((inst.z + (grid.rows * grid.cell) / 2) / grid.cell);
    const node = `walk:${col},${row}:center`;
    if (!walk.walkable(node)) continue;
    out.push({ x: inst.x, z: inst.z, facing: inst.rotY, node });
  }
  return out;
}

/** Canchas de vóley playa del layout (red a lo largo de Z, equipos en -X y +X). */
export function volleyballCourtsFromLayout(layout: CityLayout, walk: WalkGraph): VolleyballCourt[] {
  const { grid } = layout;
  const out: VolleyballCourt[] = [];
  let idx = 0;
  for (const inst of layout.instances) {
    if (inst.piece !== 'beach_volleyball_net') continue;
    const col = Math.floor((inst.x + (grid.cols * grid.cell) / 2) / grid.cell);
    const row = Math.floor((inst.z + (grid.rows * grid.cell) / 2) / grid.cell);
    const node = `walk:${col},${row}:center`;
    if (!walk.walkable(node)) continue;
    const slots: VolleyballSlot[] = [
      { x: inst.x - 1.55, z: inst.z - 0.75, side: -1, facing: Math.PI / 2 },
      { x: inst.x - 1.55, z: inst.z + 0.75, side: -1, facing: Math.PI / 2 },
      { x: inst.x + 1.55, z: inst.z - 0.75, side: 1, facing: -Math.PI / 2 },
      { x: inst.x + 1.55, z: inst.z + 0.75, side: 1, facing: -Math.PI / 2 },
    ];
    out.push({ id: `court-${idx++}`, x: inst.x, z: inst.z, node, slots });
  }
  return out;
}

/** Altura del suelo de un peatón sobre un tramo: la calzada de un cruce está a 0, la vereda a `CURB`. */
export function walkHeight(onCrosswalk: boolean, distFromEnds: number): number {
  return onCrosswalk && distFromEnds > 0.45 ? 0 : CURB;
}
