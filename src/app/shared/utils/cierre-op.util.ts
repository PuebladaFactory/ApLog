import { MarcaListaParaCerrar, Operacion, Valores } from 'src/app/interfaces/operacion';
import { ResultadoCalculoTarifa } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { igualesPorContenido } from './igualdad.util';

/** Reglas puras del cierre y de la edición de una operación (frente cierre
 *  en lote, bloques 1 y 2; diseño: docs/disenos/cierre-en-lote.md). Las usa
 *  OperacionService.validarCierre / cerrarOperacion / editarOperacion. */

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

/** Campos que editarOperacion NO administra: no los toma de la copia del
 *  caller sino del documento releído en la transacción (bloque 2). Ningún
 *  gesto de edición los cambia, así que tomarlos del documento no le quita
 *  nada al usuario, y una operación que pasó a proforma (o a liquidada de un
 *  lado) mientras se editaba conserva sus banderas. */
export const CAMPOS_TOMADOS_DEL_DOCUMENTO = [
  'estado',
  'informeOpCliente',
  'informeOpChofer',
  'resumenProcesado',
] as const satisfies readonly (keyof Operacion)[];

export type CampoTomadoDelDocumento = typeof CAMPOS_TOMADOS_DEL_DOCUMENTO[number];

/** Campos que editarOperacion escribe desde la copia del caller (reemplaza el
 *  documento entero: son todos los de Operacion menos idOperacion, que no se
 *  persiste, y CAMPOS_TOMADOS_DEL_DOCUMENTO). Se comparan contra la base
 *  (concurrencia optimista, bloque 2: edición contra edición): si otro gesto
 *  cambió alguno desde que el caller armó su copia, la edición se rechaza en
 *  vez de pisarlo. Incluye los que el form no muestra (fecha, chofer,
 *  tarifas base manuales, etc.): la edición los reescribe igual, y otros
 *  escritores los tocan (InformeOpService.armarEscriturasEdicion,
 *  RecalculoComisionesService sobre cliente.comisiones).
 *  Un campo nuevo en Operacion tiene que decidir de qué lado cae: acá si la
 *  edición lo escribe desde la copia, en CAMPOS_TOMADOS_DEL_DOCUMENTO si lo
 *  toma del documento releído, en CAMPOS_CALCULADOS_EN_LA_EDICION si lo
 *  calcula. Si no está en ninguna de las tres, no compila (ver
 *  CamposSinClasificar). */
export const CAMPOS_DE_LA_EDICION = [
  'numeroOperacion',
  'fecha',
  'km',
  'documentacion',
  'hojaRuta',
  'observaciones',
  'cliente',
  'chofer',
  'vehiculo',
  'proveedor',
  'acompaniante',
  'acompanianteCant',
  'datosTarifaEventual',
  'tarifaAplicadaCliente',
  'tarifaAplicadaChofer',
  'valoresNuevos',
  'multiplicadorCliente',
  'multiplicadorChofer',
  'adExtra',
  'tarifaBaseManualCliente',
  'tarifaBaseManualChofer',
  // Campo muerto, sin escritores ni lectores (deuda "Cierre de operación — deuda
  // menor" en CLAUDE.md). Va acá por lo que hace hoy: si un documento lo
  // tuviera, la edición lo reescribe desde la copia. No reusarlo.
  'lockLiquidacion',
] as const satisfies readonly (keyof Operacion)[];

export type CampoDeLaEdicion = typeof CAMPOS_DE_LA_EDICION[number];

/** Campos CALCULADOS por la edición (bloque 3): no se toman del documento tal
 *  cual (el usuario puede cambiarlos en el mismo gesto en que edita) ni se
 *  escriben desde la copia (una edición que cambia valores puede borrarlos).
 *  Se calculan a partir de la base, el documento releído y la copia: la marca
 *  con marcaResultante. Quedan fuera de camposQueDifieren y de
 *  tomarDelDocumento. No meterlos en una de las otras dos listas para que
 *  compile: cualquiera de las dos rompe una regla del diseño. */
export const CAMPOS_CALCULADOS_EN_LA_EDICION = [
  'listaParaCerrar',
] as const satisfies readonly (keyof Operacion)[];

export type CampoCalculadoEnLaEdicion = typeof CAMPOS_CALCULADOS_EN_LA_EDICION[number];

/** Chequeo de compilación: todo campo de Operacion está clasificado para la
 *  edición. Si se agrega uno sin ubicarlo en una de las tres listas, este tipo
 *  deja de ser never y la asignación de abajo no compila, nombrando el campo. */
type CamposSinClasificar = Exclude<
  keyof Operacion,
  CampoDeLaEdicion | CampoTomadoDelDocumento | CampoCalculadoEnLaEdicion | 'idOperacion'
>;
const _todosClasificados: [CamposSinClasificar] extends [never] ? true : CamposSinClasificar = true;
void _todosClasificados;

/** Nombre legible de cada campo, para el mensaje de rechazo por cambio
 *  concurrente (1.5 del cierre y su par de la edición). */
