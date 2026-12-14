/**
 * Panel de depuración oculto: F3 o la tecla ` (o `?debug` en la URL) lo muestra.
 * Muestra FPS suavizados y las filas que el juego le pase.
 */
export class DebugPanel {
  private readonly el: HTMLPreElement;
  private visible: boolean;
  private fps = 60;
  private acc = 0;

  constructor() {
    this.el = document.createElement('pre');
    this.el.className = 'debug-panel';
    document.body.appendChild(this.el);
    this.visible = new URLSearchParams(location.search).has('debug');
    this.apply();
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3' || e.code === 'Backquote') {
        e.preventDefault();
        this.visible = !this.visible;
        this.apply();
      }
    });
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Llamar cada frame de render; refresca el texto ~8 veces por segundo. */
  update(frameSeconds: number, rows: () => Record<string, string | number>): void {
    if (frameSeconds > 0) this.fps += (1 / frameSeconds - this.fps) * 0.08;
    if (!this.visible) return;
    this.acc += frameSeconds;
    if (this.acc < 0.125) return;
    this.acc = 0;
    const lines = [`fps    ${this.fps.toFixed(0)}`];
    for (const [k, v] of Object.entries(rows())) lines.push(`${k.padEnd(6)} ${v}`);
    this.el.textContent = lines.join('\n');
  }

  private apply(): void {
    this.el.style.display = this.visible ? 'block' : 'none';
  }
}
