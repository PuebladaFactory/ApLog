import { Injectable } from '@angular/core';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import {
  GrupoLote, OpCerrable, OpRechazada, OpcionesEjecucionLote, ResultadoCierreEnLote, ResumenEjecucionLote,
  SeleccionLote, ValidacionLote,
} from 'src/app/interfaces/cierre-lote';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import {
  RechazoCierre, avisosDeCierre, contarPorMotivo, mensajeInformeOpExistente,
} from 'src/app/shared/utils/cierre-op.util';

/** Cierre de operaciones en lote (docs/disenos/cierre-en-lote.md): la
 *  validación previa (bloque 5, `validar`, no escribe nada) y la ejecución
 *  (bloque 7, `ejecutar`, que llama a cerrarOperacion por operación).
 *
 *  Toda la factibilidad sale de las reglas del cierre individual, en el
 *  mismo orden que cerrarOperacion: el pre-chequeo de InformeOp
 *  preexistente, OperacionService.rechazoCierre (las reglas de
 *  validarCierre, con el motivo tipado) y armarCierre en seco. Si la
 *  validación del lote necesita una regla que esas tres no tienen, falta en
 *  el coordinador, no acá.
 *
 *  Lo que NO evalúa, a propósito:
 *  - la marca: decide en qué grupo cae una operación, no si se puede cerrar;
 *  - la guarda de marca vigente del bloque 7: se chequea al cerrar, sobre la
 *    copia fresca. */
@Injectable({ providedIn: 'root' })
export class CierreLoteService {

  /** Tope de operaciones por lote. Baranda contra un gesto inusual (cerrar
   *  un mes entero), no restricción del uso normal: un día de trabajo en demo
   *  son ~20 operaciones (agosto 2026: 508 en el mes). Confirmado por la
   *  medición de contención en demo (docs/disenos/cierre-en-lote.md, bloque
   *  7, "Medición de contención"). La selección de tablero-op lo aplica al
   *  tildar (bloque 6). */
  static readonly MAX_OPERACIONES_LOTE = 100;

  /** Fallas seguidas que cortan la ejecución: una es un accidente, tres son
   *  el entorno (red, permisos, contención). */
  static readonly FALLAS_CONSECUTIVAS_CORTE = 3;

  /** Texto del log de cada cierre del lote (el CERRAR de registroLog). */
  static readonly MSJ_LOG = 'Cierre de Operación — en lote';

  constructor(
    private operacionServ: OperacionService,
    private informeOpServ: InformeOpService,
    private tarifario: TarifarioService,
  ) {}

  /** Pasada de factibilidad sobre la selección.
   *  - `seleccion`: las operaciones que el usuario quiere cerrar.
   *  - `abiertasDelFiltro`: las abiertas que el tablero muestra, para el
   *    grupo de abiertas sin marcar que quedaron afuera.
   *  Una sola lectura agrupada (InformeOp preexistente); el resto se evalúa
   *  con el documento y con lo que está en memoria (tarifario, choferes). Si
   *  esa lectura falla, la promesa se rechaza: sin ella no se puede afirmar
   *  que nada sea cerrable. */
  async validar(seleccion: ConId<Operacion>[], abiertasDelFiltro: ConId<Operacion>[]): Promise<ValidacionLote> {
    const conInforme = await this.informeOpServ.idsOperacionConInforme(seleccion.map(op => op.idOperacion));

    const cerrablesMarcadas: OpCerrable[] = [];
    const cerrablesSinMarcar: OpCerrable[] = [];
    const rechazadas: OpRechazada[] = [];

    for (const op of seleccion) {
      const rechazo = this.rechazoDeLote(op, conInforme);
      if (rechazo) {
        rechazadas.push({ op, ...rechazo });
        continue;
      }
      const cerrable: OpCerrable = {
        op,
        avisos: avisosDeCierre(op, this.tarifario.getTarifaGeneralVigente(op.fecha) !== undefined),
      };
      (op.listaParaCerrar != null ? cerrablesMarcadas : cerrablesSinMarcar).push(cerrable);
    }

    const seleccionados = new Set(seleccion.map(op => op.idOperacion));
    const abiertasSinMarcar = abiertasDelFiltro.filter(op =>
      !seleccionados.has(op.idOperacion)
      && op.estado?.ciclo === 'abierta'
      && op.listaParaCerrar == null,
    );

    return {
      cerrablesMarcadas,
      cerrablesSinMarcar,
      rechazadas,
      abiertasSinMarcar,
      rechazosPorMotivo: contarPorMotivo(rechazadas),
    };
  }