const ETIQUETA_CAMPO: Record<CampoAjenoAlCierre | CampoDeLaEdicion, string> = {
  numeroOperacion: 'número de operación',
  fecha: 'fecha',
  chofer: 'chofer',
  vehiculo: 'vehículo',
  proveedor: 'proveedor',
  lockLiquidacion: 'bloqueo de liquidación',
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

/** Los campos de la lista que difieren entre a y b (igualesPorContenido:
 *  un campo ausente es igual a uno undefined, y el orden de las claves de un
 *  map no importa). Sin lista: CAMPOS_AJENOS_AL_CIERRE (1.5); la edición
 *  pasa CAMPOS_DE_LA_EDICION. */
export function camposQueDifieren(a: Operacion, b: Operacion): CampoAjenoAlCierre[];
export function camposQueDifieren<C extends CampoAjenoAlCierre | CampoDeLaEdicion>(
  a: Operacion, b: Operacion, campos: readonly C[],
): C[];
export function camposQueDifieren(
  a: Operacion, b: Operacion,
  campos: readonly (CampoAjenoAlCierre | CampoDeLaEdicion)[] = CAMPOS_AJENOS_AL_CIERRE,
): (CampoAjenoAlCierre | CampoDeLaEdicion)[] {
  return campos.filter(campo => !igualesPorContenido(a[campo], b[campo]));
}

/** La copia editada con CAMPOS_TOMADOS_DEL_DOCUMENTO reemplazados por los del
 *  documento releído (bloque 2). Un campo ausente (o undefined) en el
 *  documento queda ausente en el resultado: Firestore rechaza undefined. No
 *  muta ninguno de los dos. */
export function tomarDelDocumento<T extends Operacion>(copia: T, documento: Operacion): T {
  const resultado: T = { ...copia };
  CAMPOS_TOMADOS_DEL_DOCUMENTO.forEach(campo => {
    if (documento[campo] === undefined) {
      delete (resultado as Partial<Operacion>)[campo];
    } else {
      (resultado as Operacion)[campo] = documento[campo] as never;
    }
  });
  return resultado;
}

/** La marca de una operación; ausente y undefined se leen como null. */
function marcaDe(op: Operacion): MarcaListaParaCerrar | null {
  return op.listaParaCerrar ?? null;
}

/** Marca que escribe una edición (bloque 3; tabla "Quién pone y quién borra
 *  la marca" de docs/disenos/cierre-en-lote.md).
 *  - `base`: la operación desde la que el caller armó su copia.
 *  - `actual`: el documento releído en la transacción.
 *  - `nueva`: la copia que se va a escribir (con los campos del documento ya
 *    tomados, tomarDelDocumento).
 *  Si este gesto tocó la marca se decide comparando la COPIA contra la BASE,
 *  no contra el documento: el documento no distingue "lo cambió el usuario" de
 *  "lo cambió otro" (otra pestaña que marcó o desmarcó en el medio).
 *   1. La marca de la copia difiere de la de la base → es el gesto del usuario:
 *      null si la quitó, la nueva si la puso, cambie lo que cambie.
 *   2. Si no, la marca es heredada: la del documento releído. Sin marca → null.
 *   3. valoresNuevos igual que el documento → se conserva.
 *   4. valoresNuevos cambió y el único campo de datos distinto del documento
 *      es documentacion → se conserva (documentacion no entra en el cálculo).
 *   5. valoresNuevos cambió por cualquier otra cosa → null.
 *  "Campo de datos": CAMPOS_DE_LA_EDICION salvo valoresNuevos. Los demás
 *  campos de primer nivel no cuentan: los tomados del documento son iguales
 *  por construcción y la marca es la que se calcula. */
export function marcaResultante(base: Operacion, actual: Operacion, nueva: Operacion): MarcaListaParaCerrar | null {
  const deLaCopia = marcaDe(nueva);
  if (!igualesPorContenido(deLaCopia, marcaDe(base))) return deLaCopia;

  const heredada = marcaDe(actual);
  if (heredada === null) return null;
  if (igualesPorContenido(nueva.valoresNuevos, actual.valoresNuevos)) return heredada;

  const datosDistintos = CAMPOS_DE_LA_EDICION
    .filter(campo => campo !== 'valoresNuevos')
    .filter(campo => !igualesPorContenido(nueva[campo], actual[campo]));
  return datosDistintos.length === 1 && datosDistintos[0] === 'documentacion' ? heredada : null;
}

/** Para la pantalla que edita la copia (bloque 4, ModalDetalleOpComponent):
 *  la marca que la base traía, que este gesto no tocó, se pierde al guardar
 *  esta copia. Es marcaResultante con el documento igual a la base —lo único
 *  que la pantalla conoce—, así que dice lo mismo que va a escribir
 *  editarOperacion salvo un cambio concurrente, que esa decide con el
 *  documento releído. */
export function marcaHeredadaSePierde(base: Operacion, nueva: Operacion): boolean {
  const deLaBase = marcaDe(base);
  return deLaBase !== null
    && igualesPorContenido(marcaDe(nueva), deLaBase)
    && marcaResultante(base, base, nueva) === null;
}

/** Mensaje de rechazo por cambio concurrente: la operación cambió entre que
 *  el caller tomó su copia (la base) y el cierre (1.5) o la edición
 *  (bloque 2). */
export function mensajeOperacionCambio(op: Operacion, campos: (CampoAjenoAlCierre | CampoDeLaEdicion)[]): string {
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
