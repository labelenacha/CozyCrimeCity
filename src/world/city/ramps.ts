/**
 * Rampas y escaleras (geometría de colisión). Movido desde `greybox.ts` (H1) sin cambios de
 * comportamiento; las usan el barrio modular y, hasta la tarea 7, el greybox.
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
