import { WEAPONS } from '../data/weapons';
import type { Arsenal } from '../systems/weapons';

/**
 * HUD mínimo del arma (H6): pegatina redondeada con el color del arma, su nombre,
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
