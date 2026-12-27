import type { ButtonAction, Input } from '../core/input';
import { joystickVector, knobOffset } from './joystick';

const JOYSTICK_RADIUS = 56;
/** Magnitud del stick (0..1) desde la que el gatito corre; por debajo camina. */
const RUN_THRESHOLD = 0.85;
/** Zona muerta del stick de apuntar: por debajo cuenta como toque corto. */
const AIM_DEADZONE = 0.3;

interface ButtonDef {
  action: ButtonAction;
  label: string;
  className: string;
}

const FOOT_BUTTONS: readonly ButtonDef[] = [
  { action: 'jump', label: 'Saltar', className: 'btn-jump' },
  { action: 'interact', label: 'Acción', className: 'btn-action' },
];

const DRIVE_BUTTONS: readonly ButtonDef[] = [
  { action: 'accelerate', label: 'Acelerar', className: 'btn-accel' },
  { action: 'brake', label: 'Frenar', className: 'btn-brake' },
  { action: 'interact', label: 'Bajar', className: 'btn-action' },
  { action: 'shoot', label: 'Disparar', className: 'btn-cannon' },
];

/** `tank` suma el botón del cañón; en `plane` basta el stick y en `passenger` solo se baja (el CSS oculta los botones según `data-mode`). */
export type TouchMode = 'foot' | 'driving' | 'tank' | 'plane' | 'passenger';

/**
 * Controles táctiles sobre el canvas: joystick flotante en la mitad izquierda
 * (aparece donde se apoya el pulgar; a fondo, corre) y botones tipo pegatina a la derecha.
 * El resto de la mitad derecha apunta: arrastrar dispara en esa dirección (stick) y un toque corto,
 * hacia el punto tocado.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  private readonly zone: HTMLDivElement;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly aimZone: HTMLDivElement;
  private readonly aimBase: HTMLDivElement;
  private readonly aimKnob: HTMLDivElement;
  private readonly footGroup: HTMLDivElement;
  private readonly driveGroup: HTMLDivElement;
  private readonly footActionBtn: HTMLButtonElement;
  private mode: TouchMode = 'foot';
  private pointerId: number | null = null;
  private origin = { x: 0, y: 0 };
  private aimPointerId: number | null = null;
  private aimOrigin = { x: 0, y: 0 };
  /** Si el dedo salió de la zona muerta: ya no es un toque corto. */
  private aimDragged = false;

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

    this.aimZone = el('div', 'stick-zone aim-zone');
    this.aimBase = el('div', 'stick-base');
    this.aimKnob = el('div', 'stick-knob');
    this.aimBase.appendChild(this.aimKnob);
    this.aimZone.appendChild(this.aimBase);
    this.root.appendChild(this.aimZone);

    this.footGroup = el('div', 'touch-buttons');
    let actionBtn!: HTMLButtonElement;
    for (const def of FOOT_BUTTONS) {
      const btn = this.createButton(def);
      if (def.action === 'interact') actionBtn = btn;
      this.footGroup.appendChild(btn);
    }
    this.footActionBtn = actionBtn;

    this.driveGroup = el('div', 'touch-buttons driving-buttons hidden');
    for (const def of DRIVE_BUTTONS) {
      this.driveGroup.appendChild(this.createButton(def));
    }

    this.root.appendChild(this.footGroup);
    this.root.appendChild(this.driveGroup);
    parent.appendChild(this.root);

    this.zone.addEventListener('pointerdown', this.onDown);
    this.zone.addEventListener('pointermove', this.onMove);
    this.zone.addEventListener('pointerup', this.onUp);
    this.zone.addEventListener('pointercancel', this.onUp);
    this.aimZone.addEventListener('pointerdown', this.onAimDown);
    this.aimZone.addEventListener('pointermove', this.onAimMove);
    this.aimZone.addEventListener('pointerup', this.onAimUp);
    this.aimZone.addEventListener('pointercancel', this.onAimUp);
  }

  /** Muestra u oculta los controles (visibles por defecto solo en pantallas táctiles). */
  setVisible(visible: boolean): void {
    this.root.classList.toggle('visible', visible);
  }

  /** Cambia entre controles a pie (Saltar/Acción), conducción (Acelerar/Frenar/Bajar) y pasajero (Bajar). */
  setMode(mode: TouchMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.footGroup.classList.toggle('hidden', mode !== 'foot');
    this.driveGroup.classList.toggle('hidden', mode === 'foot');
    this.driveGroup.dataset.mode = mode;
    // Suelta botones virtuales del modo anterior para evitar que queden pegados.
    this.input.setVirtualButton('jump', false);
    this.input.setVirtualButton('accelerate', false);
    this.input.setVirtualButton('brake', false);
    this.input.setVirtualButton('shoot', false);
  }

  /** Actualiza la etiqueta del botón de acción a pie (p. ej. "Subir" o "Robar" cerca de un auto). */
  setActionLabel(label: string): void {
    if (this.footActionBtn.textContent !== label) {
      this.footActionBtn.textContent = label;
    }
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
    this.input.setVirtualButton('run', false);
  };

  private readonly onAimDown = (e: PointerEvent): void => {
    // En un vehículo no se dispara.
    if (this.aimPointerId !== null || this.mode !== 'foot') return;
    e.preventDefault();
    this.aimPointerId = e.pointerId;
    this.aimZone.setPointerCapture(e.pointerId);
    this.aimOrigin = { x: e.clientX, y: e.clientY };
    this.aimDragged = false;
    this.aimBase.style.left = `${e.clientX}px`;
    this.aimBase.style.top = `${e.clientY}px`;
    this.aimBase.classList.add('active');
  };

  private readonly onAimMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.aimPointerId) return;
    e.preventDefault();
    const point = { x: e.clientX, y: e.clientY };
    const k = knobOffset(this.aimOrigin, point, JOYSTICK_RADIUS);
    this.aimKnob.style.transform = `translate(calc(-50% + ${k.x}px), calc(-50% + ${k.y}px))`;
    const dir = joystickVector(this.aimOrigin, point, JOYSTICK_RADIUS, AIM_DEADZONE);
    if (dir.x !== 0 || dir.y !== 0) this.aimDragged = true;
    this.input.setVirtualAim(dir);
  };

  private readonly onAimUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.aimPointerId) return;
    this.aimPointerId = null;
    this.aimBase.classList.remove('active');
    this.aimKnob.style.transform = 'translate(-50%, -50%)';
    this.input.setVirtualAim({ x: 0, y: 0 });
    if (!this.aimDragged && e.type === 'pointerup') this.input.tapShoot(this.aimOrigin);
  };

  private updateStick(e: PointerEvent): void {
    const point = { x: e.clientX, y: e.clientY };
    const k = knobOffset(this.origin, point, JOYSTICK_RADIUS);
    this.knob.style.transform = `translate(calc(-50% + ${k.x}px), calc(-50% + ${k.y}px))`;
    const move = joystickVector(this.origin, point, JOYSTICK_RADIUS);
    this.input.setVirtualMove(move);
    this.input.setVirtualButton('run', Math.hypot(move.x, move.y) >= RUN_THRESHOLD);
  }
}

function el(tag: 'div', className: string): HTMLDivElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
