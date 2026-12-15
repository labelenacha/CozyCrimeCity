import * as THREE from 'three';
import { GameLoop } from './core/game-loop';
import { Input } from './core/input';
import { wrapAngle } from './core/math';
import { BARRIO_1 } from './data/maps/barrio-1';
import { BARRIO_1_VEHICLES } from './data/vehicles';
import { PLAYER_LOCOMOTION, PLAYER_MODEL_HEIGHT, PLAYER_MODEL_URL } from './data/player';
import { PLAYER_CENTER_HEIGHT, Player } from './entities/player';
import { Vehicle } from './entities/vehicle';
import { BlobShadow } from './render/blob-shadow';
import { IsoCameraRig } from './render/camera-rig';
import { CatModel } from './render/cat-model';
import { CityRenderer } from './render/city-renderer';
import { EjectedDriverVisual } from './render/ejected-driver';
import { ModelLibrary } from './render/model-library';
import { buildNavDebug } from './render/nav-debug';
import { createRenderer, createStage } from './render/stage';
import { VehicleModel } from './render/vehicle-model';
import { buildDriveInput, createEjectedDriver, findNearestVehicle, stepEjectedDriver } from './systems/driving';
import { DebugPanel } from './ui/debug-panel';
import { TouchControls } from './ui/touch-controls';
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
      /** Estado de conducción actual (H3). */
      driving(): { vehicleId: string; kind: string; speed: number } | null;
      vehicles(): Array<{
        id: string;
        kind: string;
        x: number;
        y: number;
        z: number;
        occupiedBy: string;
        speed: number;
      }>;
      ejectedDrivers(): Array<{ phase: string; x: number; z: number }>;
      cameraViewHeight(): number;
    };
  }
}

