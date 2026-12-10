import { MarcaListaParaCerrar, Operacion, Valores } from 'src/app/interfaces/operacion';
import { AvisoCierre } from 'src/app/interfaces/cierre-lote';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { ResultadoCalculoTarifa } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { igualesPorContenido } from './igualdad.util';

/** Reglas puras del cierre y de la edición de una operación (frente cierre
 *  en lote; diseño: docs/disenos/cierre-en-lote.md): las listas de campos y
 *  su chequeo de tipos, la marca (marcaResultante), los motivos de rechazo y
 *  los avisos. Las usan OperacionService (rechazoCierre / validarCierre /
 *  cerrarOperacion / editarOperacion), CierreLoteService y
 *  ModalDetalleOpComponent. */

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

/** Campos de la Operación que ESCRIBE la edición de un InformeOp
 *  (InformeOpService.armarEscriturasEdicion, frente vigencia de tarifas,
 *  bloque 2): escritura parcial, sólo estos; el resto del documento queda como
 *  está. Son los que arma el editor (InformeOpEditorComponent.armarOperacionEditada),
 *  el que recalcula el motor (valoresNuevos) y las referencias que re-apunta
 *  el recálculo por vigencia (en el gesto manual son iguales a las del
 *  documento, y se comparan igual).
 *  **Si el editor gana un campo, va acá;** si no, no se escribe. Es otra
 *  lista que las tres de editarOperacion a propósito: CamposSinClasificar
 *  clasifica para ese gesto, no para éste. La comparación contra la base usa
 *  CAMPOS_DE_LA_EDICION entero (escritos + los que el cálculo lee). El
 *  compilador sólo verifica los nombres: que el editor escriba un campo que
 *  no esté acá no lo detecta. */
export const CAMPOS_DE_LA_EDICION_DE_INFORME_OP = [
  'km',
  'acompaniante',
  'acompanianteCant',
  'observaciones',
  'hojaRuta',
  'adExtra',
  'multiplicadorCliente',
  'multiplicadorChofer',
  'tarifaBaseManualCliente',
  'tarifaBaseManualChofer',
  'valoresNuevos',
  'tarifaAplicadaCliente',
  'tarifaAplicadaChofer',
] as const satisfies readonly CampoDeLaEdicion[];

/** Los CAMPOS_DE_LA_EDICION_DE_INFORME_OP de `op`, listos para una escritura
 *  parcial. Un campo ausente (undefined) no va: queda ausente, como quedaba
 *  con la reescritura entera (Firestore rechaza undefined). */
export function camposEdicionDeInformeOp(op: Operacion): Partial<Pick<Operacion, typeof CAMPOS_DE_LA_EDICION_DE_INFORME_OP[number]>> {
  return camposDe(op, CAMPOS_DE_LA_EDICION_DE_INFORME_OP);
}

