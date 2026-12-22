import type { ScoreRank } from '../data/hotline';
import { computeRank, type ScoreState } from './score';

/**
 * Estado de partida y ciclo "Muerte Instantánea → Reinicio Instantáneo (R)" estilo Hotline Miami.
 * En Modo Hotline (1-Hit Letal), cualquier golpe enemigo o captura policial derriba al jugador al
 * instante y abre la pantalla de reinicio instantáneo (< 50 ms) con tarjeta de rango.
 * Lógica pura, sin Three.js ni DOM.
 */

export type RunPhase = 'playing' | 'dead';

export interface RunState {
  /** Si está activo el Modo Hotline (alta letalidad: 1 golpe = K.O. + reinicio instantáneo). */
  hotlineMode: boolean;
  phase: RunPhase;
  deathReason: string;
  runTime: number;
  restarts: number;
  bestScore: number;
  bestCombo: number;
  bestRank: ScoreRank;
}

export function createRunState(): RunState {
  return {
    hotlineMode: false,
    phase: 'playing',
    deathReason: '',
    runTime: 0,
    restarts: 0,
    bestScore: 0,
    bestCombo: 0,
    bestRank: 'F',
  };
}

export function toggleHotlineMode(s: RunState): boolean {
  s.hotlineMode = !s.hotlineMode;
  return s.hotlineMode;
}

export function recordRunBests(s: RunState, score: Pick<ScoreState, 'score' | 'maxCombo'>): void {
  if (score.score > s.bestScore) {
    s.bestScore = score.score;
    s.bestRank = computeRank(score.score);
  }
  if (score.maxCombo > s.bestCombo) {
    s.bestCombo = score.maxCombo;
  }
}

export function triggerPlayerDeath(
  s: RunState,
  reason: string,
  score: Pick<ScoreState, 'score' | 'maxCombo'>,
): void {
  if (s.phase === 'dead') return;
  s.phase = 'dead';
  s.deathReason = reason;
  recordRunBests(s, score);
}

export function performInstantRestart(s: RunState, score: Pick<ScoreState, 'score' | 'maxCombo'>): void {
  recordRunBests(s, score);
  s.phase = 'playing';
  s.deathReason = '';
  s.runTime = 0;
  s.restarts += 1;
}

export function stepRunState(s: RunState, dt: number): void {
  if (s.phase === 'playing') {
    s.runTime += dt;
  }
}
