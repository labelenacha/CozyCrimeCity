import { MASKS, type MaskId } from '../data/masks';
import type { FlashKind } from '../systems/juice';
import type { RunState } from '../systems/run-state';
import { computeRank, type ScoreState } from '../systems/score';

export interface HotlineHudCallbacks {
  onCycleMask(): void;
  onToggleHotlineMode(): void;
  onToggleMute(): void;
  onInstantRestart(): void;
}

/**
 * HUD estilo Hotline Miami fusionado con la estética cozy-sticker de CozyCrimeCity:
 * - Puntuación, Rango en vivo (F..S), Combo con barra de tiempo y feed de bonos de estilo.
 * - Selector de Máscara de animal, interruptor de Modo Letal (1-Hit) y botón de Audio Synthwave.
 * - Aviso contextual de Ejecución en el suelo cuando hay un NPC derribado al alcance.
 * - Destello de pantalla (hit/kill/combo/death) y Tarjeta de Rango con Reinicio Instantáneo [R].
 */
export class HotlineHud {
  private readonly root: HTMLDivElement;
  private readonly scoreEl: HTMLSpanElement;
  private readonly rankEl: HTMLSpanElement;
  private readonly comboWrap: HTMLDivElement;
  private readonly comboTextEl: HTMLSpanElement;
  private readonly comboFillEl: HTMLDivElement;
  private readonly feedEl: HTMLDivElement;
  private readonly maskBtn: HTMLButtonElement;
  private readonly modeBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly execPrompt: HTMLDivElement;
  private readonly flashEl: HTMLDivElement;
  private readonly deathOverlay: HTMLDivElement;
  private readonly deathReasonEl: HTMLDivElement;
  private readonly deathRankEl: HTMLDivElement;
  private readonly deathStatsEl: HTMLDivElement;
  private lastFeedKey = '';
  private lastMask: MaskId | null = null;
  private lastMode: boolean | null = null;
  private lastMuted: boolean | null = null;
  private lastDead = false;

  constructor(callbacks: HotlineHudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hotline-hud';

    // Panel superior izquierdo: Puntos + Rango + Combo + Controles rápidos
    const topCard = document.createElement('div');
    topCard.className = 'hl-panel';

    const scoreRow = document.createElement('div');
    scoreRow.className = 'hl-score-row';
    this.rankEl = document.createElement('span');
    this.rankEl.className = 'hl-rank';
    this.rankEl.textContent = 'F';
    this.scoreEl = document.createElement('span');
    this.scoreEl.className = 'hl-score';
    this.scoreEl.textContent = '0 PTS';
    scoreRow.append(this.rankEl, this.scoreEl);

    this.comboWrap = document.createElement('div');
    this.comboWrap.className = 'hl-combo hidden';
    this.comboTextEl = document.createElement('span');
    this.comboTextEl.className = 'hl-combo-text';
    const bar = document.createElement('div');
    bar.className = 'hl-combo-bar';
    this.comboFillEl = document.createElement('div');
    this.comboFillEl.className = 'hl-combo-fill';
    bar.append(this.comboFillEl);
    this.comboWrap.append(this.comboTextEl, bar);

    const pills = document.createElement('div');
    pills.className = 'hl-pills';

    this.maskBtn = document.createElement('button');
    this.maskBtn.type = 'button';
    this.maskBtn.className = 'hl-pill hl-mask-pill';
    this.maskBtn.title = 'Cambiar máscara de animal (M / Tab)';
    this.maskBtn.addEventListener('click', () => callbacks.onCycleMask());

    this.modeBtn = document.createElement('button');
    this.modeBtn.type = 'button';
    this.modeBtn.className = 'hl-pill hl-mode-pill';
    this.modeBtn.title = 'Alternar Modo Hotline 1-Hit Letal (H)';
    this.modeBtn.addEventListener('click', () => callbacks.onToggleHotlineMode());

    this.audioBtn = document.createElement('button');
    this.audioBtn.type = 'button';
    this.audioBtn.className = 'hl-pill hl-audio-pill';
    this.audioBtn.title = 'Silenciar/Activar Synthwave y SFX (V)';
    this.audioBtn.addEventListener('click', () => callbacks.onToggleMute());

    pills.append(this.maskBtn, this.modeBtn, this.audioBtn);

    this.feedEl = document.createElement('div');
    this.feedEl.className = 'hl-feed';

    topCard.append(scoreRow, this.comboWrap, pills, this.feedEl);
    this.root.append(topCard);

    // Aviso contextual de ejecución en el suelo
    this.execPrompt = document.createElement('div');
    this.execPrompt.className = 'hl-exec-prompt hidden';
    this.execPrompt.textContent = '⚡ [X / J] EJECUTAR (+800)';
    this.root.append(this.execPrompt);

    // Viñeta de destello (screen flash)
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'hl-flash';
    document.body.append(this.flashEl);

    // Pantalla de muerte instantánea y tarjeta de rango (Modo Hotline)
    this.deathOverlay = document.createElement('div');
    this.deathOverlay.className = 'hl-death-overlay hidden';
    const card = document.createElement('div');
    card.className = 'hl-death-card';
    const title = document.createElement('div');
    title.className = 'hl-death-title';
    title.textContent = '¡CAÍSTE!';
    this.deathReasonEl = document.createElement('div');
    this.deathReasonEl.className = 'hl-death-reason';
    this.deathRankEl = document.createElement('div');
    this.deathRankEl.className = 'hl-death-rank';
    this.deathStatsEl = document.createElement('div');
    this.deathStatsEl.className = 'hl-death-stats';
    const restartBtn = document.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'hl-restart-btn';
    restartBtn.textContent = 'PRESIONA [R] PARA REINICIAR AL INSTANTE';
    restartBtn.addEventListener('click', () => callbacks.onInstantRestart());
    card.append(title, this.deathReasonEl, this.deathRankEl, this.deathStatsEl, restartBtn);
    this.deathOverlay.append(card);

    document.body.append(this.root, this.deathOverlay);
  }

