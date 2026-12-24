import { FIRE } from '../data/combat';

/** Charcos en llamas que dejan las molotov. Lógica pura, sin Three.js ni Rapier. */

export interface FirePatch {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Segundos que le quedan. */
  ttl: number;
}

export class FireSystem {
  readonly patches: FirePatch[] = [];
  private nextId = 0;

  start(x: number, z: number, radius: number): void {
    this.patches.push({ id: this.nextId++, x, z, radius, ttl: FIRE.patchTime });
  }

  step(dt: number): void {
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const f = this.patches[i]!;
      f.ttl -= dt;
      if (f.ttl <= 0) this.patches.splice(i, 1);
    }
  }

  /** El charco que quema en (x, z), o `null`. */
  at(x: number, z: number): FirePatch | null {
    return this.patches.find((f) => Math.hypot(f.x - x, f.z - z) <= f.radius) ?? null;
  }

  clear(): void {
    this.patches.length = 0;
  }
}
