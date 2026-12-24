import {
  CURB,
  HOUSE_FOOTPRINT,
  HOUSE_ROOF,
  PIECE_BOXES,
  PLAYGROUND_CRATES,
  PLAYGROUND_RAMP,
  PLAYGROUND_RAMP_TERRACE,
  PLAYGROUND_STAIRS,
  PLAYGROUND_STAIRS_TERRACE,
  SIDEWALK,
  type LocalBox,
} from '../../data/city-pieces';
import { cellCenter } from './map';
import { rampTransform, stairsRamp } from './ramps';
import { roadMask } from './roads';
import { computeSeaProfile, seabedYAt, type SeaProfile } from './sea';
import type { CityGrid, CityLayout, PieceId, Side } from './types';

type Vec3 = { x: number; y: number; z: number };
type Quat = { x: number; y: number; z: number; w: number };

/** Caja de colisión en el mundo: centro, mitades (en el marco de la caja) y rotación. */
export interface ColliderBox {
  center: Vec3;
  halfExtents: Vec3;
  rotation: Quat;
}

const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** Producto de cuaterniones a·b (aplica b y luego a). */
function qMul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function qRotate(q: Quat, v: Vec3): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/** Mitades de la caja alineada a los ejes que contiene a la caja rotada. */
export function boxAabb(box: ColliderBox): { hx: number; hy: number; hz: number } {
  let hx = 0;
  let hy = 0;
  let hz = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const p = qRotate(box.rotation, {
          x: sx * box.halfExtents.x,
          y: sy * box.halfExtents.y,
          z: sz * box.halfExtents.z,
        });
        hx = Math.max(hx, Math.abs(p.x));
        hy = Math.max(hy, Math.abs(p.y));
        hz = Math.max(hz, Math.abs(p.z));
      }
    }
  }
  return { hx, hy, hz };
}

/**
 * Losas de vereda y lote, a 0,15 m sobre la calzada (que es el suelo, y = 0).
 * Calle: una franja de vereda por cada lado sin calle vecina y un cuadrado en cada esquina
 * cuyos dos lados sí tienen calle vecina. No-calle: una losa de la celda entera.
 */
export function slabColliders(grid: CityGrid): ColliderBox[] {
  const boxes: ColliderBox[] = [];
  const cell = grid.cell;
  const hs = SIDEWALK / 2;
  const off = cell / 2 - hs;
  const box = (x: number, z: number, hx: number, hz: number): void => {
    boxes.push({
      center: { x, y: CURB / 2, z },
      halfExtents: { x: hx, y: CURB / 2, z: hz },
      rotation: IDENTITY,
    });
  };
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const { x, z } = cellCenter(grid, col, row);
      const kind = grid.kinds[row * grid.cols + col];
      if (kind === 'water') continue;
      if (kind !== 'road') {
        box(x, z, cell / 2, cell / 2);
        continue;
      }
      const m = roadMask(grid, col, row);
      if (!m.N) box(x, z - off, cell / 2, hs);
      if (!m.S) box(x, z + off, cell / 2, hs);
      if (!m.W) box(x - off, z, hs, cell / 2);
      if (!m.E) box(x + off, z, hs, cell / 2);
      const corners: readonly [Side, Side, number, number][] = [
        ['N', 'E', 1, -1],
        ['S', 'E', 1, 1],
        ['S', 'W', -1, 1],
        ['N', 'W', -1, -1],
      ];
      for (const [a, b, sx, sz] of corners) {
        if (m[a] && m[b]) box(x + sx * off, z + sz * off, hs, hs);
      }
    }
  }
  return boxes;
}

/**
 * Colisiones de `house_small`: paredes hasta el alero, núcleo del frontón (para no atravesar
 * el triángulo frontal/trasero) y dos losas inclinadas tipo rampa alineadas a la cara superior
 * de cada faldón del tejado (35°, caminable por el jugador).
 */
function houseColliders(): ColliderBox[] {
  const wall = HOUSE_FOOTPRINT / 2;
  const { eave, peak, overhang, thickness, depth } = HOUSE_ROOF;
  const slope = Math.atan2(peak - eave, wall);
  const cos = Math.cos(slope);
  const sin = Math.sin(slope);
  const runX = wall + overhang * cos;
  const dropY = (runX * (peak - eave)) / wall;
  const hyp = Math.hypot(runX, dropY);
  const yPeakTop = peak + thickness / cos;
  const yEaveTop = yPeakTop - dropY;
  const slabHalf = 0.1; // losa de 0,20 m (como `RAMP_THICKNESS`), apoyada bajo la cara superior
  const s = Math.sin(slope / 2);
  const c = Math.cos(slope / 2);

  // Cara superior: del alero (±runX, yEaveTop) hasta la cumbrera (0, yPeakTop), sin hueco en x = 0.
  const yMid = (yEaveTop + yPeakTop) / 2 - cos * slabHalf;
  const xOff = runX / 2 - sin * slabHalf;
  const halfExtents: Vec3 = { x: hyp / 2, y: slabHalf, z: depth / 2 };

  return [
    // Paredes base (0 → eave)
    { center: { x: 0, y: eave / 2, z: 0 }, halfExtents: { x: wall, y: eave / 2, z: wall }, rotation: IDENTITY },
    // Núcleo del frontón (100 % dentro del triángulo bajo el tejado)
    { center: { x: 0, y: 1.75, z: 0 }, halfExtents: { x: 1.0, y: 0.35, z: wall }, rotation: IDENTITY },
    { center: { x: 0, y: 2.31, z: 0 }, halfExtents: { x: 0.4, y: 0.21, z: wall }, rotation: IDENTITY },
    // Faldón izquierdo (-X, sube hacia +X)
    { center: { x: -xOff, y: yMid, z: 0 }, halfExtents, rotation: { x: 0, y: 0, z: s, w: c } },
    // Faldón derecho (+X, sube hacia -X)
    { center: { x: xOff, y: yMid, z: 0 }, halfExtents, rotation: { x: 0, y: 0, z: -s, w: c } },
  ];
}

