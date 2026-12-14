import type RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from '../core/input';
import { screenToGround } from '../core/iso';
import { PLAYER_TUNING } from '../data/player';
import type { Rapier } from '../world/physics';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Jugador provisional de H0: un cubo físico que se mueve relativo a la cámara y salta.
 * En H1 se reemplaza por el controlador de personaje cinemático con cápsula.
 */
export class Player {
  readonly body: RAPIER.RigidBody;
  private readonly rapier: Rapier;
  private readonly world: RAPIER.World;
  /** Posición al final del paso anterior y del actual, para interpolar el render. */
  readonly previous: Vec3;
  readonly current: Vec3;

  constructor(rapier: Rapier, world: RAPIER.World) {
    this.rapier = rapier;
    this.world = world;
    const { spawn, halfExtent } = PLAYER_TUNING;
    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic().setTranslation(spawn.x, spawn.y, spawn.z).lockRotations().setCcdEnabled(true),
    );
    world.createCollider(rapier.ColliderDesc.cuboid(halfExtent, halfExtent, halfExtent).setFriction(0), this.body);
    this.previous = { ...spawn };
    this.current = { ...spawn };
  }

  update(input: Input, cameraYaw: number): void {
    const frame = input.read();
    const dir = screenToGround(frame.move, cameraYaw);
    const speed = frame.run ? PLAYER_TUNING.runSpeed : PLAYER_TUNING.walkSpeed;
    const v = this.body.linvel();
    let vy = v.y;
    if (input.consumePressed('jump') && this.isGrounded()) vy = PLAYER_TUNING.jumpSpeed;
    this.body.setLinvel({ x: dir.x * speed, y: vy, z: dir.z * speed }, true);
  }

  /** Copia la posición física tras el paso de simulación. */
  syncFromPhysics(): void {
    Object.assign(this.previous, this.current);
    const t = this.body.translation();
    this.current.x = t.x;
    this.current.y = t.y;
    this.current.z = t.z;
  }

  isGrounded(): boolean {
    const t = this.body.translation();
    const ray = new this.rapier.Ray({ x: t.x, y: t.y, z: t.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, PLAYER_TUNING.halfExtent + 0.08, true, undefined, undefined, undefined, this.body);
    return hit !== null;
  }
}
