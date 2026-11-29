import {
  ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO, ValoresFinancierosComprobante,
} from 'src/app/interfaces/comprobante-externo';
import { InformeLiqNuevo, ValoresFinancierosLiq } from 'src/app/interfaces/informe-liq-nuevo';
import {
  ConceptoMovimientoFin, DocumentoImputable, EntidadMovimientoFin, EstadoMovimientoFin, ImpuestoRetencionFin, ImputacionFin,
  MedioMovimientoFin, MotivoAjusteFin, MovimientoFin, OrigenImputacionFin, SentidoFin, TipoContraparteFin,
  TipoDocumentoImputable, TipoMedioFin, TipoMovimientoFin,
} from 'src/app/interfaces/movimiento-fin';
import { diasEntre, esFechaNegocio } from 'src/app/shared/utils/fecha.util';
import {
  AcumuladoFinanciero, esCero, esEntidadLiq, importesIguales, redondear2, sentidoDeEntidadLiq, totalMedios,
  TOLERANCIA_IMPORTE,
} from 'src/app/shared/utils/finanzas.util';
import { AcumuladoComprobante } from 'src/app/shared/utils/comprobante-externo.util';
import { numeroLegible } from 'src/app/shared/utils/comprobante-externo-form.util';
// Ciclo deliberado y seguro: cuentas-finanzas.util importa sentidoDeMovimiento
// de acá; los dos módulos sólo se usan al llamar, nunca al evaluarse.
import { LadoCuenta, sentidoDeLado } from 'src/app/shared/utils/cuentas-finanzas.util';

/** Armado y validación PUROS de movimientos de Finanzas (sin Firestore ni
 *  Angular). Los usa MovimientoFinService dentro de su transacción y la UI
 *  para validar antes de confirmar. Diseño: claude/diseno-finanzas.md §4.2,
 *  §9.1, §9.2. */

/** Una imputación pedida por la UI: a qué documento y cuánto. `idDocumento`
 *  es el id de un InformeLiq o, para un proveedor externo, el de un
 *  comprobante externo: la colección sale de la contraparte del movimiento
 *  (tipoDocumentoDeContraparte), porque una cuenta tiene documentos de una sola
 *  colección (§10.5 de la spec). */
export interface ImputacionSolicitada {
  idDocumento: string;
  importe: number;
}

/** De qué colección son los documentos que imputa un movimiento, según su
 *  contraparte: InformeLiq para las tres entidades del informe, comprobante
 *  externo para un proveedor externo (B5b). */
export function tipoDocumentoDeContraparte(tipo: TipoContraparteFin): TipoDocumentoConDeuda {
  return esEntidadLiq(tipo) ? 'informeLiq' : 'comprobanteExterno';
}

/** Datos de un cobro / pago a registrar. */
export interface DatosMovimientoFin {
  tipo: 'cobro' | 'pago';
  entidad: EntidadMovimientoFin;
  fecha: string;                         // 'YYYY-MM-DD', ≤ hoy
  concepto: ConceptoMovimientoFin;
  medios: MedioMovimientoFin[];
  imputaciones: ImputacionSolicitada[];  // concepto 'normal': ≥ 1; anticipo/préstamo: ninguna
  observaciones: string;
}

export const ETIQUETA_MEDIO: Readonly<Record<TipoMedioFin, string>> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  echeq: 'E-cheq',
  retencion: 'Retención',
  otro: 'Otro',
};

/** Ingreso → cobro (plata que entra); egreso → pago. Sale del sentido, no
 *  del tipo de contraparte (PE-4). */
export function tipoMovimientoPara(sentido: SentidoFin): 'cobro' | 'pago' {
  return sentido === 'ingreso' ? 'cobro' : 'pago';
}

/** La inversa: un cobro o un pago ya sabe su sentido por su propio tipo, sin
 *  preguntárselo a la contraparte. El ajuste no tiene sentido propio: lo toma
 *  de los documentos que imputa (sentidoDeDocumento). */
export function sentidoDeMovimiento(tipo: 'cobro' | 'pago'): SentidoFin {
  return tipo === 'cobro' ? 'ingreso' : 'egreso';
}

/** Medio listo para persistir: importe redondeado, textos recortados y en
 *  null los campos que no aplican a su tipo (Firestore no acepta undefined). */
export function normalizarMedio(m: MedioMovimientoFin): MedioMovimientoFin {
  const conBanco = m.tipo === 'transferencia' || m.tipo === 'cheque' || m.tipo === 'echeq';
  const esCheque = m.tipo === 'cheque' || m.tipo === 'echeq';
  return {
    tipo: m.tipo,
    importe: redondear2(Number(m.importe) || 0),
    referencia: (m.referencia ?? '').trim(),
    banco: conBanco && m.banco?.trim() ? m.banco.trim() : null,
    fechaCobro: esCheque && m.fechaCobro ? m.fechaCobro : null,
    retencion: m.tipo === 'retencion' && m.retencion
      ? {
          impuesto: m.retencion.impuesto,
          jurisdiccion: m.retencion.jurisdiccion?.trim() ? m.retencion.jurisdiccion.trim() : null,
          certificado: (m.retencion.certificado ?? '').trim(),
        }
      : null,
  };
}

/** Datos normalizados: medios normalizados, importes de imputación
 *  redondeados (las de importe 0 se descartan), observaciones recortadas. */
export function normalizarDatosMovimiento(d: DatosMovimientoFin): DatosMovimientoFin {
  return {
    ...d,
    medios: d.medios.map(normalizarMedio),
    imputaciones: d.imputaciones
      .map(i => ({ idDocumento: i.idDocumento, importe: redondear2(Number(i.importe) || 0) }))
      .filter(i => !esCero(i.importe)),
    observaciones: (d.observaciones ?? '').trim(),
  };
}

/** Validación previa, sin lecturas (los saldos de los informes se validan
 *  en la transacción). Recibe datos YA normalizados. Devuelve el mensaje de
 *  error o null.
 *  El tipo de movimiento contra la contraparte: para las tres entidades del
 *  informe sale de su tipo, también sin imputaciones (un pago a un cliente se
 *  rechaza aunque sea un anticipo). Para el proveedor externo no hay nada que
 *  validar antes de leer: el sentido lo pone cada comprobante, y la regla —el
 *  tipo de movimiento coincide con el sentido del documento— la aplica
 *  validarDocumentoImputable en la transacción. */
