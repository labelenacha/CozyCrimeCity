import * as THREE from 'three';
import { CURB } from '../data/city-pieces';
import { FIRE } from '../data/combat';
import type { FirePatch } from '../systems/fire';

/** Alguien ardiendo: `lying` si está tirado (el cuerpo queda hacia atrás de `facing`). */
export interface BurningBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: number;
  readonly size: number;
  readonly lying: boolean;
}

const CAPACITY = 600;
const PATCH_FLAMES = 44;
const BODY_FLAMES = 9;
const GOLDEN = 2.39996;

/** Llamas low-poly de las molotov: charcos en el suelo y cuerpos ardiendo, en 3 draw calls en total. */
export class FireRenderer {
  readonly root = new THREE.Group();
  private readonly outer: THREE.InstancedMesh;
  private readonly inner: THREE.InstancedMesh;
  private readonly glow: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private time = 0;
  private count = 0;

  constructor() {
    this.root.name = 'fire';
    const profile = [[0.001, 0], [0.32, 0.12], [0.36, 0.28], [0.2, 0.62], [0.001, 1]].map(([r, y]) => new THREE.Vector2(r, y));
    const flame = new THREE.LatheGeometry(profile, 7);
    const make = (geo: THREE.BufferGeometry, color: string, opacity: number, n: number): THREE.InstancedMesh => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.root.add(mesh);
      return mesh;
    };
    this.glow = make(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), '#3a1a0c', 0.6, 32);
    // La losa de la plaza queda a la misma altura que el disco.
    Object.assign(this.glow.material, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.inner = make(flame, '#ffe066', 0.95, CAPACITY);
    this.outer = make(flame, '#ff6a22', 0.72, CAPACITY);
    this.outer.renderOrder = 4;
    this.inner.renderOrder = 5;
  }

  update(patches: readonly FirePatch[], bodies: readonly BurningBody[], groundY: (x: number, z: number) => number, dt: number): void {
    this.time += dt;
    this.count = 0;
    let discs = 0;
    for (const f of patches) {
      const k = Math.min(1, (FIRE.patchTime - f.ttl) / 0.25, f.ttl / FIRE.patchFade);
      const y = groundY(f.x, f.z);
      if (discs < this.glow.instanceMatrix.count) {
        // Si el charco cruza el cordón, el disco va a la altura de la vereda para que no lo tape.
        const rim = Math.max(...[0, 1, 2, 3].map((q) => groundY(f.x + Math.cos((q * Math.PI) / 2) * f.radius, f.z + Math.sin((q * Math.PI) / 2) * f.radius)));
        this.dummy.position.set(f.x, Math.max(y, Math.min(rim, y + CURB)) + 0.04, f.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(f.radius * k, 1, f.radius * k);
        this.dummy.updateMatrix();
        this.glow.setMatrixAt(discs++, this.dummy.matrix);
      }
      for (let i = 0; i < PATCH_FLAMES; i++) {
        const r = f.radius * 0.95 * Math.sqrt((i + 0.5) / PATCH_FLAMES);
        const a = i * GOLDEN + f.id;
        this.flame(f.x + Math.cos(a) * r, y, f.z + Math.sin(a) * r, (1.15 - (r / f.radius) * 0.5) * k, i + f.id * 7);
      }
    }
    for (const b of bodies) {
      for (let i = 0; i < BODY_FLAMES; i++) {
        const u = i / (BODY_FLAMES - 1);
        const a = i * GOLDEN;
        const side = Math.cos(a) * 0.17 * b.size;
        const depth = Math.sin(a) * 0.17 * b.size - (b.lying ? u * 0.85 * b.size : 0);
        const fx = Math.sin(b.facing);
        const fz = Math.cos(b.facing);
        const up = b.lying ? 0.1 : (0.12 + u * 0.68) * b.size;
        this.flame(b.x + fz * side + fx * depth, b.y + up, b.z - fx * side + fz * depth, 0.42 * b.size, i + b.x);
      }
    }
    for (const [mesh, n] of [[this.outer, this.count], [this.inner, this.count], [this.glow, discs]] as const) {
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private flame(x: number, y: number, z: number, size: number, seed: number): void {
    if (this.count >= CAPACITY || size <= 0) return;
    const flick = 0.8 + 0.25 * Math.sin(this.time * 13 + seed * 2.7) + 0.12 * Math.sin(this.time * 29 + seed * 5.1);
    const d = this.dummy;
    d.position.set(x, y, z);
    d.rotation.set(Math.sin(this.time * 7 + seed) * 0.16, seed, Math.cos(this.time * 6 + seed * 1.7) * 0.16);
    d.scale.set(size * 0.75, size * flick, size * 0.75);
    d.updateMatrix();
    this.outer.setMatrixAt(this.count, d.matrix);
    d.scale.set(size * 0.42, size * flick * 0.6, size * 0.42);
    d.updateMatrix();
    this.inner.setMatrixAt(this.count++, d.matrix);
  }
}
