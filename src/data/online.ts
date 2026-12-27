/** Reglas del modo multijugador. El servidor (Rust) las recibe por `server/world.json`. */
export const ONLINE = {
  maxPlayers: 32,
  /** Largo máximo del nombre. */
  nameMax: 16,
  maxHp: 100,
  /** Daño de los golpes: [¡poc!, ¡bonk!]. */
  punchDamage: [10, 20],
  /** Atropello: [velocidad mínima (m/s), daño], de menor a mayor. */
  runOver: [
    [3, 25],
    [6.5, 60],
    [10, 100],
  ],
  /** Daño máximo de un auto que explota, fuera del radio letal. */
  blastDamage: 60,
  /** Segundos hasta reaparecer tras caer. */
  respawnTime: 4,
  /** Segundos hasta que vuelve un auto que explotó. */
  carRespawn: 20,
  /** Si el auto va más rápido (m/s), no se puede bajar a su conductor. */
  stealSpeed: 4,
  /** Con conductor adentro, segundos para el segundo toque: uno sube de pasajero, dos roban. */
  doubleTap: 0.4,
  /** Distancia a la que se pide simular un auto quieto antes de chocarlo (m). */
  claimRadius: 9,
  /** Peatones NPC en todo el mapa: pocos, para no recargar la red ni los teléfonos. */
  npcs: 16,
  /** Velocidad de los peatones al pasear y al huir (m/s). */
  npcWalkSpeed: 1.2,
  npcRunSpeed: 3.4,
  /** Un disparo, herido, fuego o explosión a menos de esto (m) los hace huir, y cuánto huyen (s). */
  npcScareRadius: 12,
  npcFleeTime: 6,
} as const;

/** Personajes del multijugador. Para sumar uno: agregarlo aquí y correr `pnpm run server:data`. */
export const CHARACTERS = [
  { id: 'cat', name: 'Gato', emoji: '🐱', model: 'models/characters/cat.glb', height: 1 },
  { id: 'giraffe', name: 'Jirafa', emoji: '🦒', model: 'models/characters/giraffe.glb', height: 1.15 },
  // No existe un emoji de capibara: el castor es el más parecido.
  { id: 'capybara', name: 'Capibara', emoji: '🦫', model: 'models/characters/capybara.glb', height: 1 },
  { id: 'duck', name: 'Patito', emoji: '🦆', model: 'models/characters/duck.glb', height: 0.92 },
] as const;
export type CharacterId = (typeof CHARACTERS)[number]['id'];

/** Celdas de calle donde aparecen los jugadores (columna, fila). */
export const SPAWN_CELLS: readonly (readonly [number, number])[] = [
  [6, 6],
  [1, 9],
  [9, 5],
  [14, 6],
  [11, 4],
  [17, 8],
  [4, 11],
  [14, 11],
];
