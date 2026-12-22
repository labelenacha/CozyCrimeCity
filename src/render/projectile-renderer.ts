import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../data/weapons';
import type { Pickup } from '../systems/pickups';
import type { Projectile } from '../systems/projectiles';
import { toonMaterial } from './materials';

const MAX_PICKUPS = 16;

/**
 * Proyectiles de balas trazadoras y cajitas de munición (rediseño H6), con `InstancedMesh`
 * (2 draw calls en total).
 */
export class ProjectileRenderer {
  readonly root = new THREE.Group();
  private readonly shots: Record<WeaponId, THREE.InstancedMesh>;
  private readonly boxes: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private time = 0;

  constructor(capacity: number) {
    this.root.name = 'weapons_projectiles';
    // Bala trazadora alargada a lo largo de +Z para que se vea veloz e inconfundible en vista isométrica.
    const bulletGeo = new THREE.CapsuleGeometry(0.028, 0.34, 4, 8).rotateX(Math.PI / 2);
    const bulletMat = new THREE.MeshBasicMaterial({ color: '#ffd966' });
    // Cohete PG-7V bicónico orientado hacia +Z con tono naranja encendido para destacarse en vuelo.
    const rocketProfile = [
      new THREE.Vector2(0.001, -0.26),
      new THREE.Vector2(0.045, -0.22),
      new THREE.Vector2(0.035, -0.08),
      new THREE.Vector2(0.085, 0.05),
      new THREE.Vector2(0.025, 0.24),
      new THREE.Vector2(0.001, 0.28),
    ];
    const rocketGeo = new THREE.LatheGeometry(rocketProfile, 10).rotateX(Math.PI / 2);
    const rocketMat = new THREE.MeshBasicMaterial({ color: '#ff8a3d' });
    this.shots = {
      ak47: this.add('ak47_bullet', bulletGeo, bulletMat, capacity),
      bazooka: this.add('bazooka_rocket', rocketGeo, rocketMat, capacity),
    };
    this.boxes = this.add('pickups', new THREE.BoxGeometry(0.46, 0.34, 0.36), toonMaterial('#ffffff'), MAX_PICKUPS);
    this.boxes.castShadow = true;
  }

  private add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = `weapon_${name}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.root.add(mesh);
    return mesh;
  }

  update(projectiles: readonly Projectile[], pickups: readonly Pickup[], groundY: (x: number, z: number) => number, dt: number): void {
    this.time += dt;
    const n = Object.fromEntries(WEAPON_ORDER.map((id) => [id, 0])) as Record<WeaponId, number>;
    for (const p of projectiles) {
      if (!p.active) continue;
      const yaw = Math.atan2(p.dx, p.dz);
      this.q.setFromEuler(this.e.set(0, yaw, 0));
      this.v.set(p.x, p.y, p.z);
      this.s.setScalar(1);
      this.m.compose(this.v, this.q, this.s);
      this.shots[p.weapon].setMatrixAt(n[p.weapon]++, this.m);
    }
    for (const id of WEAPON_ORDER) {
      this.shots[id].count = n[id];
      this.shots[id].instanceMatrix.needsUpdate = true;
    }

    let b = 0;
    for (const box of pickups) {
      if (box.respawnIn > 0 || b >= MAX_PICKUPS) continue;
      const bob = Math.sin(this.time * 2.5 + b) * 0.08;
      this.q.setFromEuler(this.e.set(0, this.time * 1.4 + b, 0));
      this.v.set(box.x, groundY(box.x, box.z) + 0.4 + bob, box.z);
      this.s.setScalar(box.kind === 'weapon' ? 1.25 : 1);
      this.m.compose(this.v, this.q, this.s);
      this.boxes.setMatrixAt(b, this.m);
      this.boxes.setColorAt(b, this.color.set(WEAPONS[box.weapon].color));
      b++;
    }
    this.boxes.count = b;
    this.boxes.instanceMatrix.needsUpdate = true;
    if (this.boxes.instanceColor) this.boxes.instanceColor.needsUpdate = true;
  }
}
