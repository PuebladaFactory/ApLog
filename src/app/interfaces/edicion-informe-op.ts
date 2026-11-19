import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';

/** Tipos de la edición de un InformeOp (EdicionInformeOpService.calcular,
 *  InformeOpService.editar, InformeLiqService.editarInformeOp). Salieron de
 *  InformeOpEditorComponent en el frente vigencia de tarifas (bloque 2 (e)). */

/** Lado de la operación: el chofer cubre también al proveedor. */
export type LadoEdicionInformeOp = 'cliente' | 'chofer';

/** Lo que hay que aplicarle a la contraparte, ya resuelto según su estado.
 *  'completo' → reemplazar valores/datosOperacion enteros (informe trae el
 *  objeto recalculado completo). 'soloMonto' → actualizar únicamente
 *  contraParte.monto (informe es parcial, solo eso). */
export interface ResultadoContraparteEdicion {
  idInfOp: string;
  sync: 'completo' | 'soloMonto';
  informe: ConId<InformeOpNuevo> | { contraParte: { monto: number } };
}

export interface ResultadoEdicionInformeOp {
  /** Snapshot de la Operación ANTES de la edición — necesario para los
   *  resúmenes de Reportes (ResumenOpFactoryService.escriturasEdicion: resta
   *  el aporte viejo y suma el nuevo; lo usa InformeOpService.armarEscriturasEdicion).
   *  Es EntradaEdicionInformeOp.operacionVieja, nunca mutada por el cálculo. */
  operacionVieja: ConId<Operacion>;
  operacion: ConId<Operacion>;
  informeEditado: ConId<InformeOpNuevo>;
  contraparte: ResultadoContraparteEdicion | null;
}

/** Entrada de EdicionInformeOpService.calcular. */
export interface EntradaEdicionInformeOp {
  /** La operación como estaba antes de la edición. No se muta. */
  operacionVieja: ConId<Operacion>;
  /** La operación con los cambios del form (o, en el recálculo por vigencia,
   *  con las referencias re-apuntadas). No se muta: se calcula sobre un clon. */
  operacionEditada: ConId<Operacion>;
  ladoEditado: LadoEdicionInformeOp;
  /** El InformeOp del lado editado, previo, con lo propio del informe ya
   *  aplicado (observacionInforme). valores, datosOperacion y
   *  contraParte.monto los arma el cálculo. */
  informeEditado: ConId<InformeOpNuevo>;
  /** El InformeOp de la contraparte, con su estado; null si no se encontró. */
  contraparte: ConId<InformeOpNuevo> | null;
  /** Lados cuyo valoresNuevos vuelve al de operacionVieja después de
   *  recalcular (componerValores). En el gesto manual, el de la contraparte
   *  cuando no está 'activo' (EdicionInformeOpService.ladosConservadosPorContraparte). */
  ladosConservados: LadoEdicionInformeOp[];
}
