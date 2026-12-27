import * as THREE from 'three';
import type { HotlineAudio } from '../core/audio';
import { wrapAngle } from '../core/math';
import { DISMEMBER, WOUND } from '../data/combat';
import { POPULATION, SPECIES } from '../data/npcs';
import { CHARACTERS, ONLINE } from '../data/online';
import { WEAPONS, type WeaponId } from '../data/weapons';
import type { Player } from '../entities/player';
import type { Vehicle } from '../entities/vehicle';
import { Avatar } from '../render/avatar';
import type { CatModel, DrivingPoseInput } from '../render/cat-model';
import type { CozyEffects } from '../render/effects';
import type { BurningBody } from '../render/fire-renderer';
import type { PlayerCat, Wounds } from '../render/pedestrian-renderer';
import type { VehicleModel } from '../render/vehicle-model';
import { stunPlayer } from '../systems/combat';
import type { Pickup } from '../systems/pickups';
import { computeExplosionVehicleEffects, type VehicleImpactInput } from '../systems/vehicle-damage';
import { OnlineHud } from '../ui/online-hud';
import type { CityLife } from '../world/city-life';
import type { Connection } from './connection';
import { PoseBuffer, ServerClock, mixCar, mixFoot, type FootPose } from './interp';
import { ANIMS, ZONES, type CarPose, type How, type PlayerInfo, type PlayerSnap, type ServerMsg } from './protocol';

/** Segundos entre envíos de la propia posición. */
const SEND_PERIOD = 0.05;
/** Mientras espera que le den un auto para chocarlo, no lo pide de nuevo antes de esto (s). */
const CLAIM_PERIOD = 0.3;

const HOW: Record<How, string> = {
  pistol: 'con la pistola',
  ak47: 'con la AK-47',
  bazooka: 'con la bazuca',
  molotov: 'con fuego',
  katana: 'con la katana',
  punch: 'a golpes',
  bonk: 'a golpes',
  car: 'con un auto',
  boom: 'con una explosión',
  water: 'en el agua',
};

/** Lo que el juego le presta a la sesión en línea. */
export interface OnlineGame {
  readonly scene: THREE.Scene;
  readonly baseUrl: string;
  readonly player: Player;
  readonly cat: CatModel;
  readonly vehicles: readonly Vehicle[];
  readonly vehicleModels: readonly VehicleModel[];
  readonly pickups: Pickup[];
  readonly weaponModels: Record<WeaponId, THREE.Group>;
  readonly life: CityLife;
  readonly effects: CozyEffects;
  readonly audio: HotlineAudio;
  drivingPose(v: Vehicle): DrivingPoseInput;
  groundBelow(x: number, feetY: number, z: number): number | null;
  weapon(): WeaponId;
  /** Vehículo en el que va, al volante o de pasajero. */
  riding(): Vehicle | null;
  board(v: Vehicle, passenger: boolean): void;
  leaveCar(): void;
  /** Aparece a pie en `p` con el arsenal inicial. */
  respawn(p: { x: number; y: number; z: number }): void;
  takePickup(p: Pickup): void;
  shake(amount: number): void;
}

/** Heridas visibles y tiempo hasta la próxima gota de sangre. */
interface Body extends Wounds {
  bleedIn: number;
}

interface Remote {
  readonly info: PlayerInfo;
  readonly avatar: Avatar;
  readonly poses: PoseBuffer<FootPose>;
  snap: PlayerSnap | null;
  readonly body: Body;
  /** Dónde se lo dibuja ahora. */
  x: number;
  y: number;
  z: number;
}

interface NetCar {
  readonly v: Vehicle;
  sim: number | null;
  driver: number | null;
  passengers: number[];
  readonly poses: PoseBuffer<CarPose>;
  sent: CarPose | null;
  claimedAt: number;
}

/**
 * Partida en línea: envía lo que hace el jugador y aplica lo que decide el servidor. Cada auto lo simula un solo
 * cliente (`sim`); para los demás es un cuerpo cinemático que sigue las poses que llegan.
 */
export class OnlineSession {
  /** El jugador cayó y espera reaparecer. */
  dead = false;
  private readonly me: number;
  private readonly hud = new OnlineHud();
  private readonly clock = new ServerClock();
  private readonly remotes = new Map<number, Remote>();
  private readonly cars: NetCar[];
  private epoch = 0;
  private sendIn = 0;
  private time = 0;
  private burning = false;
  private hp: number = ONLINE.maxHp;
  private readonly body = newBody();
  private respawnIn = 0;
  /** Primer toque sobre un auto con conductor: espera el segundo hasta que se acaba el tiempo. */
  private tap: { car: number; left: number } | null = null;
  private readonly seat = new THREE.Vector3();