/** Campos del InformeOp que la edición desde una liquidación
 *  (InformeLiqService.editarInformeOp) NO posee: los toma del documento
 *  releído en la transacción, no de la copia del editor
 *  (docs/disenos/editar-informe-op-en-liquidacion.md, EIL-5).
 *
 *  **Por qué estos tres.** Son de la máquina de estados de la liquidación
 *  (los escriben crearNuevo, emitirBorrador, eliminarBorrador y
 *  revertirEmitido), no del editor. El editor edita km, acompañantes,
 *  observaciones y los valores.
 *
 *  **Qué pasa sin esto.** armarEscriturasEdicion escribe el InformeOp con
 *  agregarEscrituraInformeOpCompleto, que es modo 'reemplazar' y sólo saca
 *  id/idInfOp: todo lo demás sale de la copia del editor. En
 *  InformeOpService.editar eso es inofensivo, porque sus guardas R4a–c
 *  (activo, sin idInfLiq, sin bloqueo) garantizan que estos tres campos de la
 *  copia coinciden con el documento. En editarInformeOp esas guardas no se
 *  portan (EIL-4: rechazarían todos los casos) y nada ocupa su lugar. Dos
 *  daños concretos, los dos con el editor abierto, que es una ventana de
 *  minutos:
 *   - Emitir el borrador devuelve el InformeOp a 'proforma' dentro de una
 *     liquidación 'emitido'. Desde ahí validarInformesDelEmitido lanza, y
 *     revertirEmitido —el único camino de vuelta desde 'emitido'— queda
 *     cerrado para siempre.
 *   - bloqueadoPorContraparte se pisa en las dos direcciones: o se apaga y se
 *     rompe la regla de bloqueo de proformas, o se vuelve a prender y el
 *     informe queda bloqueado sin nadie que lo desbloquee.
 *
 *  **No hay chequeo de omisión**, a diferencia de CamposSinClasificar para
 *  Operacion: un campo nuevo de InformeOpNuevo que sea de la máquina de
 *  estados y no entre en esta lista se va a escribir igual desde la copia. El
 *  `satisfies` sólo ataja un nombre mal escrito. Clasificar todo
 *  InformeOpNuevo es el trabajo de pasar el InformeOp a escritura parcial,
 *  que es la deuda de observacionInforme (CLAUDE.md) y queda fuera de
 *  alcance.
 *
 *  **No se generaliza a InformeOpService.editar:** ahí R4a–c ya fijan estos
 *  tres campos iguales al documento, así que sería un no-op, y unificarlo
 *  borraría la razón por la que existe acá. */
export const CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO = [
  'estado',
  'idInfLiq',
  'bloqueadoPorContraparte',
] as const satisfies readonly (keyof InformeOpNuevo)[];

/** La copia del editor con los CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO
 *  del releído. No muta ninguna de las dos entradas. `releido` es no nulo a
 *  propósito: cuando corre, la guarda del documento inexistente (G1) ya
 *  rechazó. Un campo ausente en el releído queda ausente (Firestore rechaza
 *  undefined), como en tomarDelDocumento. Sirve igual para la contraparte en
 *  sync 'completo', que también es un InformeOp completo. */
export function tomarDelInformeReleido<T extends InformeOpNuevo>(copia: T, releido: InformeOpNuevo): T {
  const resultado: T = { ...copia };
  CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO.forEach(campo => {
    if (releido[campo] === undefined) {
      delete (resultado as Partial<InformeOpNuevo>)[campo];
    } else {
      (resultado as InformeOpNuevo)[campo] = releido[campo] as never;
    }
  });
  return resultado;
}

/** Campos de la Operación que escribe el recálculo por vigencia sobre una
 *  ABIERTA (OperacionService.recalcularPorVigencia, frente vigencia de
 *  tarifas, bloque 3): escritura parcial, sólo estos. Las dos referencias
 *  re-apuntadas, valoresNuevos compuesto y la marca en null (decisión 11:
 *  aprobaba valores calculados con otra tarifa). No hay comparación contra
 *  una base: el cálculo sale de la operación releída en la misma
 *  transacción. Una cerrada no usa esta lista: va por
 *  InformeOpService.armarEscriturasEdicion (CAMPOS_DE_LA_EDICION_DE_INFORME_OP).
 *  **Si el recálculo de una abierta gana un campo, va acá;** si no, no se
 *  escribe. */
export const CAMPOS_DEL_RECALCULO_DE_ABIERTA = [
  'tarifaAplicadaCliente',
  'tarifaAplicadaChofer',
  'valoresNuevos',
  'listaParaCerrar',
] as const satisfies readonly (keyof Operacion)[];

/** Los CAMPOS_DEL_RECALCULO_DE_ABIERTA de `op`, listos para una escritura
 *  parcial (sin los ausentes, como camposEdicionDeInformeOp). */
export function camposRecalculoDeAbierta(op: Operacion): Partial<Pick<Operacion, typeof CAMPOS_DEL_RECALCULO_DE_ABIERTA[number]>> {
  return camposDe(op, CAMPOS_DEL_RECALCULO_DE_ABIERTA);
}

