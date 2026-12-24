/**
 * Parámetros de diseño estilo Hotline Miami: combos, puntuación, rangos A+/S, ejecuciones,
 * lanzamiento de armas, cebo acústico y modo letal. 100 % data-driven.
 */

export type ScoreRank = 'S' | 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export const COMBO = {
  /** Ventana base en segundos para encadenar bajas antes de que se corte el combo. */
  baseWindow: 3.8,
  /** Puntos base por baja con arma de fuego. */
  gunKill: 400,
  /** Puntos base por baja cuerpo a cuerpo. */
  meleeKill: 500,
  /** Puntos base por ejecución en el suelo (alto riesgo, alta recompensa). */
  execution: 800,
  /** Puntos base por derribo lanzando un arma. */
  throwKo: 450,
  /** Puntos base por atropello. */
  vehicleKill: 350,
  /** Bono por alternar método de ataque (Flexibilidad). */
  flexibilityBonus: 250,
  /** Bono por eliminar enemigos estando expuesto / con testigos o policía (Audacia). */
  boldnessBonus: 200,
  /** Bono adicional al cerrar un combo de ≥ 2 bajas: `combo * combo * comboBankFactor`. */
  comboBankFactor: 150,
} as const;

export const RANK_THRESHOLDS: readonly { rank: ScoreRank; minScore: number }[] = [
  { rank: 'S', minScore: 15000 },
  { rank: 'A+', minScore: 10000 },
  { rank: 'A', minScore: 6500 },
  { rank: 'B', minScore: 3500 },
  { rank: 'C', minScore: 1500 },
  { rank: 'D', minScore: 400 },
  { rank: 'F', minScore: 0 },
];

export const EXECUTION = {
  /** Distancia máxima (m) para ejecutar a un NPC caído/mareado. */
  reach: 1.85,
  /** Duración de hitstop al ejecutar (s). */
  hitstop: 0.075,
  /** Trauma de screen shake al ejecutar. */
  shake: 0.72,
  /** Enfriamiento entre ejecuciones (s). */
  cooldown: 0.28,
} as const;

export const THROW_WEAPON = {
  /** Velocidad inicial del arma lanzada (m/s). */
  speed: 19,
  /** Alcance máximo antes de caer al suelo (m). */
  range: 13.5,
  /** Radio de colisión contra NPCs (m). */
  hitRadius: 0.9,
  /** Radio para recoger el arma del suelo (m). */
  pickupRadius: 1.25,
  /** Tiempo de vida en el suelo antes de desaparecer (s). */
  groundLifetime: 45,
} as const;

export const ACOUSTIC = {
  /** Radio de alerta sonora por arma (m). Golpes y lanzamientos son silenciosos (0 m). */
  pistolRadius: 12,
  ak47Radius: 16,
  bazookaRadius: 24,
  /** Segundos que un NPC valiente o policía investiga el origen del disparo. */
  investigateTime: 5.5,
} as const;
