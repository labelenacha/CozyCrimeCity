import type { CityMapDef } from '../../world/city/types';

/**
 * Primer barrio: 8×8 celdas de 6 m.
 * `#` calle, `H` casa, `P` plaza, `T` parque, `J` juegos, `.` baldío.
 * Fila 0 = norte, columna 0 = oeste.
 */
export const BARRIO_1: CityMapDef = {
  name: 'barrio-1',
  cell: 6,
  rows: [
    'H#HHTH#H',
    '########',
    'H#PPTH#H',
    'H#PP.H#H',
    '########',
    'T#HHJH#T',
    'H#H.HH#H',
    '########',
  ],
  seed: 1,
  // Plaza 2×2 (filas 2-3, columnas 2-3).
  spawn: { col: 2, row: 3 },
};
