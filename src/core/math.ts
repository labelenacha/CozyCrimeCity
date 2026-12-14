/** Utilidades numéricas pequeñas, sin dependencias. */

export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Ángulo equivalente en [-π, π). */
export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

/** Gira `from` hacia `to` por el camino más corto, como máximo `maxDelta` radianes. */
export function rotateTowards(from: number, to: number, maxDelta: number): number {
  const diff = wrapAngle(to - from);
  if (Math.abs(diff) <= maxDelta) return wrapAngle(to);
  return wrapAngle(from + Math.sign(diff) * maxDelta);
}

/** Mueve el vector 2D (x, z) hacia el objetivo, como máximo `maxDelta` de distancia. */
export function moveTowards2(
  x: number,
  z: number,
  tx: number,
  tz: number,
  maxDelta: number,
): { x: number; z: number } {
  const dx = tx - x;
  const dz = tz - z;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxDelta || dist === 0) return { x: tx, z: tz };
  return { x: x + (dx / dist) * maxDelta, z: z + (dz / dist) * maxDelta };
}
