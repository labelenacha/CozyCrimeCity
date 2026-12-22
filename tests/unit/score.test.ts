import { describe, expect, it } from 'vitest';
import { COMBO } from '../../src/data/hotline';
import { MASKS, nextMask } from '../../src/data/masks';
import {
  computeRank,
  createScoreState,
  registerScoreAction,
  resetScoreState,
  stepScore,
} from '../../src/systems/score';

describe('score & masks', () => {
  it('encadena combos, premia flexibilidad al cambiar método y audacia si está expuesto', () => {
    const s = createScoreState();
    const r1 = registerScoreAction(s, { method: 'gun', exposed: false, mask: 'richard' });
    expect(r1.combo).toBe(1);
    expect(r1.points).toBe(Math.round(COMBO.gunKill * MASKS.richard.scoreMult));

    const r2 = registerScoreAction(s, { method: 'execution', exposed: true, mask: 'richard' });
    expect(r2.combo).toBe(2);
    expect(r2.labels).toContain('FLEXIBILIDAD');
    expect(r2.labels).toContain('AUDACIA');
    expect(s.flexibilityCount).toBe(1);
    expect(s.boldnessCount).toBe(1);
    expect(s.executions).toBe(1);
  });

  it('la máscara Zack extiende la ventana de combo y Don Juan duplica ejecuciones', () => {
    const sZack = createScoreState();
    registerScoreAction(sZack, { method: 'gun', exposed: false, mask: 'zack' });
    expect(sZack.comboWindow).toBeCloseTo(COMBO.baseWindow + MASKS.zack.comboWindowBonus, 4);

    const sRichard = createScoreState();
    const sDon = createScoreState();
    const rRich = registerScoreAction(sRichard, { method: 'execution', exposed: false, mask: 'richard' });
    const rDon = registerScoreAction(sDon, { method: 'execution', exposed: false, mask: 'don_juan' });
    expect(rDon.points).toBeGreaterThan(rRich.points);
  });

  it('al vencer el temporizador cobra el bono de combo y reinicia la racha', () => {
    const s = createScoreState();
    registerScoreAction(s, { method: 'melee', exposed: false, mask: 'tony' });
    registerScoreAction(s, { method: 'gun', exposed: false, mask: 'tony' });
    registerScoreAction(s, { method: 'execution', exposed: false, mask: 'tony' });
    const before = s.score;
    const banked = stepScore(s, COMBO.baseWindow + 0.5);
    expect(banked.bankedCombo).toBe(3);
    expect(banked.bankedBonus).toBe(3 * 3 * COMBO.comboBankFactor);
    expect(s.score).toBe(before + banked.bankedBonus);
    expect(s.combo).toBe(0);
    expect(s.maxCombo).toBe(3);
  });

  it('calcula rangos desde F hasta S y cicla máscaras correctamente', () => {
    expect(computeRank(0)).toBe('F');
    expect(computeRank(500)).toBe('D');
    expect(computeRank(2000)).toBe('C');
    expect(computeRank(4000)).toBe('B');
    expect(computeRank(7000)).toBe('A');
    expect(computeRank(11000)).toBe('A+');
    expect(computeRank(16000)).toBe('S');

    expect(nextMask('richard')).toBe('tony');
    expect(nextMask('don_juan')).toBe('richard');

    const s = createScoreState();
    registerScoreAction(s, { method: 'gun', exposed: false, mask: 'richard' });
    resetScoreState(s);
    expect(s.score).toBe(0);
    expect(s.combo).toBe(0);
  });
});
