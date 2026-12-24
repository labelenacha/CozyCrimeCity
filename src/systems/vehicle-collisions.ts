import { clamp } from '../core/math';
import { isMotorcycleKind, type VehicleKind } from '../data/vehicles';

/** Instantánea física de un vehículo activo para detectar choques vehículo-vehículo. */
export interface VehicleCollisionBody {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly mass: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  /** Velocidad previa al paso de física (m/s). */
  readonly vx: number;
  readonly vz: number;
  /** Si lo maneja la IA del tráfico (cuerpo cinemático). */
  readonly ai: boolean;
}

/** Velocidades de lanzamiento arcade que se aplican a un vehículo tras un choque. */
export interface VehicleLaunchImpulse {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  /** Segundos con freno de mano/estabilizador relajados para que vuele, gire y derrape. */
  readonly duration: number;
}

export type VehicleCrashKind = 'car_vs_moto' | 'car_vs_car' | 'moto_vs_moto';

/** Resultado de un choque fuerte entre dos vehículos. */
export interface VehicleCrashEvent {
  readonly aId: string;
  readonly bId: string;
  readonly kind: VehicleCrashKind;
  /** Punto medio del impacto (m). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Intensidad normalizada en [0.25, 1]. */
  readonly intensity: number;
  readonly launchA: VehicleLaunchImpulse | null;
  readonly launchB: VehicleLaunchImpulse | null;
}

/** Velocidad mínima de aproximación (m/s) para disparar un choque arcade. */
export const MIN_CRASH_SPEED = 3.5;
/** Margen sobre los OBB (m) para detectar contacto justo después de que Rapier resuelva la penetración. */
const CONTACT_MARGIN = 0.16;
/** Diferencia máxima de altura (m) entre centros para considerar choque. */
const MAX_HEIGHT_DIFF = 1.75;
/** Tiempo (s) sin volver a disparar el mismo par mientras se separan. */
const PAIR_COOLDOWN = 0.35;

/**
 * Prueba de solapamiento 2D entre dos cajas orientadas (OBB) en el plano XZ usando SAT.
 * Devuelve la normal unitaria de separación apuntando de `a` hacia `b`, o `null` si no se tocan.
 */
export function testVehicleObbOverlap(
  a: VehicleCollisionBody,
  b: VehicleCollisionBody,
  margin = CONTACT_MARGIN,
): { nx: number; nz: number } | null {
  if (Math.abs(a.y - b.y) > MAX_HEIGHT_DIFF) return null;

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const aHw = a.halfWidth + margin * 0.5;
  const aHl = a.halfLength + margin * 0.5;
  const bHw = b.halfWidth + margin * 0.5;
  const bHl = b.halfLength + margin * 0.5;

  // Filtro rápido por radio envolvente antes de SAT.
  const maxR = Math.hypot(aHw, aHl) + Math.hypot(bHw, bHl);
  if (dx * dx + dz * dz > maxR * maxR) return null;

  const aSin = Math.sin(a.yaw);
  const aCos = Math.cos(a.yaw);
  const bSin = Math.sin(b.yaw);
  const bCos = Math.cos(b.yaw);

  // Ejes locales de A y B: derecha = (cos, -sin), frente = (sin, cos).
  const axes: readonly [number, number][] = [
    [aCos, -aSin],
    [aSin, aCos],
    [bCos, -bSin],
    [bSin, bCos],
  ];

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  for (const [ax, az] of axes) {
    const projA =
      aHw * Math.abs(aCos * ax - aSin * az) +
      aHl * Math.abs(aSin * ax + aCos * az);
    const projB =
      bHw * Math.abs(bCos * ax - bSin * az) +
      bHl * Math.abs(bSin * ax + bCos * az);
    const dist = Math.abs(dx * ax + dz * az);
    const overlap = projA + projB - dist;
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = dx * ax + dz * az >= 0 ? 1 : -1;
      bestNx = ax * sign;
      bestNz = az * sign;
    }
  }

  return { nx: bestNx, nz: bestNz };
}

function normalize2D(x: number, z: number, fallbackX: number, fallbackZ: number): [number, number] {
  const len = Math.hypot(x, z);
  if (len > 1e-4) return [x / len, z / len];
  const fl = Math.hypot(fallbackX, fallbackZ);
  return fl > 1e-4 ? [fallbackX / fl, fallbackZ / fl] : [1, 0];
}

