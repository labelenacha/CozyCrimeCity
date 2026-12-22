import { WEAPONS, type WeaponId } from '../data/weapons';
import type { Arsenal } from '../systems/weapons';

/** Siluetas SVG limpias de las armas para el ícono del HUD. */
const WEAPON_SVGS: Record<WeaponId, string> = {
  ak47: `<svg viewBox="0 0 40 20" width="26" height="14" aria-hidden="true">
  <path d="M1 8 L9 7 L11 6 L22 6 L23 5 L25 5 L25 6 L34 6 L34 4 L36 4 L36 7 L39 7 L39 9 L29 9 L28 11 L24 11 L22 10 L19 10 L21 17 L17 18 L14 10 L11 10 L10 15 L7 15 L8 10 L1 12 Z" fill="#fff8ef"/>
</svg>`,
  bazooka: `<svg viewBox="0 0 44 20" width="28" height="14" aria-hidden="true">
  <path d="M1 6 L3 6 L3 8 L8 9 L18 8 L18 4 L21 4 L22 6 L23 6 L23 9 L31 9 L35 6 L37 6 L42 9 L43 9 L43 11 L42 11 L37 14 L35 14 L31 11 L25 11 L24 17 L21 17 L22 12 L20 12 L19 16 L16 16 L16 11 L8 11 L3 12 L3 14 L1 14 Z" fill="#fff8ef"/>
</svg>`,
};

/**
 * HUD mínimo del arma (H6): pegatina redondeada con la silueta del arma real, su nombre,
 * `cargador / reserva` y una barrita mientras recarga. Expone `data-weapon` y `data-ammo`.
 */
export class WeaponHud {
  readonly root: HTMLDivElement;
  private readonly icon: HTMLDivElement;
  private readonly name: HTMLDivElement;
  private readonly ammo: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private lastKey = '';

  constructor(parent: HTMLElement = document.body) {
    this.root = div('weapon-hud');
    this.icon = div('icon');
    this.icon.innerHTML = WEAPON_SVGS.ak47;
    const text = div('text');
    this.name = div('name');
    this.ammo = div('ammo');
    const reload = div('reload');
    this.bar = div('');
    reload.appendChild(this.bar);
    text.append(this.name, this.ammo, reload);
    this.root.append(this.icon, text);
    parent.appendChild(this.root);
  }

  update(a: Arsenal): void {
    const w = WEAPONS[a.current];
    const s = a.ammo[a.current];
    const ammo = `${s.mag} / ${s.reserve}`;
    const progress = a.reloading > 0 ? 1 - a.reloading / w.reloadTime : 0;
    const key = `${a.current}|${ammo}|${progress.toFixed(2)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.root.dataset.weapon = a.current;
    this.root.dataset.ammo = ammo;
    this.icon.innerHTML = WEAPON_SVGS[a.current];
    this.icon.style.background = w.color;
    this.name.textContent = w.name;
    this.ammo.textContent = ammo;
    this.ammo.classList.toggle('empty', s.mag === 0 && s.reserve === 0);
    this.bar.style.width = `${Math.round(progress * 100)}%`;
  }
}

function div(className: string): HTMLDivElement {
  const node = document.createElement('div');
  if (className) node.className = className;
  return node;
}
