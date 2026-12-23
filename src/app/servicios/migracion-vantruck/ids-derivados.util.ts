/* Herramientas de la migración a Vantruck (H0). Ids derivados: puro.
 *
 * Todo documento que la migración crea (y que no existía en el modelo viejo) lleva un id
 * DERIVADO de sus datos, no sorteado: así volver a correr una herramienta reescribe los
 * mismos documentos en vez de duplicarlos, y los ids que se anotan en un ensayo valen
 * igual en el corte. Viven acá para que H1 y H5 no los inventen cada una por su lado.
 *
 * - Chofer recreado (RD16): `mig_chofer_<idChofer legado>`.
 * - Vehículo (RD17): `mig_vehiculo_<id de documento del chofer>_<posición en vehiculo[]>`.
 *   Del chofer y la posición, NO del dominio: no se deduplica, y hay patentes de relleno
 *   repetidas dentro de un mismo dueño. El chofer es el del array aunque el dueño del
 *   vehículo en el modelo nuevo sea su proveedor. */

import { motivoIdInvalido } from './validacion-plan.util';

export const PREFIJO_CHOFER_RECREADO = 'mig_chofer_';
export const PREFIJO_VEHICULO = 'mig_vehiculo_';

/** El id legado como texto, si es un número entero distinto de 0; si no, null. */
export function textoIdLegado(v: unknown): string | null {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v === 0) return null;
  return String(v);
}

export function idChoferRecreado(idChoferLegado: number | string): string {
  const texto = typeof idChoferLegado === 'number' ? textoIdLegado(idChoferLegado) : idChoferLegado;
  if (!texto || !/^-?\d+$/.test(texto) || /^-?0+$/.test(texto)) {
    throw new Error(`idChoferRecreado: id legado inválido (${String(idChoferLegado)}).`);
  }
  return `${PREFIJO_CHOFER_RECREADO}${texto}`;
}

export function idVehiculo(idDocChofer: string, posicion: number): string {
  const motivo = motivoIdInvalido(idDocChofer);
  if (motivo) throw new Error(`idVehiculo: id de chofer ${motivo}.`);
  if (!Number.isInteger(posicion) || posicion < 0) {
    throw new Error(`idVehiculo: posición inválida (${posicion}).`);
  }
  return `${PREFIJO_VEHICULO}${idDocChofer}_${posicion}`;
}
