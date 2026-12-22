import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonGradient } from './materials';

/** Contorno marrón compartido con los personajes animales del juego (`PedestrianRenderer`). */
export const LIVESTOCK_OUTLINE_COLOR = '#502817';

const tmpColor = new THREE.Color();

/** Material toon con colores por vértice para combinar múltiples tonos en 1 sola draw call. */
export function vertexToonMaterial(): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color: '#ffffff',
    vertexColors: true,
    gradientMap: toonGradient(),
  });
}

/** Material de casco invertido (contorno marrón suave) idéntico al estilo de los animales del juego. */
export function createLivestockOutlineMaterial(width = 0.015): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: LIVESTOCK_OUTLINE_COLOR,
    side: THREE.BackSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;',
      );
  };
  return mat;
}

/** Prepara una geometría no indexada con atributo `color` (sRGB → lineal vía THREE.Color) y sin UVs. */
function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
  }
  const count = g.attributes.position!.count;
  const colors = new Float32Array(count * 3);
  tmpColor.set(hex);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function mergePainted(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!out) throw new Error('farm-models: no se pudo unir la geometría');
  return out;
}

function mergePlain(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = geos.map((geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    return g;
  });
  const out = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  if (!out) throw new Error('farm-models: no se pudo unir el contorno');
  return out;
}

function ellipsoid(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  wSeg = 12,
  hSeg = 10,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  g.scale(rx, ry, rz);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return paint(g, hex);
}

function outlineEllipsoid(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  wSeg = 10,
  hSeg = 8,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  g.scale(rx, ry, rz);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return g;
}

export interface QuadrupedGeometries {
  body: THREE.BufferGeometry;
  bodyOutline: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  headOutline: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  legOutline: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
}

/**
 * Vaca chibi cuadrúpeda con estética coherente con los animalitos del juego:
 * cuerpo regordete redondeado con manchas chocolate, ubre pastel, collar rojo con cencerro dorado,
 * cabeza grande expresiva con ojos brillantes, mejillas sonrojadas, hocico rosado, cuernitos crema
 * y orejas suaves; patas con pezuñas oscuras y cola articulada.
 */
