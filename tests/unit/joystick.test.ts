import { describe, expect, it } from 'vitest';
import { joystickVector, knobOffset } from '../../src/ui/joystick';

const O = { x: 100, y: 100 };

describe('joystickVector', () => {
  it('arrastrar hacia arriba en pantalla da y positivo', () => {
    const v = joystickVector(O, { x: 100, y: 40 }, 60, 0);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(1);
  });

  it('se satura en el radio', () => {
    const v = joystickVector(O, { x: 400, y: 100 }, 60, 0);
    expect(v).toEqual({ x: 1, y: 0 });
  });

  it('es proporcional dentro del radio', () => {
    const v = joystickVector(O, { x: 130, y: 100 }, 60, 0);
    expect(v.x).toBeCloseTo(0.5);
  });

  it('aplica zona muerta', () => {
    expect(joystickVector(O, { x: 103, y: 100 }, 60, 0.1)).toEqual({ x: 0, y: 0 });
  });
});

describe('knobOffset', () => {
  it('no sale de la base', () => {
    const k = knobOffset(O, { x: 100, y: 400 }, 50);
    expect(k).toEqual({ x: 0, y: 50 });
  });
});
