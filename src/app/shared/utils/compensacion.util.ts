import { redondear2, TOLERANCIA_IMPORTE } from 'src/app/shared/utils/finanzas.util';

/** Lo último de las compensaciones de una liquidación (frente compensaciones
 *  fuera de las liquidaciones). Nada escribe ni lee una compensación: queda
 *  la guarda del neto de los orquestadores de InformeLiqService, que sale con
 *  el modelo y este archivo entero en B5
 *  (`docs/disenos/compensaciones-fuera-de-liquidacion.md`). */

/** Mensaje si el neto quedaría negativo (F30), o null. */
export function errorNeto(total: number, totalCompensaciones: number): string | null {
  const neto = redondear2(total - totalCompensaciones);
  if (neto < -TOLERANCIA_IMPORTE) {
    return `Las compensaciones ($ ${totalCompensaciones.toFixed(2)}) superan el total de la liquidación ` +
      `($ ${redondear2(total).toFixed(2)}): el neto no puede ser negativo. Reducí las compensaciones.`;
  }
  return null;
}
