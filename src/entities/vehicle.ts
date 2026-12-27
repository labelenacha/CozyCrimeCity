import type RAPIER from '@dimforge/rapier3d-compat';
import {
  computeDriveCommand,
  computeExitCandidates,
  type DriveInput,
} from '../systems/driving';
import { createFlight, stepFlight, type FlightState, type FlightWorld } from '../systems/flying';
import type { GroundVec } from '../core/iso';
import type { VehicleLaunchImpulse } from '../systems/vehicle-collisions';
import {
  applyVehicleImpact,
  createVehicleDamage,
  engineWorldPosition,
  resetVehicleDamage,
  stepVehicleDamage,
  type VehicleDamageState,
  type VehicleImpactInput,
  type VehicleImpactResult,
} from '../systems/vehicle-damage';
import { VEHICLES, type Vec3Like, type VehicleKind, type VehicleSpawnDef, type VehicleSpec } from '../data/vehicles';
import type { CarPose } from '../net/protocol';
import type { Rapier } from '../world/physics';

export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type Occupancy = 'none' | 'npc' | 'player';

const IDLE_INPUT: DriveInput = { throttle: 0, steer: 0, handbrake: false };

/**
 * Vehículo físico sobre el controlador de vehículos por raycast de Rapier
 * (`DynamicRayCastVehicleController`): aceleración, freno, marcha atrás,
 * derrape leve y choques con rebote.
 */
/** Velocidad vertical del saltito al recibir un empujón (m/s). */
const NUDGE_HOP = 1.5;

export class Vehicle {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly spec: VehicleSpec;
  readonly color: string;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.DynamicRayCastVehicleController;

  occupiedBy: Occupancy;
  readonly previousPos: Vec3Like;
  readonly currentPos: Vec3Like;
  readonly previousQuat: QuatLike;
  readonly currentQuat: QuatLike;

  steerAngle = 0;
  wheelSpin = 0;
  speed = 0;
  isDrifting = false;
  readonly spawn: VehicleSpawnDef;
  /** Cuerpo cinemático: lo maneja el tráfico o, en línea, lo simula otro jugador. */
  ai = false;
  /** Está en el mundo (false = guardado en el pool, sin colisiones ni dibujo). */
  active = true;
  /** Segundos restantes de vuelo/derrape libre tras un choque fuerte (estilo GTA). */
  crashTimer = 0;
  /** Estado de daño, abolladuras, humo/fuego y explosión del vehículo. */
  readonly damage: VehicleDamageState;
  /** Vuelo en curso (avioneta con piloto); `null` = física normal de ruedas. */
  private flight: FlightState | null = null;
  private pitch = 0;
  private roll = 0;
  private rapier: Rapier;

