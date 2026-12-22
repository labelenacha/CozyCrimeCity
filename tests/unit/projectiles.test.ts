import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../../src/data/weapons';
import { ProjectilePool, type ProjectileHit, type ProjectileWorld } from '../../src/systems/projectiles';

const DT = 1 / 60;

function world(over: Partial<ProjectileWorld> = {}): ProjectileWorld {
  return { peds: [], vehicles: [], blocked: () => null, ...over };
}

function runFor(pool: ProjectilePool, seconds: number, w: ProjectileWorld): ProjectileHit[] {
  const hits: ProjectileHit[] = [];
  for (let t = 0; t < Math.round(seconds * 60); t++) hits.push(...pool.step(DT, w));
  return hits;
}

describe('ProjectilePool', () => {
  it('la bala del AK-47 avanza en línea recta y se apaga al llegar al alcance', () => {
    const pool = new ProjectilePool();
    const w = WEAPONS.ak47;
    pool.fire(w, 0, 0.62, 0, 0, 1);
    runFor(pool, 0.2, world());
    const p = pool.items.find((x) => x.active)!;
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.z).toBeCloseTo(w.speed * 0.2, 1);
    const hits = runFor(pool, w.range / w.speed, world());
    expect(pool.activeCount()).toBe(0);
    expect(hits).toEqual([]);
  });

  it('una bala impacta solo al primer peatón en su camino', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.ak47, 0, 0.62, 0, 0, 1);
    const w = world({ peds: [{ id: 'b', x: 0, z: 7 }, { id: 'a', x: 0.2, z: 4 }] });
    const hits = runFor(pool, 0.5, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toEqual(['a']);
    expect(hits[0]!.weapon).toBe('ak47');
    expect(hits[0]!.dirZ).toBeCloseTo(1, 5);
  });

  it('choca con un auto (rectángulo rotado)', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.ak47, 0, 0.62, 0, 0, 1);
    const w = world({ vehicles: [{ id: 'car', x: 0.8, z: 6, halfLength: 1.2, halfWidth: 0.6, yaw: Math.PI / 2 }] });
    const hits = runFor(pool, 0.5, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.vehicles).toEqual(['car']);
    expect(hits[0]!.z).toBeLessThan(6);
    expect(hits[0]!.z).toBeGreaterThan(5);
  });

  it('pegado a una pared impacta en el origen y no la atraviesa', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.ak47, 0, 0.62, 0, 0, 1);
    const w = world({ blocked: () => 0, peds: [{ id: 'detras', x: 0, z: 0.1 }] });
    const hits = runFor(pool, 0.2, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.z).toBeCloseTo(0, 5);
    expect(hits[0]!.targets).toEqual([]);
    expect(pool.activeCount()).toBe(0);
  });

  it('una pared en medio frena antes del peatón', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.ak47, 0, 0.62, 0, 0, 1);
    const blocked = (_ax: number, az: number, _bx: number, bz: number) =>
      az < 2 && bz >= 2 ? (2 - az) / (bz - az) : null;
    const hits = runFor(pool, 0.5, world({ blocked, peds: [{ id: 'a', x: 0, z: 4 }] }));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toEqual([]);
    expect(hits[0]!.z).toBeCloseTo(2, 3);
  });

  it('el pool reutiliza los proyectiles más viejos', () => {
    const pool = new ProjectilePool(32);
    for (let i = 0; i < 40; i++) pool.fire(WEAPONS.ak47, 0, 0.62, i, 1, 0);
    expect(pool.activeCount()).toBe(32);
    expect(pool.items.filter((p) => p.active).some((p) => p.z === 0)).toBe(false);
    expect(pool.items.filter((p) => p.active).some((p) => p.z === 39)).toBe(true);
  });

  it('sin proyectiles activos no crea objetos ni consulta el mundo', () => {
    const pool = new ProjectilePool();
    let rays = 0;
    const w = world({ blocked: () => (rays++, null) });
    const a = pool.step(DT, w);
    const b = pool.step(DT, w);
    expect(a).toHaveLength(0);
    expect(b).toBe(a);
    expect(rays).toBe(0);
  });

  it('el cohete de la bazuca estalla en área y alcanza a varios peatones y autos cercanos', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.bazooka, 0, 0.68, 0, 0, 1);
    const w = world({
      peds: [
        { id: 'directo', x: 0, z: 5 },
        { id: 'cerca', x: 2.2, z: 5.5 },
        { id: 'lejos', x: 6, z: 5 },
      ],
      vehicles: [{ id: 'car', x: -2.0, z: 5.2, halfLength: 1.2, halfWidth: 0.6, yaw: 0 }],
    });
    const hits = runFor(pool, 0.5, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.weapon).toBe('bazooka');
    expect(hits[0]!.targets).toEqual(['directo', 'cerca']);
    expect(hits[0]!.vehicles).toEqual(['car']);
  });
});