function camposDe<C extends keyof Operacion>(op: Operacion, lista: readonly C[]): Partial<Pick<Operacion, C>> {
  const campos: Partial<Pick<Operacion, C>> = {};
  lista.forEach(campo => {
    if (op[campo] !== undefined) campos[campo] = op[campo];
  });
  return campos;
}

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

/** El sync con que se tiene que escribir la contraparte de un InformeOp
 *  editado, según su estado releído: 'completo' ⇔ 'activo', 'soloMonto' ⇔
 *  'proforma'/'liquidado', null ⇔ 'anulado' o inexistente. Es de
 *  InformeOpService.editar y la va a compartir la edición desde una
 *  liquidación (docs/disenos/editar-informe-op-en-liquidacion.md, EIL-7),
 *  para que los dos gestos no puedan divergir en qué cuenta como "la
 *  contraparte cambió". */
export function syncEsperadoContraparte(contraActual: InformeOpNuevo | null): 'completo' | 'soloMonto' | null {
  if (!contraActual || contraActual.estado === 'anulado') return null;
  return contraActual.estado === 'activo' ? 'completo' : 'soloMonto';
}

/** Mensaje de rechazo cuando el sync del resultado del editor no es el que
 *  corresponde al estado releído de la contraparte (syncEsperadoContraparte). */
