import {
  ComprobanteExterno, EstadoFinancieroComprobante, LineaImpuesto, TipoComprobanteExterno, ValoresComprobante,
  ValoresFinancierosComprobante,
} from 'src/app/interfaces/comprobante-externo';
import { esCero, importesIguales, redondear2, TOLERANCIA_IMPORTE } from 'src/app/shared/utils/finanzas.util';

/** Utils PUROS del comprobante externo (sin Firestore ni Angular). Frente
 *  comprobantes y pagos a proveedores externos, B4a. Los usan el factory (al
 *  construir) y el servicio (unicidad contra lo que está en la base, guardas
 *  sobre el documento releído en la transacción). */

/** Tipos fiscales: llevan letra, punto de venta y número, los dos en dígitos.
 *  El resto ('recibo', 'boleta', 'otro', 'sinComprobante') puede no tener
 *  ninguno de los dos, y si los tiene son texto libre ("VEP 123456"). Lo usan
 *  el factory (valida) y el formulario (pide). */
export const TIPOS_COMPROBANTE_FISCALES: readonly TipoComprobanteExterno[] = ['factura', 'notaCredito', 'notaDebito'];

// ---------------------------------------------------------------------------
// Invariante de totales
// ---------------------------------------------------------------------------

/** neto + Σ impuestos.importe, SIN redondear: el redondeo lo absorbe la
 *  tolerancia de la comparación, no la suma. */
export function sumaDeValores(v: Pick<ValoresComprobante, 'neto' | 'impuestos'>): number {
  return v.impuestos.reduce((acc, l) => acc + l.importe, v.neto);
}

/** El invariante del comprobante: neto + Σ impuestos = total, comparado con
 *  la tolerancia de finanzas.util (nunca con ===). El total lo tipea una
 *  persona: es la única defensa contra un dígito mal tipeado que desvíe la
 *  cuenta corriente. null si cierra; si no, el mensaje para el usuario. */
export function rechazoTotales(v: ValoresComprobante): string | null {
  const suma = sumaDeValores(v);
  if (importesIguales(suma, v.total)) return null;
  return `Neto más impuestos da $ ${redondear2(suma).toFixed(2)} y el total cargado es ` +
    `$ ${redondear2(v.total).toFixed(2)}: revisá los importes.`;
}

/** Mismos valores (con tolerancia, línea por línea y en el mismo orden). Lo
 *  usa la guarda de edición con importes aplicados. */
export function valoresIguales(a: ValoresComprobante, b: ValoresComprobante): boolean {
  return importesIguales(a.neto, b.neto)
    && importesIguales(a.total, b.total)
    && a.impuestos.length === b.impuestos.length
    && a.impuestos.every((l, i) => lineasIguales(l, b.impuestos[i]));
}

function lineasIguales(a: LineaImpuesto, b: LineaImpuesto): boolean {
  return a.tipo === b.tipo
    && a.detalle === b.detalle
    && (a.alicuota === null ? b.alicuota === null : b.alicuota !== null && importesIguales(a.alicuota, b.alicuota))
    && importesIguales(a.importe, b.importe);
}

// ---------------------------------------------------------------------------
// Unicidad
// ---------------------------------------------------------------------------

type IdentidadComprobante = Pick<ComprobanteExterno, 'entidad' | 'tipoComprobante' | 'letra' | 'puntoVenta' | 'numero'>;

/** Largos del punto de venta y del número de un comprobante argentino (AFIP:
 *  5 y 8 dígitos). El punto de venta viejo de 4 ("1420") se compara igual que
 *  el de 5 ("01420"). */
export const LARGO_PUNTO_VENTA = 5;
export const LARGO_NUMERO_COMPROBANTE = 8;

/** Parte de la identidad para comparar: recortada y en mayúsculas; si es sólo
 *  dígitos, además rellenada con ceros a la izquierda hasta `largo` ("3" y
 *  "00003" son el mismo punto de venta). Un texto con letras (el "VEP 123456"
 *  de una boleta) no se rellena. Lo que se guarda es lo que tipeó el usuario,
 *  recortado: esto es sólo para comparar. */
export function parteParaComparar(texto: string, largo: number): string {
  const t = (texto ?? '').trim().toUpperCase();
  return /^\d+$/.test(t) ? t.padStart(largo, '0') : t;
}

/** Clave de unicidad: entidad + tipoComprobante + letra + puntoVenta + numero,
 *  la identidad canónica de un comprobante argentino. No alcanza con entidad +
 *  número: una factura 00003-00010167 y una nota de crédito con el mismo número
 *  son documentos distintos, y también lo son dos facturas con el mismo número
 *  en distintos puntos de venta. */
export function claveUnicidadComprobante(c: IdentidadComprobante): string {
  return [
    c.entidad.id, c.tipoComprobante, c.letra ?? '',
    parteParaComparar(c.puntoVenta, LARGO_PUNTO_VENTA), parteParaComparar(c.numero, LARGO_NUMERO_COMPROBANTE),
  ].join('|');
}

