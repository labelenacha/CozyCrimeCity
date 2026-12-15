import * as THREE from 'three';
import { PALETTE } from './palette';

/** Onomatopeyas disponibles y su color de relleno (pastel, con borde marrón). */
const WORDS = {
  poc: { text: '¡poc!', fill: '#ffe29a' },
  bonk: { text: '¡bonk!', fill: '#f2b5a7' },
  bump: { text: '¡bump!', fill: '#a9d6e5' },
  puff: { text: '¡puff!', fill: '#fff6ea' },
  ay: { text: '¡ay!', fill: '#d9c8f0' },
  plop: { text: '¡plop!', fill: '#cdeaf3' },
  paf: { text: '¡paf!', fill: '#f9d3e0' },
  click: { text: '¡clic!', fill: '#ece0cc' },
  alto: { text: '¡alto!', fill: '#bcd0f2' },
} as const;
export type EffectWord = keyof typeof WORDS;

const OUTLINE = '#6b4a3a';
const FONT = "800 72px ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', system-ui, sans-serif";

type Kind = 'word' | 'star' | 'dust' | 'puff' | 'confetti';

/** Colores pastel del confeti. */
const CONFETTI_COLORS = ['#f2b5a7', '#a9d6e5', '#f7d58b', '#a8e0b8', '#d9c8f0', '#f9d3e0'];

interface Particle {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  kind: Kind;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  size: number;
}

/**
 * Efectos cozy de las travesuras (H5): onomatopeyas que suben y se desvanecen, estrellitas,
 * nubecitas de polvo y el *puff* de los que desaparecen. Todo sale de un pool fijo de sprites:
 * no se crean objetos por golpe y lo que no está activo no se dibuja.
 */
export class CozyEffects {
  readonly root = new THREE.Group();
  private readonly pool: Particle[] = [];
  private readonly words = new Map<EffectWord, THREE.Texture>();
  private readonly starTex: THREE.Texture;
  private readonly cloudTex: THREE.Texture;
  private readonly paperTex: THREE.Texture;
  private readonly bubbleTex: THREE.Texture;

  constructor(capacity = 80) {
    this.root.name = 'cozy_effects';
    this.starTex = canvasTexture(64, 64, drawStar);
    this.cloudTex = canvasTexture(64, 64, drawCloud);
    this.paperTex = canvasTexture(32, 32, drawPaper);
    this.bubbleTex = canvasTexture(64, 64, drawBubble);
    for (let i = 0; i < capacity; i++) {
      const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 10;
      this.root.add(sprite);
      this.pool.push({ sprite, material, kind: 'star', age: 0, life: 0, vx: 0, vy: 0, vz: 0, spin: 0, size: 1 });
    }
  }

  /** Efectos activos (para pruebas y el panel de depuración). */
  get active(): number {
    return this.pool.reduce((n, p) => n + (p.sprite.visible ? 1 : 0), 0);
  }

  /** Onomatopeya que salta sobre el punto (x, y, z). */
  word(w: EffectWord, x: number, y: number, z: number): void {
    const p = this.take('word');
    if (!p) return;
    p.material.map = this.wordTexture(w);
    p.material.depthTest = false; // siempre legible, aunque quede detrás de un techo
    this.launch(p, x + (Math.random() - 0.5) * 0.3, y, z, 0, 1.1, 0, 0.8, 1.3);
  }

  /** Estrellitas que saltan en abanico. */
  stars(x: number, y: number, z: number, n = 5): void {
    for (let i = 0; i < n; i++) {
      const p = this.take('star');
      if (!p) return;
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      p.material.map = this.starTex;
      p.material.depthTest = true;
      this.launch(p, x, y, z, Math.cos(a) * 1.8, 2.2 + Math.random(), Math.sin(a) * 1.8, 0.6, 0.28);
      p.spin = (Math.random() - 0.5) * 12;
    }
  }

  /** Nubecitas de polvo a ras del suelo. */
  dust(x: number, y: number, z: number): void {
    for (let i = 0; i < 5; i++) {
      const p = this.take('dust');
      if (!p) return;
      const a = (i / 5) * Math.PI * 2;
      p.material.map = this.cloudTex;
      p.material.color.set(PALETTE.path);
      p.material.depthTest = true;
      this.launch(p, x, y + 0.1, z, Math.cos(a) * 1.2, 0.4, Math.sin(a) * 1.2, 0.5, 0.35);
    }
  }