export function validarDatosMovimiento(d: DatosMovimientoFin, hoy: string): string | null {
  if (esEntidadLiq(d.entidad.tipo)) {
    const sentido = sentidoDeEntidadLiq(d.entidad.tipo);
    if (d.tipo !== tipoMovimientoPara(sentido)) {
      return sentido === 'ingreso'
        ? 'A un cliente se le registra un cobro, no un pago.'
        : 'A un chofer o proveedor se le registra un pago, no un cobro.';
    }
  }
  if (!d.entidad.id) return 'Falta la entidad.';
  if (d.concepto === 'prestamo' && d.tipo !== 'pago') return 'Un préstamo solo se registra como pago.';
  if (!esFechaNegocio(d.fecha)) return 'Fecha inválida.';
  if (d.fecha > hoy) return 'La fecha no puede ser futura (un cheque diferido lleva su fecha de cobro en el medio).';

  if (d.medios.length === 0) return 'Agregá al menos un medio de cobro/pago.';
  for (const m of d.medios) {
    if (!(m.importe >= 0.01)) return `Importe inválido en un medio (${ETIQUETA_MEDIO[m.tipo] ?? m.tipo}).`;
    if (m.tipo === 'retencion') {
      if (!m.retencion) return 'A la retención le falta el impuesto.';
      if (!m.retencion.certificado) return 'A la retención le falta el número de certificado.';
    }
    if (m.fechaCobro !== null && !esFechaNegocio(m.fechaCobro)) return 'Fecha de cobro del cheque inválida.';
  }

  const ids = d.imputaciones.map(i => i.idDocumento);
  if (new Set(ids).size !== ids.length) return 'Un comprobante aparece más de una vez.';
  if (d.imputaciones.some(i => !(i.importe > 0))) return 'Hay un importe a imputar inválido.';

  if (d.concepto === 'normal' && d.imputaciones.length === 0) {
    return 'Elegí al menos un comprobante a cancelar, o registralo como anticipo.';
  }
  if (d.concepto !== 'normal' && d.imputaciones.length > 0) {
    return 'Un anticipo o préstamo no se imputa a comprobantes al registrarlo (se compensa después).';
  }

  const total = totalMedios(d.medios);
  const imputado = redondear2(d.imputaciones.reduce((acc, i) => acc + i.importe, 0));
  if (imputado - total > TOLERANCIA_IMPORTE) {
    return `Lo imputado (${imputado.toFixed(2)}) supera el total de los medios (${total.toFixed(2)}).`;
  }
  return null;
}

/** Documentos que tienen deuda propia: los que un cobro, un pago o un ajuste
 *  cancelan. Deja afuera a propósito 'movimientoFin', que no es una deuda sino
 *  el espejo de un cierre o una devolución de un saldo sin imputar (F7b), y
 *  cuyo sentido es el inverso del movimiento que lo imputa. */
export type TipoDocumentoConDeuda = Exclude<TipoDocumentoImputable, 'movimientoFin'>;

/** Un documento con deuda, RELEÍDO, con su tipo: la unión discriminada que
 *  reciben sentidoDeDocumento y validarDocumentoImputable. */
export type DocumentoConDeuda =
  | { tipo: 'informeLiq'; id: string; liq: InformeLiqNuevo }
  | { tipo: 'comprobanteExterno'; id: string; comprobante: ComprobanteExterno };

/** Si TipoDocumentoImputable suma un valor, no compila hasta clasificarlo:
 *  o tiene su rama en DocumentoConDeuda, o se lo saca a propósito de
 *  TipoDocumentoConDeuda (PE-16). */
type DocumentoConDeudaSinRama = Exclude<TipoDocumentoConDeuda, DocumentoConDeuda['tipo']>;
export const CLASIFICACION_DOCUMENTOS_COMPLETA: [DocumentoConDeudaSinRama] extends [never] ? true : DocumentoConDeudaSinRama = true;

/** ¿El documento imputado es una deuda (un comprobante) y no el espejo de un
 *  cierre o una devolución? Reparto exhaustivo (PE-16). */
export function esDocumentoConDeuda(tipo: TipoDocumentoImputable): tipo is TipoDocumentoConDeuda {
  switch (tipo) {
    case 'informeLiq':
    case 'comprobanteExterno':
      return true;
    case 'movimientoFin':
      return false;
    default:
      return tipo satisfies never;
  }
}

/** El sentido de un documento con deuda. Es la ÚNICA respuesta para
 *  cualquier documento: el InformeLiq lo deriva del tipo de su entidad; el
 *  comprobante externo lo tiene escrito (PE-4). */
export function sentidoDeDocumento(doc: DocumentoConDeuda): SentidoFin {
  switch (doc.tipo) {
    case 'informeLiq': return sentidoDeEntidadLiq(doc.liq.tipo);
    case 'comprobanteExterno': return doc.comprobante.sentido;
    default: return doc satisfies never;
  }
}

/** Reglas sobre el documento RELEÍDO en la transacción. Tira Error (aborta la
 *  transacción). El saldo lo valida aplicarImporte.
 *  - informeLiq: exige 'facturado'.
 *  - comprobanteExterno: exige 'vigente'. La puerta de 'facturado' no aplica
 *    y es a propósito: el comprobante ES la factura, es pagable desde que se
 *    carga (§6.3). Sin esta rama, un gasto no se podría pagar nunca.
 *  - En los dos: el documento es de la contraparte del movimiento, y un cobro
 *    imputa ingresos y un pago egresos (el ajuste no tiene sentido propio: lo
 *    toma del documento). Para las tres entidades del informe esa regla es
 *    redundante con la de la contraparte; para el proveedor externo es la
 *    única que hay. */