export function buildCowGeometries(): QuadrupedGeometries {
  const CREAM = '#fcf7ee';
  const SPOT = '#5a3d31';
  const SNOUT = '#f4b8b8';
  const NOSTRIL = '#6b443a';
  const EYE = '#3b2218';
  const CATCHLIGHT = '#ffffff';
  const BLUSH = '#f29aa0';
  const HORN = '#ebd8b4';
  const COLLAR = '#d96c62';
  const BELL = '#f2c96b';
  const HOOF = '#4a332a';

  // --- Cuerpo (centrado en y = 0.45, frente en +Z) ---
  const bodyParts: THREE.BufferGeometry[] = [
    // Torso principal regordete
    ellipsoid(0.31, 0.27, 0.44, 0, 0.46, -0.02, CREAM, 16, 12),
    // Pecho y cuello suave
    ellipsoid(0.22, 0.2, 0.2, 0, 0.54, 0.29, CREAM, 12, 10),
    // Manchas orgánicas abrazando los costados y lomo
    ellipsoid(0.24, 0.19, 0.22, -0.12, 0.53, -0.1, SPOT, 12, 10, 0, 0.15, 0.22),
    ellipsoid(0.21, 0.17, 0.19, 0.14, 0.47, 0.11, SPOT, 12, 10, 0, -0.12, -0.18),
    ellipsoid(0.18, 0.14, 0.17, 0.12, 0.56, -0.25, SPOT, 10, 8, 0.15, 0, -0.15),
    ellipsoid(0.14, 0.11, 0.13, -0.16, 0.41, 0.18, SPOT, 10, 8),
    // Ubre pastel suave debajo
    ellipsoid(0.12, 0.085, 0.12, 0, 0.23, -0.14, SNOUT, 10, 8),
    // Collar rojo + cencerro dorado
    (() => {
      const g = new THREE.TorusGeometry(0.19, 0.028, 8, 16);
      g.rotateX(Math.PI / 2 + 0.35);
      g.translate(0, 0.51, 0.31);
      return paint(g, COLLAR);
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(0.032, 0.048, 0.075, 8);
      g.translate(0, 0.36, 0.41);
      return paint(g, BELL);
    })(),
  ];

  const bodyOutline = mergePlain([
    outlineEllipsoid(0.31, 0.27, 0.44, 0, 0.46, -0.02, 12, 10),
    outlineEllipsoid(0.22, 0.2, 0.2, 0, 0.54, 0.29, 10, 8),
  ]);

  // --- Cabeza chibi articulada (pivote en cuello/cabeza) ---
  const headParts: THREE.BufferGeometry[] = [
    // Cráneo grande y cachetón
    ellipsoid(0.26, 0.23, 0.24, 0, 0.02, 0.02, CREAM, 16, 12),
    // Mancha marrón sobre el ojo/frente derecho
    ellipsoid(0.14, 0.13, 0.13, 0.11, 0.09, 0.09, SPOT, 10, 8, 0, 0, -0.2),
    // Mechón frontal
    ellipsoid(0.07, 0.055, 0.06, -0.02, 0.23, 0.08, CREAM, 8, 6),
    // Hocico rosado ancho y tierno
    ellipsoid(0.2, 0.125, 0.135, 0, -0.075, 0.2, SNOUT, 14, 10),
    // Fosas nasales pequeñas
    ellipsoid(0.024, 0.032, 0.018, -0.072, -0.055, 0.325, NOSTRIL, 8, 6, 0, 0, 0.25),
    ellipsoid(0.024, 0.032, 0.018, 0.072, -0.055, 0.325, NOSTRIL, 8, 6, 0, 0, -0.25),
    // Ojos grandes brillantes (marrón oscuro + destello blanco)
    ellipsoid(0.042, 0.048, 0.03, -0.145, 0.03, 0.215, EYE, 10, 8),
    ellipsoid(0.042, 0.048, 0.03, 0.145, 0.03, 0.215, EYE, 10, 8),
    ellipsoid(0.016, 0.018, 0.014, -0.132, 0.048, 0.24, CATCHLIGHT, 6, 6),
    ellipsoid(0.016, 0.018, 0.014, 0.158, 0.048, 0.24, CATCHLIGHT, 6, 6),
    // Mejillas sonrojadas
    ellipsoid(0.052, 0.03, 0.02, -0.195, -0.035, 0.165, BLUSH, 8, 6, 0, -0.4, 0),
    ellipsoid(0.052, 0.03, 0.02, 0.195, -0.035, 0.165, BLUSH, 8, 6, 0, 0.4, 0),
    // Cuernitos cortos redondeados
    (() => {
      const g = new THREE.ConeGeometry(0.046, 0.13, 8);
      g.rotateZ(0.32);
      g.rotateX(-0.12);
      g.translate(-0.14, 0.24, 0.01);
      return paint(g, HORN);
    })(),
    (() => {
      const g = new THREE.ConeGeometry(0.046, 0.13, 8);
      g.rotateZ(-0.32);
      g.rotateX(-0.12);
      g.translate(0.14, 0.24, 0.01);
      return paint(g, HORN);
    })(),
    // Orejas redondeadas suaves con interior rosado
    ellipsoid(0.12, 0.055, 0.06, -0.28, 0.1, -0.02, CREAM, 10, 8, 0, 0.18, 0.28),
    ellipsoid(0.085, 0.032, 0.03, -0.28, 0.095, 0.015, SNOUT, 8, 6, 0, 0.18, 0.28),
    ellipsoid(0.12, 0.055, 0.06, 0.28, 0.1, -0.02, SPOT, 10, 8, 0, -0.18, -0.28),
    ellipsoid(0.085, 0.032, 0.03, 0.28, 0.095, 0.015, SNOUT, 8, 6, 0, -0.18, -0.28),
  ];

  const headOutline = mergePlain([
    outlineEllipsoid(0.26, 0.23, 0.24, 0, 0.02, 0.02, 12, 10),
    outlineEllipsoid(0.2, 0.125, 0.135, 0, -0.075, 0.2, 10, 8),
    outlineEllipsoid(0.12, 0.055, 0.06, -0.28, 0.1, -0.02, 8, 6, 0, 0.18, 0.28),
    outlineEllipsoid(0.12, 0.055, 0.06, 0.28, 0.1, -0.02, 8, 6, 0, -0.18, -0.28),
  ]);

  // --- Pata articulada (pivote en la cadera/hombro y = 0, cuelga hacia -Y hasta -0.30) ---
  const legParts: THREE.BufferGeometry[] = [
    (() => {
      const g = new THREE.CapsuleGeometry(0.062, 0.14, 5, 10);
      g.translate(0, -0.12, 0);
      return paint(g, CREAM);
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(0.062, 0.068, 0.085, 10);
      g.translate(0, -0.255, 0);
      return paint(g, HOOF);
    })(),
  ];
  const legOutline = mergePlain([
    (() => {
      const g = new THREE.CapsuleGeometry(0.064, 0.18, 4, 8);
      g.translate(0, -0.16, 0);
      return g;
    })(),
  ]);

  // --- Cola articulada (pivote en la grupa, cuelga hacia atrás y abajo) ---
  const tail = mergePainted([
    (() => {
      const g = new THREE.CapsuleGeometry(0.022, 0.2, 4, 8);
      g.rotateX(-0.35);
      g.translate(0, -0.11, -0.05);
      return paint(g, CREAM);
    })(),
    ellipsoid(0.048, 0.072, 0.048, 0, -0.25, -0.1, SPOT, 8, 6),
  ]);

  return {
    body: mergePainted(bodyParts),
    bodyOutline,
    head: mergePainted(headParts),
    headOutline,
    leg: mergePainted(legParts),
    legOutline,
    tail,
  };
}

