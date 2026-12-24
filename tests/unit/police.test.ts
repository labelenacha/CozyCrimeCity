import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { POLICE } from '../../src/data/wanted';
import type { Incident } from '../../src/systems/incidents';
import { PedestrianSystem, type PedContext } from '../../src/systems/pedestrians';
import { PoliceSystem, type PoliceContext } from '../../src/systems/police';
import { TrafficSystem } from '../../src/systems/traffic';
import { LaneNetwork } from '../../src/world/city/lanes';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph, benchesFromLayout } from '../../src/world/city/walk';

const grid = parseMap(BARRIO_1);
const layout = layoutCity(grid);
const nav = buildNavGraph(grid);
const walk = new WalkGraph(grid, nav);
const net = new LaneNetwork(grid, nav);
const DT = 1 / 60;

function world(seed = 1) {
  const peds = new PedestrianSystem(walk, benchesFromLayout(layout, walk), mulberry32(seed));
  const traffic = new TrafficSystem(net, mulberry32(seed));
  const police = new PoliceSystem(peds, traffic);
  return { peds, traffic, police };
}

/** Un punto de vereda para el gatito. */
const SPOT = walk.nearest(-9, -3);

function pctx(over: Partial<PoliceContext> = {}): PoliceContext {
  return {
    time: 0,
    level: 1,
    seen: true,
    player: { x: SPOT.x, z: SPOT.z, onFoot: true, speed: 0 },
    spawnCar: () => null,
    ...over,
  };
}

function pedCtx(player: { x: number; z: number }, time: number, events: Incident[] = []): PedContext {
  return {
    time,
    player: { x: player.x, z: player.z, onFoot: true, speed: 0 },
    vehicles: [],
    canCross: () => true,
    emit: (i) => events.push(i),
  };
}

