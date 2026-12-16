/** Datos de los animalitos peatones y del tráfico (H4). 100 % data-driven. */

export type EarShape = 'round' | 'long' | 'pointy';

export interface SpeciesDef {
  readonly id: string;
  readonly name: string;
  readonly ears: EarShape;
  /** Escala de las orejas (las del ratón son grandes, las del oso chiquitas). */
  readonly earScale: number;
  /** Escala general del cuerpo (1 ≈ 1 m de alto, como el gatito). */
  readonly size: number;
  /** Velocidad de paseo en m/s (rango). */
  readonly walkSpeed: readonly [number, number];
  /** Colores pastel del pelaje. */
  readonly colors: readonly string[];
}

export const SPECIES: readonly SpeciesDef[] = [
  {
    id: 'bunny',
    name: 'Conejita',
    ears: 'long',
    earScale: 1,
    size: 0.95,
    walkSpeed: [1.1, 1.4],
    colors: ['#f7d9e3', '#fff3e8', '#e8d3c0', '#d9c8f0'],
  },
  {
    id: 'bear',
    name: 'Osito',
    ears: 'round',
    earScale: 0.85,
    size: 1.1,
    walkSpeed: [0.9, 1.15],
    colors: ['#c9a27e', '#e0bf9a', '#b99a86', '#d6b8a0'],
  },
  {
    id: 'mouse',
    name: 'Ratoncito',
    ears: 'round',
    earScale: 1.45,
    size: 0.8,
    walkSpeed: [1.2, 1.5],
    colors: ['#cfd2d8', '#e8dfe8', '#bfc7cf', '#f2e6dc'],
  },
  {
    id: 'fox',
    name: 'Zorrito',
    ears: 'pointy',
    earScale: 1,
    size: 1,
    walkSpeed: [1.1, 1.35],
    colors: ['#f2b48c', '#f7c9a6', '#e8a98f', '#f0d0b0'],
  },
  {
    id: 'puppy',
    name: 'Perrito',
    ears: 'pointy',
    earScale: 0.8,
    size: 1,
    walkSpeed: [1.0, 1.3],
    colors: ['#fff3e8', '#e6cfa8', '#a9c8e0', '#d8c3a5'],
  },
];

export type PersonalityId = 'shy' | 'brave' | 'gossip';

export interface PersonalityDef {
  readonly id: PersonalityId;
  readonly name: string;
  /** Peso al sortear la personalidad de un peatón nuevo. */
  readonly weight: number;
  /** Distancia a la que se aparta del gatito a pie (m). */
  readonly avoidRadius: number;
  /** Probabilidad de saludar cuando el gatito pasa cerca. */
  readonly greetChance: number;
  /** Probabilidad de pararse a conversar con otro peatón al cruzarse. */
  readonly chatChance: number;
  /** Probabilidad de elegir sentarse en una banca / mirar una vitrina al decidir qué hacer. */
  readonly benchChance: number;
  readonly windowChance: number;
  /** Ante un robo cercano: huye asustado (`flee`), se queda mirando (`look`) o lo ignora. */
  readonly onCrime: 'flee' | 'look' | 'ignore';
  /** Probabilidad de saltar a un lado cuando un auto se le viene encima; si no, se congela del susto (H5). */
  readonly dodgeChance: number;
}

export const PERSONALITIES: Record<PersonalityId, PersonalityDef> = {
  shy: {
    id: 'shy',
    name: 'tímido',
    weight: 0.35,
    avoidRadius: 1.8,
    greetChance: 0.1,
    chatChance: 0.15,
    benchChance: 0.3,
    windowChance: 0.2,
    onCrime: 'flee',
    dodgeChance: 0.7,
  },
  brave: {
    id: 'brave',
    name: 'valiente',
    weight: 0.3,
    avoidRadius: 0.9,
    greetChance: 0.6,
    chatChance: 0.25,
    benchChance: 0.2,
    windowChance: 0.2,
    onCrime: 'ignore',
    dodgeChance: 0.4,
  },
  gossip: {
    id: 'gossip',
    name: 'chismoso',
    weight: 0.35,
    avoidRadius: 1.2,
    greetChance: 0.45,
    chatChance: 0.7,
    benchChance: 0.25,
    windowChance: 0.35,
    onCrime: 'look',
    dodgeChance: 0.5,
  },
};

/** Población y radios del spawner alrededor del jugador (m). */
export const POPULATION = {
  /** Peatones activos que se intenta mantener. */
  pedestrians: 32,
  /** Autos circulando que se intenta mantener. */
  traffic: 10,
  /** Tope de vehículos en el mundo (estacionados + tráfico + abandonados). */
  maxVehicles: 18,
  /** Los nuevos aparecen en este anillo alrededor del jugador (fuera de cámara). */
  spawnMin: 14,
  spawnMax: 34,
  /** Más lejos que esto se devuelven al pool. */
  despawn: 40,
  /** Más lejos que esto se simulan a menor frecuencia. */
  simRadius: 22,
} as const;

/** Parámetros del tráfico (m, m/s, m/s²). */
export const TRAFFIC = {
  kind: 'compact' as const,
  /** Fracción de scooters en el tráfico. */
  scooterShare: 0.3,
  cruiseSpeed: 5.5,
  turnSpeed: 3.2,
  accel: 2.5,
  decel: 5,
  /** Frenada de emergencia máxima. */
  maxDecel: 14,
  /** Distancia libre que deja delante al detenerse. */
  stopGap: 0.6,
  /** Segundos bloqueado por un vehículo quieto antes de adelantarlo por el otro carril. */
  bypassWait: 1.5,
  /** Segundos atascado tras los cuales un auto fuera de cámara vuelve al pool. */
  stuckRecycle: 20,
  /** Distancia de vehículos alrededor de un cruce peatonal que impide cruzar a los peatones. */
  crosswalkClear: 6,
  /** Patrulla (H7): a esta distancia de su objetivo se queda quieta encerrándolo en vez de adelantarlo. */
  chaseHold: 4.5,
} as const;

/** Colores del tráfico y de sus conductores. */
export const TRAFFIC_DRIVER_COLORS: readonly string[] = ['#c9a6e8', '#a6d4f2', '#f2c6a6', '#b8e0c2', '#f2a6c4'];
