import type { WeaponId } from '../data/weapons';

/**
 * Motor de audio procedural estilo Hotline Miami (Web Audio API, cero assets externos).
 * - Pulso synthwave a 124 BPM que abre el filtro y suma capas según el multiplicador de combo.
 * - Al morir/pausar, aplica un sweep low-pass hipnótico.
 * - Efectos de sonido sintéticos: disparos, golpes, lanzamiento de arma, ejecución, combo, máscara y reinicio.
 */

const BASS_PATTERN = [
  55, 55, 110, 55, 55, 55, 110, 82.41, // A1
  43.65, 43.65, 87.31, 43.65, 43.65, 43.65, 87.31, 65.41, // F1
  65.41, 65.41, 130.81, 65.41, 65.41, 65.41, 130.81, 98, // C2
  49, 49, 98, 49, 49, 49, 98, 73.42, // G1
];

const LEAD_ARP = [220, 261.63, 329.63, 392, 440, 392, 329.63, 261.63];

export class HotlineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private muted = false;
  private unlocked = false;
  private stepIdx = 0;
  private timerId: number | null = null;
  private intensity = 0;
  private muffled = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Desbloquea el AudioContext en el primer gesto del usuario (política de navegadores). */
  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 650;
      filter.Q.value = 3.2;

      const musicGain = ctx.createGain();
      musicGain.gain.value = 0.24;
      filter.connect(musicGain);
      musicGain.connect(master);

      this.ctx = ctx;
      this.masterGain = master;
      this.musicFilter = filter;
      this.unlocked = true;
      this.startLoop();
    } catch {
      // Headless / entornos sin audio: ignorar silenciosamente.
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  /** Ajusta la intensidad musical según el combo actual (0..1) y si está en estado muffed/muerto. */
  setMusicState(combo: number, muffled: boolean): void {
    this.intensity = Math.min(1, combo / 5);
    this.muffled = muffled;
    if (!this.musicFilter || !this.ctx) return;
    const cutoff = muffled ? 280 : 520 + this.intensity * 1900;
    this.musicFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.12);
  }

  private startLoop(): void {
    if (this.timerId !== null) return;
    // 124 BPM semicorcheas ≈ 121 ms
    this.timerId = window.setInterval(() => this.tickSequencer(), 121);
  }

  dispose(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private tickSequencer(): void {
    if (!this.ctx || !this.musicFilter || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const step = this.stepIdx % 32;
    this.stepIdx++;

    // Bajo synthwave sawtooth
    const bassFreq = BASS_PATTERN[step]!;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(bassFreq, now);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(now);
    osc.stop(now + 0.115);

    // Bombo en pulsos 0, 4, 8, 12...
    if (step % 4 === 0) {
      const kick = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(130, now);
      kick.frequency.exponentialRampToValueAtTime(38, now + 0.09);
      kg.gain.setValueAtTime(this.muffled ? 0.12 : 0.28, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      kick.connect(kg);
      kg.connect(this.musicFilter);
      kick.start(now);
      kick.stop(now + 0.115);
    }

    // Arpegio agudo neón cuando hay combo activo y no está muerto
    if (!this.muffled && this.intensity > 0.15 && step % 2 === 0) {
      const lead = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      lead.type = 'triangle';
      const note = LEAD_ARP[(step / 2) % LEAD_ARP.length]!;
      lead.frequency.setValueAtTime(note * (this.intensity > 0.7 ? 2 : 1), now);
      lg.gain.setValueAtTime(0.06 * this.intensity, now);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      lead.connect(lg);
      lg.connect(this.musicFilter);
      lead.start(now);
      lead.stop(now + 0.095);
    }
  }

  private playNoise(duration: number, filterFreq: number, volume: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(filterFreq, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  playShot(weapon: WeaponId): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (weapon === 'bazooka') {
      this.playNoise(0.32, 260, 0.55);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.28);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.31);
      return;
    }
    // AK-47 seco y contundente; la 9 mm, más corta y aguda.
    const pistol = weapon === 'pistol';
    this.playNoise(pistol ? 0.05 : 0.075, pistol ? 2300 : 1400, pistol ? 0.27 : 0.34);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(pistol ? 330 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(pistol ? 90 : 55, now + 0.06);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playMelee(heavy: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playNoise(0.06, heavy ? 520 : 900, heavy ? 0.32 : 0.2);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 180 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    g.gain.setValueAtTime(heavy ? 0.36 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playThrow(): void {
    this.playNoise(0.11, 1800, 0.18);
  }

  /** Zumbido de la hoja de la katana. */
  playSlash(): void {
    this.playNoise(0.13, 4200, 0.3);
  }

  /** Vidrio roto y llamarada de la molotov. */
  playFire(): void {
    this.playNoise(0.07, 5200, 0.35);
    this.playNoise(0.7, 420, 0.5);
  }

  playExecution(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playNoise(0.14, 650, 0.45);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playCombo(combo: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const scale = [330, 392, 440, 523.25, 587.33, 659.25, 783.99, 880];
    const freq = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))]!;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.setValueAtTime(freq * 1.25, now + 0.045);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playMaskSwitch(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.08);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playDeath(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.35);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playRestart(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.09);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Golpe metálico + estruendo grave para choques de vehículos estilo GTA. */
  playCrash(intensity = 0.7): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const k = Math.max(0.25, Math.min(1, intensity));
    const now = this.ctx.currentTime;
    // Crujido metálico de ruido filtrado.
    this.playNoise(0.14 + k * 0.12, 900 + k * 1400, 0.28 + k * 0.28);
    // Golpe grave de chasis.
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140 + k * 55, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.16 + k * 0.1);
    g.gain.setValueAtTime(0.24 + k * 0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18 + k * 0.12);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2 + k * 0.12);
  }

  /** Estallido grave y expansivo para explosiones de vehículos. */
  playExplosion(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Retumbo largo y grave + chasquido de fuego.
    this.playNoise(0.95, 220, 0.65);
    this.playNoise(0.55, 920, 0.36);

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.8);
    subGain.gain.setValueAtTime(0.62, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.88);

    const crunch = this.ctx.createOscillator();
    const crunchGain = this.ctx.createGain();
    crunch.type = 'sawtooth';
    crunch.frequency.setValueAtTime(86, now);
    crunch.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    crunchGain.gain.setValueAtTime(0.32, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    crunch.connect(crunchGain);
    crunchGain.connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.62);
  }
}