export function validarDocumentoImputable(
  doc: DocumentoConDeuda,
  tipoMovimiento: TipoMovimientoFin,
  entidad: EntidadMovimientoFin,
): void {
  let nombre: string;
  switch (doc.tipo) {
    case 'informeLiq': {
      const liq = doc.liq;
      nombre = `El informe ${liq.numeroInterno ?? doc.id}`;
      if (liq.estado !== 'facturado') {
        throw new Error(`${nombre} está en estado '${liq.estado}': solo se cobra/paga un informe facturado.`);
      }
      if (liq.tipo !== entidad.tipo || liq.entidad.id !== entidad.id) {
        throw new Error(`${nombre} no pertenece a ${entidad.razonSocial}.`);
      }
      break;
    }
    case 'comprobanteExterno': {
      const c = doc.comprobante;
      nombre = `El comprobante ${[c.puntoVenta, c.numero].filter(Boolean).join('-') || doc.id}`;
      if (c.estado !== 'vigente') {
        throw new Error(`${nombre} está anulado: no se puede pagar ni ajustar.`);
      }
      if (entidad.tipo !== 'proveedorExterno' || c.entidad.id !== entidad.id) {
        throw new Error(`${nombre} no pertenece a ${entidad.razonSocial}.`);
      }
      break;
    }
    default:
      return doc satisfies never;
  }
  if (tipoMovimiento !== 'ajuste' && tipoMovimiento !== tipoMovimientoPara(sentidoDeDocumento(doc))) {
    throw new Error(
      tipoMovimiento === 'pago'
        ? `${nombre} es un ingreso (nos deben): se cancela con un cobro, no con un pago.`
        : `${nombre} es un egreso (les debemos): se cancela con un pago, no con un cobro.`,
    );
  }
}

/** Snapshot de una imputación (con el saldo del documento ANTES de imputar). */
export function armarImputacion(
  liq: InformeLiqNuevo,
  idInfLiq: string,
  vfAntes: ValoresFinancierosLiq,
  importe: number,
  fecha: string,
  origen: OrigenImputacionFin,
): ImputacionFin {
  return {
    documento: { tipo: 'informeLiq', id: idInfLiq },
    numeroDocumento: liq.numeroInterno ?? idInfLiq,
    periodoClave: liq.periodoClave ?? null,
    fechaFactura: liq.factura?.fecha ?? null,
    totalDocumento: vfAntes.total,
    saldoAntes: vfAntes.saldo,
    importe: redondear2(importe),
    fecha,
    origen,
  };
}

/** El número con que se muestra un documento con deuda: el interno del
 *  informe, o el legible del comprobante externo (su tipo si no tiene número). */
export function numeroDeDocumento(doc: DocumentoConDeuda): string {
  switch (doc.tipo) {
    case 'informeLiq': return doc.liq.numeroInterno ?? doc.id;
    case 'comprobanteExterno':
      return numeroLegible(doc.comprobante) || ETIQUETA_TIPO_COMPROBANTE_EXTERNO[doc.comprobante.tipoComprobante];
    default: return doc satisfies never;
  }
}

/** El mismo snapshot sobre un comprobante externo (B5b): su número legible,
 *  su período ('YYYY-MM', que es lo que lee el Recibo) y su fecha como fecha de
 *  la factura. */
export function armarImputacionComprobante(
  c: ComprobanteExterno,
  idComprobante: string,
  vfAntes: ValoresFinancierosComprobante,
  importe: number,
  fecha: string,
  origen: OrigenImputacionFin,
): ImputacionFin {
  return {
    documento: { tipo: 'comprobanteExterno', id: idComprobante },
    numeroDocumento: numeroDeDocumento({ tipo: 'comprobanteExterno', id: idComprobante, comprobante: c }),
    periodoClave: c.periodo,
    fechaFactura: c.fecha,
    totalDocumento: redondear2(vfAntes.total),
    saldoAntes: redondear2(vfAntes.saldo),
    importe: redondear2(importe),
    fecha,
    origen,
  };
}

/** Cuerpo del movimiento a persistir (sin idMovimiento: patrón ConId). */
export function armarMovimiento(p: {
  datos: DatosMovimientoFin;
  numero: string;
  fechaRegistro: string;
  usuario: string;
  imputaciones: ImputacionFin[];
}): Omit<MovimientoFin, 'idMovimiento'> {
  const total = totalMedios(p.datos.medios);
  const totalImputado = redondear2(p.imputaciones.reduce((acc, i) => acc + i.importe, 0));
  const sinImputar = redondear2(total - totalImputado);
  return {
    tipo: p.datos.tipo,
    numero: p.numero,
    fecha: p.datos.fecha,
    fechaRegistro: p.fechaRegistro,
    entidad: { ...p.datos.entidad },
    concepto: p.datos.concepto,
    motivoAjuste: null,
    medios: p.datos.medios.map(m => ({ ...m })),
    total,
    imputaciones: p.imputaciones,
    totalImputado,
    sinImputar: esCero(sinImputar) ? 0 : sinImputar,
    observaciones: p.datos.observaciones,
    estado: 'vigente',
    anulacion: null,
    usuario: p.usuario,
  };
}

// ---------------------------------------------------------------------------
// Etiquetas (F4)
// ---------------------------------------------------------------------------

export const ETIQUETA_TIPO_MOVIMIENTO: Readonly<Record<TipoMovimientoFin, string>> = {
  cobro: 'Cobro',
  pago: 'Pago',
  ajuste: 'Ajuste',
};

export const ETIQUETA_CONCEPTO: Readonly<Record<ConceptoMovimientoFin, string>> = {
  normal: 'Comprobantes',
  anticipo: 'Anticipo',
  prestamo: 'Préstamo',
};

export const ETIQUETA_IMPUESTO: Readonly<Record<ImpuestoRetencionFin, string>> = {
  ganancias: 'Ganancias',
  iibb: 'Ingresos Brutos',
  iva: 'IVA',
  suss: 'SUSS',
};

export const ETIQUETA_MOTIVO_AJUSTE: Readonly<Record<MotivoAjusteFin, string>> = {
  incobrable: 'Incobrable',
  bonificacion: 'Bonificación',
  redondeo: 'Redondeo',
  apertura: 'Saldo de apertura',
  otro: 'Otro',
};

export const ETIQUETA_ORIGEN_IMPUTACION: Readonly<Record<OrigenImputacionFin, string>> = {
  directa: 'Al registrar',
  saldo: 'Imputación de saldo',
  compensacion: 'Compensación en liquidación',
  cierre: 'Cierre de saldo (ajuste)',
  devolucion: 'Devolución',
};

/** "Transferencia + Retención": tipos distintos, en el orden en que aparecen. */
export function resumenMedios(medios: MedioMovimientoFin[]): string {
  const tipos = [...new Set(medios.map(m => m.tipo))];
  return tipos.length === 0 ? '—' : tipos.map(t => ETIQUETA_MEDIO[t] ?? t).join(' + ');
}

