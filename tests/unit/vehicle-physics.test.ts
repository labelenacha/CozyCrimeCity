import { describe, expect, it } from 'vitest';
import { VEHICLES, type VehicleKind } from '../../src/data/vehicles';
import { Vehicle } from '../../src/entities/vehicle';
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
    '%s estacionado queda quieto aunque lo empujen de lado, y arranca al acelerar',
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
      step({ throttle: 1, steer: 0, handbrake: false }, 120);
      expect(Math.hypot(v.currentPos.x - start.x, v.currentPos.z - start.z)).toBeGreaterThan(3);
      // Mira hacia -Z (yaw = PI): debe avanzar hacia allá, no quedarse ni retroceder.
      expect(v.currentPos.z).toBeLessThan(start.z - 3);
    },
  );

  it('la rigidez lateral de las llantas no pasa de 1 (más que eso sobrecorrige en Rapier)', () => {
    for (const spec of Object.values(VEHICLES)) {
      expect(spec.grip).toBeLessThanOrEqual(1);
      expect(spec.driftGrip).toBeLessThanOrEqual(1);
    }
  });
});