  update(params: {
    score: ScoreState;
    mask: MaskId;
    run: RunState;
    muted: boolean;
    canExecute: boolean;
    flash: number;
    flashKind: FlashKind;
  }): void {
    const { score, mask, run, muted, canExecute, flash, flashKind } = params;
    const rank = computeRank(score.score);
    this.scoreEl.textContent = `${score.score.toLocaleString('es-ES')} PTS`;
    this.rankEl.textContent = rank;
    this.rankEl.dataset.rank = rank;

    // Combo
    if (score.combo > 0) {
      this.comboWrap.classList.remove('hidden');
      this.comboTextEl.textContent = `×${score.combo} COMBO`;
      const pct = Math.max(0, Math.min(1, score.comboTimer / Math.max(0.01, score.comboWindow)));
      this.comboFillEl.style.transform = `scaleX(${pct.toFixed(3)})`;
    } else {
      this.comboWrap.classList.add('hidden');
    }

    // Feed de bonos de estilo
    const feedKey = score.popups.map((p) => p.id).join(',');
    if (feedKey !== this.lastFeedKey) {
      this.lastFeedKey = feedKey;
      this.feedEl.replaceChildren(
        ...score.popups.slice(-3).map((p) => {
          const row = document.createElement('div');
          row.className = 'hl-feed-item';
          row.textContent = `+${p.points} ${p.label}`;
          return row;
        }),
      );
    }

    // Máscara
    if (mask !== this.lastMask) {
      this.lastMask = mask;
      const m = MASKS[mask];
      this.maskBtn.textContent = `${m.emoji} ${m.name} [M]`;
      this.maskBtn.title = `${m.name} (${m.animal}): ${m.tagline}`;
      this.maskBtn.style.setProperty('--mask-bg', m.color);
      this.maskBtn.style.setProperty('--mask-accent', m.accent);
    }

    // Modo Hotline
    if (run.hotlineMode !== this.lastMode) {
      this.lastMode = run.hotlineMode;
      this.modeBtn.textContent = run.hotlineMode ? '💀 LETAL 1-HIT [H]' : '🐾 Cozy [H]';
      this.modeBtn.classList.toggle('active', run.hotlineMode);
    }

    // Audio
    if (muted !== this.lastMuted) {
      this.lastMuted = muted;
      this.audioBtn.textContent = muted ? '🔇 [V]' : '🎵 [V]';
      this.audioBtn.classList.toggle('muted', muted);
    }

    // Aviso de ejecución
    this.execPrompt.classList.toggle('hidden', !canExecute || run.phase === 'dead');

    // Screen flash (suave para cuidar la vista)
    if (flash > 0.01 && flashKind !== 'none') {
      this.flashEl.style.opacity = String(Math.min(0.38, flash * 0.34));
      this.flashEl.dataset.kind = flashKind;
    } else {
      this.flashEl.style.opacity = '0';
    }

    // Pantalla de muerte instantánea + Tarjeta de rango
    const dead = run.phase === 'dead';
    if (dead !== this.lastDead) {
      this.lastDead = dead;
      this.deathOverlay.classList.toggle('hidden', !dead);
      if (dead) {
        this.deathReasonEl.textContent = run.deathReason;
        this.deathRankEl.textContent = `RANGO ${rank}`;
        this.deathStatsEl.textContent =
          `Puntos: ${score.score.toLocaleString('es-ES')} · Máx. Combo: ×${score.maxCombo} · Ejecuciones: ${score.executions} · Flexibilidad: ${score.flexibilityCount} · Audacia: ${score.boldnessCount}`;
      }
    }
  }
}
