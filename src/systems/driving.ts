import { clamp } from '../core/math';
import type { Vec2 } from '../core/iso';
import type { Vec3Like, VehicleSpec } from '../data/vehicles';

/** Entrada normalizada de conducción (independiente de teclado o táctil). */
export interface DriveInput {
  /** Acelerador/reversa en [-1, 1]: +1 acelera hacia adelante, -1 frena o da marcha atrás. */
  throttle: number;
  /** Giro en [-1, 1]: +1 izquierda (+yaw), -1 derecha (-yaw). */
  steer: number;
  /** Freno de mano / derrape leve. */
  handbrake: boolean;
}

/** Comandos resultantes para el controlador de vehículo de Rapier. */
export interface DriveCommand {
  engineForce: number;
  brakeForce: number;
  steerAngle: number;
  sideFriction: number;
  isDrifting: boolean;
}

/** Distancia máxima (m) desde el jugador al centro del vehículo para poder subir. */
export const VEHICLE_INTERACT_RADIUS = 2.8;

/** Velocidad por debajo de la cual frenar pasa a marcha atrás (m/s). */
const REVERSE_THRESHOLD = 0.6;
/** Velocidad de respuesta del volante (rad/s). */
const STEER_RATE = 6.8;
/** Empuje extra al arrancar desde quieto para salidas ágiles tipo arcade/GTA. */
const LAUNCH_BOOST_MAX = 1.75;
/** Fracción de `maxSpeed` hasta la cual se aplica el empuje inicial. */
const LAUNCH_BOOST_CUTOFF = 0.45;

/**
 * Convierte las acciones abstractas (teclado + joystick + botones táctiles de conducción)
 * en una entrada de conducción `DriveInput`.
 * - En teclado: W/↑ acelera, S/↓ frena/reversa, A/← gira izquierda, D/→ gira derecha, Espacio = freno de mano.
 * - En táctil: botones `accelerate`/`brake` controlan gas/freno y el eje X del joystick gira.
 */
export function buildDriveInput(
  move: Vec2,
  accelerateHeld: boolean,
  brakeHeld: boolean,
  handbrakeHeld: boolean,
): DriveInput {
  let throttle = 0;
  if (accelerateHeld || brakeHeld) {
    throttle = (accelerateHeld ? 1 : 0) - (brakeHeld ? 1 : 0);
  } else if (Math.abs(move.y) > 0.05) {
    throttle = clamp(move.y, -1, 1);
  }
  // move.x > 0 es derecha en pantalla; en +Y arriba, girar a la izquierda es +yaw (+steer).
  const steer = Math.abs(move.x) > 0.05 ? clamp(-move.x, -1, 1) : 0;
  return { throttle, steer, handbrake: handbrakeHeld };
}

/**
 * Calcula fuerza de motor, freno, ángulo de dirección y agarre lateral (derrape leve)
 * para un paso fijo de simulación. Pura y testeable sin Rapier.
 */
export function computeDriveCommand(
  input: DriveInput,
  forwardSpeed: number,
  spec: VehicleSpec,
  dt: number,
  previousSteer: number,
): DriveCommand {
  const speedRatio = clamp(Math.abs(forwardSpeed) / Math.max(spec.maxSpeed, 0.1), 0, 1);
  // A alta velocidad se suaviza ligeramente el ángulo máximo para que el giro sea controlable.
  const maxSteer = spec.maxSteerRad * (1 - 0.30 * speedRatio);
  const targetSteer = clamp(input.steer, -1, 1) * maxSteer;
  const maxDelta = STEER_RATE * dt;
  const steerAngle = previousSteer + clamp(targetSteer - previousSteer, -maxDelta, maxDelta);

  let engineForce = 0;
  let brakeForce = 0;

  if (input.handbrake) {
    brakeForce = spec.brakeForce * 0.85;
  } else if (input.throttle > 0.05) {
    if (forwardSpeed < -REVERSE_THRESHOLD) {
      // Venía en reversa y pisa acelerador → frena primero.
      brakeForce = spec.brakeForce;
    } else if (forwardSpeed < spec.maxSpeed) {
      // Salida explosiva a baja velocidad que converge suave hacia la velocidad máxima.
      const launchRatio = clamp(1 - Math.max(0, forwardSpeed) / (spec.maxSpeed * LAUNCH_BOOST_CUTOFF), 0, 1);
      const launchBoost = 1 + (LAUNCH_BOOST_MAX - 1) * launchRatio;
      const headroom = clamp((spec.maxSpeed - forwardSpeed) / (spec.maxSpeed * 0.22), 0.15, 1);
      engineForce = spec.engineForce * input.throttle * headroom * launchBoost;
    }
  } else if (input.throttle < -0.05) {
    if (forwardSpeed > REVERSE_THRESHOLD) {
      // Venía hacia adelante y pisa freno → frena fuerte.
      brakeForce = spec.brakeForce;
    } else if (forwardSpeed > -spec.maxReverseSpeed) {
      const headroom = clamp(
        (spec.maxReverseSpeed + forwardSpeed) / (spec.maxReverseSpeed * 0.3),
        0.15,
        1,
      );
      engineForce = spec.engineForce * 0.72 * input.throttle * headroom;
    }
  } else {
    // Sin gas: rozamiento suave para detenerse de a poco.
    brakeForce = Math.abs(forwardSpeed) > 0.15 ? spec.brakeForce * 0.14 : spec.brakeForce * 0.6;
  }

  const sharpTurnAtSpeed = Math.abs(input.steer) > 0.7 && Math.abs(forwardSpeed) > spec.maxSpeed * 0.55;
  const isDrifting = (input.handbrake && Math.abs(forwardSpeed) > 2.5) || sharpTurnAtSpeed;
  const sideFriction = input.handbrake
    ? spec.driftGrip
    : sharpTurnAtSpeed
      ? (spec.grip + spec.driftGrip) * 0.55
      : spec.grip;

  return { engineForce, brakeForce, steerAngle, sideFriction, isDrifting };
}