// ---------------------------------------------------------------------------
// Historial (F4): rango, filtros y totales
// ---------------------------------------------------------------------------

/** Filtros de la pestaña Movimientos. `desde`/`hasta` definen la consulta
 *  (rango sobre `fecha`); tipo, estado y texto se aplican en memoria. */
export interface FiltrosMovimientosFin {
  desde: string;                          // 'YYYY-MM-DD'
  hasta: string;                          // 'YYYY-MM-DD'
  tipo: TipoMovimientoFin | 'todos';
  estado: EstadoMovimientoFin | 'todos';
  texto: string;                          // número, razón social o CUIT
}

/** Tope del rango de la consulta (un listener sobre un año de movimientos). */
export const MAX_DIAS_RANGO_MOVIMIENTOS = 366;

/** Rango por defecto: desde el día 1 de dos meses atrás hasta hoy
 *  (hoy = '2026-10-05' → '2026-08-01' … '2026-10-05'). */
export function rangoInicialMovimientos(hoy: string): { desde: string; hasta: string } {
  const [a, m] = hoy.split('-').map(Number);
  const meses = a * 12 + (m - 1) - 2;
  const anio = Math.floor(meses / 12);
  const mes = (meses % 12) + 1;
  return { desde: `${anio}-${String(mes).padStart(2, '0')}-01`, hasta: hoy };
}

/** Mensaje de error del rango, o null si es válido. */
export function validarRangoMovimientos(desde: string, hasta: string): string | null {
  if (!esFechaNegocio(desde) || !esFechaNegocio(hasta)) return 'Elegí las dos fechas del rango.';
  if (desde > hasta) return 'La fecha "desde" es posterior a la fecha "hasta".';
  if (diasEntre(desde, hasta) > MAX_DIAS_RANGO_MOVIMIENTOS) {
    return `El rango no puede superar ${MAX_DIAS_RANGO_MOVIMIENTOS} días.`;
  }
  return null;
}

type MovimientoFiltrable = Pick<MovimientoFin, 'tipo' | 'estado' | 'numero' | 'entidad'>;

/** Filtros en memoria (tipo, estado, texto). No toca el rango. */
export function filtrarMovimientos<M extends MovimientoFiltrable>(
  movimientos: M[],
  f: Pick<FiltrosMovimientosFin, 'tipo' | 'estado' | 'texto'>,
): M[] {
  const texto = (f.texto ?? '').trim().toLowerCase();
  return movimientos.filter(m =>
    (f.tipo === 'todos' || m.tipo === f.tipo) &&
    (f.estado === 'todos' || m.estado === f.estado) &&
    (!texto ||
      m.numero.toLowerCase().includes(texto) ||
      m.entidad.razonSocial.toLowerCase().includes(texto) ||
      String(m.entidad.cuit).includes(texto)));
}

export interface TotalesMovimientos {
  cobros: number;
  cantidadCobros: number;
  pagos: number;
  cantidadPagos: number;
  devoluciones: number;                   // F9 (F72): cobros/pagos contra el saldo de otro movimiento
  cantidadDevoluciones: number;
  sinImputar: number;                     // Σ sinImputar de cobros/pagos vigentes
  anulados: number;                       // cantidad
}

/** Totales de las tarjetas. Solo suman los VIGENTES; los anulados se
 *  cuentan aparte. Los ajustes no suman. Las devoluciones (F7b) van en su
 *  propia tarjeta, no en Cobros / Pagos (F72). */
export function totalizarMovimientos(
  movimientos: Pick<MovimientoFin, 'tipo' | 'estado' | 'total' | 'sinImputar' | 'imputaciones'>[],
): TotalesMovimientos {
  const t: TotalesMovimientos = {
    cobros: 0, cantidadCobros: 0, pagos: 0, cantidadPagos: 0, devoluciones: 0, cantidadDevoluciones: 0,
    sinImputar: 0, anulados: 0,
  };
  for (const m of movimientos) {
    if (m.estado === 'anulado') {
      t.anulados++;
      continue;
    }
    if (esDevolucion(m)) {
      t.devoluciones += m.total;
      t.cantidadDevoluciones++;
    } else if (m.tipo === 'cobro') {
      t.cobros += m.total;
      t.cantidadCobros++;
    } else if (m.tipo === 'pago') {
      t.pagos += m.total;
      t.cantidadPagos++;
    }
    if (m.tipo !== 'ajuste') t.sinImputar += m.sinImputar;
  }
  return {
    ...t,
    cobros: redondear2(t.cobros),
    pagos: redondear2(t.pagos),
    devoluciones: redondear2(t.devoluciones),
    sinImputar: redondear2(t.sinImputar),
  };
}

// ---------------------------------------------------------------------------
// Anulación (F4)
// ---------------------------------------------------------------------------

/** Acumulado de ValoresFinancierosLiq que mueve cada tipo de movimiento:
 *  cobro/pago → totalCobrado (para chofer/proveedor significa "pagado");
 *  ajuste → totalAjustado. */
export function acumuladoDeMovimiento(tipo: TipoMovimientoFin): AcumuladoFinanciero {
  return tipo === 'ajuste' ? 'totalAjustado' : 'totalCobrado';
}

/** El mismo reparto sobre un comprobante externo, que no reusa la forma del
 *  informe (PE-13): un cobro o un pago van a totalPagado, un ajuste a
 *  totalAjustado. */
export function acumuladoComprobanteDeMovimiento(tipo: TipoMovimientoFin): AcumuladoComprobante {
  return tipo === 'ajuste' ? 'totalAjustado' : 'totalPagado';
}

/** Reglas para anular, sobre el movimiento RELEÍDO en la transacción.
 *  Devuelve el mensaje de error o null. Un movimiento compensado en una
 *  liquidación (FC1) no se anula: primero se quita la compensación. */
export function validarAnulable(mov: Pick<MovimientoFin, 'estado' | 'numero' | 'imputaciones'>): string | null {
  if (mov.estado !== 'vigente') return `El movimiento ${mov.numero} ya está anulado.`;
  if (mov.imputaciones.some(i => i.origen === 'compensacion')) {
    return `El movimiento ${mov.numero} está compensado en una liquidación: primero quitá la compensación o revertí la liquidación.`;
  }
  // F7b: su saldo se cerró o se devolvió con otro movimiento.
  const espejo = mov.imputaciones.find(i => i.origen === 'cierre' || i.origen === 'devolucion');
  if (espejo) {
    return `El saldo de ${mov.numero} se ${espejo.origen === 'cierre' ? 'cerró' : 'devolvió'} con ${espejo.numeroDocumento}: ` +
      'primero anulá ese movimiento.';
  }
  return null;
}

