import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { TRAFFIC } from '../../src/data/npcs';
import { BARRIO_1_VEHICLES, VEHICLES } from '../../src/data/vehicles';
import { POLICE } from '../../src/data/wanted';
import { TrafficSystem, type Obstacle } from '../../src/systems/traffic';
import { LaneNetwork, movementKey, sampleMovement } from '../../src/world/city/lanes';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';

const grid = parseMap(BARRIO_1);
const net = new LaneNetwork(grid, buildNavGraph(grid));
const SIZE = { halfLength: 1.43, halfWidth: 0.78 };
const DT = 1 / 60;

function fill(sys: TrafficSystem, n: number, seed = 3): void {
  const rng = mulberry32(seed);
  const straights = net.all().filter((m) => !m.junction);
  let i = 0;
  let guard = 0;
  while (sys.cars.size < n && guard++ < 1000) {
    const m = straights[Math.floor(rng() * straights.length)]!;
    if (sys.canSpawnAt(m, m.length / 2, [])) sys.spawn(`car-${i++}`, m, m.length / 2, SIZE);
  }
}

describe('TrafficSystem', () => {
  it('10 autos circulan 3 minutos sin chocar entre sí ni trabarse', () => {
    const sys = new TrafficSystem(net, mulberry32(11));
    fill(sys, 10);
    expect(sys.cars.size).toBe(10);
    const odo = new Map<string, number>();
    const lastMoved = new Map<string, number>();
    const steps = 180 * 60;
    for (let t = 0; t < steps; t++) {
      sys.step(DT, []);
      for (const car of sys.cars.values()) {
        odo.set(car.id, (odo.get(car.id) ?? 0) + car.speed * DT);
        if (car.speed > 0.5) lastMoved.set(car.id, t);
      }
      if (t % 30 === 0) {
        const poses = [...sys.cars.values()].map((c) => sys.pose(c));
        for (let a = 0; a < poses.length; a++) {
          for (let b = a + 1; b < poses.length; b++) {
            const d = Math.hypot(poses[a]!.x - poses[b]!.x, poses[a]!.z - poses[b]!.z);
            expect(d).toBeGreaterThan(1.2);
          }
        }
      }
    }
    for (const car of sys.cars.values()) {
      expect(odo.get(car.id)!).toBeGreaterThan(150);
      // Nadie quedó detenido los últimos 20 s.
      expect(steps - lastMoved.get(car.id)!).toBeLessThan(20 * 60);
    }
  });

  it('con los autos estacionados del barrio en los carriles, nadie queda atascado', () => {
    const parked: Obstacle[] = BARRIO_1_VEHICLES.flatMap((def) => {
      const hl = VEHICLES[def.kind].length / 2;
      return [-0.75, 0, 0.75].map((k) => ({
        id: def.id,
        x: def.x + Math.sin(def.yaw) * hl * k,
        z: def.z + Math.cos(def.yaw) * hl * k,
        r: VEHICLES[def.kind].width * 0.4,
        static: true,
        ai: false,
      }));
    });
    const sys = new TrafficSystem(net, mulberry32(21));
    const rng = mulberry32(4);
    const straights = net.all().filter((m) => !m.junction);
    for (let i = 0, g = 0; sys.cars.size < 10 && g < 2000; g++) {
      const m = straights[Math.floor(rng() * straights.length)]!;
      if (sys.canSpawnAt(m, m.length / 2, parked)) sys.spawn(`car-${i++}`, m, m.length / 2, SIZE);
    }
    expect(sys.cars.size).toBe(10);
    const lastMoved = new Map<string, number>();
    const steps = 180 * 60;
    for (let t = 0; t < steps; t++) {
      sys.step(DT, parked);
      for (const car of sys.cars.values()) if (car.speed > 0.5) lastMoved.set(car.id, t);
    }
    for (const car of sys.cars.values()) expect(steps - (lastMoved.get(car.id) ?? 0), car.id).toBeLessThan(20 * 60);
  });

  it('un cruce lo ocupa un solo auto a la vez', () => {
    const sys = new TrafficSystem(net, mulberry32(5));
    fill(sys, 10, 9);
    for (let t = 0; t < 60 * 60; t++) {
      sys.step(DT, []);
      const inJunction = new Map<string, string>();
      for (const car of sys.cars.values()) {
        const m = car.route[0]!;
        if (!m.junction) continue;
        const other = inJunction.get(m.cell);
        expect(other, `${car.id} y ${other} en ${m.cell}`).toBeUndefined();
        inJunction.set(m.cell, car.id);
      }
    }
  });

  it('frena ante un peatón en el carril y sigue cuando se va', () => {
    const sys = new TrafficSystem(net, mulberry32(1));
    const m = net.get(movementKey(2, 4, 'W', 'E'))!;
    const car = sys.spawn('a', m, 1, SIZE);
    const p = sampleMovement(net.get(movementKey(3, 4, 'W', 'E'))!, 3);
    const ped: Obstacle = { id: 'ped', x: p.x, z: p.z, r: 0.35, static: false, ai: false };
    for (let t = 0; t < 8 * 60; t++) sys.step(DT, [ped]);
    expect(car.speed).toBeLessThan(0.05);
    const pose = sys.pose(car);
    const gap = Math.hypot(pose.x - p.x, pose.z - p.z) - SIZE.halfLength - 0.35;
    expect(gap).toBeGreaterThan(0.2);
    expect(gap).toBeLessThan(1.6);
    for (let t = 0; t < 2 * 60; t++) sys.step(DT, []);
    expect(car.speed).toBeGreaterThan(1);
  });

  it('adelanta por el otro carril a un auto estacionado', () => {
    const sys = new TrafficSystem(net, mulberry32(1));
    const m = net.get(movementKey(2, 4, 'W', 'E'))!;
    const car = sys.spawn('a', m, 1, SIZE);
    const p = sampleMovement(net.get(movementKey(3, 4, 'W', 'E'))!, 3);
    const parked: Obstacle[] = [-1, 0, 1].map((k) => ({
      id: 'parked',
      x: p.x + k * 1.1,
      z: p.z,
      r: 0.6,
      static: true,
      ai: false,
    }));
    let maxLateral = 0;
    for (let t = 0; t < 15 * 60; t++) {
      sys.step(DT, parked);
      maxLateral = Math.max(maxLateral, car.lateral);
    }
    expect(maxLateral).toBeGreaterThan(2);
    // Lo pasó y volvió a su carril.
    expect(car.lateral).toBeCloseTo(0, 2);
    expect(car.route[0]!.col === 3 && car.route[0]!.row === 4).toBe(false);
  });

  it('no aparece encima de otro auto ni en un cruce', () => {
    const sys = new TrafficSystem(net, mulberry32(1));
    const m = net.get(movementKey(2, 4, 'W', 'E'))!;
    sys.spawn('a', m, 3, SIZE);
    expect(sys.canSpawnAt(m, 3, [])).toBe(false);
    expect(sys.canSpawnAt(net.get(movementKey(1, 4, 'W', 'E'))!, 3, [])).toBe(false);
    expect(TRAFFIC.cruiseSpeed).toBeGreaterThan(TRAFFIC.turnSpeed);
  });

  it('startle frena el auto y luego retoma la marcha', () => {
    const sys = new TrafficSystem(net, mulberry32(1));
    fill(sys, 1);
    const car = [...sys.cars.values()][0]!;
    for (let t = 0; t < 3 * 60; t++) sys.step(DT, []);
    expect(car.speed).toBeGreaterThan(1);
    sys.startle(car.id, 1.2);
    for (let t = 0; t < 1.1 * 60; t++) sys.step(DT, []);
    expect(car.speed).toBeLessThan(0.05);
    for (let t = 0; t < 2 * 60; t++) sys.step(DT, []);
    expect(car.speed).toBeGreaterThan(1);
  });
});

