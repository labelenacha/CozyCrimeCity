import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../../src/core/fixed-stepper';

describe('FixedStepper', () => {
  it('ejecuta un paso por cada intervalo fijo acumulado', () => {
    const stepper = new FixedStepper(1 / 60);
    let steps = 0;
    stepper.advance(1 / 60, () => steps++);
    expect(steps).toBe(1);
    stepper.advance(1 / 30, () => steps++);
    expect(steps).toBe(3);
  });

  it('acumula frames cortos hasta completar un paso', () => {
    const stepper = new FixedStepper(1 / 60);
    let steps = 0;
    const alpha = stepper.advance(1 / 120, () => steps++);
    expect(steps).toBe(0);
    expect(alpha).toBeCloseTo(0.5);
    stepper.advance(1 / 120, () => steps++);
    expect(steps).toBe(1);
  });

  it('entrega dt constante en cada paso', () => {
    const stepper = new FixedStepper(0.02);
    const dts: number[] = [];
    stepper.advance(0.07, (dt) => dts.push(dt));
    expect(dts).toEqual([0.02, 0.02, 0.02]);
  });

  it('limita frames muy largos para evitar la espiral de la muerte', () => {
    const stepper = new FixedStepper(1 / 60, 0.25);
    let steps = 0;
    stepper.advance(5, () => steps++);
    expect(steps).toBe(15);
  });

  it('ignora tiempos negativos', () => {
    const stepper = new FixedStepper();
    let steps = 0;
    expect(stepper.advance(-1, () => steps++)).toBe(0);
    expect(steps).toBe(0);
  });

  it('rechaza un paso inválido', () => {
    expect(() => new FixedStepper(0)).toThrow();
  });
});