/** Dos imputaciones apuntan al MISMO documento sólo si coinciden tipo e id.
 *  Los ids son automáticos de Firestore y hoy no colisionan entre colecciones,
 *  pero eso no es un invariante del modelo: la apertura de la migración puede
 *  crear documentos con ids elegidos (10.3 de la spec). Es la ÚNICA definición
 *  de identidad de un documento imputado: nada compara `documento.id` solo. */
export function mismoDocumento(a: DocumentoImputable, b: DocumentoImputable): boolean {
  return a.tipo === b.tipo && a.id === b.id;
}

/** Lo que vuelve a cada documento al anular. */
export interface ReversionDocumento {
  tipo: TipoDocumentoImputable;           // informeLiq: devuelve saldo al informe; movimientoFin: quita el espejo (F7b)
  idDocumento: string;
  numeroDocumento: string;
  importe: number;                        // > 0: se RESTA del acumulado del documento
}

/** Importes a devolver, sumados por documento —tipo + id, `mismoDocumento`—
 *  (un mismo informe puede tener varias imputaciones del movimiento: la
 *  directa y las de saldo posteriores). Orden de aparición. El servicio decide por `tipo`: a un
 *  InformeLiq le devuelve el saldo; a un movimiento (F7b) le quita la
 *  imputación espejo. No filtra por tipo: devuelve las de todos los tipos
 *  y las reparte repartirReversiones. */
export function reversionesDe(imputaciones: ImputacionFin[]): ReversionDocumento[] {
  const porDocumento: ReversionDocumento[] = [];
  for (const i of imputaciones) {
    const r = porDocumento.find(x => mismoDocumento({ tipo: x.tipo, id: x.idDocumento }, i.documento));
    if (r) {
      r.importe = redondear2(r.importe + i.importe);
    } else {
      porDocumento.push({
        tipo: i.documento.tipo,
        idDocumento: i.documento.id,
        numeroDocumento: i.numeroDocumento,
        importe: redondear2(i.importe),
      });
    }
  }
  return porDocumento.filter(r => !esCero(r.importe));
}

export interface RepartoReversiones {
  informeLiq: ReversionDocumento[];
  movimientoFin: ReversionDocumento[];
  comprobanteExterno: ReversionDocumento[];
}

/** Reversiones de `anular`, repartidas por tipo de documento (PE-16):
 *  informeLiq → se le devuelve el saldo al informe; movimientoFin (F7b) → se
 *  le quita la imputación espejo al movimiento original; comprobanteExterno
 *  (B5a) → se le devuelve el saldo al comprobante. Reparto EXHAUSTIVO:
 *  si TipoDocumentoImputable suma un valor, no compila hasta darle su rama
 *  (antes eran dos filter por igualdad, y una reversión de un tipo nuevo se
 *  salteaba en silencio). Conserva el orden de aparición dentro de cada tipo. */
export function repartirReversiones(reversiones: ReversionDocumento[]): RepartoReversiones {
  const reparto: RepartoReversiones = { informeLiq: [], movimientoFin: [], comprobanteExterno: [] };
  for (const rev of reversiones) {
    switch (rev.tipo) {
      case 'informeLiq': reparto.informeLiq.push(rev); break;
      case 'movimientoFin': reparto.movimientoFin.push(rev); break;
      case 'comprobanteExterno': reparto.comprobanteExterno.push(rev); break;
      default: rev.tipo satisfies never;
    }
  }
  return reparto;
}

// ---------------------------------------------------------------------------
// Imputar saldo (F4b)
// ---------------------------------------------------------------------------

/** Solicitudes listas para validar: importes redondeados a centavos y las
 *  de importe 0 descartadas. */
export function normalizarSolicitudes(solicitudes: ImputacionSolicitada[]): ImputacionSolicitada[] {
  return solicitudes
    .map(i => ({ idDocumento: i.idDocumento, importe: redondear2(Number(i.importe) || 0) }))
    .filter(i => !esCero(i.importe));
}

/** Reglas para imputar el saldo sin imputar de un movimiento (saldo a favor,
 *  anticipo o préstamo) a comprobantes. Sobre el movimiento RELEÍDO en la
 *  transacción (o el de la fila, en la UI) y solicitudes YA normalizadas.
 *  Que cada comprobante sea de la entidad, esté facturado y tenga saldo lo
 *  validan validarDocumentoImputable / aplicarImporte. Devuelve el mensaje
 *  de error o null. */
export function validarImputacionSaldo(
  mov: Pick<MovimientoFin, 'estado' | 'numero' | 'tipo' | 'sinImputar'>,
  solicitudes: ImputacionSolicitada[],
): string | null {
  if (mov.estado !== 'vigente') return `El movimiento ${mov.numero} está anulado.`;
  if (mov.tipo === 'ajuste') return 'Un ajuste no tiene saldo para imputar.';
  if (!(mov.sinImputar > 0)) return `El movimiento ${mov.numero} no tiene saldo sin imputar.`;
  if (solicitudes.length === 0) return 'Elegí al menos un comprobante.';
  const ids = solicitudes.map(i => i.idDocumento);
  if (new Set(ids).size !== ids.length) return 'Un comprobante aparece más de una vez.';
  if (solicitudes.some(i => !(i.importe > 0))) return 'Hay un importe a imputar inválido.';
  const total = redondear2(solicitudes.reduce((acc, i) => acc + i.importe, 0));
  if (total - mov.sinImputar > TOLERANCIA_IMPORTE) {
    return `Lo imputado (${total.toFixed(2)}) supera el saldo sin imputar del movimiento (${mov.sinImputar.toFixed(2)}).`;
  }
  return null;
}

/** Campos del movimiento después de sumarle `nuevas` imputaciones (para una
 *  escritura parcial): imputaciones, totalImputado y
 *  sinImputar recalculados desde el total. Tira Error si lo imputado
 *  superaría el total (inconsistencia). */
