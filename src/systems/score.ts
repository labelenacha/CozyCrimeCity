import { COMBO, RANK_THRESHOLDS, type ScoreRank } from '../data/hotline';
import { MASKS, type MaskId } from '../data/masks';

/**
 * Sistema de Combo, Puntuación y Rango estilo Hotline Miami.
 * Premia velocidad (encadenar bajas antes de que venza el reloj), flexibilidad (cambiar método),
 * audacia (actuar expuesto ante testigos o policía) y ejecuciones en el suelo.
 * Lógica pura, sin Three.js ni DOM.
 */

export type ActionMethod = 'gun' | 'melee' | 'throw' | 'execution' | 'vehicle';

export interface ScorePopup {
  readonly id: number;
  readonly label: string;
  readonly points: number;
  ttl: number;
}

export interface ScoreState {
  score: number;
  combo: number;
  comboTimer: number;
  comboWindow: number;
  maxCombo: number;
  kills: number;
  executions: number;
  throwKos: number;
  flexibilityCount: number;
  boldnessCount: number;
  lastMethod: ActionMethod | null;
  popups: ScorePopup[];
  nextPopupId: number;
  /** Último combo cerrado (para feedback visual cuando se cobra el bono de combo). */
  lastBankedCombo: number;
  lastBankedBonus: number;
}

export interface ScoreActionInput {
  method: ActionMethod;
  /** Si el jugador estaba expuesto (nivel de búsqueda activo o testigos cerca). */
  exposed: boolean;
  /** Máscara equipada actualmente. */
  mask: MaskId;
}

export interface ScoreActionResult {
  points: number;
  combo: number;
  labels: string[];
}

export function createScoreState(): ScoreState {
  return {
    score: 0,
    combo: 0,
    comboTimer: 0,
    comboWindow: COMBO.baseWindow,
    maxCombo: 0,
    kills: 0,
    executions: 0,
    throwKos: 0,
    flexibilityCount: 0,
    boldnessCount: 0,
    lastMethod: null,
    popups: [],
    nextPopupId: 1,
    lastBankedCombo: 0,
    lastBankedBonus: 0,
  };
}

export function resetScoreState(s: ScoreState): void {
  s.score = 0;
  s.combo = 0;
  s.comboTimer = 0;
  s.comboWindow = COMBO.baseWindow;
  s.maxCombo = 0;
  s.kills = 0;
  s.executions = 0;
  s.throwKos = 0;
  s.flexibilityCount = 0;
  s.boldnessCount = 0;
  s.lastMethod = null;
  s.popups.length = 0;
  s.lastBankedCombo = 0;
  s.lastBankedBonus = 0;
}

function basePointsFor(method: ActionMethod): { points: number; label: string } {
  switch (method) {
    case 'execution':
      return { points: COMBO.execution, label: 'EJECUCIÓN' };
    case 'throw':
      return { points: COMBO.throwKo, label: 'LANZAMIENTO K.O.' };
    case 'melee':
      return { points: COMBO.meleeKill, label: 'CUERPO A CUERPO' };
    case 'vehicle':
      return { points: COMBO.vehicleKill, label: 'ATROPELLO' };
    case 'gun':
    default:
      return { points: COMBO.gunKill, label: 'BAJA' };
  }
}

function pushPopup(s: ScoreState, label: string, points: number): void {
  s.popups.push({ id: s.nextPopupId++, label, points, ttl: 1.6 });
  if (s.popups.length > 5) s.popups.shift();
}

export function registerScoreAction(s: ScoreState, input: ScoreActionInput): ScoreActionResult {
  const maskDef = MASKS[input.mask];
  const base = basePointsFor(input.method);

  s.combo += 1;
  s.comboWindow = COMBO.baseWindow + maskDef.comboWindowBonus;
  s.comboTimer = s.comboWindow;
  if (s.combo > s.maxCombo) s.maxCombo = s.combo;

  if (input.method === 'execution') s.executions += 1;
  if (input.method === 'throw') s.throwKos += 1;
  if (input.method !== 'throw') s.kills += 1;

  let raw = base.points;
  if (input.method === 'execution' || input.method === 'throw') {
    raw *= maskDef.executionScoreMult;
  }

  const labels: string[] = [base.label];

  // Flexibilidad: alternar método durante la racha.
  if (s.lastMethod !== null && s.lastMethod !== input.method && s.combo >= 2) {
    raw += COMBO.flexibilityBonus;
    s.flexibilityCount += 1;
    labels.push('FLEXIBILIDAD');
  }
  s.lastMethod = input.method;

  // Audacia / Exposición: actuar bajo presión de testigos o policía.
  if (input.exposed) {
    raw += COMBO.boldnessBonus;
    s.boldnessCount += 1;
    labels.push('AUDACIA');
  }

  // Multiplicador de combo (crece suavemente para incentivar rachas largas).
  const comboMult = 1 + (s.combo - 1) * 0.25;
  const total = Math.round(raw * comboMult * maskDef.scoreMult);
  s.score += total;

  pushPopup(s, labels.join(' + '), total);
  return { points: total, combo: s.combo, labels };
}

/**
 * Avanza el reloj del combo y los popups. Si el combo vence con ≥ 2 bajas, acredita el bono
 * de cierre de racha y devuelve `{ bankedCombo, bankedBonus }`.
 */
export function stepScore(s: ScoreState, dt: number): { bankedCombo: number; bankedBonus: number } {
  for (let i = s.popups.length - 1; i >= 0; i--) {
    s.popups[i]!.ttl -= dt;
    if (s.popups[i]!.ttl <= 0) s.popups.splice(i, 1);
  }

  if (s.combo <= 0) return { bankedCombo: 0, bankedBonus: 0 };

  s.comboTimer -= dt;
  if (s.comboTimer > 0) return { bankedCombo: 0, bankedBonus: 0 };

  const finishedCombo = s.combo;
  let bonus = 0;
  if (finishedCombo >= 2) {
    bonus = finishedCombo * finishedCombo * COMBO.comboBankFactor;
    s.score += bonus;
    s.lastBankedCombo = finishedCombo;
    s.lastBankedBonus = bonus;
    pushPopup(s, `COMBO ×${finishedCombo}!`, bonus);
  }
  s.combo = 0;
  s.comboTimer = 0;
  s.lastMethod = null;
  return { bankedCombo: finishedCombo, bankedBonus: bonus };
}

export function computeRank(score: number): ScoreRank {
  for (const row of RANK_THRESHOLDS) {
    if (score >= row.minScore) return row.rank;
  }
  return 'F';
}