/**
 * Oveja chibi cuadrúpeda súper esponjosa:
 * cuerpo formado por una nube mullida de copos de lana crema, cabeza cálida marrón oscuro
 * con copete de lana esponjosa, ojos grandes con brillos blancos, mejillas rosadas y orejas caídas;
 * patas cortitas con pezuñas y colita pompona.
 */
export function buildSheepGeometries(): QuadrupedGeometries {
  const WOOL = '#faf3e6';
  const WOOL_SHADE = '#efe3cf';
  const FACE = '#4d403c';
  const HOOF = '#352925';
  const EYE = '#241612';
  const CATCHLIGHT = '#ffffff';
  const BLUSH = '#e89296';
  const INNER_EAR = '#d89c9c';

  // --- Cuerpo nube de lana (múltiples copos redondeados superpuestos) ---
  const puffs: Array<[number, number, number, number, string]> = [
    [0, 0.4, 0, 0.29, WOOL],
    [0, 0.43, 0.16, 0.23, WOOL],
    [0, 0.42, -0.17, 0.23, WOOL],
    [-0.17, 0.41, 0.08, 0.19, WOOL],
    [0.17, 0.41, 0.08, 0.19, WOOL],
    [-0.17, 0.4, -0.1, 0.19, WOOL],
    [0.17, 0.4, -0.1, 0.19, WOOL],
    [0, 0.54, 0.02, 0.2, WOOL],
    [-0.11, 0.51, -0.08, 0.16, WOOL],
    [0.11, 0.51, -0.08, 0.16, WOOL],
    [0, 0.34, 0.24, 0.17, WOOL_SHADE],
    [-0.14, 0.31, 0, 0.16, WOOL_SHADE],
    [0.14, 0.31, 0, 0.16, WOOL_SHADE],
    [0, 0.3, -0.21, 0.16, WOOL_SHADE],
  ];

  const bodyParts = puffs.map(([x, y, z, r, hex]) => ellipsoid(r, r * 0.92, r, x, y, z, hex, 10, 8));
  const bodyOutline = mergePlain(
    puffs.map(([x, y, z, r]) => outlineEllipsoid(r, r * 0.92, r, x, y, z, 8, 6)),
  );

  // --- Cabeza chibi articulada ---
  const headParts: THREE.BufferGeometry[] = [
    // Rostro redondeado y tierno
    ellipsoid(0.185, 0.165, 0.195, 0, 0, 0.02, FACE, 14, 12),
    // Hocico suave integrado
    ellipsoid(0.11, 0.08, 0.09, 0, -0.045, 0.165, FACE, 10, 8),
    // Naricita tierna pastel
    ellipsoid(0.036, 0.024, 0.022, 0, -0.03, 0.248, INNER_EAR, 8, 6),
    // Copete mullido de lana en la coronilla
    ellipsoid(0.125, 0.09, 0.115, 0, 0.145, 0.02, WOOL, 10, 8),
    ellipsoid(0.095, 0.075, 0.09, -0.085, 0.125, 0.03, WOOL, 8, 6),
    ellipsoid(0.095, 0.075, 0.09, 0.085, 0.125, 0.03, WOOL, 8, 6),
    ellipsoid(0.085, 0.068, 0.085, 0, 0.135, -0.065, WOOL, 8, 6),
    // Ojos grandes con brillo blanco visible sobre la carita oscura
    ellipsoid(0.038, 0.042, 0.026, -0.105, 0.025, 0.17, EYE, 10, 8),
    ellipsoid(0.038, 0.042, 0.026, 0.105, 0.025, 0.17, EYE, 10, 8),
    ellipsoid(0.017, 0.019, 0.014, -0.094, 0.04, 0.192, CATCHLIGHT, 6, 6),
    ellipsoid(0.017, 0.019, 0.014, 0.116, 0.04, 0.192, CATCHLIGHT, 6, 6),
    // Mejillas sonrojadas
    ellipsoid(0.042, 0.025, 0.018, -0.135, -0.032, 0.135, BLUSH, 8, 6, 0, -0.4, 0),
    ellipsoid(0.042, 0.025, 0.018, 0.135, -0.032, 0.135, BLUSH, 8, 6, 0, 0.4, 0),
    // Orejitas caídas suaves
    ellipsoid(0.105, 0.045, 0.052, -0.205, 0.025, -0.015, FACE, 10, 8, 0, 0.15, 0.48),
    ellipsoid(0.072, 0.024, 0.028, -0.205, 0.02, 0.012, INNER_EAR, 8, 6, 0, 0.15, 0.48),
    ellipsoid(0.105, 0.045, 0.052, 0.205, 0.025, -0.015, FACE, 10, 8, 0, -0.15, -0.48),
    ellipsoid(0.072, 0.024, 0.028, 0.205, 0.02, 0.012, INNER_EAR, 8, 6, 0, -0.15, -0.48),
  ];

  const headOutline = mergePlain([
    outlineEllipsoid(0.185, 0.165, 0.195, 0, 0, 0.02, 10, 8),
    outlineEllipsoid(0.125, 0.09, 0.115, 0, 0.145, 0.02, 8, 6),
    outlineEllipsoid(0.095, 0.075, 0.09, -0.085, 0.125, 0.03, 8, 6),
    outlineEllipsoid(0.095, 0.075, 0.09, 0.085, 0.125, 0.03, 8, 6),
    outlineEllipsoid(0.105, 0.045, 0.052, -0.205, 0.025, -0.015, 8, 6, 0, 0.15, 0.48),
    outlineEllipsoid(0.105, 0.045, 0.052, 0.205, 0.025, -0.015, 8, 6, 0, -0.15, -0.48),
  ]);

  // --- Pata articulada (pivote en y = 0, cuelga hasta -0.24) ---
  const legParts: THREE.BufferGeometry[] = [
    (() => {
      const g = new THREE.CapsuleGeometry(0.048, 0.11, 5, 8);
      g.translate(0, -0.095, 0);
      return paint(g, FACE);
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(0.048, 0.053, 0.065, 8);
      g.translate(0, -0.205, 0);
      return paint(g, HOOF);
    })(),
  ];
  const legOutline = mergePlain([
    (() => {
      const g = new THREE.CapsuleGeometry(0.05, 0.14, 4, 8);
      g.translate(0, -0.13, 0);
      return g;
    })(),
  ]);

  // --- Colita pompón ---
  const tail = mergePainted([ellipsoid(0.078, 0.072, 0.088, 0, -0.02, -0.04, WOOL, 8, 6)]);

  return {
    body: mergePainted(bodyParts),
    bodyOutline,
    head: mergePainted(headParts),
    headOutline,
    leg: mergePainted(legParts),
    legOutline,
    tail,
  };
}

