import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../../src/data/weapons';
import { createArsenal, fineArsenal, giveAmmo, giveWeapon, pickAimTarget, stepArsenal, type Arsenal } from '../../src/systems/weapons';

const DT = 1 / 60;
const NONE = { shoot: false, reload: false, switchWeapon: false };

function run(a: Arsenal, seconds: number, input = NONE): ('fired' | 'click' | null)[] {
  const out: ('fired' | 'click' | null)[] = [];
  for (let t = 0; t < Math.round(seconds * 60); t++) out.push(stepArsenal(a, input, DT));
  return out;
}

describe('arsenal', () => {
  it('empieza con el AK-47, cargador lleno', () => {
    const a = createArsenal();
    expect(a.owned).toEqual(['ak47']);
    expect(a.current).toBe('ak47');
    expect(a.ammo.ak47.mag).toBe(WEAPONS.ak47.magazine);
    expect(a.ammo.ak47.reserve).toBe(WEAPONS.ak47.startReserve);
  });

  it('dispara a la cadencia del AK-47', () => {
    const a = createArsenal();
    const shots = run(a, 1, { ...NONE, shoot: true }).filter((r) => r === 'fired').length;
    const expected = 1 / WEAPONS.ak47.fireInterval;
    expect(shots).toBeGreaterThanOrEqual(expected - 1);
    expect(shots).toBeLessThanOrEqual(expected + 1);
    expect(a.ammo.ak47.mag).toBe(WEAPONS.ak47.magazine - shots);
  });

  it('recarga sola al vaciar el cargador', () => {
    const a = createArsenal();
    const w = WEAPONS.ak47;
    let fired = 0;
    while (fired < w.magazine) {
      if (stepArsenal(a, { ...NONE, shoot: true }, DT) === 'fired') fired++;
    }
    expect(a.ammo.ak47.mag).toBe(0);
    stepArsenal(a, NONE, DT);
    expect(a.reloading).toBeGreaterThan(0);
    run(a, w.reloadTime + 0.05);
    expect(a.reloading).toBe(0);
    expect(a.ammo.ak47.mag).toBe(w.magazine);
    expect(a.ammo.ak47.reserve).toBe(w.startReserve - w.magazine);
  });

  it('R recarga a mano solo si falta y hay reserva', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
    a.ammo.ak47.mag = 10;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBeGreaterThan(0);
    a.reloading = 0;
    a.ammo.ak47.reserve = 0;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
  });

  it('sin munición hace clic y no recarga', () => {
    const a = createArsenal();
    a.ammo.ak47.mag = 0;
    a.ammo.ak47.reserve = 0;
    for (let i = 0; i < 5; i++) {
      expect(stepArsenal(a, { ...NONE, shoot: true }, DT)).toBe('click');
      run(a, 0.2);
    }
    expect(a.reloading).toBe(0);
  });

  it('switchWeapon con una sola arma no cambia', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('ak47');
  });

  it('giveWeapon no duplica y giveAmmo respeta el tope', () => {
    const a = createArsenal();
    giveWeapon(a, 'ak47');
    expect(a.owned).toEqual(['ak47']);
    giveAmmo(a, 'ak47', 10_000);
    expect(a.ammo.ak47.reserve).toBe(WEAPONS.ak47.maxReserve);
  });

  it('giveWeapon agrega la bazuca y switchWeapon alterna entre AK-47 y bazuca', () => {
    const a = createArsenal();
    giveWeapon(a, 'bazooka');
    expect(a.owned).toEqual(['ak47', 'bazooka']);
    expect(a.ammo.bazooka).toEqual({ mag: WEAPONS.bazooka.magazine, reserve: WEAPONS.bazooka.startReserve });
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('bazooka');
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('ak47');
  });
});

describe('pickAimTarget', () => {
  const o = { x: 0, z: 0, facing: 0 }; // mira hacia +Z
  const deg = (d: number, r: number) => ({ x: Math.sin((d * Math.PI) / 180) * r, z: Math.cos((d * Math.PI) / 180) * r });

  it('elige el más cercano dentro del cono y del alcance', () => {
    const targets = [
      { id: 'lejos', ...deg(0, 14) },
      { id: 'cerca', ...deg(10, 5) },
    ];
    expect(pickAimTarget(o, targets, 18, 40)).toBe('cerca');
  });

  it('ignora a quien está fuera del cono o del alcance', () => {
    const targets = [
      { id: 'costado', ...deg(30, 2) },
      { id: 'fuera', ...deg(0, 20) },
    ];
    expect(pickAimTarget(o, targets, 18, 40)).toBeNull();
  });

  it('sin candidatos devuelve null', () => {
    expect(pickAimTarget(o, [], 18, 40)).toBeNull();
  });
});

describe('multa al ser atrapado (H7)', () => {
  it('restaura la munición a la inicial, quita la bazuca y cancela recarga', () => {
    const a = createArsenal();
    giveWeapon(a, 'bazooka');
    a.current = 'bazooka';
    a.ammo.ak47 = { mag: 5, reserve: 180 };
    a.reloading = 0.5;
    expect(fineArsenal(a)).toEqual(['bazooka']);
    expect(a.owned).toEqual(['ak47']);
    expect(a.current).toBe('ak47');
    expect(a.ammo.ak47).toEqual(createArsenal().ammo.ak47);
    expect(a.reloading).toBe(0);
  });
});
