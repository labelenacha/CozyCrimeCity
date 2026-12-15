import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { cellCenter, kindAt, mapBounds, parseMap } from '../../src/world/city/map';
import type { CityMapDef } from '../../src/world/city/types';

/** Mapa de prueba con spawn en la primera celda plaza/parque/baldío (o 0,0 si no hay). */
function def(rows: string[]): CityMapDef {
  let spawn = { col: 0, row: 0 };
  outer: for (let row = 0; row < rows.length; row++) {
    const line = rows[row] ?? '';
    for (let col = 0; col < line.length; col++) {
      if ('PT.'.includes(line[col] ?? '-')) {
        spawn = { col, row };
        break outer;
      }
    }
  }
  return { name: 'test', cell: 6, rows, seed: 1, spawn };
}

describe('parseMap', () => {
  it('lee BARRIO_1 como 8×8 de 6 m', () => {
    const g = parseMap(BARRIO_1);
    expect([g.cols, g.rows, g.cell]).toEqual([8, 8, 6]);
  });

  it('centra el mapa en el origen', () => {
    const g = parseMap(BARRIO_1);
    expect(cellCenter(g, 0, 0)).toEqual({ x: -21, z: -21 });
    expect(cellCenter(g, 7, 7)).toEqual({ x: 21, z: 21 });
    expect(mapBounds(g)).toEqual({ halfX: 24, halfZ: 24 });
  });

  it('rechaza filas de distinto largo', () => {
    expect(() => parseMap(def(['##', '#']))).toThrow(/fila 1/);
  });

  it('rechaza caracteres desconocidos', () => {
    expect(() => parseMap(def(['#X']))).toThrow(/fila 0, columna 1/);
  });

  it('rechaza una calle aislada', () => {
    expect(() => parseMap(def(['H#H', 'HHH']))).toThrow(/calle aislada/);
  });

  it('rechaza un lote sin calle vecina', () => {
    expect(() => parseMap(def(['#.', '##', '..', 'H.']))).toThrow(/sin calle/);
  });

  it('rechaza calles desconectadas entre sí', () => {
    expect(() => parseMap(def(['##.##']))).toThrow(/no conectadas/);
  });

  it('rechaza un spawn fuera del mapa, sobre una calle o sobre un edificio', () => {
    const rows = ['H#.', '###', 'J#P'];
    const base = def(rows);
    expect(() => parseMap({ ...base, spawn: { col: 9, row: 0 } })).toThrow(/fuera del mapa/);
    expect(() => parseMap({ ...base, spawn: { col: 1, row: 0 } })).toThrow(/spawn/);
    expect(() => parseMap({ ...base, spawn: { col: 0, row: 0 } })).toThrow(/spawn/);
    expect(() => parseMap({ ...base, spawn: { col: 0, row: 2 } })).toThrow(/spawn/);
    expect(() => parseMap({ ...base, spawn: { col: 2, row: 2 } })).not.toThrow();
  });

  it('BARRIO_1 tiene una plaza 2×2, un lote de juegos y el spawn en la plaza', () => {
    const g = parseMap(BARRIO_1);
    const plaza = (c: number, r: number) => kindAt(g, c, r) === 'plaza';
    let square = false;
    for (let r = 0; r < g.rows - 1; r++) {
      for (let c = 0; c < g.cols - 1; c++) {
        if (plaza(c, r) && plaza(c + 1, r) && plaza(c, r + 1) && plaza(c + 1, r + 1)) square = true;
      }
    }
    expect(square).toBe(true);
    expect(g.kinds).toContain('playground');
    expect(kindAt(g, g.spawn.col, g.spawn.row)).toBe('plaza');
  });
});

describe('BARRIO_1: lote de juegos visible', () => {
  it('las vecinas S, SE y E de J son bajas (la cámara mira desde +X+Z) y la escalera (+Z) da a una calle', () => {
    const g = parseMap(BARRIO_1);
    const i = g.kinds.indexOf('playground');
    const col = i % g.cols;
    const row = Math.floor(i / g.cols);
    const low = new Set(['road', 'empty', 'park', null]);
    for (const [dc, dr] of [[0, 1], [1, 1], [1, 0]] as const) {
      expect(low.has(kindAt(g, col + dc, row + dr))).toBe(true);
    }
    expect(kindAt(g, col, row + 1)).toBe('road');
  });
});

describe('kindAt', () => {
  it('devuelve null fuera del mapa', () => {
    const g = parseMap(BARRIO_1);
    expect(kindAt(g, -1, 0)).toBeNull();
    expect(kindAt(g, 0, 8)).toBeNull();
    expect(kindAt(g, 1, 0)).toBe('road');
  });
});
