import { ConId } from './conId';
import { Operacion } from './operacion';
import type { MotivoRechazoCierre } from 'src/app/shared/utils/cierre-op.util';

/** Tipos de la validación previa del cierre en lote (frente cierre en lote,
 *  bloque 5; diseño: docs/disenos/cierre-en-lote.md, "Tipos del lote").
 *  Los tipos de la ejecución (bloque 7) se agregan con ese bloque. */

/** Avisos informativos (juicio): nunca bloquean. Son los "calcula cero" de
 *  la auditoría (B2) más la falta de documentación. Estar sin marcar no es
 *  un aviso: es un grupo propio de la confirmación (bloque 6). */
export type AvisoCierre =
  | 'sinKm'                   // km === 0
  | 'sinDocumentacion'        // documentacion vacía
  | 'sinAdicional'            // adExtra nulo
  | 'multiplicadorCero'       // algún multiplicador en 0 → ese lado entero en 0
  | 'eventualValorCero'       // eventual con valor 0 en algún lado
  | 'acompanianteSinCantidad' // acompaniante true con cantidad 0 → acompañante 0
  | 'acompEventualSinGeneral' // eventual sin General vigente a la fecha → acompañante 0
  | 'totalCero';              // aCobrar o aPagar en 0

/** Una operación que pasa la factibilidad, con sus avisos. */
export interface OpCerrable {
  op: ConId<Operacion>;
  avisos: AvisoCierre[];
}

/** Una operación que no se puede cerrar. `motivo` es el código tipado de
 *  las reglas del cierre (MotivoRechazoCierre, lo poseen cierre-op.util y
 *  OperacionService); `mensaje`, el texto para el usuario. */
export interface OpRechazada {
  op: ConId<Operacion>;
  motivo: MotivoRechazoCierre;
  mensaje: string;
}

/** Resultado de la pasada de factibilidad sobre la selección: los cuatro
 *  grupos de la confirmación (bloque 6), ya decididos. */
export interface ValidacionLote {
  cerrablesMarcadas: OpCerrable[];       // pasan la factibilidad, con marca
  cerrablesSinMarcar: OpCerrable[];      // pasan la factibilidad, seleccionadas sin marca
  rechazadas: OpRechazada[];             // no pasan, con el motivo
  abiertasSinMarcar: ConId<Operacion>[]; // del filtro, sin marca y no seleccionadas
  /** Cuántas rechazadas hay de cada motivo (sólo los presentes). Por
   *  ejemplo, `valoresDesfasados` cuenta las abiertas cuyo valoresNuevos
   *  guardado no coincide con un recálculo fresco. */
  rechazosPorMotivo: Partial<Record<MotivoRechazoCierre, number>>;
}

/** Lo que la revisión le entrega al lote (bloque 7): los tildados de los
 *  grupos 1 y 2, separados por el grupo por el que entraron. La ejecución
 *  necesita la separación para la guarda de marca vigente. */
export interface SeleccionLote {
  marcadas: ConId<Operacion>[];
  sinMarcar: ConId<Operacion>[];
}
