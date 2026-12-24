import { describe, expect, it } from 'vitest';
import { BARRIO_1_VEHICLES, CAR_KINDS, MOTORCYCLE_KINDS, VEHICLES } from '../../src/data/vehicles';
import { computeDrivingPoseTargets } from '../../src/render/cat-model';
import {
  buildDriveInput,
  computeDriveCommand,
  computeExitCandidates,
  findNearestVehicle,
} from '../../src/systems/driving';

describe('catálogo de vehículos (datos)', () => {
  it('define los 5 autos (incluyendo patrulla) y los 3 diseños de moto con parámetros físicos válidos', () => {
    for (const kind of [...CAR_KINDS, 'police', ...MOTORCYCLE_KINDS] as const) {
      const spec = VEHICLES[kind];
      expect(spec.mass).toBeGreaterThan(0);
      expect(spec.maxSpeed).toBeGreaterThan(spec.maxReverseSpeed);
      expect(spec.engineForce).toBeGreaterThan(0);
      expect(spec.brakeForce).toBeGreaterThan(0);
      expect(spec.grip).toBeGreaterThan(spec.driftGrip);
      expect(spec.seats).toBeGreaterThanOrEqual(1);
      expect(spec.colors.length).toBeGreaterThan(0);
      expect(spec.model).toBeTruthy();
    }
    for (const moto of MOTORCYCLE_KINDS) {
      expect(VEHICLES.compact.mass).toBeGreaterThan(VEHICLES[moto].mass);
      expect(VEHICLES[moto].seats).toBe(1);
    }
    expect(VEHICLES.compact.seats).toBe(2);
    expect(VEHICLES.car_van.seats).toBe(4);
    expect(VEHICLES.police.maxSpeed).toBeGreaterThan(VEHICLES.compact.maxSpeed);
    expect(VEHICLES.car_convertible.maxSpeed).toBeGreaterThan(VEHICLES.compact.maxSpeed);
    expect(VEHICLES.compact.hasRoof).toBe(true);
    expect(VEHICLES.car_van.hasRoof).toBe(true);
    expect(VEHICLES.car_pickup.hasRoof).toBe(true);
    expect(VEHICLES.police.hasRoof).toBe(true);
    expect(VEHICLES.car_convertible.hasRoof).toBe(false);
    for (const moto of MOTORCYCLE_KINDS) expect(VEHICLES[moto].hasRoof).toBe(false);
    expect(VEHICLES.moto_sport.maxSpeed).toBeGreaterThan(VEHICLES.scooter.maxSpeed);
    expect(VEHICLES.moto_cruiser.mass).toBeGreaterThan(VEHICLES.scooter.mass);
  });

  it('barrio-1 tiene autos estacionados y los 3 diseños de moto listos para probar', () => {
    expect(BARRIO_1_VEHICLES.length).toBeGreaterThanOrEqual(5);
    expect(BARRIO_1_VEHICLES.some((v) => v.kind === 'compact' && !v.hasDriver)).toBe(true);
    expect(BARRIO_1_VEHICLES.some((v) => v.kind === 'compact' && v.hasDriver)).toBe(true);
    for (const moto of MOTORCYCLE_KINDS) {
      expect(BARRIO_1_VEHICLES.some((v) => v.kind === moto && !v.hasDriver)).toBe(true);
    }
  });
});

describe('lógica pura de conducción', () => {
  const dt = 1 / 60;
  const compact = VEHICLES.compact;

  it('mapea teclado (WASD) y botones táctiles de acelerador/freno', () => {
    // Teclado: W (+y) acelera, A (-x) gira izquierda (+steer).
    expect(buildDriveInput({ x: -1, y: 1 }, false, false, false)).toEqual({
      throttle: 1,
      steer: 1,
      handbrake: false,
    });
    // Táctil: botón acelerar domina sobre move.y y joystick X gira a la derecha (-steer).
    expect(buildDriveInput({ x: 0.8, y: 0 }, true, false, false)).toEqual({
      throttle: 1,
      steer: -0.8,
      handbrake: false,
    });
    // Botón freno + freno de mano.
    expect(buildDriveInput({ x: 0, y: 0 }, false, true, true)).toEqual({
      throttle: -1,
      steer: 0,
      handbrake: true,
    });
  });

  it('acelera hacia adelante con mayor empuje inicial y limita el empuje al llegar a maxSpeed', () => {
    const launch = computeDriveCommand({ throttle: 1, steer: 0, handbrake: false }, 0, compact, dt, 0);
    const midSpeed = computeDriveCommand(
      { throttle: 1, steer: 0, handbrake: false },
      compact.maxSpeed * 0.5,
      compact,
      dt,
      0,
    );
    expect(launch.engineForce).toBeGreaterThan(midSpeed.engineForce);
    expect(launch.brakeForce).toBe(0);

    const capped = computeDriveCommand(
      { throttle: 1, steer: 0, handbrake: false },
      compact.maxSpeed + 0.5,
      compact,
      dt,
      0,
    );
    expect(capped.engineForce).toBe(0);
  });

  it('frena antes de pasar a marcha atrás cuando avanza rápido', () => {
    const braking = computeDriveCommand({ throttle: -1, steer: 0, handbrake: false }, 5, compact, dt, 0);
    expect(braking.brakeForce).toBe(compact.brakeForce);
    expect(braking.engineForce).toBe(0);

    const reversing = computeDriveCommand({ throttle: -1, steer: 0, handbrake: false }, 0, compact, dt, 0);
    expect(reversing.engineForce).toBeLessThan(0);
    expect(reversing.brakeForce).toBe(0);
  });

  it('reduce el agarre lateral al usar freno de mano (derrape leve)', () => {
    const normal = computeDriveCommand({ throttle: 1, steer: 0.2, handbrake: false }, 4, compact, dt, 0);
    const drift = computeDriveCommand({ throttle: 0, steer: 1, handbrake: true }, 7, compact, dt, 0);
    expect(normal.sideFriction).toBe(compact.grip);
    expect(normal.isDrifting).toBe(false);
    expect(drift.sideFriction).toBe(compact.driftGrip);
    expect(drift.isDrifting).toBe(true);
  });

  it('atenúa ligeramente el giro máximo a alta velocidad', () => {
    let lowSpeedSteer = 0;
    let highSpeedSteer = 0;
    for (let i = 0; i < 60; i++) {
      lowSpeedSteer = computeDriveCommand({ throttle: 1, steer: 1, handbrake: false }, 1, compact, dt, lowSpeedSteer).steerAngle;
      highSpeedSteer = computeDriveCommand({ throttle: 1, steer: 1, handbrake: false }, compact.maxSpeed, compact, dt, highSpeedSteer).steerAngle;
    }
    expect(lowSpeedSteer).toBeGreaterThan(highSpeedSteer);
    expect(highSpeedSteer).toBeGreaterThan(0.2);
  });
});