  constructor(
    private readonly net: Connection,
    private readonly g: OnlineGame,
  ) {
    const w = net.welcome;
    this.me = w.id;
    this.cars = w.cars.map((c, i) => {
      const v = g.vehicles[i]!;
      v.setAi(true);
      v.setPose(c.pose);
      if (c.exploded) v.damage.stage = 'exploded';
      else v.applyImpact({ damage: v.damage.maxHp - c.hp, lx: 0, ly: 0, lz: 0, nx: 0, ny: 0, nz: 0, radius: 0, depth: 0 });
      v.occupiedBy = c.driver === null ? 'none' : 'player';
      return { v, sim: c.sim, driver: c.driver, passengers: c.passengers, poses: new PoseBuffer(mixCar), sent: null, claimedAt: -1 };
    });
    g.pickups.forEach((p, i) => (p.respawnIn = w.pickups[i] ? 0 : p.respawn));
    for (const [x, z, ttl] of w.fires) this.fire(x, z, ttl);
    for (const p of w.players) this.add(p);
    g.life.remoteTargets = [];
    this.hud.setHp(this.hp);
    net.listen(
      (m) => this.receive(m),
      () => {
        sessionStorage.setItem('ccc-notice', 'Se cortó la conexión con el servidor.');
        location.reload();
      },
    );
  }

  /** Antes de `world.step()`: mueve los autos ajenos y envía lo propio. */
  step(dt: number): void {
    this.time += dt;
    if (this.dead) {
      this.respawnIn = Math.max(0, this.respawnIn - dt);
      this.hud.setDown(`¡Caíste!\nReapareces en ${Math.ceil(this.respawnIn)}`);
    }
    const at = this.clock.renderTime(performance.now() / 1000);
    for (const c of this.cars) {
      const pose = c.v.ai ? c.poses.at(at) : null;
      if (pose) c.v.driveRemote(pose, dt);
    }
    if (this.tap && (this.tap.left -= dt) <= 0) {
      const { car } = this.tap;
      this.tap = null;
      const c = this.cars[car]!;
      if (c.driver !== null && c.passengers.length + 1 >= c.v.spec.seats) this.hud.say('No queda lugar: toca dos veces para robarlo');
      else this.enter(car, false);
    }
    this.claimNearby();
    this.sendIn -= dt;
    if (this.sendIn <= 0) this.sendState();
  }

  shoot(weapon: WeaponId, dir: { dirX: number; dirZ: number }): void {
    // La botella cae donde calculó el juego: es el proyectil recién lanzado.
    const last = this.g.life.projectiles.items.reduce((a, b) => (b.seq > a.seq ? b : a));
    this.sendState();
    this.net.send({ t: 'shoot', w: weapon, dx: dir.dirX, dz: dir.dirZ, range: last.range });
  }

  punch(heavy: boolean): void {
    this.sendState();
    this.net.send({ t: 'punch', heavy, f: this.g.player.loco.facing });
  }

  /**
   * Pide subir al auto o bajar del actual; ocurre cuando el servidor lo confirma. Si el auto tiene conductor,
   * un toque sube de pasajero y dos seguidos lo roban.
   */
  interact(near: Vehicle | null): void {
    if (this.dead) return;
    if (this.g.riding()) {
      this.sendState();
      this.net.send({ t: 'exit' });
    } else if (this.tap) {
      this.enter(this.tap.car, true);
      this.tap = null;
    } else if (near) {
      const car = this.g.vehicles.indexOf(near);
      if (this.cars[car]!.driver === null) this.enter(car, false);
      else this.tap = { car, left: ONLINE.doubleTap };
    }
  }

  /** ¿Un segundo toque ahora robaría el auto? */
  get canSteal(): boolean {
    return this.tap !== null;
  }

  private enter(car: number, steal: boolean): void {
    this.sendState();
    this.net.send({ t: 'enter', car, steal });
  }

  /** Un choque abolló un auto: lo informa quien lo simula y se aplica al volver del servidor. */
  impact(v: Vehicle, hit: VehicleImpactInput): void {
    const car = this.g.vehicles.indexOf(v);
    if (this.cars[car]?.sim === this.me) this.net.send({ t: 'impact', car, hit });
  }

