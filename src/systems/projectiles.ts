import { WEAPON_ORDER, type WeaponDef, type WeaponId } from '../data/weapons';

/**
 * Proyectiles de las armas de fuego (H6): avanzan en línea recta a paso fijo, chocan con peatones
 * y autos por distancia y con el mundo mediante un rayo inyectado (`blocked`). Lógica pura.
 */

export interface Projectile {
  active: boolean;
  weapon: WeaponId;
  /** Quién disparó el proyectil (el jugador o un NPC armado). */
  owner: 'player' | 'npc';
  /** Identificador del tirador (p. ej. `player`, `cop-0`, `ped-3`). */
  actor?: string;
  x: number;
  y: number;
  z: number;
  /** Dirección horizontal normalizada. */
  dx: number;
  dz: number;
  /** Distancia recorrida y alcance total (m). */
  traveled: number;
  range: number;
  /** Orden de disparo (para reciclar el más viejo). */
  seq: number;
}

export interface ProjectileHit {
  weapon: WeaponId;
  owner?: 'player' | 'npc';
  actor?: string;
  /** Punto del impacto o estallido. */
  x: number;
  z: number;
  /** Dirección del proyectil. */
  dirX: number;
  dirZ: number;
  /** Peatones afectados. */
  targets: string[];
  /** Autos afectados. */
  vehicles: string[];
  /** Si impactó al jugador (solo proyectiles de NPCs). */
  hitPlayer?: boolean;
}

export interface ProjectileVehicle {
  id: string;
  x: number;
  z: number;
  halfLength: number;
  halfWidth: number;
  /** Rumbo (atan2 del frente en x, z). */
  yaw: number;
}

export interface ProjectileWorld {
  peds: readonly { id: string; x: number; z: number }[];
  vehicles: readonly ProjectileVehicle[];
  /** Posición del jugador a pie (para proyectiles disparados por NPCs). */
  player?: { x: number; z: number } | null;
  /** Fracción 0..1 del tramo a→b (a la altura `y`) donde choca con el mundo, o `null`. */
  blocked(ax: number, az: number, bx: number, bz: number, y: number): number | null;
}

/** Resultado compartido de un paso sin impactos. */
const NO_HITS: readonly ProjectileHit[] = Object.freeze([]);

/** Radio de un peatón para el choque (m). */
const PED_RADIUS = 0.35;

export class ProjectilePool {
  private readonly pool: Projectile[] = [];
  private readonly specs = new Map<Projectile, WeaponDef>();
  private seq = 0;

  constructor(capacity = 32) {
    const def = WEAPON_ORDER[0]!;
    for (let i = 0; i < capacity; i++) {
      this.pool.push({ active: false, weapon: def, owner: 'player', x: 0, y: 0, z: 0, dx: 0, dz: 1, traveled: 0, range: 1, seq: 0 });
    }
  }

  get items(): readonly Projectile[] {
    return this.pool;
  }

  activeCount(): number {
    let n = 0;
    for (const p of this.pool) if (p.active) n++;
    return n;
  }

  /** Dispara desde (x, y, z) en la dirección (dirX, dirZ); si el pool está lleno recicla el más viejo. */
  fire(
    weapon: WeaponDef,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    owner: 'player' | 'npc' = 'player',
    actor?: string,
  ): void {
    let p = this.pool.find((o) => !o.active);
    if (!p) p = this.pool.reduce((a, b) => (b.seq < a.seq ? b : a));
    const len = Math.hypot(dirX, dirZ) || 1;
    p.active = true;
    p.weapon = weapon.id;
    p.owner = owner;
    p.actor = actor;
    p.x = x;
    p.y = y;
    p.z = z;
    p.dx = dirX / len;
    p.dz = dirZ / len;
    p.traveled = 0;
    p.range = weapon.range;
    p.seq = ++this.seq;
    this.specs.set(p, weapon);
  }