export function acumularImputaciones(
  mov: Pick<MovimientoFin, 'numero' | 'total' | 'imputaciones'>,
  nuevas: ImputacionFin[],
): Pick<MovimientoFin, 'imputaciones' | 'totalImputado' | 'sinImputar'> {
  const imputaciones = [...(mov.imputaciones ?? []), ...nuevas];
  const totalImputado = redondear2(imputaciones.reduce((acc, i) => acc + i.importe, 0));
  const sinImputar = redondear2(mov.total - totalImputado);
  if (sinImputar < -TOLERANCIA_IMPORTE) {
    throw new Error(`Lo imputado (${totalImputado.toFixed(2)}) supera el total del movimiento ${mov.numero} (${mov.total.toFixed(2)}).`);
  }
  return {
    imputaciones,
    totalImputado,
    sinImputar: esCero(sinImputar) ? 0 : sinImputar,
  };
}

// ---------------------------------------------------------------------------
// Ajustes sobre comprobantes (F7a)
// ---------------------------------------------------------------------------

/** Motivos que se eligen en la UI ('apertura' queda para la migración). */
export type MotivoAjusteElegible = Exclude<MotivoAjusteFin, 'apertura'>;

/** Saldo máximo para "Cerrar diferencia" y tope por comprobante de un
 *  ajuste por redondeo (F50). */
export const UMBRAL_CERRAR_DIFERENCIA = 1000;

/** Datos de un ajuste a registrar: baja el saldo de comprobantes de la
 *  entidad sin mover dinero. `lado`: el de la cuenta entera (ladoDeCuenta),
 *  del que salen los motivos permitidos. Lo pone quien abre el ajuste, que ya
 *  tiene la cuenta armada antes de elegir los comprobantes; no se persiste.
 *  Para las tres entidades del informe es siempre su lado de siempre. */
export interface DatosAjusteFin {
  entidad: EntidadMovimientoFin;
  lado: LadoCuenta;
  fecha: string;                         // 'YYYY-MM-DD', ≤ hoy
  motivo: MotivoAjusteElegible;
  imputaciones: ImputacionSolicitada[];  // ≥ 1
  observaciones: string;
}

/** Motivos permitidos según el sentido: incobrable solo del lado que cobra
 *  (un incobrable es plata que no vamos a cobrar); bonificación, redondeo y
 *  otro para todos. */
export function motivosAjustePara(sentido: SentidoFin): MotivoAjusteElegible[] {
  return sentido === 'ingreso'
    ? ['incobrable', 'bonificacion', 'redondeo', 'otro']
    : ['bonificacion', 'redondeo', 'otro'];
}

/** Ayuda de cada motivo para la UI. */
export const AYUDA_MOTIVO_AJUSTE: Readonly<Record<MotivoAjusteElegible, string>> = {
  incobrable: 'La deuda no se va a cobrar. Cancela el saldo COMPLETO del comprobante y lo marca incobrable.',
  bonificacion: 'Descuento acordado después de facturar (normalmente lleva nota de crédito: la app registra la gestión).',
  redondeo: `Diferencias chicas: hasta $ ${UMBRAL_CERRAR_DIFERENCIA} por comprobante.`,
  otro: 'Cualquier otra baja de saldo. La observación es obligatoria.',
};

export function normalizarDatosAjuste(d: DatosAjusteFin): DatosAjusteFin {
  return {
    ...d,
    imputaciones: normalizarSolicitudes(d.imputaciones),
    observaciones: (d.observaciones ?? '').trim(),
  };
}

/** Validación previa, sin lecturas (el saldo de cada comprobante y la regla
 *  de incobrable por el saldo completo se validan en la transacción). Recibe
 *  datos YA normalizados. Devuelve el mensaje de error o null. Los motivos
 *  salen del LADO de la cuenta, no del tipo de entidad (B5b): incobrable sólo
 *  del lado que cobra. La transacción además lo exige por documento: un
 *  incobrable sólo sobre un documento ingreso. */
export function validarDatosAjuste(d: DatosAjusteFin, hoy: string): string | null {
  if (!d.entidad?.id) return 'Falta la entidad.';
  if (!motivosAjustePara(sentidoDeLado(d.lado)).includes(d.motivo)) {
    if (d.motivo !== 'incobrable') return 'Motivo de ajuste inválido.';
    return esEntidadLiq(d.entidad.tipo)
      ? 'Incobrable es solo para clientes (lo que nos deben).'
      : 'Incobrable es solo del lado que cobra (lo que nos deben).';
  }
  if (!esFechaNegocio(d.fecha)) return 'Fecha inválida.';
  if (d.fecha > hoy) return 'La fecha no puede ser futura.';
  if (d.imputaciones.length === 0) return 'Elegí al menos un comprobante a ajustar.';
  const ids = d.imputaciones.map(i => i.idDocumento);
  if (new Set(ids).size !== ids.length) return 'Un comprobante aparece más de una vez.';
  if (d.imputaciones.some(i => !(i.importe > 0))) return 'Hay un importe a ajustar inválido.';
  if (d.motivo === 'redondeo' && d.imputaciones.some(i => i.importe - UMBRAL_CERRAR_DIFERENCIA > TOLERANCIA_IMPORTE)) {
    return `Un ajuste por redondeo no puede superar $ ${UMBRAL_CERRAR_DIFERENCIA} por comprobante.`;
  }
  if (d.motivo === 'otro' && !d.observaciones) return 'Con motivo "Otro" la observación es obligatoria.';
  return null;
}

/** Regla de incobrable sobre el saldo RELEÍDO en la transacción (F49): el
 *  importe tiene que ser el saldo completo. Devuelve el mensaje o null. */
export function validarImporteAjuste(
  motivo: MotivoAjusteElegible,
  saldo: number,
  importe: number,
  numeroDocumento: string,
): string | null {
  if (motivo === 'incobrable' && !importesIguales(importe, saldo)) {
    return `Incobrable va por el saldo completo: el comprobante ${numeroDocumento} tiene saldo ` +
      `$ ${saldo.toFixed(2)} y se pidió $ ${importe.toFixed(2)}.`;
  }
  return null;
}

/** Cuerpo del ajuste a persistir (sin idMovimiento: patrón ConId). Sin
 *  medios; total = Σ imputaciones; nada queda sin imputar. */