/**
 * Respuesta de una moto: la empuja lo que venía hacia ella, conserva lo que se deslizaba de lado y
 * casi no salta. (`toX`, `toZ`) es la normal que apunta del otro vehículo hacia la moto.
 */
function motoResponse(
  moto: VehicleCollisionBody,
  other: VehicleCollisionBody,
  toX: number,
  toZ: number,
  impactSpeed: number,
  intensity: number,
  spinDir: number,
): VehicleLaunchImpulse {
  const push = clamp((other.vx * toX + other.vz * toZ) * 0.7 + impactSpeed * 0.1, -10, 10);
  const motoN = moto.vx * toX + moto.vz * toZ;
  return {
    vx: toX * push + (moto.vx - toX * motoN) * 0.8,
    vy: clamp(impactSpeed * 0.08, 0.2, 1.2),
    vz: toZ * push + (moto.vz - toZ * motoN) * 0.8,
    ax: 0,
    ay: spinDir * (0.6 + intensity * 1.4),
    az: 0,
    duration: 0.35,
  };
}

/**
 * Calcula la respuesta arcade de un par de vehículos que chocan, proporcional al impacto.
 * - Con motos: la moto es empujada casi a ras del suelo; el auto pierde algo de velocidad.
 * - Auto vs Auto: rebotan en direcciones opuestas con un saltito y un giro leve.
 */
