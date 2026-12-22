import { describe, expect, it } from 'vitest';
import {
  createRunState,
  performInstantRestart,
  stepRunState,
  toggleHotlineMode,
  triggerPlayerDeath,
} from '../../src/systems/run-state';
import { createScoreState, registerScoreAction } from '../../src/systems/score';

describe('run-state (Hotline Mode & Instant Restart)', () => {
  it('alterna el modo letal y detiene el reloj al morir', () => {
    const run = createRunState();
    expect(run.hotlineMode).toBe(false);
    expect(toggleHotlineMode(run)).toBe(true);

    stepRunState(run, 2.5);
    expect(run.runTime).toBeCloseTo(2.5, 4);

    const score = createScoreState();
    registerScoreAction(score, { method: 'execution', exposed: true, mask: 'don_juan' });
    triggerPlayerDeath(run, 'GOLPEADO POR UN VALIENTE', score);

    expect(run.phase).toBe('dead');
    expect(run.bestScore).toBe(score.score);
    expect(run.bestCombo).toBe(1);

    stepRunState(run, 5);
    expect(run.runTime).toBeCloseTo(2.5, 4);
  });

  it('reinicia instantáneamente conservando récords e incrementando el contador', () => {
    const run = createRunState();
    const score = createScoreState();
    for (let i = 0; i < 6; i++) {
      registerScoreAction(score, { method: 'execution', exposed: true, mask: 'don_juan' });
    }
    triggerPlayerDeath(run, 'ATRAPADO', score);
    performInstantRestart(run, score);

    expect(run.phase).toBe('playing');
    expect(run.runTime).toBe(0);
    expect(run.restarts).toBe(1);
    expect(run.bestScore).toBe(score.score);
    expect(run.bestRank).not.toBe('F');
  });
});
