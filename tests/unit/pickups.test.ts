import { describe, expect, it } from 'vitest';
import { PICKUP, type PickupSpot } from '../../src/data/weapons';
import { createPickups, stepPickups } from '../../src/systems/pickups';
import { createArsenal } from '../../src/systems/weapons';

const DT = 1 / 60;
const SPOTS: PickupSpot[] = [
  { col: 1, row: 0, kind: 'ammo', weapon: 'pistol', amount: 30 },
  { col: 0, row: 1, kind: 'weapon', weapon: 'pistol', amount: 30 },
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
    const before = a.ammo.pistol.reserve;
    const taken = stepPickups(ps, { x: 6.2, z: 0 }, a, DT);
    expect(taken.map((p) => p.id)).toEqual([ps[0]!.id]);
    expect(a.ammo.pistol.reserve).toBe(before + 30);
    // Quedarse encima no la vuelve a tomar.
    expect(stepPickups(ps, { x: 6.2, z: 0 }, a, DT)).toEqual([]);
    for (let t = 0; t < (PICKUP.respawn - 1) * 60; t++) stepPickups(ps, null, a, DT);
    expect(ps[0]!.respawnIn).toBeGreaterThan(0);
    for (let t = 0; t < 2 * 60; t++) stepPickups(ps, null, a, DT);
    expect(ps[0]!.respawnIn).toBe(0);
  });

  it('si ya se tiene el arma, una cajita de arma da munición', () => {
    const ps = createPickups(SPOTS, toWorld);
    const a = createArsenal();
    const before = a.ammo.pistol.reserve;
    stepPickups(ps, { x: 0, z: 6 }, a, DT);
    expect(a.owned).toEqual(['pistol']);
    expect(a.ammo.pistol.reserve).toBe(before + 30);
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

  it('una cajita de bazuca la entrega y su munición solo se recoge cuando ya se tiene', () => {
    const spots: PickupSpot[] = [
      { col: 1, row: 0, kind: 'ammo', weapon: 'bazooka', amount: 3 },
      { col: 2, row: 0, kind: 'weapon', weapon: 'bazooka', amount: 3 },
    ];
    const ps = createPickups(spots, toWorld);
    const a = createArsenal();
    // Sin la bazuca, no recoge su munición.
    expect(stepPickups(ps, { x: 6, z: 0 }, a, DT)).toEqual([]);
    // Al pisar la cajita del arma, la obtiene y la equipa de inmediato.
    expect(stepPickups(ps, { x: 12, z: 0 }, a, DT).map((p) => p.weapon)).toEqual(['bazooka']);
    expect(a.owned).toContain('bazooka');
    expect(a.current).toBe('bazooka');
    // Ahora sí recoge su munición.
    const before = a.ammo.bazooka.reserve;
    expect(stepPickups(ps, { x: 6, z: 0 }, a, DT).map((p) => p.weapon)).toEqual(['bazooka']);
    expect(a.ammo.bazooka.reserve).toBe(before + 3);
  });
});
