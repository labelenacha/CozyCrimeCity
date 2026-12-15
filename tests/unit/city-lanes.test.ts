import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { LANE } from '../../src/data/city-pieces';
import { LaneNetwork, movementKey, sampleMovement } from '../../src/world/city/lanes';
import { cellCenter, parseMap } from '../../src/world/city/map';
import { buildNavGraph } from '../../src/world/city/nav';
import { mulberry32 } from '../../src/world/city/rng';

const grid = parseMap(BARRIO_1);
const net = new LaneNetwork(grid, buildNavGraph(grid));

describe('LaneNetwork', () => {
  it('una recta mide una celda y va por el carril derecho', () => {
    // Fila 4, columna 2: calle recta E–O. Entrando por el oeste se marcha al este, carril sur (+Z).
    const m = net.get(movementKey(2, 4, 'W', 'E'))!;
    expect(m.turn).toBe('straight');
    expect(m.junction).toBe(false);
    expect(m.length).toBeCloseTo(6, 3);
    const mid = sampleMovement(m, 3);
    const c = cellCenter(grid, 2, 4);
    expect(mid.z).toBeCloseTo(c.z + LANE / 2);
    expect(mid.tx).toBeCloseTo(1);
  });

  it('los cruces y fines de calle son de reserva; giran a izquierda y derecha', () => {
    const cross = cellCenter(grid, 1, 4);
    expect(cross).toBeTruthy();
    const right = net.get(movementKey(1, 4, 'W', 'S'))!;
    const left = net.get(movementKey(1, 4, 'W', 'N'))!;
    expect(right.junction).toBe(true);
    expect(right.turn).toBe('right');
    expect(left.turn).toBe('left');
    // El giro a la derecha es más corto que el de la izquierda.
    expect(right.length).toBeLessThan(left.length);
    // Fin de calle en el borde del mapa (columna 0, fila 1): vuelta en U.
    const u = net.get(movementKey(0, 1, 'E', 'E'))!;
    expect(u.turn).toBe('uturn');
    expect(u.junction).toBe(true);
  });

  it('las maniobras encadenan sin saltos y el recorrido aleatorio nunca se queda sin salida', () => {
    const rng = mulberry32(7);
    let m = net.get(movementKey(2, 4, 'W', 'E'))!;
    for (let i = 0; i < 400; i++) {
      const n = net.next(m, rng);
      const end = m.points[m.points.length - 1]!;
      const start = n.points[0]!;
      expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeLessThan(1e-6);
      m = n;
    }
  });

  it('las curvas son suaves: la tangente nunca gira más de 30° entre muestras', () => {
    for (const m of net.all()) {
      for (let i = 2; i < m.points.length; i++) {
        const a = m.points[i - 2]!;
        const b = m.points[i - 1]!;
        const c = m.points[i]!;
        const a1 = Math.atan2(b.z - a.z, b.x - a.x);
        const a2 = Math.atan2(c.z - b.z, c.x - b.x);
        const d = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
        expect(d).toBeLessThan(Math.PI / 6);
      }
    }
  });
});
