import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { CURB, SIDEWALK } from '../../src/data/city-pieces';
import { layoutCity } from '../../src/world/city/layout';
import { cellCenter, kindAt, parseMap } from '../../src/world/city/map';
import { resolveRoad, roadMask } from '../../src/world/city/roads';

const grid = parseMap(BARRIO_1);
const layout = layoutCity(grid);
const CELL = grid.cell;

/** Celda (col, row) que contiene el punto del mundo. */
function cellOf(x: number, z: number): { col: number; row: number } {
  return {
    col: Math.floor(x / CELL + grid.cols / 2),
    row: Math.floor(z / CELL + grid.rows / 2),
  };
}

describe('layoutCity', () => {
  it('es determinista', () => {
    expect(layoutCity(parseMap(BARRIO_1)).instances).toEqual(layout.instances);
  });

  it('coloca una pieza de calle por celda road con el tipo de resolveRoad', () => {
    const roads = layout.instances.filter((i) => i.piece.startsWith('road_'));
    const expected: string[] = [];
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        if (kindAt(grid, col, row) !== 'road') continue;
        const { kind, rot } = resolveRoad(roadMask(grid, col, row));
        const c = cellCenter(grid, col, row);
        expected.push(`road_${kind}@${c.x},${c.z},${rot}`);
      }
    }
    const actual = roads.map((i) => `${i.piece}@${i.x},${i.z},${Math.round(i.rotY / (Math.PI / 2))}`);
    expect(actual.sort()).toEqual(expected.sort());
  });

  it('pone lot_ground en cada celda que no es calle y plaza_floor en la plaza', () => {
    const lots = layout.instances.filter((i) => i.piece === 'lot_ground');
    expect(lots.length).toBe(grid.kinds.filter((k) => k !== 'road').length);
    expect(lots.every((i) => i.y === 0)).toBe(true);
    const plazas = layout.instances.filter((i) => i.piece === 'plaza_floor');
    expect(plazas.length).toBe(grid.kinds.filter((k) => k === 'plaza').length);
    expect(plazas.every((i) => i.y === CURB)).toBe(true);
  });

  it('los faroles van solo en rectas, sobre la vereda', () => {
    const lamps = layout.instances.filter((i) => i.piece === 'street_lamp');
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) {
      const { col, row } = cellOf(l.x, l.z);
      expect(kindAt(grid, col, row)).toBe('road');
      expect(resolveRoad(roadMask(grid, col, row)).kind).toBe('straight');
      const c = cellCenter(grid, col, row);
      const off = Math.max(Math.abs(l.x - c.x), Math.abs(l.z - c.z));
      expect(off).toBeGreaterThanOrEqual(3 - SIDEWALK);
      expect(l.y).toBe(CURB);
    }
  });

  it('los faroles consecutivos de una misma calle alternan de vereda', () => {
    const lamps = layout.instances.filter((i) => i.piece === 'street_lamp');
    const streets = new Map<string, { along: number; side: number }[]>();
    for (const l of lamps) {
      const { col, row } = cellOf(l.x, l.z);
      const c = cellCenter(grid, col, row);
      // Calle norte-sur: el farol se corre en X; este-oeste: en Z.
      const ns = Math.abs(l.x - c.x) > Math.abs(l.z - c.z);
      const key = ns ? `ns${col}` : `ew${row}`;
      const entry = ns ? { along: l.z, side: Math.sign(l.x - c.x) } : { along: l.x, side: Math.sign(l.z - c.z) };
      streets.set(key, [...(streets.get(key) ?? []), entry]);
    }
    let pairs = 0;
    for (const group of streets.values()) {
      group.sort((a, b) => a.along - b.along);
      for (let i = 1; i < group.length; i++) {
        expect(group[i]!.side).toBe(-group[i - 1]!.side);
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(0);
  });

  it('cada casa mira a una celda vecina que es calle', () => {
    const houses = layout.instances.filter((i) => i.piece === 'house_small');
    expect(houses.length).toBeGreaterThan(0);
    for (const h of houses) {
      const { col, row } = cellOf(h.x, h.z);
      // +Z local rotado por rotY (convención de Three.js).
      const dx = Math.round(Math.sin(h.rotY));
      const dz = Math.round(Math.cos(h.rotY));
      expect(kindAt(grid, col + dx, row + dz)).toBe('road');
      expect(h.y).toBe(CURB);
      expect(h.variant).toBeGreaterThanOrEqual(0);
      expect(h.variant).toBeLessThan(3);
    }
  });

  it('los árboles quedan dentro de su celda y a ≥ 1,5 m entre sí', () => {
    const trees = layout.instances.filter((i) => i.piece === 'tree_autumn');
    expect(trees.length).toBeGreaterThanOrEqual(2);
    const byCell = new Map<string, typeof trees>();
    for (const t of trees) {
      const { col, row } = cellOf(t.x, t.z);
      expect(kindAt(grid, col, row)).toBe('park');
      const c = cellCenter(grid, col, row);
      expect(Math.abs(t.x - c.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(t.z - c.z)).toBeLessThanOrEqual(3);
      const key = `${col},${row}`;
      byCell.set(key, [...(byCell.get(key) ?? []), t]);
    }
    for (const group of byCell.values()) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      expect(group.length).toBeLessThanOrEqual(4);
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const a = group[i]!;
          const b = group[j]!;
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(1.5);
        }
      }
    }
  });

  it('la plaza 2×2 lleva 4 bancos y cada parque 1', () => {
    const benches = layout.instances.filter((i) => i.piece === 'bench');
    const parks = grid.kinds.filter((k) => k === 'park').length;
    expect(benches.length).toBe(parks + 4);
  });

  it('el spawn está en el centro de su celda a y = CURB y hay un playground con landmark', () => {
    const c = cellCenter(grid, grid.spawn.col, grid.spawn.row);
    expect(layout.spawn).toEqual({ x: c.x, y: CURB, z: c.z });
    expect(layout.instances.filter((i) => i.piece === 'playground')).toHaveLength(1);
    expect(layout.landmarks.playground).toBeDefined();
    const lm = layout.landmarks.playground!;
    const { col, row } = cellOf(lm.x, lm.z);
    expect(kindAt(grid, col, row)).toBe('playground');
    expect(lm.y).toBe(CURB);
  });

  it('la semilla cambia variantes o posiciones; la misma no cambia nada', () => {
    const same = layoutCity({ ...grid, seed: grid.seed });
    expect(same.instances).toEqual(layout.instances);
    const other = layoutCity({ ...grid, seed: grid.seed + 1 });
    expect(other.instances).not.toEqual(layout.instances);
  });
});

describe('comisaría (H7)', () => {
  it('la reaparición queda en la vereda frente a la puerta de la comisaría (5, 0) y usa la pieza police_station', () => {
    const layout = layoutCity(parseMap(BARRIO_1));
    const house = cellCenter(layout.grid, 5, 0);
    // La comisaría da a la calle de la columna 6 (este): vereda a 3,4 m del centro.
    expect(layout.station.x).toBeCloseTo(house.x + 3.4);
    expect(layout.station.z).toBeCloseTo(house.z);
    expect(layout.station.y).toBeCloseTo(0.15);
    expect(layout.station.yaw).toBeCloseTo(Math.PI / 2);
    const stations = layout.instances.filter((i) => i.piece === 'police_station');
    expect(stations).toHaveLength(1);
    expect(stations[0]!.x).toBeCloseTo(house.x);
    expect(stations[0]!.z).toBeCloseTo(house.z);
    expect(stations[0]!.rotY).toBeCloseTo(Math.PI / 2);
  });
});
