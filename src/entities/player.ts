import type RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from '../core/input';
import { screenToGround } from '../core/iso';
import { PLAYER_BODY, PLAYER_LOCOMOTION } from '../data/player';
import {
  createLocomotionState,
  planMovement,
  resolveMovement,
  type LocomotionState,
} from '../systems/locomotion';
import type { Rapier } from '../world/physics';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Altura del centro de la cápsula sobre los pies. */
export const PLAYER_CENTER_HEIGHT = PLAYER_BODY.halfHeight + PLAYER_BODY.radius;
/** Margen de separación del controlador de personaje (el gatito "flota" esto sobre el suelo). */
const CONTROLLER_OFFSET = 0.02;

/**
 * El gatito protagonista a pie: cápsula cinemática movida por el controlador de personaje
 * de Rapier. La lógica de movimiento vive en `systems/locomotion` (testeable sin física).
 */
export class Player {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.KinematicCharacterController;
  readonly loco: LocomotionState = createLocomotionState(Math.PI / 4);
  /** Posición de los pies al final del paso anterior y del actual, para interpolar el render. */
  readonly previous: Vec3;
  readonly current: Vec3;
  previousFacing: number;
  currentFacing: number;
  /** Punto de aparición (pies), lo decide el mapa del barrio. */
  readonly spawn: Vec3;

  constructor(rapier: Rapier, world: RAPIER.World, spawn: Vec3) {
    this.spawn = { ...spawn };
    const { radius, halfHeight, maxStepHeight, maxSlopeDeg } = PLAYER_BODY;
    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + PLAYER_CENTER_HEIGHT, spawn.z),
    );
    this.collider = world.createCollider(rapier.ColliderDesc.capsule(halfHeight, radius), this.body);

    this.controller = world.createCharacterController(CONTROLLER_OFFSET);
    this.controller.enableAutostep(maxStepHeight, 0.15, false);
    this.controller.enableSnapToGround(0.25);
    this.controller.setMaxSlopeClimbAngle((maxSlopeDeg * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle(((maxSlopeDeg + 5) * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);

    this.previous = { ...spawn };
    this.current = { ...spawn };
    this.previousFacing = this.currentFacing = this.loco.facing;
  }

  update(input: Input, cameraYaw: number, dt: number): void {
    const frame = input.read();
    const dir = screenToGround(frame.move, cameraYaw);
    const locoInput = {
      dir,
      run: frame.run,
      jumpPressed: input.consumePressed('jump'),
      jumpHeld: input.isHeld('jump'),
    };

    const desired = planMovement(this.loco, locoInput, dt, PLAYER_LOCOMOTION);
    this.controller.computeColliderMovement(this.collider, desired);
    const actual = this.controller.computedMovement();
    const grounded = this.controller.computedGrounded();
    resolveMovement(this.loco, desired, actual, grounded, dt, PLAYER_LOCOMOTION);

    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + actual.x, y: t.y + actual.y, z: t.z + actual.z });
  }

  /** Copia la posición tras el paso de simulación (pies del personaje). */
  syncFromPhysics(): void {
    Object.assign(this.previous, this.current);
    this.previousFacing = this.currentFacing;
    this.currentFacing = this.loco.facing;
    const t = this.body.translation();
    this.current.x = t.x;
    this.current.y = t.y - PLAYER_CENTER_HEIGHT - CONTROLLER_OFFSET;
    this.current.z = t.z;
  }

  /** Vuelve al punto de aparición (p. ej. si cae fuera del mapa). */
  respawn(): void {
    this.teleport(this.spawn);
  }

  /** Activa o desactiva la colisión de la cápsula al subir/bajar de un vehículo. */
  setDriving(active: boolean): void {
    this.collider.setEnabled(!active);
    if (active) {
      this.loco.velocity.x = this.loco.velocity.y = this.loco.velocity.z = 0;
      this.loco.grounded = true;
      this.loco.anim = 'idle';
    }
  }

  /** Mueve al personaje (pies) a un punto, sin velocidad. */
  teleport(p: Vec3): void {
    this.body.setTranslation({ x: p.x, y: p.y + PLAYER_CENTER_HEIGHT + CONTROLLER_OFFSET, z: p.z }, true);
    this.loco.velocity.x = this.loco.velocity.y = this.loco.velocity.z = 0;
    Object.assign(this.current, p);
    Object.assign(this.previous, p);
  }
}
