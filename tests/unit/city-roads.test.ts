import { describe, expect, it } from 'vitest';
import { parseMap } from '../../src/world/city/map';
import { resolveRoad, roadMask, rotateSide } from '../../src/world/city/roads';
import type { QuarterTurns, RoadKind, Side } from '../../src/world/city/types';

const SIDES: Side[] = ['N', 'E', 'S', 'W'];
const maskOf = (sides: Side[]): Record<Side, boolean> => ({
  N: sides.includes('N'),
  E: sides.includes('E'),
  S: sides.includes('S'),
  W: sides.includes('W'),
});

const cases: [Side[], RoadKind, QuarterTurns][] = [
  [['N', 'S'], 'straight', 0], [['E', 'W'], 'straight', 1],
  [['N', 'E'], 'corner', 0], [['N', 'W'], 'corner', 1], [['S', 'W'], 'corner', 2], [['E', 'S'], 'corner', 3],
  [['N', 'E', 'S'], 'tee', 0], [['N', 'E', 'W'], 'tee', 1], [['N', 'S', 'W'], 'tee', 2], [['E', 'S', 'W'], 'tee', 3],
  [['N'], 'end', 0], [['W'], 'end', 1], [['S'], 'end', 2], [['E'], 'end', 3],
  [['N', 'E', 'S', 'W'], 'cross', 0],
];

const BASE: Record<RoadKind, Side[]> = {
  straight: ['N', 'S'], corner: ['N', 'E'], tee: ['N', 'E', 'S'], end: ['N'], cross: ['N', 'E', 'S', 'W'],
};

describe('resolveRoad', () => {
  it.each(cases)('%j → %s rot %i', (sides, kind, rot) => {
    expect(resolveRoad(maskOf(sides))).toEqual({ kind, rot });
  });

  it('rotar la orientación base reproduce la máscara', () => {
    for (const [sides, kind, rot] of cases) {
      const rotated = BASE[kind].map((s) => rotateSide(s, rot));
      expect(new Set(rotated)).toEqual(new Set(sides));
    }
  });

  it('máscara vacía lanza', () => {
    expect(() => resolveRoad(maskOf([]))).toThrow();
  });
});

describe('rotateSide', () => {
  it('un cuarto de vuelta lleva N→W, E→N, S→E, W→S', () => {
    expect(rotateSide('N', 1)).toBe('W');
    expect(rotateSide('E', 1)).toBe('N');
    expect(rotateSide('S', 1)).toBe('E');
    expect(rotateSide('W', 1)).toBe('S');
    expect(SIDES.map((s) => rotateSide(s, 0))).toEqual(SIDES);
  });
});

describe('roadMask', () => {
  const grid = parseMap({
    name: 't', cell: 6, seed: 1, spawn: { col: 2, row: 2 },
    rows: ['.##', '.#.', '...'],
  });
  it('lee las vecinas de calle', () => {
    expect(roadMask(grid, 1, 0)).toEqual(maskOf(['E', 'S']));
    expect(roadMask(grid, 1, 1)).toEqual(maskOf(['N']));
  });
  it('fuera del mapa no es calle', () => {
    expect(roadMask(grid, 2, 0)).toEqual(maskOf(['W']));
    expect(roadMask(grid, 0, 2)).toEqual(maskOf([]));
  });
});
