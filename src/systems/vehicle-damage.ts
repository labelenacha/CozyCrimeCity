import { clamp } from '../core/math';
import { isMotorcycleKind, VEHICLES, type VehicleKind, type VehicleSpec } from '../data/vehicles';
import type { VehicleLaunchImpulse } from './vehicle-collisions';

export type VehicleDamageStage = 'intact' | 'smoke_light' | 'smoke_heavy' | 'burning' | 'exploded';

/** Abolladura localizada en coordenadas locales del vehículo (+Z frente, +Y arriba, +X derecha). */
export interface VehicleDent {
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  /** Dirección unitaria hacia adentro del chasis en coordenadas locales. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly radius: number;
  readonly depth: number;
}

export interface VehicleDamageState {
  hp: number;
  readonly maxHp: number;
  stage: VehicleDamageStage;
  /** Segundos restantes ardiendo antes de explotar (solo en `stage === 'burning'`). */
  burnTimer: number;
  /** Humo residual tras explotar (s). */
  wreckSmokeTimer: number;
  /** Enfriamiento para no aplicar múltiples golpes de muro en frames seguidos (s). */
  wallCooldown: number;
  readonly dents: VehicleDent[];
  /** Versión incremental: el render solo recalcula vértices cuando cambia. */
  dentVersion: number;
}

export const VEHICLE_DAMAGE = {
  carMaxHp: 420,
  heavyCarMaxHp: 520,
  motoMaxHp: 240,
  /** Fracción de vida a partir de la cual empieza a salir humo suave del motor. */
  smokeLightRatio: 0.68,
  /** Fracción de vida a partir de la cual sale humo gris oscuro más denso. */
  smokeHeavyRatio: 0.42,
  /** Fracción de vida a partir de la cual el motor arde con humo rojo y fuego. */
  burningRatio: 0.15,
  /** Segundos que arde el vehículo antes de explotar. */
  burnDuration: 5.5,
  /** Segundos de humo residual en el chasis quemado tras explotar. */
  wreckSmokeDuration: 14,
  /** Cambio mínimo de velocidad (m/s) en un paso contra un muro para registrar choque y abolladura. */
  wallImpactMinDv: 5.2,
  wallImpactCooldown: 0.55,
  maxDents: 18,
  explosion: {
    pedRadius: 10.5,
    pedLethalRadius: 6.0,
    pedMaxDamage: 120,
    pedPushSpeed: 13.5,
    playerLethalRadius: 4.2,
    playerBlastRadius: 9.0,
    vehicleRadius: 14.0,
    vehicleMaxSpeed: 22.0,
    vehicleMaxVy: 11.5,
    vehicleMaxBlastDamage: 75,
    selfLaunchVy: 9.5,
  },
} as const;

export function maxHpForVehicle(kind: VehicleKind): number {
  const own = VEHICLES[kind].maxHp;
  if (own) return own;
  if (isMotorcycleKind(kind)) return VEHICLE_DAMAGE.motoMaxHp;
  if (kind === 'car_van' || kind === 'car_pickup' || kind === 'police') {
    return VEHICLE_DAMAGE.heavyCarMaxHp;
  }
  return VEHICLE_DAMAGE.carMaxHp;
}

export function createVehicleDamage(kind: VehicleKind): VehicleDamageState {
  const maxHp = maxHpForVehicle(kind);
  return {
    hp: maxHp,
    maxHp,
    stage: 'intact',
    burnTimer: 0,
    wreckSmokeTimer: 0,
    wallCooldown: 0,
    dents: [],
    dentVersion: 0,
  };
}

export function resetVehicleDamage(state: VehicleDamageState): void {
  state.hp = state.maxHp;
  state.stage = 'intact';
  state.burnTimer = 0;
  state.wreckSmokeTimer = 0;
  state.wallCooldown = 0;
  state.dents.length = 0;
  state.dentVersion++;
}

