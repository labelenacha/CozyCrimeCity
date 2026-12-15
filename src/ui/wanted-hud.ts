/**
 * HUD de la búsqueda (H7): cinco donitas-pegatina arriba al centro, llenas hasta el nivel; aparecen
 * con un "pop" al subir y parpadean mientras la policía busca sin ver al gatito. Oculto en nivel 0.
 * También muestra el cartel "¡Atrapado!". Expone `data-level` y `data-searching`.
 */
export class WantedHud {
  readonly root: HTMLDivElement;
  private readonly donuts: HTMLDivElement[] = [];
  private readonly bannerEl: HTMLDivElement;
  private bannerTimer = 0;
  private lastLevel = -1;
  private lastSearching = false;

  constructor(parent: HTMLElement = document.body) {
    this.root = div('wanted-hud');
    for (let i = 0; i < 5; i++) {
      const d = div('donut');
      this.donuts.push(d);
      this.root.appendChild(d);
    }
    this.bannerEl = div('caught-banner');
    parent.append(this.root, this.bannerEl);
    this.update(0, false);
  }

  update(level: number, searching: boolean): void {
    if (level !== this.lastLevel) {
      this.donuts.forEach((d, i) => {
        const on = i < level;
        const was = d.classList.contains('on');
        d.classList.toggle('on', on);
        if (on && !was) {
          // Reinicia la animación de "pop".
          d.classList.remove('pop');
          void d.offsetWidth;
          d.classList.add('pop');
        }
      });
      this.root.classList.toggle('visible', level > 0);
      this.root.dataset.level = String(level);
      this.lastLevel = level;
    }
    if (searching !== this.lastSearching) {
      this.root.classList.toggle('searching', searching);
      this.root.dataset.searching = String(searching);
      this.lastSearching = searching;
    }
  }

  /** Cartel tipo pegatina en el centro durante `seconds`. */
  banner(text: string, seconds: number): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('visible');
    this.bannerTimer = seconds;
  }

  tick(dt: number): void {
    if (this.bannerTimer <= 0) return;
    this.bannerTimer -= dt;
    if (this.bannerTimer <= 0) this.bannerEl.classList.remove('visible');
  }
}

function div(className: string): HTMLDivElement {
  const node = document.createElement('div');
  node.className = className;
  return node;
}
