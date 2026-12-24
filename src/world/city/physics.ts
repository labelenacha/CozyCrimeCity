import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from '../physics';
import type { ColliderBox } from './colliders';
import type { SeaProfile } from './sea';

/** Margen del suelo más allá de los bordes del mapa, en metros. */
const GROUND_MARGIN = 4;

/**
 * Crea en Rapier el suelo (tope en y = 0), todas las cajas y 4 bordes invisibles a
 * ±halfX/±halfZ para no caerse de la maqueta. Es el único archivo de `city/` que toca Rapier.
 * Si el mapa tiene mar (`sea`), el suelo plano a y = 0 termina en la orilla (`sea.shoreZ`)
 * para que los vehículos y el jugador puedan bajar por las rampas del fondo marino.
 */
export function buildCityColliders(
  rapier: Rapier,
  world: RAPIER.World,
  boxes: readonly ColliderBox[],
  bounds: { halfX: number; halfZ: number },
  sea?: SeaProfile | null,
): void {
  const { halfX, halfZ } = bounds;
  if (sea) {
    const zMin = -halfZ - GROUND_MARGIN;
    const zMax = sea.shoreZ;
    const hz = (zMax - zMin) / 2;
    const cz = (zMin + zMax) / 2;
    world.createCollider(
      rapier.ColliderDesc.cuboid(halfX + GROUND_MARGIN, 0.5, hz).setTranslation(0, -0.5, cz),
    );
  } else {
    world.createCollider(
      rapier.ColliderDesc.cuboid(halfX + GROUND_MARGIN, 0.5, halfZ + GROUND_MARGIN).setTranslation(0, -0.5, 0),
    );
  }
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
