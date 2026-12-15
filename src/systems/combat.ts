import { wrapAngle } from '../core/math';
import { PLAYER_ATTACK } from '../data/combat';

/**
 * Travesuras de contacto del gatito (H5): combo de golpes, elección del objetivo y el mareo
 * cuando un peatón valiente lo empuja. Lógica pura, sin Three.js ni Rapier.
 */

export interface AttackState {
  /** Tiempo hasta poder volver a golpear (s). */
  cooldown: number;
  /** Tiempo desde el último golpe (s). */
  sinceSwing: number;
  /** Número del último golpe del combo (0 = ninguno). */
  lastCombo: 0 | 1 | 2;
  /** Tiempo restante del impulso visual del golpe (s). */
  swing: number;
}

export function createAttackState(): AttackState {
  return { cooldown: 0, sinceSwing: Infinity, lastCombo: 0, swing: 0 };
}

/** Avanza el estado; devuelve el número de golpe (1 "¡poc!", 2 "¡bonk!") si pega en este paso. */
export function stepAttack(s: AttackState, pressed: boolean, dt: number): 1 | 2 | null {
  s.cooldown = Math.max(0, s.cooldown - dt);
  s.swing = Math.max(0, s.swing - dt);
  s.sinceSwing += dt;
  if (!pressed || s.cooldown > 0) return null;
  const combo: 1 | 2 = s.lastCombo === 1 && s.sinceSwing <= PLAYER_ATTACK.comboWindow ? 2 : 1;
  s.lastCombo = combo;
  s.sinceSwing = 0;
  s.cooldown = PLAYER_ATTACK.cooldown;
  s.swing = PLAYER_ATTACK.swingTime;
  return combo;
}

/** El objetivo más cercano dentro del alcance y del arco al frente (`facing` = atan2(dx, dz)). */
export function pickTarget(
  o: { x: number; z: number; facing: number },
  targets: readonly { id: string; x: number; z: number }[],
  reach: number,
  arcDeg: number,
): string | null {
  const half = (arcDeg * Math.PI) / 360;
  let best: string | null = null;
  let bestD = Infinity;
  for (const t of targets) {
    const dx = t.x - o.x;
    const dz = t.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > reach || d >= bestD) continue;
    // Pegado al gatito cuenta aunque esté de costado.
    if (d > 0.25 && Math.abs(wrapAngle(Math.atan2(dx, dz) - o.facing)) > half) continue;
    best = t.id;
    bestD = d;
  }
  return best;
}

export interface StunState {
  /** Tiempo restante de mareo (s). */
  timer: number;
  /** Duración total del mareo actual (s). */
  total: number;
  /** Velocidad inicial del empujón (m/s). */
  vx: number;
  vz: number;
}

export function createStunState(): StunState {
  return { timer: 0, total: 0, vx: 0, vz: 0 };
}

/** Marea al gatito y lo empuja en la dirección dada (se normaliza). */
export function stunPlayer(s: StunState, dirX: number, dirZ: number, push: number, time: number): void {
  const len = Math.hypot(dirX, dirZ) || 1;
  s.vx = (dirX / len) * push;
  s.vz = (dirZ / len) * push;
  s.timer = s.total = time;
}

/** Desplazamiento del empujón en este paso; se frena linealmente hasta 0 al terminar el mareo. */
export function stepStun(s: StunState, dt: number): { x: number; z: number } {
  if (s.timer <= 0) return { x: 0, z: 0 };
  const k = s.timer / s.total;
  s.timer = Math.max(0, s.timer - dt);
  return { x: s.vx * k * dt, z: s.vz * k * dt };
}
