import type { Vec2 } from '../core/iso';

/**
 * Vector del joystick virtual a partir del punto de origen y el dedo, en píxeles de pantalla.
 * Devuelve x = derecha, y = arriba (la pantalla tiene Y hacia abajo), magnitud 0..1.
 */
export function joystickVector(origin: Vec2, point: Vec2, radius: number, deadzone = 0.12): Vec2 {
  const dx = point.x - origin.x;
  const dy = origin.y - point.y;
  const dist = Math.hypot(dx, dy);
  if (radius <= 0 || dist === 0) return { x: 0, y: 0 };
  const mag = Math.min(dist / radius, 1);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const scaled = (mag - deadzone) / (1 - deadzone);
  return { x: (dx / dist) * scaled, y: (dy / dist) * scaled };
}

/** Posición de la perilla, limitada al radio de la base (en píxeles, relativa al origen). */
export function knobOffset(origin: Vec2, point: Vec2, radius: number): Vec2 {
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= radius || dist === 0) return { x: dx, y: dy };
  return { x: (dx / dist) * radius, y: (dy / dist) * radius };
}
