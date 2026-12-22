import { THROW_WEAPON } from '../data/hotline';
import type { WeaponId } from '../data/weapons';

/**
 * Lanzamiento de armas estilo Hotline Miami: arroja el arma actual girando por el aire,
 * derriba al primer NPC que golpea (con onda expansiva opcional para la máscara Don Juan) y cae
 * al suelo lista para ser recogida de nuevo con su munición. Lógica pura, sin Three.js.
 */

export interface ThrownWeapon {
  readonly id: string;
  readonly weapon: WeaponId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  spin: number;
  phase: 'flying' | 'ground';
  traveled: number;
  ttl: number;
  mag: number;
  reserve: number;
}

export interface ThrowTarget {
  id: string;
  x: number;
  z: number;
  down: boolean;
}

export interface ThrowStepHit {
  weaponId: WeaponId;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  targets: string[];
}

export class ThrowableSystem {
  readonly items: ThrownWeapon[] = [];
  private nextId = 1;

  spawn(
    weapon: WeaponId,
    origin: { x: number; y: number; z: number },
    dirX: number,
    dirZ: number,
    ammo: { mag: number; reserve: number },
  ): ThrownWeapon {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const item: ThrownWeapon = {
      id: `thrown-${this.nextId++}`,
      weapon,
      x: origin.x + nx * 0.55,
      y: origin.y + 0.65,
      z: origin.z + nz * 0.55,
      vx: nx * THROW_WEAPON.speed,
      vz: nz * THROW_WEAPON.speed,
      spin: 0,
      phase: 'flying',
      traveled: 0,
      ttl: THROW_WEAPON.groundLifetime,
      mag: ammo.mag,
      reserve: ammo.reserve,
    };
    this.items.push(item);
    return item;
  }

  step(
    dt: number,
    targets: readonly ThrowTarget[],
    rayBlocked: (ax: number, az: number, bx: number, bz: number, y: number) => number | null,
    splashRadius = 0,
  ): ThrowStepHit[] {
    const hits: ThrowStepHit[] = [];

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      if (item.phase === 'ground') {
        item.ttl -= dt;
        if (item.ttl <= 0) this.items.splice(i, 1);
        continue;
      }

      const dx = item.vx * dt;
      const dz = item.vz * dt;
      const stepDist = Math.hypot(dx, dz);
      const nx = item.x + dx;
      const nz = item.z + dz;
      item.spin += dt * 18;

      const blockedT = rayBlocked(item.x, item.z, nx, nz, item.y);
      if (blockedT !== null) {
        const hitX = item.x + dx * Math.max(0, blockedT - 0.08);
        const hitZ = item.z + dz * Math.max(0, blockedT - 0.08);
        item.x = hitX;
        item.z = hitZ;
        item.y = Math.max(0.18, item.y - 0.45);
        item.vx = 0;
        item.vz = 0;
        item.phase = 'ground';
        continue;
      }

      // Buscar primer NPC de pie impactado.
      let primary: ThrowTarget | null = null;
      let bestDist = Infinity;
      for (const t of targets) {
        if (t.down) continue;
        const d = Math.hypot(t.x - nx, t.z - nz);
        if (d <= THROW_WEAPON.hitRadius && d < bestDist) {
          bestDist = d;
          primary = t;
        }
      }

      if (primary) {
        const speed = Math.hypot(item.vx, item.vz) || 1;
        const dirX = item.vx / speed;
        const dirZ = item.vz / speed;
        const hitTargets = [primary.id];
        if (splashRadius > 0) {
          for (const t of targets) {
            if (t.id === primary.id || t.down) continue;
            if (Math.hypot(t.x - primary.x, t.z - primary.z) <= splashRadius) {
              hitTargets.push(t.id);
            }
          }
        }
        hits.push({
          weaponId: item.weapon,
          x: primary.x,
          z: primary.z,
          dirX,
          dirZ,
          targets: hitTargets,
        });
        // El arma rebota suavemente hacia atrás y queda en el suelo lista para recoger.
        item.x = primary.x - dirX * 0.45;
        item.z = primary.z - dirZ * 0.45;
        item.y = 0.2;
        item.vx = 0;
        item.vz = 0;
        item.phase = 'ground';
        continue;
      }

      item.x = nx;
      item.z = nz;
      item.traveled += stepDist;
      if (item.traveled >= THROW_WEAPON.range) {
        item.y = 0.2;
        item.vx = 0;
        item.vz = 0;
        item.phase = 'ground';
      }
    }

    return hits;
  }

  /** Recoge el arma tirada en el suelo más cercana al jugador si está dentro del radio. */
  tryPickup(player: { x: number; z: number }): ThrownWeapon | null {
    let bestIdx = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i]!;
      if (item.phase !== 'ground') continue;
      const d = Math.hypot(item.x - player.x, item.z - player.z);
      if (d <= THROW_WEAPON.pickupRadius && d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const [picked] = this.items.splice(bestIdx, 1);
    return picked ?? null;
  }

  clear(): void {
    this.items.length = 0;
  }
}
