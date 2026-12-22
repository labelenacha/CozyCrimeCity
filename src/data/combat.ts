/** Datos de las travesuras de contacto (H5): golpes, K.O., atropellos y reacciones. 100 % data-driven. */

/** Golpe del gatito (s, m, grados, m/s). */
export const PLAYER_ATTACK = {
  /** Tiempo mínimo entre golpes. */
  cooldown: 0.25,
  /** Si el segundo golpe llega antes de esto, es el "¡bonk!" del combo. */
  comboWindow: 0.4,
  /** Duración del impulso visual del golpe. */
  swingTime: 0.22,
  /** Alcance desde el centro del gatito. */
  reach: 1.15,
  /** Apertura del arco de golpe al frente. */
  arcDeg: 110,
  /** Empujón al peatón: [¡poc!, ¡bonk!]. */
  push: [2.5, 4.5],
} as const;

/** Ciclo del K.O. del peatón (s). */
export const KO = {
  /** Mareado con pajaritos tras un golpe. */
  dizzyTime: 2,
  /** Tirado en el suelo. */
  knockedTime: 3,
  /** Levantándose. */
  getupTime: 0.6,
  /** Dos golpes dentro de este tiempo lo dejan K.O. */
  hitMemory: 1.5,
  /** Duración del *puff* antes de desaparecer. */
  poofTime: 0.35,
} as const;

/** Resultado del atropello según la velocidad del vehículo. */
export type RunOverOutcome = 'hood' | 'squashed' | 'shattered';

/** Atropello (m/s, m, m/s², s). */
export const RUN_OVER = {
  /** Por debajo de esta velocidad el vehículo solo lo asusta. */
  minSpeed: 3,
  /** A partir de esta velocidad lo aplasta contra el pavimento (por debajo: lo empuja arriba del capó). */
  squashSpeed: 6.5,
  /** A partir de esta velocidad lo destruye y despedaza en miles de pedacitos. */
  shatterSpeed: 10,
  /** Margen alrededor del rectángulo del vehículo. */
  margin: 0.3,
  /** Tiempo que viaja/se desliza sobre el capó antes de caer rodando (s). */
  hoodTime: 0.55,
  /** Daño al ser empujado arriba del capó. */
  hoodDamage: 25,
  /** Tiempo que queda aplastado en el suelo antes de desaparecer (s). */
  squashedTime: 6.0,
  /** Duración del desvanecimiento final del NPC aplastado (s). */
  squashedFadeOut: 0.6,
  /** Velocidad vertical de salida al caer del capó o salir despedido. */
  launchUp: [2.2, 4.0],
  /** Fracción de la velocidad del vehículo que se lleva el peatón. */
  carry: 0.55,
  /** Tope de la velocidad horizontal del vuelo. */
  maxCarry: 6,
  gravity: -18,
  /** Rebote al tocar el suelo (fracción de la velocidad vertical). */
  bounce: 0.3,
  /** Límite del vuelo respecto del centro del mapa (m). */
  bounds: 24,
} as const;

/** Peatones valientes que devuelven el golpe (sin vida todavía: empujón y mareo del gatito). */
export const RETALIATE = {
  /** Probabilidad de que un valiente decida devolverlo al ser golpeado. */
  chance: 0.6,
  /** Distancia máxima al gatito para devolverlo. */
  reach: 1.6,
  /** Pausa antes del empujón (s). */
  windup: 0.35,
  /** Empujón al gatito (m/s). */
  push: 4,
  /** Tiempo que el gatito queda mareado (s). */
  stunTime: 1,
} as const;

/** Testigos de una travesura. */
export const WITNESS = {
  /** Radio en que los peatones se enteran (m). */
  radius: 9,
  /** Un mismo chismoso no vuelve a llamar a la policía antes de esto (s). */
  policeCooldown: 8,
} as const;

/** Daño por armas de fuego, sangrado y heridas de los NPCs (rediseño H6). */
export const WOUND = {
  /** Salud máxima de cada peatón/policía. */
  maxHp: 100,
  /** Pausa breve de retroceso/dolor al recibir un balazo (s). */
  flinchTime: 0.28,
  /** Factor de velocidad al huir o caminar herido (cojea). */
  limpFactor: 0.52,
  /** Cada cuántos segundos gotea sangre un NPC herido (s). */
  bleedInterval: 0.65,
  /** Tiempo que queda tirado herido sangrando tras llegar a 0 HP antes de desaparecer (s). */
  downedTime: 6.0,
  /** Duración del desvanecimiento final tras quedar derribado (s). */
  fadeOutTime: 0.6,
} as const;
