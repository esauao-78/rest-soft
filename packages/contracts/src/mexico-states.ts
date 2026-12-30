/** Estados de México: clave del INEGI, clave ISO 3166-2 y los dos primeros números de sus códigos postales */
export interface MexicoState {
  id: string;
  iso: string;
  name: string;
  zips: readonly [number, number];
}

const state = (id: string, iso: string, name: string, from: number, to: number): MexicoState => ({
  id,
  iso,
  name,
  zips: [from, to],
});

export const MEXICO_STATES: readonly MexicoState[] = [
  state('01', 'AGU', 'Aguascalientes', 20, 20),
  state('02', 'BCN', 'Baja California', 21, 22),
  state('03', 'BCS', 'Baja California Sur', 23, 23),
  state('04', 'CAM', 'Campeche', 24, 24),
  state('07', 'CHP', 'Chiapas', 29, 30),
  state('08', 'CHH', 'Chihuahua', 31, 33),
  state('09', 'CMX', 'Ciudad de México', 1, 16),
  state('05', 'COA', 'Coahuila', 25, 27),
  state('06', 'COL', 'Colima', 28, 28),
  state('10', 'DUR', 'Durango', 34, 35),
  state('15', 'MEX', 'Estado de México', 50, 57),
  state('11', 'GUA', 'Guanajuato', 36, 38),
  state('12', 'GRO', 'Guerrero', 39, 41),
  state('13', 'HID', 'Hidalgo', 42, 43),
  state('14', 'JAL', 'Jalisco', 44, 49),
  state('16', 'MIC', 'Michoacán', 58, 61),
  state('17', 'MOR', 'Morelos', 62, 62),
  state('18', 'NAY', 'Nayarit', 63, 63),
  state('19', 'NLE', 'Nuevo León', 64, 67),
  state('20', 'OAX', 'Oaxaca', 68, 71),
  state('21', 'PUE', 'Puebla', 72, 75),
  state('22', 'QUE', 'Querétaro', 76, 76),
  state('23', 'ROO', 'Quintana Roo', 77, 77),
  state('24', 'SLP', 'San Luis Potosí', 78, 79),
  state('25', 'SIN', 'Sinaloa', 80, 82),
  state('26', 'SON', 'Sonora', 83, 85),
  state('27', 'TAB', 'Tabasco', 86, 86),
  state('28', 'TAM', 'Tamaulipas', 87, 89),
  state('29', 'TLA', 'Tlaxcala', 90, 90),
  state('30', 'VER', 'Veracruz', 91, 96),
  state('31', 'YUC', 'Yucatán', 97, 97),
  state('32', 'ZAC', 'Zacatecas', 98, 99),
];