export interface InteractableVehicle {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Devuelve el vehículo más cercano dentro del radio de interacción, o `null`. */
export function findNearestVehicle<T extends InteractableVehicle>(
  playerPos: Vec3Like,
  vehicles: readonly T[],
  maxDist = VEHICLE_INTERACT_RADIUS,
): T | null {
  let best: T | null = null;
  let bestDistSq = maxDist * maxDist;
  for (const v of vehicles) {
    const dx = v.x - playerPos.x;
    const dz = v.z - playerPos.z;
    const dy = v.y - playerPos.y;
    if (Math.abs(dy) > 2.0) continue;
    const d2 = dx * dx + dz * dz;
    if (d2 <= bestDistSq) {
      bestDistSq = d2;
      best = v;
    }
  }
  return best;
}

/**
 * Genera puntos candidatos para bajar del vehículo (izquierda, derecha, atrás, adelante)
 * en coordenadas del mundo, rotados según la orientación `yaw` del vehículo.
 */
export function computeExitCandidates(
  pos: Vec3Like,
  yaw: number,
  spec: VehicleSpec,
): Vec3Like[] {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const toWorld = (lx: number, ly: number, lz: number): Vec3Like => ({
    x: pos.x + lx * cos + lz * sin,
    y: Math.max(pos.y, 0) + ly,
    z: pos.z - lx * sin + lz * cos,
  });
  const side = Math.abs(spec.exitOffset.x);
  const y = spec.exitOffset.y;
  const rear = -(spec.length * 0.5 + 0.9);
  const front = spec.length * 0.5 + 0.9;
  return [
    toWorld(side, y, spec.exitOffset.z),
    toWorld(-side, y, spec.exitOffset.z),
    toWorld(0, y, rear),
    toWorld(0, y, front),
  ];
}

/* ---------- Conductor animalito sacado al robar un auto ---------- */

export type EjectedPhase = 'ejected' | 'tantrum' | 'fleeing' | 'done';

export interface EjectedDriverState {
  phase: EjectedPhase;
  timer: number;
  x: number;
  y: number;
  z: number;
  /** Dirección en la que salta/huye (unitaria en XZ). */
  dirX: number;
  dirZ: number;
  facing: number;
  color: string;
}

const EJECT_DURATION = 0.45;
const TANTRUM_DURATION = 1.6;
const FLEE_DURATION = 3.5;
const EJECT_SPEED = 3.2;
const FLEE_SPEED = 3.6;

/** Crea un conductor recién bajado por la fuerza del auto robado. */
export function createEjectedDriver(
  origin: Vec3Like,
  ejectDirX: number,
  ejectDirZ: number,
  color: string,
): EjectedDriverState {
  const len = Math.hypot(ejectDirX, ejectDirZ);
  const dx = len > 1e-4 ? ejectDirX / len : 1;
  const dz = len > 1e-4 ? ejectDirZ / len : 0;
  return {
    phase: 'ejected',
    timer: 0,
    x: origin.x,
    y: origin.y,
    z: origin.z,
    dirX: dx,
    dirZ: dz,
    // Mira hacia el auto robado mientras patalea enojado.
    facing: Math.atan2(-dx, -dz),
    color,
  };
}

/** Avanza el estado del conductor sacado: salto → pataleo con nubecitas → huida → fin. */
export function stepEjectedDriver(state: EjectedDriverState, dt: number): void {
  if (state.phase === 'done') return;
  state.timer += dt;

  if (state.phase === 'ejected') {
    const t = clamp(state.timer / EJECT_DURATION, 0, 1);
    state.x += state.dirX * EJECT_SPEED * dt;
    state.z += state.dirZ * EJECT_SPEED * dt;
    // Pequeño arco caricaturesco al salir del vehículo.
    state.y = Math.sin(t * Math.PI) * 0.65;
    if (state.timer >= EJECT_DURATION) {
      state.phase = 'tantrum';
      state.timer = 0;
      state.y = 0;
    }
    return;
  }

  if (state.phase === 'tantrum') {
    // Saltitos de enojo en el lugar.
    state.y = Math.abs(Math.sin(state.timer * 14)) * 0.16;
    if (state.timer >= TANTRUM_DURATION) {
      state.phase = 'fleeing';
      state.timer = 0;
      state.y = 0;
      state.facing = Math.atan2(state.dirX, state.dirZ);
    }
    return;
  }

  if (state.phase === 'fleeing') {
    state.x += state.dirX * FLEE_SPEED * dt;
    state.z += state.dirZ * FLEE_SPEED * dt;
    state.y = Math.abs(Math.sin(state.timer * 12)) * 0.08;
    if (state.timer >= FLEE_DURATION) {
      state.phase = 'done';
      state.y = 0;
    }
  }
}
