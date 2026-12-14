import { FixedStepper } from './fixed-stepper';

export interface GameLoopCallbacks {
  /** Avanza la simulación un paso fijo. */
  update(dt: number): void;
  /** Dibuja el frame; `alpha` interpola entre el paso anterior y el actual. */
  render(alpha: number, frameSeconds: number): void;
}

/** Bucle principal sobre requestAnimationFrame con simulación a paso fijo. */
export class GameLoop {
  private readonly stepper: FixedStepper;
  private lastTime = 0;
  private rafId = 0;
  private running = false;

  constructor(
    private readonly callbacks: GameLoopCallbacks,
    stepSeconds = 1 / 60,
  ) {
    this.stepper = new FixedStepper(stepSeconds);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.stepper.reset();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    const frameSeconds = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const alpha = this.stepper.advance(frameSeconds, (dt) => this.callbacks.update(dt));
    this.callbacks.render(alpha, frameSeconds);
    this.rafId = requestAnimationFrame(this.tick);
  };
}