  constructor(rapier: Rapier, world: RAPIER.World, spawn: VehicleSpawnDef) {
    this.id = spawn.id;
    this.kind = spawn.kind;
    this.spec = VEHICLES[spawn.kind];
    this.color = spawn.color;
    this.occupiedBy = spawn.hasDriver ? 'npc' : 'none';
    this.spawn = spawn;
    this.damage = createVehicleDamage(spawn.kind);
    this.rapier = rapier;

    const s = this.spec;
    // Altura inicial del centro del chasis sobre el suelo.
    const startY = s.groundClearance + s.height * 0.5 + 0.08;
    const halfYaw = spawn.yaw * 0.5;
    const rot = { x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) };

    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, startY, spawn.z)
        .setRotation(rot)
        .setLinearDamping(0.12)
        .setAngularDamping(1.6)
        .setCanSleep(false),
    );

    const hx = s.width * 0.5;
    const hy = s.height * 0.5;
    const hz = s.length * 0.5;
    // Colisionador con rebote amable (restitution) para choques caricaturescos.
    this.collider = world.createCollider(
      rapier.ColliderDesc.cuboid(hx, hy, hz)
        .setMass(s.mass)
        .setRestitution(s.restitution)
        .setFriction(0.25),
      this.body,
    );

    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    // 4 ruedas físicas (incluso en scooter, con trocha angosta estabilizada para no volcar).
    const connY = -hy + 0.04;
    const wheelPositions: readonly Vec3Like[] = [
      { x: -s.trackHalfWidth, y: connY, z: s.frontAxleZ }, // 0: delantera izq
      { x: s.trackHalfWidth, y: connY, z: s.frontAxleZ }, // 1: delantera der
      { x: -s.trackHalfWidth, y: connY, z: s.rearAxleZ }, // 2: trasera izq
      { x: s.trackHalfWidth, y: connY, z: s.rearAxleZ }, // 3: trasera der
    ];
    const down = { x: 0, y: -1, z: 0 };
    const axle = { x: -1, y: 0, z: 0 };

    wheelPositions.forEach((pos, i) => {
      this.controller.addWheel(pos, down, axle, s.suspensionRestLength, s.wheelRadius);
      this.controller.setWheelSuspensionStiffness(i, s.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, s.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, s.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionTravel(i, s.suspensionRestLength * 0.9);
      this.controller.setWheelMaxSuspensionForce(i, s.mass * 32);
      this.controller.setWheelFrictionSlip(i, 8.0);
      this.controller.setWheelSideFrictionStiffness(i, s.grip);
    });

    this.previousPos = { x: spawn.x, y: startY, z: spawn.z };
    this.currentPos = { ...this.previousPos };
    this.previousQuat = { ...rot };
    this.currentQuat = { ...rot };
  }

  /**
   * Avanza el controlador de Rapier un paso fijo.
   * Si el jugador no está conduciendo, aplica freno de estacionamiento suave.
   */
  update(input: DriveInput | null, dt: number, excludeColliderHandle?: number): void {
    this.endFlight();
    const driveInput = this.isExploded ? IDLE_INPUT : (input ?? IDLE_INPUT);
    const forwardSpeed = this.controller.currentVehicleSpeed();
    const cmd = computeDriveCommand(driveInput, forwardSpeed, this.spec, dt, this.steerAngle);

    this.steerAngle = cmd.steerAngle;
    this.isDrifting = !this.isExploded && input !== null && cmd.isDrifting;

    // Tracción integral (45 % adelante / 55 % atrás) para salidas explosivas sin patinar, dirección adelante.
    this.controller.setWheelSteering(0, cmd.steerAngle);
    this.controller.setWheelSteering(1, cmd.steerAngle);
    this.controller.setWheelSteering(2, 0);
    this.controller.setWheelSteering(3, 0);

    const crashing = this.crashTimer > 0;
    if (crashing) this.crashTimer = Math.max(0, this.crashTimer - dt);
    const stunnedDrive = this.isExploded || (input !== null && this.crashTimer > 0.25);

    const frontForce = stunnedDrive ? 0 : cmd.engineForce * 0.225;
    const rearForce = stunnedDrive ? 0 : cmd.engineForce * 0.275;
    this.controller.setWheelEngineForce(0, frontForce);
    this.controller.setWheelEngineForce(1, frontForce);
    this.controller.setWheelEngineForce(2, rearForce);
    this.controller.setWheelEngineForce(3, rearForce);

    const brake = crashing && (input === null || this.isExploded)
      ? 0
      : stunnedDrive && !this.isExploded
        ? 0
        : input === null || this.isExploded
          ? this.spec.brakeForce * 0.8
          : cmd.brakeForce;
    for (let i = 0; i < 4; i++) {
      this.controller.setWheelBrake(i, brake);
      // Durante un choque relajamos el agarre lateral para que el vehículo deslice y dé trompos.
      const sideGrip = crashing
        ? 0.16
        : i >= 2
          ? cmd.sideFriction
          : this.spec.grip;
      this.controller.setWheelSideFrictionStiffness(i, sideGrip);
    }

    // Evita que los raycasts de las ruedas golpeen el propio chasis o la cápsula del jugador.
    const selfHandle = this.collider.handle;
    this.controller.updateVehicle(dt, undefined, undefined, (col) => {
      const h = col.handle;
      return h !== selfHandle && h !== excludeColliderHandle;
    });

    // Estabilizador suave: se pausa mientras el vehículo vuela/rueda por un choque, luego lo endereza.
    if (!crashing) this.stabilizeUpright();

    // Avanza giro visual de las ruedas según velocidad.
    this.speed = this.controller.currentVehicleSpeed();
    this.wheelSpin += (this.speed * dt) / Math.max(this.spec.wheelRadius, 0.1);
  }

  /** ¿Va por el aire? Nada a ras del suelo (peatones, balas, tráfico) la toca. Vale también para las de otros jugadores. */
  get airborne(): boolean {
    return this.spec.flies === true && this.currentPos.y - this.restHeight > 0.6;
  }

  /** Paso de la avioneta con piloto: reemplaza a `update` y fija velocidad y orientación del cuerpo. */
  fly(stick: GroundVec | null, dt: number, world: FlightWorld): void {
    if (this.isExploded || this.crashTimer > 0) {
      this.update(null, dt);
      return;
    }
    const t = this.body.translation();
    const y = t.y - this.restHeight;
    if (!this.flight) {
      this.flight = createFlight(t.x, y, t.z, this.yaw);
      this.body.setGravityScale(0, true);
    }
    const f = this.flight;
    const lv = this.body.linvel();
    // Si un muro la frenó, sigue desde la velocidad que de verdad lleva.
    f.speed = Math.max(0, Math.min(f.speed, lv.x * Math.sin(f.yaw) + lv.z * Math.cos(f.yaw) + 0.2));
    Object.assign(f, { x: t.x, y, z: t.z });
    stepFlight(f, stick, dt, world);

    this.body.setLinvel({ x: (f.x - t.x) / dt, y: (f.y - y) / dt, z: (f.z - t.z) / dt }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const pitch = f.airborne ? -Math.atan2(f.vy, Math.max(f.speed, 4)) * 0.8 : 0;
    const roll = f.airborne ? -f.turn * 0.28 : 0;
    // El cabeceo y el alabeo llegan de a poco; el rumbo es exacto.
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 6);
    this.roll += (roll - this.roll) * Math.min(1, dt * 6);
    const [sy, cy] = [Math.sin(f.yaw / 2), Math.cos(f.yaw / 2)];
    const [sx, cx] = [Math.sin(this.pitch / 2), Math.cos(this.pitch / 2)];
    const [sz, cz] = [Math.sin(this.roll / 2), Math.cos(this.roll / 2)];
    // Orden rumbo · cabeceo · alabeo.
    this.body.setRotation(
      {
        x: cy * sx * cz + sy * cx * sz,
        y: sy * cx * cz - cy * sx * sz,
        z: cy * cx * sz - sy * sx * cz,
        w: cy * cx * cz + sy * sx * sz,
      },
      true,
    );
    this.speed = f.speed;
    this.steerAngle = f.turn * 0.2;
    this.isDrifting = false;
    this.wheelSpin += (f.speed * dt) / this.spec.wheelRadius;
  }

  private endFlight(): void {
    if (!this.flight) return;
    this.flight = null;
    this.pitch = this.roll = 0;
    this.body.setGravityScale(1, true);
  }

  /**
   * Aplica resistencia hidrodinámica suave cuando el vehículo entra al mar:
   * a mayor profundidad del agua (`waterDepth > 0`), más frena la velocidad horizontal,
   * sin impedir que el motor pueda volver a salir a la playa.
   */
  applyWaterDrag(waterDepth: number, dt: number): void {
    if (waterDepth <= 0 || !this.active || !this.body.isDynamic()) return;
    const lv = this.body.linvel();
    const damp = Math.max(0.5, 1 - waterDepth * 1.45 * dt);
    this.body.setLinvel({ x: lv.x * damp, y: lv.y, z: lv.z * damp }, true);
  }

  /** Altura del centro del chasis con las ruedas apoyadas (manejado por el tráfico). */
  get restHeight(): number {
    return this.spec.groundClearance + this.spec.height * 0.5;
  }

  /**
   * Pasa a manejarlo el tráfico (cuerpo cinemático) o lo devuelve a la física normal. Al soltarlo
   * conserva la velocidad que traía en el sentido de marcha.
   */
  setAi(on: boolean): void {
    if (on === this.ai) return;
    this.endFlight();
    this.ai = on;
    const R = this.rapier.RigidBodyType;
    if (on) {
      this.body.setBodyType(R.KinematicPositionBased, true);
      this.occupiedBy = 'npc';
    } else {
      this.body.setBodyType(R.Dynamic, true);
      const yaw = this.yaw;
      this.body.setLinvel({ x: Math.sin(yaw) * this.speed, y: 0, z: Math.cos(yaw) * this.speed }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  /** Coloca el vehículo (teletransporte, sin interpolar) y lo activa. */
  /** Empujoncito (cambio de velocidad en m/s) con un saltito; solo si el cuerpo tiene física. */
  nudge(dirX: number, dirZ: number, strength: number): void {
    if (!this.active || !this.body.isDynamic()) return;
    const m = this.body.mass();
    this.body.applyImpulse({ x: dirX * m * strength, y: m * NUDGE_HOP, z: dirZ * m * strength }, true);
  }

  /**
   * Lanza el vehículo por los aires con giro (colisión arcade estilo GTA).
   * Pausa el freno de estacionamiento y el estabilizador durante `impulse.duration` s.
   */
  launchCrash(impulse: VehicleLaunchImpulse): void {
    if (!this.active || !this.body.isDynamic()) return;
    this.body.setLinvel({ x: impulse.vx, y: impulse.vy, z: impulse.vz }, true);
    this.body.setAngvel({ x: impulse.ax, y: impulse.ay, z: impulse.az }, true);
    this.crashTimer = Math.max(this.crashTimer, impulse.duration);
  }

  /** ¿El vehículo ya explotó y quedó inutilizable? */
  get isExploded(): boolean {
    return this.damage.stage === 'exploded';
  }

  /** Aplica daño y una abolladura localizada al chasis. */
  applyImpact(impact: VehicleImpactInput): VehicleImpactResult {
    return applyVehicleImpact(this.damage, impact);
  }

  /** Avanza el temporizador de fuego/humo; devuelve `true` en el paso exacto en que explota. */
  stepDamage(dt: number): boolean {
    return stepVehicleDamage(this.damage, dt);
  }

  /** Restaura la vida y limpia todas las abolladuras. */
  resetDamage(): void {
    resetVehicleDamage(this.damage);
  }

  /** Posición del motor en el mundo (de donde salen el humo y el fuego). */
  engineWorldPosition(): Vec3Like {
    return engineWorldPosition(this.currentPos, this.yaw, this.spec);
  }

  placeAt(x: number, z: number, yaw: number): void {
    this.endFlight();
    const half = yaw * 0.5;
    const rot = { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
    const pos = { x, y: this.ai ? this.restHeight : this.restHeight + 0.08, z };
    this.body.setEnabled(true);
    this.active = true;
    this.body.setTranslation(pos, true);
    this.body.setRotation(rot, true);
    if (!this.ai) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.speed = 0;
    this.steerAngle = 0;
    this.crashTimer = 0;
    this.resetDamage();
    this.syncFromPhysics();
    Object.assign(this.previousPos, this.currentPos);
    Object.assign(this.previousQuat, this.currentQuat);
  }

  /** Guarda el vehículo en el pool: sin colisiones ni dibujo hasta el próximo `placeAt`. */
  deactivate(): void {
    this.active = false;
    this.body.setEnabled(false);
    this.speed = 0;
  }

  /** Paso del tráfico: mueve el cuerpo cinemático a la pose que calculó `TrafficSystem`. */
  driveKinematic(x: number, z: number, yaw: number, speed: number, dt: number): void {
    const prevYaw = this.yaw;
    const half = yaw * 0.5;
    this.body.setNextKinematicTranslation({ x, y: this.restHeight, z });
    this.body.setNextKinematicRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    // Ángulo de volante aproximado a partir del giro (bicicleta: δ = atan(L·ω / v)).
    let dyaw = yaw - prevYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const wheelbase = this.spec.frontAxleZ - this.spec.rearAxleZ;
    const steer = speed > 0.3 ? Math.atan((wheelbase * dyaw) / dt / speed) : this.steerAngle;
    this.steerAngle += (Math.max(-this.spec.maxSteerRad, Math.min(this.spec.maxSteerRad, steer)) - this.steerAngle) * 0.3;
    this.speed = speed;
    this.isDrifting = false;
    this.wheelSpin += (speed * dt) / Math.max(this.spec.wheelRadius, 0.1);
  }

  /** Pose completa para enviar por la red: posición, giro, velocidad y volante. */
  pose(): CarPose {
    const { currentPos: p, currentQuat: q } = this;
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, this.speed, this.steerAngle].map((n) => Math.round(n * 1e5) / 1e5) as CarPose;
  }

  /** Paso de un auto que simula otro jugador: el cuerpo cinemático sigue la pose recibida. */
  driveRemote([x, y, z, qx, qy, qz, qw, speed, steer]: CarPose, dt: number): void {
    this.body.setNextKinematicTranslation({ x, y, z });
    this.body.setNextKinematicRotation({ x: qx, y: qy, z: qz, w: qw });
    this.speed = speed;
    this.steerAngle = steer;
    this.wheelSpin += (speed * dt) / Math.max(this.spec.wheelRadius, 0.1);
  }

  /** Teletransporta el auto a una pose exacta, quieto y sin interpolar. */
  setPose([x, y, z, qx, qy, qz, qw]: CarPose): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: qx, y: qy, z: qz, w: qw }, true);
    if (!this.ai) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.speed = 0;
    this.syncFromPhysics();
    this.syncFromPhysics();
  }

  /** Copia transformaciones tras `world.step()` para interpolar el render. */
  syncFromPhysics(): void {
    Object.assign(this.previousPos, this.currentPos);
    Object.assign(this.previousQuat, this.currentQuat);
    const t = this.body.translation();
    const r = this.body.rotation();
    this.currentPos.x = t.x;
    this.currentPos.y = t.y;
    this.currentPos.z = t.z;
    this.currentQuat.x = r.x;
    this.currentQuat.y = r.y;
    this.currentQuat.z = r.z;
    this.currentQuat.w = r.w;
  }

  /** Orientación aproximada sobre el eje Y (radianes, 0 = +Z). */
  get yaw(): number {
    const { x, y, z, w } = this.currentQuat;
    return Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z));
  }

  /** Posición mundial del asiento del conductor (para colocar al gatito al manejar). */
  seatWorldPosition(): Vec3Like {
    const yaw = this.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const o = this.spec.seatOffset;
    return {
      x: this.currentPos.x + o.x * cos + o.z * sin,
      y: this.currentPos.y - this.spec.height * 0.5 + o.y,
      z: this.currentPos.z - o.x * sin + o.z * cos,
    };
  }

  /** Puntos candidatos para bajar del vehículo (evitando caer dentro de muros). */
  exitCandidates(): Vec3Like[] {
    const groundY = Math.max(-2, this.currentPos.y - this.spec.height * 0.5 - this.spec.groundClearance);
    return computeExitCandidates(
      { x: this.currentPos.x, y: groundY, z: this.currentPos.z },
      this.yaw,
      this.spec,
    );
  }

  /** Reaparece el vehículo en su lugar inicial si se cayó fuera del mapa. */
  respawn(): void {
    this.endFlight();
    const s = this.spec;
    const startY = s.groundClearance + s.height * 0.5 + 0.08;
    const halfYaw = this.spawn.yaw * 0.5;
    const rot = { x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) };
    this.body.setTranslation({ x: this.spawn.x, y: startY, z: this.spawn.z }, true);
    this.body.setRotation(rot, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerAngle = 0;
    this.speed = 0;
    this.crashTimer = 0;
    this.resetDamage();
    this.syncFromPhysics();
    Object.assign(this.previousPos, this.currentPos);
    Object.assign(this.previousQuat, this.currentQuat);
  }

  /** Corrige inclinaciones excesivas (pitch/roll) para mantener una conducción arcade amable. */
  private stabilizeUpright(): void {
    const r = this.body.rotation();
    // Vector "arriba" local del chasis en coordenadas del mundo.
    const upX = 2 * (r.x * r.y - r.w * r.z);
    const upY = 1 - 2 * (r.x * r.x + r.z * r.z);
    const upZ = 2 * (r.y * r.z + r.w * r.x);
    if (upY > 0.995) return;

    // Producto cruzado (localUp × worldUp(0,1,0)) = (-upZ, 0, upX).
    const av = this.body.angvel();
    const strength = upY < 0.7 ? 14 : 6;
    this.body.setAngvel(
      {
        x: av.x * 0.7 - upZ * strength * 0.08,
        y: av.y,
        z: av.z * 0.7 + upX * strength * 0.08,
      },
      true,
    );
  }
}
