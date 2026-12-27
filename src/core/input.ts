import { AIM } from '../data/weapons';
import type { Vec2 } from './iso';

/**
 * Capa de input abstracta: el juego solo conoce acciones, no teclas ni botones.
 * Fuentes: teclado, gamepad y controles virtuales (táctiles) que llaman a `setVirtual*`.
 */
export type ButtonAction =
  | 'run'
  | 'jump'
  | 'interact'
  | 'attack'
  | 'accelerate'
  | 'brake'
  | 'shoot'
  | 'reload'
  | 'switchWeapon'
  | 'throwWeapon'
  | 'execute'
  | 'lookAhead'
  | 'mask'
  | 'hotlineMode'
  | 'restart'
  | 'muteAudio';

export interface InputFrame {
  /** Dirección de movimiento en pantalla (x = derecha, y = arriba), magnitud 0..1. */
  move: Vec2;
  run: boolean;
}

/** Teclas por acción, usando `KeyboardEvent.code` (independiente de la distribución del teclado). */
export const KEY_BINDINGS: Record<ButtonAction | 'up' | 'down' | 'left' | 'right', readonly string[]> = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  interact: ['KeyE', 'KeyF'],
  attack: ['KeyJ'],
  accelerate: [],
  brake: [],
  shoot: ['KeyK'],
  reload: ['KeyR'],
  switchWeapon: ['KeyQ'],
  throwWeapon: ['KeyG'],
  execute: ['KeyX'],
  lookAhead: ['KeyC', 'AltLeft', 'AltRight'],
  mask: ['KeyM', 'Tab'],
  hotlineMode: ['KeyH'],
  restart: ['Backspace'],
  muteAudio: ['KeyV'],
};

/** Botones de un gamepad con mapeo "standard" (A, B/Y, X, RB, RT/LT y cruceta). */
export const GAMEPAD_BUTTONS: Record<ButtonAction, readonly number[]> = {
  jump: [0],
  interact: [1, 3],
  attack: [2],
  run: [5],
  accelerate: [7],
  brake: [6],
  shoot: [7],
  reload: [13],
  switchWeapon: [14, 15],
  throwWeapon: [4],
  execute: [3],
  lookAhead: [6],
  mask: [8],
  hotlineMode: [],
  restart: [9],
  muteAudio: [],
};

const STICK_DEADZONE = 0.18;

/** Dirección normalizada a partir de las teclas presionadas. */
export function keysToMove(pressed: ReadonlySet<string>): Vec2 {
  const any = (codes: readonly string[]) => codes.some((c) => pressed.has(c));
  const x = (any(KEY_BINDINGS.right) ? 1 : 0) - (any(KEY_BINDINGS.left) ? 1 : 0);
  const y = (any(KEY_BINDINGS.up) ? 1 : 0) - (any(KEY_BINDINGS.down) ? 1 : 0);
  const len = Math.hypot(x, y);
  return len > 0 ? { x: x / len, y: y / len } : { x: 0, y: 0 };
}

