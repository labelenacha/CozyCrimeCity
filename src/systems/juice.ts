/**
 * Game Juice estilo Hotline Miami: hitstop (freeze-frames en impactos), screen shake con trauma
 * e impulso direccional, destellos de pantalla y cámara look-ahead. Lógica pura, sin Three.js.
 */

export type FlashKind = 'none' | 'hit' | 'kill' | 'death' | 'combo';

export interface JuiceState {
  /** Segundos restantes de congelamiento de impacto (hitstop). */
  hitstop: number;
  /** Nivel de trauma de sacudida de cámara (0..1). */
  trauma: number;
  /** Impulso direccional instantáneo en X y Z (m). */
  kickX: number;
  kickZ: number;
  /** Intensidad del destello de pantalla (0..1). */
  flash: number;
  flashKind: FlashKind;
  /** Acumulador de fase para la oscilación de sacudida. */
  phase: number;
}

export interface JuiceOutput {
  /** Si la simulación debe congelarse este frame (hitstop activo). */
  frozen: boolean;
  /** Desplazamiento de sacudida de cámara en mundo X/Z (m). */
  shakeX: number;
  shakeZ: number;
  /** Intensidad actual del destello (0..1). */
  flash: number;
  flashKind: FlashKind;
}

export const JUICE = {
  maxHitstop: 0.085,
  maxShakeMeters: 0.55,
  traumaDecay: 2.8,
  kickDecay: 16,
  flashDecay: 3.8,
  /** Look-ahead pasivo al mover el mouse (m) y táctico al mantener la tecla (m). */
  passiveLookMax: 2.1,
  extendedLookMax: 5.8,
  lookDeadzone: 1.2,
  passiveLookScale: 0.22,
  extendedLookScale: 0.58,
} as const;

export function createJuiceState(): JuiceState {
  return {
    hitstop: 0,
    trauma: 0,
    kickX: 0,
    kickZ: 0,
    flash: 0,
    flashKind: 'none',
    phase: 0,
  };
}

export function addHitstop(s: JuiceState, duration: number): void {
  if (duration <= 0) return;
  s.hitstop = Math.min(JUICE.maxHitstop, Math.max(s.hitstop, duration));
}

export function addShake(s: JuiceState, trauma: number, kickX = 0, kickZ = 0): void {
  if (trauma > 0) s.trauma = Math.min(1, s.trauma + trauma);
  s.kickX += kickX;
  s.kickZ += kickZ;
}

export function addFlash(s: JuiceState, intensity: number, kind: FlashKind): void {
  if (intensity <= 0) return;
  if (intensity >= s.flash || kind === 'death') {
    s.flash = Math.min(1, intensity);
    s.flashKind = kind;
  }
}

export function resetJuice(s: JuiceState): void {
  s.hitstop = 0;
  s.trauma = 0;
  s.kickX = 0;
  s.kickZ = 0;
  s.flash = 0;
  s.flashKind = 'none';
}

export function stepJuice(s: JuiceState, dt: number): JuiceOutput {
  const frozen = s.hitstop > 0;
  if (frozen) {
    s.hitstop = Math.max(0, s.hitstop - dt);
  }
  s.phase += dt * 58;
  const amp = s.trauma * s.trauma * JUICE.maxShakeMeters;
  const shakeX = Math.sin(s.phase * 1.37) * amp + s.kickX;
  const shakeZ = Math.cos(s.phase * 1.93) * amp + s.kickZ;

  s.trauma = Math.max(0, s.trauma - JUICE.traumaDecay * dt);
  const kickFactor = Math.exp(-JUICE.kickDecay * dt);
  s.kickX *= kickFactor;
  s.kickZ *= kickFactor;
  if (Math.abs(s.kickX) < 1e-4) s.kickX = 0;
  if (Math.abs(s.kickZ) < 1e-4) s.kickZ = 0;

  s.flash = Math.max(0, s.flash - JUICE.flashDecay * dt);
  if (s.flash === 0) s.flashKind = 'none';

  return {
    frozen,
    shakeX,
    shakeZ,
    flash: s.flash,
    flashKind: s.flashKind,
  };
}

/**
 * Calcula el desplazamiento de cámara "look-ahead" hacia el punto de mira (aimDx, aimDz en metros
 * desde el jugador). En modo extendido (manteniendo C/Alt) permite explorar mucho más lejos.
 */
export function computeLookAhead(
  aimDx: number,
  aimDz: number,
  extended: boolean,
): { x: number; z: number } {
  const dist = Math.hypot(aimDx, aimDz);
  if (dist <= JUICE.lookDeadzone) return { x: 0, z: 0 };
  const effective = dist - JUICE.lookDeadzone;
  const scale = extended ? JUICE.extendedLookScale : JUICE.passiveLookScale;
  const maxOffset = extended ? JUICE.extendedLookMax : JUICE.passiveLookMax;
  const mag = Math.min(maxOffset, effective * scale);
  return {
    x: (aimDx / dist) * mag,
    z: (aimDz / dist) * mag,
  };
}
