import { describe, expect, it } from 'vitest';
import { VEHICLES, type VehicleKind } from '../../src/data/vehicles';
import {
  computeVehicleCrash,
  testVehicleObbOverlap,
  VehicleCollisionTracker,
  type VehicleCollisionBody,
} from '../../src/systems/vehicle-collisions';

function makeBody(
  id: string,
  kind: VehicleKind,
  overrides: Partial<VehicleCollisionBody> = {},
): VehicleCollisionBody {
  const s = VEHICLES[kind];
  return {
    id,
    kind,
    mass: s.mass,
    x: 0,
    y: s.groundClearance + s.height * 0.5,
    z: 0,
    yaw: 0,
    halfWidth: s.width * 0.5,
    halfLength: s.length * 0.5,
    vx: 0,
    vz: 0,
    ai: false,
    ...overrides,
  };
}

describe('colisiones vehículo-vehículo', () => {
  it('detecta solapamiento OBB entre dos vehículos cercanos e ignora vehículos separados', () => {
    const a = makeBody('a', 'compact', { x: 0, z: 0, yaw: 0 });
    const bNear = makeBody('b', 'compact', { x: 0, z: 2.7, yaw: 0 });
    const bFar = makeBody('c', 'compact', { x: 0, z: 8.0, yaw: 0 });

    const hit = testVehicleObbOverlap(a, bNear);
    expect(hit).not.toBeNull();
    expect(hit!.nz).toBeGreaterThan(0.9);
    expect(testVehicleObbOverlap(a, bFar)).toBeNull();
  });

  it('auto contra moto: empuja la moto sin mandarla a volar', () => {
    const car = makeBody('car', 'compact', { x: 0, z: 0, vz: 12 });
    const moto = makeBody('moto', 'scooter', { x: 0, z: 2.1, vz: 0 });

    const crash = computeVehicleCrash(car, moto, 0, 1);
    expect(crash).not.toBeNull();
    expect(crash!.kind).toBe('car_vs_moto');
    expect(crash!.launchB).not.toBeNull();
    expect(crash!.launchA).not.toBeNull();

    // La moto avanza con el empujón, más lenta que el auto y casi a ras del suelo.
    expect(crash!.launchB!.vz).toBeGreaterThan(5);
    expect(crash!.launchB!.vz).toBeLessThan(12);
    expect(crash!.launchB!.vy).toBeLessThan(1.5);

    // El auto apenas se frena y mantiene su dirección hacia +Z.
    expect(crash!.launchA!.vz).toBeGreaterThan(5);
  });

  it('auto contra auto: ambos rebotan suave en direcciones opuestas', () => {
    const a = makeBody('car-a', 'compact', { x: 0, z: 0, vz: 12 });
    const b = makeBody('car-b', 'car_pickup', { x: 0, z: 2.8, vz: 0 });

    const crash = computeVehicleCrash(a, b, 0, 1);
    expect(crash).not.toBeNull();
    expect(crash!.kind).toBe('car_vs_car');
    expect(crash!.launchA).not.toBeNull();
    expect(crash!.launchB).not.toBeNull();

    expect(crash!.launchA!.vz).toBeLessThan(-1);
    expect(crash!.launchA!.vz).toBeGreaterThan(-8);
    expect(crash!.launchB!.vz).toBeGreaterThan(1);
    expect(crash!.launchB!.vz).toBeLessThan(8);
    expect(crash!.launchA!.vy).toBeLessThan(2);
    expect(crash!.launchB!.vy).toBeLessThan(2);
  });

  it('la moto que choca un auto quieto se frena en vez de salir despedida', () => {
    const car = makeBody('car', 'compact');
    const moto = makeBody('moto', 'moto_sport', { z: -2.4, vz: 15 });
    const launch = computeVehicleCrash(moto, car, 0, 1)!.launchA!;
    expect(Math.abs(launch.vz)).toBeLessThan(3);
    expect(launch.vy).toBeLessThan(1.5);
  });

  it('ignora roces lentos por debajo de la velocidad mínima de choque', () => {
    const a = makeBody('a', 'compact', { x: 0, z: 0, vz: 1.0 });
    const b = makeBody('b', 'compact', { x: 0, z: 2.7, vz: 0 });
    expect(computeVehicleCrash(a, b, 0, 1)).toBeNull();
  });

  it('el tracker ignora pares IA-vs-IA y aplica enfriamiento por par', () => {
    const tracker = new VehicleCollisionTracker();
    const ai1 = makeBody('ai-1', 'compact', { x: 0, z: 0, vz: 10, ai: true });
    const ai2 = makeBody('ai-2', 'scooter', { x: 0, z: 2.0, vz: 0, ai: true });
    expect(tracker.detect([ai1, ai2], 1 / 60)).toHaveLength(0);

    const playerCar = makeBody('player-car', 'compact', { x: 0, z: 0, vz: 12, ai: false });
    const trafficMoto = makeBody('traffic-moto', 'scooter', { x: 0, z: 2.0, vz: 0, ai: true });

    const first = tracker.detect([playerCar, trafficMoto], 1 / 60);
    expect(first).toHaveLength(1);
    expect(first[0]!.kind).toBe('car_vs_moto');

    // En el siguiente paso inmediato no vuelve a disparar el mismo par.
    const second = tracker.detect([playerCar, trafficMoto], 1 / 60);
    expect(second).toHaveLength(0);

    // Tras pasar el enfriamiento, vuelve a poder detectar si siguen chocando.
    const afterCooldown = tracker.detect([playerCar, trafficMoto], 0.5);
    expect(afterCooldown).toHaveLength(1);
  });
});
