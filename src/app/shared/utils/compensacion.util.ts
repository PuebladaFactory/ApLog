import { CompensacionLiq, InformeLiqNuevo, ValoresLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { redondear2, TOLERANCIA_IMPORTE } from 'src/app/shared/utils/finanzas.util';

/** Compensaciones de una liquidación — lo que queda del lado de LECTURA
 *  (frente compensaciones fuera de las liquidaciones). La compensación ya no
 *  es un gesto de Liquidación: nada escribe una compensación nueva y el
 *  anticipo se imputa en Finanzas, sobre el informe facturado. Estos utils
 *  leen los documentos que todavía tienen el campo; salen con el modelo
 *  (B5 de `docs/disenos/compensaciones-fuera-de-liquidacion.md`). */

// ---------------------------------------------------------------------------
// Lectura tolerante (docs anteriores a FC1)
// ---------------------------------------------------------------------------

export function compensacionesDe(liq: Pick<InformeLiqNuevo, 'compensaciones'> | null | undefined): CompensacionLiq[] {
  return liq?.compensaciones ?? [];
}

/** Neto a pagar / cobrar: valores.neto o, en docs anteriores a FC1,
 *  total − totalCompensaciones (0). */
export function netoDe(valores: ValoresLiq): number {
  return valores.neto ?? redondear2(valores.total - (valores.totalCompensaciones ?? 0));
}

/** Mensaje si el neto quedaría negativo (F30), o null. */
export function errorNeto(total: number, totalCompensaciones: number): string | null {
  const neto = redondear2(total - totalCompensaciones);
  if (neto < -TOLERANCIA_IMPORTE) {
    return `Las compensaciones ($ ${totalCompensaciones.toFixed(2)}) superan el total de la liquidación ` +
      `($ ${redondear2(total).toFixed(2)}): el neto no puede ser negativo. Reducí las compensaciones.`;
  }
  return null;
}

/** Etiqueta del concepto del movimiento compensado ('normal' = un cobro o
 *  pago que quedó con saldo a favor). */
export const ETIQUETA_CONCEPTO_COMPENSACION: Readonly<Record<CompensacionLiq['concepto'], string>> = {
  normal: 'Saldo a favor',
  anticipo: 'Anticipo',
  prestamo: 'Préstamo',
};
