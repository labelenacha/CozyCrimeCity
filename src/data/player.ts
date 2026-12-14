/** Parámetros de movimiento del jugador (datos, no lógica). Unidades: metros y segundos. */
export const PLAYER_TUNING = {
  walkSpeed: 4,
  runSpeed: 7.5,
  jumpSpeed: 6.5,
  /** Medio tamaño del cubo provisional de H0 (en H1 se reemplaza por una cápsula). */
  halfExtent: 0.5,
  spawn: { x: 0, y: 2, z: 0 },
} as const;