describe('interacción y robo de vehículos', () => {
  it('encuentra el vehículo más cercano dentro del radio de interacción', () => {
    const vehicles = [
      { id: 'far', x: 10, y: 0, z: 0 },
      { id: 'near', x: 1.5, y: 0.4, z: 0.5 },
      { id: 'closer', x: 0.9, y: 0.4, z: 0 },
    ];
    expect(findNearestVehicle({ x: 0, y: 0.15, z: 0 }, vehicles)?.id).toBe('closer');
    expect(findNearestVehicle({ x: 50, y: 0.15, z: 50 }, vehicles)).toBeNull();
  });

  it('calcula 4 puntos candidatos de salida alrededor del vehículo según yaw', () => {
    const candidates = computeExitCandidates({ x: 0, y: 0, z: 0 }, 0, VEHICLES.compact);
    expect(candidates).toHaveLength(4);
    // Con yaw = 0 (+Z frente), los dos primeros son izquierda (+X) y derecha (-X).
    expect(candidates[0]!.x).toBeGreaterThan(1);
    expect(candidates[1]!.x).toBeLessThan(-1);
    expect(candidates[2]!.z).toBeLessThan(-1);
    expect(candidates[3]!.z).toBeGreaterThan(1);
  });
});

describe('pose sentada y giro de brazos al conducir', () => {
  it('en el descapotable apoya ambas manos simétricas al volante en recto y gira a derecha/izquierda', () => {
    const straight = computeDrivingPoseTargets('car_convertible', 0, 0);
    // Simetría en recto (+X = izquierda del gato, -X = derecha).
    expect(straight.leftHand.x).toBeGreaterThan(0);
    expect(straight.rightHand.x).toBeCloseTo(-straight.leftHand.x, 5);
    expect(straight.leftHand.y).toBeCloseTo(straight.rightHand.y, 5);
    expect(straight.leftHand.z).toBeCloseTo(straight.rightHand.z, 5);
    expect(straight.spineYaw).toBe(0);

    // Girar a la derecha (steerNorm = -1): el promedio de brazos se desplaza a -X (derecha),
    // la mano izquierda sube hacia la parte superior derecha y la derecha baja.
    const right = computeDrivingPoseTargets('car_convertible', -1, -0.64);
    const rightAvgX = (right.leftHand.x + right.rightHand.x) * 0.5;
    expect(rightAvgX).toBeLessThan(-0.04);
    expect(right.leftHand.x).toBeLessThan(straight.leftHand.x);
    expect(right.leftHand.y).toBeGreaterThan(right.rightHand.y);
    expect(right.spineYaw).toBeLessThan(0);
    expect(right.headYaw).toBeLessThan(0);

    // Girar a la izquierda (steerNorm = +1): el promedio de brazos se desplaza a +X (izquierda),
    // la mano derecha sube hacia la parte superior izquierda y la izquierda baja.
    const left = computeDrivingPoseTargets('car_convertible', 1, 0.64);
    const leftAvgX = (left.leftHand.x + left.rightHand.x) * 0.5;
    expect(leftAvgX).toBeGreaterThan(0.04);
    expect(left.rightHand.x).toBeGreaterThan(straight.rightHand.x);
    expect(left.rightHand.y).toBeGreaterThan(left.leftHand.y);
    expect(left.spineYaw).toBeGreaterThan(0);
    expect(left.headYaw).toBeGreaterThan(0);
  });

  it('en motos las manos siguen el giro del manubrio a izquierda y derecha', () => {
    for (const moto of MOTORCYCLE_KINDS) {
      const straight = computeDrivingPoseTargets(moto, 0, 0);
      expect(straight.leftHand.x).toBeCloseTo(-straight.rightHand.x, 5);

      const right = computeDrivingPoseTargets(moto, -1, -0.6);
      // Al girar a la derecha (steerAngle < 0), el puño izquierdo avanza (+Z) y el derecho retrocede (-Z).
      expect(right.leftHand.z).toBeGreaterThan(right.rightHand.z);
      expect(right.spineYaw).toBeLessThan(0);

      const left = computeDrivingPoseTargets(moto, 1, 0.6);
      // Al girar a la izquierda (steerAngle > 0), el puño derecho avanza (+Z) y el izquierdo retrocede (-Z).
      expect(left.rightHand.z).toBeGreaterThan(left.leftHand.z);
      expect(left.spineYaw).toBeGreaterThan(0);
    }
  });
});
