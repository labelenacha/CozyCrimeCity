import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CURB,
  HOUSE_FOOTPRINT,
  LANE,
  PLAYGROUND_CRATES,
  PLAYGROUND_RAMP,
  PLAYGROUND_RAMP_TERRACE,
  PLAYGROUND_STAIRS,
  PLAYGROUND_STAIRS_TERRACE,
  SIDEWALK,
} from '../data/city-pieces';
import type { PieceId, RoadKind, Side } from '../world/city/types';
import { stairsBlocks } from '../world/city/ramps';
import { toonMaterial } from './materials';
import { PALETTE } from './palette';

/** Una sub-malla de una pieza: una por material (y una más si va teñida por instancia). */
export interface PiecePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Se multiplica por el color de la instancia (paredes de la casa, `*_tint` en el glb). */
  tint: boolean;
}

const CELL = 6;
const HALF = CELL / 2;

/** Caja con la base en `y` (por defecto 0), centrada en (x, z). */
function box(x: number, z: number, w: number, d: number, h: number, y = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y + h / 2, z);
  return g;
}

/** Plano horizontal (solo cara superior) a la altura `y`. */
function plane(x: number, z: number, w: number, d: number, y: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** Une las geometrías en una sola (solo posición y normal, sin índice). */
function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = geos.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) {
      if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
    }
    return n;
  });
  const out = mergeGeometries(flat, false);
  if (!out) throw new Error('city-greybox: no se pudo unir la geometría');
  return out;
}

type Layers = Map<string, { color: string; tint: boolean; geos: THREE.BufferGeometry[] }>;

function layer(layers: Layers, color: string, tint = false): THREE.BufferGeometry[] {
  const key = `${color}|${tint}`;
  let l = layers.get(key);
  if (!l) {
    l = { color, tint, geos: [] };
    layers.set(key, l);
  }
  return l.geos;
}

function toParts(layers: Layers): PiecePart[] {
  return [...layers.values()].map((l) => ({
    geometry: merge(l.geos),
    material: toonMaterial(l.color),
    tint: l.tint,
  }));
}

/** Lados abiertos (conectan con otra calle) de cada pieza de calle en su orientación base. */
const OPEN: Record<RoadKind, readonly Side[]> = {
  straight: ['N', 'S'],
  corner: ['N', 'E'],
  tee: ['N', 'E', 'S'],
  cross: ['N', 'E', 'S', 'W'],
  end: ['N'],
};

function roadParts(kind: RoadKind): PiecePart[] {
  const open = new Set<Side>(OPEN[kind]);
  const layers: Layers = new Map();
  // Calzada a y = 0
  layer(layers, PALETTE.asphalt).push(plane(0, 0, CELL, CELL, 0));
  const side = layer(layers, PALETTE.sidewalk);
  const inner = HALF - SIDEWALK / 2;
  // Veredas en los lados cerrados. N/S cubren todo el ancho; E/W solo hasta las de N/S.
  if (!open.has('N')) side.push(box(0, -inner, CELL, SIDEWALK, CURB));
  if (!open.has('S')) side.push(box(0, inner, CELL, SIDEWALK, CURB));
  const z0 = open.has('N') ? -HALF : -HALF + SIDEWALK;
  const z1 = open.has('S') ? HALF : HALF - SIDEWALK;
  if (!open.has('E')) side.push(box(inner, (z0 + z1) / 2, SIDEWALK, z1 - z0, CURB));
  if (!open.has('W')) side.push(box(-inner, (z0 + z1) / 2, SIDEWALK, z1 - z0, CURB));
  // Esquinas interiores: cuadrado de vereda donde los dos lados vecinos están abiertos.
  for (const [sz, nz] of [['N', -1], ['S', 1]] as const) {
    for (const [sx, nx] of [['E', 1], ['W', -1]] as const) {
      if (open.has(sz) && open.has(sx)) side.push(box(nx * inner, nz * inner, SIDEWALK, SIDEWALK, CURB));
    }
  }
  // Cruces peatonales en los lados abiertos de tee y cross.
  if (kind === 'tee' || kind === 'cross') {
    const stripes = layer(layers, PALETTE.crosswalk);
    const roadHalf = LANE; // medio ancho de la calzada
    const depth = 1;
    const mid = HALF - 0.5 - SIDEWALK / 2; // centro de la franja, hacia el borde de la celda
    for (const s of open) {
      for (let i = -2; i <= 2; i++) {
        const along = (i * roadHalf) / 2.75; // 5 franjas repartidas en la calzada
        const horizontal = s === 'E' || s === 'W';
        const sign = s === 'N' || s === 'W' ? -1 : 1;
        const x = horizontal ? sign * mid : along;
        const z = horizontal ? along : sign * mid;
        stripes.push(plane(x, z, horizontal ? depth : 0.4, horizontal ? 0.4 : depth, 0.01));
      }
    }
  }
  return toParts(layers);
}

