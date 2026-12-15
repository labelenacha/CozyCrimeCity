import { WANTED } from '../data/wanted';

/** Tolerancia para los relojes que suman pasos de 1/60 s. */
const EPS = 1e-6;

/**
 * Nivel de búsqueda del gatito (H7): puntos por delitos vistos, niveles 1–5 y bajada al perder
 * de vista a la policía. Lógica pura, sin Three.js ni Rapier.
 */

export interface WantedState {
  points: number;
  level: number;
  /** Segundos (ponderados si está escondido) sin que la policía lo vea. */
  unseen: number;
  /** Segundos acumulados hacia la próxima bajada de nivel. */
  dropTimer: number;
}

export function createWanted(): WantedState {
  return { points: 0, level: 0, unseen: 0, dropTimer: 0 };
}

/** Nivel 0–5 que corresponde a una cantidad de puntos. */
export function levelFor(points: number): number {
  let level = 0;
  for (const t of WANTED.thresholds) if (points >= t) level++;
  return level;
}

function applyPoints(s: WantedState, points: number): number | null {
  const before = s.level;
  s.points = Math.min(WANTED.maxPoints, Math.max(0, points));
  s.level = levelFor(s.points);
  return s.level !== before ? s.level : null;
}

/** Suma los puntos de un delito visto. Devuelve el nivel nuevo si cambió. */
export function reportCrime(s: WantedState, points: number): number | null {
  return applyPoints(s, s.points + points);
}

/** Un testigo llamó a la policía: nivel 1 como mínimo. */
export function reportPoliceCall(s: WantedState): number | null {
  return s.level === 0 ? applyPoints(s, WANTED.thresholds[0]!) : null;
}

/** Fija el nivel (depuración, atrapado); los puntos quedan en el umbral. */
export function setWantedLevel(s: WantedState, level: number): number | null {
  const l = Math.max(0, Math.min(WANTED.thresholds.length, Math.round(level)));
  s.unseen = 0;
  s.dropTimer = 0;
  return applyPoints(s, l === 0 ? 0 : WANTED.thresholds[l - 1]!);
}

/** ¿La policía lo busca sin verlo (las donitas parpadean)? */
export function searching(s: WantedState): boolean {
  return s.level > 0 && s.unseen >= WANTED.escapeTime - EPS;
}

/** Avanza la bajada del nivel. Devuelve el nivel nuevo si cambió. */
export function stepWanted(s: WantedState, dt: number, o: { seen: boolean; hidden: boolean }): number | null {
  if (s.level === 0) {
    s.unseen = 0;
    s.dropTimer = 0;
    return null;
  }
  if (o.seen) {
    s.unseen = 0;
    s.dropTimer = 0;
    return null;
  }
  const h = dt * (o.hidden ? WANTED.hideFactor : 1);
  if (s.unseen < WANTED.escapeTime - EPS) {
    s.unseen += h;
    return null;
  }
  s.dropTimer += h;
  if (s.dropTimer < WANTED.dropTime - EPS) return null;
  s.dropTimer = 0;
  const level = s.level - 1;
  const changed = applyPoints(s, level === 0 ? 0 : WANTED.thresholds[level - 1]!);
  if (s.level === 0) s.unseen = 0;
  return changed;
}
