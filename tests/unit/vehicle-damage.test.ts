import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../../src/data/vehicles';
import {
  VEHICLE_DAMAGE,
  applyVehicleImpact,
  computeExplosionVehicleEffects,
  computeVehicleCrashDamage,
  computeWallImpact,
  createVehicleDamage,
  engineWorldPosition,
  resetVehicleDamage,
  stepVehicleDamage,
  worldPointToVehicleLocal,
} from '../../src/systems/vehicle-damage';

describe('vehicle-damage', () => {
  it('progresa de intacto → humo suave → humo denso → ardiendo (humo rojo/fuego) → explotado', () => {
    const state = createVehicleDamage('compact');
    expect(state.stage).toBe('intact');
    expect(state.hp).toBe(VEHICLE_DAMAGE.carMaxHp);

    const maxHp = VEHICLE_DAMAGE.carMaxHp;

    // Choque leve: abolla pero sigue intacto si queda > 68% HP.
    const r1 = applyVehicleImpact(state, {
      damage: maxHp * 0.15,
      lx: 0,
      ly: 0,
      lz: 1.4,
      nx: 0,
      ny: 0,
      nz: -1,
      radius: 0.6,
      depth: 0.1,
    });
    expect(r1.stage).toBe('intact');
    expect(state.dents).toHaveLength(1);
    expect(state.dentVersion).toBe(1);

    // Más daño: empieza a salir humo suave del motor (<= 68% HP).
    const r2 = applyVehicleImpact(state, {
      damage: maxHp * 0.25,
      lx: 0.5,
      ly: 0,
      lz: 1.2,
      nx: -1,
      ny: 0,
      nz: 0,
      radius: 0.7,
      depth: 0.12,
    });
    expect(r2.stage).toBe('smoke_light');
    expect(state.dents).toHaveLength(2);

    // Más daño: humo gris denso (<= 42% HP).
    const r3 = applyVehicleImpact(state, {
      damage: maxHp * 0.25,
      lx: -0.5,
      ly: 0,
      lz: 1.1,
      nx: 1,
      ny: 0,
      nz: 0,
      radius: 0.7,
      depth: 0.14,
    });
    expect(r3.stage).toBe('smoke_heavy');

    // Más daño: empieza a arder con fuego y humo rojo e inicia la cuenta regresiva (<= burningRatio).
    const r4 = applyVehicleImpact(state, {
      damage: maxHp * 0.25,
      lx: 0,
      ly: 0,
      lz: 1.3,
      nx: 0,
      ny: 0,
      nz: -1,
      radius: 0.8,
      depth: 0.16,
    });
    expect(r4.stage).toBe('burning');
    expect(r4.justIgnited).toBe(true);
    expect(state.burnTimer).toBeCloseTo(VEHICLE_DAMAGE.burnDuration);

    // Arde durante unos segundos sin explotar todavía.
    expect(stepVehicleDamage(state, VEHICLE_DAMAGE.burnDuration * 0.5)).toBe(false);
    expect(state.stage).toBe('burning');

    // Al cumplirse el tiempo, explota.
    expect(stepVehicleDamage(state, VEHICLE_DAMAGE.burnDuration * 0.6)).toBe(true);
    expect(state.stage).toBe('exploded');
    expect(state.hp).toBe(0);
    expect(state.wreckSmokeTimer).toBeGreaterThan(0);

    // No vuelve a explotar en pasos siguientes.
    expect(stepVehicleDamage(state, 1.0)).toBe(false);

    // Al reiniciar se restauran la vida y las abolladuras.
    resetVehicleDamage(state);
    expect(state.stage).toBe('intact');
    expect(state.hp).toBe(state.maxHp);
    expect(state.dents).toHaveLength(0);
  });

  it('detecta choques contra muros a partir del cambio brusco de velocidad y calcula abolladura local', () => {
    const spec = VEHICLES.compact;
    // Frenada suave: no cuenta como choque contra muro.
    expect(computeWallImpact(0, 5, 0, 3, 0, spec)).toBeNull();

    // Auto mirando a +Z (yaw = 0) chocando de frente contra un muro (velocidad pasa de +12 a -2).
    const hit = computeWallImpact(0, 12, 0, -2, 0, spec);
    expect(hit).not.toBeNull();
    expect(hit!.damage).toBeGreaterThan(10);
    // El impacto fue en el frente (+Z) empujando hacia adentro (-Z).
    expect(hit!.lz).toBeGreaterThan(0.5);
    expect(hit!.nz).toBeLessThan(-0.9);
  });

  it('calcula daño mayor para motos que para autos en un choque de distinta masa', () => {
    const car = VEHICLES.compact;
    const moto = VEHICLES.scooter;
    const motoHit = computeVehicleCrashDamage(0.8, moto.mass, car.mass, moto);
    const carHit = computeVehicleCrashDamage(0.8, car.mass, moto.mass, car);
    expect(motoHit.damage).toBeGreaterThan(carHit.damage);
  });

  it('arroja lejos y hacia arriba (como un rebote) a todos los vehículos alrededor al explotar', () => {
    const effects = computeExplosionVehicleEffects('src', 0, 0.6, 0, [
      { id: 'src', kind: 'compact', mass: 650, x: 0, y: 0.6, z: 0, yaw: 0, spec: VEHICLES.compact },
      { id: 'near-east', kind: 'compact', mass: 650, x: 4, y: 0.6, z: 0, yaw: 0, spec: VEHICLES.compact },
      { id: 'near-moto', kind: 'scooter', mass: 160, x: 0, y: 0.5, z: -5, yaw: 0, spec: VEHICLES.scooter },
      { id: 'far-car', kind: 'compact', mass: 650, x: 30, y: 0.6, z: 0, yaw: 0, spec: VEHICLES.compact },
    ]);

    const src = effects.find((e) => e.id === 'src');
    const east = effects.find((e) => e.id === 'near-east');
    const moto = effects.find((e) => e.id === 'near-moto');
    const far = effects.find((e) => e.id === 'far-car');

    expect(src).toBeDefined();
    expect(src!.impulse.vy).toBeGreaterThan(6);

    expect(east).toBeDefined();
    expect(east!.impulse.vx).toBeGreaterThan(10);
    expect(east!.impulse.vy).toBeGreaterThan(6);
    expect(east!.impact).not.toBeNull();
    expect(east!.impact!.damage).toBeGreaterThan(20);

    expect(moto).toBeDefined();
    expect(moto!.impulse.vz).toBeLessThan(-10);
    expect(moto!.impulse.vy).toBeGreaterThan(6);

    // El vehículo lejano fuera del radio no se ve afectado.
    expect(far).toBeUndefined();
  });

  it('ubica el motor en el frente del vehículo según su orientación y transforma coordenadas locales', () => {
    const ep = engineWorldPosition({ x: 10, y: 0.6, z: 5 }, Math.PI / 2, VEHICLES.compact);
    // Mirando a +X (yaw = PI/2), el motor está desplazado en +X.
    expect(ep.x).toBeGreaterThan(10.5);
    expect(ep.z).toBeCloseTo(5, 4);

    const local = worldPointToVehicleLocal(11, 0.6, 5, 10, 0.6, 5, Math.PI / 2);
    expect(local.z).toBeCloseTo(1, 4);
    expect(local.x).toBeCloseTo(0, 4);
  });
});