export function mensajeContraparteCambio(
  idContraparte: string | undefined,
  syncResultado: 'completo' | 'soloMonto' | null,
  contraActual: InformeOpNuevo | null,
): string {
  const antes = syncResultado === 'completo' ? 'activo' : syncResultado === 'soloMonto' ? 'proforma o liquidado' : 'anulado';
  return `La contraparte (InformeOp ${idContraparte}) cambió de estado desde que abriste el editor ` +
    `(estaba '${antes}', ahora '${contraActual?.estado ?? 'inexistente'}'). Volvé a abrirlo para ver los cambios.`;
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

/** Por qué una operación no se puede cerrar (factibilidad: la escritura
 *  fallaría o corrompería algo). El tipo lo poseen las reglas del cierre
 *  —este util y OperacionService—; la validación del lote (bloque 5) lo
 *  consume y no define otro. Cada código sale de un solo lugar:
 *  - de OperacionService.rechazoCierre: 'noAbierta', 'enLiquidacion',
 *    'resumenProcesado', 'numeroInvalido';
 *  - de rechazoRecalculo (1.1 y la segunda mitad de 1.2): 'sinValores',
 *    'valoresNoFinitos', 'valoresDesfasados' (el valoresNuevos guardado no
 *    coincide con un recálculo fresco);
 *  - del pre-chequeo de cerrarOperacion: 'informeOpExistente';
 *  - de armarCierre, cuando lanza (lo que hoy sale por un throw de los
 *    factories y no por una guarda, p. ej. las dos tarifaAplicada* nulas
 *    sin ser eventual): 'armadoFallido', con el texto del throw. */
export type MotivoRechazoCierre =
  | 'noAbierta'
  | 'enLiquidacion'
  | 'resumenProcesado'
  | 'numeroInvalido'
  | 'sinValores'
  | 'valoresNoFinitos'
  | 'valoresDesfasados'
  | 'informeOpExistente'
  | 'armadoFallido';

/** Un rechazo del cierre: el código, para agrupar y contar, y el texto que
 *  ve el usuario (el mismo que el cierre individual). */
export interface RechazoCierre {
  motivo: MotivoRechazoCierre;
  mensaje: string;
}

/** 1.1 y la segunda mitad de 1.2. `recibida` es la operación que le llegó
 *  al coordinador; `recalculo`, el resultado de calcularCierre sobre un
 *  structuredClone de ella (calcularCierre muta su argumento). Compara
 *  contra el MISMO objeto, nunca contra el documento: en el modal la
 *  recibida trae km tipeados y no guardados. Devuelve el rechazo o null. */
export function rechazoRecalculo(recibida: Operacion, recalculo: ResultadoCalculoTarifa): RechazoCierre | null {
  const calculados = recalculo.op.valoresNuevos;
  if (!calculados || recalculo.errores.length > 0) {
    return { motivo: 'sinValores', mensaje: MENSAJE_SIN_VALORES };
  }
  const noFinitos = valoresNoFinitos(calculados);
  if (noFinitos.length > 0) {
    return {
      motivo: 'valoresNoFinitos',
      mensaje: `Los valores calculados de la operación ${etiquetaOp(recibida)} no son números válidos ` +
        `(${noFinitos.join(', ')}). Revisá su tarifa antes de cerrarla.`,
    };
  }
  if (!igualesPorContenido(calculados, recibida.valoresNuevos)) {
    return {
      motivo: 'valoresDesfasados',
      mensaje: `Los valores guardados de la operación ${etiquetaOp(recibida)} no coinciden con los de su tarifa. ` +
        'Abrila desde el tablero, revisala y guardala antes de cerrar.',
    };
  }
  return null;
}

/** Texto del pre-chequeo de cerrarOperacion (ya hay un InformeOp no anulado
 *  para la operación). Lo comparten el cierre y la validación del lote. */
export function mensajeInformeOpExistente(idOperacion: string): string {
  return `Ya existe un InformeOp para la operación ${idOperacion}.`;
}

/** Cuántos rechazos hay de cada motivo (sólo los motivos presentes). */
export function contarPorMotivo(
  rechazos: readonly { motivo: MotivoRechazoCierre }[],
): Partial<Record<MotivoRechazoCierre, number>> {
  const cuenta: Partial<Record<MotivoRechazoCierre, number>> = {};
  for (const { motivo } of rechazos) cuenta[motivo] = (cuenta[motivo] ?? 0) + 1;
  return cuenta;
}

/** Avisos informativos de una operación que SE PUEDE cerrar (juicio, no
 *  factibilidad: nunca bloquean; ver "Factibilidad no es juicio" en
 *  docs/disenos/cierre-en-lote.md). Son los "calcula cero" de la auditoría,
 *  B2, más la falta de documentación. Se leen del objeto tal como está:
 *  para una cerrable, su valoresNuevos es el del recálculo (1.1).
 *  `generalVigente`: si hay una General vigente a la fecha de la operación
 *  (TarifarioService.getTarifaGeneralVigente), de donde sale el acompañante
 *  de una eventual. Estar sin marcar no es un aviso: es un grupo propio. */
export function avisosDeCierre(op: Operacion, generalVigente: boolean): AvisoCierre[] {
  const avisos: AvisoCierre[] = [];
  const esEventual = op.datosTarifaEventual != null;
  if (op.km === 0) avisos.push('sinKm');
  if (!Array.isArray(op.documentacion) || op.documentacion.length === 0) avisos.push('sinDocumentacion');
  if (op.adExtra == null) avisos.push('sinAdicional');
  if (op.multiplicadorCliente === 0 || op.multiplicadorChofer === 0) avisos.push('multiplicadorCero');
  if (esEventual && (op.datosTarifaEventual?.cliente.valor === 0 || op.datosTarifaEventual?.chofer.valor === 0)) {
    avisos.push('eventualValorCero');
  }
  // B2: con acompañante, una cantidad undefined cuenta como 1; sólo 0 calcula cero.
  if (op.acompaniante && op.acompanianteCant === 0) avisos.push('acompanianteSinCantidad');
  if (esEventual && op.acompaniante && !generalVigente) avisos.push('acompEventualSinGeneral');
  if (op.valoresNuevos && (op.valoresNuevos.cliente.aCobrar === 0 || op.valoresNuevos.chofer.aPagar === 0)) {
    avisos.push('totalCero');
  }
  return avisos;
}

/** Mismo criterio que OperacionService.validarBaja. */
export function etiquetaOp(op: Operacion): string | number {
  return op.numeroOperacion ?? op.idOperacion;
}
