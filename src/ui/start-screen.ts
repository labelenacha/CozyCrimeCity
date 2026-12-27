import * as THREE from 'three';
import { CHARACTERS, ONLINE } from '../data/online';
import type { WeaponId } from '../data/weapons';
import { blobTexture } from '../render/blob-shadow';
import { CatModel } from '../render/cat-model';
import { toonMaterial } from '../render/materials';
import { PALETTE } from '../render/palette';
import { MAX_PIXEL_RATIO } from '../render/stage';

export interface StartScreenOptions {
  /** Base URL de Vite (`import.meta.env.BASE_URL`). */
  readonly baseUrl: string;
  /** Modelos 3D de armas ya cargados para clonarlos sin descargas extra. */
  readonly weaponModels: Record<WeaponId, THREE.Group>;
  /** True en dispositivos táctiles para ajustar la pista de controles. */
  readonly coarse: boolean;
  /** Entra al servidor; si falla, el mensaje del error se muestra en el formulario. */
  readonly onJoin: (name: string, character: string) => Promise<void>;
  /** Callback al entrar al juego, solo o en línea. */
  readonly onPlay: () => void;
}

interface CastMemberDef {
  readonly id: 'pig' | 'cat' | 'penguin';
  readonly modelPath: string;
  readonly height: number;
  readonly weapon: WeaponId;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly phaseOffset: number;
}

/**
 * Formación del trío protagonista bajo las letras del título:
 * Cerdito (izquierda, bazuca), Gato (centro protagonista, pistola) y Pingüino policía (derecha, pistola).
 */
const CAST: readonly CastMemberDef[] = [
  {
    id: 'pig',
    modelPath: 'models/characters/pig.glb',
    height: 1.06,
    weapon: 'bazooka',
    x: -0.96,
    z: -0.14,
    yaw: 0.58,
    phaseOffset: 0.9,
  },
  {
    id: 'cat',
    modelPath: 'models/characters/cat.glb',
    height: 1.16,
    weapon: 'pistol',
    x: 0,
    z: 0.16,
    yaw: -0.52,
    phaseOffset: 0,
  },
  {
    id: 'penguin',
    modelPath: 'models/characters/penguin.glb',
    height: 1.08,
    weapon: 'pistol',
    x: 0.96,
    z: -0.14,
    yaw: -0.62,
    phaseOffset: 1.7,
  },
];

interface LoadedMember {
  readonly def: CastMemberDef;
  readonly model: CatModel;
  readonly anchor: THREE.Group;
}

/**
 * Pantalla de inicio de CozyCrimeCity con el título arriba y el trío 3D armado
 * (gato, cerdito y pingüino policía) posando en vivo justo debajo de las letras.
 */
export class StartScreen {
  readonly el: HTMLDivElement;
  readonly ready: Promise<void>;

  private readonly playBtn: HTMLButtonElement;
  private readonly stageEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly onPlay: () => void;
  private readonly onJoin: StartScreenOptions['onJoin'];
  private readonly form: HTMLFormElement;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private diorama: THREE.Group | null = null;
  private members: LoadedMember[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;
  private lastTime = 0;
  private pointerX = 0;
  private pointerY = 0;
  private dismissed = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;

  constructor(opts: StartScreenOptions) {
    this.onPlay = opts.onPlay;
    this.onJoin = opts.onJoin;

    this.el = document.createElement('div');
    this.el.id = 'start-screen';
    this.el.className = 'start-screen';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'CozyCrimeCity — Pantalla de inicio');

    const controlsHint = opts.coarse
      ? 'Izquierda: mover (a fondo, corre) · Derecha: toca o arrastra para disparar · Botones: saltar y autos'
      : 'WASD: mover · Clic / K: disparar · Q: cambiar arma · E/F: autos · Espacio: saltar';

    this.el.innerHTML = `
      <div class="start-backdrop" aria-hidden="true"></div>
      <div class="start-content">
        <header class="start-header">
          <h1 class="start-title" aria-label="CozyCrimeCity">
            <span class="start-word start-word-cozy">Cozy</span><span class="start-word start-word-crime">Crime</span><span class="start-word start-word-city">City</span>
          </h1>
        </header>
        <div class="start-stage">
          <canvas class="start-stage-canvas" aria-label="El gato, el cerdito y el pingüino policía armados"></canvas>
        </div>
        <div class="start-actions">
          <div class="start-modes">
            <button type="button" id="start-play-btn" class="start-play-btn">
              <span class="start-play-icon" aria-hidden="true">▶</span>
              <span>Un jugador</span>
            </button>
            <button type="button" id="start-online-btn" class="start-play-btn start-online-btn">Multijugador</button>
          </div>
          <form class="start-join" hidden>
            <label class="start-field">Tu nombre
              <input name="name" type="text" required maxlength="${ONLINE.nameMax}" autocomplete="nickname" spellcheck="false" />
            </label>
            <fieldset class="start-characters">
              <legend>Personaje</legend>
              ${CHARACTERS.map((c, i) => `<label><input type="radio" name="character" value="${c.id}" ${i === 0 ? 'checked' : ''} /><span>${c.emoji} ${c.name}</span></label>`).join('')}
            </fieldset>
            <div class="start-modes">
              <button type="button" class="start-back-btn">Volver</button>
              <button type="submit" class="start-play-btn">Entrar</button>
            </div>
          </form>
          <p class="start-status" role="status"></p>
          <p class="start-controls-hint">${controlsHint}</p>
        </div>
      </div>
    `;

    document.body.appendChild(this.el);

    this.playBtn = this.el.querySelector('#start-play-btn') as HTMLButtonElement;
    this.stageEl = this.el.querySelector('.start-stage') as HTMLDivElement;
    this.canvas = this.el.querySelector('.start-stage-canvas') as HTMLCanvasElement;

    this.form = this.el.querySelector('.start-join') as HTMLFormElement;
    this.playBtn.addEventListener('click', () => this.dismiss());
    this.setupJoin();

    this.onKeyDownBound = (e: KeyboardEvent) => {
      // Con un botón o campo enfocado, Enter y Espacio son suyos.
      if (this.dismissed || !this.form.hidden || (e.target as Element | null)?.closest?.('button, input')) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.dismiss();
      }
    };
    window.addEventListener('keydown', this.onKeyDownBound);

