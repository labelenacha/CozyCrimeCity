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
import { SEA_SURFACE_Y } from '../world/city/sea';
import { toonGradient, toonMaterial } from './materials';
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

let sharedVertexMat: THREE.MeshToonMaterial | null = null;
function vertexToon(): THREE.MeshToonMaterial {
  if (!sharedVertexMat) {
    sharedVertexMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  }
  return sharedVertexMat;
}

/** Pinta todos los vértices de una geometría con `hex` (en espacio lineal, igual que `toonMaterial`). */
function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const n = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(n.attributes)) {
    if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
  }
  const count = n.getAttribute('position').count;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  n.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return n;
}

function toParts(layers: Layers): PiecePart[] {
  const parts: PiecePart[] = [];
  const staticGeos: THREE.BufferGeometry[] = [];
  for (const l of layers.values()) {
    if (l.tint) {
      parts.push({
        geometry: merge(l.geos),
        material: toonMaterial(l.color),
        tint: true,
      });
    } else {
      for (const g of l.geos) staticGeos.push(paint(g, l.color));
    }
  }
  if (staticGeos.length > 0) {
    const merged = mergeGeometries(staticGeos, false);
    if (!merged) throw new Error('city-greybox: no se pudo unir la geometría');
    parts.unshift({
      geometry: merged,
      material: vertexToon(),
      tint: false,
    });
  }
  return parts;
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

// --- Granja ---

function farmBarnParts(): PiecePart[] {
  const layers: Layers = new Map();
  const red = layer(layers, PALETTE.barnRed);
  const roof = layer(layers, PALETTE.barnRoof);
  const trim = layer(layers, PALETTE.trim);
  // Cuerpo del granero
  red.push(box(0, 0, 4.6, 4.2, 2.6));
  // Techo a dos aguas estilo granero
  const peak = new THREE.ConeGeometry(3.45, 1.7, 4);
  peak.rotateY(Math.PI / 4);
  peak.scale(1.04, 1, 0.96);
  peak.translate(0, 2.6 + 0.85, 0);
  roof.push(peak);
  // Puerta doble con marco blanco (+Z) y ventana del pajar
  trim.push(
    box(0, 2.13, 1.8, 0.08, 1.8, 0),
    box(0, 2.15, 0.14, 0.1, 1.8, 0),
    box(0, 2.15, 1.8, 0.1, 0.14, 0.85),
    box(0, 2.13, 0.85, 0.08, 0.65, 2.0),
    box(-2.26, 2.06, 0.14, 0.14, 2.6, 0),
    box(2.26, 2.06, 0.14, 0.14, 2.6, 0),
  );
  return toParts(layers);
}

function farmCropParts(): PiecePart[] {
  const layers: Layers = new Map();
  const trough = layer(layers, '#9b714d');
  const soil = layer(layers, PALETTE.soil);
  const wood = layer(layers, PALETTE.benchWood);
  // Base de tierra arada (surcos hundidos)
  trough.push(box(0, 0, 5.45, 5.45, 0.07));
  // 5 caballones/lomos redondeados de tierra labrada
  for (let i = -2; i <= 2; i++) {
    const x = i * 1.05;
    const ridge = new THREE.CylinderGeometry(0.28, 0.36, 4.95, 6);
    ridge.rotateX(Math.PI / 2);
    ridge.scale(1.08, 0.56, 1);
    ridge.translate(x, 0.12, 0);
    soil.push(ridge);
  }
  // Bordes bajos de madera rústica delimitando la parcela
  wood.push(
    box(0, -2.74, 5.42, 0.1, 0.14),
    box(0, 2.74, 5.42, 0.1, 0.14),
    box(-2.74, 0, 0.1, 5.42, 0.14),
    box(2.74, 0, 0.1, 5.42, 0.14),
  );
  // Postes esquineros redondeados con tope cónico
  for (const sx of [-2.74, 2.74]) {
    for (const sz of [-2.74, 2.74]) {
      const post = new THREE.CylinderGeometry(0.068, 0.08, 0.54, 7);
      post.translate(sx, 0.27, sz);
      const cap = new THREE.ConeGeometry(0.072, 0.11, 7);
      cap.translate(sx, 0.595, sz);
      wood.push(post, cap);
    }
  }
  return toParts(layers);
}

function farmCottageParts(): PiecePart[] {
  const layers: Layers = new Map();
  const walls = layer(layers, PALETTE.white, true);
  const roof = layer(layers, PALETTE.roof);
  const wood = layer(layers, PALETTE.benchWood);
  walls.push(box(0, 0, 3.2, 3.2, 1.75));
  const r = new THREE.ConeGeometry(2.65, 1.35, 4);
  r.rotateY(Math.PI / 4);
  r.translate(0, 1.75 + 0.675, 0);
  roof.push(r, box(0.95, -0.7, 0.42, 0.42, 1.1, 2.1));
  // Puerta y ventanita
  wood.push(box(0, 1.63, 0.72, 0.08, 1.25), box(-0.95, 1.63, 0.55, 0.08, 0.55, 0.75));
  return toParts(layers);
}

function farmWindmillParts(): PiecePart[] {
  const layers: Layers = new Map();
  const stone = layer(layers, PALETTE.windmillStone);
  const roof = layer(layers, PALETTE.roof);
  const wood = layer(layers, PALETTE.benchWood);
  const tower = new THREE.CylinderGeometry(0.92, 1.38, 4.6, 8);
  tower.translate(0, 2.3, 0);
  stone.push(tower);
  const cap = new THREE.ConeGeometry(1.18, 1.25, 8);
  cap.translate(0, 4.6 + 0.625, 0);
  roof.push(cap);
  // Puerta y eje frontal donde giran las aspas animadas
  wood.push(box(0, 1.28, 0.75, 0.18, 1.35), box(0, 1.05, 0.35, 0.45, 0.35, 3.95));
  return toParts(layers);
}

function farmPastureParts(): PiecePart[] {
  const layers: Layers = new Map();
  const wood = layer(layers, PALETTE.benchWood);
  const hay = layer(layers, PALETTE.hay);
  const water = layer(layers, PALETTE.oceanWater);
  // Fardos de heno y bebedero en una esquina (la cerca perimetral se instancia aparte con `farm_fence`)
  hay.push(box(-1.85, -1.85, 0.9, 0.65, 0.55), box(-1.2, -2.05, 0.65, 0.85, 0.5));
  wood.push(box(1.8, -2.15, 1.2, 0.55, 0.36));
  water.push(box(1.8, -2.15, 1.0, 0.38, 0.06, 0.32));
  return toParts(layers);
}

function farmFenceParts(): PiecePart[] {
  const layers: Layers = new Map();
  const wood = layer(layers, PALETTE.benchWood);
  // Tramo de cerca/valla de madera (2,85 m de ancho) con dos rieles horizontales y tres postes
  wood.push(box(0, 0, 2.85, 0.08, 0.1, 0.35), box(0, 0, 2.85, 0.08, 0.1, 0.68));
  for (const px of [-1.38, 0, 1.38]) {
    wood.push(box(px, 0, 0.14, 0.14, 0.88));
  }
  return toParts(layers);
}

// --- Industrial ---

function indGroundParts(): PiecePart[] {
  return [{ geometry: merge([box(0, 0, CELL, CELL, CURB)]), material: toonMaterial(PALETTE.indConcrete), tint: false }];
}

function indFactoryParts(): PiecePart[] {
  const layers: Layers = new Map();
  const walls = layer(layers, PALETTE.white, true);
  const steel = layer(layers, PALETTE.indSteel);
  const chimney = layer(layers, PALETTE.indChimney);
  // Nave industrial
  walls.push(box(0, 0, 4.8, 4.6, 3.2));
  // Techo diente de sierra (3 crestas)
  for (const z of [-1.4, 0, 1.4]) {
    steel.push(wedge(0, z, 4.85, 1.35, 0.95));
  }
  // Portón metálico de carga (+Z) y ventana lateral
  steel.push(box(0.5, 2.33, 2.0, 0.08, 2.1), box(-1.3, 2.33, 1.1, 0.08, 0.8, 1.4));
  // Chimenea alta
  const stack = new THREE.CylinderGeometry(0.32, 0.44, 6.8, 8);
  stack.translate(-1.7, 3.4, -1.55);
  chimney.push(stack);
  return toParts(layers);
}

function indSiloParts(): PiecePart[] {
  const layers: Layers = new Map();
  const steel = layer(layers, PALETTE.indSteel);
  const accent = layer(layers, PALETTE.indAccent);
  for (const sx of [-1.15, 1.15]) {
    const cyl = new THREE.CylinderGeometry(0.95, 0.95, 4.8, 10);
    cyl.translate(sx, 2.4, -0.65);
    const dome = new THREE.SphereGeometry(0.95, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.translate(sx, 4.8, -0.65);
    steel.push(cyl, dome);
  }
  // Pasarela superior y tanque horizontal frontal
  accent.push(box(0, -0.65, 2.5, 0.45, 0.16, 4.65));
  const tank = new THREE.CylinderGeometry(0.62, 0.62, 3.2, 10);
  tank.rotateZ(Math.PI / 2);
  tank.translate(0, 0.85, 1.45);
  accent.push(tank);
  steel.push(box(-1.0, 1.45, 0.25, 0.8, 0.5), box(1.0, 1.45, 0.25, 0.8, 0.5));
  return toParts(layers);
}

function indYardParts(): PiecePart[] {
  const layers: Layers = new Map();
  const container = layer(layers, PALETTE.white, true);
  const wood = layer(layers, PALETTE.benchWood);
  // Contenedor de carga principal y otro más chico encima
  container.push(box(0, 0, 4.2, 1.85, 1.8), box(-0.7, 0, 2.4, 1.7, 1.5, 1.8));
  // Cajas de madera
  wood.push(box(1.5, 1.65, 0.9, 0.9, 0.85), box(0.45, 1.7, 0.75, 0.75, 0.65));
  return toParts(layers);
}

// --- Ciudad (Torres) ---

function cityTowerAParts(): PiecePart[] {
  const layers: Layers = new Map();
  const body = layer(layers, PALETTE.white, true);
  const glass = layer(layers, PALETTE.windowGlass);
  const roof = layer(layers, PALETTE.towerRoof);
  body.push(box(0, 0, 4.4, 4.4, 10.4));
  // Franjas de ventanas en todos los pisos
  for (let y = 1.6; y <= 9.0; y += 1.45) {
    glass.push(box(0, 0, 4.48, 3.6, 0.72, y), box(0, 0, 3.6, 4.48, 0.72, y));
  }
  // Entrada en planta baja y caseta de azotea
  glass.push(box(0, 2.23, 1.6, 0.08, 1.35));
  roof.push(box(0, 0, 4.6, 4.6, 0.3, 10.4), box(-0.6, -0.6, 1.6, 1.4, 0.9, 10.7));
  return toParts(layers);
}

function cityTowerBParts(): PiecePart[] {
  const layers: Layers = new Map();
  const body = layer(layers, PALETTE.white, true);
  const glass = layer(layers, PALETTE.windowGlass);
  const roof = layer(layers, PALETTE.towerRoof);
  // Torre escalonada más alta (13,4 m + antena)
  body.push(box(0, 0, 4.6, 4.6, 7.6), box(0, 0, 3.4, 3.4, 5.8, 7.6));
  for (let y = 1.5; y <= 6.4; y += 1.5) {
    glass.push(box(0, 0, 4.68, 3.8, 0.75, y), box(0, 0, 3.8, 4.68, 0.75, y));
  }
  for (let y = 8.4; y <= 12.2; y += 1.5) {
    glass.push(box(0, 0, 3.48, 2.7, 0.72, y), box(0, 0, 2.7, 3.48, 0.72, y));
  }
  roof.push(box(0, 0, 3.6, 3.6, 0.28, 13.4));
  const spire = new THREE.CylinderGeometry(0.05, 0.12, 2.4, 6);
  spire.translate(0, 13.68 + 1.2, 0);
  roof.push(spire);
  return toParts(layers);
}

// --- Playa ---

function beachSandParts(): PiecePart[] {
  return [{ geometry: merge([box(0, 0, CELL, CELL, CURB)]), material: toonMaterial(PALETTE.beachSand), tint: false }];
}

let waterSurfaceMat: THREE.MeshToonMaterial | null = null;
function sharedWaterSurfaceMaterial(): THREE.MeshToonMaterial {
  if (!waterSurfaceMat) {
    waterSurfaceMat = new THREE.MeshToonMaterial({
      color: PALETTE.oceanWater,
      gradientMap: toonGradient(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
  }
  return waterSurfaceMat;
}

function beachWaterParts(): PiecePart[] {
  return [{ geometry: plane(0, 0, CELL, CELL, SEA_SURFACE_Y), material: sharedWaterSurfaceMaterial(), tint: false }];
}

function beachUmbrellaParts(): PiecePart[] {
  const layers: Layers = new Map();
  const wood = layer(layers, PALETTE.benchWood);
  const canopy = layer(layers, PALETTE.white, true);
  const pole = new THREE.CylinderGeometry(0.05, 0.06, 2.15, 6);
  pole.translate(0, 1.075, 0);
  wood.push(pole);
  const top = new THREE.ConeGeometry(1.15, 0.52, 8);
  top.translate(0, 2.12, 0);
  canopy.push(top);
  return toParts(layers);
}

function beachTowelParts(): PiecePart[] {
  const layers: Layers = new Map();
  const towel = layer(layers, PALETTE.white, true);
  const trim = layer(layers, PALETTE.white);
  towel.push(box(0, 0, 0.95, 1.75, 0.035));
  trim.push(box(0, -0.72, 0.95, 0.16, 0.045), box(0, 0.72, 0.95, 0.16, 0.045));
  return toParts(layers);
}

function beachVolleyballNetParts(): PiecePart[] {
  const layers: Layers = new Map();
  const wood = layer(layers, PALETTE.benchWood);
  const net = layer(layers, PALETTE.white);
  const accent = layer(layers, PALETTE.awningCoral);
  // Dos postes de madera a lo largo de Z (cancha oeste -X vs este +X, muy legible en cámara isométrica)
  for (const pz of [-1.65, 1.65]) {
    const post = new THREE.CylinderGeometry(0.055, 0.065, 1.75, 8);
    post.translate(0, 0.875, pz);
    wood.push(post);
    const cap = new THREE.SphereGeometry(0.07, 8, 6);
    cap.translate(0, 1.76, pz);
    accent.push(cap);
  }
  // Cinta superior e inferior de la red (altura 0.95..1.65 m)
  net.push(
    box(0, 0, 0.05, 3.24, 0.08, 1.58),
    box(0, 0, 0.04, 3.24, 0.05, 0.96),
  );
  // Cuerdas horizontales y verticales de la malla
  for (const hy of [1.12, 1.28, 1.44]) {
    net.push(box(0, 0, 0.025, 3.2, 0.025, hy));
  }
  for (let i = -6; i <= 6; i++) {
    net.push(box(0, i * 0.24, 0.025, 0.025, 0.62, 0.98));
  }
  // Líneas suaves de la cancha sobre la arena (5.0 m × 3.3 m)
  const lineW = 0.06;
  const lineH = 0.015;
  accent.push(
    box(-2.45, 0, lineW, 3.3, lineH, 0.005),
    box(2.45, 0, lineW, 3.3, lineH, 0.005),
    box(0, -1.65, 4.96, lineW, lineH, 0.005),
    box(0, 1.65, 4.96, lineW, lineH, 0.005),
  );
  return toParts(layers);
}

function palmTreeParts(): PiecePart[] {
  const layers: Layers = new Map();
  const trunk = layer(layers, PALETTE.trunk);
  const leaves = layer(layers, PALETTE.palmLeaf);
  // Tronco curvo en 3 segmentos
  const segs: readonly [number, number, number, number][] = [
    [0, 0.6, 0.18, 0.15],
    [0.12, 1.75, 0.15, 0.13],
    [0.28, 2.85, 0.13, 0.1],
  ];
  for (const [ox, oy, rb, rt] of segs) {
    const c = new THREE.CylinderGeometry(rt, rb, 1.25, 6);
    c.rotateZ(-0.12);
    c.translate(ox, oy, 0);
    trunk.push(c);
  }
  // 6 hojas de palmera en abanico
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const frond = new THREE.BoxGeometry(0.45, 0.09, 1.65);
    frond.rotateX(0.32);
    frond.translate(0, 0, 0.78);
    frond.rotateY(angle);
    frond.translate(0.34, 3.45, 0);
    leaves.push(frond);
  }
  return toParts(layers);
}

function policeStationParts(): PiecePart[] {
  const layers: Layers = new Map();
  layer(layers, PALETTE.stoneDark).push(box(0, 0, 4.6, 4.6, 0.26, 0));
  layer(layers, PALETTE.stoneBase).push(box(0, 0, 4.44, 4.44, 1.98, 0.24));
  layer(layers, PALETTE.windmillStone).push(box(0, 0, 4.4, 4.4, 2.0, 2.34));
  layer(layers, PALETTE.policeBlue).push(
    box(0, 0, 4.48, 4.48, 0.34, 3.96),
    box(0, 2.54, 1.96, 0.72, 0.2, 2.04),
  );
  layer(layers, PALETTE.trim).push(
    box(0, 0, 4.62, 4.62, 0.16, 2.2),
    box(0, 0, 4.72, 4.72, 0.22, 4.28),
    box(0, 2.18, 2.75, 0.28, 0.86, 4.52),
  );
  layer(layers, PALETTE.towerRoof).push(box(0, 0, 4.12, 4.12, 0.12, 4.5));
  layer(layers, PALETTE.policeBlueDark).push(
    box(0, 2.25, 1.28, 0.08, 1.4, 0.3),
    box(0, 2.28, 2.52, 0.14, 0.64, 4.62),
  );
  layer(layers, PALETTE.brassGold).push(box(0, 2.36, 0.42, 0.08, 0.42, 4.74));
  return toParts(layers);
}

/** Losa de la base; la pista suma borde blanco (−X), media línea central (+X) y, en las puntas, cebra. */
function milGroundParts(kind: 'ground' | 'runway' | 'end'): PiecePart[] {
  const layers: Layers = new Map();
  layer(layers, kind === 'ground' ? PALETTE.indConcrete : PALETTE.asphalt).push(box(0, 0, CELL, CELL, CURB, 0));
  const top = CURB + 0.012;
  if (kind === 'ground') {
    layer(layers, PALETTE.stoneDark).push(plane(0, HALF - 0.03, CELL, 0.06, top), plane(HALF - 0.03, 0, 0.06, CELL, top));
    return toParts(layers);
  }
  const paint = layer(layers, PALETTE.crosswalk);
  paint.push(plane(-HALF + 0.35, 0, 0.16, CELL, top));
  if (kind === 'end') for (let i = 0; i < 4; i++) paint.push(plane(-1.75 + i * 1.2, 0, 0.55, 3.8, top));
  else paint.push(plane(HALF - 0.08, 0, 0.16, 3, top));
  return toParts(layers);
}

function milHangarParts(): PiecePart[] {
  const layers: Layers = new Map();
  layer(layers, PALETTE.milOlive).push(
    box(-4.6, 0, 0.4, 9.2, 3, 0),
    box(4.6, 0, 0.4, 9.2, 3, 0),
    box(0, -4.5, 9.2, 0.3, 4.4, 0),
    box(0, 0, 9.4, 9.4, 1, 3.4),
  );
  return toParts(layers);
}

function milTowerParts(): PiecePart[] {
  const layers: Layers = new Map();
  layer(layers, PALETTE.windmillStone).push(box(0, 0, 2.4, 2.4, 5.2, 0));
  layer(layers, PALETTE.windowGlass).push(box(0, 0, 3.6, 3.6, 1.4, 5.4));
  layer(layers, PALETTE.milOlive).push(box(0, 0, 3.9, 3.9, 0.3, 5.1), box(0, 0, 4, 4, 0.4, 6.8));
  return toParts(layers);
}

function milFenceParts(): PiecePart[] {
  const layers: Layers = new Map();
  layer(layers, PALETTE.metalDark).push(...[-2.9, 0, 2.9].map((x) => box(x, 0, 0.12, 0.12, 1.6, 0)));
  layer(layers, PALETTE.metalLight).push(...[0.4, 0.9, 1.4].map((y) => box(0, 0, 6, 0.05, 0.07, y)));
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
    case 'police_station':
      return policeStationParts();
    case 'tree_autumn':
      return treeParts();
    case 'street_lamp':
      return lampParts();
    case 'bench':
      return benchParts();
    case 'playground':
      return playgroundParts();
    case 'farm_barn':
      return farmBarnParts();
    case 'farm_crop':
      return farmCropParts();
    case 'farm_cottage':
      return farmCottageParts();
    case 'farm_windmill':
      return farmWindmillParts();
    case 'farm_pasture':
      return farmPastureParts();
    case 'farm_fence':
      return farmFenceParts();
    case 'ind_ground':
      return indGroundParts();
    case 'ind_factory':
      return indFactoryParts();
    case 'ind_silo':
      return indSiloParts();
    case 'ind_yard':
      return indYardParts();
    case 'city_tower_a':
      return cityTowerAParts();
    case 'city_tower_b':
      return cityTowerBParts();
    case 'beach_sand':
      return beachSandParts();
    case 'beach_water':
      return beachWaterParts();
    case 'beach_umbrella':
      return beachUmbrellaParts();
    case 'beach_towel':
      return beachTowelParts();
    case 'beach_volleyball_net':
      return beachVolleyballNetParts();
    case 'palm_tree':
      return palmTreeParts();
    case 'mil_ground':
      return milGroundParts('ground');
    case 'mil_runway':
      return milGroundParts('runway');
    case 'mil_runway_end':
      return milGroundParts('end');
    case 'mil_hangar':
      return milHangarParts();
    case 'mil_tower':
      return milTowerParts();
    case 'mil_fence':
      return milFenceParts();
  }
}
