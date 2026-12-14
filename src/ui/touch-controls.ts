import type { ButtonAction, Input } from '../core/input';
import { joystickVector, knobOffset } from './joystick';

const JOYSTICK_RADIUS = 56;

interface ButtonDef {
  action: ButtonAction;
  label: string;
  className: string;
}

const BUTTONS: readonly ButtonDef[] = [
  { action: 'jump', label: 'Saltar', className: 'btn-jump' },
  { action: 'run', label: 'Correr', className: 'btn-run' },
  { action: 'interact', label: 'Acción', className: 'btn-action' },
];

/**
 * Controles táctiles sobre el canvas: joystick flotante en la mitad izquierda
 * (aparece donde se apoya el pulgar) y botones tipo pegatina a la derecha.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  private readonly zone: HTMLDivElement;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private pointerId: number | null = null;
  private origin = { x: 0, y: 0 };

  constructor(
    private readonly input: Input,
    parent: HTMLElement = document.body,
  ) {
    this.root = el('div', 'touch-controls');
    this.zone = el('div', 'stick-zone');
    this.base = el('div', 'stick-base');
    this.knob = el('div', 'stick-knob');
    this.base.appendChild(this.knob);
    this.zone.appendChild(this.base);
    this.root.appendChild(this.zone);

    const buttons = el('div', 'touch-buttons');
    for (const def of BUTTONS) buttons.appendChild(this.createButton(def));
    this.root.appendChild(buttons);
    parent.appendChild(this.root);

    this.zone.addEventListener('pointerdown', this.onDown);
    this.zone.addEventListener('pointermove', this.onMove);
    this.zone.addEventListener('pointerup', this.onUp);
    this.zone.addEventListener('pointercancel', this.onUp);
  }

  /** Muestra u oculta los controles (visibles por defecto solo en pantallas táctiles). */
  setVisible(visible: boolean): void {
    this.root.classList.toggle('visible', visible);
  }

  private createButton({ action, label, className }: ButtonDef): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `touch-btn ${className}`;
    btn.textContent = label;
    btn.dataset.action = action;
    const set = (down: boolean) => (e: PointerEvent) => {
      e.preventDefault();
      if (down) btn.setPointerCapture(e.pointerId);
      btn.classList.toggle('pressed', down);
      this.input.setVirtualButton(action, down);
    };
    btn.addEventListener('pointerdown', set(true));
    btn.addEventListener('pointerup', set(false));
    btn.addEventListener('pointercancel', set(false));
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return btn;
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (this.pointerId !== null) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.zone.setPointerCapture(e.pointerId);
    this.origin = { x: e.clientX, y: e.clientY };
    this.base.style.left = `${e.clientX}px`;
    this.base.style.top = `${e.clientY}px`;
    this.base.classList.add('active');
    this.updateStick(e);
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    this.updateStick(e);
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.base.classList.remove('active');
    this.knob.style.transform = 'translate(-50%, -50%)';
    this.input.setVirtualMove({ x: 0, y: 0 });
  };

  private updateStick(e: PointerEvent): void {
    const point = { x: e.clientX, y: e.clientY };
    const k = knobOffset(this.origin, point, JOYSTICK_RADIUS);
    this.knob.style.transform = `translate(calc(-50% + ${k.x}px), calc(-50% + ${k.y}px))`;
    this.input.setVirtualMove(joystickVector(this.origin, point, JOYSTICK_RADIUS));
  }
}

function el(tag: 'div', className: string): HTMLDivElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
