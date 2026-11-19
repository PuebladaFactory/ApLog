import { ConId, ConIdType } from './conId';
import { Operacion, Valores } from './operacion';
import { RefTarifaAplicada } from './ref-tarifa-aplicada';
import { Tarifa } from './tarifa';
import { TarifaEspecial } from './tarifa-especial';

/** Tipos del recálculo de operaciones por vigencia de tarifas
 *  (docs/disenos/vigencia-de-tarifas-y-recalculo.md, "Contratos → Tipos").
 *  Molde de interfaces/cierre-lote.ts, sin compartir tipos con él. */

export type LadoRecalculo = 'cliente' | 'chofer';

/** Por qué una operación del rango con algún lado en el linaje no se recalcula. Contables,
 *  como MotivoRechazoCierre (el panel agrupa por motivo). */
export type MotivoExclusionRecalculo =
  | 'ladoNoLibre'              // un lado a recalcular está en proforma o liquidado (incluye liquidadas totales)
  | 'inconsistente'            // banderas libres pero InformeOp ausente, no 'activo' o con idInfLiq
  | 'noCalculable'             // el motor no dio valores, o la categoría cambió en la versión nueva (punto 3)
  | 'sinVersionEnFecha'        // el linaje no tiene versión en op.fecha
  | 'linajeAmbiguo';           // más de una versión del linaje rige en op.fecha (retrodatado viejo)

/** Informan, nunca excluyen. */
export type AvisoRecalculo =
  | 'otroLadoDesfasado'        // el lado que no se recalcula daría otro valor: no se escribe (0.5)
  | 'contraparteEnLiquidacion' // se actualiza contraParte.monto y el totalContraParte de un InformeLiq
  | 'comisionLiquidada';       // el lado cliente cambia y la comisión ya se liquidó: genera ajuste (C4)

export interface LadoPlan {
  lado: LadoRecalculo;
  refActual: RefTarifaAplicada;
  refNueva: RefTarifaAplicada;     // misma sección/categoría, idTarifa de la versión para op.fecha
  totalActual: number;             // aCobrar o aPagar guardado
  totalNuevo: number;              // del cálculo en seco
}

/** El InformeLiq de la contraparte cuando está dentro de uno (aviso 'contraparteEnLiquidacion'):
 *  el panel dice en qué estado está el informe cuyo total de referencia se actualiza. */
export interface ContraparteEnLiquidacion {
  idInfLiq: string;
  numeroInterno: string | null;    // InformeLiqNuevo.numeroInterno: null en borrador, se asigna al emitir
  estado: 'borrador' | 'emitido' | 'facturado';
}

export interface OpRecalculable {
  op: ConId<Operacion>;
  lados: LadoPlan[];               // uno o dos, nunca vacío
  avisos: AvisoRecalculo[];
  contraparteEnLiquidacion: ContraparteEnLiquidacion | null;
}

export interface OpExcluida {
  op: ConId<Operacion>;
  motivo: MotivoExclusionRecalculo;
  mensaje: string;
}

export interface AlcanceRecalculo {
  /** El linaje que se alinea y la fecha desde la que se alinea (0.2): la vigenciaDesde de la
   *  versión desde la que se abrió el panel. */
  idsLinaje: string[];
  nombreTarifa: string;
  desde: string;
  abiertas: OpRecalculable[];
  cerradas: OpRecalculable[];
  excluidas: OpExcluida[];
  excluidasPorMotivo: Partial<Record<MotivoExclusionRecalculo, number>>;
  /** Informativo, no entra al recálculo: eventuales con acompañante en el rango cuando el
   *  linaje es la General (B2, su acompañante sale de la General vigente a op.fecha). */
  eventualesConAcompaniante: number;
  leidas: number;                  // operaciones del rango, para el contador del panel
}

export type EstadoRecalculoOp = 'recalculada' | 'fallo' | 'omitida' | 'sinProcesar';
/** Sólo 'yaAlineada': el coordinador devuelve sus rechazos como texto, así
 *  que "ya no está" o "cambió" no se pueden distinguir de una falla (la misma
 *  deuda que el lote, "El rechazo del coordinador no está tipado"). Cuando se
 *  tipen, vuelven 'noEsta' y 'cambio'. */
export type MotivoOmisionRecalculo = 'yaAlineada';

export interface ResultadoRecalculoOp {
  op: ConId<Operacion>;
  estado: EstadoRecalculoOp;
  motivoOmision?: MotivoOmisionRecalculo;
  mensaje?: string;
}

/** Resultado de UNA tanda (punto 4). `quedan` = cuántas del alcance quedaron fuera de la tanda
 *  por el tamaño: el panel ofrece seguir con ellas. */
export interface ResumenTandaRecalculo {
  resultados: ResultadoRecalculoOp[];
  fin: 'completo' | 'detenido' | 'fallasConsecutivas';
  quedan: number;
}

/** El linaje con el que se recalcula (OperacionService.linajeParaRecalculo). */
export interface LinajeRecalculo {
  ids: Set<string>;
  versiones: (ConIdType<Tarifa> | ConIdType<TarifaEspecial>)[];
}

/** Lo que el recálculo haría con una operación, sin leer ni escribir
 *  (OperacionService.prepararRecalculo). `editada`: con las referencias
 *  re-apuntadas y valoresNuevos compuesto; `recalculado`: lo que dio el motor
 *  para los dos lados. */
export type PreparacionRecalculo =
  | { tipo: 'yaAlineada' }
  | { tipo: 'excluida'; motivo: MotivoExclusionRecalculo; mensaje: string }
  | {
      tipo: 'recalculable';
      lados: LadoRecalculo[];
      ladosConservados: LadoRecalculo[];
      editada: ConId<Operacion>;
      recalculado: Valores;
    };

export interface OpcionesEjecucionRecalculo {
  alAvanzar(i: number, n: number, resultado: ResultadoRecalculoOp): void;
  detener(): boolean;
}