function lotParts(): PiecePart[] {
  return [{ geometry: merge([box(0, 0, CELL, CELL, CURB)]), material: toonMaterial(PALETTE.lotGrass), tint: false }];
}

function plazaParts(): PiecePart[] {
  // Se apoya sobre `lot_ground` (la instancia ya está en y = CURB): losa fina local desde 0.
  return [{ geometry: merge([box(0, 0, CELL, CELL, 0.03)]), material: toonMaterial(PALETTE.plaza), tint: false }];
}

function houseParts(): PiecePart[] {
  const layers: Layers = new Map();
  const s = HOUSE_FOOTPRINT;
  const wallH = 2;
  layer(layers, PALETTE.houseWalls, true).push(box(0, 0, s, s, wallH));
  // Techo a cuatro aguas: pirámide de base cuadrada con alero.
  const roof = new THREE.ConeGeometry(((s + 0.6) / 2) * Math.SQRT2, 3 - wallH, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, wallH + (3 - wallH) / 2, 0);
  layer(layers, PALETTE.roof).push(roof);
  // Puerta en el frente (+Z)
  layer(layers, PALETTE.houseDoor).push(box(0, s / 2 + 0.03, 0.8, 0.08, 1.4));
  return toParts(layers);
}

function treeParts(): PiecePart[] {
  const layers: Layers = new Map();
  const trunk = new THREE.CylinderGeometry(0.12, 0.17, 1.3, 6);
  trunk.translate(0, 0.65, 0);
  layer(layers, PALETTE.trunk).push(trunk);
  const crown = new THREE.SphereGeometry(0.95, 8, 6);
  crown.translate(0, 1.9, 0);
  const top = new THREE.SphereGeometry(0.6, 8, 6);
  top.translate(0.2, 2.5, 0.1);
  layer(layers, PALETTE.foliage).push(crown, top);
  return toParts(layers);
}

function lampParts(): PiecePart[] {
  const layers: Layers = new Map();
  const post = new THREE.CylinderGeometry(0.06, 0.09, 3, 6);
  post.translate(0, 1.5, 0);
  layer(layers, PALETTE.lampPost).push(post, box(0, 0, 0.3, 0.3, 0.1));
  const bulb = new THREE.SphereGeometry(0.22, 8, 6);
  bulb.translate(0, 3.1, 0);
  layer(layers, PALETTE.lampLight).push(bulb);
  return toParts(layers);
}

function benchParts(): PiecePart[] {
  const layers: Layers = new Map();
  const g = layer(layers, PALETTE.benchWood);
  g.push(box(0, 0, 1.6, 0.5, 0.08, 0.37)); // asiento
  g.push(box(0, -0.22, 1.6, 0.07, 0.4, 0.45)); // respaldo
  g.push(box(-0.7, 0, 0.1, 0.4, 0.37), box(0.7, 0, 0.1, 0.4, 0.37)); // patas
  return toParts(layers);
}

/** Cuña (rampa) que sube hacia -Z, con la base en y = 0. */
function wedge(x: number, z: number, width: number, length: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(length, 0), new THREE.Vector2(length, height)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Eje de la forma: x → -Z (hacia arriba de la rampa), y → +Y, z (extrusión) → +X.
  g.applyMatrix4(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)),
  );
  g.translate(x - width / 2, 0, z + length / 2);
  return g;
}

function playgroundParts(): PiecePart[] {
  const layers: Layers = new Map();
  const wood = layer(layers, PALETTE.benchWood);
  const stone = layer(layers, PALETTE.plaza);
  const mint = layer(layers, PALETTE.lampPost);
  for (const b of stairsBlocks({ ...PLAYGROUND_STAIRS, color: '' })) wood.push(box(b.x, b.z, b.width, b.depth, b.height));
  for (const t of [PLAYGROUND_STAIRS_TERRACE, PLAYGROUND_RAMP_TERRACE]) stone.push(box(t.x, t.z, t.width, t.depth, t.height));
  const r = PLAYGROUND_RAMP;
  mint.push(wedge(r.x, r.z, r.width, r.length, r.height));
  for (const c of PLAYGROUND_CRATES) wood.push(box(c.x, c.z, c.width, c.depth, c.height));
  return toParts(layers);
}

/** Geometría greybox de una pieza, en coordenadas locales (base en y = 0, centrada en X/Z, frente +Z). */
export function greyboxParts(id: PieceId): PiecePart[] {
  switch (id) {
    case 'road_straight':
      return roadParts('straight');
    case 'road_corner':
      return roadParts('corner');
    case 'road_tee':
      return roadParts('tee');
    case 'road_cross':
      return roadParts('cross');
    case 'road_end':
      return roadParts('end');
    case 'lot_ground':
      return lotParts();
    case 'plaza_floor':
      return plazaParts();
    case 'house_small':
      return houseParts();
    case 'tree_autumn':
      return treeParts();
    case 'street_lamp':
      return lampParts();
    case 'bench':
      return benchParts();
    case 'playground':
      return playgroundParts();
  }
}