export function armarAjuste(p: {
  datos: DatosAjusteFin;
  numero: string;
  fechaRegistro: string;
  usuario: string;
  imputaciones: ImputacionFin[];
}): Omit<MovimientoFin, 'idMovimiento'> {
  const total = redondear2(p.imputaciones.reduce((acc, i) => acc + i.importe, 0));
  return {
    tipo: 'ajuste',
    numero: p.numero,
    fecha: p.datos.fecha,
    fechaRegistro: p.fechaRegistro,
    entidad: { ...p.datos.entidad },
    concepto: 'normal',
    motivoAjuste: p.datos.motivo,
    medios: [],
    total,
    imputaciones: p.imputaciones,
    totalImputado: total,
    sinImputar: 0,
    observaciones: p.datos.observaciones,
    estado: 'vigente',
    anulacion: null,
    usuario: p.usuario,
  };
}

// ---------------------------------------------------------------------------
// Saldos sin imputar (F7b): cierre por ajuste y devolución
// ---------------------------------------------------------------------------

/** Motivos para cerrar un saldo sin imputar con un ajuste. */
export type MotivoCierreSaldo = 'incobrable' | 'redondeo' | 'otro';

/** Datos para cerrar (todo o parte) el saldo sin imputar de un movimiento
 *  con un ajuste: un anticipo / préstamo que no se va a recuperar, un saldo
 *  a favor de un cliente que no se va a usar. */
export interface DatosCierreSaldo {
  fecha: string;                 // 'YYYY-MM-DD', ≤ hoy y ≥ fecha del movimiento
  motivo: MotivoCierreSaldo;
  importe: number;
  observaciones: string;
}

/** Datos de una devolución: plata en sentido contrario contra el saldo sin
 *  imputar (pago a un cliente que pagó de más; cobro a un chofer o
 *  proveedor que devuelve un adelanto). Un solo medio, sin retenciones. */
export interface DatosDevolucion {
  fecha: string;                 // 'YYYY-MM-DD', ≤ hoy y ≥ fecha del movimiento
  medio: MedioMovimientoFin;     // importe = lo devuelto
  observaciones: string;
}

type MovimientoConSaldo = Pick<MovimientoFin, 'estado' | 'numero' | 'tipo' | 'fecha' | 'sinImputar' | 'imputaciones'>;

/** Imputación propia de un cierre / devolución hacia el movimiento
 *  original (las espejo del original, origen 'cierre' | 'devolucion',
 *  también apuntan a un movimiento pero NO cuentan). Filtro a propósito:
 *  selecciona sólo documentos 'movimientoFin'; los documentos con deuda
 *  ('informeLiq', 'comprobanteExterno') quedan afuera. */
function esImputacionSobreSaldo(i: ImputacionFin): boolean {
  return i.documento.tipo === 'movimientoFin' && i.origen !== 'cierre' && i.origen !== 'devolucion';
}

/** Movimiento creado CONTRA el saldo de otro (cierre o devolución): su
 *  imputación apunta a un movimiento, no a un comprobante. */
export function esSobreSaldo(m: Pick<MovimientoFin, 'imputaciones'>): boolean {
  return (m.imputaciones ?? []).some(esImputacionSobreSaldo);
}

/** Devolución = cobro o pago creado contra el saldo de otro movimiento. */
export function esDevolucion(m: Pick<MovimientoFin, 'tipo' | 'imputaciones'>): boolean {
  return m.tipo !== 'ajuste' && esSobreSaldo(m);
}

/** Número del movimiento cuyo saldo se cerró o devolvió (o null). */
export function movimientoOrigenDe(m: Pick<MovimientoFin, 'imputaciones'>): string | null {
  return (m.imputaciones ?? []).find(esImputacionSobreSaldo)?.numeroDocumento ?? null;
}

/** Concepto legible de un movimiento para listados y detalle: el motivo en
 *  un ajuste (con "cierre de saldo" si cierra el de otro movimiento),
 *  "Devolución" en una devolución, el concepto en el resto. */
export function etiquetaConceptoMovimiento(m: Pick<MovimientoFin, 'tipo' | 'concepto' | 'motivoAjuste' | 'imputaciones'>): string {
  if (m.tipo === 'ajuste') {
    const motivo = m.motivoAjuste ? ETIQUETA_MOTIVO_AJUSTE[m.motivoAjuste] : '—';
    return esSobreSaldo(m) ? `${motivo} · cierre de saldo` : motivo;
  }
  return esDevolucion(m) ? 'Devolución' : ETIQUETA_CONCEPTO[m.concepto];
}

/** Motivos de cierre según el movimiento: lo que entregamos (pago: anticipo,
 *  préstamo, pago de más) puede ser incobrable; lo que nos dejó un cliente
 *  (cobro) solo se cierra por redondeo u otro. */
export function motivosCierrePara(tipo: TipoMovimientoFin): MotivoCierreSaldo[] {
  return tipo === 'pago' ? ['incobrable', 'redondeo', 'otro'] : ['redondeo', 'otro'];
}

/** Reglas comunes a cierre y devolución sobre el movimiento original. */
function validarSaldoDisponible(mov: MovimientoConSaldo, importe: number, fecha: string, hoy: string): string | null {
  if (mov.estado !== 'vigente') return `El movimiento ${mov.numero} está anulado.`;
  if (mov.tipo === 'ajuste') return 'Un ajuste no tiene saldo sin imputar.';
  if (esDevolucion(mov)) return `${mov.numero} es una devolución: no tiene saldo propio.`;
  if (!(mov.sinImputar > 0)) return `El movimiento ${mov.numero} no tiene saldo sin imputar.`;
  if (!esFechaNegocio(fecha)) return 'Fecha inválida.';
  if (fecha > hoy) return 'La fecha no puede ser futura.';
  if (fecha < mov.fecha) return `La fecha no puede ser anterior a la del movimiento ${mov.numero}.`;
  if (!(importe > 0)) return 'El importe tiene que ser mayor a cero.';
  if (importe - mov.sinImputar > TOLERANCIA_IMPORTE) {
    return `El importe (${importe.toFixed(2)}) supera el saldo sin imputar de ${mov.numero} (${mov.sinImputar.toFixed(2)}).`;
  }
  return null;
}

export function normalizarCierreSaldo(d: DatosCierreSaldo): DatosCierreSaldo {
  return { ...d, importe: redondear2(Number(d.importe) || 0), observaciones: (d.observaciones ?? '').trim() };
}

/** Sobre el movimiento (de la fila en la UI, releído en la transacción) y
 *  datos YA normalizados. Devuelve el mensaje de error o null. */
