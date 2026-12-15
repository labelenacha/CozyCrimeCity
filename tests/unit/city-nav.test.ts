import { describe, expect, it } from 'vitest';
import { BARRIO_1 } from '../../src/data/maps/barrio-1';
import { LANE } from '../../src/data/city-pieces';
import { buildNavGraph } from '../../src/world/city/nav';
import { cellCenter, kindAt, parseMap } from '../../src/world/city/map';
import { resolveRoad, roadMask } from '../../src/world/city/roads';
import type { NavEdge, NavNode } from '../../src/world/city/types';

const grid = parseMap(BARRIO_1);
const nav = buildNavGraph(grid);

function reach(nodes: NavNode[], edges: NavEdge[], start: string, directed: boolean): Set<string> {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    if (!directed) adj.get(e.to)?.push(e.from);
  }
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length > 0) {
    for (const t of adj.get(stack.pop() as string) ?? []) {
      if (!seen.has(t)) {
        seen.add(t);
        stack.push(t);
      }
    }
  }
  return seen;
}

describe('buildNavGraph', () => {
  it('los carriles son fuertemente conexos', () => {
    const { nodes, edges } = nav.lanes;
    const start = (nodes[0] as NavNode).id;
    expect(reach(nodes, edges, start, true).size).toBe(nodes.length);
    const reversed = edges.map((e) => ({ from: e.to, to: e.from }));
    expect(reach(nodes, reversed, start, true).size).toBe(nodes.length);
  });

  it('los senderos son conexos y hay un nodo por celda no-calle', () => {
    const { nodes, edges } = nav.walkways;
    expect(reach(nodes, edges, (nodes[0] as NavNode).id, false).size).toBe(nodes.length);
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        if (kindAt(grid, col, row) !== 'road') {
          expect(nodes.some((n) => n.id === `walk:${col},${row}:center`)).toBe(true);
        }
      }
    }
  });

  it('el carril que sale por N de una recta N–S está a la derecha (x = centro + 1,1)', () => {
    let found = false;
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        if (kindAt(grid, col, row) !== 'road') continue;
        if (resolveRoad(roadMask(grid, col, row)).kind !== 'straight') continue;
        const m = roadMask(grid, col, row);
        if (!(m.N && m.S)) continue;
        const c = cellCenter(grid, col, row);
        const out = nav.lanes.nodes.find((n) => n.id === `lane:${col},${row}:N:out`);
        expect(out?.x).toBeCloseTo(c.x + LANE / 2);
        expect(out?.z).toBeCloseTo(c.z - grid.cell / 2);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('ninguna arista de carril supera 6 m', () => {
    const byId = new Map(nav.lanes.nodes.map((n) => [n.id, n]));
    for (const e of nav.lanes.edges) {
      const a = byId.get(e.from) as NavNode;
      const b = byId.get(e.to) as NavNode;
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThanOrEqual(6);
    }
  });

  it('solo tee y cross tienen cruces peatonales', () => {
    const crossings = nav.walkways.edges.filter((e) => e.crosswalk);
    expect(crossings.length).toBeGreaterThan(0);
    for (const e of crossings) {
      const m = /^walk:(\d+),(\d+):/.exec(e.from);
      const col = Number(m?.[1]);
      const row = Number(m?.[2]);
      const kind = resolveRoad(roadMask(grid, col, row)).kind;
      expect(['tee', 'cross']).toContain(kind);
    }
  });

  it('es determinista', () => {
    expect(buildNavGraph(grid)).toEqual(nav);
  });
});
