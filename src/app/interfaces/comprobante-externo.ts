import { Anulacion } from './anulacion';
import { SentidoFin } from './movimiento-fin';
import { ValoresFiscales } from './valores-fiscales';

/** Comprobante de un proveedor externo — la DEUDA, no la plata: ocupa el lugar
 *  que el InformeLiqNuevo tiene para clientes, choferes y proveedores, y el pago
 *  es un MovimientoFin (B5). Colección `comprobantesExternos` (frente
 *  comprobantes y pagos a proveedores externos, §2 y §6.2 de
 *  docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md).
 *
 *  Lo carga una persona, no lo calcula la app (PE-3, §6.3):
 *  - `puntoVenta` y `numero` son los del proveedor, tal cual: NumeradorService
 *    no interviene. Partidos a propósito: es la identidad canónica de un
 *    comprobante argentino, y con un solo campo "A-00003-…" y "00003-…" no
 *    chocaban.
 *  - Unicidad por entidad + tipoComprobante + letra + puntoVenta + numero
 *    (`claveUnicidadComprobante`, comprobante-externo.util).
 *  - Invariante de totales: neto + Σ impuestos.importe = total, con la
 *    tolerancia de finanzas.util (`rechazoTotales`).
 *  - Estados: sólo 'vigente' | 'anulado'. Sin borrador, emitido ni revertido,
 *    y sin papelera (como movimientosFin): se anula entero y conserva su número.
 *    `estadoFinanciero` se deriva de los importes, como en el informe.
 *
 *  Snapshots congelados AL CREAR (es un documento histórico, no un registro
 *  vivo): al editar no se vuelven a tomar; sólo se re-congela lo que el usuario
 *  cambia explícitamente (otra categoría, otra entidad, otro vehículo):
 *  - `entidad`: id y nombre comercial del proveedor externo, más la razón
 *    social y el CUIT CON LOS QUE SE FACTURÓ, que pueden no ser los que tiene
 *    hoy la entidad (PE-11): los recibe el factory, no los lee de la entidad.
 *  - `categoria`: el `nombre` de la categoría (PE-8, PE-9).
 *  - `vehiculo`: el dominio (PE-15); '' con `idVehiculo` '' si no aplica.
 *
 *  `periodo` (mes del servicio) no es `fecha` (la del comprobante): un
 *  transporte de noviembre facturado en diciembre. La fecha del pago vive en el
 *  MovimientoFin. `naturaleza` separa el abono mensual de lo extraordinario del
 *  mismo proveedor (PE-10); su default sale de la periodicidad de la entidad,
 *  y lo aplica la UI, no el factory.
 *
 *  Textos opcionales en '' (convención de strings del proyecto, la de B3).
 *  `idComprobante` es el id del documento: NO se persiste en el body.
 *  Todavía no se paga: los tipos de Finanzas se ensanchan en B5. */
export interface ComprobanteExterno {
  idComprobante: string;
  tipoComprobante: TipoComprobanteExterno;
  letra: LetraComprobante | null;
  puntoVenta: string;               // "00003", "1420"; '' si el comprobante no tiene
  numero: string;                   // "00010167"; '' si el comprobante no tiene
  sentido: SentidoFin;
  entidad: RefProveedorExterno;
  fecha: string;                    // 'YYYY-MM-DD', la del comprobante
  periodo: string;                  // 'YYYY-MM', mes al que corresponde el servicio
  vencimiento: string | null;       // 'YYYY-MM-DD'
  idCategoria: string;
  categoria: string;
  naturaleza: NaturalezaComprobante;
  idVehiculo: string;
  vehiculo: string;
  valores: ValoresComprobante;
  valoresFinancieros: ValoresFinancierosComprobante;
  estadoFinanciero: EstadoFinancieroComprobante;
  observaciones: string;
  estado: EstadoComprobante;
  anulacion: Anulacion | null;
  usuario: string;                  // email de quien lo cargó
}

/** Ancho a propósito (§5.2): de los cinco ejemplos del cliente, dos no tienen
 *  factura (un salario, los impuestos con boleta o VEP), y a algún proveedor se
 *  le paga sin comprobante y se lo carga igual. Para 'sinComprobante' y
 *  'boleta' el bloque fiscal puede quedar vacío. Factura y notas llevan letra,
 *  punto de venta y número; 'recibo', 'boleta', 'otro' y 'sinComprobante'
 *  pueden tener los dos vacíos. */
export type TipoComprobanteExterno =
  | 'factura' | 'notaCredito' | 'notaDebito' | 'recibo' | 'boleta' | 'otro' | 'sinComprobante';

export const ETIQUETA_TIPO_COMPROBANTE_EXTERNO: Readonly<Record<TipoComprobanteExterno, string>> = {
  factura: 'Factura',
  notaCredito: 'Nota de crédito',
  notaDebito: 'Nota de débito',
  recibo: 'Recibo',
  boleta: 'Boleta',
  otro: 'Otro',
  sinComprobante: 'Sin comprobante',
};

export type LetraComprobante = 'A' | 'B' | 'C' | 'M';

export const LETRAS_COMPROBANTE: readonly LetraComprobante[] = ['A', 'B', 'C', 'M'];

export type NaturalezaComprobante = 'abono' | 'eventual';

export const ETIQUETA_NATURALEZA_COMPROBANTE: Readonly<Record<NaturalezaComprobante, string>> = {
  abono: 'Abono',
  eventual: 'Eventual',
};

export type EstadoComprobante = 'vigente' | 'anulado';

/** Snapshot del proveedor externo. `razonSocial` y `cuit` son los del
 *  comprobante, no los de la entidad (PE-11). `cuit` null: sin CUIT. */
export interface RefProveedorExterno {
  id: string;
  nombreComercial: string;
  razonSocial: string;
  cuit: number | null;
}

/** El bloque fiscal: la forma vive en interfaces/valores-fiscales.ts,
 *  compartida con Facturación. Alias para no cambiar el tipo de `valores`. */
export type ValoresComprobante = ValoresFiscales;

/** Acumulados financieros del comprobante. Invariante:
 *  saldo = total − totalPagado − totalAjustado. `totalPagado`, no
 *  `totalCobrado` (PE-13): NO reusa la forma de ValoresFinancierosLiq; la
 *  interfaz mínima compartida con el informe es DocumentoConSaldo
 *  (cuentas-finanzas.util, B6). Nace con los dos acumulados en 0 y saldo =
 *  total, y el saldo nunca queda negativo: sólo lo mueve
 *  aplicarImporteComprobante, que lo rechaza. */
export interface ValoresFinancierosComprobante {
  total: number;
  totalPagado: number;
  totalAjustado: number;
  saldo: number;
}

/** Derivado de los importes, como el del informe. Nace 'pendiente'. */
export type EstadoFinancieroComprobante = 'pendiente' | 'parcial' | 'pagado' | 'incobrable';