describe('PoliceSystem', () => {
  it('a nivel 1 llega un perrito policía que persigue al gatito y se acerca', () => {
    const { peds, police } = world();
    police.step(DT, pctx());
    const cops = police.officers();
    expect(cops).toHaveLength(1);
    const cop = cops[0]!;
    expect(cop.role).toBe('police');
    expect(cop.plan).toBe('chase');
    const d0 = Math.hypot(cop.x - SPOT.x, cop.z - SPOT.z);
    expect(d0).toBeGreaterThanOrEqual(13);
    // El gatito se va lejos para que no lo atrape durante la prueba.
    const far = { x: SPOT.x, z: SPOT.z };
    for (let i = 0; i < 360; i++) {
      police.step(DT, pctx({ time: i * DT, player: { ...far, onFoot: true, speed: 0 }, seen: true }));
      peds.step(DT, pedCtx(far, i * DT));
    }
    expect(Math.hypot(cop.x - SPOT.x, cop.z - SPOT.z)).toBeLessThan(d0 - 5);
  });

  it('si deja de verlo, va a la última posición vista', () => {
    const { peds, police } = world();
    police.step(DT, pctx());
    const cop = police.officers()[0]!;
    police.step(DT, pctx({ seen: false, player: { x: 100, z: 100, onFoot: true, speed: 0 } }));
    expect(cop.chase).toEqual({ x: SPOT.x, z: SPOT.z });
    expect(police.lastSeen).toEqual({ x: SPOT.x, z: SPOT.z });
    void peds;
  });

  it('un policía a menos de 0,9 m durante 0,5 s lo atrapa', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    cop.x = SPOT.x + 0.5;
    cop.z = SPOT.z;
    let caught = 0;
    for (let i = 0; i < 40; i++) {
      for (const e of police.step(DT, pctx({ time: i * DT }))) if (e.type === 'caught') caught++;
      cop.x = SPOT.x + 0.5;
      cop.z = SPOT.z;
    }
    expect(caught).toBe(1);
  });

  it('un policía mareado no atrapa', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    peds.hit(cop.id, SPOT.x - 1, SPOT.z, 1, { time: 0, emit: () => {} });
    expect(cop.reaction).toBe('dizzy');
    let caught = 0;
    for (let i = 0; i < 60; i++) {
      cop.x = SPOT.x + 0.5;
      cop.z = SPOT.z;
      for (const e of police.step(DT, pctx({ time: i * DT }))) if (e.type === 'caught') caught++;
    }
    expect(caught).toBe(0);
  });

  it('a nivel 0 dejan de perseguir y los lejanos se van', () => {
    const { peds, police } = world();
    police.step(DT, pctx({ level: 2 }));
    expect(police.officers()).toHaveLength(2);
    police.step(DT, pctx({ level: 0, time: 1 }));
    expect(police.officers().every((c) => c.plan !== 'chase')).toBe(true);
    peds.step(DT, pedCtx(SPOT, 1));
    // Llegaron lejos (≥ 14 m): se fueron.
    expect(police.officers()).toHaveLength(0);
  });

  it('un policía que hizo puff se repone recién a los 4 s', () => {
    const { peds, police } = world();
    police.step(DT, pctx());
    const cop = police.officers()[0]!;
    cop.reaction = 'poof';
    cop.reactTimer = 0.1;
    let t = 0;
    for (; t < 1; t += DT) {
      police.step(DT, pctx({ time: t }));
      peds.step(DT, pedCtx({ x: 100, z: 100 }, t));
    }
    expect(police.officers()).toHaveLength(0);
    for (; t < 4.6; t += DT) {
      police.step(DT, pctx({ time: t }));
      peds.step(DT, pedCtx({ x: 100, z: 100 }, t));
    }
    expect(police.officers()).toHaveLength(1);
  });

  it('los policías no son testigos civiles', () => {
    const { peds } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    const events: Incident[] = [];
    peds.onIncident({ type: 'npc_hit', x: cop.x + 1, z: cop.z, time: 0, target: 'otro' }, (e) => events.push(e));
    expect(cop.reaction).toBe('none');
    expect(events).toHaveLength(0);
  });

  it('clear() se lleva a todos aunque alguno esté volando', () => {
    const { peds, police } = world();
    police.step(DT, pctx({ level: 3 }));
    police.officers()[0]!.reaction = 'airborne';
    police.clear();
    peds.step(DT, pedCtx(SPOT, 0));
    expect(police.officers()).toHaveLength(0);
    expect(() => police.step(DT, pctx({ level: 0 }))).not.toThrow();
  });

  it('a nivel 3 pide una patrulla y le marca el objetivo', () => {
    const { traffic, police } = world();
    const m = net.all().find((o) => !o.junction)!;
    const spawnCar = () => {
      traffic.spawn('police-0', m, m.length / 2, { halfLength: 1.4, halfWidth: 0.8 });
      return 'police-0';
    };
    police.step(DT, pctx({ level: 3, spawnCar }));
    expect([...police.cars]).toEqual(['police-0']);
    expect(traffic.cars.get('police-0')!.chase).toEqual({ x: SPOT.x, z: SPOT.z });
    expect(traffic.cars.get('police-0')!.cruise).toBe(7);
  });

  it('la patrulla baja un perrito si el gatito anda a pie cerca', () => {
    const { traffic, police } = world();
    const m = net.all().find((o) => !o.junction)!;
    const pose = traffic.pose(traffic.spawn('police-0', m, m.length / 2, { halfLength: 1.4, halfWidth: 0.8 }));
    police.cars.add('police-0');
    police.step(DT, pctx({ level: 3, player: { x: pose.x + 3, z: pose.z, onFoot: true, speed: 0 } }));
    // Dos de la dotación + el que bajó de la patrulla.
    expect(police.officers().length).toBe(3);
    expect(traffic.cars.get('police-0')!.startled).toBe(POLICE.deployStop);
  });

  it('un policía a pie baja y detiene al gatito si está en un vehículo casi detenido (incluso en nivel 1)', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    cop.x = SPOT.x + 1.6;
    cop.z = SPOT.z;
    let caught = 0;
    for (let i = 0; i < 60; i++) {
      for (const e of police.step(DT, pctx({ time: i * DT, level: 1, player: { x: SPOT.x, z: SPOT.z, onFoot: false, speed: 0.5 } }))) {
        if (e.type === 'caught') caught++;
      }
      cop.x = SPOT.x + 1.6;
      cop.z = SPOT.z;
    }
    expect(caught).toBe(1);
  });

  it('un policía a pie no atrapa al gatito si va rápido en vehículo', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    cop.x = SPOT.x + 1.4;
    cop.z = SPOT.z;
    let caught = 0;
    for (let i = 0; i < 60; i++) {
      for (const e of police.step(DT, pctx({ time: i * DT, level: 1, player: { x: SPOT.x, z: SPOT.z, onFoot: false, speed: POLICE.carCatchSpeed + 1 } }))) {
        if (e.type === 'caught') caught++;
      }
      cop.x = SPOT.x + 1.4;
      cop.z = SPOT.z;
    }
    expect(caught).toBe(0);
  });

  it('los policías en persecución no se quedan pegados en una esquina con gente ni esperando un cruce', () => {
    const { peds, police } = world();
    // Encontramos una esquina con cruce peatonal hacia otra esquina.
    const corner = [...walk.nodes.values()].find((n) => n.kind === 'corner' && n.links.some((l) => l.crosswalk))!;
    const crossLink = corner.links.find((l) => l.crosswalk)!;
    const across = walk.nodes.get(crossLink.to)!;

    // Ponemos civiles parados en la misma esquina y dos policías persiguiendo al otro lado del cruce.
    peds.spawnAround(corner.x, corner.z, 3, 0, 100);
    for (const civ of peds.peds) {
      civ.x = corner.x + 0.05;
      civ.z = corner.z - 0.05;
      civ.activity = 'wait';
    }
    const cop1 = peds.spawnOfficer(corner.x, corner.z);
    const cop2 = peds.spawnOfficer(corner.x, corner.z);
    cop1.x = corner.x - 0.2;
    cop1.z = corner.z;
    cop2.x = corner.x - 0.25;
    cop2.z = corner.z + 0.1;

    const target = { x: across.x, z: across.z };
    for (let i = 0; i < 300; i++) {
      police.step(DT, pctx({ time: i * DT, level: 2, player: { ...target, onFoot: false, speed: 0 }, seen: true }));
      // Aunque canCross sea false, los policías en persecución cruzan igual y no quedan trabados en la esquina.
      peds.step(DT, { ...pedCtx(target, i * DT), canCross: () => false });
    }
    expect(Math.hypot(cop1.x - target.x, cop1.z - target.z)).toBeLessThan(1.5);
    expect(Math.hypot(cop2.x - target.x, cop2.z - target.z)).toBeLessThan(1.5);
  });

  it('un policía persiguiendo un objetivo en la calle (mismo nodo cercano) no vuelve a la esquina al replanificar', () => {
    const { peds } = world();
    const corner = [...walk.nodes.values()].find((n) => n.kind === 'corner')!;
    const cop = peds.spawnOfficer(corner.x, corner.z);
    // Objetivo a 3.4 m (mayor que directRadius = 3) pero aún más cerca de `corner` o sin nodos intermedios.
    const target = { x: corner.x + 1.5, z: corner.z + 3.1 };
    peds.setChase(cop, target, 3.8);
    for (let i = 0; i < 180; i++) {
      peds.step(DT, pedCtx(target, i * DT));
    }
    expect(Math.hypot(cop.x - target.x, cop.z - target.z)).toBeLessThan(0.5);
  });

  it('los policías son pingüinos armados con pistola 9 mm', () => {
    const { peds } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    expect(cop.role).toBe('police');
    expect(cop.species.id).toBe('penguin');
    expect(cop.weapon).toBe(POLICE.weapon);
  });

  it('un pingüino policía dispara al ver a un criminal en rango y respeta el enfriamiento', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    cop.x = SPOT.x + 6;
    cop.z = SPOT.z;
    const shots: Array<{ dirX: number; dirZ: number; weapon: string; officerId: string }> = [];
    for (let i = 0; i < 120; i++) {
      cop.x = SPOT.x + 6;
      cop.z = SPOT.z;
      const events = police.step(
        DT,
        pctx({
          time: i * DT,
          level: 1,
          seen: true,
          canSeePlayer: () => true,
        }),
      );
      for (const e of events) {
        if (e.type === 'shoot') shots.push({ dirX: e.dirX, dirZ: e.dirZ, weapon: e.weapon, officerId: e.officerId });
      }
    }
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots[0]!.officerId).toBe(cop.id);
    expect(shots[0]!.weapon).toBe(POLICE.weapon);
    expect(shots[0]!.dirX).toBeCloseTo(-1, 3);
    expect(shots[0]!.dirZ).toBeCloseTo(0, 3);
  });

  it('un pingüino policía no dispara sin línea de vista, a nivel 0, mareado o a quemarropa', () => {
    const { peds, police } = world();
    const cop = peds.spawnOfficer(SPOT.x, SPOT.z);
    const runShots = (over: Partial<PoliceContext>, dist: number) => {
      cop.attackCooldown = 0;
      cop.x = SPOT.x + dist;
      cop.z = SPOT.z;
      return police.step(DT, pctx({ ...over })).filter((e) => e.type === 'shoot');
    };

    // Sin línea de vista (pared en medio).
    expect(runShots({ level: 2, seen: true, canSeePlayer: () => false }, 6)).toHaveLength(0);
    // Sin búsqueda (no es criminal).
    expect(runShots({ level: 0, seen: true, canSeePlayer: () => true }, 6)).toHaveLength(0);
    // Demasiado cerca (prioriza arresto cuerpo a cuerpo).
    expect(runShots({ level: 2, seen: true, canSeePlayer: () => true }, 1.0)).toHaveLength(0);
    // Fuera de alcance.
    expect(runShots({ level: 2, seen: true, canSeePlayer: () => true }, POLICE.shootRange + 2)).toHaveLength(0);
    // Incapacitado/mareado.
    peds.hit(cop.id, SPOT.x, SPOT.z, 1, { time: 0, emit: () => {} });
    expect(runShots({ level: 2, seen: true, canSeePlayer: () => true }, 6)).toHaveLength(0);
  });
});
