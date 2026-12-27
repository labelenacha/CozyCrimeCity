import { describe, expect, it } from 'vitest';
import { FLIGHT, VEHICLES, type VehicleKind } from '../../src/data/vehicles';
import { Vehicle } from '../../src/entities/vehicle';
import { VehicleCollisionTracker } from '../../src/systems/vehicle-collisions';
import { createPhysicsWorld } from '../../src/world/physics';

const DT = 1 / 60;

/** Vehículo suelto sobre un piso plano, con la física real de Rapier a 60 pasos/s. */
async function flatGround(kind: VehicleKind) {
  const { rapier, world } = await createPhysicsWorld();
  world.timestep = DT;
  world.createCollider(rapier.ColliderDesc.cuboid(200, 0.1, 200).setTranslation(0, -0.1, 0));
  const v = new Vehicle(rapier, world, { id: 'v', kind, x: 0, z: 0, yaw: Math.PI, color: '#fff', hasDriver: false });
  const step = (input: Parameters<Vehicle['update']>[0], n: number) => {
    for (let i = 0; i < n; i++) {
      v.update(input, DT);
      world.step();
      v.syncFromPhysics();
    }
  };
  return { v, step };
}

describe('física de vehículos (Rapier)', () => {
  it.each(['scooter', 'compact'] as const)(
    '%s estacionado queda quieto aunque lo empujen de lado, y arranca rápido al acelerar',
    async (kind) => {
      const { v, step } = await flatGround(kind);
      step(null, 60);
      // Empujón lateral (como un roce del jugador o un peatón).
      v.body.applyImpulse({ x: v.spec.mass * 0.3, y: 0, z: 0 }, true);
      step(null, 120);
      // Sin vaivén lateral: la rigidez lateral > ~2 hacía oscilar el chasis a ±0,7 m/s cada paso.
      expect(Math.abs(v.body.linvel().x)).toBeLessThan(0.05);
      expect(Math.abs(v.body.angvel().z)).toBeLessThan(0.05);

      const start = { ...v.currentPos };
      // En solo 1 segundo (60 pasos) ya debe haber tomado buena velocidad inicial.
      step({ throttle: 1, steer: 0, handbrake: false }, 60);
      expect(Math.hypot(v.currentPos.x - start.x, v.currentPos.z - start.z)).toBeGreaterThan(4.5);
      // Mira hacia -Z (yaw = PI): debe avanzar hacia allá, no quedarse ni retroceder.
      expect(v.currentPos.z).toBeLessThan(start.z - 4.5);
    },
  );

  it('auto chocando con una moto la empuja sin levantarla del suelo', async () => {
    const { rapier, world } = await createPhysicsWorld();
    world.timestep = DT;
    world.createCollider(rapier.ColliderDesc.cuboid(200, 0.1, 200).setTranslation(0, -0.1, 0));
    const car = new Vehicle(rapier, world, { id: 'car', kind: 'compact', x: 0, z: 0, yaw: 0, color: '#fff', hasDriver: false });
    const moto = new Vehicle(rapier, world, { id: 'moto', kind: 'scooter', x: 0, z: 5, yaw: 0, color: '#ff0', hasDriver: false });
    const tracker = new VehicleCollisionTracker();

    // Asentar ambos vehículos.
    for (let i = 0; i < 20; i++) {
      car.update(null, DT);
      moto.update(null, DT);
      world.step();
      car.syncFromPhysics();
      moto.syncFromPhysics();
    }

    const restY = moto.currentPos.y;
    let maxMotoY = restY;
    let crashed = false;
    for (let i = 0; i < 120; i++) {
      const carPre = car.body.linvel();
      const motoPre = moto.body.linvel();
      car.update({ throttle: 1, steer: 0, handbrake: false }, DT);
      moto.update(null, DT);
      world.step();
      car.syncFromPhysics();
      moto.syncFromPhysics();

      const events = tracker.detect(
        [
          {
            id: car.id, kind: car.kind, mass: car.spec.mass,
            x: car.currentPos.x, y: car.currentPos.y, z: car.currentPos.z, yaw: car.yaw,
            halfWidth: car.spec.width * 0.5, halfLength: car.spec.length * 0.5,
            vx: carPre.x, vz: carPre.z, ai: false,
          },
          {
            id: moto.id, kind: moto.kind, mass: moto.spec.mass,
            x: moto.currentPos.x, y: moto.currentPos.y, z: moto.currentPos.z, yaw: moto.yaw,
            halfWidth: moto.spec.width * 0.5, halfLength: moto.spec.length * 0.5,
            vx: motoPre.x, vz: motoPre.z, ai: false,
          },
        ],
        DT,
      );
      for (const e of events) {
        crashed = true;
        if (e.launchA) car.launchCrash(e.launchA);
        if (e.launchB) moto.launchCrash(e.launchB);
      }
      if (moto.currentPos.y > maxMotoY) maxMotoY = moto.currentPos.y;
    }

    expect(crashed).toBe(true);
    // Se desplaza hacia +Z, pero apenas se despega del suelo.
    expect(maxMotoY - restY).toBeLessThan(0.5);
    expect(moto.currentPos.z).toBeGreaterThan(6);
  });

  it('auto chocando con otro auto hace que ambos reboten suave', async () => {
    const { rapier, world } = await createPhysicsWorld();
    world.timestep = DT;
    world.createCollider(rapier.ColliderDesc.cuboid(200, 0.1, 200).setTranslation(0, -0.1, 0));
    const a = new Vehicle(rapier, world, { id: 'a', kind: 'compact', x: 0, z: 0, yaw: 0, color: '#fff', hasDriver: false });
    const b = new Vehicle(rapier, world, { id: 'b', kind: 'compact', x: 0, z: 6, yaw: 0, color: '#0ff', hasDriver: false });
    const tracker = new VehicleCollisionTracker();

    for (let i = 0; i < 20; i++) {
      a.update(null, DT);
      b.update(null, DT);
      world.step();
      a.syncFromPhysics();
      b.syncFromPhysics();
    }

    let crashed = false;
    let aReboundVelZ = 0;
    let bLaunchVelZ = 0;
    for (let i = 0; i < 120; i++) {
      const aPre = a.body.linvel();
      const bPre = b.body.linvel();
      a.update(crashed ? null : { throttle: 1, steer: 0, handbrake: false }, DT);
      b.update(null, DT);
      world.step();
      a.syncFromPhysics();
      b.syncFromPhysics();

      const events = tracker.detect(
        [
          {
            id: a.id, kind: a.kind, mass: a.spec.mass,
            x: a.currentPos.x, y: a.currentPos.y, z: a.currentPos.z, yaw: a.yaw,
            halfWidth: a.spec.width * 0.5, halfLength: a.spec.length * 0.5,
            vx: aPre.x, vz: aPre.z, ai: false,
          },
          {
            id: b.id, kind: b.kind, mass: b.spec.mass,
            x: b.currentPos.x, y: b.currentPos.y, z: b.currentPos.z, yaw: b.yaw,
            halfWidth: b.spec.width * 0.5, halfLength: b.spec.length * 0.5,
            vx: bPre.x, vz: bPre.z, ai: false,
          },
        ],
        DT,
      );
      for (const e of events) {
        crashed = true;
        if (e.launchA) a.launchCrash(e.launchA);
        if (e.launchB) b.launchCrash(e.launchB);
        aReboundVelZ = a.body.linvel().z;
        bLaunchVelZ = b.body.linvel().z;
      }
    }

    expect(crashed).toBe(true);
    // Rebotan en direcciones opuestas, sin salir disparados.
    expect(aReboundVelZ).toBeLessThan(-1);
    expect(aReboundVelZ).toBeGreaterThan(-8);
    expect(bLaunchVelZ).toBeGreaterThan(1);
    expect(bLaunchVelZ).toBeLessThan(8);
  });

  it('la rigidez lateral de las llantas no pasa de 1 (más que eso sobrecorrige en Rapier)', () => {
    for (const spec of Object.values(VEHICLES)) {
      expect(spec.grip).toBeLessThanOrEqual(1);
      expect(spec.driftGrip).toBeLessThanOrEqual(1);
    }
  });

  it.each(['tank', 'quad', 'moto_military', 'plane'] as const)('%s de la base reposa a la altura de su modelo y anda', async (kind) => {
    const { v, step } = await flatGround(kind);
    step(null, 120);
    expect(Math.abs(v.currentPos.y - v.restHeight)).toBeLessThan(0.17);
    step({ throttle: 1, steer: 0, handbrake: false }, 120);
    expect(v.currentPos.z).toBeLessThan(-4);
    expect(v.airborne).toBe(false);
  });

  it('la avioneta con piloto despega, y al bajarse el piloto vuelve a la física normal', async () => {
    const { rapier, world } = await createPhysicsWorld();
    world.timestep = DT;
    world.createCollider(rapier.ColliderDesc.cuboid(300, 0.1, 300).setTranslation(0, -0.1, 0));
    const v = new Vehicle(rapier, world, { id: 'p', kind: 'plane', x: 0, z: 0, yaw: 0, color: '#fff', hasDriver: false });
    const sky = { halfX: 290, halfZ: 290, groundAt: () => ({ y: 0, landable: true }) };
    const fly = (stick: { x: number; z: number } | null, n: number) => {
      for (let i = 0; i < n; i++) {
        v.fly(stick, DT, sky);
        world.step();
        v.syncFromPhysics();
      }
    };
    fly({ x: 0, z: 1 }, 600);
    expect(v.airborne).toBe(true);
    expect(v.currentPos.y - v.restHeight).toBeCloseTo(FLIGHT.cruise, 0);
    expect(v.currentPos.z).toBeGreaterThan(60);
    fly({ x: 1, z: 0 }, 180);
    expect(v.yaw).toBeCloseTo(Math.PI / 2, 1);
    fly(null, 900);
    expect(v.airborne).toBe(false);
    v.update(null, DT);
    expect(v.body.gravityScale()).toBe(1);
  });
});