  /** *Puff* de nube rosada: el peatón desaparece adentro. */
  puff(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const p = this.take('puff');
      if (!p) return;
      const a = (i / 8) * Math.PI * 2;
      p.material.map = this.cloudTex;
      p.material.color.set(i % 2 ? '#fff6ea' : '#f7d9e3');
      p.material.depthTest = true;
      this.launch(p, x, y + 0.4, z, Math.cos(a) * 1.4, 0.6 + Math.random() * 0.6, Math.sin(a) * 1.4, 0.55, 0.55);
    }
    this.word('puff', x, y + 1.1, z);
  }

  /** Burbuja que revienta: gotitas celestes en anillo y un "¡plop!". */
  bubblePop(x: number, y: number, z: number, word = true): void {
    for (let i = 0; i < 6; i++) {
      const p = this.take('dust');
      if (!p) return;
      const a = (i / 6) * Math.PI * 2;
      p.material.map = this.bubbleTex;
      p.material.depthTest = true;
      this.launch(p, x, y, z, Math.cos(a) * 1.6, 0.8, Math.sin(a) * 1.6, 0.35, 0.22);
    }
    if (word) this.word('plop', x, y + 0.5, z);
  }

  /** Estallido de confeti de colores con un "¡paf!". */
  confetti(x: number, y: number, z: number, n = 20): void {
    for (let i = 0; i < n; i++) {
      const p = this.take('confetti');
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const r = 1.5 + Math.random() * 2.5;
      p.material.map = this.paperTex;
      p.material.color.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]!);
      p.material.depthTest = true;
      this.launch(p, x, y, z, Math.cos(a) * r, 3 + Math.random() * 2.5, Math.sin(a) * r, 1.1, 0.22);
      p.spin = (Math.random() - 0.5) * 16;
    }
    this.word('paf', x, y + 0.9, z);
  }

  /** Nubecitas grises de enojo que suben (conductor asustado). */
  anger(x: number, y: number, z: number): void {
    for (let i = 0; i < 3; i++) {
      const p = this.take('puff');
      if (!p) return;
      p.material.map = this.cloudTex;
      p.material.color.set('#b9b2ae');
      p.material.depthTest = true;
      this.launch(p, x + (i - 1) * 0.3, y, z, (i - 1) * 0.4, 1.2, 0, 0.7, 0.35);
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.sprite.visible) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.sprite.visible = false;
        continue;
      }
      const s = p.sprite;
      s.position.x += p.vx * dt;
      s.position.y += p.vy * dt;
      s.position.z += p.vz * dt;
      let scale = p.size;
      switch (p.kind) {
        case 'word':
          // Pop: crece rápido, se asienta y sube frenando.
          scale *= t < 0.15 ? 0.5 + (t / 0.15) * 0.65 : 1.15 - Math.min(0.15, (t - 0.15) * 0.6);
          p.vy *= Math.exp(-3 * dt);
          p.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
          s.scale.set(scale, scale * 0.5, 1);
          continue;
        case 'confetti':
          // Cae despacito, frenado por el aire, girando.
          p.vx *= Math.exp(-2.5 * dt);
          p.vz *= Math.exp(-2.5 * dt);
          p.vy = Math.max(-1.2, p.vy - 9 * dt);
          p.material.rotation += p.spin * dt;
          p.material.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
          break;
        case 'star':
          p.vy -= 9 * dt;
          p.material.rotation += p.spin * dt;
          p.material.opacity = 1 - t * t;
          break;
        case 'dust':
        case 'puff':
          p.vx *= Math.exp(-4 * dt);
          p.vz *= Math.exp(-4 * dt);
          p.vy *= Math.exp(-3 * dt);
          scale *= 0.6 + t * 0.9;
          p.material.opacity = (1 - t) * 0.9;
          break;
      }
      s.scale.set(scale, scale, 1);
    }
  }

  private take(kind: Kind): Particle | null {
    // Un pool lleno recicla el efecto más viejo: siempre se ve el golpe más reciente.
    let pick: Particle | null = null;
    for (const p of this.pool) {
      if (!p.sprite.visible) {
        pick = p;
        break;
      }
      if (!pick || p.age / p.life > pick.age / pick.life) pick = p;
    }
    if (!pick) return null;
    pick.kind = kind;
    pick.material.color.set('#ffffff');
    pick.material.rotation = 0;
    pick.material.opacity = 1;
    pick.spin = 0;
    return pick;
  }

  private launch(p: Particle, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    p.sprite.position.set(x, y, z);
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.sprite.scale.set(size, p.kind === 'word' ? size * 0.5 : size, 1);
    p.material.needsUpdate = true;
    p.sprite.visible = true;
  }

  private wordTexture(w: EffectWord): THREE.Texture {
    let tex = this.words.get(w);
    if (!tex) {
      const { text, fill } = WORDS[w];
      tex = canvasTexture(256, 128, (ctx) => {
        ctx.font = FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 14;
        ctx.strokeStyle = OUTLINE;
        ctx.strokeText(text, 128, 66);
        ctx.fillStyle = fill;
        ctx.fillText(text, 128, 66);
      });
      this.words.set(w, tex);
    }
    return tex;
  }
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Estrellita amarilla redondeada con borde marrón. */
function drawStar(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12 : 27;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.fillStyle = PALETTE.lampLight;
  ctx.fill();
}

/** Nubecita blanca suave (se tiñe con el color del material). */
function drawCloud(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
}

/** Papelito de confeti (se tiñe con el color del material). */
function drawPaper(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(6, 10, 20, 12, 3);
  ctx.fill();
}

/** Gotita de burbuja: aro celeste con brillo. */
function drawBubble(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(169, 214, 229, 0.95)';
  ctx.fillStyle = 'rgba(234, 247, 252, 0.45)';
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(24, 23, 6, 0, Math.PI * 2);
  ctx.fill();
}
