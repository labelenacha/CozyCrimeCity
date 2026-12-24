import { CURB } from '../../data/city-pieces';
import { cellCenter } from './map';
import type { CityGrid } from './types';

/** Altura de la superficie del mar (coincide con el plano visual de `beach_water`). */
export const SEA_SURFACE_Y = 0.08;

/**
 * Distancia máxima desde la orilla (`shoreZ`) hasta donde se puede entrar al mar (m).
 * Deja una franja visible de mar más profundo más allá del límite.
 */
export const SEA_MAX_ENTER_DISTANCE = 8.5;

/** Estación del perfil batimétrico: distancia desde la orilla (m) y altura del fondo marino (m). */
export interface SeaDepthStop {
  /** Distancia al sur desde la orilla (`z - shoreZ`), en metros. */
  readonly distance: number;
  /** Altura Y del fondo marino en esa distancia (m). */
  readonly y: number;
}

/**
 * Perfil de desnivel progresivo del fondo marino:
 * - Parte al ras de la arena (`y = CURB = 0,15 m`) para entrar sin escalón brusco.
 * - La pendiente crece de a poco a medida que se entra más al mar:
 *   0–2,5 m: 5,3° (baja 0,23 m) → 2,5–5,5 m: 6,1° (baja 0,32 m) → 5,5–8,5 m: 7,2° (baja 0,38 m).
 * - Al entrar ya cubre rápidamente las ruedas (0,16 → 0,48 m) y en el límite (8,5 m) el fondo
 *   queda a -0,78 m (agua de ~0,86 m): tapa por completo ruedas y parte inferior de la carrocería,
 *   dejando visible la cabina/techo y permitiendo volver a salir a la playa sin trabarse.
 * - Más allá del límite (8,5–12 m) cae visualmente hacia el fondo profundo (-1,25 m).
 */
export const SEA_DEPTH_STOPS: readonly SeaDepthStop[] = [
  { distance: 0, y: CURB },
  { distance: 2.5, y: -0.08 },
  { distance: 5.5, y: -0.4 },
  { distance: SEA_MAX_ENTER_DISTANCE, y: -0.78 },
  { distance: 12.0, y: -1.25 },
];

/** Perfil espacial del mar en un mapa dado (la costa corre de oeste a este al sur de la playa). */
export interface SeaProfile {
  /** Borde oeste del mar (m). */
  readonly minX: number;
  /** Borde este del mar (m). */
  readonly maxX: number;
  /** Coordenada Z de la orilla (borde norte de las celdas de agua, donde termina la arena). */
  readonly shoreZ: number;
  /** Coordenada Z máxima navegable/transitable dentro del mar (límite con boyas y muro invisible). */
  readonly limitZ: number;
  /** Borde sur del mar (fin del mapa). */
  readonly maxZ: number;
  /** Altura de la superficie del agua (m). */
  readonly surfaceY: number;
  /** Puntos del perfil batimétrico ajustados al ancho real del mar en este mapa. */
  readonly stops: readonly SeaDepthStop[];
}

/**
 * Detecta la franja de mar (`water`) de un mapa y construye su perfil de desnivel y límite.
 * Devuelve `null` si el mapa no tiene celdas de agua (p. ej. `barrio-1`).
 */
export function computeSeaProfile(grid: CityGrid): SeaProfile | null {
  let minCol = Infinity;
  let maxCol = -Infinity;
  let minRow = Infinity;
  let maxRow = -Infinity;
  let count = 0;

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (grid.kinds[row * grid.cols + col] !== 'water') continue;
      count++;
      if (col < minCol) minCol = col;
      if (col > maxCol) maxCol = col;
      if (row < minRow) minRow = row;
      if (row > maxRow) maxRow = row;
    }
  }
  if (count === 0) return null;

  const half = grid.cell / 2;
  const nw = cellCenter(grid, minCol, minRow);
  const se = cellCenter(grid, maxCol, maxRow);
  const minX = nw.x - half;
  const maxX = se.x + half;
  const shoreZ = nw.z - half;
  const maxZ = se.z + half;
  const span = Math.max(0.5, maxZ - shoreZ);
  const enterDist = Math.min(SEA_MAX_ENTER_DISTANCE, Math.max(1.5, span - 1.5));
  const limitZ = shoreZ + enterDist;

  // Escala los tramos proporcionalmente si un mapa de prueba tiene menos o más filas de agua.
  const stops: SeaDepthStop[] = SEA_DEPTH_STOPS.map((s) => ({
    distance: Math.min(span, (s.distance / 12.0) * span),
    y: s.y,
  }));

  return {
    minX,
    maxX,
    shoreZ,
    limitZ,
    maxZ,
    surfaceY: SEA_SURFACE_Y,
    stops,
  };
}

/** Altura del fondo marino (m) a una coordenada Z dada. */
export function seabedYAt(sea: SeaProfile, z: number): number {
  const d = z - sea.shoreZ;
  const stops = sea.stops;
  if (d <= stops[0]!.distance) return stops[0]!.y;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (d <= b.distance) {
      const span = b.distance - a.distance;
      const t = span > 1e-6 ? (d - a.distance) / span : 1;
      return a.y + (b.y - a.y) * t;
    }
  }
  return stops[stops.length - 1]!.y;
}

/**
 * Profundidad del agua sobre el fondo marino (m) en un punto `(x, z)`.
 * Devuelve `0` fuera del mar o en la franja seca/orilla sobre `surfaceY`.
 */
export function waterDepthAt(sea: SeaProfile | null, x: number, z: number): number {
  if (!sea) return 0;
  if (x < sea.minX || x > sea.maxX || z <= sea.shoreZ || z > sea.maxZ) return 0;
  return Math.max(0, sea.surfaceY - seabedYAt(sea, z));
}
