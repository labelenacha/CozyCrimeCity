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

/** Atropello (m/s, m, m/s²). */
export const RUN_OVER = {
  /** Por debajo de esta velocidad el vehículo solo lo asusta. */
  minSpeed: 3,
  /** Margen alrededor del rectángulo del vehículo. */
  margin: 0.3,
  /** Velocidad vertical de salida, de lento a rápido. */
  launchUp: [3, 7],
  /** Fracción de la velocidad del vehículo que se lleva el peatón. */
  carry: 0.55,
  /** Tope de la velocidad horizontal del vuelo. */
  maxCarry: 6,
  gravity: -18,
  /** Rebote al tocar el suelo (fracción de la velocidad vertical). */
  bounce: 0.35,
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

/** Burbuja del lanzaburbujas (H6): flota envuelto y al reventar queda mareado. */
export const BUBBLE = {
  /** Tiempo flotando dentro de la burbuja (s). */
  floatTime: 1.2,
  /** Altura a la que flota sobre su suelo (m). */
  floatHeight: 0.6,
  /** Velocidad con que sube (m/s). */
  riseSpeed: 2,
  /** Empujoncito del impacto (m/s). */
  push: 1,
} as const;

/** Empujón del estallido de confeti (m/s). */
export const CONFETTI_PUSH = 4;
