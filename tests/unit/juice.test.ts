import { describe, expect, it } from 'vitest';
import {
  JUICE,
  addFlash,
  addHitstop,
  addShake,
  computeLookAhead,
  createJuiceState,
  resetJuice,
  stepJuice,
} from '../../src/systems/juice';

describe('juice', () => {
  it('congela la simulación durante el hitstop y luego se libera', () => {
    const s = createJuiceState();
    addHitstop(s, 0.05);
    expect(stepJuice(s, 0.02).frozen).toBe(true);
    expect(stepJuice(s, 0.02).frozen).toBe(true);
    expect(stepJuice(s, 0.02).frozen).toBe(true);
    expect(stepJuice(s, 0.02).frozen).toBe(false);
  });

  it('limita el hitstop al máximo configurado para no sentirse trabado', () => {
    const s = createJuiceState();
    addHitstop(s, 5);
    expect(s.hitstop).toBeLessThanOrEqual(JUICE.maxHitstop);
  });

  it('aplica sacudida cuadrática por trauma e impulso direccional que decaen a 0', () => {
    const s = createJuiceState();
    addShake(s, 0.8, 0.25, -0.15);
    const first = stepJuice(s, 1 / 60);
    expect(Math.hypot(first.shakeX, first.shakeZ)).toBeGreaterThan(0.1);
    for (let i = 0; i < 120; i++) stepJuice(s, 1 / 60);
    const end = stepJuice(s, 1 / 60);
    expect(Math.hypot(end.shakeX, end.shakeZ)).toBeCloseTo(0, 3);
  });

  it('gestiona destellos de pantalla y prioridad de muerte', () => {
    const s = createJuiceState();
    addFlash(s, 0.6, 'kill');
    expect(s.flashKind).toBe('kill');
    addFlash(s, 0.3, 'hit');
    expect(s.flashKind).toBe('kill');
    addFlash(s, 0.4, 'death');
    expect(s.flashKind).toBe('death');
    resetJuice(s);
    expect(s.flash).toBe(0);
    expect(s.flashKind).toBe('none');
  });

  it('calcula look-ahead con zona muerta y tope mayor en modo extendido', () => {
    expect(computeLookAhead(0.5, 0.5, false)).toEqual({ x: 0, z: 0 });
    const passive = computeLookAhead(20, 0, false);
    const extended = computeLookAhead(20, 0, true);
    expect(passive.x).toBeCloseTo(JUICE.passiveLookMax, 4);
    expect(extended.x).toBeCloseTo(JUICE.extendedLookMax, 4);
    expect(extended.x).toBeGreaterThan(passive.x);
  });
});
