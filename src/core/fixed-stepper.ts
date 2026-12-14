/**
 * Acumulador de paso fijo: convierte el tiempo variable entre frames en pasos de simulación
 * de duración constante. Devuelve `alpha` (0..1) para interpolar el render entre el estado
 * anterior y el actual. No depende del navegador: se testea con Vitest.
 */
export class FixedStepper {
  private accumulator = 0;

  constructor(
    /** Duración de cada paso de simulación, en segundos. */
    readonly stepSeconds = 1 / 60,
    /** Tope de tiempo por frame, para evitar la "espiral de la muerte" tras una pausa larga. */
    readonly maxFrameSeconds = 0.25,
  ) {
    if (stepSeconds <= 0) throw new Error('stepSeconds debe ser > 0');
  }

  advance(frameSeconds: number, step: (dt: number) => void): number {
    const dt = Math.min(Math.max(frameSeconds, 0), this.maxFrameSeconds);
    this.accumulator += dt;
    // Pequeña tolerancia para que errores de coma flotante no salten un paso.
    const epsilon = 1e-9;
    while (this.accumulator + epsilon >= this.stepSeconds) {
      step(this.stepSeconds);
      this.accumulator -= this.stepSeconds;
    }
    this.accumulator = Math.max(this.accumulator, 0);
    return this.accumulator / this.stepSeconds;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
