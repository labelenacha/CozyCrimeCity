import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { CURB, HOUSE_ROOF, SIDEWALK } from '../../src/data/city-pieces';
import { boxAabb, pieceColliders, slabColliders } from '../../src/world/city/colliders';
import { layoutCity } from '../../src/world/city/layout';
import { cellCenter, kindAt, parseMap } from '../../src/world/city/map';
import type { CityLayout, PieceInstance } from '../../src/world/city/types';

const grid = parseMap(BARRIO_1);
const layout = layoutCity(grid);

function gridOf(rows: string[]) {
  return parseMap({ name: 't', cell: 6, rows, seed: 1, spawn: { col: 0, row: 0 } });
}

describe('slabColliders', () => {
  it('una calle recta N-S genera 2 franjas de vereda en x = ±2,6', () => {
    const g = gridOf(['.#.', '.#.', '.#.']);
    const c = cellCenter(g, 1, 1);
    const boxes = slabColliders(g).filter(
      (b) => Math.abs(b.center.x - c.x) < 3 && Math.abs(b.center.z - c.z) < 3 && b.halfExtents.x < 1,
    );
    expect(boxes).toHaveLength(2);
    expect(boxes.map((b) => +(b.center.x - c.x).toFixed(3)).sort()).toEqual([-2.6, 2.6]);
    for (const b of boxes) {
      expect(b.halfExtents.x).toBeCloseTo(SIDEWALK / 2);
      expect(b.halfExtents.z).toBeCloseTo(3);
      expect(b.center.y + b.halfExtents.y).toBeCloseTo(CURB);
    }
  });

  it('un cruce genera 0 franjas y 4 cuadrados de esquina', () => {
    const g = gridOf(['.#.', '###', '.#.']);
    const c = cellCenter(g, 1, 1);
    const boxes = slabColliders(g).filter((b) => Math.abs(b.center.x - c.x) < 3 && Math.abs(b.center.z - c.z) < 3);
    expect(boxes).toHaveLength(4);
    for (const b of boxes) {
      expect(b.halfExtents.x).toBeCloseTo(SIDEWALK / 2);
      expect(b.halfExtents.z).toBeCloseTo(SIDEWALK / 2);
      expect(Math.abs(b.center.x - c.x)).toBeCloseTo(2.6);
      expect(Math.abs(b.center.z - c.z)).toBeCloseTo(2.6);
    }
  });

  it('cada celda no-calle tiene una losa de 6 × 0,15 × 6', () => {
    const g = gridOf(['.#.', '.#.', '.#.']);
    const c = cellCenter(g, 0, 0);
    const slab = slabColliders(g).find((b) => b.center.x === c.x && b.center.z === c.z);
    expect(slab).toBeDefined();
    expect(slab!.halfExtents).toEqual({ x: 3, y: CURB / 2, z: 3 });
    expect(slab!.center.y).toBeCloseTo(CURB / 2);
  });
});

