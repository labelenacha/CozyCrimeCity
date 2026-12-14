import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from './physics';

/**
 * Barrio provisional (greybox) de H1: edificios, escaleras, rampas y obstáculos para probar
 * caminar, correr y saltar. Solo datos y colisiones; el render está en `render/stage.ts`.
 * Se reemplaza por la ciudad modular en H2.
 */
export interface Block {
  /** Centro de la base del bloque, en metros. */
  x: number;
  z: number;
  /** Altura de la base (por defecto, el suelo). */
  y?: number;
  width: number;
  depth: number;
  height: number;
  color: string;
}

/** Rampa: sube `height` metros a lo largo de `length`, en la dirección indicada. */
export interface Ramp {
  /** Centro de la planta de la rampa. */
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  /** Hacia dónde sube. */
  ascend: '+x' | '-x' | '+z' | '-z';
  color: string;
}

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

/**
 * Escalera: se ve con peldaños, pero colisiona como rampa invisible. Así se sube suave a
 * cualquier velocidad (el autostep de Rapier falla al acercarse despacio a un peldaño).
 */
export interface Stairs {
  /** Centro del borde inferior (primer peldaño). */
  x: number;
  z: number;
  width: number;
  steps: number;
  stepHeight: number;
  stepDepth: number;
  /** Por ahora solo suben hacia -z. */
  ascend: '-z';
  color: string;
}

export function stairsBlocks(st: Stairs): Block[] {
  return Array.from({ length: st.steps }, (_, i) => ({
    x: st.x,
    z: st.z - st.stepDepth / 2 - i * st.stepDepth,
    width: st.width,
    depth: st.stepDepth,
    height: (i + 1) * st.stepHeight,
    color: st.color,
  }));
}

export function stairsRamp(st: Stairs): Ramp {
  const length = st.steps * st.stepDepth;
  return {
    x: st.x,
    z: st.z - length / 2,
    width: st.width,
    length,
    height: st.steps * st.stepHeight,
    ascend: st.ascend,
    color: st.color,
  };
}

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

/** Grosor de la losa de una rampa. */
const RAMP_THICKNESS = 0.2;

/** Transformación de una rampa: centro de la losa, ángulo y rotación (cuaternión). */
export function rampTransform(r: Ramp): {
  center: { x: number; y: number; z: number };
  halfExtents: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
} {
  const angle = Math.atan2(r.height, r.length);
  const hyp = Math.hypot(r.height, r.length);
  // La losa se apoya bajo la superficie inclinada: centro de la superficie menos medio grosor en la normal.
  const nUp = Math.cos(angle);
  const nBack = Math.sin(angle);
  const half = RAMP_THICKNESS / 2;
  let x = r.x;
  let z = r.z;
  let rotation: { x: number; y: number; z: number; w: number };
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  let halfExtents: { x: number; y: number; z: number };
  switch (r.ascend) {
    case '-z': // gira alrededor de +X: el extremo -z sube
      rotation = { x: s, y: 0, z: 0, w: c };
      z += nBack * half;
      halfExtents = { x: r.width / 2, y: half, z: hyp / 2 };
      break;
    case '+z':
      rotation = { x: -s, y: 0, z: 0, w: c };
      z -= nBack * half;
      halfExtents = { x: r.width / 2, y: half, z: hyp / 2 };
      break;
    case '+x': // gira alrededor de +Z: el extremo +x sube
      rotation = { x: 0, y: 0, z: s, w: c };
      x -= nBack * half;
      halfExtents = { x: hyp / 2, y: half, z: r.width / 2 };
      break;
    case '-x':
      rotation = { x: 0, y: 0, z: -s, w: c };
      x += nBack * half;
      halfExtents = { x: hyp / 2, y: half, z: r.width / 2 };
      break;
  }
  return { center: { x, y: r.height / 2 - nUp * half, z }, halfExtents, rotation };
}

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
