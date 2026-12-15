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
  it('empieza solo con el lanzaburbujas, cargador lleno', () => {
    const a = createArsenal();
    expect(a.owned).toEqual(['bubble']);
    expect(a.current).toBe('bubble');
    expect(a.ammo.bubble.mag).toBe(WEAPONS.bubble.magazine);
    expect(a.ammo.bubble.reserve).toBe(WEAPONS.bubble.startReserve);
  });

  it('dispara a la cadencia del arma', () => {
    const a = createArsenal();
    const shots = run(a, 1, { ...NONE, shoot: true }).filter((r) => r === 'fired').length;
    const expected = 1 / WEAPONS.bubble.fireInterval;
    expect(shots).toBeGreaterThanOrEqual(expected - 1);
    expect(shots).toBeLessThanOrEqual(expected + 1);
    expect(a.ammo.bubble.mag).toBe(WEAPONS.bubble.magazine - shots);
  });

  it('recarga sola al vaciar el cargador', () => {
    const a = createArsenal();
    const w = WEAPONS.bubble;
    let fired = 0;
    while (fired < w.magazine) {
      if (stepArsenal(a, { ...NONE, shoot: true }, DT) === 'fired') fired++;
    }
    expect(a.ammo.bubble.mag).toBe(0);
    stepArsenal(a, NONE, DT);
    expect(a.reloading).toBeGreaterThan(0);
    run(a, w.reloadTime + 0.05);
    expect(a.reloading).toBe(0);
    expect(a.ammo.bubble.mag).toBe(w.magazine);
    expect(a.ammo.bubble.reserve).toBe(w.startReserve - w.magazine);
  });

  it('R recarga a mano solo si falta y hay reserva', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
    a.ammo.bubble.mag = 5;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBeGreaterThan(0);
    a.reloading = 0;
    a.ammo.bubble.reserve = 0;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
  });

  it('cambiar de arma cancela la recarga sin perder munición', () => {
    const a = createArsenal();
    giveWeapon(a, 'confetti');
    a.ammo.bubble.mag = 3;
    const total = a.ammo.bubble.mag + a.ammo.bubble.reserve;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBeGreaterThan(0);
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('confetti');
    expect(a.reloading).toBe(0);
    expect(a.ammo.bubble.mag + a.ammo.bubble.reserve).toBe(total);
  });

  it('sin munición hace clic y no recarga', () => {
    const a = createArsenal();
    a.ammo.bubble.mag = 0;
    a.ammo.bubble.reserve = 0;
    for (let i = 0; i < 5; i++) {
      expect(stepArsenal(a, { ...NONE, shoot: true }, DT)).toBe('click');
      run(a, 0.3);
    }
    expect(a.reloading).toBe(0);
  });

  it('switchWeapon con una sola arma no cambia', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('bubble');
  });

  it('giveWeapon no duplica y giveAmmo respeta el tope', () => {
    const a = createArsenal();
    giveWeapon(a, 'confetti');
    giveWeapon(a, 'confetti');
    expect(a.owned).toEqual(['bubble', 'confetti']);
    giveAmmo(a, 'bubble', 10_000);
    expect(a.ammo.bubble.reserve).toBe(WEAPONS.bubble.maxReserve);
  });
});

describe('pickAimTarget', () => {
  const o = { x: 0, z: 0, facing: 0 }; // mira hacia +Z
  const deg = (d: number, r: number) => ({ x: Math.sin((d * Math.PI) / 180) * r, z: Math.cos((d * Math.PI) / 180) * r });

  it('elige el más cercano dentro del cono y del alcance', () => {
    const targets = [
      { id: 'lejos', ...deg(0, 6) },
      { id: 'cerca', ...deg(10, 3) },
    ];
    expect(pickAimTarget(o, targets, 7, 40)).toBe('cerca');
  });

  it('ignora a quien está fuera del cono o del alcance', () => {
    const targets = [
      { id: 'costado', ...deg(30, 2) },
      { id: 'fuera', ...deg(0, 8) },
    ];
    expect(pickAimTarget(o, targets, 7, 40)).toBeNull();
  });

  it('sin candidatos devuelve null', () => {
    expect(pickAimTarget(o, [], 7, 40)).toBeNull();
  });
});

describe('multa al ser atrapado (H7)', () => {
  it('pierde el cañón de confeti y la munición vuelve a la inicial', () => {
    const a = createArsenal();
    giveWeapon(a, 'confetti');
    a.current = 'confetti';
    a.ammo.bubble = { mag: 2, reserve: 0 };
    a.reloading = 0.5;
    expect(fineArsenal(a)).toEqual(['confetti']);
    expect(a.owned).toEqual(['bubble']);
    expect(a.current).toBe('bubble');
    expect(a.ammo.bubble).toEqual(createArsenal().ammo.bubble);
    expect(a.ammo.confetti).toEqual({ mag: 0, reserve: 0 });
    expect(a.reloading).toBe(0);
  });

  it('sin armas extra no pierde ninguna', () => {
    expect(fineArsenal(createArsenal())).toEqual([]);
  });
});
