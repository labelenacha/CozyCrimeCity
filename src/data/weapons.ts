/** Armas reales: pistola 9 mm (la básica de todos), AK-47, bazuca RPG-7, molotov y katana. 100 % data-driven. */

export type WeaponId = 'pistol' | 'ak47' | 'bazooka' | 'molotov' | 'katana';

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  /** `gun` dispara, `thrown` se lanza en arco e incendia, `melee` corta de cerca y no gasta munición. */
  readonly kind: 'gun' | 'thrown' | 'melee';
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
  /** Retroceso físico que empuja al gatito hacia atrás al disparar (m/s); negativo = se lanza adelante. */
  readonly recoilSpeed: number;
  /** Duración del retroceso al disparar (s). */
  readonly recoilDuration: number;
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
  pistol: {
    id: 'pistol',
    name: 'Pistola 9 mm',
    kind: 'gun',
    fireInterval: 0.24,
    range: 15,
    speed: 34,
    magazine: 15,
    startReserve: 60,
    maxReserve: 150,
    reloadTime: 1.1,
    damage: 26,
    knockback: 1.6,
    recoilSpeed: 1.5,
    recoilDuration: 0.12,
    burstRadius: 0,
    projectileRadius: 0.12,
    color: '#7d8794',
    model: 'models/weapons/pistol.glb',
  },
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    kind: 'gun',
    fireInterval: 0.12,
    range: 18,
    speed: 36,
    magazine: 30,
    startReserve: 90,
    maxReserve: 180,
    reloadTime: 1.4,
    damage: 34,
    knockback: 2.2,
    recoilSpeed: 2.6,
    recoilDuration: 0.14,
    burstRadius: 0,
    projectileRadius: 0.14,
    color: '#c4733b',
    model: 'models/weapons/ak47.glb',
  },
  bazooka: {
    id: 'bazooka',
    name: 'Bazuca',
    kind: 'gun',
    fireInterval: 1.2,
    range: 24,
    speed: 20,
    magazine: 1,
    startReserve: 4,
    maxReserve: 8,
    reloadTime: 2.0,
    damage: 100,
    knockback: 7.5,
    recoilSpeed: 12.0,
    recoilDuration: 0.44,
    burstRadius: 3.4,
    projectileRadius: 0.24,
    color: '#777f63',
    model: 'models/weapons/bazooka.glb',
  },
  molotov: {
    id: 'molotov',
    name: 'Molotov',
    kind: 'thrown',
    fireInterval: 0.5,
    range: 11,
    speed: 12,
    magazine: 1,
    startReserve: 2,
    maxReserve: 5,
    reloadTime: 0.6,
    damage: 0,
    knockback: 0,
    recoilSpeed: 0,
    recoilDuration: 0.3,
    burstRadius: 2.2,
    projectileRadius: 0.12,
    color: '#ff8a3d',
    model: 'models/weapons/molotov.glb',
  },
  katana: {
    id: 'katana',
    name: 'Katana',
    kind: 'melee',
    fireInterval: 0.42,
    range: 1.9,
    speed: 0,
    magazine: 0,
    startReserve: 0,
    maxReserve: 0,
    reloadTime: 0,
    damage: 60,
    knockback: 2.4,
    recoilSpeed: -3.2,
    recoilDuration: 0.28,
    burstRadius: 0,
    projectileRadius: 0,
    color: '#b23a48',
    model: 'models/weapons/katana.glb',
  },
};

/** Orden en que se recorren las armas al cambiar; la primera es el arma básica con la que se empieza. */
export const WEAPON_ORDER: readonly WeaponId[] = ['pistol', 'ak47', 'bazooka', 'molotov', 'katana'];

/** Arma básica de todos: el gatito, la policía y los civiles valientes. */
export const BASIC_WEAPON: WeaponId = WEAPON_ORDER[0]!;

/** Arco del tajo de la katana al frente (grados). */
export const SLASH_ARC_DEG = 150;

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
  /** Segundos hasta reaparecer (por defecto, `PICKUP.respawn`). */
  readonly respawn?: number;
}
