/** Reglas puras de TarifaEspecialFormComponent para la fecha de la Especial
 *  (frente vigencia de tarifas, decisión 19): lo que se copia de la General
 *  (categorías candidatas, tieneKm, kmDistancia por defecto) sale de la
 *  General vigente a la vigenciaDesde de la Especial, no de la cabeza. */

import { FechaNegocio } from 'src/app/shared/utils/fecha.util';

/** Fecha a la que se resuelve la General: la vigenciaDesde del form; vacía
 *  cuenta como hoy, igual que en TarifaEspecialFactoryService. */
export function fechaEfectivaVigencia(vigenciaDesde: string | null | undefined, hoy: FechaNegocio): string {
  return vigenciaDesde ? vigenciaDesde.slice(0, 10) : hoy;
}

/** Huella del valor del form SIN vigenciaDesde: lo que se compara para saber
 *  si hay valores cargados (cambiar la fecha no es cargar valores). */
export function huellaSinVigencia(valor: Record<string, unknown>): string {
  const resto = { ...valor };
  delete resto['vigenciaDesde'];
  return JSON.stringify(resto);
}

/** Criterio ÚNICO de "valores cargados por el usuario":
 *  - versión nueva de una Especial existente (`esVersion`): siempre — el form
 *    abre con los valores de la anterior, que son el punto del gesto;
 *  - alta (también duplicar): el valor del form difiere del que tenía al
 *    armarse, sin contar vigenciaDesde.
 *  Por valor y no por `dirty`: marcar o desmarcar una categoría sólo hace
 *  enable/disable (no marca dirty) y cambia el valor; y appMonto escribe por
 *  su onChange, así que dirty no distingue lo que tipeó el usuario. */
export function hayValoresCargados(esVersion: boolean, valorActual: Record<string, unknown>, huellaOriginal: string): boolean {
  return esVersion || huellaSinVigencia(valorActual) !== huellaOriginal;
}

/** Qué hacer al cambiar la fecha:
 *  - 'misma': rige la misma General, no se toca nada;
 *  - 'sinGeneral': no rige ninguna a esa fecha → aviso y la fecha vuelve atrás;
 *  - 'rearmar': rige otra y no hay nada cargado → se rearma sin preguntar;
 *  - 'confirmar': rige otra y hay valores cargados → se pregunta. */
export type CambioDeGeneral = 'misma' | 'sinGeneral' | 'rearmar' | 'confirmar';

export function decidirCambioDeGeneral(idActual: string, idNueva: string | null, valoresCargados: boolean): CambioDeGeneral {
  if (idNueva === null) return 'sinGeneral';
  if (idNueva === idActual) return 'misma';
  return valoresCargados ? 'confirmar' : 'rearmar';
}