/**
 * Manojo exuberante de trigo dorado (9 tallos arqueados con espigas segmentadas y hojas basales).
 * Origen en la base (`y = 0`) para mecerse suavemente con la brisa.
 */
export function buildWheatClumpGeometry(): THREE.BufferGeometry {
  const STEM = '#c3ad50';
  const LEAF = '#b2b453';
  const EAR_BASE = '#e5c15b';
  const EAR_TIP = '#f6df86';

  const parts: THREE.BufferGeometry[] = [];
  const stalks: Array<[number, number, number, number, number]> = [
    [0, 0, 0.84, 0.05, 0.04],
    [-0.14, 0.09, 0.78, -0.2, 0.14],
    [0.14, 0.08, 0.8, 0.18, 0.12],
    [-0.12, -0.11, 0.74, -0.16, -0.2],
    [0.12, -0.1, 0.76, 0.2, -0.16],
    [0.02, 0.16, 0.7, 0.04, 0.24],
    [-0.03, -0.17, 0.68, -0.05, -0.24],
    [-0.19, -0.01, 0.66, -0.26, 0.03],
    [0.19, -0.02, 0.69, 0.25, -0.03],
  ];

  for (const [ox, oz, h, tiltZ, tiltX] of stalks) {
    const stemH = h * 0.6;
    const stem = new THREE.CylinderGeometry(0.016, 0.024, stemH, 5);
    stem.translate(0, stemH / 2, 0);
    stem.rotateZ(tiltZ);
    stem.rotateX(tiltX);
    stem.translate(ox, 0, oz);
    parts.push(paint(stem, STEM));

    // Espiga dorada regordeta en lo alto del tallo
    const tipX = ox - Math.sin(tiltZ) * stemH;
    const tipY = Math.cos(tiltZ) * Math.cos(tiltX) * stemH;
    const tipZ = oz + Math.sin(tiltX) * stemH;

    const ear1 = new THREE.SphereGeometry(1, 6, 5);
    ear1.scale(0.05, 0.155, 0.05);
    ear1.translate(0, 0.12, 0);
    ear1.rotateZ(tiltZ * 1.4);
    ear1.rotateX(tiltX * 1.4);
    ear1.translate(tipX, tipY, tipZ);
    parts.push(paint(ear1, EAR_BASE));

    const earTip = new THREE.ConeGeometry(0.038, 0.17, 5);
    earTip.translate(0, 0.27, 0);
    earTip.rotateZ(tiltZ * 1.6);
    earTip.rotateX(tiltX * 1.6);
    earTip.translate(tipX, tipY, tipZ);
    parts.push(paint(earTip, EAR_TIP));
  }

  // Hojas frondosas en la base para dar volumen al trigo
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5 + 0.3;
    const blade = new THREE.ConeGeometry(0.048, 0.38, 4);
    blade.scale(1, 1, 0.34);
    blade.translate(0, 0.19, 0);
    blade.rotateX(0.68);
    blade.rotateY(ang);
    parts.push(paint(blade, LEAF));
  }

  return mergePainted(parts);
}

