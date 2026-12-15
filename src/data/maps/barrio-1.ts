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
    'T#HHTH#T',
    'H#HJ.H#H',
    '########',
  ],
  // Juegos en (3, 6): la cámara mira desde +X+Z, así que sus vecinas S, SE y E (calle, calle y
  // baldío) quedan bajas y no lo tapan; la escalera (+Z local) abre hacia la calle de la fila 7.
  seed: 1,
  // Plaza 2×2 (filas 2-3, columnas 2-3).
  spawn: { col: 2, row: 3 },
  // Comisaría (H7): la casa de la esquina noreste del primer cruce; su puerta da a la calle de la columna 6.
  station: { col: 5, row: 0 },
};
