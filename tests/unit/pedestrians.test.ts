import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { PERSONALITIES } from '../../src/data/npcs';
import type { Incident } from '../../src/systems/incidents';
import { PedestrianSystem, type PedContext, type Pedestrian } from '../../src/systems/pedestrians';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph, benchesFromLayout } from '../../src/world/city/walk';

const grid = parseMap(BARRIO_1);
const layout = layoutCity(grid);
const walk = new WalkGraph(grid, buildNavGraph(grid));
const benches = benchesFromLayout(layout, walk);
const DT = 1 / 60;

function ctx(over: Partial<PedContext> = {}, events: Incident[] = []): PedContext {
  return {
    time: 0,
    player: { x: 0, z: 0, onFoot: true, speed: 0 },
    vehicles: [],
    canCross: () => true,
    emit: (i) => events.push(i),
    ...over,
  };
}

function solo(seed = 1): { sys: PedestrianSystem; ped: Pedestrian } {
  const sys = new PedestrianSystem(walk, benches, mulberry32(seed));
  sys.spawnAround(0, 0, 1, 0, 100);
  return { sys, ped: sys.peds[0]! };
}

describe('WalkGraph', () => {
  it('casas y juegos no son caminables, y todas las veredas están conectadas', () => {
    const ids = walk.walkableIds();
    expect(ids.some((id) => walk.nodes.get(id)!.lot === 'house')).toBe(false);
    const start = ids[0]!;
    for (const id of ids) expect(walk.path(start, id), id).not.toBeNull();
    expect(benches.length).toBeGreaterThan(3);
  });
});

describe('PedestrianSystem', () => {
  it('32 peatones pasean 2 minutos por la ciudad sin salirse del mapa ni quedar congelados', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(4));
    expect(sys.spawnAround(0, 0, 32, 0, 60)).toBe(32);
    const start = sys.peds.map((p) => ({ x: p.x, z: p.z }));
    const moved = new Set<string>();
    const sat = new Set<string>();
    for (let t = 0; t < 120 * 60; t++) {
      sys.step(DT, ctx());
      for (const p of sys.peds) {
        if (p.activity === 'sit') sat.add(p.id);
        expect(Math.abs(p.x)).toBeLessThan(26);
        expect(Math.abs(p.z)).toBeLessThan(26);
      }
      // Nunca dos peatones en la misma banca.
      const seated = sys.peds.filter((p) => p.activity === 'sit').map((p) => p.bench);
      expect(new Set(seated).size).toBe(seated.length);
    }
    sys.peds.forEach((p, i) => {
      if (Math.hypot(p.x - start[i]!.x, p.z - start[i]!.z) > 3) moved.add(p.id);
    });
    expect(moved.size).toBeGreaterThan(20);
    expect(sat.size).toBeGreaterThan(0);
  });

  it('espera en la esquina mientras no se pueda cruzar', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(2));
    sys.spawnAround(0, 0, 12, 0, 60);
    let blocked = true;
    let waited = 0;
    let crossedWhileBlocked = 0;
    for (let t = 0; t < 60 * 60; t++) {
      sys.step(DT, ctx({ canCross: () => !blocked }));
      for (const p of sys.peds) {
        if (p.activity === 'wait') waited++;
        if (blocked && p.crossing && p.y === 0) crossedWhileBlocked++;
      }
      if (t === 30 * 60) blocked = false;
    }
    expect(waited).toBeGreaterThan(0);
    // Los que ya estaban cruzando cuando se bloqueó terminan; nadie nuevo baja a la calzada.
    expect(crossedWhileBlocked).toBeLessThan(60);
  });

  it('salta a un lado si un auto se le viene encima y avisa con un incidente', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x - 5, z: ped.z + 0.3, vx: 8, vz: 0, speed: 8, ai: false };
    const far = { x: ped.x, z: ped.z + 10, onFoot: true, speed: 0 };
    sys.step(DT, ctx({ vehicles: [car], player: far }, events));
    expect(ped.reaction).toBe('hop');
    expect(events.map((e) => e.type)).toContain('near_miss');
    const z0 = ped.z;
    for (let t = 0; t < 20; t++) sys.step(DT, ctx({ player: far }));
    // Se alejó de la línea del auto (z = z0 − 0,3).
    expect(Math.abs(ped.z - (z0 - 0.3))).toBeGreaterThan(0.6);
  });

  it('no se asusta del tráfico (que ya frena solo)', () => {
    const { sys, ped } = solo();
    const car = { id: 'car', x: ped.x - 5, z: ped.z, vx: 6, vz: 0, speed: 6, ai: true };
    sys.step(DT, ctx({ vehicles: [car], player: { x: ped.x, z: ped.z + 10, onFoot: true, speed: 0 } }));
    expect(ped.reaction).toBe('none');
  });

  it('ante un robo cercano: el tímido huye, el chismoso mira y el valiente sigue en lo suyo', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(8));
    sys.spawnAround(0, 0, 3, 0, 60);
    const [a, b, c] = sys.peds as [Pedestrian, Pedestrian, Pedestrian];
    Object.assign(a, { personality: PERSONALITIES.shy, x: 2, z: 0 });
    Object.assign(b, { personality: PERSONALITIES.gossip, x: 0, z: 2 });
    Object.assign(c, { personality: PERSONALITIES.brave, x: -2, z: 0 });
    sys.onIncident({ type: 'vehicle_stolen', x: 0, z: 0, time: 0 });
    expect(a.reaction).toBe('hop');
    expect(b.reaction).toBe('look');
    expect(c.reaction).toBe('none');
    for (let t = 0; t < 3 * 60; t++) sys.step(DT, ctx({ player: { x: 0, z: 12, onFoot: true, speed: 0 } }));
    expect(a.plan).toBe('flee');
  });

  it('saluda al gatito cuando pasa cerca (si es su estilo)', () => {
    const { sys, ped } = solo(3);
    Object.assign(ped, { personality: { ...PERSONALITIES.brave, greetChance: 1 } });
    sys.step(DT, ctx({ player: { x: ped.x, z: ped.z + 10, onFoot: true, speed: 0 } }));
    sys.step(DT, ctx({ player: { x: ped.x + 2, z: ped.z, onFoot: true, speed: 1 } }));
    expect(ped.reaction).toBe('greet');
    expect(sys.anim(ped)).toBe('wave');
  });

  it('el spawner llena un anillo alrededor del jugador y devuelve al pool a los lejanos', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(5));
    sys.spawnAround(-20, -20, 10, 14, 34);
    for (const p of sys.peds) {
      const d = Math.hypot(p.x + 20, p.z + 20);
      expect(d).toBeGreaterThanOrEqual(14);
      expect(d).toBeLessThanOrEqual(34);
    }
    const removed = sys.despawnFar(-20, -20, 20);
    expect(removed + sys.peds.length).toBe(10);
    for (const p of sys.peds) expect(Math.hypot(p.x + 20, p.z + 20)).toBeLessThanOrEqual(20);
  });
});
