/** Reglas puras del recálculo por vigencia (docs/disenos/vigencia-de-tarifas-y-recalculo.md,
 *  "Plan por lado"). Funciones puras, sin Angular.
 *
 *  Por ahora sólo componerValores, que ya usa la edición de un InformeOp
 *  (EdicionInformeOpService.calcular, bloque 2 (e)); el bloque 3 suma el resto. */

import { Valores } from 'src/app/interfaces/operacion';
import { LadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';

/** valoresNuevos con los `lados` tomados de `recalculado` y el resto de
 *  `guardado` (0.5: el lado que no se recalcula conserva lo guardado). Copias
 *  superficiales por lado: no comparte objetos con ninguna de las dos. */
export function componerValores(guardado: Valores, recalculado: Valores, lados: LadoEdicionInformeOp[]): Valores {
  return {
    cliente: { ...(lados.includes('cliente') ? recalculado.cliente : guardado.cliente) },
    chofer: { ...(lados.includes('chofer') ? recalculado.chofer : guardado.chofer) },
  };
}
