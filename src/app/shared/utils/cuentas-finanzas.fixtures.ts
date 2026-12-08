import { FacturaLiq, InformeLiqNuevo, OrigenFactura, TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { ImputacionFin, MovimientoFin, TipoMovimientoFin } from 'src/app/interfaces/movimiento-fin';

/** Fixtures de las cuentas de Finanzas (frente comprobantes externos, B6):
 *  clientes y choferes con todos los casos que tocan el lado, la antigüedad,
 *  el Mayor y el libro de la cuenta. Sirven a la no regresión: lo que dan
 *  estas cuentas ANTES del bloque quedó capturado en
 *  cuentas-no-regresion.esperado.json. No cambiar los datos sin volver a
 *  capturar con el código anterior. */

export const HOY_CUENTAS = '2026-11-28';

type InformeConId = InformeLiqNuevo & { idInfLiq: string };
type MovimientoConId = MovimientoFin & { idMovimiento: string };

interface Entidad {
  tipo: TipoEntidadLiq;
  id: string;
  nombre: string;
}

export const CLIENTE_UNO: Entidad = { tipo: 'cliente', id: 'c1', nombre: 'Cliente Uno' };
export const CLIENTE_ANTICIPO: Entidad = { tipo: 'cliente', id: 'c2', nombre: 'Cliente Anticipo' };
export const CLIENTE_A_FAVOR: Entidad = { tipo: 'cliente', id: 'c3', nombre: 'Cliente A Favor' };
export const CHOFER_UNO: Entidad = { tipo: 'chofer', id: 'h1', nombre: 'Chofer Uno' };
export const CHOFER_PRESTAMO: Entidad = { tipo: 'chofer', id: 'h2', nombre: 'Chofer Prestamo' };
export const CLIENTE_IVA: Entidad = { tipo: 'cliente', id: 'c4', nombre: 'Cliente Iva' };

function refEntidad(e: Entidad): InformeLiqNuevo['entidad'] {
  return e.tipo === 'chofer'
    ? { id: e.id, apellido: e.nombre.split(' ')[1] ?? '', nombre: e.nombre.split(' ')[0], cuit: 20333333334 } as InformeLiqNuevo['entidad']
    : { id: e.id, razonSocial: e.nombre, cuit: 30777777779 } as InformeLiqNuevo['entidad'];
}

/** La factura de un informe de los fixtures (B7 del frente tipos de factura):
 *  la forma real de cada miembro de FacturaLiq, para que se vea el texto del
 *  comprobante. El número sale del id ('L8' → 8); el tipo, del lado: Factura A
 *  la emitimos a un cliente, Factura C nos la emite un chofer. */
function factura(
  e: Entidad, id: string, fecha: string, importe: number, origen: OrigenFactura,
): FacturaLiq {
  const comun = {
    fecha, importe, fiscal: { base: importe, impuestos: [] }, perfil: null,
    validacion: { importeOk: true, cuitOk: true, tipoOk: true }, vinculadaPor: 'u@x', fechaVinculacion: `${fecha}T12:00:00.000Z`,
  };
  if (origen === 'sinComprobante') return { ...comun, origen };
  return {
    ...comun, origen, cuitEmisor: '30798765430', cuitReceptor: '30777777779', puntoVenta: 3,
    tipoComprobante: e.tipo === 'cliente' ? 1 : 11, numero: Number(id.slice(1)), cae: '75123456789012',
    qrData: origen === 'qr' ? 'https://www.afip.gob.ar/fe/qr/?p=fixture' : '',
  };
}

function informe(
  e: Entidad, id: string, estado: InformeLiqNuevo['estado'], total: number, cobrado: number,
  fechaEmision: string, fechaFactura: string | null, extra: Partial<InformeLiqNuevo> = {},
  origen: OrigenFactura = 'qr',
): InformeConId {
  const saldo = Math.round((total - cobrado) * 100) / 100;
  return {
    idInfLiq: id, tipo: e.tipo, entidad: refEntidad(e), estado,
    numeroInterno: `LIQ-${id}`, periodo: { anio: 2026, mes: Number(fechaEmision.slice(5, 7)), tramo: 'mes' },
    fechaCreacion: fechaEmision, fechaEmision: estado === 'borrador' ? null : fechaEmision,
    factura: fechaFactura ? factura(e, id, fechaFactura, total, origen) : null,
    valores: { total },
    valoresFinancieros: { total, totalCobrado: cobrado, totalAjustado: 0, saldo },
    estadoFinanciero: saldo === 0 ? 'cobrado' : cobrado > 0 ? 'parcial' : 'pendiente',
    ...extra,
  } as unknown as InformeConId;
}

/** Una Factura A con IVA al 21 % sobre `base`: valores.total queda en la
 *  base y valoresFinancieros.total en base + IVA (TF-6), como al vincular. */
function conIva(liq: InformeConId, base: number): InformeConId {
  const f = liq.factura as FacturaLiq;
  const iva = Math.round((f.importe - base) * 100) / 100;
  return {
    ...liq,
    valores: { ...liq.valores, total: base },
    factura: { ...f, fiscal: { base, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 21, importe: iva }] } },
  };
}

