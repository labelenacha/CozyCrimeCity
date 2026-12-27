import { wrapAngle } from '../core/math';
import { WEAPONS, WEAPON_ORDER, type WeaponDef, type WeaponId } from '../data/weapons';

/**
 * Arsenal del gatito (H6): armas que tiene, munición, cadencia y recarga, y el auto-apuntado.
 * Lógica pura, sin Three.js ni Rapier.
 */

export interface Arsenal {
  owned: WeaponId[];
  current: WeaponId;
  ammo: Record<WeaponId, { mag: number; reserve: number }>;
  /** Tiempo hasta poder volver a disparar (s). */
  cooldown: number;
  /** Tiempo restante de recarga (s); 0 = no recarga. */
  reloading: number;
}

export interface ArsenalInput {
  shoot: boolean;
  reload: boolean;
  switchWeapon: boolean;
}

export function createArsenal(): Arsenal {
  const ammo = {} as Arsenal['ammo'];
  for (const id of WEAPON_ORDER) ammo[id] = { mag: 0, reserve: 0 };
  const start = WEAPON_ORDER[0]!;
  ammo[start] = { mag: WEAPONS[start].magazine, reserve: WEAPONS[start].startReserve };
  return { owned: [start], current: start, ammo, cooldown: 0, reloading: 0 };
}

/** Da un arma (sin duplicar). Si es nueva llega con el cargador lleno y su reserva inicial. */
export function giveWeapon(a: Arsenal, id: WeaponId): void {
  if (a.owned.includes(id)) return;
  a.owned.push(id);
  a.owned.sort((x, y) => WEAPON_ORDER.indexOf(x) - WEAPON_ORDER.indexOf(y));
  const w = WEAPONS[id];
  a.ammo[id] = { mag: w.magazine, reserve: w.startReserve };
}

/** Suma munición a la reserva, con tope. */
export function giveAmmo(a: Arsenal, id: WeaponId, amount: number): void {
  const s = a.ammo[id];
  s.reserve = Math.min(WEAPONS[id].maxReserve, s.reserve + amount);
}

function startReload(a: Arsenal): void {
  const s = a.ammo[a.current];
  if (a.reloading > 0 || s.reserve <= 0 || s.mag >= WEAPONS[a.current].magazine) return;
  a.reloading = WEAPONS[a.current].reloadTime;
}

/** Avanza el arsenal; devuelve `fired` si sale un disparo, `click` si no queda munición. */
export function stepArsenal(a: Arsenal, input: ArsenalInput, dt: number): 'fired' | 'click' | null {
  a.cooldown = Math.max(0, a.cooldown - dt);

  if (input.switchWeapon && a.owned.length > 1) {
    const i = a.owned.indexOf(a.current);
    a.current = a.owned[(i + 1) % a.owned.length]!;
    a.reloading = 0;
    a.cooldown = 0;
  }

  if (a.reloading > 0) {
    a.reloading -= dt;
    if (a.reloading <= 0) {
      a.reloading = 0;
      const s = a.ammo[a.current];
      const n = Math.min(WEAPONS[a.current].magazine - s.mag, s.reserve);
      s.mag += n;
      s.reserve -= n;
    }
  }
  if (input.reload) startReload(a);

  const s = a.ammo[a.current];
  if (s.mag === 0 && s.reserve > 0) startReload(a);
  if (!input.shoot || a.cooldown > 0 || a.reloading > 0) return null;
  if (WEAPONS[a.current].kind === 'melee') {
    a.cooldown = WEAPONS[a.current].fireInterval;
    return 'fired';
  }
  if (s.mag === 0) {
    a.cooldown = WEAPONS[a.current].fireInterval;
    // Sin balas ni reserva: pasa a otra arma que sirva (en táctil no hay botón para cambiar).
    const next = a.owned.find((id) => WEAPONS[id].kind === 'melee' || a.ammo[id].mag + a.ammo[id].reserve > 0);
    if (next) a.current = next;
    return 'click';
  }
  s.mag--;
  a.cooldown = WEAPONS[a.current].fireInterval;
  if (s.mag === 0) startReload(a);
  return 'fired';
}

/** El objetivo más cercano dentro del alcance y del cono al frente (`facing` = atan2(dx, dz)). */
export function pickAimTarget(
  o: { x: number; z: number; facing: number },
  targets: readonly { id: string; x: number; z: number }[],
  range: number,
  coneDeg: number,
): string | null {
  const half = (coneDeg * Math.PI) / 360;
  let best: string | null = null;
  let bestD = Infinity;
  for (const t of targets) {
    const dx = t.x - o.x;
    const dz = t.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > range || d >= bestD) continue;
    if (Math.abs(wrapAngle(Math.atan2(dx, dz) - o.facing)) > half) continue;
    best = t.id;
    bestD = d;
  }
  return best;
}

/**
 * Multa por ser atrapado (H7): pierde las armas que no son la inicial y la reserva vuelve a la
 * inicial con el cargador lleno. Devuelve las armas que perdió.
 */
export function fineArsenal(a: Arsenal): WeaponId[] {
  const start = createArsenal();
  const lost = a.owned.filter((id) => !start.owned.includes(id));
  a.owned = [...start.owned];
  a.current = start.current;
  a.ammo = start.ammo;
  a.reloading = 0;
  a.cooldown = 0;
  return lost;
}

export interface RecoilState {
  /** Tiempo restante de retroceso (s). */
  timer: number;
  /** Duración total del retroceso actual (s). */
  total: number;
  /** Velocidad inicial del retroceso en el plano (m/s), opuesta al disparo. */
  vx: number;
  vz: number;
  /** Arma que provocó el retroceso (para escalar el gesto visual). */
  weapon: WeaponId | null;
}

export function createRecoilState(): RecoilState {
  return { timer: 0, total: 0, vx: 0, vz: 0, weapon: null };
}

/** Aplica retroceso al gatito en dirección opuesta al disparo `(dirX, dirZ)`. */
export function applyRecoil(r: RecoilState, dirX: number, dirZ: number, weapon: WeaponDef): void {
  const len = Math.hypot(dirX, dirZ) || 1;
  r.vx = (-dirX / len) * weapon.recoilSpeed;
  r.vz = (-dirZ / len) * weapon.recoilSpeed;
  r.timer = r.total = weapon.recoilDuration;
  r.weapon = weapon.id;
}

/** Desplazamiento de retroceso en este paso; patada inicial fuerte que se frena rápido. */
export function stepRecoil(r: RecoilState, dt: number): { x: number; z: number } {
  if (r.timer <= 0 || r.total <= 0) return { x: 0, z: 0 };
  const k = r.timer / r.total;
  r.timer = Math.max(0, r.timer - dt);
  const factor = Math.pow(k, 1.3);
  return { x: r.vx * factor * dt, z: r.vz * factor * dt };
}