  /** Dibuja a los demás jugadores y a los peatones. */
  render(dt: number): void {
    const at = this.clock.renderTime(performance.now() / 1000);
    const targets: { id: string; x: number; z: number }[] = [];
    for (const r of this.remotes.values()) {
      const pose = r.poses.at(at);
      r.avatar.root.visible = pose !== null;
      if (!pose || !r.snap) continue;
      const [, , , , , anim, weapon, hp, car] = r.snap;
      [r.x, r.y, r.z] = pose;
      const { npc } = r.info;
      const me = this.g.player.current;
      // Lejos queda fuera de cámara: no se gasta en animarlo.
      if (npc && Math.hypot(r.x - me.x, r.z - me.z) > POPULATION.despawn) {
        r.avatar.root.visible = false;
        continue;
      }
      const v = car === null ? undefined : this.g.vehicles[car];
      const model = car === null ? undefined : this.g.vehicleModels[car];
      const place = car === null ? 0 : this.cars[car]!.passengers.indexOf(r.info.id) + 1;
      const seat = v && model ? { position: model.seatPosition(this.seat, place > 0), quaternion: model.root.quaternion, pose: this.g.drivingPose(v), hidden: v.spec.hasRoof, place } : null;
      const ground = seat ? null : this.g.groundBelow(r.x, r.y, r.z);
      r.avatar.update({ x: r.x, y: r.y, z: r.z, facing: pose[3], anim: ANIMS[anim] ?? 'idle', weapon: npc ? null : weapon, ...(npc ? { speed: ANIMS[anim] === 'run' ? ONLINE.npcRunSpeed : ONLINE.npcWalkSpeed } : {}), down: hp === 0, lost: r.body.lost, seat }, ground, dt);
      if (hp > 0 && !seat) targets.push({ id: actor(r.info.id), x: r.x, z: r.z });
    }
    this.g.life.remoteTargets = targets;
    for (const r of this.remotes.values()) this.bleed(r.body, r.snap?.[7] ?? 0, r, dt);
    this.bleed(this.body, this.hp, this.g.player.current, dt);
  }

  /** Partes que perdió el propio gatito. */
  get lost(): Wounds['lost'] {
    return this.body.lost;
  }

  /** Gatitos a la vista, para dibujarles las heridas y la barra de vida. */
  cats(): PlayerCat[] {
    const list: PlayerCat[] = [{ model: this.g.cat, wounds: this.body, hp: this.hp, maxHp: ONLINE.maxHp }];
    for (const { avatar, snap, body } of this.remotes.values()) {
      if (avatar.model && snap && avatar.root.visible) list.push({ model: avatar.model, wounds: body, hp: snap[7], maxHp: ONLINE.maxHp });
    }
    return list.filter((c) => c.model.root.visible);
  }

  /** El muñón sigue escupiendo sangre mientras vive, como en los peatones. */
  private bleed(b: Body, hp: number, at: { x: number; y: number; z: number }, dt: number): void {
    if (hp <= 0 || b.lost.size === 0 || (b.bleedIn -= dt) > 0) return;
    b.bleedIn = WOUND.bleedInterval;
    const a = Math.random() * Math.PI * 2;
    this.g.effects.bloodDrip(at.x, at.y, at.z);
    this.g.effects.blood.jet(at.x, at.y + 0.35, at.z, Math.cos(a), Math.sin(a), 0.3, 0.45);
  }

  burningBodies(): BurningBody[] {
    const list: BurningBody[] = [];
    for (const r of this.remotes.values()) {
      if (r.snap?.[9]) list.push({ x: r.x, y: r.y, z: r.z, facing: r.snap[4], size: 1, lying: false });
    }
    const p = this.g.player;
    if (this.burning) list.push({ ...p.current, facing: p.currentFacing, size: 1, lying: false });
    return list;
  }

  /** Estado para las pruebas en navegador. */
  debug() {
    return {
      id: this.me,
      hp: this.hp,
      dead: this.dead,
      passenger: this.cars.some((c) => c.passengers.includes(this.me)),
      lost: [...this.body.lost],
      players: [...this.remotes.values()].map((r) => ({ id: r.info.id, name: r.info.name, character: r.info.character, npc: r.info.npc, x: r.x, z: r.z, weapon: r.snap?.[6] ?? null, hp: r.snap?.[7] ?? 0, car: r.snap?.[8] ?? null, lost: [...r.body.lost] })),
    };
  }

