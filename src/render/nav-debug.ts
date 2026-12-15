import * as THREE from 'three';
import type { NavGraph, NavNode } from '../world/city/types';

/** Colores del dibujo de depuración del grafo. */
const LANE_COLOR = '#3a7bd5';
const WALK_COLOR = '#2e9e5b';
const CROSSWALK_COLOR = '#ff4fa3';
/** Altura extra sobre el suelo para que las líneas no parpadeen con el piso. */
const LIFT = 0.05;
/** Largo y apertura de las flechas de los carriles. */
const ARROW = 0.5;

/**
 * Dibujo del grafo de navegación: carriles (con flechas en el sentido de marcha), senderos y
 * cruces peatonales resaltados. Empieza oculto; se alterna con la tecla N y el panel visible.
 */
export function buildNavDebug(graph: NavGraph): THREE.Group {
  const group = new THREE.Group();
  group.name = 'nav-debug';
  group.visible = false;

  const lanePts: number[] = [];
  const laneNodes = byId(graph.lanes.nodes);
  for (const e of graph.lanes.edges) {
    const a = laneNodes.get(e.from);
    const b = laneNodes.get(e.to);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue; // aristas de largo 0 entre celdas vecinas
    lanePts.push(a.x, a.y + LIFT, a.z, b.x, b.y + LIFT, b.z);
    // Punta de flecha en el medio del tramo.
    const ux = dx / len;
    const uz = dz / len;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const y = (a.y + b.y) / 2 + LIFT;
    for (const side of [-1, 1]) {
      const tx = mx - ux * ARROW + -uz * side * ARROW * 0.5;
      const tz = mz - uz * ARROW + ux * side * ARROW * 0.5;
      lanePts.push(mx, y, mz, tx, y, tz);
    }
  }

  const walkPts: number[] = [];
  const crossPts: number[] = [];
  const walkNodes = byId(graph.walkways.nodes);
  for (const e of graph.walkways.edges) {
    const a = walkNodes.get(e.from);
    const b = walkNodes.get(e.to);
    if (!a || !b) continue;
    (e.crosswalk ? crossPts : walkPts).push(a.x, a.y + LIFT, a.z, b.x, b.y + LIFT, b.z);
  }

  group.add(segments(lanePts, LANE_COLOR), segments(walkPts, WALK_COLOR), segments(crossPts, CROSSWALK_COLOR));
  return group;
}

function byId(nodes: readonly NavNode[]): Map<string, NavNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

function segments(points: number[], color: string): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const material = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
  const lines = new THREE.LineSegments(geometry, material);
  lines.renderOrder = 10;
  return lines;
}
