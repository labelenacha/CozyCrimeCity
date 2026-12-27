import { describe, expect, it } from 'vitest';
import { COZY_WORLD, COZY_WORLD_PICKUPS, COZY_WORLD_VEHICLES, KATANA_SPOTS } from '../../src/data/maps/cozy-world';
import { WEAPONS } from '../../src/data/weapons';
import { greyboxParts } from '../../src/render/city-greybox';
import { BreakableLampSystem } from '../../src/systems/breakable-lamps';
import { PedestrianSystem } from '../../src/systems/pedestrians';
import { ProjectilePool } from '../../src/systems/projectiles';
import { boxAabb, pieceColliders, slabColliders } from '../../src/world/city/colliders';
import { layoutCity } from '../../src/world/city/layout';
import { cellCenter, kindAt, parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';
import { WalkGraph } from '../../src/world/city/walk';
import type { PieceId } from '../../src/world/city/types';

const grid = parseMap(COZY_WORLD);
const layout = layoutCity(grid);
const nav = buildNavGraph(grid);
const walk = new WalkGraph(grid, nav);

describe('COZY_WORLD (mapa expandido de 5 zonas y base militar)', () => {
  it('parsea como 30×16 celdas de 6 m con las 5 zonas completas', () => {
    expect([grid.cols, grid.rows, grid.cell]).toEqual([30, 16, 6]);
    // Granja
    expect(grid.kinds).toContain('crop');
    expect(grid.kinds).toContain('barn');
    expect(grid.kinds).toContain('cottage');
    expect(grid.kinds).toContain('windmill');
    expect(grid.kinds).toContain('pasture');
    // Industrial
    expect(grid.kinds).toContain('factory');
    expect(grid.kinds).toContain('silo');
    expect(grid.kinds).toContain('yard');
    // Poblado
    expect(grid.kinds).toContain('house');
    expect(grid.kinds).toContain('plaza');
    expect(grid.kinds).toContain('playground');
    // Terreno baldío (sin torres altas que obstaculicen la vista)
    expect(grid.kinds).toContain('empty');
    expect(grid.kinds).not.toContain('tower');
    // Playa
    expect(grid.kinds).toContain('beach');
    expect(grid.kinds).toContain('water');
  });

  it('la base militar tiene pista libre, hangares, torre y cerca con entrada, y los peatones no entran', () => {
    const count = (id: PieceId) => layout.instances.filter((i) => i.piece === id).length;
    expect([count('mil_hangar'), count('mil_tower'), count('mil_runway_end')]).toEqual([2, 1, 4]);
    expect(count('mil_fence')).toBeGreaterThan(20);
    for (const id of ['mil_hangar', 'mil_tower', 'mil_fence', 'mil_ground', 'mil_runway', 'mil_runway_end'] as const) {
      expect(greyboxParts(id).length).toBeGreaterThan(0);
    }
    const boxes = pieceColliders(layout).map((b) => ({ b, a: boxAabb(b) }));
    const isFree = (x: number, z: number, r: number) =>
      !boxes.some(({ b, a }) => Math.abs(x - b.center.x) < a.hx + r && Math.abs(z - b.center.z) < a.hz + r);
    // Pista de 60 m o más sin nada encima, y entrada abierta desde la calle.
    for (let row = 1; row < 12; row++) {
      for (const col of [27, 28]) {
        const c = cellCenter(grid, col, row);
        expect(isFree(c.x, c.z, 2.5), `${col},${row}`).toBe(true);
      }
    }
    const gate = cellCenter(grid, 21, 8);
    for (let x = gate.x - 6; x <= gate.x; x += 1) expect(isFree(x, gate.z, 1.2)).toBe(true);
    // Todo vehículo de la base aparece despegado de muros y cercas.
    const base = COZY_WORLD_VEHICLES.filter((v) => ['plane', 'tank', 'quad', 'moto_military'].includes(v.kind));
    expect(base).toHaveLength(8);
    for (const v of base) expect(isFree(v.x, v.z, 1.3), v.id).toBe(true);
    grid.kinds.forEach((kind, i) => {
      if (kind && ['apron', 'gate', 'runway', 'hangar', 'control'].includes(kind)) {
        const key = `walk:${i % grid.cols},${Math.floor(i / grid.cols)}:center`;
        expect(walk.walkable(key), key).toBe(false);
      }
    });
  });

  it('genera instancias y landmarks para granja, industrial y playa (sin torres)', () => {
    const pieces = new Set(layout.instances.map((i) => i.piece));
    const expectedPieces: PieceId[] = [
      'farm_barn',
      'farm_crop',
      'farm_cottage',
      'farm_windmill',
      'farm_pasture',
      'farm_fence',
      'ind_ground',
      'ind_factory',
      'ind_silo',
      'ind_yard',
      'beach_sand',
      'beach_water',
      'beach_umbrella',
      'beach_towel',
      'palm_tree',
    ];
    for (const p of expectedPieces) {
      expect(pieces.has(p)).toBe(true);
      expect(greyboxParts(p).length).toBeGreaterThan(0);
    }
    expect(pieces.has('city_tower_a')).toBe(false);
    expect(pieces.has('city_tower_b')).toBe(false);
    expect(layout.landmarks.farm).toBeDefined();
    expect(layout.landmarks.industrial).toBeDefined();
    expect(layout.landmarks.beach).toBeDefined();
    expect(layout.landmarks.playground).toBeDefined();
  });

  it('permite que los NPCs caminen desde el poblado hasta cualquier celda de la playa sin entrar al agua', () => {
    const start = `walk:${grid.spawn.col},${grid.spawn.row}:center`;
    const beachNear = 'walk:10,12:center';
    const beachShore = 'walk:10,13:center';
    const waterNode = 'walk:10,14:center';
    expect(walk.walkable(beachNear)).toBe(true);
    expect(walk.walkable(beachShore)).toBe(true);
    expect(walk.walkable(waterNode)).toBe(false);
    expect(walk.path(start, beachShore)).not.toBeNull();
  });

  it('genera colisiones válidas para todas las zonas y bloquea el agua', () => {
    const slabs = slabColliders(grid);
    const pieces = pieceColliders(layout);
    expect(slabs.length).toBeGreaterThan(0);
    expect(pieces.length).toBeGreaterThan(0);
    expect(COZY_WORLD_VEHICLES.length).toBeGreaterThanOrEqual(8);
    for (const spot of [...COZY_WORLD_PICKUPS, ...KATANA_SPOTS]) {
      expect(kindAt(grid, spot.col, spot.row)).not.toBeNull();
      // Se puede llegar: ningún sólido tapa el centro de la celda.
      const c = cellCenter(grid, spot.col, spot.row);
      const inside = pieces.find((p) => {
        const { hx, hy, hz } = boxAabb(p);
        return p.center.y + hy > 0.4 && Math.abs(p.center.x - c.x) < hx && Math.abs(p.center.z - c.z) < hz;
      });
      expect(inside, `${spot.weapon} (${spot.col}, ${spot.row})`).toBeUndefined();
    }
  });

  it('disparar un tiro de AK-47 cerca del spawn (x = -45) hiere al NPC sin teletransportarlo ni matarlo de un tiro', () => {
    const peds = new PedestrianSystem(walk, [], mulberry32(7));
    peds.spawnAround(layout.spawn.x, layout.spawn.z, 10, 1, 12);
    const ped = peds.peds[0]!;
    ped.x = layout.spawn.x;
    ped.z = layout.spawn.z + 2;
    const beforeX = ped.x;
    const res = peds.shoot(ped.id, layout.spawn.x, layout.spawn.z, 'ak47', { time: 1, emit: () => {} });
    expect(res).toBe('wounded');
    expect(ped.hp).toBeGreaterThan(0);
    peds.step(1 / 60, {
      time: 1.02,
      player: { x: layout.spawn.x, z: layout.spawn.z, onFoot: true, speed: 0 },
      vehicles: [],
      canCross: () => true,
      emit: () => {},
    });
    expect(Math.abs(ped.x - beforeX)).toBeLessThan(1);
    expect(ped.hp).toBeGreaterThan(0);
  });

  it('los faroles se rompen y caen al piso cuando los choca un vehículo', () => {
    const lamps = new BreakableLampSystem(layout);
    expect(lamps.lamps.length).toBeGreaterThan(0);
    const target = lamps.lamps[0]!;
    const broken = lamps.step(1 / 60, [
      { x: target.x, z: target.z, vx: 6, vz: 0, speed: 6, halfWidth: 0.8, halfLength: 1.4 },
    ]);
    expect(broken).toHaveLength(1);
    expect(target.broken).toBe(true);
    for (let i = 0; i < 120; i++) lamps.step(1 / 60, []);
    expect(target.pitch).toBeGreaterThan(1.4);
    expect(target.settled).toBe(true);
  });

  it('sombrillas, cercas/vallas del ganado, bancas y palmeras se rompen con menos velocidad que los faroles y con rango ajustado', () => {
    const sys = new BreakableLampSystem(layout);
    const lamp = sys.props.find((p) => p.piece === 'street_lamp')!;
    const umbrella = sys.props.find((p) => p.piece === 'beach_umbrella')!;
    const fence = sys.props.find((p) => p.piece === 'farm_fence')!;
    const bench = sys.props.find((p) => p.piece === 'bench')!;
    const palm = sys.props.find((p) => p.piece === 'palm_tree')!;
    expect(lamp && umbrella && fence && bench && palm).toBeTruthy();

    // Rango reducido: pasar de costado a 1,15 m de un farol con un compacto (halfWidth 0,78) no lo rompe
    const miss = sys.step(1 / 60, [
      { x: lamp.x + 1.15, z: lamp.z, vx: 0, vz: 5, speed: 5, halfWidth: 0.78, halfLength: 1.42, yaw: 0 },
    ]);
    expect(miss).toHaveLength(0);
    expect(lamp.broken).toBe(false);

    // A velocidad muy baja (0,55 m/s): las demás piezas ya se rompen, pero el farol aún resiste
    const lowSpeed = 0.55;
    expect(
      sys.step(1 / 60, [{ x: lamp.x, z: lamp.z, vx: lowSpeed, vz: 0, speed: lowSpeed, halfWidth: 0.8, halfLength: 1.4, yaw: Math.PI / 2 }]),
    ).toHaveLength(0);
    expect(lamp.broken).toBe(false);

    for (const target of [umbrella, fence, bench, palm]) {
      const hit = sys.step(1 / 60, [
        { x: target.x, z: target.z, vx: lowSpeed, vz: 0, speed: lowSpeed, halfWidth: 0.8, halfLength: 1.4, yaw: Math.PI / 2 },
      ]);
      expect(hit.some((p) => p.id === target.id)).toBe(true);
      expect(target.broken).toBe(true);
    }

    // El farol igual se rompe fácil a baja velocidad (0,8 m/s, mucho menos que el 1,4 anterior)
    const lampHit = sys.step(1 / 60, [
      { x: lamp.x, z: lamp.z, vx: 0.8, vz: 0, speed: 0.8, halfWidth: 0.8, halfLength: 1.4, yaw: Math.PI / 2 },
    ]);
    expect(lampHit.some((p) => p.id === lamp.id)).toBe(true);
    expect(lamp.broken).toBe(true);
  });

  it('algunos NPCs spawnean armados y los proyectiles de NPCs pueden impactar al jugador', () => {
    const peds = new PedestrianSystem(walk, [], mulberry32(42));
    peds.spawnAround(layout.spawn.x, layout.spawn.z, 30, 1, 40);
    expect(peds.peds.some((p) => p.weapon === 'pistol')).toBe(true);

    const pool = new ProjectilePool(8);
    pool.fire(WEAPONS.ak47, 0, 0.6, 0, 1, 0, 'npc');
    const hits = pool.step(0.1, {
      peds: [],
      vehicles: [],
      player: { x: 1.5, z: 0 },
      blocked: () => null,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.hitPlayer).toBe(true);
  });
});
