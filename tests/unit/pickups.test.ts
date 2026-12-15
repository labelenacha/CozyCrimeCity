import { describe, expect, it } from 'vitest';
import { PICKUP, WEAPONS, type PickupSpot } from '../../src/data/weapons';
import { createPickups, stepPickups } from '../../src/systems/pickups';
import { createArsenal } from '../../src/systems/weapons';

const DT = 1 / 60;
const SPOTS: PickupSpot[] = [
  { col: 1, row: 0, kind: 'ammo', weapon: 'bubble', amount: 10 },
  { col: 0, row: 1, kind: 'weapon', weapon: 'confetti', amount: 3 },
];
const toWorld = (col: number, row: number) => ({ x: col * 6, z: row * 6 });

describe('cajitas', () => {
  it('se ubican en el centro de su celda', () => {
    const ps = createPickups(SPOTS, toWorld);
    expect(ps.map((p) => [p.x, p.z])).toEqual([
      [6, 0],
      [0, 6],
    ]);
    expect(ps.every((p) => p.respawnIn === 0)).toBe(true);
  });

  it('tomar munición suma reserva y la cajita reaparece a los 30 s', () => {
    const ps = createPickups(SPOTS, toWorld);
    const a = createArsenal();
    const before = a.ammo.bubble.reserve;
    const taken = stepPickups(ps, { x: 6.2, z: 0 }, a, DT);
    expect(taken.map((p) => p.id)).toEqual([ps[0]!.id]);
    expect(a.ammo.bubble.reserve).toBe(before + 10);
    // Quedarse encima no la vuelve a tomar.
    expect(stepPickups(ps, { x: 6.2, z: 0 }, a, DT)).toEqual([]);
    for (let t = 0; t < (PICKUP.respawn - 1) * 60; t++) stepPickups(ps, null, a, DT);
    expect(ps[0]!.respawnIn).toBeGreaterThan(0);
    for (let t = 0; t < 2 * 60; t++) stepPickups(ps, null, a, DT);
    expect(ps[0]!.respawnIn).toBe(0);
  });

  it('tomar el cañón lo agrega; si ya se tiene, da munición', () => {
    const ps = createPickups(SPOTS, toWorld);
    const a = createArsenal();
    stepPickups(ps, { x: 0, z: 6 }, a, DT);
    expect(a.owned).toContain('confetti');
    expect(a.ammo.confetti.reserve).toBe(WEAPONS.confetti.startReserve);
    ps[1]!.respawnIn = 0;
    stepPickups(ps, { x: 0, z: 6 }, a, DT);
    expect(a.owned).toEqual(['bubble', 'confetti']);
    expect(a.ammo.confetti.reserve).toBe(WEAPONS.confetti.startReserve + 3);
  });

  it('conduciendo no se toma nada', () => {
    const ps = createPickups(SPOTS, toWorld);
    const a = createArsenal();
    expect(stepPickups(ps, null, a, DT)).toEqual([]);
    expect(ps.every((p) => p.respawnIn === 0)).toBe(true);
  });

  it('lejos de la cajita no se toma', () => {
    const ps = createPickups(SPOTS, toWorld);
    expect(stepPickups(ps, { x: 6 + PICKUP.radius + 0.1, z: 0 }, createArsenal(), DT)).toEqual([]);
  });

  it('la munición de un arma que no se tiene se queda en su cajita', () => {
    const spots: PickupSpot[] = [{ col: 1, row: 0, kind: 'ammo', weapon: 'confetti', amount: 3 }];
    const ps = createPickups(spots, toWorld);
    const a = createArsenal();
    expect(stepPickups(ps, { x: 6, z: 0 }, a, DT)).toEqual([]);
    expect(ps[0]!.respawnIn).toBe(0);
    expect(a.ammo.confetti.reserve).toBe(0);
  });
});
