import { describe, expect, it } from 'vitest';
import { COZY_WORLD } from '../../src/data/maps/cozy-world';
import type { Incident } from '../../src/systems/incidents';
import { isLivestockSolid, LivestockSystem } from '../../src/systems/livestock';
import { layoutCity } from '../../src/world/city/layout';
import { parseMap } from '../../src/world/city/map';

const grid = parseMap(COZY_WORLD);
const layout = layoutCity(grid);

function makeCtx(incidents: Incident[] = []) {
  return {
    time: 1,
    player: { x: 100, z: 100, onFoot: true, speed: 0 },
    vehicles: [] as const,
    emit: (inc: Incident) => incidents.push(inc),
  };
}

describe('LivestockSystem (vacas y ovejas interactivas en la granja)', () => {
  it('spawnea vacas y ovejas sólidas en los potreros y pasean/pastan', () => {
    const sys = new LivestockSystem(layout);
    expect(sys.animals.length).toBeGreaterThan(0);
    expect(sys.animals.some((a) => a.species === 'cow')).toBe(true);
    expect(sys.animals.some((a) => a.species === 'sheep')).toBe(true);
    expect(sys.animals.every((a) => isLivestockSolid(a))).toBe(true);

    const a = sys.animals[0]!;
    const startX = a.x;
    const startZ = a.z;
    a.wait = 0.01;
    const ctx = makeCtx();
    for (let i = 0; i < 120; i++) {
      ctx.time += 1 / 60;
      sys.step(1 / 60, ctx);
    }
    expect(Math.hypot(a.x - startX, a.z - startZ)).toBeGreaterThan(0.05);
  });

  it('reacciona como NPC al jugador cercano, disparos e incidentes violentos', () => {
    const sys = new LivestockSystem(layout);
    const a = sys.animals[0]!;
    const incidents: Incident[] = [];
    const ctx = {
      time: 1,
      player: { x: a.x + 0.5, z: a.z, onFoot: true, speed: 2 },
      vehicles: [] as const,
      emit: (inc: Incident) => incidents.push(inc),
    };
    sys.step(1 / 60, ctx);
    expect(a.reaction).toBe('dodge');

    const b = sys.animals[1]!;
    const startled = sys.scareFromSound(b.x + 2, b.z, 10);
    expect(startled).toBeGreaterThan(0);
    expect(b.reaction).toBe('hop');
    // Tras el salto y el susto, huye en pánico
    for (let i = 0; i < 100; i++) {
      ctx.time += 1 / 60;
      sys.step(1 / 60, { ...ctx, player: { x: 100, z: 100, onFoot: true, speed: 0 } });
    }
    expect(b.activity).toBe('flee');
  });

  it('se puede chocar a baja velocidad y atropellar (capó, aplastado y despedazado)', () => {
    // 1. Choque suave (1.5 m/s): lo empuja y asusta sin matarlo
    const sys0 = new LivestockSystem(layout);
    const a0 = sys0.animals[0]!;
    const inc0: Incident[] = [];
    sys0.step(1 / 60, {
      time: 1,
      player: { x: 100, z: 100, onFoot: false, speed: 1.5 },
      vehicles: [{ id: 'car-0', x: a0.x - 0.5, z: a0.z, vx: 1.5, vz: 0, speed: 1.5, ai: false }],
      emit: (i) => inc0.push(i),
    });
    expect(a0.reaction).toBe('hop');
    expect(a0.gone).toBe(false);
    expect(isLivestockSolid(a0)).toBe(true);

    // 2. Atropello lento (4.5 m/s): sube al capó y desactiva colisión sólida
    const sys1 = new LivestockSystem(layout);
    const a1 = sys1.animals[0]!;
    const inc1: Incident[] = [];
    sys1.step(1 / 60, {
      time: 1,
      player: { x: 100, z: 100, onFoot: false, speed: 4.5 },
      vehicles: [{ id: 'car-1', x: a1.x - 0.3, z: a1.z, vx: 4.5, vz: 0, speed: 4.5, ai: false }],
      emit: (i) => inc1.push(i),
    });
    expect(a1.reaction).toBe('hood');
    expect(isLivestockSolid(a1)).toBe(false);
    expect(inc1.some((i) => i.type === 'npc_run_over' && i.detail === 'hood')).toBe(true);

    // 3. Atropello medio (7.5 m/s): aplastado
    const sys2 = new LivestockSystem(layout);
    const a2 = sys2.animals[0]!;
    const inc2: Incident[] = [];
    sys2.step(1 / 60, {
      time: 1,
      player: { x: 100, z: 100, onFoot: false, speed: 7.5 },
      vehicles: [{ id: 'car-2', x: a2.x - 0.3, z: a2.z, vx: 7.5, vz: 0, speed: 7.5, ai: false }],
      emit: (i) => inc2.push(i),
    });
    expect(a2.reaction).toBe('squashed');
    expect(a2.hp).toBe(0);
    expect(isLivestockSolid(a2)).toBe(false);
    expect(inc2.some((i) => i.type === 'npc_run_over' && i.detail === 'squashed')).toBe(true);

    // 4. Atropello rápido (12 m/s): despedazado al instante
    const sys3 = new LivestockSystem(layout);
    const a3 = sys3.animals[0]!;
    const inc3: Incident[] = [];
    sys3.step(1 / 60, {
      time: 1,
      player: { x: 100, z: 100, onFoot: false, speed: 12 },
      vehicles: [{ id: 'car-3', x: a3.x - 0.3, z: a3.z, vx: 12, vz: 0, speed: 12, ai: false }],
      emit: (i) => inc3.push(i),
    });
    expect(a3.reaction).toBe('shattered');
    expect(a3.gone).toBe(true);
    expect(isLivestockSolid(a3)).toBe(false);
    expect(inc3.some((i) => i.type === 'npc_run_over' && i.detail === 'shattered')).toBe(true);
  });

  it('se puede golpear, derribar, ejecutar, disparar, explotar y restaurar con reset()', () => {
    const sys = new LivestockSystem(layout);
    const [a0, a1, a2] = sys.animals;
    const incidents: Incident[] = [];
    const emit = (inc: Incident) => incidents.push(inc);

    // Golpe 1 -> dizzy, golpe 2 -> knocked, ejecución -> poof
    expect(sys.hit(a0!.id, a0!.x - 1, a0!.z, 1, { time: 1, emit })).toBe('dizzy');
    expect(sys.hit(a0!.id, a0!.x - 1, a0!.z, 2, { time: 1.2, emit })).toBe('knocked');
    expect(isLivestockSolid(a0!)).toBe(false);
    expect(sys.findExecutable(a0!.x, a0!.z, 1.5)?.id).toBe(a0!.id);
    expect(sys.execute(a0!.id, a0!.x - 0.5, a0!.z, { time: 1.3, emit })).toBe(true);
    expect(a0!.reaction).toBe('poof');
    expect(incidents.some((i) => i.type === 'npc_executed' && i.target === a0!.id)).toBe(true);

    // Disparos de AK-47 hieren y eventualmente matan (downed)
    const firstShot = sys.shoot(a1!.id, a1!.x - 2, a1!.z, 'ak47', { time: 2, emit });
    expect(firstShot).toBe('wounded');
    expect(a1!.wounded).toBe(true);
    let state: 'wounded' | 'downed' | null = firstShot;
    for (let i = 0; i < 6 && state !== 'downed'; i++) {
      state = sys.shoot(a1!.id, a1!.x - 2, a1!.z, 'ak47', { time: 2.2 + i * 0.2, emit });
    }
    expect(state).toBe('downed');
    expect(a1!.hp).toBe(0);
    expect(isLivestockSolid(a1!)).toBe(false);

    // Explosión mata al ganado cercano
    const affected = sys.blast(a2!.x, a2!.z, 6, 3, 120, 8, { time: 3, emit });
    expect(affected).toBeGreaterThanOrEqual(1);
    expect(a2!.hp).toBe(0);
    expect(a2!.reaction).toBe('downed');

    // Reset restaura todo vivo y sólido
    sys.reset();
    expect(sys.aliveCount()).toBe(sys.animals.length);
    expect(sys.animals.every((a) => isLivestockSolid(a) && a.hp === a.maxHp && !a.gone)).toBe(true);
  });
});
