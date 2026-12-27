import { ONLINE } from '../data/online';

/** HUD del multijugador: vida en corazones, jugadores en línea, avisos de quién abatió a quién y caída. */
export class OnlineHud {
  private readonly hearts = el('div', 'online-hearts');
  private readonly count = el('div', 'online-count');
  private readonly feed = el('div', 'online-feed');
  private readonly down = el('div', 'online-down');

  constructor() {
    const root = el('div', 'online-hud');
    this.hearts.setAttribute('role', 'img');
    this.feed.setAttribute('role', 'log');
    this.down.setAttribute('role', 'status');
    for (let i = 0; i < 5; i++) this.hearts.append(el('span', 'heart'));
    root.append(this.hearts, this.count, this.feed);
    document.body.append(root, this.down);
  }

  setHp(hp: number): void {
    if (this.hearts.dataset.hp === String(hp)) return;
    this.hearts.dataset.hp = String(hp);
    this.hearts.setAttribute('aria-label', `Vida: ${hp} de ${ONLINE.maxHp}`);
    const per = ONLINE.maxHp / this.hearts.children.length;
    [...this.hearts.children].forEach((h, i) => (h as HTMLElement).style.setProperty('--fill', `${Math.max(0, Math.min(1, hp / per - i)) * 100}%`));
  }

  setCount(n: number): void {
    this.count.textContent = n === 1 ? '1 en línea' : `${n} en línea`;
  }

  /** Los nombres los escriben otros jugadores: siempre como texto. */
  say(text: string): void {
    const line = el('div', 'online-line');
    line.textContent = text;
    this.feed.append(line);
    while (this.feed.children.length > 5) this.feed.firstChild!.remove();
    setTimeout(() => line.remove(), 6000);
  }

  setDown(text: string | null): void {
    this.down.textContent = text ?? '';
    this.down.classList.toggle('visible', text !== null);
  }
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
