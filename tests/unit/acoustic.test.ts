import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { PedestrianSystem } from '../../src/systems/pedestrians';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph, benchesFromLayout } from '../../src/world/city/walk';

describe('acoustic baiting & executions in PedestrianSystem', () => {
  function makePeds() {
    const grid = parseMap(BARRIO_1);
    const layout = layoutCity(grid);
    const nav = buildNavGraph(grid);
    const walk = new WalkGraph(grid, nav);
    return new PedestrianSystem(walk, benchesFromLayout(layout, walk), mulberry32(42));
  }

  it('el cebo acústico atrae a policías cercanos hacia el origen del disparo', () => {
    const peds = makePeds();
    const cop = peds.spawnOfficer(0, 0);
    const farCop = peds.spawnOfficer(40, 40);
    const alerted = peds.investigateSound(cop.x + 3, cop.z + 2, 16);
    expect(alerted).toBeGreaterThanOrEqual(1);
    expect(cop.plan).toBe('chase');
    expect(cop.chase).toEqual({ x: cop.x + 3, z: cop.z + 2 });
    expect(farCop.plan).not.toBe('chase');
  });

  it('permite derribar con arma lanzada y rematar con ejecución en el suelo', () => {
    const peds = makePeds();
    peds.spawnAround(0, 0, 1, 0, 20);
    const target = peds.peds[0]!;
    const emitted: string[] = [];
    const ctx = { time: 1, emit: (inc: { type: string }) => emitted.push(inc.type) };

    const knocked = peds.knockdownFromThrow(target.id, target.x - 2, target.z, ctx);
    expect(knocked).toBe(true);
    expect(target.reaction).toBe('knocked');

    const found = peds.findExecutable(target.x + 0.5, target.z, 1.8);
    expect(found?.id).toBe(target.id);

    const executed = peds.execute(target.id, target.x + 0.5, target.z, ctx);
    expect(executed).toBe(true);
    expect(target.hp).toBe(0);
    expect(emitted).toContain('npc_executed');
  });

  it('golpe letal (máscara Tony) derriba de un solo golpe', () => {
    const peds = makePeds();
    peds.spawnAround(0, 0, 1, 0, 20);
    const target = peds.peds[0]!;
    const ctx = { time: 2, emit: () => {} };
    const outcome = peds.hit(target.id, target.x - 1, target.z, 1, ctx, true);
    expect(outcome).toBe('knocked');
  });
});
