import type { CityMapDef } from '../../world/city/types';
import { cellCenter, parseMap } from '../../world/city/map';
import type { VehicleSpawnDef } from '../vehicles';
import type { PickupSpot } from '../weapons';

/**
 * Mapa completo de CozyCrimeCity: 20×16 celdas de 6 m (120 × 96 m) con 4 zonas activas y terreno baldío:
 * - Noroeste (cols 0–8, filas 0–3): Zona de Granja (`C` plantaciones, `B` granero, `c` casitas chicas, `M` molinos, `G` ganado)
 * - Noreste (cols 10–19, filas 0–3): Zona Industrial (`F` fábricas, `I` silos, `K` contenedores)
 * - Suroeste (cols 0–8, filas 5–10): El Poblado (`H` casas, `P` plaza 2×2, `T` parques, `J` juegos, comisaría)
 * - Sureste (cols 10–19, filas 5–10): Terreno baldío (`.`) con plaza y parques sin torres altas que tapen la cámara
 * - Costa sur (cols 0–19, filas 12–15): Zona de Playa (`S` arena con quitasoles/toallas/palmeras y NPCs, `W` agua)
 */
export const COZY_WORLD: CityMapDef = {
  name: 'cozy-world',
  cell: 6,
  rows: [
    'C#CcBM#GG#FKIF#FKI#F',
    '####################',
    'C#CCBc#GG#F.KF#I.F#I',
    'G#CcMC#GG#KKIF#FK.#F',
    '####################',
    'H#HHTH#HH#..T.#...#.',
    'H#PPTH#HH#.PP.#.T.#.',
    'H#PP.H#HH#.PP.#...#.',
    '####################',
    'T#HHTH#TT#..T.#...#T',
    'H#HJ.H#HH#....#.T.#.',
    '####################',
    'SSSSSSSSSSSSSSSSSSSS',
    'SSSSSSSSSSSSSSSSSSSS',
    'WWWWWWWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWWWWWWWWW',
  ],
  seed: 7,
  // Plaza 2×2 del poblado (filas 6–7, cols 2–3).
  spawn: { col: 2, row: 7 },
  // Comisaría en el poblado: casa (5, 5) junto a la avenida de la columna 6.
  station: { col: 5, row: 5 },
};

const grid = parseMap(COZY_WORLD);
const roadSpot = (col: number, row: number, dx = 0, dz = 0): { x: number; z: number } => {
  const c = cellCenter(grid, col, row);
  return { x: c.x + dx, z: c.z + dz };
};

/**
 * Vehículos estacionados y ocupados repartidos por el poblado y las 4 zonas nuevas.
 * Todos van sobre un carril derecho a mitad de cuadra para que el tráfico pueda adelantar.
 */
export const COZY_WORLD_VEHICLES: readonly VehicleSpawnDef[] = [
  // Poblado: auto compacto vacío al sur de la plaza (fila 8, col 3, carril sur → este)
  {
    id: 'compact-plaza-s',
    kind: 'compact',
    ...roadSpot(3, 8, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#f2a699',
    hasDriver: false,
  },
  // Poblado: auto ocupado en la misma avenida (fila 8, col 5, carril norte → oeste)
  {
    id: 'compact-plaza-occ',
    kind: 'compact',
    ...roadSpot(5, 8, 0, -1.1),
    yaw: -Math.PI / 2,
    color: '#9fd4bd',
    hasDriver: true,
  },
  // Poblado: scooter en la calle oeste de la plaza (col 1, fila 6, carril oeste → sur)
  {
    id: 'scooter-plaza-w',
    kind: 'scooter',
    ...roadSpot(1, 6, -1.1, 0),
    yaw: 0,
    color: '#ffe08a',
    hasDriver: false,
  },
  // Poblado: moto deportiva en la avenida norte del poblado (fila 4, col 4, carril sur → este)
  {
    id: 'moto-sport-north',
    kind: 'moto_sport',
    ...roadSpot(4, 4, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#f29482',
    hasDriver: false,
  },
  // Granja: camioneta pickup frente al granero (fila 1, col 4, carril sur → este)
  {
    id: 'pickup-farm',
    kind: 'car_pickup',
    ...roadSpot(4, 1, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#e8a088',
    hasDriver: false,
  },
  // Industrial: camioneta van en la zona industrial (fila 1, col 12, carril sur → este)
  {
    id: 'van-industrial',
    kind: 'car_van',
    ...roadSpot(12, 1, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#9fd4bd',
    hasDriver: false,
  },
  // Ciudad: descapotable frente a las torres (fila 8, col 12, carril sur → este)
  {
    id: 'convertible-city',
    kind: 'car_convertible',
    ...roadSpot(12, 8, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#f4a8be',
    hasDriver: false,
  },
  // Playa: moto chopper en el paseo costero (fila 11, col 7, carril sur → este)
  {
    id: 'moto-cruiser-beach',
    kind: 'moto_cruiser',
    ...roadSpot(7, 11, 0, 1.1),
    yaw: Math.PI / 2,
    color: '#9bc7d8',
    hasDriver: false,
  },
];

/** Armas flotando y girando repartidas en el poblado y las zonas nuevas (entregan arma o munición nueva). */
export const COZY_WORLD_PICKUPS: readonly PickupSpot[] = [
  { col: 3, row: 6, kind: 'ammo', weapon: 'pistol', amount: 30 },
  { col: 3, row: 7, kind: 'weapon', weapon: 'bazooka', amount: 3 },
  { col: 4, row: 7, kind: 'weapon', weapon: 'ak47', amount: 30 },
  { col: 4, row: 10, kind: 'ammo', weapon: 'ak47', amount: 30 },
  { col: 11, row: 6, kind: 'weapon', weapon: 'ak47', amount: 30 },
  { col: 12, row: 7, kind: 'weapon', weapon: 'bazooka', amount: 3 },
  { col: 11, row: 2, kind: 'ammo', weapon: 'pistol', amount: 30 },
  { col: 10, row: 12, kind: 'ammo', weapon: 'pistol', amount: 30 },
  { col: 7, row: 9, kind: 'weapon', weapon: 'molotov', amount: 2 },
  { col: 16, row: 2, kind: 'weapon', weapon: 'molotov', amount: 2 },
  { col: 5, row: 12, kind: 'weapon', weapon: 'molotov', amount: 2 },
];

/**
 * Escondites de la katana, en las esquinas más apartadas del mapa. En cada partida hay una sola,
 * en uno de estos lugares al azar, y tarda mucho en reaparecer.
 */
export const KATANA_SPOTS: readonly PickupSpot[] = [
  { col: 0, row: 0, kind: 'weapon', weapon: 'katana', amount: 0, respawn: 300 },
  { col: 17, row: 3, kind: 'weapon', weapon: 'katana', amount: 0, respawn: 300 },
  { col: 19, row: 9, kind: 'weapon', weapon: 'katana', amount: 0, respawn: 300 },
  { col: 19, row: 13, kind: 'weapon', weapon: 'katana', amount: 0, respawn: 300 },
];