  private sendState(): void {
    this.sendIn = SEND_PERIOD;
    const { current: c, currentFacing, loco } = this.g.player;
    const cars: [number, CarPose][] = [];
    this.cars.forEach((o, i) => {
      if (o.sim !== this.me) return;
      const pose = o.v.pose();
      if (o.sent && !moved(o.sent, pose)) return;
      o.sent = pose;
      cars.push([i, pose]);
    });
    this.net.send({ t: 'state', e: this.epoch, p: [r3(c.x), r3(c.y), r3(c.z), r3(currentFacing)], a: Math.max(0, ANIMS.indexOf(loco.anim)), w: this.g.weapon(), cars });
  }

  /** Pide simular los autos quietos que está por chocar, para que reaccionen al golpe. */
  private claimNearby(): void {
    for (const mine of this.cars) {
      if (mine.sim !== this.me || Math.abs(mine.v.speed) < 1) continue;
      this.cars.forEach((o, car) => {
        if (o.sim === this.me || o.driver !== null || this.time - o.claimedAt < CLAIM_PERIOD) return;
        const [a, b] = [mine.v.currentPos, o.v.currentPos];
        if (Math.hypot(a.x - b.x, a.z - b.z) > ONLINE.claimRadius) return;
        o.claimedAt = this.time;
        this.net.send({ t: 'claim', car });
      });
    }
  }

  private add(info: PlayerInfo): void {
    if (info.id === this.me || this.remotes.has(info.id)) return;
    const s = info.npc ? SPECIES.find((o) => o.id === info.character) : undefined;
    const c = CHARACTERS.find((o) => o.id === info.character) ?? CHARACTERS[0];
    const avatar = new Avatar(info.name, this.g.baseUrl + (s?.model ?? c.model), s?.size ?? c.height, this.g.weaponModels);
    this.g.scene.add(avatar.root);
    this.remotes.set(info.id, { info, avatar, poses: new PoseBuffer(mixFoot), snap: null, body: newBody(), x: 0, y: 0, z: 0 });
    this.showCount();
  }

  private showCount(): void {
    this.hud.setCount([...this.remotes.values()].filter((r) => !r.info.npc).length + 1);
  }

  private nameOf(id: number | null): string {
    return id === this.me ? 'Tú' : (id !== null && this.remotes.get(id)?.info.name) || 'Alguien';
  }

  /** Posición dibujada de un jugador. */
  private where(id: number): { x: number; y: number; z: number } | null {
    return id === this.me ? this.g.player.current : (this.remotes.get(id) ?? null);
  }

  private fire(x: number, z: number, ttl?: number): void {
    this.g.life.fire.start(x, z, WEAPONS.molotov.burstRadius);
    if (ttl !== undefined) this.g.life.fire.patches.at(-1)!.ttl = ttl;
  }