    this.onPointerMoveBound = (e: PointerEvent) => {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      this.pointerX = (e.clientX / w) * 2 - 1;
      this.pointerY = (e.clientY / h) * 2 - 1;
    };
    window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });

    this.initScene();
    this.ready = this.loadCast(opts.baseUrl, opts.weaponModels).then(() => {
      if (!this.dismissed) this.startLoop();
    });
  }

  /** Formulario del multijugador: nombre, personaje y estado de la conexión. */
  private setupJoin(): void {
    const modes = this.el.querySelector('.start-actions > .start-modes') as HTMLElement;
    const status = this.el.querySelector('.start-status') as HTMLElement;
    const hint = this.el.querySelector('.start-controls-hint') as HTMLElement;
    const name = this.form.elements.namedItem('name') as HTMLInputElement;
    const submit = this.form.querySelector('[type=submit]') as HTMLButtonElement;
    const show = (open: boolean): void => {
      this.form.hidden = !open;
      modes.hidden = hint.hidden = open;
      this.el.classList.toggle('joining', open);
      status.textContent = '';
      (open ? name : modes.querySelector<HTMLElement>('#start-online-btn')!).focus();
    };
    name.value = localStorage.getItem('ccc-name') ?? '';
    status.textContent = sessionStorage.getItem('ccc-notice') ?? '';
    sessionStorage.removeItem('ccc-notice');
    this.el.querySelector('#start-online-btn')!.addEventListener('click', () => show(true));
    this.form.querySelector('.start-back-btn')!.addEventListener('click', () => show(false));
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      status.textContent = 'Conectando…';
      localStorage.setItem('ccc-name', name.value.trim());
      const character = String(new FormData(this.form).get('character'));
      this.onJoin(name.value, character)
        .then(() => this.dismiss())
        .catch((err: unknown) => (status.textContent = err instanceof Error ? err.message : String(err)))
        .finally(() => (submit.disabled = false));
    });
  }

  get isOpen(): boolean {
    return !this.dismissed;
  }

  /** Cierra la pantalla de inicio con transición suave y libera el contexto WebGL auxiliar. */
  dismiss(): void {
    if (this.dismissed) return;
    this.dismissed = true;

    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.el.classList.add('leaving');
    this.onPlay();

    window.setTimeout(() => {
      this.disposeScene();
      this.el.remove();
    }, 340);
  }

  private initScene(): void {
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.warn(`StartScreen: no se pudo iniciar el escenario 3D (${String(err)}).`);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;

    // Iluminación cálida pastel alineada con `src/render/stage.ts`.
    scene.add(new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.8));

    const sun = new THREE.DirectionalLight(PALETTE.sun, 2.25);
    sun.position.set(-4, 7, 5);
    scene.add(sun);

    const rim = new THREE.DirectionalLight('#ffe4d4', 0.65);
    rim.position.set(4, 3, -4);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 30);
    this.camera = camera;

    const diorama = new THREE.Group();
    this.diorama = diorama;
    scene.add(diorama);

    // Peana tipo maqueta pastel ovalada bajo el trío.
    const pedestal = new THREE.Group();
    const topGeo = new THREE.CylinderGeometry(1.52, 1.56, 0.08, 36);
    topGeo.scale(1.18, 1, 0.68);
    const topMesh = new THREE.Mesh(topGeo, toonMaterial(PALETTE.grass));
    topMesh.position.y = -0.04;

    const rimGeo = new THREE.CylinderGeometry(1.58, 1.62, 0.09, 36);
    rimGeo.scale(1.18, 1, 0.68);
    const rimMesh = new THREE.Mesh(rimGeo, toonMaterial(PALETTE.sidewalk));
    rimMesh.position.y = -0.1;

    const baseGeo = new THREE.CylinderGeometry(1.56, 1.44, 0.12, 36);
    baseGeo.scale(1.18, 1, 0.68);
    const baseMesh = new THREE.Mesh(baseGeo, toonMaterial('#d6b89c'));
    baseMesh.position.y = -0.19;

    pedestal.add(topMesh, rimMesh, baseMesh);
    diorama.add(pedestal);

    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.stageEl);
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const width = Math.max(this.stageEl.clientWidth, 1);
    const height = Math.max(this.stageEl.clientHeight, 1);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;

    // Ajusta distancia de cámara para que los 3 personajes y sus armas siempre entren enteros.
    const baseDist = 3.9;
    const dist = aspect < 1.45 ? baseDist * (1.45 / Math.max(aspect, 0.65)) : baseDist;
    this.camera.position.set(0, 0.92, dist);
    this.camera.lookAt(0, 0.48, 0);
    this.camera.updateProjectionMatrix();
  }

  private async loadCast(baseUrl: string, weaponModels: Record<WeaponId, THREE.Group>): Promise<void> {
    if (!this.diorama) return;
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

    const shadowMat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });

    const loaded = await Promise.all(
      CAST.map(async (def): Promise<LoadedMember | null> => {
        try {
          const model = await CatModel.load(base + def.modelPath, def.height);
          const weapon = weaponModels[def.weapon]?.clone(true);
          if (weapon) {
            model.hold(weapon, def.weapon);
          }

          // Adelanta el blend de la pose de arma para que arranquen ya empuñándolas en el cuadro 1.
          for (let i = 0; i < 6; i++) {
            model.animate('idle', 0, 0.1 + (i === 0 ? def.phaseOffset : 0), 1, 2);
          }

          const anchor = new THREE.Group();
          anchor.position.set(def.x, 0, def.z);
          anchor.rotation.y = def.yaw;
          anchor.add(model.root);

          const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.76), shadowMat);
          shadow.rotation.x = -Math.PI / 2;
          shadow.position.set(def.x, 0.008, def.z);
          this.diorama?.add(shadow);
          this.diorama?.add(anchor);

          return { def, model, anchor };
        } catch (err) {
          console.warn(`StartScreen: no se pudo cargar ${def.id} (${String(err)}).`);
          return null;
        }
      }),
    );

    this.members = loaded.filter((m): m is LoadedMember => m !== null);
    this.renderFrame(0);
  }

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (this.dismissed) return;
      const dt = Math.min(Math.max((now - this.lastTime) / 1000, 0), 0.05);
      this.lastTime = now;
      this.renderFrame(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderFrame(dt: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.diorama) return;

    const t = performance.now() * 0.001;
    for (const m of this.members) {
      if (dt > 0) m.model.animate('idle', 0, dt, 1, 2);
      // Pequeño vaivén de actitud para que el trío se sienta vivo.
      m.anchor.rotation.y = m.def.yaw + Math.sin(t * 1.15 + m.def.phaseOffset) * 0.055;
    }

    // Parallax suave siguiendo el cursor sobre el diorama.
    const targetYaw = this.pointerX * 0.09;
    const targetPitch = this.pointerY * 0.03;
    const lerp = dt > 0 ? Math.min(1, dt * 6) : 1;
    this.diorama.rotation.y += (targetYaw - this.diorama.rotation.y) * lerp;
    this.diorama.rotation.x += (targetPitch - this.diorama.rotation.x) * lerp;

    this.renderer.render(this.scene, this.camera);
  }

  private disposeScene(): void {
    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat && typeof mat.dispose === 'function') mat.dispose();
          }
        }
      });
    }
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.diorama = null;
    this.members = [];
  }
}
