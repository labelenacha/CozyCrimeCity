import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../../src/data/weapons';
import {
  applyRecoil,
  createArsenal,
  createRecoilState,
  fineArsenal,
  giveAmmo,
  giveWeapon,
  pickAimTarget,
  stepArsenal,
  stepRecoil,
  type Arsenal,
} from '../../src/systems/weapons';

const DT = 1 / 60;
const NONE = { shoot: false, reload: false, switchWeapon: false };

function run(a: Arsenal, seconds: number, input = NONE): ('fired' | 'click' | null)[] {
  const out: ('fired' | 'click' | null)[] = [];
  for (let t = 0; t < Math.round(seconds * 60); t++) out.push(stepArsenal(a, input, DT));
  return out;
}

describe('arsenal', () => {
  it('empieza con la pistola 9 mm, cargador lleno', () => {
    const a = createArsenal();
    expect(a.owned).toEqual(['pistol']);
    expect(a.current).toBe('pistol');
    expect(a.ammo.pistol.mag).toBe(WEAPONS.pistol.magazine);
    expect(a.ammo.pistol.reserve).toBe(WEAPONS.pistol.startReserve);
  });

  it('dispara a la cadencia de la pistola', () => {
    const a = createArsenal();
    const shots = run(a, 1, { ...NONE, shoot: true }).filter((r) => r === 'fired').length;
    const expected = 1 / WEAPONS.pistol.fireInterval;
    expect(shots).toBeGreaterThanOrEqual(expected - 1);
    expect(shots).toBeLessThanOrEqual(expected + 1);
    expect(a.ammo.pistol.mag).toBe(WEAPONS.pistol.magazine - shots);
  });

  it('recarga sola al vaciar el cargador', () => {
    const a = createArsenal();
    const w = WEAPONS.pistol;
    let fired = 0;
    while (fired < w.magazine) {
      if (stepArsenal(a, { ...NONE, shoot: true }, DT) === 'fired') fired++;
    }
    expect(a.ammo.pistol.mag).toBe(0);
    stepArsenal(a, NONE, DT);
    expect(a.reloading).toBeGreaterThan(0);
    run(a, w.reloadTime + 0.05);
    expect(a.reloading).toBe(0);
    expect(a.ammo.pistol.mag).toBe(w.magazine);
    expect(a.ammo.pistol.reserve).toBe(w.startReserve - w.magazine);
  });

  it('R recarga a mano solo si falta y hay reserva', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
    a.ammo.pistol.mag = 10;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBeGreaterThan(0);
    a.reloading = 0;
    a.ammo.pistol.reserve = 0;
    stepArsenal(a, { ...NONE, reload: true }, DT);
    expect(a.reloading).toBe(0);
  });

  it('al agotar un arma pasa sola a otra con munición', () => {
    const a = createArsenal();
    giveWeapon(a, 'bazooka');
    a.current = 'bazooka';
    a.ammo.bazooka = { mag: 0, reserve: 0 };
    expect(stepArsenal(a, { ...NONE, shoot: true }, DT)).toBe('click');
    expect(a.current).toBe('pistol');
  });

  it('sin munición hace clic y no recarga', () => {
    const a = createArsenal();
    a.ammo.pistol.mag = 0;
    a.ammo.pistol.reserve = 0;
    for (let i = 0; i < 5; i++) {
      expect(stepArsenal(a, { ...NONE, shoot: true }, DT)).toBe('click');
      run(a, 0.3);
    }
    expect(a.reloading).toBe(0);
  });

  it('switchWeapon con una sola arma no cambia', () => {
    const a = createArsenal();
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('pistol');
  });

  it('giveWeapon no duplica y giveAmmo respeta el tope', () => {
    const a = createArsenal();
    giveWeapon(a, 'pistol');
    expect(a.owned).toEqual(['pistol']);
    giveAmmo(a, 'pistol', 10_000);
    expect(a.ammo.pistol.reserve).toBe(WEAPONS.pistol.maxReserve);
  });

  it('giveWeapon agrega la bazuca y switchWeapon alterna entre pistola y bazuca', () => {
    const a = createArsenal();
    giveWeapon(a, 'bazooka');
    expect(a.owned).toEqual(['pistol', 'bazooka']);
    expect(a.ammo.bazooka).toEqual({ mag: WEAPONS.bazooka.magazine, reserve: WEAPONS.bazooka.startReserve });
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('bazooka');
    stepArsenal(a, { ...NONE, switchWeapon: true }, DT);
    expect(a.current).toBe('pistol');
  });
});

describe('molotov y katana', () => {
  it('la katana corta a su cadencia sin munición ni recarga', () => {
    const a = createArsenal();
    giveWeapon(a, 'katana');
    a.current = 'katana';
    const cuts = run(a, 3, { ...NONE, shoot: true, reload: true });
    expect(cuts).not.toContain('click');
    expect(cuts.filter((r) => r === 'fired').length).toBeGreaterThanOrEqual(Math.floor(3 / WEAPONS.katana.fireInterval) - 1);
    expect(a.reloading).toBe(0);
  });

  it('las molotov se acaban', () => {
    const a = createArsenal();
    giveWeapon(a, 'molotov');
    a.current = 'molotov';
    a.ammo.pistol = { mag: 0, reserve: 0 }; // si no, al agotarse pasaría a la pistola
    const thrown = run(a, 6, { ...NONE, shoot: true }).filter((r) => r === 'fired').length;
    expect(thrown).toBe(WEAPONS.molotov.magazine + WEAPONS.molotov.startReserve);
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
    a.ammo.pistol = { mag: 5, reserve: 180 };
    a.reloading = 0.5;
    expect(fineArsenal(a)).toEqual(['bazooka']);
    expect(a.owned).toEqual(['pistol']);
    expect(a.current).toBe('pistol');
    expect(a.ammo.pistol).toEqual(createArsenal().ammo.pistol);
    expect(a.reloading).toBe(0);
  });
});

describe('retroceso de armas (recoil)', () => {
  function totalPush(weaponId: 'pistol' | 'bazooka'): { x: number; z: number } {
    const r = createRecoilState();
    applyRecoil(r, 0, 1, WEAPONS[weaponId]); // dispara hacia +Z
    let x = 0;
    let z = 0;
    for (let i = 0; i < 60; i++) {
      const d = stepRecoil(r, DT);
      x += d.x;
      z += d.z;
    }
    return { x, z };
  }

  it('la pistola empuja un poco hacia atrás en sentido opuesto al disparo', () => {
    const d = totalPush('pistol');
    expect(Math.abs(d.x)).toBeLessThan(1e-6);
    expect(d.z).toBeLessThan(-0.08);
    expect(d.z).toBeGreaterThan(-0.4);
  });

  it('la bazuca tiene un retroceso mucho mayor que la pistola', () => {
    const ak = totalPush('pistol');
    const baz = totalPush('bazooka');
    expect(baz.z).toBeLessThan(-1.5);
    expect(Math.abs(baz.z)).toBeGreaterThan(Math.abs(ak.z) * 5);
  });
});