function imp(tipo: 'informeLiq' | 'movimientoFin', id: string, importe: number, fecha: string): ImputacionFin {
  return {
    documento: { tipo, id }, numeroDocumento: id, periodoClave: null, fechaFactura: null,
    totalDocumento: importe, saldoAntes: importe, importe, fecha, origen: 'directa',
  };
}

function movimiento(
  e: Entidad, id: string, tipo: TipoMovimientoFin, fecha: string, total: number,
  imputaciones: ImputacionFin[], extra: Partial<MovimientoFin> = {},
): MovimientoConId {
  const imputado = imputaciones.reduce((a, i) => a + i.importe, 0);
  return {
    idMovimiento: id, tipo, numero: `${tipo === 'cobro' ? 'RC' : tipo === 'pago' ? 'OPG' : 'AJ'}-${id}`,
    fecha, fechaRegistro: `${fecha}T12:00:00.000Z`,
    entidad: { tipo: e.tipo, id: e.id, razonSocial: e.nombre, cuit: 30777777779 },
    concepto: 'normal', motivoAjuste: tipo === 'ajuste' ? 'bonificacion' : null,
    medios: tipo === 'ajuste' ? [] : [{
      tipo: 'transferencia', importe: total, referencia: '', banco: 'Banco', fechaCobro: null, retencion: null,
    }],
    total, imputaciones, totalImputado: imputado, sinImputar: Math.round((total - imputado) * 100) / 100,
    observaciones: '', estado: 'vigente', anulacion: null, usuario: 'u@x',
    ...extra,
  } as MovimientoConId;
}

export const INFORMES_CUENTAS: InformeConId[] = [
  // Cliente Uno: facturados a 10, 75 y 100 días, un emitido, uno saldado y
  // registros que no cuentan (borrador, revertido).
  informe(CLIENTE_UNO, 'L1', 'facturado', 1000, 0, '2026-11-15', '2026-11-18'),
  informe(CLIENTE_UNO, 'L2', 'facturado', 800, 300, '2026-09-10', '2026-09-14'),
  informe(CLIENTE_UNO, 'L3', 'facturado', 200, 0, '2026-08-15', '2026-08-20'),
  informe(CLIENTE_UNO, 'L4', 'emitido', 400, 0, '2026-11-20', null),
  informe(CLIENTE_UNO, 'L5', 'borrador', 999, 0, '2026-11-21', null),
  informe(CLIENTE_UNO, 'L6', 'revertido', 300, 0, '2026-07-01', null),
  informe(CLIENTE_UNO, 'L7', 'facturado', 500, 500, '2026-06-01', '2026-06-05'),
  // Cliente A Favor: debe 100 y tiene 500 a favor.
  informe(CLIENTE_A_FAVOR, 'L8', 'facturado', 100, 0, '2026-10-25', '2026-10-29', {}, 'manual'),
  // Chofer Uno: facturados a 10, 20 y 40 días (los umbrales de pagar son
  // 15 y 30) y un emitido.
  informe(CHOFER_UNO, 'K1', 'facturado', 700, 0, '2026-11-16', '2026-11-18'),
  informe(CHOFER_UNO, 'K2', 'facturado', 300, 0, '2026-11-05', '2026-11-08'),
  informe(CHOFER_UNO, 'K3', 'facturado', 650, 400, '2026-10-15', '2026-10-19'),
  informe(CHOFER_UNO, 'K4', 'emitido', 100, 0, '2026-11-25', null),
  // Chofer Préstamo: debe 100 y le prestamos 1000.
  informe(CHOFER_PRESTAMO, 'K5', 'facturado', 100, 0, '2026-11-10', '2026-11-12'),
  // Cliente Iva (B7 del frente tipos de factura): una Factura A con IVA, donde
  // el total financiero (base + IVA, TF-6) difiere de valores.total —todo lo
  // de Finanzas tiene que leer el primero—, y un sin comprobante, con la fecha
  // de la emisión (TF-11). Los dos tienen un cobro el mismo día que un
  // documento (B7b): M11 el día de la factura de L9 y M12 el de la emisión de
  // L10, el único caso donde importa el orden intradía del Mayor.
  conIva(informe(CLIENTE_IVA, 'L9', 'facturado', 1210, 310, '2026-11-03', '2026-11-05'), 1000),
  informe(CLIENTE_IVA, 'L10', 'facturado', 500, 100, '2026-10-20', '2026-10-20', {}, 'sinComprobante'),
];