/** Convierte un vector del mundo (dx, dy, dz) al espacio local del vehículo (yaw: 0 = +Z). */
export function worldDirToVehicleLocal(
  dx: number,
  dy: number,
  dz: number,
  yaw: number,
): { x: number; y: number; z: number } {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // Ejes locales del vehículo: right = (cos, 0, -sin), forward = (sin, 0, cos).
  return {
    x: dx * cos - dz * sin,
    y: dy,
    z: dx * sin + dz * cos,
  };
}

/** Convierte un punto del mundo (wx, wy, wz) a coordenadas locales del chasis. */
export function worldPointToVehicleLocal(
  wx: number,
  wy: number,
  wz: number,
  vx: number,
  vy: number,
  vz: number,
  yaw: number,
): { x: number; y: number; z: number } {
  return worldDirToVehicleLocal(wx - vx, wy - vy, wz - vz, yaw);
}

/** Posición en el mundo del motor (capó delantero en autos, centro en motos). */
export function engineWorldPosition(
  pos: { x: number; y: number; z: number },
  yaw: number,
  spec: VehicleSpec,
): { x: number; y: number; z: number } {
  const isMoto = isMotorcycleKind(spec.kind);
  const forward = isMoto ? spec.length * 0.12 : spec.length * 0.34;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: pos.x + sin * forward,
    y: pos.y + spec.height * 0.36,
    z: pos.z + cos * forward,
  };
}

export interface VehicleImpactInput {
  readonly damage: number;
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  /** Dirección hacia adentro del chasis en espacio local (se normaliza). */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly radius: number;
  readonly depth: number;
  /** Si es un impacto explosivo masivo que puede detonar al instante un vehículo ya ardiendo. */
  readonly explosive?: boolean;
}

export interface VehicleImpactResult {
  readonly prevStage: VehicleDamageStage;
  readonly stage: VehicleDamageStage;
  readonly justIgnited: boolean;
  readonly justExploded: boolean;
}

/**
 * Aplica daño y registra una abolladura localizada en el vehículo.
 * Si la vida cae por debajo del umbral de fuego, inicia la cuenta regresiva hacia la explosión.
 */
export function applyVehicleImpact(
  state: VehicleDamageState,
  impact: VehicleImpactInput,
): VehicleImpactResult {
  const prevStage = state.stage;
  if (prevStage === 'exploded') {
    return { prevStage, stage: 'exploded', justIgnited: false, justExploded: false };
  }

  const dmg = Math.max(0, impact.damage);
  state.hp = Math.max(0, state.hp - dmg);

  // Registra la abolladura si tiene profundidad visible.
  if (impact.depth > 0.005 && impact.radius > 0.05) {
    const nLen = Math.hypot(impact.nx, impact.ny, impact.nz) || 1;
    const dent: VehicleDent = {
      lx: impact.lx,
      ly: impact.ly,
      lz: impact.lz,
      nx: impact.nx / nLen,
      ny: impact.ny / nLen,
      nz: impact.nz / nLen,
      radius: impact.radius,
      depth: impact.depth,
    };
    if (state.dents.length >= VEHICLE_DAMAGE.maxDents) {
      state.dents.shift();
    }
    state.dents.push(dent);
    state.dentVersion++;
  }

  const ratio = state.hp / Math.max(1, state.maxHp);
  let justIgnited = false;
  let justExploded = false;

  if (state.stage === 'burning') {
    // Golpes adicionales mientras arde aceleran la detonación.
    if (impact.explosive && dmg >= 45) {
      state.burnTimer = 0;
      state.stage = 'exploded';
      state.hp = 0;
      state.wreckSmokeTimer = VEHICLE_DAMAGE.wreckSmokeDuration;
      state.dentVersion++;
      justExploded = true;
    } else {
      state.burnTimer = Math.max(0.25, state.burnTimer - dmg * 0.018);
    }
  } else if (ratio <= VEHICLE_DAMAGE.burningRatio) {
    state.stage = 'burning';
    state.burnTimer = impact.explosive && state.hp === 0 ? 0.45 : VEHICLE_DAMAGE.burnDuration;
    justIgnited = true;
  } else if (ratio <= VEHICLE_DAMAGE.smokeHeavyRatio) {
    state.stage = 'smoke_heavy';
  } else if (ratio <= VEHICLE_DAMAGE.smokeLightRatio) {
    state.stage = 'smoke_light';
  }

  return { prevStage, stage: state.stage, justIgnited, justExploded };
}