describe('patrulla (H7)', () => {
  it('con un objetivo de persecución llega cerca de él por los carriles', () => {
    const straights = net.all().filter((m) => !m.junction);
    // Objetivos en distintas calles del barrio; la patrulla arranca siempre en la misma.
    const start = straights[0]!;
    const targets = [straights[7]!, straights[15]!, straights[straights.length - 1]!].map((m) => sampleMovement(m, m.length / 2));
    for (const t of targets) {
      const sys = new TrafficSystem(net, mulberry32(5));
      sys.spawn('police', start, start.length / 2, SIZE, 8);
      sys.setChase('police', { x: t.x, z: t.z });
      let best = Infinity;
      for (let i = 0; i < 40 * 60; i++) {
        sys.step(DT, []);
        const p = sys.pose(sys.cars.get('police')!);
        best = Math.min(best, Math.hypot(p.x - t.x, p.z - t.z));
      }
      expect(best).toBeLessThanOrEqual(TRAFFIC.chaseHold);
    }
  });

  it('entra en la calle del objetivo aunque su auto quieto la tape, y se queda pegado a él', () => {
    // El gatito maneja un auto quieto en la calle de la fila 4: cuenta como obstáculo estático y "tapa" el
    // carril. La patrulla baja por la columna 1 y en el cruce tiene que doblar hacia él, no evitar la calle.
    const target = { x: -6.1, z: 4.1 };
    const parked: Obstacle[] = [-1.07, 0, 1.07].map((k) => ({ id: 'cat-car', x: target.x + k, z: target.z, r: 0.6, static: true, ai: false }));
    for (const key of [movementKey(1, 3, 'N', 'S'), movementKey(1, 5, 'S', 'N'), movementKey(1, 6, 'S', 'N'), movementKey(5, 7, 'E', 'W')]) {
      const start = net.get(key)!;
      const sys = new TrafficSystem(net, mulberry32(5));
      sys.spawn('police', start, start.length / 2, SIZE, 8);
      sys.setChase('police', target);
      let run = 0;
      let longest = 0;
      for (let i = 0; i < 40 * 60; i++) {
        sys.step(DT, parked);
        const p = sys.pose(sys.cars.get('police')!);
        run = Math.hypot(p.x - target.x, p.z - target.z) <= POLICE.carCatchRadius ? run + DT : 0;
        longest = Math.max(longest, run);
      }
      // Pegado el tiempo suficiente para encerrarlo (POLICE.carCatchTime = 1,5 s seguidos), no solo de pasada.
      expect(longest, key).toBeGreaterThan(1.5);
    }
  });

  it('setChase(null) vuelve a sortear y conserva el crucero dado', () => {
    const sys = new TrafficSystem(net, mulberry32(5));
    const m = net.all().filter((o) => !o.junction)[0]!;
    sys.spawn('p', m, m.length / 2, SIZE);
    sys.setChase('p', { x: 0, z: 0 }, 9);
    expect(sys.cars.get('p')!.cruise).toBe(9);
    sys.setChase('p', null);
    expect(sys.cars.get('p')!.chase).toBeNull();
    for (let i = 0; i < 600; i++) sys.step(DT, []);
    expect(sys.cars.get('p')!.speed).toBeGreaterThan(1);
  });
});
