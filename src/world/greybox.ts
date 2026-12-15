import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from './physics';
import { rampTransform, stairsRamp, type Block, type Ramp, type Stairs } from './city/ramps';

// Compatibilidad: estos símbolos se movieron a `city/ramps.ts` (el greybox se borra en la tarea 7).
export { rampTransform, stairsBlocks, stairsRamp } from './city/ramps';
export type { Block, Ramp, Stairs } from './city/ramps';

/**
 * Barrio provisional (greybox) de H1: edificios, escaleras, rampas y obstáculos para probar
 * caminar, correr y saltar. Solo datos y colisiones; el render está en `render/stage.ts`.
 * Se reemplaza por la ciudad modular en H2.
 */
export const GROUND_SIZE = 64;

const C = {
  peach: '#f2b5a7',
  sky: '#a9d6e5',
  butter: '#f7d58b',
  lilac: '#c3b1e1',
  mint: '#b8e0c2',
  apricot: '#e8a87c',
  wood: '#d9b48f',
  stone: '#e6d6c3',
} as const;

export const GREYBOX_BLOCKS: readonly Block[] = [
  // Edificios en los cuatro cuadrantes.
  { x: -9, z: -8, width: 6, depth: 5, height: 4, color: C.peach },
  { x: 9, z: -9, width: 5, depth: 5, height: 6, color: C.sky },
  { x: 10, z: 8, width: 6, depth: 4, height: 3, color: C.butter },
  { x: -9, z: 9, width: 4, depth: 6, height: 5, color: C.lilac },
  // Terraza a la que se llega por la escalera.
  { x: -4, z: -6.4, width: 3, depth: 2, height: 1.2, color: C.mint },
  // Terraza alta a la que se llega por la rampa.
  { x: 6.5, z: -3.5, width: 3, depth: 3, height: 1.5, color: C.mint },
  // Bancas para saltar encima.
  { x: 3, z: 4, width: 1.8, depth: 0.6, height: 0.45, color: C.wood },
  { x: -3, z: 4, width: 1.8, depth: 0.6, height: 0.45, color: C.wood },
  // Cajas apiladas: saltar de una en una.
  { x: 5, z: 7, width: 1, depth: 1, height: 0.6, color: C.apricot },
  { x: 6.2, z: 7, width: 1, depth: 1, height: 1.1, color: C.apricot },
  { x: 7.4, z: 7, width: 1, depth: 1, height: 1.6, color: C.apricot },
  // Muro bajo.
  { x: -5, z: 13, width: 6, depth: 0.5, height: 0.9, color: C.stone },
  // Plataforma flotante sobre la terraza (para probar golpes de cabeza).
  { x: -4, y: 2.6, z: -6.4, width: 1.2, depth: 1.2, height: 0.3, color: C.butter },
];

export const GREYBOX_STAIRS: readonly Stairs[] = [
  // 4 peldaños de 0,3 m hacia la terraza de 1,2 m.
  { x: -4, z: -2.7, width: 2, steps: 4, stepHeight: 0.3, stepDepth: 0.6, ascend: '-z', color: C.stone },
];

export const GREYBOX_RAMPS: readonly Ramp[] = [{ x: 6.5, z: 0.5, width: 2, length: 5, height: 1.5, ascend: '-z', color: C.stone }];

export function buildGreyboxColliders(rapier: Rapier, world: RAPIER.World): void {
  const half = GROUND_SIZE / 2;
  world.createCollider(rapier.ColliderDesc.cuboid(half, 0.5, half).setTranslation(0, -0.5, 0));
  for (const b of GREYBOX_BLOCKS) {
    world.createCollider(
      rapier.ColliderDesc.cuboid(b.width / 2, b.height / 2, b.depth / 2).setTranslation(
        b.x,
        (b.y ?? 0) + b.height / 2,
        b.z,
      ),
    );
  }
  for (const r of [...GREYBOX_RAMPS, ...GREYBOX_STAIRS.map(stairsRamp)]) {
    const t = rampTransform(r);
    world.createCollider(
      rapier.ColliderDesc.cuboid(t.halfExtents.x, t.halfExtents.y, t.halfExtents.z)
        .setTranslation(t.center.x, t.center.y, t.center.z)
        .setRotation(t.rotation),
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
