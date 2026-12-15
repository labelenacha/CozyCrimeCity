import { describe, expect, it } from 'vitest';
import { PLAYER_BODY } from '../../src/data/player';
import { PLAYGROUND_RAMP, PLAYGROUND_STAIRS } from '../../src/data/city-pieces';
import { GREYBOX_RAMPS, GREYBOX_STAIRS } from '../../src/world/greybox';
import { rampTransform, stairsBlocks, stairsRamp, type Ramp, type Stairs } from '../../src/world/city/ramps';

const PLAYGROUND_RAMPS: Ramp[] = [{ ...PLAYGROUND_RAMP, color: '#fff' }];
const PLAYGROUND_STAIRS_LIST: Stairs[] = [{ ...PLAYGROUND_STAIRS, color: '#fff' }];

/** Altura de la superficie superior de la rampa en sus extremos, rotando las esquinas. */
function surfaceEnds(r: Ramp): { low: number; high: number } {
  const t = rampTransform(r);
  const q = t.rotation;
  const rotate = (v: { x: number; y: number; z: number }) => {
    // v' = q v q*
    const ix = q.w * v.x + q.y * v.z - q.z * v.y;
    const iy = q.w * v.y + q.z * v.x - q.x * v.z;
    const iz = q.w * v.z + q.x * v.y - q.y * v.x;
    const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
    return {
      x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
      y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
      z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
    };
  };
  const h = t.halfExtents;
  const along = h.z > h.x ? 'z' : 'x';
  const a = rotate(along === 'z' ? { x: 0, y: h.y, z: h.z } : { x: h.x, y: h.y, z: 0 });
  const b = rotate(along === 'z' ? { x: 0, y: h.y, z: -h.z } : { x: -h.x, y: h.y, z: 0 });
  const ya = t.center.y + a.y;
  const yb = t.center.y + b.y;
  return { low: Math.min(ya, yb), high: Math.max(ya, yb) };
}

describe('rampas', () => {
  for (const dir of ['+x', '-x', '+z', '-z'] as const) {
    it(`la superficie va de 0 a la altura indicada (${dir})`, () => {
      const r: Ramp = { x: 0, z: 0, width: 2, length: 4, height: 1, ascend: dir, color: '#fff' };
      const ends = surfaceEnds(r);
      expect(ends.low).toBeCloseTo(0, 1);
      expect(ends.high).toBeCloseTo(1, 1);
    });
  }

  it('todas las rampas del barrio son subibles por el gatito', () => {
    for (const r of [...GREYBOX_RAMPS, ...PLAYGROUND_RAMPS]) {
      const deg = (Math.atan2(r.height, r.length) * 180) / Math.PI;
      expect(deg).toBeLessThan(PLAYER_BODY.maxSlopeDeg);
    }
  });
});

describe('escaleras', () => {
  it('los peldaños visuales y la rampa de colisión coinciden en altura y largo', () => {
    for (const st of [...GREYBOX_STAIRS, ...PLAYGROUND_STAIRS_LIST]) {
      const blocks = stairsBlocks(st);
      const ramp = stairsRamp(st);
      expect(blocks.at(-1)!.height).toBeCloseTo(ramp.height);
      const zs = blocks.map((b) => [b.z - b.depth / 2, b.z + b.depth / 2]).flat();
      expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(ramp.length);
      expect(ramp.z).toBeCloseTo((Math.max(...zs) + Math.min(...zs)) / 2);
    }
  });

  it('la pendiente de cada escalera es subible', () => {
    for (const st of [...GREYBOX_STAIRS, ...PLAYGROUND_STAIRS_LIST]) {
      const r = stairsRamp(st);
      expect((Math.atan2(r.height, r.length) * 180) / Math.PI).toBeLessThan(PLAYER_BODY.maxSlopeDeg);
    }
  });
});