  /** Lo que haría fallar el cierre de `op`, en el orden de cerrarOperacion.
   *  armarCierre se llama en seco (no escribe: sólo generarId, que no hace
   *  red) para que todo throw de los factories salga como motivo antes de
   *  escribir nada en vez de como falla a mitad del lote. */
  private rechazoDeLote(op: ConId<Operacion>, conInforme: Set<string>): RechazoCierre | null {
    if (conInforme.has(op.idOperacion)) {
      return { motivo: 'informeOpExistente', mensaje: mensajeInformeOpExistente(op.idOperacion) };
    }
    const rechazo = this.operacionServ.rechazoCierre(op);
    if (rechazo) return rechazo;
    try {
      this.operacionServ.armarCierre(op, 'Validación del cierre en lote');
    } catch (e: unknown) {
      return { motivo: 'armadoFallido', mensaje: e instanceof Error ? e.message : String(e) };
    }
    return null;
  }
  /** Ejecución del lote (bloque 7). En serie, un await por operación, en el
   *  orden de la confirmación: primero las marcadas, después las sin marcar.
   *  Cada cierre es una llamada a OperacionService.cerrarOperacion: el lote
   *  no reimplementa ni rodea ninguna regla del coordinador.
   *
   *  Por operación, antes de cerrarla:
   *   1. la copia FRESCA del listener (getOperacionesActuales), no la de la
   *      revisión: entre las dos pueden pasar minutos. Si ya no está, se omite;
   *   2. OperacionService.rechazoCierre sobre la copia fresca: si ya no pasa
   *      (p. ej. otra pestaña la cerró), se omite. El usuario confirmó otra
   *      cosa;
   *   3. guarda de marca vigente, sólo para las que entraron por 'marcadas':
   *      sin marca en este momento, se omite. Presencia, no identidad: una
   *      marca puesta por otro sobre los valores actuales vale. Las que
   *      entraron por 'sinMarcar' no exigen nada.
   *  Después, cerrarOperacion(fresca, fresca, MSJ_LOG): la copia fresca es
   *  también la base de 1.5. Si el listener está mudo, la copia es vieja y el
   *  coordinador la rechaza: cuenta como fallo.
   *
   *  Detener se consulta antes de cada operación (la que está en curso
   *  termina). Tres fallos seguidos cortan; un 'cerrada' reinicia la cuenta y
   *  una omitida no suma ni reinicia. Lo que no se procesó queda
   *  'sinProcesar'. */
  async ejecutar(seleccion: SeleccionLote, opciones: OpcionesEjecucionLote): Promise<ResumenEjecucionLote> {
    const cola: { op: ConId<Operacion>; grupo: GrupoLote }[] = [
      ...seleccion.marcadas.map(op => ({ op, grupo: 'marcadas' as const })),
      ...seleccion.sinMarcar.map(op => ({ op, grupo: 'sinMarcar' as const })),
    ];
    const n = cola.length;
    const resultados: ResultadoCierreEnLote[] = [];
    let fin: ResumenEjecucionLote['fin'] = 'completo';
    let fallasSeguidas = 0;

    for (let i = 0; i < n; i++) {
      if (opciones.detener()) {
        fin = 'detenido';
        break;
      }
      if (fallasSeguidas >= CierreLoteService.FALLAS_CONSECUTIVAS_CORTE) {
        fin = 'fallasConsecutivas';
        break;
      }

      const resultado = await this.procesar(cola[i].op, cola[i].grupo);
      if (resultado.estado === 'fallo') fallasSeguidas++;
      if (resultado.estado === 'cerrada') fallasSeguidas = 0;
      resultados.push(resultado);
      opciones.alAvanzar(i + 1, n, resultado);
    }

    // El corte se decide antes de la siguiente: si el tercer fallo fue la
    // última del lote, el lote igual terminó completo.
    for (let i = resultados.length; i < n; i++) {
      resultados.push({ op: cola[i].op, grupo: cola[i].grupo, estado: 'sinProcesar' });
    }
    return { resultados, fin };
  }

  private async procesar(deLaRevision: ConId<Operacion>, grupo: GrupoLote): Promise<ResultadoCierreEnLote> {
    const fresca = this.operacionServ.getOperacionesActuales()
      .find(op => op.idOperacion === deLaRevision.idOperacion);
    if (!fresca) {
      return {
        op: deLaRevision, grupo, estado: 'omitida', motivoOmision: 'noEsta',
        mensaje: 'Ya no está en el tablero (se dio de baja o cambió de fecha).',
      };
    }

    const rechazo = this.operacionServ.rechazoCierre(fresca);
    if (rechazo) {
      return {
        op: fresca, grupo, estado: 'omitida', motivoOmision: 'cambio',
        mensaje: `Cambió desde la revisión: ${rechazo.mensaje}`,
      };
    }

    if (grupo === 'marcadas' && fresca.listaParaCerrar == null) {
      return {
        op: fresca, grupo, estado: 'omitida', motivoOmision: 'desmarcada',
        mensaje: 'Se desmarcó mientras corría el lote: abrila y revisá qué cambió.',
      };
    }

    try {
      const r = await this.operacionServ.cerrarOperacion(fresca, fresca, CierreLoteService.MSJ_LOG);
      return r.exito
        ? { op: fresca, grupo, estado: 'cerrada' }
        : { op: fresca, grupo, estado: 'fallo', mensaje: r.mensaje };
    } catch (e: unknown) {
      // cerrarOperacion devuelve Resultado en todos sus caminos; esto es defensa.
      return { op: fresca, grupo, estado: 'fallo', mensaje: e instanceof Error ? e.message : String(e) };
    }
  }
}