/** Por debajo de esta altura se considera que cayó fuera del mapa. */
const FALL_LIMIT = -10;
const FOOT_VIEW_HEIGHT = 9;
const DRIVE_VIEW_HEIGHT = 12.5;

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

  // Vehículos estacionados y ocupados en el barrio (H3).
  const vehicles = BARRIO_1_VEHICLES.map((def) => new Vehicle(rapier, world, def));
  const vehicleModels = vehicles.map((v) => {
    const model = new VehicleModel(v);
    stage.scene.add(model.root, model.shadow.mesh);
    return model;
  });
  let activeVehicle: Vehicle | null = null;
  const ejectedDrivers: EjectedDriverVisual[] = [];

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

  /** Elige el primer punto de salida libre de muros alrededor del vehículo. */
  const pickExitPoint = (v: Vehicle): { x: number; y: number; z: number } => {
    const candidates = v.exitCandidates();
    const probe = new rapier.Ball(0.3);
    for (const c of candidates) {
      const blocked = world.intersectionWithShape(
        { x: c.x, y: c.y + 0.65, z: c.z },
        { x: 0, y: 0, z: 0, w: 1 },
        probe,
        undefined,
        undefined,
        undefined,
        v.body,
      );
      if (!blocked) {
        const g = groundBelow(c.x, c.y + 0.5, c.z);
        return { x: c.x, y: g !== null ? Math.max(0, g) : c.y, z: c.z };
      }
    }
    return candidates[0]!;
  };

  const nearbyVehicle = (): Vehicle | null => {
    const match = findNearestVehicle(
      player.current,
      vehicles.map((v) => ({ id: v.id, x: v.currentPos.x, y: v.currentPos.y, z: v.currentPos.z, v })),
    );
    return match ? match.v : null;
  };

  let hintEl: HTMLDivElement | null = null;
  if (!coarse) {
    hintEl = document.createElement('div');
    hintEl.className = 'hint';
    hintEl.textContent =
      'WASD / flechas: mover · Shift: correr · Espacio: saltar · E/F: subir/bajar auto · F3: depuración';
    document.body.appendChild(hintEl);
  }

  // Reinicio explícito y determinista al empezar cada cuadro: `drawCalls` cuenta todo lo dibujado
  // en el cuadro (sombras incluidas), sin depender del reinicio automático de Three.
  renderer.info.autoReset = false;
  let drawCalls = 0;
  let cityDrawCalls = 0;
  let steps = 0;
  const loop = new GameLoop({
    update(dt) {
      world.timestep = dt;
      const interactPressed = input.consumePressed('interact');

      if (!activeVehicle) {
        const near = nearbyVehicle();
        if (interactPressed && near) {
          // Si tiene conductor NPC, lo sacamos con pataleo y nubecitas de enojo.
          if (near.occupiedBy === 'npc') {
            const exit = pickExitPoint(near);
            const dx = exit.x - near.currentPos.x;
            const dz = exit.z - near.currentPos.z;
            const ejected = new EjectedDriverVisual(
              createEjectedDriver(
                { x: near.currentPos.x, y: Math.max(0, exit.y), z: near.currentPos.z },
                dx,
                dz,
                near.driverColor,
              ),
            );
            stage.scene.add(ejected.root);
            ejectedDrivers.push(ejected);
          }
          near.occupiedBy = 'player';
          activeVehicle = near;
          player.setDriving(true);
          rig.setTargetViewHeight(DRIVE_VIEW_HEIGHT);
          touch.setMode('driving');
        } else {
          player.update(input, rig.yaw, dt);
        }
        for (const v of vehicles) v.update(null, dt, player.collider.handle);
      } else {
        if (interactPressed) {
          const exit = pickExitPoint(activeVehicle);
          activeVehicle.occupiedBy = 'none';
          activeVehicle = null;
          player.setDriving(false);
          player.teleport(exit);
          rig.setTargetViewHeight(FOOT_VIEW_HEIGHT);
          touch.setMode('foot');
          for (const v of vehicles) v.update(null, dt, player.collider.handle);
        } else {
          const frame = input.read();
          const driveInput = buildDriveInput(
            frame.move,
            input.isHeld('accelerate'),
            input.isHeld('brake'),
            input.isHeld('jump'),
          );
          for (const v of vehicles) {
            v.update(v === activeVehicle ? driveInput : null, dt, player.collider.handle);
          }
        }
      }

      world.step();

      for (const v of vehicles) {
        v.syncFromPhysics();
        if (v.currentPos.y < FALL_LIMIT) v.respawn();
      }

      if (activeVehicle) {
        const seat = activeVehicle.seatWorldPosition();
        Object.assign(player.previous, player.current);
        player.previousFacing = player.currentFacing;
        player.current.x = seat.x;
        player.current.y = seat.y;
        player.current.z = seat.z;
        player.currentFacing = activeVehicle.yaw;
      } else {
        player.syncFromPhysics();
        if (player.current.y < FALL_LIMIT) player.respawn();
      }

      // Actualiza conductores animalitos sacados de autos robados.
      for (let i = ejectedDrivers.length - 1; i >= 0; i--) {
        const d = ejectedDrivers[i]!;
        stepEjectedDriver(d.state, dt);
        if (d.state.phase === 'done') {
          stage.scene.remove(d.root);
          ejectedDrivers.splice(i, 1);
        }
      }

      steps++;
    },
    render(alpha, frameSeconds) {
      renderer.info.reset();
      for (const vm of vehicleModels) vm.sync(alpha);
      for (const d of ejectedDrivers) d.sync();

      const { previous: a, current: b } = player;
      renderPos.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      const facing = player.previousFacing + wrapAngle(player.currentFacing - player.previousFacing) * alpha;

      if (activeVehicle) {
        // El gatito se sienta visiblemente en el asiento del vehículo.
        cat.root.position.copy(renderPos);
        cat.root.rotation.y = facing;
        cat.animate('idle', 0, frameSeconds, PLAYER_LOCOMOTION.walkSpeed, PLAYER_LOCOMOTION.runSpeed);
        shadow.mesh.visible = false;
        focus.set(renderPos.x, renderPos.y + 0.4, renderPos.z);
      } else {
        cat.root.position.copy(renderPos);
        cat.root.rotation.y = facing;
        const v = player.loco.velocity;
        cat.animate(player.loco.anim, Math.hypot(v.x, v.z), frameSeconds, PLAYER_LOCOMOTION.walkSpeed, PLAYER_LOCOMOTION.runSpeed);
        shadow.mesh.visible = true;
        shadow.update(renderPos.x, renderPos.y, renderPos.z, groundBelow(renderPos.x, renderPos.y, renderPos.z), facing);
        // La cámara sigue a media altura del gatito, sin rebotar con cada salto pequeño.
        focus.set(renderPos.x, renderPos.y * 0.6 + PLAYER_CENTER_HEIGHT, renderPos.z);
      }

      // Pistas contextuales (táctil y escritorio).
      const near = !activeVehicle ? nearbyVehicle() : null;
      touch.setActionLabel(near ? (near.occupiedBy === 'npc' ? 'Robar' : 'Subir') : 'Acción');
      if (hintEl) {
        hintEl.textContent = activeVehicle
          ? `${activeVehicle.spec.name} · W/S: acelerar/frenar · A/D: girar · Espacio: derrape · E/F: bajar`
          : near
            ? `E / F: ${near.occupiedBy === 'npc' ? 'robar' : 'subir a'} ${near.spec.name}`
            : 'WASD / flechas: mover · Shift: correr · Espacio: saltar · E/F: subir/bajar auto · F3: depuración';
      }

      rig.follow(focus, frameSeconds);
      stage.followShadow(focus);
      renderer.render(stage.scene, rig.camera);
      drawCalls = renderer.info.render.calls;
      cityDrawCalls = city.visibleMeshCount(rig.camera);

      const v = player.loco.velocity;
      debug.update(frameSeconds, () => ({
        mode: activeVehicle ? `${activeVehicle.spec.kind}${activeVehicle.isDrifting ? ' (drift)' : ''}` : player.loco.anim,
        ground: activeVehicle ? 'auto' : player.loco.grounded ? 'sí' : 'no',
        speed: activeVehicle ? activeVehicle.speed.toFixed(2) : Math.hypot(v.x, v.z).toFixed(2),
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
    driving: () =>
      activeVehicle
        ? { vehicleId: activeVehicle.id, kind: activeVehicle.kind, speed: activeVehicle.speed }
        : null,
    vehicles: () =>
      vehicles.map((v) => ({
        id: v.id,
        kind: v.kind,
        x: v.currentPos.x,
        y: v.currentPos.y,
        z: v.currentPos.z,
        occupiedBy: v.occupiedBy,
        speed: v.speed,
      })),
    ejectedDrivers: () =>
      ejectedDrivers.map((d) => ({ phase: d.state.phase, x: d.state.x, z: d.state.z })),
    cameraViewHeight: () => rig.currentViewHeight,
  };

  document.body.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error(err);
  showMessage('¡Ups! La maqueta no pudo cargar.');
});
