import { describe, expect, it } from 'vitest';
import { applyDeadzone, keysToMove } from '../../src/core/input';

describe('keysToMove', () => {
  it('sin teclas no hay movimiento', () => {
    expect(keysToMove(new Set())).toEqual({ x: 0, y: 0 });
  });

  it('WASD y flechas mapean a las mismas direcciones', () => {
    expect(keysToMove(new Set(['KeyW']))).toEqual({ x: 0, y: 1 });
    expect(keysToMove(new Set(['ArrowUp']))).toEqual({ x: 0, y: 1 });
    expect(keysToMove(new Set(['KeyA']))).toEqual({ x: -1, y: 0 });
    expect(keysToMove(new Set(['ArrowRight']))).toEqual({ x: 1, y: 0 });
  });

  it('normaliza las diagonales', () => {
    const m = keysToMove(new Set(['KeyW', 'KeyD']));
    expect(Math.hypot(m.x, m.y)).toBeCloseTo(1);
  });

  it('teclas opuestas se cancelan', () => {
    expect(keysToMove(new Set(['KeyA', 'KeyD']))).toEqual({ x: 0, y: 0 });
  });
});

describe('applyDeadzone', () => {
  it('anula valores pequeños del stick', () => {
    expect(applyDeadzone({ x: 0.1, y: 0.05 }, 0.2)).toEqual({ x: 0, y: 0 });
  });

  it('reescala para que el borde de la zona muerta sea 0 y el máximo 1', () => {
    const full = applyDeadzone({ x: 1, y: 0 }, 0.2);
    expect(full.x).toBeCloseTo(1);
    const mid = applyDeadzone({ x: 0, y: 0.6 }, 0.2);
    expect(mid.y).toBeCloseTo(0.5);
  });
});