export const MOVIMIENTOS_CUENTAS: MovimientoConId[] = [
  movimiento(CLIENTE_UNO, 'M1', 'cobro', '2026-09-20', 300, [imp('informeLiq', 'L2', 300, '2026-09-20')]),
  movimiento(CLIENTE_UNO, 'M2', 'cobro', '2026-11-01', 150, [], { concepto: 'anticipo' }),
  movimiento(CLIENTE_UNO, 'M3', 'ajuste', '2026-10-01', 50, [imp('informeLiq', 'L3', 50, '2026-10-01')]),
  movimiento(CLIENTE_UNO, 'M4', 'cobro', '2026-10-05', 999, [], { estado: 'anulado' }),
  // Devolución al cliente (un pago contra el saldo de M2) y cierre de saldo.
  movimiento(CLIENTE_UNO, 'M5', 'pago', '2026-11-10', 20, [imp('movimientoFin', 'M2', 20, '2026-11-10')]),
  movimiento(CLIENTE_UNO, 'M6', 'ajuste', '2026-11-12', 10, [imp('movimientoFin', 'M2', 10, '2026-11-12')]),
  movimiento(CLIENTE_UNO, 'M7', 'cobro', '2026-06-10', 500, [imp('informeLiq', 'L7', 500, '2026-06-10')]),
  // Cliente con sólo un anticipo: su neto es negativo.
  movimiento(CLIENTE_ANTICIPO, 'M8', 'cobro', '2026-10-10', 400, [], { concepto: 'anticipo' }),
  movimiento(CLIENTE_A_FAVOR, 'M9', 'cobro', '2026-11-02', 500, [], { concepto: 'anticipo' }),
  movimiento(CHOFER_UNO, 'P1', 'pago', '2026-10-25', 400, [imp('informeLiq', 'K3', 400, '2026-10-25')]),
  movimiento(CHOFER_UNO, 'P2', 'pago', '2026-09-01', 200, [], { concepto: 'anticipo' }),
  // Devolución del chofer (un cobro contra el saldo de P2).
  movimiento(CHOFER_UNO, 'P3', 'cobro', '2026-11-20', 50, [imp('movimientoFin', 'P2', 50, '2026-11-20')]),
  movimiento(CHOFER_PRESTAMO, 'P4', 'pago', '2026-11-01', 1000, [], { concepto: 'prestamo' }),
  movimiento(CLIENTE_IVA, 'M10', 'cobro', '2026-11-15', 210, [imp('informeLiq', 'L9', 210, '2026-11-15')]),
  movimiento(CLIENTE_IVA, 'M11', 'cobro', '2026-11-05', 100, [imp('informeLiq', 'L9', 100, '2026-11-05')]),
  movimiento(CLIENTE_IVA, 'M12', 'cobro', '2026-10-20', 100, [imp('informeLiq', 'L10', 100, '2026-10-20')]),
];

export function informesDe(e: Entidad): InformeConId[] {
  return INFORMES_CUENTAS.filter(i => i.tipo === e.tipo && i.entidad.id === e.id);
}

export function movimientosDe(e: Entidad): MovimientoConId[] {
  return MOVIMIENTOS_CUENTAS.filter(m => m.entidad.tipo === e.tipo && m.entidad.id === e.id);
}
