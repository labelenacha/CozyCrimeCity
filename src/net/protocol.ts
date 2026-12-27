import type { BodyZone } from '../data/combat';
import type { WeaponId } from '../data/weapons';
import type { AnimState } from '../systems/locomotion';
import type { VehicleImpactInput } from '../systems/vehicle-damage';

/** Mensajes con el servidor (`server/src/game.rs`). JSON; `t` dice el tipo. */

/** x, y, z, qx, qy, qz, qw, velocidad, volante. */
export type CarPose = [number, number, number, number, number, number, number, number, number];
/** id, x, y, z, rumbo, animación, arma, vida, auto en el que va, en llamas, partes perdidas. */
export type PlayerSnap = [number, number, number, number, number, number, WeaponId, number, number | null, boolean, number];

/** La animación viaja como índice de esta lista. */
export const ANIMS: readonly AnimState[] = ['idle', 'walk', 'run', 'jump', 'fall', 'land'];

/** Las partes perdidas viajan como bits, en este orden (`TORSO`… en `game.rs`). */
export const ZONES: readonly BodyZone[] = ['torso', 'arm_l', 'arm_r', 'leg_l', 'leg_r', 'skull'];

export interface PlayerInfo {
  id: number;
  name: string;
  character: string;
  /** Peatón que mueve el servidor: su `character` es una especie de `SPECIES`. */
  npc: boolean;
}

export type How = WeaponId | 'punch' | 'bonk' | 'car' | 'boom' | 'water';

export type ClientMsg =
  | { t: 'join'; name: string; character: string }
  | { t: 'state'; e: number; p: [number, number, number, number]; a: number; w: WeaponId; cars: [number, CarPose][] }
  | { t: 'shoot'; w: WeaponId; dx: number; dz: number; range: number }
  | { t: 'punch'; heavy: boolean; f: number }
  | { t: 'enter'; car: number; steal: boolean }
  | { t: 'claim'; car: number }
  | { t: 'exit' }
  | { t: 'impact'; car: number; hit: VehicleImpactInput };

export interface Welcome {
  t: 'welcome';
  id: number;
  players: PlayerInfo[];
  cars: { pose: CarPose; driver: number | null; passengers: number[]; sim: number | null; hp: number; exploded: boolean }[];
  pickups: boolean[];
  katana: number;
  /** x, z, segundos que le quedan. */
  fires: [number, number, number][];
}

type P3 = [number, number, number];

export type ServerMsg =
  | Welcome
  | { t: 'refused'; reason: string }
  | ({ t: 'join' } & PlayerInfo)
  | { t: 'leave'; id: number }
  | { t: 'spawn'; id: number; e: number; p: P3 }
  | { t: 'fix'; e: number; p: P3 }
  | { t: 'fixcar' | 'reset'; car: number; pose: CarPose }
  | { t: 'snap'; ts: number; p: PlayerSnap[]; c: [number, CarPose][] }
  | { t: 'shot'; id: number; w: WeaponId; p: P3; dx: number; dz: number; range: number }
  | { t: 'swing'; id: number; w: WeaponId | null }
  | { t: 'hurt' | 'died'; id: number; by: number | null; how: How; dx: number; dz: number; lost: number }
  | { t: 'fire'; x: number; z: number }
  | { t: 'pickup'; i: number; id: number | null }
  | { t: 'car'; car: number; driver: number | null; passengers: number[]; sim: number | null }
  | { t: 'hit'; car: number; hit: VehicleImpactInput }
  | { t: 'boom'; car: number };
