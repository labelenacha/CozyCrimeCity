import * as THREE from 'three';
import { HotlineAudio } from './core/audio';
import { GameLoop } from './core/game-loop';
import { Input } from './core/input';
import { screenToGround } from './core/iso';
import { wrapAngle } from './core/math';
import { EXECUTION, type ScoreRank } from './data/hotline';
import { MASKS, nextMask, type MaskId } from './data/masks';
import { COZY_WORLD, COZY_WORLD_PICKUPS, COZY_WORLD_VEHICLES, KATANA_SPOTS } from './data/maps/cozy-world';
import { PLAYER_ATTACK, RETALIATE, type BodyZone } from './data/combat';
import { POPULATION } from './data/npcs';
import { BASIC_WEAPON, WEAPONS, type WeaponId } from './data/weapons';
import { type VehicleSpawnDef } from './data/vehicles';
import { CHARACTERS } from './data/online';
import { PLAYER_LOCOMOTION, PLAYER_MODEL_HEIGHT, PLAYER_MODEL_URL } from './data/player';
import { PLAYER_CENTER_HEIGHT, Player } from './entities/player';
import { Vehicle } from './entities/vehicle';
import { BlobShadow } from './render/blob-shadow';
import { IsoCameraRig } from './render/camera-rig';
import { CatModel, type DrivingPoseInput } from './render/cat-model';
import { CityRenderer } from './render/city-renderer';
import { CozyEffects } from './render/effects';
import { ModelLibrary } from './render/model-library';
import { PedestrianRenderer, type SeatedDriver } from './render/pedestrian-renderer';
import { ProjectileRenderer } from './render/projectile-renderer';
import { ThrownWeaponRenderer } from './render/thrown-renderer';
import { buildNavDebug } from './render/nav-debug';
import { createRenderer, createStage } from './render/stage';
import { VehicleModel, VehicleModelLibrary } from './render/vehicle-model';
import { FireRenderer, type BurningBody } from './render/fire-renderer';
import { loadWeaponModels } from './render/weapon-models';
import { stepAttack, stunPlayer } from './systems/combat';
import { BREAKABLE_PIECE_IDS, BreakableLampSystem } from './systems/breakable-lamps';
import { buildDriveInput, findNearestVehicle } from './systems/driving';
import type { FlightWorld } from './systems/flying';
import { VehicleCollisionTracker, type VehicleCollisionBody } from './systems/vehicle-collisions';
import {
  VEHICLE_DAMAGE,
  computeExplosionVehicleEffects,
  computeVehicleCrashDamage,
  computeWallImpact,
  worldDirToVehicleLocal,
  worldPointToVehicleLocal,
} from './systems/vehicle-damage';
import type { Incident } from './systems/incidents';
import { addFlash, addHitstop, addShake, computeLookAhead, createJuiceState, resetJuice, stepJuice } from './systems/juice';
import { isLivestockSolid } from './systems/livestock';
import { createPickups, stepPickups, takePickup } from './systems/pickups';
import { createRunState, performInstantRestart, stepRunState, toggleHotlineMode, triggerPlayerDeath } from './systems/run-state';
import { computeRank, createScoreState, registerScoreAction, resetScoreState, stepScore } from './systems/score';
import { isDown } from './systems/pedestrians';
import { createArsenal, fineArsenal, giveWeapon, stepArsenal } from './systems/weapons';
import { searching } from './systems/wanted';
import { POLICE } from './data/wanted';
import { buildStationSign } from './render/station-sign';
import { WorldProps } from './render/world-props';
import { HotlineHud } from './ui/hotline-hud';
import { StartScreen } from './ui/start-screen';
import { connect } from './net/connection';
import { OnlineSession } from './net/online';
import { hopOnOneLeg, layDown } from './render/avatar';
import { WantedHud } from './ui/wanted-hud';
import { DebugPanel } from './ui/debug-panel';
import { TouchControls } from './ui/touch-controls';
import { WeaponHud } from './ui/weapon-hud';
import { pieceColliders, seaColliders, slabColliders } from './world/city/colliders';
import { layoutCity } from './world/city/layout';
import { cellCenter, mapBounds, parseMap } from './world/city/map';
import { buildNavGraph } from './world/city/nav';
import { mulberry32 } from './world/city/rng';
import { computeSeaProfile, SEA_SURFACE_Y, waterDepthAt } from './world/city/sea';
import { CityLife } from './world/city-life';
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
      /** Alto del modelo del jugador (m): cambia según el personaje. */
      modelHeight(): number;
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
        /** NPC al volante. */
        driver: string | null;
        speed: number;
        airborne: boolean;
        hp: number;
        maxHp: number;
        damageStage: string;
        dents: number;
      }>;
      cameraViewHeight(): number;
      /** Ciudad viva (H4). */
      pedestrians(): Array<{
        id: string;
        species: string;
        personality: string;
        x: number;
        y: number;
        z: number;
        anim: string;
        reaction: string;
        /** Auto que le robaron y quiere recuperar. */
        stolenCar: string | null;
        hp: number;
        maxHp: number;
        wounded: boolean;
        bulletMarks: number;
        lost: string[];
        /** Segundos que le quedan en llamas y quemaduras (0–1). */
        burning: number;
        burns: number;
      }>;
      livestock(): Array<{
        id: string;
        species: string;
        x: number;
        y: number;
        z: number;
        activity: string;
        reaction: string;
        hp: number;
        maxHp: number;
        gone: boolean;
      }>;
      traffic(): Array<{
        id: string;
        x: number;
        z: number;
        speed: number;
        waitingFor: string;
        blocked: number;
        lateral: number;
        route: string[];
      }>;
      incidents(): Incident[];
      /** Charcos en llamas de las molotov. */
      fires(): Array<{ x: number; z: number; radius: number; ttl: number }>;
      /** Travesuras (H5): gira al gatito (atan2(dx, dz)). */
      face(angle: number): void;
      playerStunned(): boolean;
      /** Golpes que dio el gatito (peguen o no). */
      punches(): number;
      /** Mueve a un peatón tranquilo a (x, z) (para probar atropellos); devuelve su id. */
      placePedestrian(x: number, z: number): string | null;
      /** Armas (H6): arma actual, las que tiene, munición y recarga restante (s). */
      weapons(): {
        current: WeaponId;
        owned: WeaponId[];
        ammo: Record<WeaponId, { mag: number; reserve: number }>;
        reloading: number;
      };
      projectiles(): Array<{ weapon: WeaponId; x: number; z: number }>;
      pickups(): Array<{ id: string; kind: string; weapon: WeaponId; x: number; z: number; available: boolean }>;
      /** Fuerza el punto de mira (en el suelo) hasta `aimAt(null)`. */
      aimAt(x: number | null, z?: number): void;
      giveWeapon(id: WeaponId): void;
      /** Búsqueda (H7): nivel, puntos, si la policía lo ve, si está escondido y segundos sin ser visto. */
      wanted(): { level: number; points: number; seen: boolean; hidden: boolean; unseen: number; searching: boolean };
      police(): {
        officers: Array<{
          id: string;
          x: number;
          z: number;
          reaction: string;
          chasing: boolean;
          species: string;
          weapon: WeaponId | null;
        }>;
        cars: Array<{ id: string; x: number; z: number; speed: number }>;
        lastSeen: { x: number; z: number } | null;
      };
      setWanted(level: number): void;
      /** Veces que la policía atrapó al gatito. */
      caught(): number;
      /** Vereda frente a la comisaría. */
      station(): { x: number; y: number; z: number; yaw: number };
      /** Pelotas de playa y vóley playa. */
      beachBalls(): { id: string; courtIndex: number; x: number; y: number; z: number; state: string; rallyCount: number }[];
      /** Sistemas estilo Hotline Miami: combo, rango, máscaras, modo letal, lanzamientos y look-ahead. */
      hotline(): {
        score: number;
        combo: number;
        maxCombo: number;
        rank: ScoreRank;
        mask: MaskId;
        hotlineMode: boolean;
        phase: 'playing' | 'dead';
        restarts: number;
        thrownCount: number;
        disarmed: boolean;
        muted: boolean;
        lookOffset: { x: number; z: number };
      };
      setMask(mask: MaskId): void;
      toggleHotlineMode(): boolean;
      instantRestart(): void;
      /** Pantalla de inicio: indica si está abierta y permite entrar al juego. */
      /** Partida en línea, o `null` en un jugador. */
      online(): ReturnType<OnlineSession['debug']> | null;
      startScreenOpen(): boolean;
      startGame(): void;
    };
  }
}