  private receive(m: ServerMsg): void {
    const { life, effects, player } = this.g;
    switch (m.t) {
      case 'snap': {
        this.clock.sync(m.ts, performance.now() / 1000);
        for (const s of m.p) {
          if (s[0] === this.me) {
            this.hp = s[7];
            this.hud.setHp(s[7]);
            this.burning = s[9];
            setLost(this.body, s[10]);
            continue;
          }
          const r = this.remotes.get(s[0]);
          if (!r) continue;
          r.snap = s;
          setLost(r.body, s[10]);
          r.poses.push(m.ts, [s[1], s[2], s[3], s[4]]);
        }
        for (const [i, pose] of m.c) if (this.cars[i]?.v.ai) this.cars[i].poses.push(m.ts, pose);
        return;
      }
      case 'join':
        this.add(m);
        if (m.id !== this.me) this.hud.say(`${m.name} entró`);
        return;
      case 'leave': {
        const r = this.remotes.get(m.id);
        if (!r) return;
        this.hud.say(`${r.info.name} salió`);
        r.avatar.dispose();
        this.remotes.delete(m.id);
        this.showCount();
        return;
      }
      case 'spawn': {
        effects.puff(...m.p);
        const body = m.id === this.me ? this.body : this.remotes.get(m.id)?.body;
        if (body) {
          setLost(body, 0);
          body.bulletMarks.length = 0;
        }
        if (m.id !== this.me) return;
        this.epoch = m.e;
        this.dead = false;
        player.stun.timer = 0;
        this.hud.setDown(null);
        this.g.respawn({ x: m.p[0], y: m.p[1], z: m.p[2] });
        return;
      }
      case 'fix':
        this.epoch = m.e;
        player.teleport({ x: m.p[0], y: m.p[1], z: m.p[2] });
        return;
      case 'fixcar':
        this.cars[m.car]?.v.setPose(m.pose);
        return;
      case 'reset': {
        const c = this.cars[m.car];
        if (!c) return;
        c.poses.clear();
        c.v.resetDamage();
        c.v.setPose(m.pose);
        effects.puff(m.pose[0], m.pose[1], m.pose[2]);
        return;
      }
      case 'shot': {
        this.remotes.get(m.id)?.avatar.attack(m.w);
        life.projectiles.fire({ ...WEAPONS[m.w], range: m.range }, ...m.p, m.dx, m.dz, 'player', actor(m.id));
        const type = WEAPONS[m.w].kind === 'thrown' ? 'weapon_thrown' : 'shot_fired';
        life.incidents.emit({ type, x: m.p[0], z: m.p[2], time: life.now, actor: actor(m.id), detail: m.w, dirX: m.dx, dirZ: m.dz });
        return;
      }
      case 'swing': {
        const r = this.remotes.get(m.id);
        r?.avatar.attack(m.w);
        if (r && m.w === 'katana') life.incidents.emit({ type: 'katana_slash', x: r.x, z: r.z, time: life.now, actor: actor(m.id), dirX: Math.sin(r.snap?.[4] ?? 0), dirZ: Math.cos(r.snap?.[4] ?? 0) });
        return;
      }
      case 'hurt':
      case 'died':
        this.wound(m);
        return;
      case 'fire':
        this.fire(m.x, m.z);
        life.incidents.emit({ type: 'fire_started', x: m.x, z: m.z, time: life.now, actor: 'net' });
        return;
      case 'pickup': {
        const p = this.g.pickups[m.i];
        if (!p) return;
        // Aquí `respawnIn` solo indica si está; el tiempo lo lleva el servidor.
        p.respawnIn = m.id === null ? 0 : p.respawn;
        if (m.id !== null) effects.stars(p.x, (this.where(m.id)?.y ?? 0) + 0.7, p.z, 6);
        if (m.id === this.me) this.g.takePickup(p);
        return;
      }
      case 'car': {
        const c = this.cars[m.car];
        if (!c) return;
        const drove = c.driver === this.me;
        c.driver = m.driver;
        c.passengers = m.passengers;
        c.sim = m.sim;
        const mine = m.sim === this.me;
        if (mine === c.v.ai) {
          c.poses.clear();
          c.sent = null;
          c.v.setAi(!mine);
        }
        if (m.sim === null) c.v.speed = 0;
        const riding = this.g.riding();
        const passenger = m.passengers.includes(this.me);
        if (m.driver === this.me || passenger) {
          this.tap = null;
          if (riding !== c.v) this.g.board(c.v, passenger);
        } else if (riding === c.v) {
          this.g.leaveCar();
          if (drove && m.driver !== null) {
            stunPlayer(player.stun, 0, 0, 0, 0.8);
            this.hud.say(`${this.nameOf(m.driver)} te robó el auto`);
          }
        }
        c.v.occupiedBy = m.driver === null ? 'none' : 'player';
        return;
      }
      case 'hit': {
        const c = this.cars[m.car];
        if (!c) return;
        const { justIgnited } = c.v.applyImpact(m.hit);
        if (justIgnited) life.incidents.emit({ type: 'vehicle_burning', x: c.v.currentPos.x, z: c.v.currentPos.z, time: life.now, target: c.v.id });
        return;
      }
      case 'boom':
        this.explode(m.car);
    }
  }

