import * as THREE from 'three';
import { GameLoop } from './core/game-loop';
import { Input } from './core/input';
import { wrapAngle } from './core/math';
import { PLAYER_LOCOMOTION, PLAYER_MODEL_HEIGHT, PLAYER_MODEL_URL } from './data/player';
import { PLAYER_CENTER_HEIGHT, Player } from './entities/player';
import { BlobShadow } from './render/blob-shadow';
import { IsoCameraRig } from './render/camera-rig';
import { CatModel } from './render/cat-model';
import { CityRenderer } from './render/city-renderer';
import { ModelLibrary } from './render/model-library';
import { buildNavDebug } from './render/nav-debug';
import { createRenderer, createStage } from './render/stage';
import { DebugPanel } from './ui/debug-panel';
import { TouchControls } from './ui/touch-controls';
import { BARRIO_1 } from './data/maps/barrio-1';
import { pieceColliders, slabColliders } from './world/city/colliders';
import { layoutCity } from './world/city/layout';
import { mapBounds, parseMap } from './world/city/map';
import { buildNavGraph } from './world/city/nav';
import { buildCityColliders } from './world/city/physics';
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
      /** Draw calls del último cuadro (sombras incluidas). */
      drawCalls(): number;
      /** `InstancedMesh` de la ciudad visibles en el frustum en el último cuadro. */
      cityDrawCalls(): number;
      cityStats(): { instances: number; meshes: number };
      /** Punto de interés del barrio; lanza si no existe. */
      landmark(name: string): { x: number; y: number; z: number };
      spawn(): { x: number; y: number; z: number };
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

  const grid = parseMap(BARRIO_1);
  const layout = layoutCity(grid);

  const { rapier, world } = await createPhysicsWorld();
  buildCityColliders(rapier, world, [...slabColliders(grid), ...pieceColliders(layout)], mapBounds(grid));
  const player = new Player(rapier, world, layout.spawn);
  const input = new Input();

  const renderer = createRenderer(container);
  const stage = createStage();
  const rig = new IsoCameraRig();
  const [cat, city] = await Promise.all([
    CatModel.load(import.meta.env.BASE_URL + PLAYER_MODEL_URL, PLAYER_MODEL_HEIGHT),
    CityRenderer.build(layout, new ModelLibrary(import.meta.env.BASE_URL)),
  ]);
  const navDebug = buildNavDebug(buildNavGraph(grid));
  stage.scene.add(city.root, navDebug);
  const shadow = new BlobShadow(cat.size.x * 0.6, cat.size.z * 0.45);
  stage.scene.add(cat.root, shadow.mesh);

  const touch = new TouchControls(input);
  const coarse = matchMedia('(pointer: coarse)').matches;
  touch.setVisible(coarse);
  window.addEventListener('touchstart', () => touch.setVisible(true), { once: true, passive: true });
  const debug = new DebugPanel();
  window.addEventListener('keydown', (e) => {
    // N alterna el dibujo del grafo de navegación, solo con el panel de depuración visible.
    if (e.code === 'KeyN' && debug.isVisible) navDebug.visible = !navDebug.visible;
    // Al cerrar el panel (su listener corre antes que este) también se oculta el grafo.
    if (!debug.isVisible) navDebug.visible = false;
  });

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

  // Reinicio explícito y determinista al empezar cada cuadro: `drawCalls` cuenta todo lo dibujado
  // en el cuadro (sombras incluidas), sin depender del reinicio automático de Three.
  renderer.info.autoReset = false;
  let drawCalls = 0;
  let cityDrawCalls = 0;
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
      renderer.info.reset();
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
      drawCalls = renderer.info.render.calls;
      cityDrawCalls = city.visibleMeshCount(rig.camera);

      debug.update(frameSeconds, () => ({
        state: player.loco.anim,
        ground: player.loco.grounded ? 'sí' : 'no',
        speed: Math.hypot(v.x, v.z).toFixed(2),
        vy: v.y.toFixed(2),
        pos: `${b.x.toFixed(1)}, ${b.y.toFixed(2)}, ${b.z.toFixed(1)}`,
        calls: drawCalls,
        inst: city.instanceCount,
        meshes: city.meshCount,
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
    drawCalls: () => drawCalls,
    cityDrawCalls: () => cityDrawCalls,
    cityStats: () => ({ instances: city.instanceCount, meshes: city.meshCount }),
    landmark: (name) => {
      const l = layout.landmarks[name];
      if (!l) throw new Error(`landmark desconocido: ${name}`);
      return { ...l };
    },
    spawn: () => ({ ...layout.spawn }),
  };

  if (!coarse) {
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'WASD / flechas: mover · Shift: correr · Espacio: saltar · F3: depuración (N: grafo)';
    document.body.appendChild(hint);
  }
  document.body.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error(err);
  showMessage('¡Ups! La maqueta no pudo cargar.');
});
