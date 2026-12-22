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

describe('colisiones vehículo-vehículo estilo GTA', () => {
  it('detecta solapamiento OBB entre dos vehículos cercanos e ignora vehículos separados', () => {
    const a = makeBody('a', 'compact', { x: 0, z: 0, yaw: 0 });
    const bNear = makeBody('b', 'compact', { x: 0, z: 2.7, yaw: 0 });
    const bFar = makeBody('c', 'compact', { x: 0, z: 8.0, yaw: 0 });

    const hit = testVehicleObbOverlap(a, bNear);
    expect(hit).not.toBeNull();
    expect(hit!.nz).toBeGreaterThan(0.9);
    expect(testVehicleObbOverlap(a, bFar)).toBeNull();
  });

  it('auto contra moto: la moto sale disparada por los aires con giro', () => {
    const car = makeBody('car', 'compact', { x: 0, z: 0, vz: 12 });
    const moto = makeBody('moto', 'scooter', { x: 0, z: 2.1, vz: 0 });

    const crash = computeVehicleCrash(car, moto, 0, 1);
    expect(crash).not.toBeNull();
    expect(crash!.kind).toBe('car_vs_moto');
    expect(crash!.launchB).not.toBeNull();
    expect(crash!.launchA).not.toBeNull();

    // La moto sale disparada con mucha velocidad horizontal, salto alto y giro.
    const motoSpeed = Math.hypot(crash!.launchB!.vx, crash!.launchB!.vz);
    expect(motoSpeed).toBeGreaterThan(15);
    expect(crash!.launchB!.vy).toBeGreaterThan(6);
    expect(Math.hypot(crash!.launchB!.ax, crash!.launchB!.ay, crash!.launchB!.az)).toBeGreaterThan(6);
    expect(crash!.launchB!.vz).toBeGreaterThan(10);

    // El auto apenas se frena y mantiene su dirección hacia +Z.
    expect(crash!.launchA!.vz).toBeGreaterThan(5);
  });

  it('auto contra auto: ambos autos salen disparados en direcciones opuestas con salto', () => {
    const a = makeBody('car-a', 'compact', { x: 0, z: 0, vz: 12 });
    const b = makeBody('car-b', 'car_pickup', { x: 0, z: 2.8, vz: 0 });

    const crash = computeVehicleCrash(a, b, 0, 1);
    expect(crash).not.toBeNull();
    expect(crash!.kind).toBe('car_vs_car');
    expect(crash!.launchA).not.toBeNull();
    expect(crash!.launchB).not.toBeNull();

    // Ambos autos salen despedidos con fuerza y salto vertical.
    const speedA = Math.hypot(crash!.launchA!.vx, crash!.launchA!.vz);
    const speedB = Math.hypot(crash!.launchB!.vx, crash!.launchB!.vz);
    expect(speedA).toBeGreaterThan(8);
    expect(speedB).toBeGreaterThan(8);
    expect(crash!.launchA!.vy).toBeGreaterThan(3.5);
    expect(crash!.launchB!.vy).toBeGreaterThan(3.5);
    // Direcciones opuestas en Z.
    expect(crash!.launchA!.vz).toBeLessThan(-5);
    expect(crash!.launchB!.vz).toBeGreaterThan(5);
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