export function computeVehicleCrash(
  a: VehicleCollisionBody,
  b: VehicleCollisionBody,
  nx: number,
  nz: number,
): VehicleCrashEvent | null {
  const relVx = a.vx - b.vx;
  const relVz = a.vz - b.vz;
  const closingSpeed = relVx * nx + relVz * nz;
  if (closingSpeed < MIN_CRASH_SPEED) return null;

  const relSpeed = Math.hypot(relVx, relVz);
  const impactSpeed = clamp(Math.max(closingSpeed, relSpeed * 0.72), MIN_CRASH_SPEED, 24);
  const intensity = clamp((impactSpeed - MIN_CRASH_SPEED) / 13.5, 0.25, 1);

  const aMoto = isMotorcycleKind(a.kind);
  const bMoto = isMotorcycleKind(b.kind);

  // Sentido de giro según el ángulo relativo entre velocidad e impacto (para trompos variados).
  const cross = relVx * nz - relVz * nx;
  const spinDir = cross >= 0 ? 1 : -1;

  const midX = (a.x + b.x) * 0.5;
  const midY = (a.y + b.y) * 0.5;
  const midZ = (a.z + b.z) * 0.5;

  if (aMoto !== bMoto) {
    // Auto contra moto: la moto es empujada, sin salir volando.
    const motoIsB = bMoto;
    const car = motoIsB ? a : b;
    const moto = motoIsB ? b : a;
    // Normal apuntando del auto hacia la moto.
    const toMotoX = motoIsB ? nx : -nx;
    const toMotoZ = motoIsB ? nz : -nz;

    const carSpeed = Math.hypot(car.vx, car.vz);
    const motoLaunch = motoResponse(moto, car, toMotoX, toMotoZ, impactSpeed, intensity, spinDir);

    // El auto apenas siente un sacudón (salvo si estaba quieto y la moto lo chocó fuerte).
    const motoSpeed = Math.hypot(moto.vx, moto.vz);
    const carJolt = carSpeed < 1.5 && motoSpeed > 4 ? clamp(motoSpeed * 0.1, 0.5, 1.8) : 0;
    const carLaunch: VehicleLaunchImpulse = carJolt > 0
      ? {
          vx: -toMotoX * carJolt,
          vy: 0.2 + intensity * 0.3,
          vz: -toMotoZ * carJolt,
          ax: 0,
          ay: -spinDir * 0.5,
          az: 0,
          duration: 0.3,
        }
      : {
          vx: car.vx * 0.8 - toMotoX * intensity,
          vy: 0.2 + intensity * 0.3,
          vz: car.vz * 0.8 - toMotoZ * intensity,
          ax: 0,
          ay: -spinDir * 0.4,
          az: 0,
          duration: 0.2,
        };

    return {
      aId: a.id,
      bId: b.id,
      kind: 'car_vs_moto',
      x: midX,
      y: midY,
      z: midZ,
      intensity,
      launchA: motoIsB ? carLaunch : motoLaunch,
      launchB: motoIsB ? motoLaunch : carLaunch,
    };
  }

  if (aMoto && bMoto) {
    return {
      aId: a.id,
      bId: b.id,
      kind: 'moto_vs_moto',
      x: midX,
      y: midY,
      z: midZ,
      intensity,
      launchA: motoResponse(a, b, -nx, -nz, impactSpeed, intensity, -spinDir),
      launchB: motoResponse(b, a, nx, nz, impactSpeed, intensity, spinDir),
    };
  }

  // Auto contra auto: ambos rebotan según la fuerza del impacto, con salto y giro leves.
  const ratioA = clamp(b.mass / Math.max(a.mass, 1), 0.75, 1.35);
  const ratioB = clamp(a.mass / Math.max(b.mass, 1), 0.75, 1.35);

  const aSpeed = Math.hypot(a.vx, a.vz);
  const bSpeed = Math.hypot(b.vx, b.vz);
  // Conserva parte de la componente tangencial para que roces laterales desvíen bonito.
  const tx = -nz;
  const tz = nx;
  const aTang = a.vx * tx + a.vz * tz;
  const bTang = b.vx * tx + b.vz * tz;

  const [dirAx, dirAz] = normalize2D(
    -nx * 0.85 + tx * clamp(aTang * 0.08, -0.45, 0.45),
    -nz * 0.85 + tz * clamp(aTang * 0.08, -0.45, 0.45),
    -nx,
    -nz,
  );
  const [dirBx, dirBz] = normalize2D(
    nx * 0.85 + tx * clamp(bTang * 0.08, -0.45, 0.45),
    nz * 0.85 + tz * clamp(bTang * 0.08, -0.45, 0.45),
    nx,
    nz,
  );

  // El vehículo más lento/impactado rebota un poco más.
  const aBias = aSpeed >= bSpeed ? 0.92 : 1.08;
  const bBias = bSpeed >= aSpeed ? 0.92 : 1.08;

  const speedA = clamp((1.2 + impactSpeed * 0.32) * ratioA * aBias, 1.5, 8);
  const speedB = clamp((1.2 + impactSpeed * 0.32) * ratioB * bBias, 1.5, 8);
  const vyA = clamp(impactSpeed * 0.1 * ratioA, 0.3, 2);
  const vyB = clamp(impactSpeed * 0.1 * ratioB, 0.3, 2);

  const rollA = intensity * 0.8;
  const rollB = intensity * 0.8;

  return {
    aId: a.id,
    bId: b.id,
    kind: 'car_vs_car',
    x: midX,
    y: midY,
    z: midZ,
    intensity,
    launchA: {
      vx: dirAx * speedA,
      vy: vyA,
      vz: dirAz * speedA,
      ax: -dirAz * rollA,
      ay: -spinDir * (0.8 + intensity * 1.6),
      az: dirAx * rollA,
      duration: 0.4,
    },
    launchB: {
      vx: dirBx * speedB,
      vy: vyB,
      vz: dirBz * speedB,
      ax: -dirBz * rollB,
      ay: spinDir * (0.8 + intensity * 1.6),
      az: dirBx * rollB,
      duration: 0.45,
    },
  };
}

/**
 * Rastreador de choques vehículo-vehículo con enfriamiento por par para evitar dobles impulsos
 * mientras los cuerpos se separan.
 */
export class VehicleCollisionTracker {
  private readonly cooldowns = new Map<string, number>();

  /** Evalúa todos los pares activos (ignorando IA-vs-IA) y devuelve los choques ocurridos. */
  detect(bodies: readonly VehicleCollisionBody[], dt: number): VehicleCrashEvent[] {
    for (const [key, remaining] of this.cooldowns) {
      if (remaining <= dt) this.cooldowns.delete(key);
      else this.cooldowns.set(key, remaining - dt);
    }

    const events: VehicleCrashEvent[] = [];
    const n = bodies.length;
    for (let i = 0; i < n; i++) {
      const a = bodies[i]!;
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j]!;
        if (a.ai && b.ai) continue;

        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (this.cooldowns.has(pairKey)) continue;

        const overlap = testVehicleObbOverlap(a, b);
        if (!overlap) continue;

        const crash = computeVehicleCrash(a, b, overlap.nx, overlap.nz);
        if (!crash) continue;

        this.cooldowns.set(pairKey, PAIR_COOLDOWN);
        events.push(crash);
      }
    }
    return events;
  }

  reset(): void {
    this.cooldowns.clear();
  }
}