/** Cajas locales (marco de la pieza, y = 0 en su base) de una pieza. */
function localColliders(piece: PieceId): ColliderBox[] {
  const fromBox = (b: LocalBox): ColliderBox => ({
    center: { x: b.x, y: b.y, z: b.z },
    halfExtents: { x: b.hx, y: b.hy, z: b.hz },
    rotation: IDENTITY,
  });
  const fromSolid = (t: { x: number; z: number; width: number; depth: number; height: number }): ColliderBox =>
    fromBox({ x: t.x, y: t.height / 2, z: t.z, hx: t.width / 2, hy: t.height / 2, hz: t.depth / 2 });

  if (piece === 'house_small') return houseColliders();
  if (piece === 'playground') {
    const ramps = [
      rampTransform({ ...PLAYGROUND_RAMP, color: '' }),
      rampTransform(stairsRamp({ ...PLAYGROUND_STAIRS, color: '' })),
    ];
    return [
      fromSolid(PLAYGROUND_STAIRS_TERRACE),
      fromSolid(PLAYGROUND_RAMP_TERRACE),
      ...PLAYGROUND_CRATES.map(fromSolid),
      ...ramps.map((t) => ({ center: t.center, halfExtents: t.halfExtents, rotation: t.rotation })),
    ];
  }
  return (PIECE_BOXES[piece] ?? []).map(fromBox);
}

/** Cajas de colisión de las piezas colocadas: locales rotadas por `rotY` y trasladadas a la instancia. */
export function pieceColliders(layout: CityLayout, exclude?: ReadonlySet<PieceId>): ColliderBox[] {
  const out: ColliderBox[] = [];
  for (const inst of layout.instances) {
    if (exclude?.has(inst.piece)) continue;
    const local = localColliders(inst.piece);
    if (local.length === 0) continue;
    const c = Math.cos(inst.rotY);
    const s = Math.sin(inst.rotY);
    const qy: Quat = { x: 0, y: Math.sin(inst.rotY / 2), z: 0, w: Math.cos(inst.rotY / 2) };
    for (const b of local) {
      out.push({
        center: {
          x: inst.x + b.center.x * c + b.center.z * s,
          y: inst.y + b.center.y,
          z: inst.z - b.center.x * s + b.center.z * c,
        },
        halfExtents: b.halfExtents,
        rotation: qMul(qy, b.rotation),
      });
    }
  }
  return out;
}

/**
 * Colisionadores del mar:
 * 1. Fondo marino inclinado por tramos (pendiente creciente al adentrarse en el mar) para que
 *    autos y jugador entren suavemente desde la arena (`y = CURB`) y puedan volver a salir.
 * 2. Barrera límite en `sea.limitZ` para no poder meterse mar adentro.
 */
export function seaColliders(grid: CityGrid, profile?: SeaProfile | null): ColliderBox[] {
  const sea = profile === undefined ? computeSeaProfile(grid) : profile;
  if (!sea) return [];

  const boxes: ColliderBox[] = [];
  const midX = (sea.minX + sea.maxX) / 2;
  const halfX = (sea.maxX - sea.minX) / 2;
  const slabHalfY = 0.25; // losa de 0,50 m de espesor bajo la superficie del fondo marino
  const seamOverlap = 0.06;

  // Segmentos inclinados hasta el límite transitable (y un pequeño tramo extra de soporte bajo la barrera).
  const zPoints: number[] = [];
  for (const s of sea.stops) {
    const z = sea.shoreZ + s.distance;
    if (z < sea.limitZ) zPoints.push(z);
  }
  zPoints.push(sea.limitZ);
  if (sea.maxZ > sea.limitZ) zPoints.push(Math.min(sea.maxZ, sea.limitZ + 1.0));

  for (let i = 1; i < zPoints.length; i++) {
    const z0 = zPoints[i - 1]!;
    const z1 = zPoints[i]!;
    const dz = z1 - z0;
    if (dz <= 1e-4) continue;
    const y0 = seabedYAt(sea, z0);
    const y1 = seabedYAt(sea, z1);
    const drop = y0 - y1;
    const angle = Math.atan2(drop, dz);
    const hyp = Math.hypot(dz, drop);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    boxes.push({
      center: {
        x: midX,
        y: (y0 + y1) / 2 - slabHalfY * cos,
        z: (z0 + z1) / 2 - slabHalfY * sin,
      },
      halfExtents: {
        x: halfX + 0.5,
        y: slabHalfY,
        z: hyp / 2 + seamOverlap,
      },
      // Rotación +angle alrededor de +X: +Z desciende y la normal superior apunta hacia (+0, cos, sin).
      rotation: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    });
  }

  // Barrera invisible en el límite de entrada al mar (cara norte exactamente en `sea.limitZ`).
  const wallHalfZ = 0.5;
  const wallHalfY = 2.5;
  boxes.push({
    center: { x: midX, y: 1.0, z: sea.limitZ + wallHalfZ },
    halfExtents: { x: halfX + 0.5, y: wallHalfY, z: wallHalfZ },
    rotation: IDENTITY,
  });

  return boxes;
}
