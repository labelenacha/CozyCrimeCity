import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../data/weapons';
import type { Pickup } from '../systems/pickups';
import type { Projectile } from '../systems/projectiles';
import { toonGradient, toonMaterial } from './materials';

const MAX_PICKUPS = 16;

/**
 * Proyectiles y cajitas de las armas de juguete (H6), con un `InstancedMesh` por tipo:
 * burbujas translúcidas, bolas de confeti y cajitas de pegatina flotando (3 draw calls en total).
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
    this.root.name = 'toy_weapons';
    const bubbleMat = new THREE.MeshToonMaterial({
      color: WEAPONS.bubble.color,
      gradientMap: toonGradient(),
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    this.shots = {
      bubble: this.add('bubble', new THREE.SphereGeometry(WEAPONS.bubble.projectileRadius, 14, 10), bubbleMat, capacity),
      confetti: this.add(
        'confetti',
        new THREE.IcosahedronGeometry(WEAPONS.confetti.projectileRadius, 0),
        toonMaterial(WEAPONS.confetti.color),
        capacity,
      ),
    };
    this.boxes = this.add('pickups', new THREE.BoxGeometry(0.42, 0.42, 0.42), toonMaterial('#ffffff'), MAX_PICKUPS);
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
    const n: Record<WeaponId, number> = { bubble: 0, confetti: 0 };
    for (const p of projectiles) {
      if (!p.active) continue;
      // La burbuja se bambolea un poquito; el confeti gira.
      const wobble = p.weapon === 'bubble' ? Math.sin(this.time * 14 + p.seq) * 0.05 : 0;
      this.e.set(this.time * 9, this.time * 7, 0);
      this.q.setFromEuler(p.weapon === 'confetti' ? this.e : this.e.set(0, 0, 0));
      this.v.set(p.x, p.y + wobble, p.z);
      this.s.setScalar(1 + wobble);
      this.m.compose(this.v, this.q, this.s);
      this.shots[p.weapon].setMatrixAt(n[p.weapon]++, this.m);
    }
    for (const id of Object.keys(n) as WeaponId[]) {
      this.shots[id].count = n[id];
      this.shots[id].instanceMatrix.needsUpdate = true;
    }

    let b = 0;
    for (const box of pickups) {
      if (box.respawnIn > 0 || b >= MAX_PICKUPS) continue;
      const bob = Math.sin(this.time * 2.5 + b) * 0.08;
      this.q.setFromEuler(this.e.set(0, this.time * 1.6 + b, 0));
      this.v.set(box.x, groundY(box.x, box.z) + 0.45 + bob, box.z);
      // El cañón de regalo es más grande que la munición.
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
