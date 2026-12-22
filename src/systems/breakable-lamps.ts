import type { CityLayout, PieceId } from '../world/city/types';

export type BreakablePieceId = 'street_lamp' | 'beach_umbrella' | 'farm_fence' | 'bench' | 'palm_tree';

export interface BreakablePropSpec {
  /** Velocidad mínima del vehículo (m/s) para derribar esta pieza. */
  readonly minSpeed: number;
  /** Mitades del colisionador / huella en el marco local de la pieza. */
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly halfDepth: number;
  /** Desplazamiento horizontal breve al recibir el golpe (m). */
  readonly maxSlide: number;
  /** Altura de las partículas de estrellas al romperse (m). */
  readonly fxHeight: number;
}

/**
 * Piezas destructibles al chocar con un vehículo.
 * Las luminarias se rompen más fácil que antes (0,7 m/s) y el resto (sombrillas,
 * vallas/cercas del ganado, bancas y palmeras) aún más fácil, sin necesitar tanta velocidad.
 */
export const BREAKABLE_PROPS: Record<BreakablePieceId, BreakablePropSpec> = {
  street_lamp: {
    minSpeed: 0.7,
    halfWidth: 0.1,
    halfHeight: 1.5,
    halfDepth: 0.1,
    maxSlide: 0.65,
    fxHeight: 1.1,
  },
  beach_umbrella: {
    minSpeed: 0.35,
    halfWidth: 0.12,
    halfHeight: 1.1,
    halfDepth: 0.12,
    maxSlide: 0.8,
    fxHeight: 1.2,
  },
  farm_fence: {
    minSpeed: 0.4,
    halfWidth: 1.425,
    halfHeight: 0.45,
    halfDepth: 0.12,
    maxSlide: 0.6,
    fxHeight: 0.6,
  },
  bench: {
    minSpeed: 0.45,
    halfWidth: 0.8,
    halfHeight: 0.225,
    halfDepth: 0.25,
    maxSlide: 0.7,
    fxHeight: 0.5,
  },
  palm_tree: {
    minSpeed: 0.5,
    halfWidth: 0.22,
    halfHeight: 1.8,
    halfDepth: 0.22,
    maxSlide: 0.55,
    fxHeight: 1.4,
  },
};

export const BREAKABLE_PIECE_IDS: ReadonlySet<PieceId> = new Set<PieceId>(
  Object.keys(BREAKABLE_PROPS) as BreakablePieceId[],
);

export interface LampVehicle {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly speed: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  /** Orientación del vehículo en radianes (0 = +Z). Si se omite, se infiere de (vx, vz). */
  readonly yaw?: number;
}

export interface BreakableLamp {
  /** Identificador único dentro del sistema (para indexar colisionadores). */
  readonly id: number;
  /** Tipo de pieza destructible. */
  readonly piece: BreakablePieceId;
  /** Índice dentro de las instancias de `piece` en `CityRenderer`. */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly minSpeed: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly halfDepth: number;
  readonly maxSlide: number;
  readonly fxHeight: number;
  broken: boolean;
  /** Dirección en la que cae la pieza (atan2(vx, vz)). */
  fallYaw: number;
  /** Ángulo de caída desde vertical (0) hasta tendido en el piso (PI/2). */
  pitch: number;
  /** Velocidad angular de caída (rad/s). */
  angVel: number;
  /** Desplazamiento horizontal breve al recibir el golpe. */
  slide: number;
  settled: boolean;
}

/** Margen ajustado de contacto (m) sobre las cajas reales para evitar golpes fantasma a distancia. */
export const HIT_MARGIN = 0.14;
const GRAVITY_ANG = 22;
const FALL_LIMIT = Math.PI / 2 - 0.04;

function isBreakablePiece(piece: PieceId): piece is BreakablePieceId {
  return piece in BREAKABLE_PROPS;
}

/** Comprueba solapamiento 2D (SAT) entre dos cajas orientadas en XZ (convención Three.js rotY). */
function obbsOverlap(
  ax: number,
  az: number,
  aYaw: number,
  aHx: number,
  aHz: number,
  bx: number,
  bz: number,
  bYaw: number,
  bHx: number,
  bHz: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const aCos = Math.cos(aYaw);
  const aSin = Math.sin(aYaw);
  const bCos = Math.cos(bYaw);
  const bSin = Math.sin(bYaw);

  const cosDiff = Math.abs(aCos * bCos + aSin * bSin);
  const sinDiff = Math.abs(bSin * aCos - bCos * aSin);

  // Eje X local de A
  if (Math.abs(dx * aCos - dz * aSin) > aHx + bHx * cosDiff + bHz * sinDiff) return false;
  // Eje Z local de A
  if (Math.abs(dx * aSin + dz * aCos) > aHz + bHx * sinDiff + bHz * cosDiff) return false;
  // Eje X local de B
  if (Math.abs(dx * bCos - dz * bSin) > bHx + aHx * cosDiff + aHz * sinDiff) return false;
  // Eje Z local de B
  if (Math.abs(dx * bSin + dz * bCos) > bHz + aHx * sinDiff + aHz * cosDiff) return false;

  return true;
}