describe('pieceColliders', () => {
  function house(rotY: number): CityLayout {
    return { ...layout, instances: [{ piece: 'house_small', x: 0, y: CURB, z: 0, rotY, variant: 0 } satisfies PieceInstance] };
  }

  it('girar la casa 90° intercambia las mitades proyectadas en X y Z', () => {
    // Caja de prueba asimétrica: se agrega una pieza con colisión no cuadrada (banca).
    const bench = (rotY: number): CityLayout => ({
      ...layout,
      instances: [{ piece: 'bench', x: 0, y: 0, z: 0, rotY, variant: 0 }],
    });
    const a = boxAabb(pieceColliders(bench(0))[0]!);
    const b = boxAabb(pieceColliders(bench(Math.PI / 2))[0]!);
    expect(a.hx).toBeCloseTo(b.hz);
    expect(a.hz).toBeCloseTo(b.hx);
    expect(a.hx).not.toBeCloseTo(a.hz);
    const h = boxAabb(pieceColliders(house(Math.PI / 2))[0]!);
    expect(h.hx).toBeCloseTo(2);
    expect(h.hz).toBeCloseTo(2);
  });

  it('traslada por la instancia, incluida la altura', () => {
    const l: CityLayout = {
      ...layout,
      instances: [{ piece: 'house_small', x: 12, y: CURB, z: -6, rotY: 0, variant: 0 }],
    };
    const b = pieceColliders(l)[0]!;
    expect(b.center.x).toBeCloseTo(12);
    expect(b.center.z).toBeCloseTo(-6);
    expect(b.center.y).toBeCloseTo(CURB + HOUSE_ROOF.eave / 2);
  });

  it('la casa tiene paredes, frontón y dos faldones inclinados caminables que se unen en la cumbrera', () => {
    const boxes = pieceColliders(house(0));
    expect(boxes).toHaveLength(5);
    const [walls, , , leftRoof, rightRoof] = boxes;
    expect(walls!.center.y + walls!.halfExtents.y).toBeCloseTo(CURB + HOUSE_ROOF.eave);
    // Los dos faldones están rotados simétricamente alrededor de Z (~35°).
    expect(leftRoof!.rotation.z).toBeGreaterThan(0.25);
    expect(rightRoof!.rotation.z).toBeCloseTo(-leftRoof!.rotation.z);
    // La arista superior llega hasta la altura de la cumbrera.
    const leftAabb = boxAabb(leftRoof!);
    expect(leftRoof!.center.y + leftAabb.hy).toBeCloseTo(
      CURB + HOUSE_ROOF.peak + HOUSE_ROOF.thickness / Math.cos(Math.atan2(1.4, 2)),
      2,
    );
  });

  it('las piezas de calle y suelo no tienen colisiones propias', () => {
    const l: CityLayout = {
      ...layout,
      instances: (['road_cross', 'lot_ground', 'plaza_floor'] as const).map((piece) => ({
        piece, x: 0, y: 0, z: 0, rotY: 0, variant: 0,
      })),
    };
    expect(pieceColliders(l)).toHaveLength(0);
  });

  it('el patio de juegos produce terrazas, cajas, rampa y escalera', () => {
    const l: CityLayout = {
      ...layout,
      instances: [{ piece: 'playground', x: 0, y: CURB, z: 0, rotY: 0, variant: 0 }],
    };
    // 2 terrazas + 3 cajas + 1 rampa + 1 escalera (rampa invisible)
    expect(pieceColliders(l)).toHaveLength(7);
  });

  it('ninguna caja de pieza sobresale de su celda', () => {
    // Los props de una plaza 2×2 se reparten por el bloque entero, así que ahí basta con que
    // la caja quede dentro de celdas de plaza; en el resto, dentro de su propia celda (±3 m).
    // 1 cm de tolerancia: la losa inclinada de la escalera asoma ~6 mm por el borde del lote.
    const eps = 0.01;
    const cellIndex = (v: number, n: number): number => Math.floor((v + eps) / grid.cell + n / 2);
    for (const inst of layout.instances) {
      const boxes = pieceColliders({ ...layout, instances: [inst] });
      if (boxes.length === 0) continue;
      const col = cellIndex(inst.x, grid.cols);
      const row = cellIndex(inst.z, grid.rows);
      const c = cellCenter(grid, col, row);
      const plaza = kindAt(grid, col, row) === 'plaza';
      for (const box of boxes) {
        const a = boxAabb(box);
        if (plaza) {
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const cc = Math.floor((box.center.x + sx * (a.hx - 2 * eps)) / grid.cell + grid.cols / 2);
              const rr = Math.floor((box.center.z + sz * (a.hz - 2 * eps)) / grid.cell + grid.rows / 2);
              expect(kindAt(grid, cc, rr)).toBe('plaza');
            }
          }
          continue;
        }
        expect(box.center.x + a.hx).toBeLessThanOrEqual(c.x + 3 + eps);
        expect(box.center.x - a.hx).toBeGreaterThanOrEqual(c.x - 3 - eps);
        expect(box.center.z + a.hz).toBeLessThanOrEqual(c.z + 3 + eps);
        expect(box.center.z - a.hz).toBeGreaterThanOrEqual(c.z - 3 - eps);
      }
    }
  });
});
