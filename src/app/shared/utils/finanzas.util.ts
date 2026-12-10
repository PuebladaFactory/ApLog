import { EstadoFinancieroLiq, TipoEntidadLiq, ValoresFinancierosLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { MedioMovimientoFin, SentidoFin, TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';

/** Utils PUROS del Frente Finanzas (sin Firestore ni Angular).
 *  Importes: siempre redondeados a centavos y comparados con tolerancia —
 *  nunca igualdad exacta de flotantes (el módulo viejo fallaba por eso).
 *  Fechas de negocio: strings 'YYYY-MM-DD', sin new Date(string) (en
 *  Argentina corre el día). Diseño: claude/diseno-finanzas.md. */

/** Para las tres entidades del informe el sentido SÍ se deduce del tipo: un
 *  cliente nos debe, un chofer o un proveedor nos cobran. Para el proveedor
 *  externo no se deduce — lo declara su comprobante (PE-4). Es el ÚNICO lugar
 *  de Finanzas donde el tipo de entidad se convierte en sentido: el lado de la
 *  cuenta, el tipo de movimiento, los textos del saldo y los motivos de ajuste
 *  salen del sentido. Recibe sólo el tipo del informe a propósito: con una
 *  contraparte ancha, primero esEntidadLiq. */
export function sentidoDeEntidadLiq(tipo: TipoEntidadLiq): SentidoFin {
  return tipo === 'cliente' ? 'ingreso' : 'egreso';
}

/** ¿La contraparte es una de las tres entidades del informe? Reparto
 *  exhaustivo (PE-16): una contraparte nueva no compila hasta decidir si
 *  tiene InformeLiq. */
export function esEntidadLiq(tipo: TipoContraparteFin): tipo is TipoEntidadLiq {
  switch (tipo) {
    case 'cliente':
    case 'chofer':
    case 'proveedor':
      return true;
    case 'proveedorExterno':
      return false;
    default:
      return tipo satisfies never;
  }
}

/** El sentido habitual de una contraparte: el de sus documentos de siempre.
 *  Para las tres entidades del informe es el único (sentidoDeEntidadLiq); para
 *  el proveedor externo es egreso: le compramos, y la nota de crédito es la
 *  excepción (PE-14). Es el último recurso del lado de una cuenta sin nada
 *  abierto (ladoDeCuenta, cuentas-finanzas.util). */
export function sentidoHabitual(tipo: TipoContraparteFin): SentidoFin {
  return esEntidadLiq(tipo) ? sentidoDeEntidadLiq(tipo) : 'egreso';
}

/** Medio centavo: por debajo, un importe se considera cero. */
export const TOLERANCIA_IMPORTE = 0.005;

export function redondear2(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

export function esCero(valor: number): boolean {
  return Math.abs(valor) < TOLERANCIA_IMPORTE;
}

export function importesIguales(a: number, b: number): boolean {
  return esCero(a - b);
}

// ---------------------------------------------------------------------------
// Total de un InformeLiq
// ---------------------------------------------------------------------------

/** Mensaje si el total de la liquidación quedaría negativo, o null. Un total
 *  de 0 es válido. Los ajustes (`DescuentoLiq`) se SUMAN al total y admiten
 *  valor negativo, así que un ajuste mayor que el valor de las operaciones lo
 *  deja bajo cero.
 *  Es el ÚNICO rechazo de ese caso: ninguna otra guarda lo cubre. La llaman
 *  los cuatro orquestadores de InformeLiqService que fijan o cambian el
 *  total (crearNuevo, emitirBorrador, editarDatos, editarInformeOp). Un
 *  solo test recorre una de las cuatro llamadas, la de editarInformeOp
 *  (informe-liq.service.editar-informe-op.spec.ts); las de crearNuevo,
 *  emitirBorrador y editarDatos no tienen red: borrarlas no hace fallar
 *  nada, y no hay que quitar ninguna creyendo que otra cosa la cubre. Las
 *  réplicas de UI llaman a esta misma función. CF-8 de
 *  `docs/disenos/compensaciones-fuera-de-liquidacion.md`. */
export function errorTotalLiq(total: number): string | null {
  if (redondear2(total) < -TOLERANCIA_IMPORTE) {
    return `El total de la liquidación es negativo ($ ${redondear2(total).toFixed(2)}): ` +
      'los ajustes superan el valor de las operaciones. Revisá los ajustes.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Valores financieros de un InformeLiq
// ---------------------------------------------------------------------------

/** Invariante: saldo = total − totalCobrado − totalAjustado. */
export function saldoDe(vf: Omit<ValoresFinancierosLiq, 'saldo'>): number {
  const saldo = redondear2(vf.total - vf.totalCobrado - vf.totalAjustado);
  return esCero(saldo) ? 0 : saldo;
}

/** Completa los acumulados que falten (docs anteriores al Frente Finanzas no
 *  tienen totalAjustado) y recalcula el saldo. `total` es
 *  el fallback si vf no trae total (usar valores.total del informe). */
export function normalizarValoresFinancieros(
  vf: Partial<ValoresFinancierosLiq> | null | undefined,
  total: number,
): ValoresFinancierosLiq {
  const base = {
    total: redondear2(vf?.total ?? total),
    totalCobrado: redondear2(vf?.totalCobrado ?? 0),
    totalAjustado: redondear2(vf?.totalAjustado ?? 0),
  };
  return { ...base, saldo: saldoDe(base) };
}

export type AcumuladoFinanciero = 'totalCobrado' | 'totalAjustado';

/** Suma `importe` (negativo = revierte) a uno de los acumulados y recalcula
 *  el saldo. Lanza Error si el acumulado quedaría negativo o si el saldo
 *  quedaría negativo (imputar más que el saldo). */
export function aplicarImporte(
  vf: ValoresFinancierosLiq,
  acumulado: AcumuladoFinanciero,
  importe: number,
): ValoresFinancierosLiq {
  const actual = normalizarValoresFinancieros(vf, vf.total);
  const nuevoAcumulado = redondear2(actual[acumulado] + importe);
  if (nuevoAcumulado < -TOLERANCIA_IMPORTE) {
    throw new Error(`La reversión deja ${acumulado} negativo (${nuevoAcumulado}).`);
  }
  const base = { ...actual, [acumulado]: esCero(nuevoAcumulado) ? 0 : nuevoAcumulado };
  const saldo = redondear2(base.total - base.totalCobrado - base.totalAjustado);
  if (saldo < -TOLERANCIA_IMPORTE) {
    throw new Error(`El importe ${redondear2(importe)} supera el saldo del documento (${actual.saldo}).`);
  }
  return { ...base, saldo: esCero(saldo) ? 0 : saldo };
}

/** Estado financiero derivado de los acumulados.
 *  - saldo 0 → 'cobrado' (para chofer/proveedor significa "pagado"), salvo
 *    que el estado actual sea 'incobrable' (lo pone explícitamente el ajuste
 *    con ese motivo; se conserva mientras el saldo siga en 0).
 *  - sin plata ni ajustes aplicados → 'pendiente'.
 *  - si no → 'parcial'. */
export function estadoFinancieroDe(
  vf: ValoresFinancierosLiq,
  actual?: EstadoFinancieroLiq,
): EstadoFinancieroLiq {
  if (esCero(vf.saldo)) return actual === 'incobrable' ? 'incobrable' : 'cobrado';
  return esCero(vf.totalCobrado + vf.totalAjustado) ? 'pendiente' : 'parcial';
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

export function totalMedios(medios: MedioMovimientoFin[]): number {
  return redondear2(medios.reduce((acc, m) => acc + (m.importe ?? 0), 0));
}

/** Reparte `monto` entre saldos en orden (FIFO): a cada uno le asigna hasta
 *  su saldo. Devuelve el importe asignado a cada posición (mismo largo que
 *  `saldos`). Lo que no entra (monto > Σ saldos) queda sin asignar:
 *  monto − Σ resultado. */
export function distribuirFifo(monto: number, saldos: number[]): number[] {
  let restante = redondear2(Math.max(0, monto));
  return saldos.map(saldo => {
    const asignado = redondear2(Math.max(0, Math.min(saldo, restante)));
    restante = redondear2(restante - asignado);
    return asignado;
  });
}

// ---------------------------------------------------------------------------
// Fechas y antigüedad
// ---------------------------------------------------------------------------

export type TramoAntiguedad = '0-30' | '31-60' | '61-90' | '90+';

export const TRAMOS_ANTIGUEDAD: readonly TramoAntiguedad[] = ['0-30', '31-60', '61-90', '90+'];

/** Tramo de antigüedad para una cantidad de días (≤ 0 cuenta como 0-30). */
export function tramoAntiguedad(dias: number): TramoAntiguedad {
  if (dias <= 30) return '0-30';
  if (dias <= 60) return '31-60';
  if (dias <= 90) return '61-90';
  return '90+';
}
