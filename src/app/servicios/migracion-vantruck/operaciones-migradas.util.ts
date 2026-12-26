/* Herramientas de la migración a Vantruck — reconocer una operación que H5 ya migró: puro.
 *
 * H0, H1 y H4 leen las operaciones viejas. Corridas después de H5 pisarían los mapeos que H6
 * necesita. */

import { DocLegado } from './mapeo-ids.util';
import { esMapa } from './valores-legados.util';

/** El modelo viejo no tiene `estado.ciclo`; el nuevo lo exige. */
export function operacionesMigradas(operaciones: readonly DocLegado[]): DocLegado[] {
  return operaciones.filter(d => esMapa(d.data['estado']) && 'ciclo' in d.data['estado']);
}

/** El bloqueo de `herramienta`, o null si ninguna operación está migrada. */
export function bloqueoPorOperacionesMigradas(herramienta: string, operaciones: readonly DocLegado[]): string | null {
  const migradas = operacionesMigradas(operaciones);
  if (migradas.length === 0) return null;
  return `operaciones: ${migradas.length} documento(s) ya en la forma nueva (por ejemplo ${migradas[0].id}): H5 ya corrió. ` +
    `${herramienta} lee el modelo viejo. Para repetirla hay que volver a una base anterior a H5.`;
}
