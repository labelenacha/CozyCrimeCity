import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from './physics';

/**
 * Maqueta provisional de H0: suelo, una plaza y algunos bloques. Solo datos y colisiones;
 * el render lo arma `render/greybox-view.ts`. Se reemplaza por la ciudad modular en H2.
 */
export interface Block {
  /** Centro de la base del bloque, en metros. */
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: string;
}

export const GROUND_SIZE = 64;

export const GREYBOX_BLOCKS: readonly Block[] = [
  { x: -8, z: -6, width: 5, depth: 4, height: 4, color: '#f2b5a7' },
  { x: 7, z: -8, width: 4, depth: 4, height: 6, color: '#a9d6e5' },
  { x: 9, z: 6, width: 6, depth: 3, height: 3, color: '#f7d58b' },
  { x: -7, z: 8, width: 3, depth: 5, height: 5, color: '#c3b1e1' },
  { x: 0, z: -14, width: 10, depth: 2, height: 2.5, color: '#b8e0c2' },
  { x: 3, z: 2, width: 1.5, depth: 1.5, height: 0.6, color: '#e8a87c' },
];

export function buildGreyboxColliders(rapier: Rapier, world: RAPIER.World): void {
  const half = GROUND_SIZE / 2;
  world.createCollider(rapier.ColliderDesc.cuboid(half, 0.5, half).setTranslation(0, -0.5, 0));
  for (const b of GREYBOX_BLOCKS) {
    world.createCollider(
      rapier.ColliderDesc.cuboid(b.width / 2, b.height / 2, b.depth / 2).setTranslation(b.x, b.height / 2, b.z),
    );
  }
  // Bordes invisibles para no caerse de la maqueta.
  const wall = 0.5;
  const h = 3;
  world.createCollider(rapier.ColliderDesc.cuboid(half, h, wall).setTranslation(0, h, -half - wall));
  world.createCollider(rapier.ColliderDesc.cuboid(half, h, wall).setTranslation(0, h, half + wall));
  world.createCollider(rapier.ColliderDesc.cuboid(wall, h, half).setTranslation(-half - wall, h, 0));
  world.createCollider(rapier.ColliderDesc.cuboid(wall, h, half).setTranslation(half + wall, h, 0));
}
