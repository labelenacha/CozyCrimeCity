import { describe, expect, it } from 'vitest';
import { ISO_PITCH, ISO_YAW, cameraDirection, screenToGround } from '../../src/core/iso';

describe('screenToGround', () => {
  it('"arriba" en pantalla aleja del espectador (hacia -X-Z con yaw isométrico)', () => {
    const g = screenToGround({ x: 0, y: 1 }, ISO_YAW);
    expect(g.x).toBeCloseTo(-Math.SQRT1_2);
    expect(g.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('"derecha" en pantalla es perpendicular a "arriba"', () => {
    const up = screenToGround({ x: 0, y: 1 }, ISO_YAW);
    const right = screenToGround({ x: 1, y: 0 }, ISO_YAW);
    expect(up.x * right.x + up.z * right.z).toBeCloseTo(0);
    expect(right.x).toBeCloseTo(Math.SQRT1_2);
    expect(right.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('conserva la magnitud del input', () => {
    const g = screenToGround({ x: 0.3, y: -0.4 }, 1.234);
    expect(Math.hypot(g.x, g.z)).toBeCloseTo(0.5);
  });

  it('"arriba" apunta en sentido contrario a la cámara', () => {
    const cam = cameraDirection(ISO_YAW, ISO_PITCH);
    const up = screenToGround({ x: 0, y: 1 }, ISO_YAW);
    expect(up.x * cam.x + up.z * cam.z).toBeLessThan(0);
  });
});

describe('cameraDirection', () => {
  it('es unitaria y mira desde arriba con el ángulo isométrico clásico', () => {
    const d = cameraDirection(ISO_YAW, ISO_PITCH);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1);
    expect((Math.asin(d.y) * 180) / Math.PI).toBeCloseTo(35.264, 2);
  });
});