export function validarCierreSaldo(mov: MovimientoConSaldo, d: DatosCierreSaldo, hoy: string): string | null {
  const error = validarSaldoDisponible(mov, d.importe, d.fecha, hoy);
  if (error) return error;
  if (!motivosCierrePara(mov.tipo).includes(d.motivo)) return 'Motivo inválido para este movimiento.';
  if (d.motivo === 'incobrable' && !importesIguales(d.importe, mov.sinImputar)) {
    return `Incobrable va por el saldo completo: $ ${mov.sinImputar.toFixed(2)}.`;
  }
  if (d.motivo === 'redondeo' && d.importe - UMBRAL_CERRAR_DIFERENCIA > TOLERANCIA_IMPORTE) {
    return `Un cierre por redondeo no puede superar $ ${UMBRAL_CERRAR_DIFERENCIA}.`;
  }
  if (d.motivo === 'otro' && !d.observaciones) return 'Con motivo "Otro" la observación es obligatoria.';
  return null;
}

export function normalizarDevolucion(d: DatosDevolucion): DatosDevolucion {
  return { ...d, medio: normalizarMedio(d.medio), observaciones: (d.observaciones ?? '').trim() };
}

export function validarDevolucion(mov: MovimientoConSaldo, d: DatosDevolucion, hoy: string): string | null {
  const error = validarSaldoDisponible(mov, d.medio.importe, d.fecha, hoy);
  if (error) return error;
  if (d.medio.tipo === 'retencion') return 'Una devolución no lleva retenciones.';
  if (d.medio.fechaCobro !== null && !esFechaNegocio(d.medio.fechaCobro)) return 'Fecha de cobro del cheque inválida.';
  return null;
}

/** Imputación de un movimiento sobre OTRO movimiento (documento
 *  'movimientoFin'). Se usa en los dos sentidos: en el ajuste / devolución
 *  (apunta al original, origen 'directa') y, como espejo, en el original
 *  (apunta al ajuste / devolución, origen 'cierre' | 'devolucion'), para que
 *  su totalImputado / sinImputar lo reflejen. */
export function imputacionSobreMovimiento(
  doc: { id: string; numero: string; total: number },
  saldoAntes: number,
  importe: number,
  fecha: string,
  origen: OrigenImputacionFin,
): ImputacionFin {
  return {
    documento: { tipo: 'movimientoFin', id: doc.id },
    numeroDocumento: doc.numero,
    periodoClave: null,
    fechaFactura: null,
    totalDocumento: doc.total,
    saldoAntes: redondear2(saldoAntes),
    importe: redondear2(importe),
    fecha,
    origen,
  };
}

/** Cuerpo del ajuste que cierra el saldo de `mov` (sin idMovimiento). */
export function armarCierreSaldo(p: {
  mov: Pick<MovimientoFin, 'numero' | 'total' | 'sinImputar' | 'entidad'>;
  idMovimientoOrigen: string;
  datos: DatosCierreSaldo;
  numero: string;
  fechaRegistro: string;
  usuario: string;
}): Omit<MovimientoFin, 'idMovimiento'> {
  const imputacion = imputacionSobreMovimiento(
    { id: p.idMovimientoOrigen, numero: p.mov.numero, total: p.mov.total },
    p.mov.sinImputar, p.datos.importe, p.datos.fecha, 'directa',
  );
  return {
    tipo: 'ajuste',
    numero: p.numero,
    fecha: p.datos.fecha,
    fechaRegistro: p.fechaRegistro,
    entidad: { ...p.mov.entidad },
    concepto: 'normal',
    motivoAjuste: p.datos.motivo,
    medios: [],
    total: imputacion.importe,
    imputaciones: [imputacion],
    totalImputado: imputacion.importe,
    sinImputar: 0,
    observaciones: p.datos.observaciones,
    estado: 'vigente',
    anulacion: null,
    usuario: p.usuario,
  };
}

/** Cuerpo de la devolución contra el saldo de `mov` (sin idMovimiento):
 *  tipo inverso (cobro → pago, pago → cobro), un medio, todo imputado al
 *  original. */
export function armarDevolucion(p: {
  mov: Pick<MovimientoFin, 'tipo' | 'numero' | 'total' | 'sinImputar' | 'entidad'>;
  idMovimientoOrigen: string;
  datos: DatosDevolucion;
  numero: string;
  fechaRegistro: string;
  usuario: string;
}): Omit<MovimientoFin, 'idMovimiento'> {
  const imputacion = imputacionSobreMovimiento(
    { id: p.idMovimientoOrigen, numero: p.mov.numero, total: p.mov.total },
    p.mov.sinImputar, p.datos.medio.importe, p.datos.fecha, 'directa',
  );
  return {
    tipo: tipoDevolucionDe(p.mov.tipo),
    numero: p.numero,
    fecha: p.datos.fecha,
    fechaRegistro: p.fechaRegistro,
    entidad: { ...p.mov.entidad },
    concepto: 'normal',
    motivoAjuste: null,
    medios: [{ ...p.datos.medio }],
    total: imputacion.importe,
    imputaciones: [imputacion],
    totalImputado: imputacion.importe,
    sinImputar: 0,
    observaciones: p.datos.observaciones,
    estado: 'vigente',
    anulacion: null,
    usuario: p.usuario,
  };
}

/** Tipo de la devolución: al cliente se le PAGA lo que dejó de más; lo que
 *  devuelve un chofer o proveedor entra como un COBRO. */
export function tipoDevolucionDe(tipoOriginal: TipoMovimientoFin): 'cobro' | 'pago' {
  return tipoOriginal === 'cobro' ? 'pago' : 'cobro';
}

/** Campos del movimiento original sin las imputaciones espejo que apuntan a
 *  `documento` (al anular el ajuste o la devolución: un 'movimientoFin'),
 *  comparadas con `mismoDocumento`: devuelve el saldo sin imputar. */
export function quitarImputacionesDe(
  mov: Pick<MovimientoFin, 'numero' | 'total' | 'imputaciones'>,
  documento: DocumentoImputable,
): Pick<MovimientoFin, 'imputaciones' | 'totalImputado' | 'sinImputar'> {
  const restantes = (mov.imputaciones ?? []).filter(i => !mismoDocumento(i.documento, documento));
  return acumularImputaciones({ numero: mov.numero, total: mov.total, imputaciones: restantes }, []);
}
