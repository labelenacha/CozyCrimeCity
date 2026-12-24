/** Datos de la búsqueda y la policía (H7). 100 % data-driven. */

import type { IncidentType } from '../systems/incidents';
import { BASIC_WEAPON } from './weapons';

/** Puntos de búsqueda que suma cada delito visto por un testigo. */
export const CRIME_POINTS: Partial<Record<IncidentType, number>> = {
  npc_hit: 1,
  npc_shot: 1,
  npc_ignited: 2,
  vehicle_stolen: 2,
  npc_run_over: 3,
  npc_downed: 3,
  npc_poofed: 3,
};

/** Puntos extra si la víctima es un policía (a pie o su patrulla). */
export const POLICE_VICTIM_BONUS = 3;

/** Nivel de búsqueda (puntos, s, m, m/s). */
export const WANTED = {
  /** Puntos para llegar a los niveles 1 a 5. */
  thresholds: [1, 4, 8, 14, 22],
  maxPoints: 30,
  /** Segundos sin que la policía vea al gatito antes de empezar a bajar. */
  escapeTime: 6,
  /** Luego baja un nivel cada tanto mientras siga sin ser visto. */
  dropTime: 4,
  /** Escondido (quieto en un parque) los relojes corren este múltiplo más rápido. */
  hideFactor: 2,
  /** Velocidad por debajo de la cual el gatito cuenta como quieto. */
  hideSpeed: 0.3,
  /** Distancia a la que un policía ve al gatito. */
  sight: 10,
  /** Distancia a la que lo ve si está escondido entre los arbustos. */
  hiddenSight: 3,
} as const;

export interface PoliceLevelDef {
  /** Perritos policía a pie. */
  readonly officers: number;
  /** Patrullas. */
  readonly cars: number;
  /** Velocidad a pie (m/s). El gatito camina a 3,5 y corre a 7. */
  readonly footSpeed: number;
  /** Velocidad de crucero de la patrulla (m/s). */
  readonly carSpeed: number;
}

/** Dotación por nivel (índice = nivel 0–5). */
export const POLICE_LEVELS: readonly PoliceLevelDef[] = [
  { officers: 0, cars: 0, footSpeed: 3, carSpeed: 7 },
  { officers: 1, cars: 0, footSpeed: 3, carSpeed: 7 },
  { officers: 2, cars: 0, footSpeed: 3.4, carSpeed: 7 },
  { officers: 2, cars: 1, footSpeed: 3.8, carSpeed: 7 },
  { officers: 3, cars: 2, footSpeed: 4.2, carSpeed: 8 },
  { officers: 4, cars: 3, footSpeed: 4.6, carSpeed: 9 },
];

/** Policía (m, s, m/s). */
export const POLICE = {
  /** Un policía en pie a esta distancia del gatito a pie lo va atrapando. */
  catchRadius: 0.9,
  /** Segundos acumulados a esa distancia para atraparlo. */
  catchTime: 0.5,
  /** Un policía a pie junto al vehículo del gatito (casi detenido) lo baja y lo detiene. */
  vehicleCatchRadius: 2.2,
  vehicleCatchTime: 0.6,
  /** Una patrulla a esta distancia del auto del gatito, casi detenido, lo encierra. */
  carCatchRadius: 5,
  carCatchSpeed: 2.2,
  carCatchTime: 1.5,
  /** Con el gatito a pie a esta distancia, la patrulla frena y baja un perrito. */
  deployRadius: 8,
  deployStop: 3,
  deployCooldown: 8,
  /** Un policía que hizo *puff* se repone recién después de esto. */
  reinforceDelay: 4,
  /** A esta distancia del objetivo el policía deja el grafo y va recto. */
  directRadius: 3,
  /** Cada cuánto replanifica el camino de persecución. */
  replan: 1,
  /** A nivel 0, un policía a más de esto del gatito se va. */
  leaveRadius: 14,
  /** Cada cuánto se repone la dotación. */
  spawnPeriod: 0.5,
  /** Arma reglamentaria que portan los pingüinos policía. */
  weapon: BASIC_WEAPON,
  /** Distancia máxima a la que un pingüino policía abre fuego al ver a un criminal (m). */
  shootRange: 10,
  /** Por debajo de esta distancia prioriza atraparlo cuerpo a cuerpo (m). */
  shootMinRange: 2.2,
  /** Tiempo entre disparos de un pingüino policía (s). */
  shootCooldown: 0.95,
  /** Retardo inicial al avistar al criminal antes del primer disparo (s). */
  shootWindup: 0.35,
  /** Pingüino policía: plumaje y gorrita. */
  color: '#4f6fa8',
  capColor: '#2f3f66',
  /** Color de la patrulla. */
  carColor: '#f4f6fb',
  /** El gatito atrapado queda quieto esto antes de ir a la comisaría. */
  caughtFreeze: 1.2,
  /** Duración del cartel "¡Atrapado!". */
  bannerTime: 2.5,
} as const;
