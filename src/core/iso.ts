/**
 * Utilidades de la proyección isométrica. Convención de ejes de la ciudad:
 * +Y arriba, plano del suelo XZ. La cámara mira hacia el objetivo desde el ángulo `yaw`
 * (0 = desde +Z). Isométrica clásica: yaw 45°, pitch ≈ 35,26°.
 */
export const ISO_YAW = Math.PI / 4;
export const ISO_PITCH = Math.atan(1 / Math.SQRT2);

export interface Vec2 {
  x: number;
  y: number;
}

export interface GroundVec {
  x: number;
  z: number;
}

/**
 * Convierte una dirección de input en pantalla (x = derecha, y = arriba) en una dirección
 * sobre el suelo, relativa a la cámara con el `yaw` dado. Conserva la magnitud.
 */
export function screenToGround(input: Vec2, yaw: number): GroundVec {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  // derecha en pantalla = (c, 0, -s); arriba en pantalla (hacia el fondo) = (-s, 0, -c)
  return {
    x: c * input.x - s * input.y,
    z: -s * input.x - c * input.y,
  };
}

/** Dirección unitaria desde el objetivo hacia la cámara. */
export function cameraDirection(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  return { x: cp * Math.sin(yaw), y: Math.sin(pitch), z: cp * Math.cos(yaw) };
}