/** Repollo / lechuga frondosa en roseta de hojas pastel y corazón claro. */
export function buildCabbageGeometry(): THREE.BufferGeometry {
  const OUTER = '#6eb564';
  const INNER = '#99d47e';
  const HEART = '#dff2c2';
  const parts: THREE.BufferGeometry[] = [];

  // 6 hojas exteriores abiertas
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const leaf = new THREE.SphereGeometry(1, 7, 6);
    leaf.scale(0.15, 0.06, 0.2);
    leaf.rotateX(-0.36);
    leaf.translate(0, 0.1, 0.15);
    leaf.rotateY(a);
    parts.push(paint(leaf, OUTER));
  }
  // 5 hojas interiores más erguidas
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + 0.35;
    const leaf = new THREE.SphereGeometry(1, 7, 6);
    leaf.scale(0.11, 0.08, 0.13);
    leaf.rotateX(-0.72);
    leaf.translate(0, 0.16, 0.08);
    leaf.rotateY(a);
    parts.push(paint(leaf, INNER));
  }
  // Corazón central regordete
  parts.push(ellipsoid(0.115, 0.115, 0.115, 0, 0.15, 0, HEART, 10, 8));

  return mergePainted(parts);
}

/** Calabaza acanalada con tallo verde curvo y hojas de guía sobre la tierra. */
export function buildPumpkinGeometry(): THREE.BufferGeometry {
  const ORANGE = '#eb8646';
  const ORANGE_DEEP = '#dc7538';
  const STEM = '#5a8f4c';
  const VINE = '#70b363';
  const parts: THREE.BufferGeometry[] = [];

  // 6 gajos superpuestos formando una calabaza acanalada real
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const lobe = new THREE.SphereGeometry(1, 8, 7);
    lobe.scale(0.13, 0.155, 0.17);
    lobe.translate(Math.sin(a) * 0.075, 0.145, Math.cos(a) * 0.075);
    parts.push(paint(lobe, i % 2 === 0 ? ORANGE : ORANGE_DEEP));
  }
  // Tallo curvo
  const stem = new THREE.CylinderGeometry(0.022, 0.038, 0.12, 6);
  stem.rotateZ(0.24);
  stem.translate(0.012, 0.32, 0);
  parts.push(paint(stem, STEM));

  // 3 hojas anchas de enredadera abrazando la base
  for (const [ang, dist] of [
    [0.4, 0.24],
    [2.5, 0.23],
    [4.4, 0.25],
  ] as const) {
    const leaf = new THREE.SphereGeometry(1, 7, 5);
    leaf.scale(0.13, 0.03, 0.16);
    leaf.translate(Math.sin(ang) * dist, 0.04, Math.cos(ang) * dist);
    parts.push(paint(leaf, VINE));
  }

  return mergePainted(parts);
}

