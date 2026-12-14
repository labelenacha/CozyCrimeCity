import * as THREE from 'three';
import { GameLoop } from './core/game-loop';
import { Input } from './core/input';
import { wrapAngle } from './core/math';
import { PLAYER_LOCOMOTION, PLAYER_MODEL_HEIGHT, PLAYER_MODEL_URL } from './data/player';
import { PLAYER_CENTER_HEIGHT, Player } from './entities/player';
import { BlobShadow } from './render/blob-shadow';
import { IsoCameraRig } from './render/camera-rig';
import { CatModel } from './render/cat-model';
import { createRenderer, createStage } from './render/stage';
import { DebugPanel } from './ui/debug-panel';
import { TouchControls } from './ui/touch-controls';
import { buildGreyboxColliders } from './world/greybox';
import { createPhysicsWorld } from './world/physics';

/** Ganchos de depuración/pruebas: Playwright los usa para verificar que el juego corre. */
declare global {
  interface Window {
    __ccc?: {
      playerPosition(): { x: number; y: number; z: number };
      playerState(): { anim: string; grounded: boolean; facing: number };
      steps(): number;
      clip(): string | null;
      clips(): string[];
      teleport(x: number, y: number, z: number): void;
    };
  }
}

/** Por debajo de esta altura se considera que cayó fuera del mapa. */
const FALL_LIMIT = -10;

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function showMessage(text: string): void {
  const loading = document.getElementById('loading');
  if (loading) loading.textContent = text;
}

async function boot(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) throw new Error('Falta #app');
  if (!hasWebGL2()) {
    showMessage('Tu navegador no soporta WebGL2 😿');
    return;
  }

  const { rapier, world } = await createPhysicsWorld();
  buildGreyboxColliders(rapier, world);
  const player = new Player(rapier, world);
  const input = new Input();

  const renderer = createRenderer(container);
  const stage = createStage();
  const rig = new IsoCameraRig();
  const cat = await CatModel.load(import.meta.env.BASE_URL + PLAYER_MODEL_URL, PLAYER_MODEL_HEIGHT);
  const shadow = new BlobShadow(cat.size.x * 0.6, cat.size.z * 0.45);
  stage.scene.add(cat.root, shadow.mesh);

  const touch = new TouchControls(input);
  const coarse = matchMedia('(pointer: coarse)').matches;
  touch.setVisible(coarse);
  window.addEventListener('touchstart', () => touch.setVisible(true), { once: true, passive: true });
  const debug = new DebugPanel();

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h, false);
    rig.resize(w, h);
  };
  window.addEventListener('resize', resize);
  resize();

  const renderPos = new THREE.Vector3(player.current.x, player.current.y, player.current.z);
  const focus = new THREE.Vector3();
  rig.snapTo(focus.copy(renderPos).setY(renderPos.y + PLAYER_CENTER_HEIGHT));

  const groundRay = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const groundBelow = (x: number, feetY: number, z: number): number | null => {
    groundRay.origin = { x, y: feetY + 0.1, z };
    const hit = world.castRay(groundRay, 40, true, undefined, undefined, undefined, player.body);
    return hit ? feetY + 0.1 - hit.timeOfImpact : null;
  };

  let steps = 0;
  const loop = new GameLoop({
    update(dt) {
      world.timestep = dt;
      player.update(input, rig.yaw, dt);
      world.step();
      player.syncFromPhysics();
      if (player.current.y < FALL_LIMIT) player.respawn();
      steps++;
    },
    render(alpha, frameSeconds) {
      const { previous: a, current: b } = player;
      renderPos.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      const facing = player.previousFacing + wrapAngle(player.currentFacing - player.previousFacing) * alpha;

      cat.root.position.copy(renderPos);
      cat.root.rotation.y = facing;
      const v = player.loco.velocity;
      cat.animate(player.loco.anim, Math.hypot(v.x, v.z), frameSeconds, PLAYER_LOCOMOTION.walkSpeed, PLAYER_LOCOMOTION.runSpeed);
      shadow.update(renderPos.x, renderPos.y, renderPos.z, groundBelow(renderPos.x, renderPos.y, renderPos.z), facing);

      // La cámara sigue a media altura del gatito, sin rebotar con cada salto pequeño.
      focus.set(renderPos.x, renderPos.y * 0.6 + PLAYER_CENTER_HEIGHT, renderPos.z);
      rig.follow(focus, frameSeconds);
      stage.followShadow(focus);
      renderer.render(stage.scene, rig.camera);

      debug.update(frameSeconds, () => ({
        state: player.loco.anim,
        ground: player.loco.grounded ? 'sí' : 'no',
        speed: Math.hypot(v.x, v.z).toFixed(2),
        vy: v.y.toFixed(2),
        pos: `${b.x.toFixed(1)}, ${b.y.toFixed(2)}, ${b.z.toFixed(1)}`,
        calls: renderer.info.render.calls,
      }));
    },
  });
  loop.start();

  window.__ccc = {
    playerPosition: () => ({ ...player.current }),
    playerState: () => ({ anim: player.loco.anim, grounded: player.loco.grounded, facing: player.loco.facing }),
    steps: () => steps,
    clip: () => cat.currentClip,
    clips: () => cat.clipNames,
    teleport: (x, y, z) => player.teleport({ x, y, z }),
  };

  if (!coarse) {
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'WASD / flechas: mover · Shift: correr · Espacio: saltar · F3: depuración';
    document.body.appendChild(hint);
  }
  document.body.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error(err);
  showMessage('¡Ups! La maqueta no pudo cargar.');
});
