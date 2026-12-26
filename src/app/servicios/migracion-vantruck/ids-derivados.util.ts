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
 *   vehículo en el modelo nuevo sea su proveedor.
 * - Categoría de documentación (H2): `mig_categoria_<nombre normalizado>`.
 * - Fila de la tabla de archivos (H9): el path en Storage, codificado (un id no lleva "/").
 * - Versión de tarifa (H4): la General fundida, por su fecha (`mig_tarifa_General_<fecha>`);
 *   las demás, por la familia vieja y el idTarifa legado.
 * - Item del tablero y registro de eventual (H5): el id de documento de su operación.
 * - InformeOp (H6): el id de documento de su operación y el LADO ('chofer' también si es de proveedor).
 * - InformeLiq (H6): el id de documento de su `resumenLiq` o `proforma`.
 * - Liquidación de comisiones (H10): el id de documento de su `resumenVenta`. */

import { motivoIdInvalido } from './validacion-plan.util';

export const PREFIJO_CHOFER_RECREADO = 'mig_chofer_';
export const PREFIJO_VEHICULO = 'mig_vehiculo_';
export const PREFIJO_CATEGORIA = 'mig_categoria_';
export const PREFIJO_TARIFA = 'mig_tarifa_';
export const PREFIJO_ITEM_TABLERO = 'mig_item_';
export const PREFIJO_REGISTRO_EVENTUAL = 'mig_eventual_';
export const PREFIJO_INFORME_OP = 'mig_infop_';
export const PREFIJO_INFORME_LIQ = 'mig_infliq_';
export const PREFIJO_LIQUIDACION_VENTA = 'mig_liqventa_';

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

/** Un nombre comparable: sin tildes, en minúsculas y con los espacios de más quitados. */
export function nombreNormalizado(nombre: string): string {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Lo que no es letra ni número pasa a "_": "ART/ACC. Personales" lleva una barra. */
export function idCategoria(nombre: string): string {
  const texto = nombreNormalizado(nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!texto) throw new Error(`idCategoria: nombre inválido ("${nombre}").`);
  return `${PREFIJO_CATEGORIA}${texto}`;
}

export function idArchivo(path: string): string {
  const id = encodeURIComponent(path);
  const motivo = motivoIdInvalido(id);
  if (motivo) throw new Error(`idArchivo: ${motivo}.`);
  return id;
}

export function idTarifaGeneral(vigenciaDesde: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vigenciaDesde)) throw new Error(`idTarifaGeneral: fecha inválida (${vigenciaDesde}).`);
  return `${PREFIJO_TARIFA}General_${vigenciaDesde}`;
}

export function idTarifaMigrada(familia: string, idTarifaLegado: string): string {
  if (!/^[A-Za-z]+$/.test(familia) || !/^\d+$/.test(idTarifaLegado)) {
    throw new Error(`idTarifaMigrada: familia o id inválidos (${familia}, ${idTarifaLegado}).`);
  }
  return `${PREFIJO_TARIFA}${familia}_${idTarifaLegado}`;
}

function deOperacion(prefijo: string, idDocOperacion: string): string {
  const motivo = motivoIdInvalido(idDocOperacion);
  if (motivo) throw new Error(`${prefijo}: id de operación ${motivo}.`);
  return `${prefijo}${idDocOperacion}`;
}

export function idItemTablero(idDocOperacion: string): string {
  return deOperacion(PREFIJO_ITEM_TABLERO, idDocOperacion);
}

export function idRegistroEventual(idDocOperacion: string): string {
  return deOperacion(PREFIJO_REGISTRO_EVENTUAL, idDocOperacion);
}

export function idInformeOp(idDocOperacion: string, lado: 'cliente' | 'chofer'): string {
  return `${deOperacion(PREFIJO_INFORME_OP, idDocOperacion)}_${lado}`;
}

export function idInformeLiq(idDocLegado: string): string {
  const motivo = motivoIdInvalido(idDocLegado);
  if (motivo) throw new Error(`idInformeLiq: id de liquidación ${motivo}.`);
  return `${PREFIJO_INFORME_LIQ}${idDocLegado}`;
}

export function idLiquidacionVenta(idDocLegado: string): string {
  const motivo = motivoIdInvalido(idDocLegado);
  if (motivo) throw new Error(`idLiquidacionVenta: id de resumen ${motivo}.`);
  return `${PREFIJO_LIQUIDACION_VENTA}${idDocLegado}`;
}
