import type { LocomotionTuning } from '../systems/locomotion';

/** Parámetros de movimiento del gatito protagonista. Unidades: metros y segundos. */
export const PLAYER_LOCOMOTION: LocomotionTuning = {
  walkSpeed: 3.5,
  runSpeed: 7,
  /** Aceleración en el suelo con input (m/s²): arranque rápido pero no instantáneo. */
  acceleration: 40,
  /** Frenado en el suelo sin input (m/s²). */
  deceleration: 30,
  /** Fracción de control horizontal en el aire. */
  airControl: 0.45,
  jumpSpeed: 7.5,
  gravity: -22,
  /** Gravedad extra al soltar el salto antes de la cima: saltos cortos o largos. */
  shortHopGravityMultiplier: 2.2,
  maxFallSpeed: 25,
  /** Segundos en que aún se puede saltar tras salir de un borde. */
  coyoteTime: 0.12,
  /** Segundos que se recuerda un salto presionado antes de tocar el suelo. */
  jumpBufferTime: 0.14,
  /** Velocidad de giro hacia la dirección de marcha (rad/s). */
  turnRate: 14,
  /** Duración de la pose de aterrizaje tras una caída (s). */
  landDuration: 0.12,
  /** Tiempo mínimo en el aire para que el aterrizaje cuente (s). */
  landMinAirTime: 0.2,
};

/** Cuerpo físico del gato (bípedo, de pie: ~1,0 m de alto hasta las orejas; la cápsula mide 0,96 m). */
export const PLAYER_BODY = {
  radius: 0.24,
  /** Mitad de la parte cilíndrica de la cápsula. */
  halfHeight: 0.24,
  /** Escalón máximo que sube solo (m). */
  maxStepHeight: 0.35,
  /** Pendiente máxima que puede subir (grados). */
  maxSlopeDeg: 45,
  spawn: { x: 0, y: 1, z: 2 },
} as const;

/** Modelo 3D del protagonista (relativo a la base pública del sitio). */
export const PLAYER_MODEL_URL = 'models/characters/cat.glb';
/** Alto del modelo en el juego, de los pies a la punta de las orejas (m). */
export const PLAYER_MODEL_HEIGHT = 1.0;