/**
 * Avanza los temporizadores de daño (fuego → explosión, enfriamiento de muro, humo residual).
 * Devuelve `true` en el paso exacto en que el vehículo explota.
 */
export function stepVehicleDamage(state: VehicleDamageState, dt: number): boolean {
  if (state.wallCooldown > 0) {
    state.wallCooldown = Math.max(0, state.wallCooldown - dt);
  }
  if (state.stage === 'burning') {
    state.burnTimer -= dt;
    if (state.burnTimer <= 0) {
      state.burnTimer = 0;
      state.hp = 0;
      state.stage = 'exploded';
      state.wreckSmokeTimer = VEHICLE_DAMAGE.wreckSmokeDuration;
      state.dentVersion++;
      return true;
    }
  } else if (state.stage === 'exploded' && state.wreckSmokeTimer > 0) {
    state.wreckSmokeTimer = Math.max(0, state.wreckSmokeTimer - dt);
  }
  return false;
}

/** Calcula daño y parámetros de abolladura para un choque entre dos vehículos. */
export function computeVehicleCrashDamage(
  intensity: number,
  selfMass: number,
  otherMass: number,
  selfSpec: VehicleSpec,
): { damage: number; radius: number; depth: number } {
  const massRatio = clamp(otherMass / Math.max(selfMass, 1), 0.55, 1.85);
  const k = clamp(intensity, 0.2, 1);
  const damage = clamp((6 + k * 14) * massRatio, 4, 26);
  const scale = isMotorcycleKind(selfSpec.kind) ? 0.65 : 1;
  const radius = (0.55 + k * 0.55) * scale;
  const depth = (0.09 + k * 0.16) * scale * clamp(massRatio, 0.75, 1.3);
  return { damage, radius, depth };
}

/**
 * Detecta un choque contra muro/edificio/obstáculo estático a partir del cambio brusco de
 * velocidad en un paso de física (`preVel` → `postVel`).
 */
export function computeWallImpact(
  preVx: number,
  preVz: number,
  postVx: number,
  postVz: number,
  yaw: number,
  spec: VehicleSpec,
): VehicleImpactInput | null {
  const dvx = postVx - preVx;
  const dvz = postVz - preVz;
  const dv = Math.hypot(dvx, dvz);
  if (dv < VEHICLE_DAMAGE.wallImpactMinDv) return null;

  // La fuerza del muro empujó en dirección (dvx, dvz); el punto de contacto está en el lado opuesto (-dvx, -dvz).
  const inWorldX = dvx / dv;
  const inWorldZ = dvz / dv;
  const localIn = worldDirToVehicleLocal(inWorldX, 0, inWorldZ, yaw);

  const hw = spec.width * 0.5;
  const hl = spec.length * 0.5;
  // Punto de impacto aproximado sobre el perímetro del chasis hacia el muro.
  const lx = clamp(-localIn.x * hw * 1.15, -hw, hw);
  const lz = clamp(-localIn.z * hl * 1.15, -hl, hl);
  const ly = 0.05;

  const intensity = clamp((dv - VEHICLE_DAMAGE.wallImpactMinDv) / 12, 0.18, 1);
  const isMoto = isMotorcycleKind(spec.kind);
  const scale = isMoto ? 0.65 : 1;

  return {
    damage: clamp(5 + intensity * 14, 4, 20),
    lx,
    ly,
    lz,
    nx: localIn.x,
    ny: 0.08,
    nz: localIn.z,
    radius: (0.5 + intensity * 0.52) * scale,
    depth: (0.08 + intensity * 0.15) * scale,
  };
}

