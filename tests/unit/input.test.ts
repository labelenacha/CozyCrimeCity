import { describe, expect, it } from 'vitest';
import { AIM } from '../../src/data/weapons';
import { GAMEPAD_BUTTONS, Input, applyDeadzone, keysToMove } from '../../src/core/input';

describe('keysToMove', () => {
  it('sin teclas no hay movimiento', () => {
    expect(keysToMove(new Set())).toEqual({ x: 0, y: 0 });
  });

  it('WASD y flechas mapean a las mismas direcciones', () => {
    expect(keysToMove(new Set(['KeyW']))).toEqual({ x: 0, y: 1 });
    expect(keysToMove(new Set(['ArrowUp']))).toEqual({ x: 0, y: 1 });
    expect(keysToMove(new Set(['KeyA']))).toEqual({ x: -1, y: 0 });
    expect(keysToMove(new Set(['ArrowRight']))).toEqual({ x: 1, y: 0 });
  });

  it('normaliza las diagonales', () => {
    const m = keysToMove(new Set(['KeyW', 'KeyD']));
    expect(Math.hypot(m.x, m.y)).toBeCloseTo(1);
  });

  it('teclas opuestas se cancelan', () => {
    expect(keysToMove(new Set(['KeyA', 'KeyD']))).toEqual({ x: 0, y: 0 });
  });
});

describe('applyDeadzone', () => {
  it('anula valores pequeños del stick', () => {
    expect(applyDeadzone({ x: 0.1, y: 0.05 }, 0.2)).toEqual({ x: 0, y: 0 });
  });

  it('reescala para que el borde de la zona muerta sea 0 y el máximo 1', () => {
    const full = applyDeadzone({ x: 1, y: 0 }, 0.2);
    expect(full.x).toBeCloseTo(1);
    const mid = applyDeadzone({ x: 0, y: 0.6 }, 0.2);
    expect(mid.y).toBeCloseTo(0.5);
  });
});

describe('disparo y puntero (H6)', () => {
  const key = (type: string, code: string) => Object.assign(new Event(type), { code, repeat: false });
  const ptr = (type: string, o: { x?: number; y?: number; pointerType?: string; button?: number } = {}) =>
    Object.assign(new Event(type), { clientX: o.x ?? 0, clientY: o.y ?? 0, pointerType: o.pointerType ?? 'mouse', button: o.button ?? 0 });
  const make = () => {
    const win = new EventTarget();
    const canvas = new EventTarget();
    const input = new Input(win as unknown as Window, canvas as unknown as HTMLElement);
    return { win, canvas, input };
  };
  const now = () => performance.now() / 1000;

  it('K latchea shoot, R reload y Q switchWeapon', () => {
    const { win, input } = make();
    win.dispatchEvent(key('keydown', 'KeyK'));
    win.dispatchEvent(key('keydown', 'KeyR'));
    win.dispatchEvent(key('keydown', 'KeyQ'));
    expect(input.consumePressed('shoot')).toBe(true);
    expect(input.consumePressed('shoot')).toBe(false);
    expect(input.consumePressed('reload')).toBe(true);
    expect(input.consumePressed('switchWeapon')).toBe(true);
  });

  it('el clic izquierdo dispara mientras se mantiene', () => {
    const { canvas, input } = make();
    canvas.dispatchEvent(ptr('pointerdown', { button: 0 }));
    expect(input.consumePressed('shoot')).toBe(true);
    expect(input.isHeld('shoot')).toBe(true);
    canvas.dispatchEvent(ptr('pointerup', { button: 0 }));
    expect(input.isHeld('shoot')).toBe(false);
  });

  it('el puntero del mouse vale hasta 2 s después de moverlo', () => {
    const { canvas, input } = make();
    expect(input.pointer(now())).toBeNull();
    canvas.dispatchEvent(ptr('pointermove', { x: 120, y: 80 }));
    expect(input.pointer(now())).toEqual({ x: 120, y: 80 });
    expect(input.pointer(now() + AIM.mouseMemory + 0.1)).toBeNull();
  });

  it('un toque nunca cuenta como puntero ni como disparo', () => {
    const { canvas, input } = make();
    canvas.dispatchEvent(ptr('pointermove', { x: 10, y: 10, pointerType: 'touch' }));
    canvas.dispatchEvent(ptr('pointerdown', { pointerType: 'touch' }));
    expect(input.pointer(now())).toBeNull();
    expect(input.consumePressed('shoot')).toBe(false);
  });

  it('el stick de apuntar dispara en su dirección y el toque corto, hacia el punto', () => {
    const { canvas, input } = make();
    input.setVirtualAim({ x: -1, y: 0 });
    expect(input.consumePressed('shoot')).toBe(true);
    expect(input.isHeld('shoot')).toBe(true);
    // Sostenido sin mover el dedo no caduca.
    expect(input.aimDirection(now() + AIM.mouseMemory + 1)).toEqual({ x: -1, y: 0 });
    input.setVirtualAim({ x: 0, y: 0 });
    expect(input.isHeld('shoot')).toBe(false);
    expect(input.aimDirection(now() + AIM.mouseMemory + 1)).toBeNull();

    input.tapShoot({ x: 300, y: 40 });
    expect(input.consumePressed('shoot')).toBe(true);
    expect(input.isHeld('shoot')).toBe(false);
    expect(input.aimDirection(now())).toBeNull();
    expect(input.pointer(now())).toEqual({ x: 300, y: 40 });
    expect(input.touchAim).toBe(true);
    canvas.dispatchEvent(ptr('pointermove', { x: 5, y: 5 }));
    expect(input.touchAim).toBe(false);
  });

  it('en el mando RT dispara y correr queda solo en RB', () => {
    expect(GAMEPAD_BUTTONS.shoot).toContain(7);
    expect(GAMEPAD_BUTTONS.run).toEqual([5]);
    expect(GAMEPAD_BUTTONS.switchWeapon).toEqual([14, 15]);
    expect(GAMEPAD_BUTTONS.reload).toEqual([13]);
  });
});