/** Aplica zona muerta radial y reescala para que el borde de la zona muerta sea 0. */
export function applyDeadzone(stick: Vec2, deadzone = STICK_DEADZONE): Vec2 {
  const len = Math.hypot(stick.x, stick.y);
  if (len <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min((len - deadzone) / (1 - deadzone), 1);
  return { x: (stick.x / len) * scaled, y: (stick.y / len) * scaled };
}

export class Input {
  private readonly keys = new Set<string>();
  /** Acciones presionadas desde el último `consume` (para no perder toques entre pasos fijos). */
  private readonly pressedLatch = new Set<ButtonAction>();
  private readonly prevGamepadButtons = new Map<number, boolean>();
  private padHeld = new Set<ButtonAction>();
  /** Estado de los controles táctiles. */
  private virtualMove: Vec2 = { x: 0, y: 0 };
  private readonly virtualHeld = new Set<ButtonAction>();
  /** Dirección del stick de apuntar, en pantalla (x derecha, y arriba), magnitud 0..1. */
  private virtualAim: Vec2 | null = null;
  /** Si lo último que apuntó fue un dedo y no el mouse. */
  touchAim = false;
  /** Clic izquierdo mantenido sobre el canvas. */
  private mouseShoot = false;
  /** Última posición del mouse o toque sobre el canvas (px) y cuándo se apuntó por última vez (s). */
  private mousePos: Vec2 = { x: 0, y: 0 };
  private mouseMovedAt = -Infinity;

  constructor(
    private readonly target: Window = window,
    /** Elemento donde se apunta y se hace clic con el mouse (el canvas). */
    private readonly pointerTarget?: HTMLElement,
  ) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    pointerTarget?.addEventListener('pointermove', this.onPointerMove);
    pointerTarget?.addEventListener('pointerdown', this.onPointerDown);
    pointerTarget?.addEventListener('contextmenu', this.onContextMenu);
    target.addEventListener('pointerup', this.onPointerUp);
    pointerTarget?.addEventListener('pointerup', this.onPointerUp);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
    this.pointerTarget?.removeEventListener('pointermove', this.onPointerMove);
    this.pointerTarget?.removeEventListener('pointerdown', this.onPointerDown);
    this.pointerTarget?.removeEventListener('contextmenu', this.onContextMenu);
    this.target.removeEventListener('pointerup', this.onPointerUp);
    this.pointerTarget?.removeEventListener('pointerup', this.onPointerUp);
  }

  /**
   * Posición del mouse en el canvas (px) si se movió hace poco (`now` en s, reloj de
   * `performance.now()`); si no, `null` y el juego usa el apuntado asistido.
   * También vale para un toque corto de `tapShoot`.
   */
  pointer(now: number): Vec2 | null {
    return now - this.mouseMovedAt <= AIM.mouseMemory ? { ...this.mousePos } : null;
  }

  /** Dirección del stick de apuntar mientras dispara o hasta poco después de soltarlo; si no, `null`. */
  aimDirection(now: number): Vec2 | null {
    return this.virtualHeld.has('shoot') || now - this.mouseMovedAt <= AIM.mouseMemory ? this.virtualAim : null;
  }

  /** Estado continuo (movimiento y botones mantenidos). Llamar una vez por paso de simulación. */
  read(): InputFrame {
    const pad = this.pollGamepad();
    this.padHeld = pad.held;
    const candidates = [keysToMove(this.keys), pad.move, this.virtualMove];
    const move = candidates.reduce((best, m) => (Math.hypot(m.x, m.y) > Math.hypot(best.x, best.y) ? m : best));
    return { move, run: this.isHeld('run') };
  }

  /** Si la acción está mantenida por cualquier fuente. Usar después de `read()` en el mismo paso. */
  isHeld(action: ButtonAction): boolean {
    return (
      this.isKeyHeld(action) ||
      this.padHeld.has(action) ||
      this.virtualHeld.has(action) ||
      (action === 'shoot' && this.mouseShoot)
    );
  }

  /** Joystick virtual: dirección en pantalla (x derecha, y arriba), magnitud 0..1. */
  setVirtualMove(move: Vec2): void {
    this.virtualMove = move;
  }

  /** Stick de apuntar: dispara hacia `dir` mientras no sea cero. */
  setVirtualAim(dir: Vec2): void {
    const active = dir.x !== 0 || dir.y !== 0;
    if (active) {
      this.virtualAim = dir;
      this.touchAim = true;
      this.mouseMovedAt = performance.now() / 1000;
    }
    this.setVirtualButton('shoot', active);
  }

  /** Toque corto: un disparo hacia ese punto de la pantalla (px). */
  tapShoot(point: Vec2): void {
    this.mousePos = point;
    this.mouseMovedAt = performance.now() / 1000;
    this.virtualAim = null;
    this.touchAim = true;
    this.pressedLatch.add('shoot');
  }

  /** Botón virtual presionado o soltado. */
  setVirtualButton(action: ButtonAction, down: boolean): void {
    if (down && !this.virtualHeld.has(action)) this.pressedLatch.add(action);
    if (down) this.virtualHeld.add(action);
    else this.virtualHeld.delete(action);
  }

  /** Devuelve si la acción fue presionada desde la última consulta y la limpia. */
  consumePressed(action: ButtonAction): boolean {
    const was = this.pressedLatch.has(action);
    this.pressedLatch.delete(action);
    return was;
  }

  private isKeyHeld(action: ButtonAction): boolean {
    return KEY_BINDINGS[action].some((c) => this.keys.has(c));
  }

  /** Descarta toques acumulados (útil al salir de la pantalla de inicio). */
  clearLatches(): void {
    this.pressedLatch.clear();
    this.mouseShoot = false;
  }

  private pollGamepad(): { move: Vec2; held: Set<ButtonAction> } {
    const held = new Set<ButtonAction>();
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p?.connected);
    if (!pad) return { move: { x: 0, y: 0 }, held };

    // En el gamepad, el eje Y es positivo hacia abajo.
    const move = applyDeadzone({ x: pad.axes[0] ?? 0, y: -(pad.axes[1] ?? 0) });
    for (const [action, indices] of Object.entries(GAMEPAD_BUTTONS) as [ButtonAction, readonly number[]][]) {
      for (const i of indices) {
        const down = pad.buttons[i]?.pressed ?? false;
        if (down) held.add(action);
        if (down && !this.prevGamepadButtons.get(i)) this.pressedLatch.add(action);
        this.prevGamepadButtons.set(i, down);
      }
    }
    return { move, held };
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // En la pantalla de inicio las teclas son para escribir el nombre y elegir botones.
    if ((e.target as Element | null)?.closest?.('.start-screen')) return;
    const isBound = Object.values(KEY_BINDINGS).some((codes) => codes.includes(e.code));
    if (isBound) e.preventDefault();
    if (!e.repeat) {
      for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
        if (codes.includes(e.code) && action !== 'up' && action !== 'down' && action !== 'left' && action !== 'right') {
          this.pressedLatch.add(action as ButtonAction);
        }
      }
    }
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onPointerMove = (e: Event): void => {
    const p = e as PointerEvent;
    if (p.pointerType !== 'mouse') return;
    const rect = typeof this.pointerTarget?.getBoundingClientRect === 'function' ? this.pointerTarget.getBoundingClientRect() : null;
    this.mousePos = { x: p.clientX - (rect?.left ?? 0), y: p.clientY - (rect?.top ?? 0) };
    this.mouseMovedAt = performance.now() / 1000;
    this.virtualAim = null;
    this.touchAim = false;
  };

  private readonly onPointerDown = (e: Event): void => {
    const p = e as PointerEvent;
    if (p.pointerType !== 'mouse') return;
    this.onPointerMove(e);
    if (p.button === 0) {
      if (!this.mouseShoot) this.pressedLatch.add('shoot');
      this.mouseShoot = true;
    } else if (p.button === 2) {
      this.pressedLatch.add('throwWeapon');
    }
  };

  private readonly onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onPointerUp = (e: Event): void => {
    if ((e as PointerEvent).button === 0) this.mouseShoot = false;
  };

  private readonly onBlur = (): void => {
    this.mouseShoot = false;
    this.keys.clear();
    this.pressedLatch.clear();
    this.virtualHeld.clear();
    this.virtualMove = { x: 0, y: 0 };
  };
}