  private wound(m: Extract<ServerMsg, { t: 'hurt' | 'died' }>): void {
    const { effects, audio, player } = this.g;
    const p = this.where(m.id);
    if (!p) return;
    const mine = m.id === this.me;
    const died = m.t === 'died';
    const blunt = m.how === 'punch' || m.how === 'bonk';
    if (blunt) {
      effects.word(m.how === 'bonk' ? 'bonk' : 'poc', p.x, p.y + 1.25, p.z);
      effects.stars(p.x, p.y + 0.8, p.z, 5);
      audio.playMelee(m.how === 'bonk');
    } else if (m.how !== 'molotov' && m.how !== 'water') {
      effects.bloodBurst(p.x, p.y + 0.55, p.z, m.dx, m.dz, died ? 1.8 : 1);
      effects.bloodPool(p.x, p.y, p.z, died ? 1.05 : 0.55);
    }
    this.tear(m, p);
    if (mine) this.g.shake(died ? 0.8 : 0.4);
    if (!died) {
      // Sin mareo largo: entre jugadores, un segundo sin responder sería una condena.
      if (mine && blunt) stunPlayer(player.stun, m.dx, m.dz, 4, 0.25);
      else if (mine && (m.how === 'car' || m.how === 'boom')) stunPlayer(player.stun, m.dx, m.dz, 8, 0.7);
      return;
    }
    effects.word('ko', p.x, p.y + 1.35, p.z);
    if (this.remotes.get(m.id)?.info.npc) return;
    const solo = m.by === null || m.by === m.id;
    this.hud.say(solo ? `${this.nameOf(m.id)} ${mine ? 'caíste' : 'cayó'} ${HOW[m.how]}` : `${this.nameOf(m.by)} ➜ ${this.nameOf(m.id)} ${HOW[m.how]}`);
    if (!mine) return;
    this.dead = true;
    this.tap = null;
    this.burning = false;
    this.respawnIn = ONLINE.respawnTime;
    // Mareado hasta reaparecer: no responde, pero la gravedad sigue.
    stunPlayer(player.stun, m.dx, m.dz, 2, 60);
    audio.playDeath();
  }

  /** Lo que el servidor dice que perdió sale volando; un balazo que no arranca nada deja su marca. */
  private tear(m: Extract<ServerMsg, { t: 'hurt' | 'died' }>, p: { x: number; y: number; z: number }): void {
    const { effects, player, cat } = this.g;
    const r = this.remotes.get(m.id);
    const body = r?.body ?? this.body;
    const model = r ? r.avatar.model : cat;
    const before = new Set(body.lost);
    setLost(body, m.lost);
    const torn = [...body.lost].filter((z) => !before.has(z));
    if (torn.length > 0) {
      const pieces = model?.pieces(torn) ?? [];
      if (m.how === 'car') effects.dismember(pieces, p.x, p.y, p.z, m.dx, m.dz);
      else effects.sever(pieces, p.y, m.dx, m.dz);
      effects.bloodPool(p.x, p.y, p.z, 0.7);
    } else if ((m.how === 'pistol' || m.how === 'ak47') && body.bulletMarks.length < DISMEMBER.maxMarks) {
      // La zona de la marca la elige cada navegador: es solo un adorno.
      const left = ZONES.filter((z) => z !== 'skull' && !body.lost.has(z));
      const facing = r ? (r.snap?.[4] ?? 0) : player.currentFacing;
      body.bulletMarks.push({ zone: left[Math.floor(Math.random() * left.length)]!, angle: wrapAngle(Math.atan2(-m.dx, -m.dz) - facing), seed: Math.random() });
    }
  }

  private explode(car: number): void {
    const { effects, audio, vehicles } = this.g;
    const v = vehicles[car];
    if (!v) return;
    const { x, y, z } = v.currentPos;
    v.damage.stage = 'exploded';
    v.damage.hp = 0;
    v.damage.wreckSmokeTimer = 14;
    v.damage.dentVersion++;
    effects.mushroomExplosion(x, y, z);
    audio.playExplosion();
    this.g.shake(1.1);
    // Cada cliente lanza solo los autos que simula; el daño lo reparte el servidor.
    const targets = vehicles.map((o) => ({ id: o.id, kind: o.kind, mass: o.spec.mass, ...o.currentPos, yaw: o.yaw, spec: o.spec }));
    for (const e of computeExplosionVehicleEffects(v.id, x, y, z, targets)) {
      const c = this.cars.find((o) => o.v.id === e.id);
      if (c?.sim === this.me) c.v.launchCrash(e.impulse);
    }
  }
}

const newBody = (): Body => ({ lost: new Set(), bulletMarks: [], bleedIn: 0 });

/** Pone las partes perdidas según los bits que manda el servidor. */
function setLost(b: Body, bits: number): void {
  b.lost.clear();
  ZONES.forEach((z, i) => bits & (1 << i) && b.lost.add(z));
}

const actor = (id: number): string => `net-${id}`;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** ¿Cambió lo suficiente para enviarlo? Un auto estacionado vibra un poco sobre su suspensión. */
function moved(a: CarPose, b: CarPose): boolean {
  const turn = Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.02 || turn < 0.99999 || Math.abs(a[7] - b[7]) > 0.5;
}