/** Otro comprobante VIGENTE con la misma clave, o null. Defensa contra cargar
 *  dos veces la misma factura, el error más común de la carga manual.
 *  - Sin número no hay clave ('recibo', 'boleta', 'otro' y 'sinComprobante'
 *    pueden no tenerlo): dos comprobantes sin número no chocan.
 *  - Un anulado no bloquea: anular un comprobante mal cargado y volver a
 *    cargarlo bien es el camino esperado (mismo criterio que
 *    InformeOpService.existeParaOperacion con los InformeOp anulados).
 *  - `excluirId`: el propio, al editar. */
export function buscarDuplicado<T extends IdentidadComprobante & Pick<ComprobanteExterno, 'estado'>>(
  candidato: IdentidadComprobante,
  existentes: readonly (T & { idComprobante: string })[],
  excluirId: string | null = null,
): (T & { idComprobante: string }) | null {
  if (!(candidato.numero ?? '').trim()) return null;
  const clave = claveUnicidadComprobante(candidato);
  return existentes.find(e =>
    e.idComprobante !== excluirId && e.estado === 'vigente' && claveUnicidadComprobante(e) === clave,
  ) ?? null;
}

// ---------------------------------------------------------------------------
// Valores financieros y guardas
// ---------------------------------------------------------------------------

/** Cómo nace: nada pagado ni ajustado, saldo = total. */
export function valoresFinancierosIniciales(total: number): ValoresFinancierosComprobante {
  const t = redondear2(total);
  return { total: t, totalPagado: 0, totalAjustado: 0, saldo: t };
}

/** ¿Tiene plata o ajustes aplicados? Hoy nunca (B5 no existe); es la guarda
 *  que B5 necesita. */
export function tieneImportesAplicados(vf: ValoresFinancierosComprobante): boolean {
  return !esCero(vf.totalPagado ?? 0) || !esCero(vf.totalAjustado ?? 0);
}

/** Acumulado del comprobante que mueve un movimiento: plata (cobro o pago) o
 *  ajuste. Sin compensaciones: no hay liquidación (PE-13). */
export type AcumuladoComprobante = 'totalPagado' | 'totalAjustado';

/** El aplicarImporte del informe (finanzas.util), sobre la forma del
 *  comprobante: suma `importe` (negativo = revierte) a un acumulado y
 *  recalcula el saldo. Lanza Error si el acumulado o el saldo quedarían
 *  negativos. Hoy lo usa sólo la reversión de `anular` (B5a); lo que imputa
 *  llega en B5b. */
export function aplicarImporteComprobante(
  vf: ValoresFinancierosComprobante,
  acumulado: AcumuladoComprobante,
  importe: number,
): ValoresFinancierosComprobante {
  const actual: ValoresFinancierosComprobante = {
    total: redondear2(vf.total),
    totalPagado: redondear2(vf.totalPagado ?? 0),
    totalAjustado: redondear2(vf.totalAjustado ?? 0),
    saldo: 0,
  };
  const nuevoAcumulado = redondear2(actual[acumulado] + importe);
  if (nuevoAcumulado < -TOLERANCIA_IMPORTE) {
    throw new Error(`La reversión deja ${acumulado} negativo (${nuevoAcumulado}).`);
  }
  const base = { ...actual, [acumulado]: esCero(nuevoAcumulado) ? 0 : nuevoAcumulado };
  const saldo = redondear2(base.total - base.totalPagado - base.totalAjustado);
  if (saldo < -TOLERANCIA_IMPORTE) {
    throw new Error(`El importe ${redondear2(importe)} supera el saldo del comprobante.`);
  }
  return { ...base, saldo: esCero(saldo) ? 0 : saldo };
}

/** Estado financiero derivado de los acumulados, como el del informe
 *  (estadoFinancieroDe): saldo 0 → 'pagado', salvo que ya sea 'incobrable';
 *  nada aplicado → 'pendiente'; si no → 'parcial'. */
export function estadoFinancieroComprobanteDe(
  vf: ValoresFinancierosComprobante,
  actual?: EstadoFinancieroComprobante,
): EstadoFinancieroComprobante {
  if (esCero(vf.saldo)) return actual === 'incobrable' ? 'incobrable' : 'pagado';
  return esCero(vf.totalPagado + vf.totalAjustado) ? 'pendiente' : 'parcial';
}

/** null si se puede anular; si no, el motivo. Un comprobante con importes
 *  aplicados no se anula: primero se anulan los movimientos que lo pagan o lo
 *  ajustan (si no, la plata quedaría imputada a un documento que no cuenta). */
export function rechazoAnulacion(c: Pick<ComprobanteExterno, 'estado' | 'valoresFinancieros'>): string | null {
  if (c.estado === 'anulado') return 'El comprobante ya está anulado.';
  if (tieneImportesAplicados(c.valoresFinancieros)) {
    return 'El comprobante tiene pagos o ajustes aplicados: anulá primero esos movimientos.';
  }
  return null;
}
