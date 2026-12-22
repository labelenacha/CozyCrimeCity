/** Armas de fuego reales (rediseño H6): rifle de asalto AK-47 y bazuca RPG-7. 100 % data-driven. */

export type WeaponId = 'ak47' | 'bazooka';

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  /** Tiempo mínimo entre disparos (s). */
  readonly fireInterval: number;
  /** Distancia máxima que recorre la bala (m). */
  readonly range: number;
  /** Velocidad del proyectil (m/s). */
  readonly speed: number;
  /** Balas por cargador. */
  readonly magazine: number;
  /** Reserva con la que se obtiene el arma. */
  readonly startReserve: number;
  /** Tope de la reserva. */
  readonly maxReserve: number;
  /** Duración de la recarga (s). */
  readonly reloadTime: number;
  /** Daño por impacto a un NPC (HP sobre 100). */
  readonly damage: number;
  /** Empujón de retroceso al impactar un NPC (m/s). */
  readonly knockback: number;
  /** Radio del estallido al impactar (m); 0 = impacto individual. */
  readonly burstRadius: number;
  /** Radio del proyectil para el choque (m). */
  readonly projectileRadius: number;
  /** Color de acento en el HUD y cajitas. */
  readonly color: string;
  /** Ruta relativa del modelo 3D `.glb` dentro de `public/`. */
  readonly model: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    fireInterval: 0.12,
    range: 18,
    speed: 36,
    magazine: 30,
    startReserve: 90,
    maxReserve: 180,
    reloadTime: 1.4,
    damage: 34,
    knockback: 2.2,
    burstRadius: 0,
    projectileRadius: 0.14,
    color: '#c4733b',
    model: 'models/weapons/ak47.glb',
  },
  bazooka: {
    id: 'bazooka',
    name: 'Bazuca',
    fireInterval: 1.2,
    range: 24,
    speed: 20,
    magazine: 1,
    startReserve: 4,
    maxReserve: 8,
    reloadTime: 2.0,
    damage: 100,
    knockback: 7.5,
    burstRadius: 3.4,
    projectileRadius: 0.24,
    color: '#777f63',
    model: 'models/weapons/bazooka.glb',
  },
};

/** Orden en que se recorren las armas al cambiar. */
export const WEAPON_ORDER: readonly WeaponId[] = ['ak47', 'bazooka'];

/** Apuntado: cono del auto-apuntado (grados) y cuánto dura el apuntado al mouse tras moverlo (s). */
export const AIM = {
  coneDeg: 40,
  mouseMemory: 2,
} as const;

/** Cajitas para recoger: reaparición (s) y radio de recogida (m). */
export const PICKUP = {
  respawn: 30,
  radius: 1.1,
} as const;

export interface PickupSpot {
  readonly col: number;
  readonly row: number;
  readonly kind: 'weapon' | 'ammo';
  readonly weapon: WeaponId;
  /** Munición que da (o, si ya se tiene el arma, la que da en su lugar). */
  readonly amount: number;
}

/** Cajitas de armas y munición del primer barrio (celdas de lote de `BARRIO_1`). */
export const PICKUP_SPOTS: readonly PickupSpot[] = [
  { col: 3, row: 2, kind: 'ammo', weapon: 'ak47', amount: 30 },
  { col: 3, row: 3, kind: 'weapon', weapon: 'bazooka', amount: 3 },
  { col: 4, row: 3, kind: 'ammo', weapon: 'ak47', amount: 30 },
  { col: 0, row: 5, kind: 'ammo', weapon: 'ak47', amount: 30 },
  { col: 4, row: 5, kind: 'weapon', weapon: 'bazooka', amount: 3 },
  { col: 4, row: 6, kind: 'ammo', weapon: 'ak47', amount: 30 },
];
