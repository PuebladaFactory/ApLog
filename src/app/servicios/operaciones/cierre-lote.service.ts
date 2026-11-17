import { Injectable } from '@angular/core';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { OpCerrable, OpRechazada, ValidacionLote } from 'src/app/interfaces/cierre-lote';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import {
  RechazoCierre, avisosDeCierre, contarPorMotivo, mensajeInformeOpExistente,
} from 'src/app/shared/utils/cierre-op.util';

/** Cierre de operaciones en lote (docs/disenos/cierre-en-lote.md). Hoy, la
 *  validación previa (bloque 5): no escribe ni cierra nada. La ejecución es
 *  el bloque 7.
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
   *  son ~20 operaciones (agosto 2026: 508 en el mes). Valor provisorio: se
   *  revisa después de la medición de contención en demo. La selección de
   *  tablero-op lo aplica al tildar (bloque 6). */
  static readonly MAX_OPERACIONES_LOTE = 100;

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
}
