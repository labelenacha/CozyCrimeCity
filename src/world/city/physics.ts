import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from '../physics';
import type { ColliderBox } from './colliders';

/** Margen del suelo más allá de los bordes del mapa, en metros. */
const GROUND_MARGIN = 4;

/**
 * Crea en Rapier el suelo (tope en y = 0), todas las cajas y 4 bordes invisibles a
 * ±halfX/±halfZ para no caerse de la maqueta. Es el único archivo de `city/` que toca Rapier.
 */
export function buildCityColliders(
  rapier: Rapier,
  world: RAPIER.World,
  boxes: readonly ColliderBox[],
  bounds: { halfX: number; halfZ: number },
): void {
  const { halfX, halfZ } = bounds;
  world.createCollider(
    rapier.ColliderDesc.cuboid(halfX + GROUND_MARGIN, 0.5, halfZ + GROUND_MARGIN).setTranslation(0, -0.5, 0),
  );
  for (const b of boxes) {
    world.createCollider(
      rapier.ColliderDesc.cuboid(b.halfExtents.x, b.halfExtents.y, b.halfExtents.z)
        .setTranslation(b.center.x, b.center.y, b.center.z)
        .setRotation(b.rotation),
    );
  }
  // Bordes invisibles.
  const wall = 0.5;
  const h = 3;
  world.createCollider(rapier.ColliderDesc.cuboid(halfX, h, wall).setTranslation(0, h, -halfZ - wall));
  world.createCollider(rapier.ColliderDesc.cuboid(halfX, h, wall).setTranslation(0, h, halfZ + wall));
  world.createCollider(rapier.ColliderDesc.cuboid(wall, h, halfZ).setTranslation(-halfX - wall, h, 0));
  world.createCollider(rapier.ColliderDesc.cuboid(wall, h, halfZ).setTranslation(halfX + wall, h, 0));
}