export interface ExplosionVehicleTarget {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly mass: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly spec: VehicleSpec;
}

export interface ExplosionVehicleEffect {
  readonly id: string;
  readonly impulse: VehicleLaunchImpulse;
  readonly impact: VehicleImpactInput | null;
}

/**
 * Calcula el rebote explosivo que arroja lejos a todos los vehículos alrededor (y hace saltar
 * por los aires al propio vehículo que explotó).
 */
export function computeExplosionVehicleEffects(
  sourceId: string,
  ex: number,
  ey: number,
  ez: number,
  targets: readonly ExplosionVehicleTarget[],
): ExplosionVehicleEffect[] {
  const E = VEHICLE_DAMAGE.explosion;
  const results: ExplosionVehicleEffect[] = [];

  for (const t of targets) {
    if (t.id === sourceId) {
      // El vehículo que explota salta hacia arriba con giro dramático.
      const angle = (t.yaw + 0.7) % (Math.PI * 2);
      results.push({
        id: t.id,
        impulse: {
          vx: Math.cos(angle) * 2.2,
          vy: E.selfLaunchVy,
          vz: Math.sin(angle) * 2.2,
          ax: 4.5,
          ay: 5.5,
          az: -3.8,
          duration: 1.5,
        },
        impact: null,
      });
      continue;
    }

    const dx = t.x - ex;
    const dz = t.z - ez;
    const dist = Math.hypot(dx, dz);
    if (dist > E.vehicleRadius) continue;

    const falloff = clamp(1 - dist / E.vehicleRadius, 0.15, 1);
    const dirX = dist > 1e-3 ? dx / dist : 1;
    const dirZ = dist > 1e-3 ? dz / dist : 0;

    // Las motos y autos livianos salen disparados aún más lejos.
    const massScale = clamp(650 / Math.max(t.mass, 120), 0.75, 1.55);
    const horizSpeed = clamp(E.vehicleMaxSpeed * falloff * massScale, 6.5, 28);
    const vy = clamp(E.vehicleMaxVy * (0.45 + 0.55 * falloff) * clamp(massScale, 0.85, 1.35), 4.8, 14.5);
    const tumble = (4.0 + falloff * 5.5) * clamp(massScale, 0.8, 1.4);

    // Dirección de la onda expansiva hacia adentro del vehículo alcanzado (para abollar el lado expuesto).
    const localIn = worldDirToVehicleLocal(dirX, 0.1, dirZ, t.yaw);
    const hw = t.spec.width * 0.5;
    const hl = t.spec.length * 0.5;
    const scale = isMotorcycleKind(t.kind) ? 0.65 : 1;

    results.push({
      id: t.id,
      impulse: {
        vx: dirX * horizSpeed,
        vy,
        vz: dirZ * horizSpeed,
        ax: -dirZ * tumble,
        ay: (dx >= 0 ? 1 : -1) * (4.5 + falloff * 5.0),
        az: dirX * tumble,
        duration: 1.15 + falloff * 0.45,
      },
      impact: {
        damage: E.vehicleMaxBlastDamage * falloff,
        lx: clamp(-localIn.x * hw, -hw, hw),
        ly: clamp(ey - t.y, -t.spec.height * 0.3, t.spec.height * 0.3),
        lz: clamp(-localIn.z * hl, -hl, hl),
        nx: localIn.x,
        ny: 0.12,
        nz: localIn.z,
        radius: (0.85 + falloff * 0.55) * scale,
        depth: (0.14 + falloff * 0.16) * scale,
        explosive: true,
      },
    });
  }

  return results;
}