/** Grupo de 3 zanahorias asomando de la tierra con penachos frondosos de hojas verdes. */
export function buildCarrotGeometry(): THREE.BufferGeometry {
  const ROOT = '#ef8742';
  const FROND_A = '#62b35a';
  const FROND_B = '#89cf74';
  const parts: THREE.BufferGeometry[] = [];

  const offsets: Array<[number, number, number]> = [
    [0, 0.04, 1.0],
    [-0.12, -0.06, 0.85],
    [0.12, -0.05, 0.9],
  ];

  for (const [ox, oz, sc] of offsets) {
    // Hombro naranja redondeado de la zanahoria asomando del surco
    const root = new THREE.SphereGeometry(1, 8, 6);
    root.scale(0.082 * sc, 0.065 * sc, 0.082 * sc);
    root.translate(ox, 0.045 * sc, oz);
    parts.push(paint(root, ROOT));

    // Penacho de 6 hojas plumosas inclinadas hacia afuera
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6 + ox * 3;
      const frond = new THREE.ConeGeometry(0.056 * sc, 0.36 * sc, 5);
      frond.scale(1, 1, 0.38);
      frond.translate(0, 0.18 * sc, 0);
      frond.rotateX(0.42 + (i % 2) * 0.22);
      frond.rotateY(a);
      frond.translate(ox, 0.065 * sc, oz);
      parts.push(paint(frond, i % 2 === 0 ? FROND_A : FROND_B));
    }
  }

  return mergePainted(parts);
}
