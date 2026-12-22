import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { PERSONALITIES } from '../../src/data/npcs';
import type { Incident } from '../../src/systems/incidents';
import { PedestrianSystem, type PedContext, type Pedestrian } from '../../src/systems/pedestrians';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph, benchesFromLayout, walkHeight } from '../../src/world/city/walk';
import { KO, RETALIATE, RUN_OVER, WITNESS, WOUND } from '../../src/data/combat';
import { WEAPONS } from '../../src/data/weapons';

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
    Object.assign(ped, { personality: { ...ped.personality, dodgeChance: 1 } });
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

describe('Travesuras (H5)', () => {
  const GROUND = walkHeight(false, 0);
  const run = (sys: PedestrianSystem, seconds: number, c: PedContext): void => {
    for (let t = 0; t < seconds * 60; t++) sys.step(DT, c);
  };
  const away = (p: Pedestrian) => ({ x: p.x + 6, z: p.z, onFoot: true, speed: 0 });

  it('un golpe marea, emite npc_hit poc y luego retoma su camino', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);
    expect(sys.hit(ped.id, ped.x - 0.8, ped.z, 1, c)).toBe('dizzy');
    expect(events.find((e) => e.type === 'npc_hit')?.detail).toBe('poc');
    expect(sys.anim(ped)).toBe('dizzy');
    run(sys, KO.dizzyTime + 0.5, c);
    expect(ped.reaction).toBe('none');
  });

  it('el bonk o dos golpes seguidos dejan K.O. y se levanta', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);
    expect(sys.hit(ped.id, ped.x - 0.8, ped.z, 2, c)).toBe('knocked');
    expect(events.map((e) => e.type)).toContain('npc_knocked');
    expect(events.find((e) => e.type === 'npc_hit')?.detail).toBe('bonk');
    expect(sys.anim(ped)).toBe('knocked');
    run(sys, KO.knockedTime + KO.getupTime + 0.1, c);
    expect(['knocked', 'getup']).not.toContain(ped.reaction);
    expect(ped.y).toBeCloseTo(GROUND, 5);

    const { sys: sys2, ped: ped2 } = solo(2);
    const c2 = ctx({ player: away(ped2) });
    expect(sys2.hit(ped2.id, ped2.x - 0.8, ped2.z, 1, c2)).toBe('dizzy');
    run(sys2, 0.5, c2);
    expect(sys2.hit(ped2.id, ped2.x - 0.8, ped2.z, 1, c2)).toBe('knocked');
  });

  it('golpe estando K.O. hace puff y desaparece', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);
    sys.hit(ped.id, ped.x - 0.8, ped.z, 2, c);
    expect(sys.hit(ped.id, ped.x - 0.8, ped.z, 1, c)).toBe('poof');
    expect(events.map((e) => e.type)).toContain('npc_poofed');
    // Ya no se le puede volver a pegar.
    expect(sys.hit(ped.id, ped.x - 0.8, ped.z, 1, c)).toBeNull();
    run(sys, 0.5, c);
    expect(sys.peds.find((p) => p.id === ped.id)).toBeUndefined();
  });

  it('golpe en la banca libera el asiento', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(6));
    sys.spawnAround(0, 0, 32, 0, 60);
    const c = ctx({ player: { x: 0, z: 40, onFoot: true, speed: 0 } });
    let sitter: Pedestrian | undefined;
    for (let t = 0; t < 120 * 60 && !sitter; t++) {
      sys.step(DT, c);
      sitter = sys.peds.find((p) => p.activity === 'sit');
    }
    expect(sitter).toBeDefined();
    const bench = sitter!.bench;
    expect(sys.isBenchFree(bench)).toBe(false);
    sys.hit(sitter!.id, sitter!.x - 0.8, sitter!.z, 1, c);
    expect(sys.isBenchFree(bench)).toBe(true);
    expect(sitter!.y).toBeCloseTo(GROUND, 5);
  });

  it('el spawner que recicla a un K.O. no deja la banca tomada', () => {
    const { sys, ped } = solo();
    sys.hit(ped.id, ped.x - 0.8, ped.z, 2, ctx({ player: away(ped) }));
    expect(sys.despawnFar(ped.x + 100, ped.z, 10)).toBe(1);
    for (let i = 0; i < benches.length; i++) expect(sys.isBenchFree(i)).toBe(true);
  });

  it('atropello lento (4.5 m/s): lo empuja arriba del capó, cae rodando y queda K.O.', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x, z: ped.z - 1, vx: 0, vz: 4.5, speed: 4.5, ai: false, halfLength: 1.1, halfWidth: 0.6, hoodHeight: 0.9 };
    sys.step(DT, ctx({ vehicles: [car], player: away(ped) }, events));
    expect(ped.reaction).toBe('hood');
    expect(sys.anim(ped)).toBe('hood');
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(1);
    expect(events.find((e) => e.type === 'npc_run_over')?.detail).toBe('hood');
    expect(ped.wounded).toBe(true);
    expect(ped.hp).toBe(WOUND.maxHp - RUN_OVER.hoodDamage);

    let maxY = 0;
    let sawAirborne = false;
    const c = () => ctx({ vehicles: [car], player: away(ped) }, events);
    for (let t = 0; t < 4 * 60 && ped.reaction !== 'knocked'; t++) {
      car.z += car.vz * DT;
      sys.step(DT, c());
      maxY = Math.max(maxY, ped.y - GROUND);
      if (ped.reaction === 'airborne') sawAirborne = true;
    }
    expect(maxY).toBeGreaterThan(0.5);
    expect(sawAirborne).toBe(true);
    expect(ped.reaction).toBe('knocked');
    expect(ped.y).toBeCloseTo(GROUND, 5);
  });

  it('atropello a velocidad media (8 m/s): lo aplasta contra el suelo y luego desaparece', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x, z: ped.z - 1, vx: 0, vz: 8, speed: 8, ai: false, halfLength: 1.1, halfWidth: 0.6 };
    sys.step(DT, ctx({ vehicles: [car], player: away(ped) }, events));
    expect(ped.reaction).toBe('squashed');
    expect(sys.anim(ped)).toBe('squashed');
    expect(ped.hp).toBe(0);
    expect(ped.wounded).toBe(true);
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(1);
    expect(events.find((e) => e.type === 'npc_run_over')?.detail).toBe('squashed');

    run(sys, RUN_OVER.squashedTime + 0.2, ctx({ player: away(ped) }, events));
    expect(sys.peds.find((p) => p.id === ped.id)).toBeUndefined();
  });

  it('atropello a alta velocidad (12 m/s): lo destruye y despedaza en pedacitos', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x, z: ped.z - 1, vx: 0, vz: 12, speed: 12, ai: false, halfLength: 1.1, halfWidth: 0.6 };
    sys.step(DT, ctx({ vehicles: [car], player: away(ped) }, events));
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(1);
    expect(events.find((e) => e.type === 'npc_run_over')?.detail).toBe('shattered');
    expect(sys.peds.find((p) => p.id === ped.id)).toBeUndefined();
  });

  it('si se congela del susto en vez de esquivar, el auto se lo lleva', () => {
    const { sys, ped } = solo();
    Object.assign(ped, { personality: { ...ped.personality, dodgeChance: 0 } });
    const events: Incident[] = [];
    const player = { x: ped.x, z: ped.z + 20, onFoot: false, speed: 0 };
    const car = { id: 'car', x: ped.x, z: ped.z - 6, vx: 0, vz: 8, speed: 8, ai: false, halfLength: 1.1, halfWidth: 0.6 };
    for (let t = 0; t < 60 && ped.reaction !== 'squashed'; t++) {
      car.z += car.vz * DT;
      sys.step(DT, ctx({ vehicles: [car], player }, events));
    }
    expect(events.map((e) => e.type)).toContain('npc_scared');
    expect(ped.reaction).toBe('squashed');
  });

  it('el tráfico (que frena solo) no atropella', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x, z: ped.z - 1, vx: 0, vz: 8, speed: 8, ai: true, halfLength: 1.1, halfWidth: 0.6 };
    sys.step(DT, ctx({ vehicles: [car], player: away(ped) }, events));
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(0);
    expect(ped.reaction).not.toBe('squashed');
  });

  it('a 2 m/s no hay atropello', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const car = { id: 'car', x: ped.x, z: ped.z - 1, vx: 0, vz: 2, speed: 2, ai: false, halfLength: 1.1, halfWidth: 0.6 };
    sys.step(DT, ctx({ vehicles: [car], player: away(ped) }, events));
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(0);
    expect(ped.reaction).not.toBe('hood');
  });

  it('sobre el capó o K.O. no se relanza', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);
    const carAt = () => ({ id: 'car2', x: ped.x, z: ped.z - 1, vx: 0, vz: 5, speed: 5, ai: false, halfLength: 1.1, halfWidth: 0.6 });
    sys.step(DT, ctx({ vehicles: [carAt()], player: away(ped) }, events));
    sys.step(DT, ctx({ vehicles: [carAt()], player: away(ped) }, events));
    run(sys, 2.5, c);
    expect(ped.reaction).toBe('knocked');
    sys.step(DT, ctx({ vehicles: [carAt()], player: away(ped) }, events));
    expect(events.filter((e) => e.type === 'npc_run_over')).toHaveLength(1);
  });

  it('empujado en el capó hacia el borde aterriza dentro del mapa y vuelve a los senderos', () => {
    const { sys, ped } = solo();
    ped.x = 23;
    const player = { x: 18, z: ped.z, onFoot: false, speed: 0 };
    const car = { id: 'car', x: 22, z: ped.z, vx: 5, vz: 0, speed: 5, ai: false, halfLength: 1.1, halfWidth: 0.6 };
    sys.step(DT, ctx({ vehicles: [car], player }));
    expect(ped.reaction).toBe('hood');
    for (let t = 0; t < 12 * 60; t++) {
      sys.step(DT, ctx({ player }));
      expect(Math.abs(ped.x)).toBeLessThanOrEqual(24);
    }
    expect(ped.reaction).toBe('none');
    const n = walk.nearest(ped.x, ped.z);
    expect(Math.hypot(n.x - ped.x, n.z - ped.z)).toBeLessThan(3);
  });

  it('el valiente devuelve el golpe', () => {
    const { sys, ped } = solo();
    Object.assign(ped, { personality: PERSONALITIES.brave });
    const events: Incident[] = [];
    const player = { x: ped.x - 0.8, z: ped.z, onFoot: true, speed: 0 };
    const c = ctx({ player }, events);
    sys.hit(ped.id, player.x, player.z, 1, c);
    ped.retaliate = true;
    run(sys, KO.dizzyTime + RETALIATE.windup + 0.2, c);
    const shove = events.find((e) => e.type === 'player_hit');
    expect(shove).toBeDefined();
    expect(shove!.dirX!).toBeLessThan(-0.9);
  });

  it('un tímido no devuelve el golpe', () => {
    const { sys, ped } = solo();
    Object.assign(ped, { personality: PERSONALITIES.shy });
    const events: Incident[] = [];
    const player = { x: ped.x - 0.8, z: ped.z, onFoot: true, speed: 0 };
    sys.hit(ped.id, player.x, player.z, 1, ctx({ player }, events));
    expect(ped.retaliate).toBe(false);
  });

  it('testigos: el chismoso llama a la policía una sola vez y el tímido huye', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(8));
    sys.spawnAround(0, 0, 2, 0, 60);
    const [g, s] = sys.peds as [Pedestrian, Pedestrian];
    Object.assign(g, { personality: PERSONALITIES.gossip, x: 4, z: 0 });
    Object.assign(s, { personality: PERSONALITIES.shy, x: -3, z: 0 });
    const events: Incident[] = [];
    const emit = (i: Incident) => events.push(i);
    sys.onIncident({ type: 'npc_hit', x: 0, z: 0, time: 1, target: 'otro' }, emit);
    sys.onIncident({ type: 'npc_hit', x: 0, z: 0, time: 2, target: 'otro' }, emit);
    const calls = events.filter((e) => e.type === 'police_called');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.actor).toBe(g.id);
    expect(s.reaction).toBe('hop');
    sys.onIncident({ type: 'npc_run_over', x: 0, z: 0, time: 2 + WITNESS.policeCooldown + 1, target: 'otro' }, emit);
    expect(events.filter((e) => e.type === 'police_called')).toHaveLength(2);
  });
});

