import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../data/weapons';
import type { ThrownWeapon } from '../systems/throwables';

/**
 * Dibuja las armas lanzadas estilo Hotline Miami: giran rápido en el aire y, al caer al suelo,
 * muestran un halo neón pulsante indicando que se pueden recoger al pasar por encima.
 */
export class ThrownWeaponRenderer {
  readonly root = new THREE.Group();
  private readonly meshes = new Map<string, { group: THREE.Group; ring: THREE.Mesh }>();
  private readonly ringGeo = new THREE.RingGeometry(0.32, 0.48, 20);
  private readonly templates: Partial<Record<WeaponId, THREE.Object3D>>;
  private clock = 0;

  constructor(weaponModels: Partial<Record<WeaponId, THREE.Object3D>>) {
    this.templates = weaponModels;
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  private createVisual(weapon: WeaponId): { group: THREE.Group; ring: THREE.Mesh } {
    const group = new THREE.Group();
    const tpl = this.templates[weapon];
    if (tpl) {
      const clone = tpl.clone(true);
      clone.scale.setScalar(1.15);
      group.add(clone);
    } else {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.65),
        new THREE.MeshToonMaterial({ color: WEAPONS[weapon].color }),
      );
      group.add(box);
    }
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ff4f9a',
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = -0.14;
    ring.visible = false;
    group.add(ring);
    this.root.add(group);
    return { group, ring };
  }

  update(items: readonly ThrownWeapon[], dt: number): void {
    this.clock += dt;
    const alive = new Set<string>();
    for (const item of items) {
      alive.add(item.id);
      let entry = this.meshes.get(item.id);
      if (!entry) {
        entry = this.createVisual(item.weapon);
        this.meshes.set(item.id, entry);
      }
      const { group, ring } = entry;
      if (item.phase === 'flying') {
        group.position.set(item.x, item.y, item.z);
        group.rotation.set(0.35, item.spin, 0.2);
        ring.visible = false;
      } else {
        const bob = Math.sin(this.clock * 5.5) * 0.04;
        group.position.set(item.x, item.y + bob, item.z);
        group.rotation.set(Math.PI * 0.42, this.clock * 1.4, 0);
        ring.visible = true;
        const pulse = 0.85 + Math.sin(this.clock * 6) * 0.15;
        ring.scale.setScalar(pulse);
      }
    }
    for (const [id, entry] of this.meshes) {
      if (!alive.has(id)) {
        this.root.remove(entry.group);
        this.meshes.delete(id);
      }
    }
  }
}