/**
 * Sistema de elementos rompibles al chocar con un vehículo (lógica pura, sin Three.js ni Rapier):
 * luminarias, sombrillas, cercas/vallas del ganado, bancas y palmeras.
 * Cuando un auto o moto los golpea, se desprenden, caen al piso con rebote y dejan de estorbar.
 */
export class BreakableLampSystem {
  /** Todos los props rompibles del mapa. */
  readonly props: BreakableLamp[] = [];
  /** Subconjunto de luminarias (`street_lamp`), mantenido por compatibilidad. */
  readonly lamps: BreakableLamp[] = [];

  constructor(layout: CityLayout) {
    const indexByPiece = new Map<BreakablePieceId, number>();
    let nextId = 0;
    for (const inst of layout.instances) {
      if (!isBreakablePiece(inst.piece)) continue;
      const spec = BREAKABLE_PROPS[inst.piece];
      const idx = indexByPiece.get(inst.piece) ?? 0;
      indexByPiece.set(inst.piece, idx + 1);
      const prop: BreakableLamp = {
        id: nextId++,
        piece: inst.piece,
        index: idx,
        x: inst.x,
        y: inst.y,
        z: inst.z,
        rotY: inst.rotY,
        minSpeed: spec.minSpeed,
        halfWidth: spec.halfWidth,
        halfHeight: spec.halfHeight,
        halfDepth: spec.halfDepth,
        maxSlide: spec.maxSlide,
        fxHeight: spec.fxHeight,
        broken: false,
        fallYaw: 0,
        pitch: 0,
        angVel: 0,
        slide: 0,
        settled: false,
      };
      this.props.push(prop);
      if (inst.piece === 'street_lamp') this.lamps.push(prop);
    }
  }

  /** Avanza caídas y detecta nuevos choques con vehículos. Devuelve las piezas recién rotas. */
  step(dt: number, vehicles: readonly LampVehicle[]): BreakableLamp[] {
    const newlyBroken: BreakableLamp[] = [];
    for (const prop of this.props) {
      if (!prop.broken) {
        for (const v of vehicles) {
          if (v.speed < prop.minSpeed) continue;
          const maxReach = v.halfWidth + v.halfLength + prop.halfWidth + prop.halfDepth + HIT_MARGIN;
          if (Math.abs(v.x - prop.x) > maxReach || Math.abs(v.z - prop.z) > maxReach) continue;
          const vYaw = v.yaw ?? (v.speed > 1e-4 ? Math.atan2(v.vx, v.vz) : 0);
          if (
            obbsOverlap(
              v.x,
              v.z,
              vYaw,
              v.halfWidth + HIT_MARGIN,
              v.halfLength + HIT_MARGIN,
              prop.x,
              prop.z,
              prop.rotY,
              prop.halfWidth,
              prop.halfDepth,
            )
          ) {
            prop.broken = true;
            prop.fallYaw = v.speed > 1e-4 ? Math.atan2(v.vx, v.vz) : vYaw;
            prop.angVel = Math.min(8.5, 2.6 + v.speed * 0.42);
            prop.slide = 0;
            prop.settled = false;
            newlyBroken.push(prop);
            break;
          }
        }
        continue;
      }

      if (prop.settled) continue;
      prop.angVel += GRAVITY_ANG * dt;
      prop.pitch += prop.angVel * dt;
      prop.slide = Math.min(prop.maxSlide, prop.slide + dt * 1.1);
      if (prop.pitch >= FALL_LIMIT) {
        prop.pitch = FALL_LIMIT;
        if (Math.abs(prop.angVel) < 1.2) {
          prop.angVel = 0;
          prop.settled = true;
        } else {
          prop.angVel = -prop.angVel * 0.24;
        }
      }
    }
    return newlyBroken;
  }

  /** Vuelve a parar todos los elementos rompibles (reinicio). */
  reset(): void {
    for (const prop of this.props) {
      prop.broken = false;
      prop.fallYaw = 0;
      prop.pitch = 0;
      prop.angVel = 0;
      prop.slide = 0;
      prop.settled = false;
    }
  }
}
