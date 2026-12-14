import type RAPIER from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER;

export const GRAVITY = -18; // un poco más que la real: saltos más "de dibujo animado"

/**
 * Carga Rapier bajo demanda (chunk aparte: lleva el WASM embebido, ~4 MB) y crea el mundo físico.
 * Así la pantalla de carga aparece antes y el motor se cachea por separado del código del juego.
 */
export async function createPhysicsWorld(): Promise<{ rapier: Rapier; world: RAPIER.World }> {
  const rapier = (await import('@dimforge/rapier3d-compat')).default;
  await rapier.init();
  const world = new rapier.World({ x: 0, y: GRAVITY, z: 0 });
  return { rapier, world };
}