describe('Armas reales, sangre y heridas (H6)', () => {
  const run = (sys: PedestrianSystem, seconds: number, c: PedContext): void => {
    for (let t = 0; t < seconds * 60; t++) sys.step(DT, c);
  };
  const away = (p: Pedestrian) => ({ x: p.x + 6, z: p.z, onFoot: true, speed: 0 });

  it('un disparo de AK-47 daña al NPC, lo deja herido, emite sangre y luego huye cojeando', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);
    expect(ped.hp).toBe(WOUND.maxHp);
    expect(ped.wounded).toBe(false);

    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', c)).toBe('wounded');
    expect(ped.wounded).toBe(true);
    expect(ped.hp).toBe(WOUND.maxHp - WEAPONS.ak47.damage);
    expect(ped.reaction).toBe('wounded_hit');
    expect(sys.anim(ped)).toBe('wounded_hit');
    expect(events.find((e) => e.type === 'npc_shot')?.detail).toBe('ak47');
    expect(events.some((e) => e.type === 'npc_wounded' && e.target === ped.id)).toBe(true);

    // Tras el breve retroceso, sale huyendo herido y goteando sangre.
    run(sys, WOUND.flinchTime + WOUND.bleedInterval + 0.2, c);
    expect(ped.reaction).toBe('none');
    expect(ped.plan).toBe('flee');
    expect(events.some((e) => e.type === 'npc_bleed' && e.target === ped.id)).toBe(true);
  });

  it('varios disparos agotan su vida y lo derriban sangrando hasta desaparecer', () => {
    const { sys, ped } = solo();
    const events: Incident[] = [];
    const c = ctx({ player: away(ped) }, events);

    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', c)).toBe('wounded');
    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', c)).toBe('wounded');
    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', c)).toBe('downed');
    expect(ped.hp).toBe(0);
    expect(ped.reaction).toBe('downed');
    expect(sys.anim(ped)).toBe('downed');
    expect(events.some((e) => e.type === 'npc_downed' && e.target === ped.id)).toBe(true);

    // Dispararle derribado sigue sacando sangre sin levantarlo.
    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', c)).toBe('downed');
    expect(events.some((e) => e.type === 'npc_bleed' && e.target === ped.id)).toBe(true);

    // Tras downedTime desaparece del sistema.
    run(sys, WOUND.downedTime + 0.2, c);
    expect(sys.peds.find((p) => p.id === ped.id)).toBeUndefined();
  });

  it('los testigos reaccionan a npc_shot con AK-47', () => {
    const sys = new PedestrianSystem(walk, benches, mulberry32(8));
    sys.spawnAround(0, 0, 1, 0, 60);
    const g = sys.peds[0]!;
    Object.assign(g, { personality: PERSONALITIES.gossip, x: 5, z: 0 });
    const events: Incident[] = [];
    sys.onIncident({ type: 'npc_shot', x: 0, z: 0, time: 1, target: 'otro', detail: 'ak47' }, (i) => events.push(i));
    expect(events.filter((e) => e.type === 'police_called')).toHaveLength(1);
  });

  it('no se le dispara a quien vuela', () => {
    const { sys, ped } = solo();
    ped.reaction = 'airborne';
    expect(sys.shoot(ped.id, ped.x - 4, ped.z, 'ak47', ctx())).toBeNull();
  });
});
