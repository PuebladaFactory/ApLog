import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { ResultadoCalculoTarifa } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { igualesPorContenido } from './igualdad.util';

/** Reglas puras del cierre de una operación (frente cierre en lote, bloque 1;
 *  diseño: docs/disenos/cierre-en-lote.md). Las usa
 *  OperacionService.validarCierre / cerrarOperacion. */

/** Campos que cerrarOperacion sobrescribe y no le pertenecen: se comparan
 *  contra la base (concurrencia optimista, 1.5). Los que el cierre posee
 *  —estado, resumenProcesado, informeOpCliente, informeOpChofer— quedan
 *  afuera: tienen sus propias guardas.
 *  Un campo nuevo en Operacion tiene que decidir de qué lado cae: si el
 *  cierre lo reescribe sin poseerlo, va acá; si no, se deja dicho por qué. */
export const CAMPOS_AJENOS_AL_CIERRE = [
  'km',
  'multiplicadorCliente',
  'multiplicadorChofer',
  'acompaniante',
  'acompanianteCant',
  'adExtra',
  'documentacion',
  'hojaRuta',
  'observaciones',
  'tarifaAplicadaCliente',
  'tarifaAplicadaChofer',
  'tarifaBaseManualCliente',   // los escribe InformeOpService.armarEscriturasEdicion
  'tarifaBaseManualChofer',
  'datosTarifaEventual',
  'valoresNuevos',
  'cliente',                   // RecalculoComisionesService escribe cliente.comisiones
] as const satisfies readonly (keyof Operacion)[];

export type CampoAjenoAlCierre = typeof CAMPOS_AJENOS_AL_CIERRE[number];

/** Nombre legible de cada campo, para el mensaje de rechazo de 1.5. */
const ETIQUETA_CAMPO: Record<CampoAjenoAlCierre, string> = {
  km: 'km',
  multiplicadorCliente: 'multiplicador del cliente',
  multiplicadorChofer: 'multiplicador del chofer',
  acompaniante: 'acompañante',
  acompanianteCant: 'cantidad de acompañantes',
  adExtra: 'adicional',
  documentacion: 'documentación',
  hojaRuta: 'hoja de ruta',
  observaciones: 'observaciones',
  tarifaAplicadaCliente: 'tarifa del cliente',
  tarifaAplicadaChofer: 'tarifa del chofer',
  tarifaBaseManualCliente: 'tarifa base manual del cliente',
  tarifaBaseManualChofer: 'tarifa base manual del chofer',
  datosTarifaEventual: 'datos de la eventual',
  valoresNuevos: 'valores',
  cliente: 'datos del cliente',
};

/** Los campos de CAMPOS_AJENOS_AL_CIERRE que difieren entre a y b
 *  (igualesPorContenido: un campo ausente es igual a uno undefined, y el
 *  orden de las claves de un map no importa). */
export function camposQueDifieren(a: Operacion, b: Operacion): CampoAjenoAlCierre[] {
  return CAMPOS_AJENOS_AL_CIERRE.filter(campo => !igualesPorContenido(a[campo], b[campo]));
}

/** Mensaje de rechazo de 1.5: la operación cambió entre que el caller tomó
 *  su copia (la base) y el cierre. */
export function mensajeOperacionCambio(op: Operacion, campos: CampoAjenoAlCierre[]): string {
  return `La operación ${etiquetaOp(op)} cambió desde que la abriste (${campos.map(c => ETIQUETA_CAMPO[c]).join(', ')}). ` +
    'Volvé a abrirla para ver los cambios.';
}

function esNumeroFinito(x: unknown): boolean {
  return typeof x === 'number' && Number.isFinite(x);
}

/** 1.2: km y multiplicadores que no son un número finito. 0 es válido;
 *  null, undefined, '' y NaN no. Devuelve los nombres de los campos. */
export function camposNumericosInvalidos(op: Operacion): string[] {
  const campos: ('km' | 'multiplicadorCliente' | 'multiplicadorChofer')[] =
    ['km', 'multiplicadorCliente', 'multiplicadorChofer'];
  return campos.filter(campo => !esNumeroFinito(op[campo]));
}

/** 1.2, después del recálculo: los números de valoresNuevos que no son
 *  finitos, como 'cliente.aCobrar'. adExtraValor es opcional: ausente no
 *  cuenta. */
export function valoresNoFinitos(valores: Valores): string[] {
  const invalidos: string[] = [];
  (['cliente', 'chofer'] as const).forEach(lado => {
    Object.entries(valores[lado]).forEach(([campo, valor]) => {
      if (campo === 'adExtraValor' && valor === undefined) return;
      if (!esNumeroFinito(valor)) invalidos.push(`${lado}.${campo}`);
    });
  });
  return invalidos;
}

/** Texto con el que el cierre rechaza una operación sin valores calculados.
 *  Es el mismo que lanza ValoresOpService.calcularValoresCierre: el cierre
 *  individual tiene que seguir mostrando exactamente ese mensaje. */
export const MENSAJE_SIN_VALORES =
  'La operación no tiene valoresNuevos calculados — no se puede facturar (tarifa no resuelta al alta/cierre)';

/** 1.1 y la segunda mitad de 1.2. `recibida` es la operación que le llegó
 *  al coordinador; `recalculo`, el resultado de calcularCierre sobre un
 *  structuredClone de ella (calcularCierre muta su argumento). Compara
 *  contra el MISMO objeto, nunca contra el documento: en el modal la
 *  recibida trae km tipeados y no guardados. Devuelve el motivo del rechazo
 *  o null. */
export function motivoRechazoRecalculo(recibida: Operacion, recalculo: ResultadoCalculoTarifa): string | null {
  const calculados = recalculo.op.valoresNuevos;
  if (!calculados || recalculo.errores.length > 0) {
    return MENSAJE_SIN_VALORES;
  }
  const noFinitos = valoresNoFinitos(calculados);
  if (noFinitos.length > 0) {
    return `Los valores calculados de la operación ${etiquetaOp(recibida)} no son números válidos ` +
      `(${noFinitos.join(', ')}). Revisá su tarifa antes de cerrarla.`;
  }
  if (!igualesPorContenido(calculados, recibida.valoresNuevos)) {
    return `Los valores guardados de la operación ${etiquetaOp(recibida)} no coinciden con los de su tarifa. ` +
      'Abrila desde el tablero, revisala y guardala antes de cerrar.';
  }
  return null;
}

/** Mismo criterio que OperacionService.validarBaja. */
export function etiquetaOp(op: Operacion): string | number {
  return op.numeroOperacion ?? op.idOperacion;
}
