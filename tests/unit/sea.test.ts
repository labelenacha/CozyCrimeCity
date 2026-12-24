import { describe, expect, it } from 'vitest';
import { CURB } from '../../src/data/city-pieces';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { COZY_WORLD } from '../../src/data/maps/cozy-world';
import { Vehicle } from '../../src/entities/vehicle';
import { pieceColliders, seaColliders, slabColliders } from '../../src/world/city/colliders';
import { layoutCity } from '../../src/world/city/layout';
import { mapBounds, parseMap } from '../../src/world/city/map';
import { buildCityColliders } from '../../src/world/city/physics';
import { computeSeaProfile, seabedYAt, waterDepthAt } from '../../src/world/city/sea';
import { createPhysicsWorld } from '../../src/world/physics';

const grid = parseMap(COZY_WORLD);
const layout = layoutCity(grid);
const sea = computeSeaProfile(grid)!;

describe('mar transitable con desnivel progresivo y límite', () => {
  it('devuelve null en mapas sin agua (barrio-1) y detecta la costa sur en COZY_WORLD', () => {
    expect(computeSeaProfile(parseMap(BARRIO_1))).toBeNull();
    expect(sea).not.toBeNull();
    expect(sea.shoreZ).toBeCloseTo(36);
    expect(sea.maxZ).toBeCloseTo(48);
    expect(sea.limitZ).toBeGreaterThan(sea.shoreZ + 5);
    expect(sea.limitZ).toBeLessThan(sea.maxZ - 1);
  });

  it('el fondo marino parte al ras de la arena y su pendiente aumenta progresivamente al entrar', () => {
    expect(seabedYAt(sea, sea.shoreZ)).toBeCloseTo(CURB);
    const y0 = seabedYAt(sea, sea.shoreZ);
    const y1 = seabedYAt(sea, sea.shoreZ + 2.5);
    const y2 = seabedYAt(sea, sea.shoreZ + 5.5);
    const yLimit = seabedYAt(sea, sea.limitZ);

    expect(y1).toBeLessThan(y0);
    expect(y2).toBeLessThan(y1);
    expect(yLimit).toBeLessThan(y2);

    // Pendiente creciente por tramo (desnivel que se incrementa al adentrarse).
    const slope1 = (y0 - y1) / 2.5;
    const slope2 = (y1 - y2) / 3.0;
    const slope3 = (y2 - yLimit) / (sea.limitZ - (sea.shoreZ + 5.5));
    expect(slope2).toBeGreaterThan(slope1);
    expect(slope3).toBeGreaterThan(slope2);

    // Al avanzar cubre ruedas y parte inferior del auto (~0,5–0,9 m) sin tapar la cabina/techo.
    const midDepth = waterDepthAt(sea, 0, sea.shoreZ + 5.5);
    const maxDepth = waterDepthAt(sea, 0, sea.limitZ);
    expect(midDepth).toBeGreaterThan(0.4);
    expect(maxDepth).toBeGreaterThan(0.75);
    expect(maxDepth).toBeLessThan(0.95);
    expect(waterDepthAt(sea, 0, sea.shoreZ - 1)).toBe(0);
  });

  it('genera rampas de fondo marino y barrera límite sin muro bloqueando la orilla', () => {
    const seaBoxes = seaColliders(grid, sea);
    expect(seaBoxes.length).toBeGreaterThanOrEqual(4);
    // La última caja es la barrera vertical cuya cara norte coincide con `sea.limitZ`.
    const barrier = seaBoxes[seaBoxes.length - 1]!;
    expect(barrier.center.z - barrier.halfExtents.z).toBeCloseTo(sea.limitZ, 2);

    // Ninguna caja de `pieceColliders` bloquea la orilla del agua (`beach_water` ya no tiene muro).
    const waterPieces = pieceColliders({
      ...layout,
      instances: layout.instances.filter((i) => i.piece === 'beach_water'),
    });
    expect(waterPieces).toHaveLength(0);
  });

  it('un auto puede entrar al mar, bajar por el desnivel, frenarse en el límite y volver a salir a la playa', async () => {
    const { rapier, world } = await createPhysicsWorld();
    buildCityColliders(
      rapier,
      world,
      [...slabColliders(grid), ...seaColliders(grid, sea)],
      mapBounds(grid),
      sea,
    );

    const car = new Vehicle(rapier, world, {
      id: 'sea-test-car',
      kind: 'compact',
      x: 0,
      z: sea.shoreZ - 2.5,
      yaw: 0, // mirando al sur (+Z), hacia el mar
      color: '#f2a699',
      hasDriver: false,
    });
    // Asienta el auto sobre la arena (y = CURB)
    car.body.setTranslation({ x: 0, y: CURB + car.restHeight + 0.05, z: sea.shoreZ - 2.5 }, true);
    car.syncFromPhysics();

    const dt = 1 / 60;
    const stepCar = (throttle: number, steps: number): void => {
      for (let i = 0; i < steps; i++) {
        car.update({ throttle, steer: 0, handbrake: false }, dt);
        const d = waterDepthAt(sea, car.currentPos.x, car.currentPos.z);
        if (d > 0) car.applyWaterDrag(d, dt);
        world.step();
        car.syncFromPhysics();
      }
    };

    // 1. Asentar en la arena
    stepCar(0, 30);
    const yOnSand = car.currentPos.y;

    // 2. Acelerar hacia el mar (+Z) durante 2,5 s: debe cruzar la orilla, bajar de altura y frenarse antes de `limitZ`.
    stepCar(1, 150);
    const zInSea = car.currentPos.z;
    const yInSea = car.currentPos.y;

    expect(zInSea).toBeGreaterThan(sea.shoreZ + 3.5);
    expect(zInSea).toBeLessThan(sea.limitZ);
    expect(yInSea).toBeLessThan(yOnSand - 0.35);

    // 3. Dar marcha atrás (-Z) para volver a la playa: debe poder subir el desnivel y salir del agua.
    stepCar(-1, 240);
    expect(car.currentPos.z).toBeLessThan(sea.shoreZ);
    expect(car.currentPos.y).toBeGreaterThan(yInSea + 0.3);
  });
});
