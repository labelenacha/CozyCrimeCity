/**
 * Máscaras de animales estilo Hotline Miami adaptadas al universo cozy-crime.
 * Cada máscara altera radicalmente una regla de combate o puntuación. 100 % data-driven.
 */

export type MaskId = 'richard' | 'tony' | 'zack' | 'brandon' | 'don_juan';

export interface MaskDef {
  readonly id: MaskId;
  readonly name: string;
  readonly animal: string;
  readonly emoji: string;
  readonly tagline: string;
  readonly color: string;
  readonly accent: string;
  /** Multiplicador de velocidad de movimiento a pie (1 = normal). */
  readonly speedMult: number;
  /** Segundos extra agregados a la ventana del temporizador de combo. */
  readonly comboWindowBonus: number;
  /** Si true, un golpe cuerpo a cuerpo derriba/elimina de un solo impacto. */
  readonly lethalMelee: boolean;
  /** Multiplicador del alcance de golpe cuerpo a cuerpo. */
  readonly meleeReachMult: number;
  /** Multiplicador de puntos base. */
  readonly scoreMult: number;
  /** Multiplicador de puntos en ejecuciones y lanzamientos. */
  readonly executionScoreMult: number;
  /** Radio extra de aturdimiento al lanzar un arma (m). */
  readonly throwSplashRadius: number;
}

export const MASKS: Record<MaskId, MaskDef> = {
  richard: {
    id: 'richard',
    name: 'Richard',
    animal: 'Gallo',
    emoji: '🐓',
    tagline: 'Clásico equilibrado · +10% puntos',
    color: '#ffe0b5',
    accent: '#ff4f79',
    speedMult: 1,
    comboWindowBonus: 0,
    lethalMelee: false,
    meleeReachMult: 1,
    scoreMult: 1.1,
    executionScoreMult: 1,
    throwSplashRadius: 0,
  },
  tony: {
    id: 'tony',
    name: 'Tony',
    animal: 'Tigre',
    emoji: '🐯',
    tagline: 'Puños letales · 1 golpe derriba al instante',
    color: '#ffbe76',
    accent: '#ff5252',
    speedMult: 1.05,
    comboWindowBonus: 0,
    lethalMelee: true,
    meleeReachMult: 1.25,
    scoreMult: 1,
    executionScoreMult: 1.2,
    throwSplashRadius: 0,
  },
  zack: {
    id: 'zack',
    name: 'Zack',
    animal: 'Rana',
    emoji: '🐸',
    tagline: 'Combos largos · +2,4 s de ventana de combo',
    color: '#b8e994',
    accent: '#38ada9',
    speedMult: 1,
    comboWindowBonus: 2.4,
    lethalMelee: false,
    meleeReachMult: 1,
    scoreMult: 1,
    executionScoreMult: 1,
    throwSplashRadius: 0,
  },
  brandon: {
    id: 'brandon',
    name: 'Brandon',
    animal: 'Pantera',
    emoji: '🐆',
    tagline: 'Velocidad turbo · +32% velocidad a pie',
    color: '#d6a2e8',
    accent: '#82589f',
    speedMult: 1.32,
    comboWindowBonus: 0,
    lethalMelee: false,
    meleeReachMult: 1,
    scoreMult: 1,
    executionScoreMult: 1,
    throwSplashRadius: 0,
  },
  don_juan: {
    id: 'don_juan',
    name: 'Don Juan',
    animal: 'Caballo',
    emoji: '🐴',
    tagline: 'Ejecuciones y lanzamientos 2× puntos + onda de choque',
    color: '#f8c291',
    accent: '#e55039',
    speedMult: 1,
    comboWindowBonus: 0.4,
    lethalMelee: false,
    meleeReachMult: 1.1,
    scoreMult: 1,
    executionScoreMult: 2,
    throwSplashRadius: 1.7,
  },
};

export const MASK_ORDER: readonly MaskId[] = ['richard', 'tony', 'zack', 'brandon', 'don_juan'];

export function nextMask(current: MaskId): MaskId {
  const idx = MASK_ORDER.indexOf(current);
  return MASK_ORDER[(idx + 1) % MASK_ORDER.length]!;
}
