/** Datos de los animalitos peatones y del tráfico (H4). 100 % data-driven. */

export type EarShape = 'round' | 'long' | 'pointy';

export interface SpeciesDef {
  readonly id: string;
  readonly name: string;
  readonly ears: EarShape;
  /** Escala de las orejas (greybox de respaldo mientras carga el GLB). */
  readonly earScale: number;
  /** Escala general del cuerpo (1 ≈ 1 m de alto, como el gatito). */
  readonly size: number;
  /** Velocidad de paseo en m/s (rango). */
  readonly walkSpeed: readonly [number, number];
  /** Colores pastel del pelaje (usados en el respaldo greybox). */
  readonly colors: readonly string[];
  /** Ruta relativa del modelo 3D en `public/` (p. ej. `models/characters/pig.glb`). */
  readonly model?: string;
}

/** Especies civiles que pasean por la ciudad (todas con modelo 3D bípedo). */
export const SPECIES: readonly SpeciesDef[] = [
  {
    id: 'pig',
    name: 'Cerdito',
    ears: 'round',
    earScale: 0.9,
    size: 0.98,
    walkSpeed: [1.0, 1.3],
    colors: ['#fad0d5', '#f7c5cc'],
    model: 'models/characters/pig.glb',
  },
  {
    id: 'capybara',
    name: 'Capibara',
    ears: 'round',
    earScale: 0.7,
    size: 1.0,
    walkSpeed: [0.9, 1.15],
    colors: ['#d49d6a', '#c99362'],
    model: 'models/characters/capybara.glb',
  },
  {
    id: 'giraffe',
    name: 'Jirafa',
    ears: 'round',
    earScale: 0.85,
    size: 1.15,
    walkSpeed: [1.05, 1.35],
    colors: ['#f6cf71', '#f2c863'],
    model: 'models/characters/giraffe.glb',
  },
  {
    id: 'duck',
    name: 'Patito',
    ears: 'round',
    earScale: 0.01,
    size: 0.92,
    walkSpeed: [1.05, 1.35],
    colors: ['#ffe47a', '#ffdd66'],
    model: 'models/characters/duck.glb',
  },
  {
    id: 'bunny',
    name: 'Conejito',
    ears: 'long',
    earScale: 1,
    size: 1.08,
    walkSpeed: [1.1, 1.4],
    colors: ['#f5dfc9', '#fff3e8'],
    model: 'models/characters/bunny.glb',
  },
  {
    id: 'fox',
    name: 'Zorrito',
    ears: 'pointy',
    earScale: 1,
    size: 1.0,
    walkSpeed: [1.1, 1.38],
    colors: ['#ee8749', '#f29a62'],
    model: 'models/characters/fox.glb',
  },
  {
    id: 'panda',
    name: 'Pandita',
    ears: 'round',
    earScale: 0.9,
    size: 1.04,
    walkSpeed: [0.9, 1.18],
    colors: ['#faf6ee', '#ede8df'],
    model: 'models/characters/panda.glb',
  },
];

/** Especie exclusiva de los oficiales de policía: pingüinos policía. */
export const POLICE_SPECIES: SpeciesDef = {
  id: 'penguin',
  name: 'Pingüino Policía',
  ears: 'round',
  earScale: 0.01,
  size: 1.02,
  walkSpeed: [1.05, 1.3],
  colors: ['#35496b'],
  model: 'models/characters/penguin.glb',
};

/** Todas las especies (civiles + policía) para precargar sus modelos 3D. */
export const ALL_SPECIES: readonly SpeciesDef[] = [...SPECIES, POLICE_SPECIES];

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
