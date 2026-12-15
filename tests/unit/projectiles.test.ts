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
  it('la burbuja avanza en línea recta y se apaga al llegar al alcance sin estallar', () => {
    const pool = new ProjectilePool();
    const b = WEAPONS.bubble;
    pool.fire(b, 0, 0.8, 0, 0, 1);
    runFor(pool, 0.3, world());
    const p = pool.items.find((x) => x.active)!;
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.z).toBeCloseTo(b.speed * 0.3, 1);
    const hits = runFor(pool, b.range / b.speed, world());
    expect(pool.activeCount()).toBe(0);
    expect(hits).toEqual([]);
  });

  it('el confeti estalla al final del alcance', () => {
    const pool = new ProjectilePool();
    const c = WEAPONS.confetti;
    pool.fire(c, 0, 0.8, 0, 1, 0);
    const hits = runFor(pool, c.range / c.speed + 0.1, world());
    expect(hits).toHaveLength(1);
    expect(hits[0]!.x).toBeCloseTo(c.range, 1);
    expect(hits[0]!.targets).toEqual([]);
    expect(pool.activeCount()).toBe(0);
  });

  it('la burbuja toca solo al primer peatón en su camino', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.bubble, 0, 0.8, 0, 0, 1);
    const w = world({ peds: [{ id: 'b', x: 0, z: 5 }, { id: 'a', x: 0.2, z: 3 }] });
    const hits = runFor(pool, 1, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toEqual(['a']);
    expect(hits[0]!.weapon).toBe('bubble');
    expect(hits[0]!.dirZ).toBeCloseTo(1, 5);
  });

  it('el confeti estalla en área al tocar a un peatón', () => {
    const pool = new ProjectilePool();
    const c = WEAPONS.confetti;
    pool.fire(c, 0, 0.8, 0, 1, 0);
    const w = world({
      peds: [
        { id: 'blanco', x: 6, z: 0 },
        { id: 'vecino', x: 6.4, z: 1.2 },
        { id: 'lejos', x: 6, z: 2.5 + c.burstRadius },
      ],
    });
    const hits = runFor(pool, 1, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets.sort()).toEqual(['blanco', 'vecino']);
  });

  it('choca con un auto (rectángulo rotado)', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.bubble, 0, 0.8, 0, 0, 1);
    // Auto girado 90°: largo a lo ancho del camino de la burbuja.
    const w = world({ vehicles: [{ id: 'car', x: 0.8, z: 4, halfLength: 1.2, halfWidth: 0.6, yaw: Math.PI / 2 }] });
    const hits = runFor(pool, 1, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.vehicles).toEqual(['car']);
    expect(hits[0]!.z).toBeLessThan(4);
    expect(hits[0]!.z).toBeGreaterThan(3);
  });

  it('pegado a una pared estalla en el origen y no la atraviesa', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.bubble, 0, 0.8, 0, 0, 1);
    const w = world({ blocked: () => 0, peds: [{ id: 'detras', x: 0, z: 0.1 }] });
    const hits = runFor(pool, 0.5, w);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.z).toBeCloseTo(0, 5);
    expect(hits[0]!.targets).toEqual([]);
    expect(pool.activeCount()).toBe(0);
  });

  it('una pared en medio frena antes del peatón', () => {
    const pool = new ProjectilePool();
    pool.fire(WEAPONS.bubble, 0, 0.8, 0, 0, 1);
    // Pared en z = 2.
    const blocked = (_ax: number, az: number, _bx: number, bz: number) =>
      az < 2 && bz >= 2 ? (2 - az) / (bz - az) : null;
    const hits = runFor(pool, 1, world({ blocked, peds: [{ id: 'a', x: 0, z: 3 }] }));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toEqual([]);
    expect(hits[0]!.z).toBeCloseTo(2, 3);
  });

  it('el pool reutiliza los proyectiles más viejos', () => {
    const pool = new ProjectilePool(32);
    for (let i = 0; i < 40; i++) pool.fire(WEAPONS.bubble, 0, 0.8, i, 1, 0);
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
});
