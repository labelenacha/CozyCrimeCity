/** Tipos compartidos de la ciudad modular (lógica pura, sin Three.js). */

/** Tipo de celda del mapa. */
export type CellKind =
  | 'road'
  | 'house'
  | 'plaza'
  | 'park'
  | 'playground'
  | 'empty'
  // Granja
  | 'barn'
  | 'crop'
  | 'cottage'
  | 'windmill'
  | 'pasture'
  // Industrial
  | 'factory'
  | 'silo'
  | 'yard'
  // Ciudad
  | 'tower'
  // Playa
  | 'beach'
  | 'water'
  // Base militar
  | 'apron'
  | 'gate'
  | 'runway'
  | 'hangar'
  | 'control';

/** Lado de una celda. Norte = −Z, este = +X, sur = +Z, oeste = −X. */
export type Side = 'N' | 'E' | 'S' | 'W';

/** Celda de la grilla (columna, fila). Fila 0 = norte, columna 0 = oeste. */
export interface CellRef {
  col: number;
  row: number;
}

/** Definición del mapa tal como se escribe en `src/data/maps/`. */
export interface CityMapDef {
  name: string;
  /** Lado de una celda, en metros. */
  cell: number;
  /** Una cadena por fila, un carácter por celda (ver `CELL_CHARS`). */
  rows: readonly string[];
  /** Semilla de la variación determinista (casas, colores, rotaciones). */
  seed: number;
  /** Celda donde aparece el gatito; debe ser plaza, parque o baldío. */
  spawn: CellRef;
  /** Casa que hace de comisaría (H7); el gatito atrapado reaparece en la vereda frente a su puerta. */
  station?: CellRef;
}

/** Mapa ya validado. */
export interface CityGrid {
  cols: number;
  rows: number;
  cell: number;
  seed: number;
  /** Tipos de celda, en orden de filas (índice = row * cols + col). */
  kinds: CellKind[];
  spawn: CellRef;
  station?: CellRef;
}

/** Tipo de pieza de calle según cuántos lados conectan. */
export type RoadKind = 'straight' | 'corner' | 'tee' | 'cross' | 'end';

/** Cuartos de vuelta: `rotY = q * Math.PI / 2` (antihorario visto desde arriba). */
export type QuarterTurns = 0 | 1 | 2 | 3;

/** Piezas que el barrio puede instanciar. */
export type PieceId =
  | 'road_straight'
  | 'road_corner'
  | 'road_tee'
  | 'road_cross'
  | 'road_end'
  | 'lot_ground'
  | 'plaza_floor'
  | 'house_small'
  | 'police_station'
  | 'tree_autumn'
  | 'street_lamp'
  | 'bench'
  | 'playground'
  // Granja
  | 'farm_barn'
  | 'farm_crop'
  | 'farm_cottage'
  | 'farm_windmill'
  | 'farm_pasture'
  | 'farm_fence'
  // Industrial
  | 'ind_ground'
  | 'ind_factory'
  | 'ind_silo'
  | 'ind_yard'
  // Ciudad
  | 'city_tower_a'
  | 'city_tower_b'
  // Playa
  | 'beach_sand'
  | 'beach_water'
  | 'beach_umbrella'
  | 'beach_towel'
  | 'beach_volleyball_net'
  | 'palm_tree'
  // Base militar
  | 'mil_ground'
  | 'mil_runway'
  | 'mil_runway_end'
  | 'mil_hangar'
  | 'mil_tower'
  | 'mil_fence';

/** Una pieza colocada en el mundo (x, y, z de su pivot en la base; `rotY` en radianes). */
export interface PieceInstance {
  piece: PieceId;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Variante de color/modelo (0 si la pieza no tiene variantes). */
  variant: number;
}

/** Resultado de `layoutCity`: todas las instancias, el spawn y puntos de interés. */
export interface CityLayout {
  grid: CityGrid;
  instances: PieceInstance[];
  spawn: { x: number; y: number; z: number };
  /** Vereda frente a la puerta de la comisaría, mirando a la calle (sin comisaría: el spawn). */
  station: { x: number; y: number; z: number; yaw: number };
  landmarks: Record<string, { x: number; y: number; z: number }>;
}

/** Nodo del grafo de navegación (posición en el mundo). */
export interface NavNode {
  id: string;
  x: number;
  y: number;
  z: number;
}

/** Arista entre dos nodos por id; `crosswalk` marca un cruce peatonal. */
export interface NavEdge {
  from: string;
  to: string;
  crosswalk?: boolean;
}

/** Grafo de navegación: carriles (aristas dirigidas) y senderos (no dirigidas, una por par). */
export interface NavGraph {
  lanes: { nodes: NavNode[]; edges: NavEdge[] };
  walkways: { nodes: NavNode[]; edges: NavEdge[] };
}
