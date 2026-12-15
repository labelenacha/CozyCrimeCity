/** Armas de juguete (H6): lanzaburbujas y cañón de confeti. 100 % data-driven. */

export type WeaponId = 'bubble' | 'confetti';

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  /** Tiempo mínimo entre disparos (s). */
  readonly fireInterval: number;
  /** Distancia máxima que recorre el proyectil (m). */
  readonly range: number;
  /** Velocidad del proyectil (m/s). */
  readonly speed: number;
  /** Tiros por cargador. */
  readonly magazine: number;
  /** Reserva con la que se obtiene el arma. */
  readonly startReserve: number;
  /** Tope de la reserva. */
  readonly maxReserve: number;
  /** Duración de la recarga (s). */
  readonly reloadTime: number;
  /** Radio del estallido al impactar (m); 0 = impacto individual. */
  readonly burstRadius: number;
  /** Radio del proyectil para el choque (m). */
  readonly projectileRadius: number;
  /** Color pastel del proyectil y del ícono. */
  readonly color: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  bubble: {
    id: 'bubble',
    name: 'Lanzaburbujas',
    fireInterval: 0.2,
    range: 7,
    speed: 9,
    magazine: 12,
    startReserve: 48,
    maxReserve: 96,
    reloadTime: 0.8,
    burstRadius: 0,
    projectileRadius: 0.18,
    color: '#a9d6e5',
  },
  confetti: {
    id: 'confetti',
    name: 'Cañón de confeti',
    fireInterval: 1,
    range: 14,
    speed: 18,
    magazine: 3,
    startReserve: 6,
    maxReserve: 15,
    reloadTime: 1.5,
    burstRadius: 1.8,
    projectileRadius: 0.22,
    color: '#f2b5a7',
  },
};

/** Orden en que se recorren las armas al cambiar. */
export const WEAPON_ORDER: readonly WeaponId[] = ['bubble', 'confetti'];

/** Apuntado: cono del auto-apuntado (grados) y cuánto dura el apuntado al mouse tras moverlo (s). */
export const AIM = {
  coneDeg: 40,
  mouseMemory: 2,
} as const;

/** Cajitas para recoger: reaparición (s) y radio de recogida (m). */
export const PICKUP = {
  respawn: 30,
  radius: 0.8,
} as const;

export interface PickupSpot {
  readonly col: number;
  readonly row: number;
  readonly kind: 'weapon' | 'ammo';
  readonly weapon: WeaponId;
  /** Munición que da (o, si ya se tiene el arma, la que da en su lugar). */
  readonly amount: number;
}

/** Cajitas del primer barrio (celdas de lote de `BARRIO_1`). */
export const PICKUP_SPOTS: readonly PickupSpot[] = [
  { col: 3, row: 2, kind: 'weapon', weapon: 'confetti', amount: 3 },
  { col: 4, row: 3, kind: 'ammo', weapon: 'bubble', amount: 24 },
  { col: 0, row: 5, kind: 'ammo', weapon: 'bubble', amount: 24 },
  { col: 4, row: 6, kind: 'ammo', weapon: 'confetti', amount: 3 },
];
