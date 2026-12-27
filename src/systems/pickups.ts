import { PICKUP, type PickupSpot, type WeaponId } from '../data/weapons';
import { giveAmmo, giveWeapon, type Arsenal } from './weapons';

/**
 * Cajitas de armas y munición (H6): se toman al pasar por encima a pie y reaparecen al rato.
 * Lógica pura.
 */

export interface Pickup {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly kind: 'weapon' | 'ammo';
  readonly weapon: WeaponId;
  readonly amount: number;
  /** Cuánto tarda en reaparecer (s). */
  readonly respawn: number;
  /** Tiempo hasta reaparecer (s); 0 = está disponible. */
  respawnIn: number;
}

export function createPickups(spots: readonly PickupSpot[], toWorld: (col: number, row: number) => { x: number; z: number }): Pickup[] {
  return spots.map((s, i) => ({
    id: `pickup-${i}`,
    ...toWorld(s.col, s.row),
    kind: s.kind,
    weapon: s.weapon,
    amount: s.amount,
    respawn: s.respawn ?? PICKUP.respawn,
    respawnIn: 0,
  }));
}

/** Entrega la cajita: el arma si no la tiene (y la empuña) o su munición. */
export function takePickup(p: Pickup, arsenal: Arsenal): void {
  if (p.kind === 'weapon' && !arsenal.owned.includes(p.weapon)) {
    giveWeapon(arsenal, p.weapon);
    arsenal.current = p.weapon;
    arsenal.reloading = 0;
    arsenal.cooldown = 0;
  } else giveAmmo(arsenal, p.weapon, p.amount);
}

/** Avanza las reapariciones y entrega las cajitas que toca el gatito (`player` = null al conducir). */
export function stepPickups(pickups: Pickup[], player: { x: number; z: number } | null, arsenal: Arsenal, dt: number): Pickup[] {
  const taken: Pickup[] = [];
  for (const p of pickups) {
    if (p.respawnIn > 0) {
      p.respawnIn = Math.max(0, p.respawnIn - dt);
      continue;
    }
    if (!player || Math.hypot(player.x - p.x, player.z - p.z) > PICKUP.radius) continue;
    // La munición de un arma que todavía no se tiene se queda en su cajita.
    if (p.kind === 'ammo' && !arsenal.owned.includes(p.weapon)) continue;
    takePickup(p, arsenal);
    p.respawnIn = p.respawn;
    taken.push(p);
  }
  return taken;
}
