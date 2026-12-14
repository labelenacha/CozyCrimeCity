import { moveTowards2, rotateTowards } from '../core/math';

/**
 * Locomoción del personaje a pie, sin dependencias de Three.js ni Rapier.
 * Calcula la velocidad deseada; la física (controlador de personaje) resuelve las colisiones.
 */

export interface LocomotionTuning {
  walkSpeed: number;
  runSpeed: number;
  acceleration: number;
  deceleration: number;
  airControl: number;
  jumpSpeed: number;
  gravity: number;
  shortHopGravityMultiplier: number;
  maxFallSpeed: number;
  coyoteTime: number;
  jumpBufferTime: number;
  turnRate: number;
  landDuration: number;
  landMinAirTime: number;
}

export type AnimState = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land';

export interface LocomotionInput {
  /** Dirección deseada sobre el suelo (magnitud 0..1). */
  dir: { x: number; z: number };
  run: boolean;
  /** Se presionó saltar en este paso. */
  jumpPressed: boolean;
  /** Saltar sigue mantenido (para saltos de altura variable). */
  jumpHeld: boolean;
}

export interface LocomotionState {
  velocity: { x: number; y: number; z: number };
  /** Hacia dónde mira el personaje (rad, 0 = +Z). */
  facing: number;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  airTime: number;
  landTimer: number;
  anim: AnimState;
  /** Verdadero solo en el paso en que comenzó un salto (para efectos y sonido). */
  justJumped: boolean;
  /** Verdadero solo en el paso en que aterrizó tras una caída. */
  justLanded: boolean;
}

export function createLocomotionState(facing = 0): LocomotionState {
  return {
    velocity: { x: 0, y: 0, z: 0 },
    facing,
    grounded: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    airTime: 0,
    landTimer: 0,
    anim: 'fall',
    justJumped: false,
    justLanded: false,
  };
}

/**
 * Paso 1: a partir del input, actualiza la velocidad y devuelve el desplazamiento deseado.
 * Usa `state.grounded` del paso anterior.
 */
export function planMovement(
  state: LocomotionState,
  input: LocomotionInput,
  dt: number,
  t: LocomotionTuning,
): { x: number; y: number; z: number } {
  const v = state.velocity;
  state.justJumped = false;

  // Temporizadores de salto amable.
  state.coyoteTimer = state.grounded ? t.coyoteTime : Math.max(state.coyoteTimer - dt, 0);
  state.jumpBufferTimer = input.jumpPressed ? t.jumpBufferTime : Math.max(state.jumpBufferTimer - dt, 0);

  // Horizontal: acelerar hacia la velocidad objetivo.
  const inputMag = Math.min(Math.hypot(input.dir.x, input.dir.z), 1);
  const speed = input.run ? t.runSpeed : t.walkSpeed;
  const targetX = input.dir.x * speed;
  const targetZ = input.dir.z * speed;
  const rate = (inputMag > 0 ? t.acceleration : t.deceleration) * (state.grounded ? 1 : t.airControl);
  const h = moveTowards2(v.x, v.z, targetX, targetZ, rate * dt);
  v.x = h.x;
  v.z = h.z;

  // Vertical.
  if (state.grounded && v.y < 0) v.y = 0;
  if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    v.y = t.jumpSpeed;
    state.jumpBufferTimer = 0;
    state.coyoteTimer = 0;
    state.grounded = false;
    state.justJumped = true;
  }
  const rising = v.y > 0;
  const gravity = rising && !input.jumpHeld ? t.gravity * t.shortHopGravityMultiplier : t.gravity;
  v.y = Math.max(v.y + gravity * dt, -t.maxFallSpeed);

  // Girar hacia donde se quiere ir.
  if (inputMag > 0.05) {
    state.facing = rotateTowards(state.facing, Math.atan2(input.dir.x, input.dir.z), t.turnRate * dt);
  }

  return { x: v.x * dt, y: v.y * dt, z: v.z * dt };
}

/**
 * Paso 2: con el resultado de la física (desplazamiento real y si toca suelo),
 * corrige la velocidad y actualiza el estado de animación.
 */
export function resolveMovement(
  state: LocomotionState,
  desired: { x: number; y: number; z: number },
  actual: { x: number; y: number; z: number },
  grounded: boolean,
  dt: number,
  t: LocomotionTuning,
): void {
  const v = state.velocity;
  const wasGrounded = state.grounded;
  // Recién saltó: la física aún puede reportar suelo en este paso.
  state.grounded = grounded && !(state.justJumped && v.y > 0);

  // Golpe de cabeza contra un techo: cortar la subida.
  if (desired.y > 1e-4 && actual.y < desired.y * 0.5) v.y = Math.min(v.y, 0);
  if (state.grounded && v.y < 0) v.y = 0;

  state.justLanded = !wasGrounded && state.grounded && state.airTime >= t.landMinAirTime;
  if (state.grounded) {
    if (state.justLanded) state.landTimer = t.landDuration;
    state.airTime = 0;
  } else {
    state.airTime += dt;
  }
  state.landTimer = Math.max(state.landTimer - (state.justLanded ? 0 : dt), 0);

  state.anim = nextAnimState(state, t);
}

export function nextAnimState(state: LocomotionState, t: LocomotionTuning): AnimState {
  const v = state.velocity;
  if (!state.grounded) return v.y > 0 ? 'jump' : 'fall';
  if (state.landTimer > 0) return 'land';
  const speed = Math.hypot(v.x, v.z);
  if (speed < 0.2) return 'idle';
  return speed > (t.walkSpeed + t.runSpeed) / 2 ? 'run' : 'walk';
}
