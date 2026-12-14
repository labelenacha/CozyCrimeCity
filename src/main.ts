import * as THREE from 'three';
import { GameLoop } from './core/game-loop';
import { Input } from './core/input';
import { PLAYER_TUNING } from './data/player';
import { Player } from './entities/player';
import { IsoCameraRig } from './render/camera-rig';
import { createPlayerMesh, createRenderer, createStage } from './render/stage';
import { buildGreyboxColliders } from './world/greybox';
import { createPhysicsWorld } from './world/physics';

/** Ganchos de depuración/pruebas: Playwright los usa para verificar que el juego corre. */
declare global {
  interface Window {
    __ccc?: { playerPosition(): { x: number; y: number; z: number }; steps(): number };
  }
}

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
  const playerMesh = createPlayerMesh(PLAYER_TUNING.halfExtent * 2);
  stage.scene.add(playerMesh);

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h, false);
    rig.resize(w, h);
  };
  window.addEventListener('resize', resize);
  resize();

  const renderPos = new THREE.Vector3();
  rig.snapTo(renderPos.set(player.current.x, player.current.y, player.current.z));

  let steps = 0;
  const loop = new GameLoop({
    update(dt) {
      world.timestep = dt;
      player.update(input, rig.yaw);
      world.step();
      player.syncFromPhysics();
      steps++;
    },
    render(alpha, frameSeconds) {
      const { previous: a, current: b } = player;
      renderPos.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      playerMesh.position.copy(renderPos);
      rig.follow(renderPos, frameSeconds);
      stage.followShadow(renderPos);
      renderer.render(stage.scene, rig.camera);
    },
  });
  loop.start();

  window.__ccc = {
    playerPosition: () => ({ ...player.current }),
    steps: () => steps,
  };

  if (!matchMedia('(pointer: coarse)').matches) {
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'WASD / flechas: mover · Shift: correr · Espacio: saltar';
    document.body.appendChild(hint);
  }
  document.body.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error(err);
  showMessage('¡Ups! La maqueta no pudo cargar.');
});