  /** Avanza todos los proyectiles; devuelve los impactos de este paso (no modificar el resultado). */
  step(dt: number, world: ProjectileWorld): readonly ProjectileHit[] {
    // Sin proyectiles en vuelo no se crea nada ni se consulta el mundo (cada paso a 60 Hz).
    if (this.activeCount() === 0) return NO_HITS;
    const hits: ProjectileHit[] = [];
    for (const p of this.pool) {
      if (!p.active) continue;
      const w = this.specs.get(p)!;
      const len = Math.min(w.speed * dt, w.range - p.traveled);
      const bx = p.x + p.dx * len;
      const bz = p.z + p.dz * len;

      // Lo primero que toca a lo largo del tramo (en metros desde el inicio).
      const wall = world.blocked(p.x, p.z, bx, bz, p.y);
      const wallD = wall === null ? Infinity : Math.max(0, wall) * len;
      let best = wallD;
      let ped: string | null = null;
      let car: string | null = null;
      let hitPlayer = false;
      if (p.owner === 'npc') {
        if (world.player) {
          const d = circleEntry(p.x, p.z, p.dx, p.dz, len, world.player.x, world.player.z, PED_RADIUS + w.projectileRadius);
          if (d !== null && d < best) {
            best = d;
            hitPlayer = true;
          }
        }
      } else {
        for (const o of world.peds) {
          if (o.id === p.actor) continue;
          const d = circleEntry(p.x, p.z, p.dx, p.dz, len, o.x, o.z, PED_RADIUS + w.projectileRadius);
          if (d !== null && d < best) {
            best = d;
            ped = o.id;
            car = null;
          }
        }
      }
      for (const v of world.vehicles) {
        const d = rectEntry(p.x, p.z, p.dx, p.dz, len, v, w.projectileRadius);
        if (d !== null && d < best) {
          best = d;
          car = v.id;
          ped = null;
          hitPlayer = false;
        }
      }

      if (best === Infinity) {
        p.x = bx;
        p.z = bz;
        p.traveled += len;
        if (p.traveled >= w.range - 1e-6) {
          p.active = false;
          // Al final del alcance solo estalla lo que estalla en área.
          if (w.burstRadius > 0) hits.push(this.burst(w, p, world, null, null, false));
        }
        continue;
      }

      p.x += p.dx * best;
      p.z += p.dz * best;
      p.traveled += best;
      p.active = false;
      hits.push(this.burst(w, p, world, ped, car, hitPlayer));
    }
    return hits;
  }

  private burst(
    w: WeaponDef,
    p: Projectile,
    world: ProjectileWorld,
    ped: string | null,
    car: string | null,
    hitPlayer: boolean,
  ): ProjectileHit {
    const hit: ProjectileHit = {
      weapon: w.id,
      owner: p.owner,
      ...(p.actor ? { actor: p.actor } : {}),
      x: p.x,
      z: p.z,
      dirX: p.dx,
      dirZ: p.dz,
      targets: ped ? [ped] : [],
      vehicles: car ? [car] : [],
      ...(hitPlayer ? { hitPlayer: true } : {}),
    };
    if (w.burstRadius <= 0) return hit;
    for (const o of world.peds) {
      if (o.id !== ped && Math.hypot(o.x - p.x, o.z - p.z) <= w.burstRadius) hit.targets.push(o.id);
    }
    for (const v of world.vehicles) {
      if (v.id !== car && rectDistance(p.x, p.z, v) <= w.burstRadius) hit.vehicles.push(v.id);
    }
    return hit;
  }
}

/** Distancia a lo largo del rayo (0..len) donde entra en el círculo, o `null`. */
function circleEntry(ax: number, az: number, dx: number, dz: number, len: number, cx: number, cz: number, r: number): number | null {
  const fx = ax - cx;
  const fz = az - cz;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  const b = fx * dx + fz * dz;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= len ? t : null;
}

/** Coordenadas locales del punto respecto del auto: (adelante, derecha). */
function toLocal(x: number, z: number, v: ProjectileVehicle): { f: number; r: number } {
  const ox = x - v.x;
  const oz = z - v.z;
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  return { f: ox * s + oz * c, r: ox * c - oz * s };
}

/** Distancia a lo largo del rayo donde entra en el rectángulo del auto (agrandado por `pad`), o `null`. */
function rectEntry(ax: number, az: number, dx: number, dz: number, len: number, v: ProjectileVehicle, pad: number): number | null {
  const a = toLocal(ax, az, v);
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  const df = dx * s + dz * c;
  const dr = dx * c - dz * s;
  let t0 = 0;
  let t1 = len;
  for (const [o, d, h] of [
    [a.f, df, v.halfLength + pad],
    [a.r, dr, v.halfWidth + pad],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > h) return null;
      continue;
    }
    let ta = (-h - o) / d;
    let tb = (h - o) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Distancia del punto al rectángulo del auto (0 si está dentro). */
function rectDistance(x: number, z: number, v: ProjectileVehicle): number {
  const l = toLocal(x, z, v);
  const ef = Math.max(0, Math.abs(l.f) - v.halfLength);
  const er = Math.max(0, Math.abs(l.r) - v.halfWidth);
  return Math.hypot(ef, er);
}
