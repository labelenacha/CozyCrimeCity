import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../data/weapons';
import type { Pickup } from '../systems/pickups';
import type { Projectile } from '../systems/projectiles';
import { toonMaterial } from './materials';

/**
 * Proyectiles de balas trazadoras y armas flotantes girando para recoger (con munición nueva).
 */
export class ProjectileRenderer {
  readonly root = new THREE.Group();
  private readonly shots: Record<WeaponId, THREE.InstancedMesh>;
  private readonly pickupRoot = new THREE.Group();
  private readonly pickupVisuals = new Map<string, { group: THREE.Group; weapon: THREE.Object3D; ring: THREE.Mesh }>();
  private readonly ringGeo = new THREE.RingGeometry(0.34, 0.5, 20);
  private readonly templates: Partial<Record<WeaponId, THREE.Object3D>>;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private time = 0;

  constructor(capacity: number, weaponModels: Partial<Record<WeaponId, THREE.Object3D>> = {}) {
    this.root.name = 'weapons_projectiles';
    this.templates = weaponModels;
    this.ringGeo.rotateX(-Math.PI / 2);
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
    this.pickupRoot.name = 'weapon_pickups';
    this.root.add(this.pickupRoot);
  }

  private createPickupVisual(weaponId: WeaponId): { group: THREE.Group; weapon: THREE.Object3D; ring: THREE.Mesh } {
    const group = new THREE.Group();
    const tpl = this.templates[weaponId];
    let weapon: THREE.Object3D;
    if (tpl) {
      weapon = tpl.clone(true);
      weapon.scale.setScalar(1.3);
    } else {
      weapon = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.16, 0.72),
        toonMaterial(WEAPONS[weaponId].color),
      );
    }
    group.add(weapon);

    const ringMat = new THREE.MeshBasicMaterial({
      color: weaponId === 'bazooka' ? '#ff9f43' : '#ffd966',
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.04;
    group.add(ring);

    this.pickupRoot.add(group);
    return { group, weapon, ring };
  }

  private add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = `weapon_${name}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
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
      this.shots[id].visible = n[id] > 0;
      if (n[id] > 0) this.shots[id].instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i]!;
      let entry = this.pickupVisuals.get(p.id);
      if (!entry) {
        entry = this.createPickupVisual(p.weapon);
        this.pickupVisuals.set(p.id, entry);
      }
      const available = p.respawnIn <= 0;
      entry.group.visible = available;
      if (!available) continue;
      const gy = groundY(p.x, p.z);
      const bob = Math.sin(this.time * 3.2 + i * 1.1) * 0.09;
      entry.group.position.set(p.x, gy, p.z);
      entry.weapon.position.y = 0.56 + bob;
      entry.weapon.rotation.set(0.28, this.time * 1.9 + i, 0.14);
      const pulse = 0.88 + Math.sin(this.time * 5 + i) * 0.14;
      entry.ring.scale.setScalar(pulse);
    }
  }
}