/** Por debajo de esta altura se considera que cayó fuera del mapa. */
const FALL_LIMIT = -10;
const FOOT_VIEW_HEIGHT = 9;
const DRIVE_VIEW_HEIGHT = 12.5;
/** Más lejos se ve lindo, pero duplica las draw calls en el teléfono. */
const FLY_VIEW_HEIGHT = 16;
/** Los peatones más lejos que esto del gatito no se dibujan (quedan fuera de cámara). */
const PED_VIEW_RADIUS = 30;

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

  const grid = parseMap(COZY_WORLD);
  const layout = layoutCity(grid);
  const sea = computeSeaProfile(grid);

  const { rapier, world } = await createPhysicsWorld();
  buildCityColliders(
    rapier,
    world,
    [...slabColliders(grid), ...pieceColliders(layout, BREAKABLE_PIECE_IDS), ...seaColliders(grid, sea)],
    mapBounds(grid),
    sea,
  );
  // Props rompibles (luminarias, sombrillas, cercas/vallas, bancas y palmeras):
  // colisionadores individuales que se quitan al chocarlos con un vehículo.
  const breakableLamps = new BreakableLampSystem(layout);
  const lampColliders = new Map<number, ReturnType<typeof world.createCollider>>();
  const spawnLampColliders = (): void => {
    for (const prop of breakableLamps.props) {
      if (lampColliders.has(prop.id)) continue;
      const qy = { x: 0, y: Math.sin(prop.rotY / 2), z: 0, w: Math.cos(prop.rotY / 2) };
      const col = world.createCollider(
        rapier.ColliderDesc.cuboid(prop.halfWidth, prop.halfHeight, prop.halfDepth)
          .setTranslation(prop.x, prop.y + prop.halfHeight, prop.z)
          .setRotation(qy),
      );
      lampColliders.set(prop.id, col);
    }
  };
  spawnLampColliders();
  const lampMat = new THREE.Matrix4();
  const lampPos = new THREE.Vector3();
  const lampQuat = new THREE.Quaternion();
  const lampOrigQuat = new THREE.Quaternion();
  const lampTiltQuat = new THREE.Quaternion();
  const lampAxis = new THREE.Vector3();
  const lampUp = new THREE.Vector3(0, 1, 0);
  const lampScale = new THREE.Vector3(1, 1, 1);
  const player = new Player(rapier, world, layout.spawn);
  const renderer = createRenderer(container);
  const input = new Input(window, renderer.domElement);
  const stage = createStage(sea?.shoreZ);
  const rig = new IsoCameraRig();
  const [catModel, city, vehicleLib, weaponModels] = await Promise.all([
    CatModel.load(import.meta.env.BASE_URL + PLAYER_MODEL_URL, PLAYER_MODEL_HEIGHT),
    CityRenderer.build(layout, new ModelLibrary(import.meta.env.BASE_URL)),
    VehicleModelLibrary.loadAll(import.meta.env.BASE_URL),
    loadWeaponModels(import.meta.env.BASE_URL),
  ]);
  /** El personaje propio: el gatito, o el elegido al entrar en línea. */
  let cat = catModel;
  const nav = buildNavGraph(grid);
  const navDebug = buildNavDebug(nav);
  stage.scene.add(city.root, navDebug);
  const shadow = new BlobShadow(cat.size.x * 0.6, cat.size.z * 0.45);
  stage.scene.add(cat.root, shadow.mesh);

  // Vehículos estacionados y ocupados en el barrio (H3).
  const vehicles: Vehicle[] = [];
  const vehicleModels: VehicleModel[] = [];
  const vehicleCollisions = new VehicleCollisionTracker();
  const preStepVels = new Map<string, { vx: number; vz: number }>();
  const smokeTimers = new Map<string, number>();
  const splashTimers = new Map<string, number>();
  const crashedThisStep = new Set<string>();
  const createVehicle = (def: VehicleSpawnDef): Vehicle => {
    const v = new Vehicle(rapier, world, def);
    const model = new VehicleModel(v, vehicleLib.get(v.kind));
    stage.scene.add(model.root, model.shadow.mesh, model.waterRing);
    vehicles.push(v);
    vehicleModels.push(model);
    return v;
  };
  for (const def of COZY_WORLD_VEHICLES) createVehicle(def);
  const flightRay = new rapier.Ray({ x: 0, y: 30, z: 0 }, { x: 0, y: -1, z: 0 });
  /** Suelo visto desde arriba: edificios, faroles y también autos (sobre ellos no se aterriza). */
  const flightWorld = (plane: Vehicle): FlightWorld => ({
    ...mapBounds(grid),
    groundAt: (x, z) => {
      flightRay.origin = { x, y: 30, z };
      const hit = world.castRay(flightRay, 40, true, undefined, undefined, player.collider, plane.body);
      return { y: hit ? 30 - hit.timeOfImpact : 0, landable: waterDepthAt(sea, x, z) <= 0 };
    },
  });
  /** Avanza la física de los vehículos sueltos (el tráfico se mueve solo, cinemático). */
  const updateVehicles = (
    dt: number,
    driving: Vehicle | null,
    input: Parameters<Vehicle['update']>[0],
    stick: { x: number; z: number } | null = null,
  ): void => {
    for (const v of vehicles) {
      if (v.active && !v.ai) {
        if (v === driving && v.spec.flies) v.fly(stick, dt, flightWorld(v));
        else v.update(v === driving ? input : null, dt, player.collider.handle);
        if (v.airborne) continue;
        const depth = waterDepthAt(sea, v.currentPos.x, v.currentPos.z);
        if (depth > 0) {
          v.applyWaterDrag(depth, dt);
          const speed = Math.abs(v.speed);
          if (speed > 0.7) {
            const acc = (splashTimers.get(v.id) ?? 0) + dt;
            const period = Math.max(0.06, 0.22 - speed * 0.012);
            if (acc >= period) {
              splashTimers.set(v.id, acc - period);
              effects.waterSplash(
                v.currentPos.x,
                SEA_SURFACE_Y,
                v.currentPos.z,
                Math.min(1.5, 0.45 + speed * 0.09 + depth * 0.8),
              );
            } else {
              splashTimers.set(v.id, acc);
            }
          }
        }
      }
    }
  };

  // Ciudad viva (H4): tráfico, peatones, ganado interactivo, spawner y bus de incidentes.
  const life = new CityLife(layout, nav, mulberry32(grid.seed * 7919 + 17), vehicles, createVehicle);
  const worldProps = new WorldProps(layout, life.livestock, life.beachVolleyball);
  stage.scene.add(worldProps.root);
  // Colisionadores físicos cinemáticos en Rapier para que el jugador y vehículos choquen con vacas y ovejas.
  const livestockBodies = new Map<string, { body: typeof player.body; collider: typeof player.collider }>();
  for (const a of life.livestock.animals) {
    const halfH = a.species === 'cow' ? 0.3 : 0.24;
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(a.x, a.y + halfH + 0.05, a.z),
    );
    const collider = world.createCollider(rapier.ColliderDesc.cylinder(halfH, a.radius), body);
    livestockBodies.set(a.id, { body, collider });
  }
  const syncLivestockColliders = (): void => {
    for (const a of life.livestock.animals) {
      const entry = livestockBodies.get(a.id);
      if (!entry) continue;
      const solid = isLivestockSolid(a);
      entry.collider.setEnabled(solid);
      if (solid) {
        const halfH = a.species === 'cow' ? 0.3 : 0.24;
        entry.body.setNextKinematicTranslation({ x: a.x, y: a.y + halfH + 0.05, z: a.z });
      }
    }
  };
  const pedRenderer = new PedestrianRenderer(POPULATION.pedestrians + 24, import.meta.env.BASE_URL, weaponModels);
  stage.scene.add(pedRenderer.root);
  let activeVehicle: Vehicle | null = null;
  /** En línea: va en `activeVehicle` pero maneja otro. */
  let passenger = false;
  /** Partida en línea; `null` en un jugador. */
  let online: OnlineSession | null = null;
  let punches = 0;
  let cannonCooldown = 0;

  // Armas de juguete (H6): arsenal, cajitas y rayo de los proyectiles contra el mundo estático.
  const arsenal = createArsenal();
  const katanaSpot = KATANA_SPOTS[Math.floor(Math.random() * KATANA_SPOTS.length)]!;
  const pickups = createPickups([...COZY_WORLD_PICKUPS, katanaSpot], (col, row) => cellCenter(grid, col, row));
  let forcedAim: { x: number; z: number } | null = null;
  const shotRay = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  life.rayBlocked = (ax, az, bx, bz, y) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) return null;
    shotRay.origin = { x: ax, y, z: az };
    shotRay.dir = { x: (bx - ax) / len, y: 0, z: (bz - az) / len };
    // En línea las balas ignoran bancas, cercas y faroles, igual que en el servidor.
    const breakable = online ? new Set([...lampColliders.values()].map((c) => c.handle)) : null;
    const hit = world.castRay(shotRay, len, true, rapier.QueryFilterFlags.ONLY_FIXED, undefined, undefined, undefined, breakable ? (c) => !breakable.has(c.handle) : undefined);
    return hit ? hit.timeOfImpact / len : null;
  };
  const weaponRenderer = new ProjectileRenderer(life.projectiles.items.length, weaponModels);
  const thrownRenderer = new ThrownWeaponRenderer(weaponModels);
  const fireRenderer = new FireRenderer();
  stage.scene.add(weaponRenderer.root, thrownRenderer.root, fireRenderer.root);
  const weaponHud = new WeaponHud();
  // Búsqueda y policía (H7): donitas, cartel de atrapado y letrero de la comisaría.
  const wantedHud = new WantedHud();
  stage.scene.add(buildStationSign(layout.station));

  // Sistemas estilo Hotline Miami: Game Juice, Combo/Rango, Máscaras, Modo Letal, Audio Synthwave.
  const juice = createJuiceState();
  const score = createScoreState();
  const run = createRunState();
  const audio = new HotlineAudio();
  let currentMask: MaskId = 'richard';
  let disarmed = false;
  let executeCooldown = 0;
  let lastJuiceOut = stepJuice(juice, 0);

  const unlockAudio = () => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { once: true, passive: true });

  const applyMask = (mask: MaskId): void => {
    currentMask = mask;
    life.throwSplashRadius = MASKS[mask].throwSplashRadius;
    audio.playMaskSwitch();
  };
  applyMask(currentMask);

  const isExposed = (x: number, z: number, victim?: string): boolean =>
    life.wanted.level > 0 || life.witnessed(x, z, victim);

  const instantRestart = (): void => {
    if (activeVehicle) {
      activeVehicle.occupiedBy = 'none';
      activeVehicle = null;
      player.setDriving(false);
      rig.setTargetViewHeight(FOOT_VIEW_HEIGHT);
      touch.setMode('foot');
    }
    caughtTimer = 0;
    disarmed = false;
    executeCooldown = 0;
    const fresh = createArsenal();
    arsenal.owned = fresh.owned;
    arsenal.current = fresh.current;
    arsenal.ammo = fresh.ammo;
    arsenal.cooldown = 0;
    arsenal.reloading = 0;
    player.stun.timer = 0;
    player.teleport(layout.spawn);
    life.resetForRestart();
    syncLivestockColliders();
    vehicleCollisions.reset();
    smokeTimers.clear();
    for (const v of vehicles) {
      if (v.ai) v.resetDamage();
      else v.respawn();
    }
    breakableLamps.reset();
    spawnLampColliders();
    for (const prop of breakableLamps.props) {
      lampPos.set(prop.x, prop.y, prop.z);
      lampQuat.setFromAxisAngle(lampUp, prop.rotY);
      city.setInstanceMatrix(prop.piece, prop.index, lampMat.compose(lampPos, lampQuat, lampScale));
    }
    performInstantRestart(run, score);
    resetScoreState(score);
    resetJuice(juice);
    rig.snapTo(focus.set(layout.spawn.x, layout.spawn.y + PLAYER_CENTER_HEIGHT, layout.spawn.z));
    audio.playRestart();
  };

  const hotlineHud = new HotlineHud({
    onCycleMask: () => applyMask(nextMask(currentMask)),
    onToggleHotlineMode: () => {
      toggleHotlineMode(run);
      audio.playMaskSwitch();
    },
    onToggleMute: () => {
      audio.unlock();
      audio.toggleMute();
    },
    onInstantRestart: instantRestart,
  });
  /** Segundos que le quedan al gatito atrapado antes de ir a la comisaría (0 = libre). */
  let caughtTimer = 0;
  let fireSmoke = 0;
  /** Altura del suelo bajo cada cajita (fija: se calcula una vez). */
  const boxGround = new Map<string, number>();
  /** Punto del suelo (a la altura `y`) bajo el mouse o el toque, o hacia donde apunta el stick; si no, `null`. */
  const aimRaycaster = new THREE.Raycaster();
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const aimHit = new THREE.Vector3();
  const pointerOnGround = (y: number): { x: number; z: number } | null => {
    const now = performance.now() / 1000;
    const dir = input.aimDirection(now);
    if (dir) {
      // A fondo = alcance del arma: así se regula también dónde cae la molotov.
      const g = screenToGround(dir, rig.yaw);
      const range = WEAPONS[arsenal.current].range;
      return { x: player.current.x + g.x * range, z: player.current.z + g.z * range };
    }
    const p = input.pointer(now);
    if (!p) return null;
    const el = renderer.domElement;
    if (el.clientWidth === 0 || el.clientHeight === 0) return null;
    aimRaycaster.setFromCamera(new THREE.Vector2((p.x / el.clientWidth) * 2 - 1, -(p.y / el.clientHeight) * 2 + 1), rig.camera);
    aimPlane.constant = -y;
    return aimRaycaster.ray.intersectPlane(aimPlane, aimHit) ? { x: aimHit.x, z: aimHit.z } : null;
  };
  // Efectos cozy de las travesuras (H5): escuchan el bus de incidentes.
  const effects = new CozyEffects();
  stage.scene.add(effects.root);
  const pedHeight = (id: string | undefined): number =>
    life.peds.peds.find((p) => p.id === id)?.y ??
    life.livestock.animals.find((a) => a.id === id)?.y ??
    player.current.y;
  life.incidents.on('npc_hit', (inc) => {
    const y = pedHeight(inc.target);
    const heavy = inc.detail === 'bonk';
    effects.word(heavy ? 'bonk' : 'poc', inc.x, y + 1.25, inc.z);
    effects.stars(inc.x, y + 0.8, inc.z, heavy ? 7 : 4);
    addShake(juice, heavy ? 0.34 : 0.18);
    addHitstop(juice, heavy ? 0.038 : 0.018);
    addFlash(juice, heavy ? 0.3 : 0.16, 'hit');
    audio.playMelee(heavy);
  });
  life.incidents.on('npc_run_over', (inc) => {
    const ped = life.peds.peds.find((p) => p.id === inc.target);
    const animal = ped ? undefined : life.livestock.animals.find((a) => a.id === inc.target);
    const y = ped?.y ?? animal?.y ?? player.current.y;
    const dx = inc.dirX ?? 0;
    const dz = inc.dirZ ?? 0;
    if (inc.detail === 'shattered') {
      const pieces = ped ? pedRenderer.pieces(ped) : animal ? worldProps.livestockPieces(animal) : [];
      effects.dismember(pieces, inc.x, y, inc.z, dx, dz);
    } else if (inc.detail === 'squashed') {
      effects.squash(inc.x, y, inc.z, dx, dz);
    } else {
      effects.word('bump', inc.x, y + 1.4, inc.z);
      effects.stars(inc.x, y + 0.9, inc.z, 5);
      effects.bloodBurst(inc.x, y + 0.5, inc.z, dx, dz, 0.55);
    }
    addShake(juice, inc.detail === 'shattered' ? 0.55 : 0.38);
    addHitstop(juice, inc.detail === 'shattered' ? 0.045 : 0.025);
    const res = registerScoreAction(score, { method: 'vehicle', exposed: isExposed(inc.x, inc.z, inc.target), mask: currentMask });
    audio.playCombo(res.combo);
  });
  life.incidents.on('npc_knocked', (inc) => {
    effects.dust(inc.x, pedHeight(inc.target), inc.z);
    if (inc.actor === 'player') {
      effects.word('ko', inc.x, pedHeight(inc.target) + 1.35, inc.z);
      addHitstop(juice, 0.04);
      addShake(juice, 0.36);
      const fromThrow = life.throwables.items.some((t) => Math.hypot(t.x - inc.x, t.z - inc.z) < 2.5);
      const res = registerScoreAction(score, {
        method: fromThrow ? 'throw' : 'melee',
        exposed: isExposed(inc.x, inc.z, inc.target),
        mask: currentMask,
      });
      audio.playCombo(res.combo);
    }
  });
  life.incidents.on('npc_executed', (inc) => {
    const y = pedHeight(inc.target);
    effects.word('exec', inc.x, y + 1.45, inc.z);
    effects.bloodBurst(inc.x, y + 0.45, inc.z, inc.dirX ?? 0, inc.dirZ ?? 0, 2.2);
    effects.bloodPool(inc.x, y, inc.z, 1.35);
    addHitstop(juice, EXECUTION.hitstop);
    addShake(juice, EXECUTION.shake, (inc.dirX ?? 0) * 0.2, (inc.dirZ ?? 0) * 0.2);
    addFlash(juice, 0.65, 'kill');
    const res = registerScoreAction(score, { method: 'execution', exposed: isExposed(inc.x, inc.z, inc.target), mask: currentMask });
    audio.playExecution();
    audio.playCombo(res.combo);
  });
  life.incidents.on('npc_poofed', (inc) => effects.puff(inc.x, pedHeight(inc.target), inc.z));
  let stunStars = 0;
  // Un peatón valiente o un pingüino policía armado golpea o dispara al jugador: en Modo Hotline (1-Hit) es muerte instantánea.
  life.incidents.on('player_hit', (inc) => {
    if (activeVehicle || run.phase === 'dead') return;
    const isFire = inc.detail === 'molotov';
    const isShot = !isFire && inc.detail !== undefined && inc.detail in WEAPONS;
    if (run.hotlineMode) {
      const killer =
        isFire
          ? 'QUEMADO POR LAS LLAMAS'
          : isShot && life.isPolice(inc.actor)
          ? 'ABATIDO POR UN PINGÜINO POLICÍA'
          : isShot
            ? 'ABATIDO POR UN PEATÓN ARMADO'
            : 'DERROTADO POR UN PEATÓN VALIENTE';
      triggerPlayerDeath(run, killer, score);
      addShake(juice, 0.8);
      addFlash(juice, 1, 'death');
      audio.playDeath();
      return;
    }
    stunPlayer(player.stun, inc.dirX ?? 0, inc.dirZ ?? 0, RETALIATE.push, isShot ? RETALIATE.shotStunTime : RETALIATE.stunTime);
    if (isShot) {
      effects.bloodBurst(player.current.x, player.current.y + 0.6, player.current.z, inc.dirX ?? 0, inc.dirZ ?? 0, 1);
    } else {
      effects.word('ay', player.current.x, player.current.y + 1.4, player.current.z);
      effects.stars(player.current.x, player.current.y + 0.9, player.current.z, 5);
    }
    addShake(juice, isShot ? 0.42 : 0.35);
    addFlash(juice, 0.45, 'death');
  });
  // Armas reales (H6): fogonazo, explosiones, sangre al impactar, charcos de sangre, goteo y vehículos asustados.
  life.incidents.on('shot_fired', (inc) => {
    const dx = inc.dirX ?? Math.sin(player.loco.facing);
    const dz = inc.dirZ ?? Math.cos(player.loco.facing);
    const isBazooka = inc.detail === 'bazooka';
    const shooterY = inc.actor === 'player' ? player.current.y : pedHeight(inc.actor);
    const shakeScale = inc.actor === 'player' ? 1 : 0.35;
    if (isBazooka) {
      effects.rocketBackblast(inc.x + dx * 0.65, shooterY + 0.68, inc.z + dz * 0.65, dx, dz);
      addShake(juice, 0.62 * shakeScale, -dx * 0.28 * shakeScale, -dz * 0.28 * shakeScale);
    } else {
      effects.muzzleFlash(inc.x + dx * 0.58, shooterY + 0.62, inc.z + dz * 0.58, dx, dz);
      addShake(juice, 0.16 * shakeScale, -dx * 0.08 * shakeScale, -dz * 0.08 * shakeScale);
    }
    audio.playShot((inc.detail ?? BASIC_WEAPON) as WeaponId);
  });
  life.incidents.on('fire_started', (inc) => {
    effects.spark(inc.x, player.current.y + 0.3, inc.z);
    addShake(juice, 0.3);
    audio.playFire();
  });
  life.incidents.on('katana_slash', (inc) => {
    effects.slash(inc.x, player.current.y + 0.5, inc.z, inc.dirX ?? 0, inc.dirZ ?? 1);
    addShake(juice, 0.12);
    audio.playSlash();
  });
  life.incidents.on('npc_shot', (inc) => {
    const y = pedHeight(inc.target);
    effects.bloodBurst(inc.x, y + 0.55, inc.z, inc.dirX ?? 0, inc.dirZ ?? 0, 1.0);
    effects.bloodPool(inc.x, y, inc.z, 0.55);
    addShake(juice, 0.14);
  });
  life.incidents.on('npc_downed', (inc) => {
    const y = pedHeight(inc.target);
    // Quien muere quemado no sangra.
    const burned = inc.detail === 'molotov';
    if (!burned) {
      effects.bloodBurst(inc.x, y + 0.45, inc.z, inc.dirX ?? 0, inc.dirZ ?? 0, 1.8);
      effects.bloodPool(inc.x, y, inc.z, 1.05);
    }
    addHitstop(juice, 0.032);
    addShake(juice, 0.36);
    addFlash(juice, 0.38, 'kill');
    const res = registerScoreAction(score, { method: burned ? 'throw' : inc.detail === 'katana' ? 'melee' : 'gun', exposed: isExposed(inc.x, inc.z, inc.target), mask: currentMask });
    audio.playCombo(res.combo);
  });
  life.incidents.on('npc_dismembered', (inc) => {
    const ped = life.peds.peds.find((p) => p.id === inc.target);
    if (!ped) return;
    effects.sever(pedRenderer.pieces(ped, [inc.detail as BodyZone]), ped.y, inc.dirX ?? 0, inc.dirZ ?? 0);
    effects.bloodPool(inc.x, ped.y, inc.z, 0.7);
  });
  life.incidents.on('npc_bleed', (inc) => {
    const y = pedHeight(inc.target);
    effects.bloodDrip(inc.x, y, inc.z);
    // El muñón sigue escupiendo sangre mientras huye.
    const ped = life.peds.peds.find((p) => p.id === inc.target);
    if (ped && ped.lost.size > 0 && ped.hp > 0) {
      effects.blood.jet(inc.x, y + 0.35, inc.z, Math.cos(ped.facing), -Math.sin(ped.facing), 0.3, 0.45);
    }
  });
  life.incidents.on('vehicle_shot', (inc) => {
    const v = vehicles.find((o) => o.id === inc.target);
    if (v && life.isTraffic(v)) effects.anger(v.currentPos.x, v.currentPos.y + 1.3, v.currentPos.z);
  });
  life.incidents.on('vehicle_crash', (inc) => {
    effects.spark(inc.x, 0.75, inc.z);
    effects.dust(inc.x, 0.15, inc.z);
    effects.word(inc.detail === 'car_vs_moto' ? 'boom' : 'crac', inc.x, 1.55, inc.z);
    const involvesPlayer =
      activeVehicle !== null && (inc.actor === activeVehicle.id || inc.target === activeVehicle.id);
    if (involvesPlayer) {
      addShake(juice, inc.detail === 'car_vs_car' ? 0.55 : 0.42);
      addHitstop(juice, 0.028);
      addFlash(juice, 0.2, 'hit');
    }
    audio.playCrash(involvesPlayer ? 0.9 : 0.65);
  });
  let explodingVehicles = false;
  /**
   * Detona un vehículo con gran explosión en hongo: mata a su conductor, daña a quienes están
   * alrededor y arroja lejos (como un rebote) a todos los vehículos cercanos.
   */
  const triggerVehicleExplosion = (initial: Vehicle): void => {
    if (explodingVehicles) return;
    explodingVehicles = true;
    const queue: Vehicle[] = [initial];
    const E = VEHICLE_DAMAGE.explosion;

    while (queue.length > 0) {
      const v = queue.shift()!;
      const ex = v.currentPos.x;
      const ey = v.currentPos.y;
      const ez = v.currentPos.z;

      if (v.ai) life.releaseFromTraffic(v);

      // 1. Mata al conductor del vehículo.
      if (v === activeVehicle) {
        activeVehicle = null;
        v.occupiedBy = 'none';
        player.setDriving(false);
        rig.setTargetViewHeight(FOOT_VIEW_HEIGHT);
        touch.setMode('foot');
        effects.bloodBurst(ex, ey + 0.6, ez, 0, 0, 2.2);
        triggerPlayerDeath(run, 'EL VEHÍCULO EXPLOTÓ CONTIGO ADENTRO', score);
        audio.playDeath();
      } else if (v.occupiedBy === 'npc') {
        v.occupiedBy = 'none';
        const seat = v.seatWorldPosition();
        effects.bloodBurst(seat.x, seat.y + 0.4, seat.z, 0, 0, 1.6);
      }

      // 2. Daña o mata al jugador si está a pie cerca de la explosión.
      if (run.phase !== 'dead' && !activeVehicle) {
        const pdx = player.current.x - ex;
        const pdz = player.current.z - ez;
        const pdist = Math.hypot(pdx, pdz);
        if (pdist <= E.playerLethalRadius) {
          const dirX = pdist > 1e-3 ? pdx / pdist : 1;
          const dirZ = pdist > 1e-3 ? pdz / pdist : 0;
          effects.bloodBurst(player.current.x, player.current.y + 0.6, player.current.z, dirX, dirZ, 2.0);
          triggerPlayerDeath(run, 'ALCANZADO POR UNA EXPLOSIÓN', score);
          audio.playDeath();
        } else if (pdist <= E.playerBlastRadius) {
          const dirX = pdist > 1e-3 ? pdx / pdist : 1;
          const dirZ = pdist > 1e-3 ? pdz / pdist : 0;
          const falloff = Math.max(0.25, 1 - pdist / E.playerBlastRadius);
          if (run.hotlineMode) {
            triggerPlayerDeath(run, 'ALCANZADO POR UNA EXPLOSIÓN', score);
            audio.playDeath();
          } else {
            stunPlayer(player.stun, dirX, dirZ, 11 * falloff, 0.9);
            effects.bloodBurst(player.current.x, player.current.y + 0.55, player.current.z, dirX, dirZ, 1.1);
            effects.word('ay', player.current.x, player.current.y + 1.4, player.current.z);
          }
        }
      }

      // 3. Daña a los peatones y ganado alrededor y alerta por sonido.
      life.peds.blast(ex, ez, E.pedRadius, E.pedLethalRadius, E.pedMaxDamage, E.pedPushSpeed, {
        time: life.now,
        emit: (inc) => life.incidents.emit(inc),
      });
      life.livestock.blast(ex, ez, E.pedRadius, E.pedLethalRadius, E.pedMaxDamage, E.pedPushSpeed, {
        time: life.now,
        emit: (inc) => life.incidents.emit(inc),
      });
      life.peds.investigateSound(ex, ez, 24);
      life.livestock.scareFromSound(ex, ez, 24);

      // 4. Arroja lejos a todos los vehículos alrededor (rebote explosivo) y hace saltar al que explotó.
      const targets = vehicles
        .filter((o) => o.active)
        .map((o) => ({
          id: o.id,
          kind: o.kind,
          mass: o.spec.mass,
          x: o.currentPos.x,
          y: o.currentPos.y,
          z: o.currentPos.z,
          yaw: o.yaw,
          spec: o.spec,
        }));
      for (const eff of computeExplosionVehicleEffects(v.id, ex, ey, ez, targets)) {
        const target = vehicles.find((o) => o.id === eff.id);
        if (!target) continue;
        if (target.ai) life.releaseFromTraffic(target);
        target.launchCrash(eff.impulse);
        if (eff.impact) {
          const res = target.applyImpact(eff.impact);
          if (res.justIgnited) {
            life.incidents.emit({
              type: 'vehicle_burning',
              x: target.currentPos.x,
              z: target.currentPos.z,
              time: life.now,
              target: target.id,
            });
          }
          if (res.justExploded) {
            queue.push(target);
          }
        }
      }

      // 5. Gran explosión en forma de hongo + audio + sacudida.
      effects.mushroomExplosion(ex, ey, ez);
      audio.playExplosion();
      addShake(juice, 1.15);
      addHitstop(juice, 0.055);
      addFlash(juice, 0.72, 'kill');
      life.incidents.emit({
        type: 'vehicle_exploded',
        x: ex,
        z: ez,
        time: life.now,
        actor: v.id,
        target: v.id,
      });
    }
    explodingVehicles = false;
  };
  life.incidents.on('vehicle_exploded', (inc) => {
    if (explodingVehicles) return;
    const v = vehicles.find((o) => o.id === inc.target);
    if (v) triggerVehicleExplosion(v);
  });
  life.incidents.on('pickup_taken', (inc) => {
    effects.stars(inc.x, player.current.y + 0.7, inc.z, 6);
  });
  /** Sienta al jugador al volante o, en línea, de pasajero. */
  const board = (v: Vehicle, asPassenger = false): void => {
    passenger = asPassenger;
    v.occupiedBy = 'player';
    activeVehicle = v;
    player.setDriving(true);
    rig.setTargetViewHeight(DRIVE_VIEW_HEIGHT);
    touch.setMode(asPassenger ? 'passenger' : v.spec.flies ? 'plane' : v.spec.cannon && !online ? 'tank' : 'driving');
  };
  /** Baja al jugador del vehículo actual dejándolo al costado (manual o sacado por la policía). */
  const exitActiveVehicle = (): void => {
    if (!activeVehicle) return;
    const exit = pickExitPoint(activeVehicle);
    activeVehicle.occupiedBy = 'none';
    activeVehicle = null;
    player.setDriving(false);
    player.teleport(exit);
    rig.setTargetViewHeight(FOOT_VIEW_HEIGHT);
    touch.setMode('foot');
  };
  // Dueño de un auto robado: echa humo mientras lo persigue y, si lo alcanza, baja al gatito.
  life.incidents.on('owner_angry', (inc) => effects.anger(inc.x, pedHeight(inc.actor) + 1.2, inc.z));
  life.incidents.on('player_pulled_out', (inc) => {
    if (!activeVehicle || activeVehicle.id !== inc.target || run.phase === 'dead' || caughtTimer > 0) return;
    exitActiveVehicle();
    stunPlayer(player.stun, 0, 0, 0, RETALIATE.stunTime);
    effects.word('mi_auto', inc.x, pedHeight(inc.actor) + 1.5, inc.z);
    addShake(juice, 0.35);
    audio.playMelee(false);
  });
  // Policía (H7): "¡alto!" al bajar de la patrulla y al atrapar.
  life.incidents.on('police_deployed', (inc) => effects.word('alto', inc.x, 1.5, inc.z));
  life.incidents.on('player_caught', () => {
    if (run.phase === 'dead') return;
    if (activeVehicle) exitActiveVehicle();
    if (run.hotlineMode) {
      triggerPlayerDeath(run, 'ATRAPADO POR LA POLICÍA', score);
      addShake(juice, 0.85);
      addFlash(juice, 1, 'death');
      audio.playDeath();
      return;
    }
    if (caughtTimer > 0) return;
    caughtTimer = POLICE.caughtFreeze;
    const c = player.current;
    effects.word('alto', c.x, c.y + 1.5, c.z);
    effects.stars(c.x, c.y + 0.9, c.z, 5);
    stunPlayer(player.stun, 0, 0, 0, POLICE.caughtFreeze);
  });
  /** Tras el "¡alto!": *puff*, a la comisaría, sin policías y con la multa. */
  const finishCaught = (): void => {
    const c = player.current;
    effects.puff(c.x, c.y, c.z);
    if (activeVehicle) {
      activeVehicle.occupiedBy = 'none';
      activeVehicle = null;
      player.setDriving(false);
      rig.setTargetViewHeight(FOOT_VIEW_HEIGHT);
      touch.setMode('foot');
    }
    const st = layout.station;
    player.teleport({ x: st.x, y: st.y, z: st.z });
    player.face(st.yaw);
    effects.puff(st.x, st.y, st.z);
    life.resetPolice();
    const lost = fineArsenal(arsenal).map((id) => WEAPONS[id].name);
    const fine = lost.length > 0 ? `${lost.join(', ')} y la munición extra` : 'la munición extra';
    wantedHud.banner(`¡Atrapado!\nMulta: ${fine}`, POLICE.bannerTime);
  };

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
  const drivingPose = (v: Vehicle): DrivingPoseInput => ({
    kind: v.kind,
    steerNorm: THREE.MathUtils.clamp(v.steerAngle / Math.max(v.spec.maxSteerRad, 1e-4), -1, 1),
    steerAngle: v.steerAngle,
  });
  rig.snapTo(focus.copy(renderPos).setY(renderPos.y + PLAYER_CENTER_HEIGHT));

  const groundRay = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const groundBelow = (x: number, feetY: number, z: number): number | null => {
    groundRay.origin = { x, y: feetY + 0.1, z };
    const hit = world.castRay(groundRay, 40, true, undefined, undefined, undefined, player.body);
    return hit ? feetY + 0.1 - hit.timeOfImpact : null;
  };

  // Piso firme para la sangre y los pedazos: solo lo estático, y nada de treparse a muros o techos.
  effects.blood.ground = (x, y, z) => {
    groundRay.origin = { x, y: y + 0.45, z };
    const hit = world.castRay(groundRay, 3, true, rapier.QueryFilterFlags.ONLY_FIXED);
    if (!hit) return y;
    const g = y + 0.45 - hit.timeOfImpact;
    return g > y + 0.3 ? null : g;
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
        return { x: c.x, y: g !== null ? g : c.y, z: c.z };
      }
    }
    return candidates[0]!;
  };

  const nearbyVehicle = (): Vehicle | null => {
    const match = findNearestVehicle(
      player.current,
      vehicles
        .filter((v) => v.active && !v.isExploded)
        .map((v) => ({ id: v.id, x: v.currentPos.x, y: v.currentPos.y, z: v.currentPos.z, v })),
    );
    return match ? match.v : null;
  };

  let hintEl: HTMLDivElement | null = null;
  if (!coarse) {
    hintEl = document.createElement('div');
    hintEl.className = 'hint';
    hintEl.textContent =
      'WASD: mover · Shift: correr · Espacio: saltar · J: ¡poc! · K / clic: disparar · R: recargar · Q: cambiar arma · E/F: auto · F3: depuración';
    document.body.appendChild(hintEl);
  }

  let gameStarted = false;
  let titleBackdropDirty = true;
  document.body.dataset.screen = 'title';
  const startScreen = new StartScreen({
    baseUrl: import.meta.env.BASE_URL,
    weaponModels,
    coarse,
    onJoin: async (name, character) => {
      const c = CHARACTERS.find((o) => o.id === character) ?? CHARACTERS[0];
      const model = await CatModel.load(import.meta.env.BASE_URL + c.model, c.height);
      const net = await connect(name, c.id);
      cat.root.removeFromParent();
      cat = model;
      stage.scene.add(cat.root);
      // En línea no hay ganado ni NPCs locales: jugadores, peatones del servidor, armas y autos.
      for (const a of life.livestock.animals) a.gone = true;
      syncLivestockColliders();
      document.body.dataset.mode = 'online';
      const spot = KATANA_SPOTS[net.welcome.katana]!;
      Object.assign(pickups.at(-1)!, cellCenter(grid, spot.col, spot.row));
      online = new OnlineSession(net, {
        scene: stage.scene,
        baseUrl: import.meta.env.BASE_URL,
        player,
        cat,
        vehicles,
        vehicleModels,
        pickups,
        weaponModels,
        life,
        effects,
        audio,
        drivingPose,
        groundBelow,
        weapon: () => arsenal.current,
        riding: () => activeVehicle,
        board,
        leaveCar: exitActiveVehicle,
        respawn: (p) => {
          Object.assign(arsenal, createArsenal());
          player.teleport(p);
          rig.snapTo(focus.set(p.x, p.y + PLAYER_CENTER_HEIGHT, p.z));
        },
        takePickup: (p) => takePickup(p, arsenal),
        shake: (amount) => addShake(juice, amount),
      });
    },
    onPlay: () => {
      gameStarted = true;
      document.body.dataset.screen = 'playing';
      input.clearLatches();
      audio.unlock();
      audio.playMaskSwitch();
    },
  });

  window.addEventListener('resize', () => {
    if (!gameStarted) titleBackdropDirty = true;
  });

  // Reinicio explícito y determinista al empezar cada cuadro: `drawCalls` cuenta todo lo dibujado
  // en el cuadro (sombras incluidas), sin depender del reinicio automático de Three.
  renderer.info.autoReset = false;
  let drawCalls = 0;
  let cityDrawCalls = 0;
  let steps = 0;
  const loop = new GameLoop({
    update(dt) {
      if (!gameStarted) {
        // En la pantalla de inicio se pausa la simulación para darle toda la GPU al trío 3D.
        input.clearLatches();
        return;
      }

      // Controles globales estilo Hotline Miami (siempre activos, incluso en muerte instantánea).
      if (input.consumePressed('mask') && !online) applyMask(nextMask(currentMask));
      if (input.consumePressed('hotlineMode') && !online) {
        toggleHotlineMode(run);
        audio.playMaskSwitch();
      }
      if (input.consumePressed('muteAudio')) {
        audio.unlock();
        audio.toggleMute();
      }
      // En línea el mundo es de todos: no se reinicia ni se congela.
      const restartPressed = input.consumePressed('restart') && !online;
      if (run.phase === 'dead') {
        if (restartPressed || input.consumePressed('reload')) {
          instantRestart();
        }
        lastJuiceOut = stepJuice(juice, dt);
        audio.setMusicState(0, true);
        return;
      }
      if (restartPressed) {
        instantRestart();
        return;
      }

      lastJuiceOut = stepJuice(juice, dt);
      if (lastJuiceOut.frozen && !online) {
        // Hitstop: congela la simulación unos milisegundos para enfatizar el impacto.
        return;
      }

      const banked = stepScore(score, dt);
      if (banked.bankedCombo >= 2) addFlash(juice, 0.28, 'combo');
      stepRunState(run, dt);
      audio.setMusicState(score.combo, false);
      executeCooldown = Math.max(0, executeCooldown - dt);

      world.timestep = dt;
      // Atrapado (H7): quieto hasta el *puff* que lo lleva a la comisaría.
      const frozen = caughtTimer > 0;
      // En pleno vuelo no se puede bajar.
      const interactPressed = input.consumePressed('interact') && !frozen && !activeVehicle?.airborne;
      const executePressed = input.consumePressed('execute') && !activeVehicle && !player.isStunned && !frozen;
      const throwPressed = input.consumePressed('throwWeapon') && !activeVehicle && !player.isStunned && !frozen;
      // Manejando no se pega: el toque se consume igual para que no quede guardado.
      const attackPressed = input.consumePressed('attack') && !activeVehicle && !player.isStunned && !frozen;

      // Ejecución en el suelo (X o J cerca de un NPC derribado/mareado).
      let didExecute = false;
      if ((executePressed || attackPressed) && executeCooldown <= 0) {
        const execId = life.executeNear({ x: player.current.x, z: player.current.z }, EXECUTION.reach);
        if (execId) {
          didExecute = true;
          executeCooldown = EXECUTION.cooldown;
          punches++;
        }
      }

      const combo = stepAttack(player.attack, attackPressed && !didExecute, dt);
      if (combo && online) {
        punches++;
        online.punch(combo === 2);
      } else if (combo) {
        punches++;
        const m = MASKS[currentMask];
        const hitId = life.punch(
          { x: player.current.x, z: player.current.z, facing: player.loco.facing },
          combo,
          { reachMult: m.meleeReachMult, lethal: m.lethalMelee },
        );
        if (!hitId) {
          life.beachVolleyball.kickNear(player.current.x, player.current.z, player.loco.facing);
        }
      }

      // Lanzamiento de arma (G / clic derecho): derriba a distancia y deja el arma en el suelo.
      // Con la molotov, lanzar el arma es lanzarla encendida.
      const lobPressed = throwPressed && WEAPONS[arsenal.current].kind === 'thrown';
      if (throwPressed && !disarmed && !lobPressed && !online) {
        const c = player.current;
        const aim = forcedAim ?? pointerOnGround(c.y);
        const wId = arsenal.current;
        const ammoSnap = { ...arsenal.ammo[wId] };
        const dir = life.throwWeapon({ x: c.x, y: c.y, z: c.z, facing: player.loco.facing }, wId, aim, ammoSnap);
        player.face(Math.atan2(dir.dirX, dir.dirZ));
        audio.playThrow();
        if (arsenal.owned.length > 1) {
          arsenal.owned = arsenal.owned.filter((id) => id !== wId);
          arsenal.current = arsenal.owned[0]!;
          arsenal.reloading = 0;
        } else {
          disarmed = true;
        }
      }

      // Recoger arma lanzada del suelo al pasar por encima.
      if (!activeVehicle) {
        const picked = life.throwables.tryPickup(player.current);
        if (picked) {
          if (!arsenal.owned.includes(picked.weapon)) giveWeapon(arsenal, picked.weapon);
          arsenal.current = picked.weapon;
          arsenal.ammo[picked.weapon] = { mag: picked.mag, reserve: picked.reserve };
          arsenal.reloading = 0;
          disarmed = false;
          effects.stars(picked.x, player.current.y + 0.6, picked.z, 4);
        }
      }

      // Armas (H6): manejando, mareado o desarmado no se dispara (el toque se consume igual).
      const canShoot = !activeVehicle && !player.isStunned && !frozen && !disarmed;
      const shootPressed = input.consumePressed('shoot');
      const shot = stepArsenal(
        arsenal,
        {
          shoot: canShoot && (shootPressed || lobPressed || input.isHeld('shoot')),
          reload: !disarmed && input.consumePressed('reload'),
          switchWeapon: !disarmed && input.consumePressed('switchWeapon'),
        },
        dt,
      );
      if (shot === 'fired') {
        const c = player.current;
        const aim = forcedAim ?? pointerOnGround(c.y);
        const weapon = WEAPONS[arsenal.current];
        const from = { x: c.x, y: c.y, z: c.z, facing: player.loco.facing };
        const dir = weapon.kind === 'melee' ? life.slash(from, weapon, aim) : life.shoot(from, weapon, aim);
        player.face(Math.atan2(dir.dirX, dir.dirZ));
        player.kickBack(dir.dirX, dir.dirZ, weapon);
        online?.shoot(weapon.id, dir);
      } else if (shot === 'click') {
        effects.word('click', player.current.x, player.current.y + 1.3, player.current.z);
      }
      // Cañón del tanque: dispara hacia donde mira el casco (en línea no: el servidor no lo conoce).
      cannonCooldown = Math.max(0, cannonCooldown - dt);
      const cannon = online || frozen || activeVehicle?.isExploded ? undefined : activeVehicle?.spec.cannon;
      if (activeVehicle && cannon && cannonCooldown === 0 && (shootPressed || input.isHeld('shoot'))) {
        cannonCooldown = cannon.cooldown;
        const { currentPos: p, yaw, body } = activeVehicle;
        const [sx, sz] = [Math.sin(yaw), Math.cos(yaw)];
        const from = { x: p.x + sx * (cannon.muzzle - 0.56), y: p.y - activeVehicle.restHeight + 0.6, z: p.z + sz * (cannon.muzzle - 0.56), facing: yaw };
        life.shoot(from, WEAPONS.bazooka, { x: from.x + sx, z: from.z + sz });
        const kick = body.mass() * cannon.kick;
        body.applyImpulse({ x: -sx * kick, y: 0, z: -sz * kick }, true);
      }
      for (const box of online ? [] : stepPickups(pickups, activeVehicle ? null : player.current, arsenal, dt)) {
        disarmed = false;
        life.incidents.emit({ type: 'pickup_taken', x: box.x, z: box.z, time: life.now, actor: 'player', target: box.id, detail: box.weapon });
      }

      // Tráfico, peatones y ganado antes de la física (el tráfico y el ganado fijan sus poses cinemáticas).
      const pv = player.loco.velocity;
      life.step(
        dt,
        {
          x: player.current.x,
          z: player.current.z,
          onFoot: !activeVehicle,
          speed: activeVehicle ? Math.abs(activeVehicle.speed) : Math.hypot(pv.x, pv.z),
          vehicle: activeVehicle,
        },
      );
      syncLivestockColliders();

      // Impactos de balas en muros o autos (chispas) y explosiones de la bazuca.
      for (const hit of life.projectileHits) {
        if (WEAPONS[hit.weapon].kind === 'thrown') continue;
        if (WEAPONS[hit.weapon].burstRadius > 0) effects.explosion(hit.x, player.current.y + 0.55, hit.z);
        else if (hit.targets.length === 0) effects.spark(hit.x, player.current.y + 0.62, hit.z);
      }

      online?.step(dt);
      const toggleCar = interactPressed && !online;
      if (interactPressed && online) online.interact(nearbyVehicle());
      if (!activeVehicle) {
        const near = nearbyVehicle();
        if (toggleCar && caughtTimer === 0 && near) {
          // Si tiene conductor NPC, lo sacamos a la calle: querrá recuperarlo.
          if (near.occupiedBy === 'npc') life.steal(near, pickExitPoint(near));
          board(near);
        } else {
          player.update(input, rig.yaw, dt, MASKS[currentMask].speedMult);
        }
        updateVehicles(dt, null, null);
      } else {
        if (toggleCar) {
          exitActiveVehicle();
          updateVehicles(dt, null, null);
        } else {
          const frame = input.read();
          const driveInput = frozen
            ? buildDriveInput({ x: 0, y: 0 }, false, true, true)
            : buildDriveInput(frame.move, input.isHeld('accelerate'), input.isHeld('brake'), input.isHeld('jump'));
          const moving = !frozen && Math.hypot(frame.move.x, frame.move.y) > 0.15;
          updateVehicles(dt, passenger ? null : activeVehicle, driveInput, moving ? screenToGround(frame.move, rig.yaw) : null);
          if (activeVehicle.spec.flies) rig.setTargetViewHeight(activeVehicle.airborne ? FLY_VIEW_HEIGHT : DRIVE_VIEW_HEIGHT);
        }
      }

      // Guardamos velocidades previas al paso físico para resolver choques arcade sin perder el impacto.
      preStepVels.clear();
      for (const v of vehicles) {
        if (!v.active) continue;
        if (v.ai) {
          const yaw = v.yaw;
          preStepVels.set(v.id, { vx: Math.sin(yaw) * v.speed, vz: Math.cos(yaw) * v.speed });
        } else {
          const lv = v.body.linvel();
          preStepVels.set(v.id, { vx: lv.x, vz: lv.z });
        }
      }

      world.step();

      for (const v of vehicles) {
        if (!v.active) continue;
        v.syncFromPhysics();
        if (v.currentPos.y < FALL_LIMIT && !v.ai && !online) v.respawn();
      }

      // Colisiones vehículo-vehículo (respuesta proporcional al impacto; las motos casi no saltan).
      const collisionBodies: VehicleCollisionBody[] = [];
      for (const v of vehicles) {
        if (!v.active) continue;
        const vel = preStepVels.get(v.id) ?? { vx: 0, vz: 0 };
        collisionBodies.push({
          id: v.id,
          kind: v.kind,
          mass: v.spec.mass,
          x: v.currentPos.x,
          y: v.currentPos.y,
          z: v.currentPos.z,
          yaw: v.yaw,
          halfWidth: v.spec.width * 0.5,
          halfLength: v.spec.length * 0.5,
          vx: vel.vx,
          vz: vel.vz,
          ai: v.ai,
        });
      }
      crashedThisStep.clear();
      for (const crash of vehicleCollisions.detect(collisionBodies, dt)) {
        const va = vehicles.find((o) => o.id === crash.aId);
        const vb = vehicles.find((o) => o.id === crash.bId);
        if (!va || !vb) continue;
        crashedThisStep.add(va.id);
        crashedThisStep.add(vb.id);
        if (va.ai) life.releaseFromTraffic(va);
        if (vb.ai) life.releaseFromTraffic(vb);
        if (crash.launchA) va.launchCrash(crash.launchA);
        if (crash.launchB) vb.launchCrash(crash.launchB);

        // Abolladuras y daño progresivo en ambos vehículos del choque.
        const applyPairDamage = (self: Vehicle, other: Vehicle): void => {
          const cd = computeVehicleCrashDamage(crash.intensity, self.spec.mass, other.spec.mass, self.spec);
          const localPt = worldPointToVehicleLocal(
            crash.x,
            crash.y,
            crash.z,
            self.currentPos.x,
            self.currentPos.y,
            self.currentPos.z,
            self.yaw,
          );
          const dx = self.currentPos.x - crash.x;
          const dz = self.currentPos.z - crash.z;
          const localIn = worldDirToVehicleLocal(dx, 0.08, dz, self.yaw);
          const impact = {
            damage: cd.damage,
            lx: localPt.x,
            ly: localPt.y,
            lz: localPt.z,
            nx: localIn.x,
            ny: localIn.y,
            nz: localIn.z,
            radius: cd.radius,
            depth: cd.depth,
          };
          if (online) return online.impact(self, impact);
          const res = self.applyImpact(impact);
          if (res.justIgnited) {
            life.incidents.emit({
              type: 'vehicle_burning',
              x: self.currentPos.x,
              z: self.currentPos.z,
              time: life.now,
              target: self.id,
            });
          }
          if (res.justExploded) triggerVehicleExplosion(self);
        };
        applyPairDamage(va, vb);
        applyPairDamage(vb, va);

        life.incidents.emit({
          type: 'vehicle_crash',
          x: crash.x,
          z: crash.z,
          time: life.now,
          actor: crash.aId,
          target: crash.bId,
          detail: crash.kind,
        });
      }

      // Choques contra muros, casas u otros obstáculos fijos: abollan y dañan el vehículo.
      for (const v of vehicles) {
        if (!v.active || v.ai || v.isExploded || crashedThisStep.has(v.id) || v.damage.wallCooldown > 0) continue;
        const pre = preStepVels.get(v.id);
        if (!pre) continue;
        const lv = v.body.linvel();
        const wallImpact = computeWallImpact(pre.vx, pre.vz, lv.x, lv.z, v.yaw, v.spec);
        if (!wallImpact) continue;
        v.damage.wallCooldown = VEHICLE_DAMAGE.wallImpactCooldown;
        const res = online ? null : v.applyImpact(wallImpact);
        online?.impact(v, wallImpact);
        effects.spark(v.currentPos.x, v.currentPos.y + 0.35, v.currentPos.z);
        effects.dust(v.currentPos.x, Math.max(0.1, v.currentPos.y - 0.2), v.currentPos.z);
        if (v === activeVehicle) {
          addShake(juice, 0.34);
          audio.playCrash(0.65);
        }
        if (res?.justIgnited) {
          life.incidents.emit({
            type: 'vehicle_burning',
            x: v.currentPos.x,
            z: v.currentPos.z,
            time: life.now,
            target: v.id,
          });
        }
        if (res?.justExploded) triggerVehicleExplosion(v);
      }

      // Avanza temporizadores de fuego → explosión y emite humo/fuego desde el motor.
      for (const v of vehicles) {
        if (!v.active) continue;
        // En línea la explosión la decide el servidor: aquí el fuego solo se ve.
        if (online && v.damage.stage === 'burning') v.damage.burnTimer = Math.max(v.damage.burnTimer, dt * 2);
        if (v.stepDamage(dt)) {
          triggerVehicleExplosion(v);
        }
        const stage = v.damage.stage;
        if (stage === 'intact') continue;
        if (stage === 'exploded' && v.damage.wreckSmokeTimer <= 0) continue;

        const period =
          stage === 'burning'
            ? 0.075
            : stage === 'smoke_heavy'
              ? 0.13
              : stage === 'smoke_light'
                ? 0.24
                : 0.32;
        const acc = (smokeTimers.get(v.id) ?? 0) + dt;
        if (acc >= period) {
          smokeTimers.set(v.id, acc - period);
          const ep = v.engineWorldPosition();
          if (stage === 'burning') {
            const urgency = 1 - v.damage.burnTimer / VEHICLE_DAMAGE.burnDuration;
            effects.engineFire(ep.x, ep.y, ep.z, urgency);
          } else {
            effects.engineSmoke(ep.x, ep.y, ep.z, stage !== 'smoke_light');
          }
        } else {
          smokeTimers.set(v.id, acc);
        }
      }

      // Props rompibles al chocar con un vehículo.
      const brokenNow = breakableLamps.step(
        dt,
        // Lo que pasa volando por encima no rompe nada.
        collisionBodies.filter((b) => b.y < 3).map((b) => ({
          x: b.x,
          z: b.z,
          vx: b.vx,
          vz: b.vz,
          speed: Math.hypot(b.vx, b.vz),
          halfWidth: b.halfWidth,
          halfLength: b.halfLength,
          yaw: b.yaw,
        })),
      );
      for (const prop of brokenNow) {
        const col = lampColliders.get(prop.id);
        if (col) {
          world.removeCollider(col, false);
          lampColliders.delete(prop.id);
        }
        effects.stars(prop.x, prop.y + prop.fxHeight, prop.z, 5);
        addShake(juice, 0.22);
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

      if (frozen) {
        caughtTimer -= dt;
        if (caughtTimer <= 0) {
          caughtTimer = 0;
          finishCaught();
        }
      }

      steps++;
    },
    render(alpha, frameSeconds) {
      if (!gameStarted) {
        if (!titleBackdropDirty) return;
        titleBackdropDirty = false;
        renderer.info.reset();
        focus.set(layout.spawn.x, layout.spawn.y * 0.6 + PLAYER_CENTER_HEIGHT, layout.spawn.z);
        rig.snapTo(focus);
        stage.followShadow(focus);
        renderer.render(stage.scene, rig.camera);
        return;
      }
      renderer.info.reset();
      for (let i = 0; i < vehicleModels.length; i++) {
        const v = vehicles[i]!;
        const { x, y, z } = v.currentPos;
        const depth = waterDepthAt(sea, x, z);
        if (v.airborne) vehicleModels[i]!.sync(alpha, 0, depth > 0 ? SEA_SURFACE_Y : groundBelow(x, y - v.restHeight, z));
        else vehicleModels[i]!.sync(alpha, depth);
      }
      const drivers: SeatedDriver[] = [];
      vehicles.forEach((v, i) => {
        // Con techo cerrado el conductor no se ve.
        const ped = v.spec.hasRoof ? null : life.driverOf(v);
        const root = vehicleModels[i]!.root;
        if (ped) drivers.push({ ped, seat: vehicleModels[i]!.seatPosition(new THREE.Vector3()), quaternion: root.quaternion, pose: drivingPose(v) });
      });
      pedRenderer.sync(life.peds, drivers, renderPos, PED_VIEW_RADIUS, frameSeconds);
      const fixedGround = (x: number, z: number): number => {
        const key = `${x},${z}`;
        let y = boxGround.get(key);
        if (y === undefined) {
          y = groundBelow(x, 5, z) ?? 0;
          boxGround.set(key, y);
        }
        return y;
      };
      weaponRenderer.update(life.projectiles.items, pickups, fixedGround, frameSeconds);
      online?.render(frameSeconds);
      const burning: BurningBody[] = online?.burningBodies() ?? [];
      for (const p of life.peds.peds) {
        if (p.burning > 0) burning.push({ x: p.x, y: p.y, z: p.z, facing: p.facing, size: p.species.size, lying: isDown(p) });
      }
      for (const a of life.livestock.animals) {
        if (a.burning > 0 && !a.gone) burning.push({ x: a.x, y: a.y, z: a.z, facing: a.yaw, size: 1, lying: false });
      }
      fireRenderer.update(life.fire.patches, burning, fixedGround, frameSeconds);
      fireSmoke += frameSeconds;
      if (fireSmoke > 0.2) {
        fireSmoke = 0;
        for (const f of life.fire.patches) effects.engineSmoke(f.x, fixedGround(f.x, f.z) + 0.7, f.z, false);
        for (const b of burning) effects.engineSmoke(b.x, b.y + (b.lying ? 0.3 : 0.9), b.z, false);
      }
      thrownRenderer.update(life.throwables.items, frameSeconds);
      weaponHud.update(arsenal);
      wantedHud.update(life.wanted.level, searching(life.wanted));
      wantedHud.tick(frameSeconds);
      // Con la molotov recién lanzada, la mano queda vacía hasta sacar la siguiente.
      const emptyHand = WEAPONS[arsenal.current].kind === 'thrown' && arsenal.ammo[arsenal.current].mag === 0;
      const heldId = activeVehicle || disarmed || emptyHand || online?.dead ? null : arsenal.current;
      cat.hold(heldId && weaponModels[heldId], heldId);
      cat.setRecoil(activeVehicle ? 0 : player.recoilIntensity);

      const canExecute =
        !activeVehicle &&
        run.phase === 'playing' &&
        life.findExecutable(player.current.x, player.current.z, EXECUTION.reach) !== null;
      hotlineHud.update({
        score,
        mask: currentMask,
        run,
        muted: audio.isMuted,
        canExecute,
        flash: lastJuiceOut.flash,
        flashKind: lastJuiceOut.flashKind,
      });

      const { previous: a, current: b } = player;
      renderPos.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      const facing = player.previousFacing + wrapAngle(player.currentFacing - player.previousFacing) * alpha;

      effects.update(frameSeconds);
      cat.root.scale.setScalar(1);
      if (activeVehicle) {
        // Si el vehículo tiene techo cerrado, ocultamos al gatito dentro de la cabina.
        cat.root.visible = !activeVehicle.spec.hasRoof;
        const vm = vehicleModels[vehicles.indexOf(activeVehicle)];
        if (vm) {
          cat.root.quaternion.copy(vm.root.quaternion);
          vm.seatPosition(cat.root.position, passenger);
        } else {
          cat.root.rotation.set(0, facing, 0);
          cat.root.position.copy(renderPos);
        }
        cat.setDriving(drivingPose(activeVehicle));
        cat.animate('idle', 0, frameSeconds, PLAYER_LOCOMOTION.walkSpeed, PLAYER_LOCOMOTION.runSpeed);
        shadow.mesh.visible = false;
        // En vuelo mira a media altura: entran la avioneta y su sombra.
        focus.set(cat.root.position.x, activeVehicle.airborne ? cat.root.position.y * 0.5 + 0.9 : cat.root.position.y + 0.4, cat.root.position.z);
      } else {
        cat.setDriving(null);
        cat.root.visible = true;
        cat.root.position.copy(renderPos);
        layDown(cat.root, facing, online?.dead ?? false);
        // Golpe (greybox hasta el clip `punch`): estocada corta al frente con un aplastadito.
        const swing = player.attack.swing / PLAYER_ATTACK.swingTime;
        if (swing > 0) {
          const bump = Math.sin(swing * Math.PI);
          cat.root.position.x += Math.sin(facing) * bump * 0.18;
          cat.root.position.z += Math.cos(facing) * bump * 0.18;
          cat.root.scale.set(1 + bump * 0.1, 1 - bump * 0.08, 1 + bump * 0.1);
        }
        // Mareado: se tambalea y le salen estrellitas.
        if (player.isStunned && !online?.dead) {
          const k = player.stun.timer / player.stun.total;
          cat.root.rotation.z = Math.sin(performance.now() / 70) * 0.2 * k;
          stunStars -= frameSeconds;
          if (stunStars <= 0) {
            stunStars = 0.3;
            effects.stars(renderPos.x, renderPos.y + 1.1, renderPos.z, 2);
          }
        }
        if (online && !online.dead) hopOnOneLeg(cat.root, online.lost, player.loco.anim);
        const v = player.loco.velocity;
        cat.animate(player.loco.anim, Math.hypot(v.x, v.z), frameSeconds, PLAYER_LOCOMOTION.walkSpeed, PLAYER_LOCOMOTION.runSpeed);
        shadow.mesh.visible = true;
        shadow.update(renderPos.x, renderPos.y, renderPos.z, groundBelow(renderPos.x, renderPos.y, renderPos.z), facing);
        // La cámara sigue a media altura del gatito, sin rebotar con cada salto pequeño.
        focus.set(renderPos.x, renderPos.y * 0.6 + PLAYER_CENTER_HEIGHT, renderPos.z);
      }

      if (online) pedRenderer.drawPlayers(online.cats());

      // Pistas contextuales (táctil y escritorio).
      const near = !activeVehicle ? nearbyVehicle() : null;
      touch.setActionLabel(online?.canSteal ? '¡Robar!' : near ? (near.occupiedBy !== 'none' && !online ? 'Robar' : 'Subir') : 'Acción');
      if (hintEl) {
        hintEl.textContent = activeVehicle
          ? passenger
            ? `${activeVehicle.spec.name} · vas de pasajero · E/F: bajar${activeVehicle.spec.flies ? ' (en tierra)' : ''}`
            : activeVehicle.spec.flies
              ? `${activeVehicle.spec.name} · WASD: volar hacia allá · Soltar: aterrizar · E/F: bajar (en tierra)`
              : `${activeVehicle.spec.name}${activeVehicle.spec.cannon && !online ? ' · Clic izq/K: cañón' : ''} · W/S: acelerar/frenar · A/D: girar · Espacio: derrape · E/F: bajar`
          : near
            ? online && near.occupiedBy !== 'none'
              ? `E / F: ir de pasajero en ${near.spec.name} · dos veces seguidas: robar`
              : `E / F: ${near.occupiedBy !== 'none' ? 'robar' : 'subir a'} ${near.spec.name}`
            : online
              ? 'WASD: mover · Shift: correr · Clic izq/K: disparar · J: golpear · R: recargar · Q: cambiar arma · E/F: autos'
              : 'WASD: mover · Clic izq/K: disparar · Clic der/G: lanzar arma · J/X: golpear/ejecutar · C/Alt: explorar cámara · M: máscara · H: modo letal · V: audio';
      }

      // Cámara Look-Ahead estilo Hotline Miami + Screen Shake.
      // Con el dedo no: la cámara saltaría en cada toque.
      const lookAim = !activeVehicle ? (forcedAim ?? (input.touchAim ? null : pointerOnGround(renderPos.y))) : null;
      if (lookAim) {
        const offset = computeLookAhead(
          lookAim.x - renderPos.x,
          lookAim.z - renderPos.z,
          input.isHeld('lookAhead'),
        );
        rig.setLookOffset(offset.x, offset.z);
      } else {
        rig.setLookOffset(0, 0);
      }
      rig.setShakeOffset(lastJuiceOut.shakeX, lastJuiceOut.shakeZ);

      worldProps.update(frameSeconds);
      for (const prop of breakableLamps.props) {
        if (!prop.broken) continue;
        const sx = Math.sin(prop.fallYaw) * prop.slide;
        const sz = Math.cos(prop.fallYaw) * prop.slide;
        lampPos.set(prop.x + sx, prop.y + 0.08, prop.z + sz);
        lampOrigQuat.setFromAxisAngle(lampUp, prop.rotY);
        lampAxis.set(Math.cos(prop.fallYaw), 0, -Math.sin(prop.fallYaw));
        lampTiltQuat.setFromAxisAngle(lampAxis, prop.pitch);
        lampQuat.multiplyQuaternions(lampTiltQuat, lampOrigQuat);
        city.setInstanceMatrix(prop.piece, prop.index, lampMat.compose(lampPos, lampQuat, lampScale));
      }
      rig.follow(focus, frameSeconds);
      stage.followShadow(focus);
      worldProps.cull(rig.camera);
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
        peds: `${life.peds.peds.length} (${pedRenderer.meshCount} calls)`,
        cars: `${life.traffic.cars.size} · cruces ${life.traffic.reservations.size}`,
        fx: effects.active,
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
    modelHeight: () => cat.size.y,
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
        driver: life.driverOf(v)?.id ?? null,
        speed: v.speed,
        airborne: v.airborne,
        hp: v.damage.hp,
        maxHp: v.damage.maxHp,
        damageStage: v.damage.stage,
        dents: v.damage.dents.length,
      })),
    cameraViewHeight: () => rig.currentViewHeight,
    pedestrians: () =>
      life.peds.peds.map((p) => ({
        id: p.id,
        species: p.species.id,
        personality: p.personality.id,
        x: p.x,
        y: p.y,
        z: p.z,
        anim: life.peds.anim(p),
        reaction: p.reaction,
        stolenCar: p.stolenCar,
        hp: p.hp,
        maxHp: p.maxHp,
        wounded: p.wounded,
        bulletMarks: p.bulletMarks.length,
        burning: p.burning,
        burns: p.burns,
        lost: [...p.lost],
      })),
    livestock: () =>
      life.livestock.animals.map((a) => ({
        id: a.id,
        species: a.species,
        x: a.x,
        y: a.y,
        z: a.z,
        activity: a.activity,
        reaction: a.reaction,
        hp: a.hp,
        maxHp: a.maxHp,
        gone: a.gone,
      })),
    traffic: () =>
      [...life.traffic.cars.values()].map((c) => {
        const pose = life.traffic.pose(c);
        return {
          id: c.id,
          x: pose.x,
          z: pose.z,
          speed: c.speed,
          waitingFor: c.waitingFor,
          blocked: c.blocked,
          lateral: c.lateral,
          route: c.route.slice(0, 4).map((m) => m.key),
        };
      }),
    incidents: () => [...life.incidents.recent()],
    fires: () => life.fire.patches.map((f) => ({ ...f })),
    face: (angle) => player.face(angle),
    playerStunned: () => player.isStunned,
    punches: () => punches,
    weapons: () => ({
      current: arsenal.current,
      owned: [...arsenal.owned],
      ammo: structuredClone(arsenal.ammo),
      reloading: arsenal.reloading,
    }),
    projectiles: () => life.projectiles.items.filter((p) => p.active).map((p) => ({ weapon: p.weapon, x: p.x, z: p.z })),
    pickups: () =>
      pickups.map((p) => ({ id: p.id, kind: p.kind, weapon: p.weapon, x: p.x, z: p.z, available: p.respawnIn === 0 })),
    aimAt: (x, z) => {
      forcedAim = x === null ? null : { x, z: z ?? 0 };
    },
    giveWeapon: (id) => giveWeapon(arsenal, id),
    wanted: () => ({
      level: life.wanted.level,
      points: life.wanted.points,
      seen: life.policeSees,
      hidden: life.playerHidden,
      unseen: life.wanted.unseen,
      searching: searching(life.wanted),
    }),
    police: () => ({
      officers: life.police.officers().map((p) => ({
        id: p.id,
        x: p.x,
        z: p.z,
        reaction: p.reaction,
        chasing: p.plan === 'chase',
        species: p.species.id,
        weapon: p.weapon,
      })),
      cars: [...life.police.cars].flatMap((id) => {
        const car = life.traffic.cars.get(id);
        if (!car) return [];
        const pose = life.traffic.pose(car);
        return [{ id, x: pose.x, z: pose.z, speed: car.speed }];
      }),
      lastSeen: life.police.lastSeen ? { ...life.police.lastSeen } : null,
    }),
    setWanted: (level) => life.setWanted(level),
    caught: () => life.caughtCount,
    station: () => ({ ...layout.station }),
    beachBalls: () =>
      life.beachVolleyball.balls.map((b) => ({
        id: b.id,
        courtIndex: b.courtIndex,
        x: b.x,
        y: b.y,
        z: b.z,
        state: b.state,
        rallyCount: b.rallyCount,
      })),
    hotline: () => ({
      score: score.score,
      combo: score.combo,
      maxCombo: score.maxCombo,
      rank: computeRank(score.score),
      mask: currentMask,
      hotlineMode: run.hotlineMode,
      phase: run.phase,
      restarts: run.restarts,
      thrownCount: life.throwables.items.length,
      disarmed,
      muted: audio.isMuted,
      lookOffset: rig.currentLookOffset,
    }),
    setMask: (mask) => applyMask(mask),
    toggleHotlineMode: () => toggleHotlineMode(run),
    instantRestart,
    online: () => online?.debug() ?? null,
    startScreenOpen: () => startScreen.isOpen,
    startGame: () => startScreen.dismiss(),
    placePedestrian: (x, z) => {
      const p = life.peds.peds.find((o) => o.role === 'civilian' && o.reaction === 'none' && o.activity !== 'sit');
      if (!p) return null;
      Object.assign(p, { x, z, path: [], finalTarget: null, activity: 'idle', timer: 5, crossing: false });
      return p.id;
    },
  };

  await startScreen.ready;
  document.body.dataset.ready = 'true';
}

boot().catch((err: unknown) => {
  console.error(err);
  showMessage('¡Ups! La maqueta no pudo cargar.');
});
