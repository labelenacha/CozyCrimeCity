import { describe, expect, it } from 'vitest';
import { FLIGHT } from '../../src/data/vehicles';
import { COZY_WORLD } from '../../src/data/maps/cozy-world';
import { createFlight, stepFlight, type FlightState, type FlightWorld } from '../../src/systems/flying';
import { boxAabb, pieceColliders, slabColliders } from '../../src/world/city/colliders';
import { layoutCity } from '../../src/world/city/layout';
import { mapBounds, parseMap } from '../../src/world/city/map';
import { computeSeaProfile, waterDepthAt } from '../../src/world/city/sea';

const DT = 1 / 60;
const flat: FlightWorld = { halfX: 500, halfZ: 500, groundAt: () => ({ y: 0, landable: true }) };
const run = (s: FlightState, stick: { x: number; z: number } | null, seconds: number, world = flat, each?: () => void): void => {
  for (let i = 0; i < seconds * 60; i++) {
    stepFlight(s, stick, DT, world);
    each?.();
  }
};

describe('vuelo de la avioneta', () => {
  it('toma velocidad en tierra, sube de a poco y se mantiene a la altura de crucero', () => {
    const s = createFlight(0, 0, 0, 0);
    run(s, { x: 0, z: 1 }, 1);
    expect(s.airborne).toBe(false);
    let maxStep = 0;
    let last = s.y;
    run(s, { x: 0, z: 1 }, 12, flat, () => {
      maxStep = Math.max(maxStep, s.y - last);
      last = s.y;
    });
    expect(maxStep / DT).toBeLessThanOrEqual(FLIGHT.climbRate + 1e-6);
    expect(s.y).toBeCloseTo(FLIGHT.cruise, 1);
    run(s, { x: 1, z: 0 }, 5);
    expect(s.y).toBeCloseTo(FLIGHT.cruise, 1);
    expect(s.yaw).toBeCloseTo(Math.PI / 2, 1);
  });

  it('al soltar el stick planea, baja suave, aterriza y se detiene', () => {
    const s = createFlight(0, 0, 0, 0);
    run(s, { x: 0, z: 1 }, 12);
    let fastest = 0;
    run(s, null, 15, flat, () => (fastest = Math.min(fastest, s.vy)));
    expect(fastest).toBeGreaterThanOrEqual(-FLIGHT.descendRate - 1e-6);
    expect(s).toMatchObject({ airborne: false, speed: 0 });
    expect(s.y).toBeCloseTo(0, 1);
  });

  it('en la ciudad real nunca atraviesa edificios y siempre termina aterrizando fuera del mar', () => {
    const grid = parseMap(COZY_WORLD);
    const sea = computeSeaProfile(grid);
    const boxes = [...slabColliders(grid), ...pieceColliders(layoutCity(grid))].map((b) => ({ b, a: boxAabb(b) }));
    const world: FlightWorld = {
      ...mapBounds(grid),
      groundAt: (x, z) => {
        let y = 0;
        for (const { b, a } of boxes) if (Math.abs(x - b.center.x) <= a.hx && Math.abs(z - b.center.z) <= a.hz) y = Math.max(y, b.center.y + a.hy);
        return { y, landable: waterDepthAt(sea, x, z) <= 0 };
      },
    };
    const times: number[] = [];
    for (let i = 0; i < 48; i++) {
      const s = createFlight(((i % 8) - 3.5) * 21, FLIGHT.cruise, (Math.floor(i / 8) - 2.5) * 15, i * 0.9);
      s.airborne = true;
      s.speed = FLIGHT.maxSpeed;
      let t = 0;
      while (s.airborne && t < 180) {
        stepFlight(s, null, DT, world);
        t += DT;
        expect(s.y, `vuelo ${i}`).toBeGreaterThan(world.groundAt(s.x, s.z).y - 0.16); // un cordón
        expect(Math.abs(s.x)).toBeLessThan(world.halfX);
        expect(Math.abs(s.z)).toBeLessThan(world.halfZ);
      }
      expect(s.airborne, `vuelo ${i} no aterrizó`).toBe(false);
      expect(world.groundAt(s.x, s.z).landable).toBe(true);
      times.push(t);
    }
    times.sort((a, b) => a - b);
    console.info(`aterrizaje: ${times.map((t) => t.toFixed(0)).join(' ')} s`);
  }, 30_000);
});
