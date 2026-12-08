import {
  ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO, EstadoFinancieroComprobante, TipoComprobanteExterno,
} from 'src/app/interfaces/comprobante-externo';
import { EstadoFinancieroLiq, InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { MovimientoFin, SentidoFin, TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';
import { numeroLegible } from 'src/app/shared/utils/comprobante-externo-form.util';
import {
  DocumentoConSaldo, LadoCuenta, documentoDeComprobante, documentoDeInforme, fechaBaseAntiguedad, ladoDeCuenta,
  sentidoDeLado, signoEnCuenta,
} from 'src/app/shared/utils/cuentas-finanzas.util';
import {
  esDevolucion, esSobreSaldo, mismoDocumento, movimientoOrigenDe, sentidoDeMovimiento,
} from 'src/app/shared/utils/movimiento-fin.util';
import { FormatearValorPipe } from 'src/app/shared/pipes/formatear-valor.pipe';
import { comprobanteDeInforme, etiquetaComprobante } from 'src/app/shared/utils/factura-electronica.util';
import { diasEntreONulo } from 'src/app/shared/utils/fecha.util';
import {
  TRAMOS_ANTIGUEDAD, TramoAntiguedad, esCero, normalizarValoresFinancieros, redondear2, sentidoDeEntidadLiq,
  tramoAntiguedad,
} from 'src/app/shared/utils/finanzas.util';

/** Cuenta de UNA entidad (Frente Finanzas, F5) — utils PUROS sobre todos sus
 *  InformeLiq y movimientos. Calculada al consultar (sin agregados).
 *  Saldo de la cuenta (F37) = facturado abierto + emitido sin facturar −
 *  saldo a favor / anticipos, mostrando las tres partes. Los borradores no
 *  cuentan (son propuestas); los revertidos y anulados son historia.
 *  Diseño: claude/diseno-finanzas.md §4.5 (pantalla 3) y §18. */

/** Qué estados de InformeLiq aportan cifras a los totales: los vigentes
 *  (emitido, facturado). Los demás se listan como registro y no suman.
 *  Record exhaustivo a propósito: un estado nuevo no compila hasta decidir
 *  si suma. */
const APORTA_A_TOTALES: Readonly<Record<InformeLiqNuevo['estado'], boolean>> = {
  borrador: false,
  emitido: true,
  facturado: true,
  revertido: false,
  anulado: false,
};

export function informeLiqAportaATotales(estado: InformeLiqNuevo['estado']): boolean {
  return APORTA_A_TOTALES[estado];
}

/** Sección visible de la cuenta (recordada en la sesión). */
export type SeccionCuentaEntidad = 'comprobantes' | 'movimientos' | 'mayor';

export interface ResumenCuentaEntidad {
  /** El lado de la cuenta (ladoDeCuenta): decide los textos de la pantalla. */
  lado: LadoCuenta;
  saldoFacturado: number;           // Σ saldo de facturados con saldo (las notas de crédito restan)
  cantidadFacturados: number;
  sinFacturar: number;              // Σ saldo de emitidos (todavía no se cobran/pagan)
  cantidadSinFacturar: number;
  saldoAFavor: number;              // Σ sinImputar de movimientos vigentes
  saldoTotal: number;               // saldoFacturado + sinFacturar − saldoAFavor (F37)
  /** saldoFacturado por tramo de antigüedad (desde la fecha de la factura). */
  tramos: Record<TramoAntiguedad, number>;
  diasMasAntiguo: number | null;    // sólo los documentos del lado de la cuenta
}

/** Un InformeLiq en la sección Comprobantes de la cuenta. */
export interface FilaComprobanteCuenta<L extends InformeLiqNuevo = InformeLiqNuevo> {
  liq: L;
  estado: InformeLiqNuevo['estado'];
  fechaEmision: string | null;
  fechaFactura: string | null;
  /** Tipo y número del comprobante, distinto por origen (etiquetaComprobante,
   *  B7); null sin factura. */
  comprobante: string | null;
  total: number;                    // total financiero: el facturado (TF-6), o el del servicio sin factura
  cobrado: number;                  // cobrado (cliente) / pagado (chofer, proveedor)
  ajustado: number;
  saldo: number;
  dias: number | null;              // antigüedad (solo facturados con saldo)
  abierto: boolean;                 // emitido, o facturado con saldo
  estadoFinanciero: EstadoFinancieroLiq;
}

/** Filas de Comprobantes: todos los InformeLiq de la entidad salvo los
 *  borradores (emitidos, facturados, revertidos, anulados). Los revertidos y
 *  anulados no están abiertos. Orden: emisión más reciente primero. */
export function armarComprobantesCuenta<L extends InformeLiqNuevo>(informes: L[], hoy: string): FilaComprobanteCuenta<L>[] {
  return informes
    .filter(liq => liq.estado !== 'borrador')
    .map(liq => {
      const vf = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total);
      const vigente = liq.estado === 'emitido' || liq.estado === 'facturado';
      const abierto = liq.estado === 'emitido' || (liq.estado === 'facturado' && !esCero(vf.saldo));
      return {
        liq,
        estado: liq.estado,
        fechaEmision: liq.fechaEmision,
        fechaFactura: liq.factura?.fecha ?? null,
        comprobante: comprobanteDeInforme(liq),
        total: vf.total,
        cobrado: vf.totalCobrado,
        ajustado: vf.totalAjustado,
        saldo: vigente ? vf.saldo : 0,
        dias: liq.estado === 'facturado' && !esCero(vf.saldo) ? diasEntreONulo(fechaBaseAntiguedad(liq), hoy) : null,
        abierto,
        estadoFinanciero: liq.estadoFinanciero,
      };
    })
    .sort((a, b) =>
      (b.fechaEmision ?? b.liq.fechaCreacion).localeCompare(a.fechaEmision ?? a.liq.fechaCreacion) ||
      (b.liq.numeroInterno ?? '').localeCompare(a.liq.numeroInterno ?? ''));
}

/** Resumen del encabezado de la cuenta (F37). Mismo criterio que
 *  armarCuentas: el lado por ladoDeCuenta, y un documento del sentido
 *  contrario al lado resta. `comprobantes`: los comprobantes externos de la
 *  entidad (vacío para las tres entidades del informe, §10.5). */
export function resumirCuentaEntidad(
  informes: InformeLiqNuevo[],
  movimientos: MovimientoFin[],
  hoy: string,
  tipo: TipoContraparteFin,
  comprobantes: ComprobanteExterno[],
): ResumenCuentaEntidad {
  const documentos = [
    ...informes.map(documentoDeInforme),
    ...comprobantes.map(documentoDeComprobante),
  ].filter((d): d is DocumentoConSaldo => d !== null);
  const conSaldo = movimientos.filter(m => m.estado === 'vigente' && !esCero(m.sinImputar ?? 0));
  const lado = ladoDeCuenta(tipo, documentos, conSaldo);

  const tramos = Object.fromEntries(TRAMOS_ANTIGUEDAD.map(t => [t, 0])) as Record<TramoAntiguedad, number>;
  const r: ResumenCuentaEntidad = {
    lado, saldoFacturado: 0, cantidadFacturados: 0, sinFacturar: 0, cantidadSinFacturar: 0,
    saldoAFavor: 0, saldoTotal: 0, tramos, diasMasAntiguo: null,
  };
  for (const d of documentos) {
    const signo = signoEnCuenta(d.sentido, lado);
    const importe = signo * d.saldo;
    if (!d.facturado) {
      r.sinFacturar = redondear2(r.sinFacturar + importe);
      r.cantidadSinFacturar++;
      continue;
    }
    r.saldoFacturado = redondear2(r.saldoFacturado + importe);
    r.cantidadFacturados++;
    const dias = diasEntreONulo(d.fechaAntiguedad, hoy);
    const tramo = tramoAntiguedad(dias ?? 0);
    r.tramos[tramo] = redondear2(r.tramos[tramo] + importe);
    if (dias !== null && signo === 1) r.diasMasAntiguo = r.diasMasAntiguo === null ? dias : Math.max(r.diasMasAntiguo, dias);
  }
  for (const m of conSaldo) {
    const signo = m.tipo === 'ajuste' ? 1 : signoEnCuenta(sentidoDeMovimiento(m.tipo), lado);
    r.saldoAFavor = redondear2(r.saldoAFavor + signo * m.sinImputar);
  }
  r.saldoTotal = redondear2(r.saldoFacturado + r.sinFacturar - r.saldoAFavor);
  return r;
}

/** Un comprobante externo en la sección Comprobantes de la cuenta de un
 *  proveedor externo (B6). Los anulados se listan como registro: no están
 *  abiertos y no suman. */
export interface FilaComprobanteExternoCuenta<C extends ComprobanteExterno = ComprobanteExterno> {
  comprobante: C;
  tipoComprobante: TipoComprobanteExterno;
  numero: string;                   // legible: "A 1420-00395653"; '' si no tiene
  fecha: string;
  periodo: string;                  // 'YYYY-MM'
  categoria: string;
  sentido: SentidoFin;
  total: number;
  pagado: number;
  ajustado: number;
  saldo: number;
  dias: number | null;              // antigüedad (sólo vigentes con saldo)
  abierto: boolean;                 // vigente con saldo
  anulado: boolean;
  estadoFinanciero: EstadoFinancieroComprobante;
}

/** Filas de Comprobantes de una cuenta externa: todos sus comprobantes,
 *  vigentes y anulados. Orden: fecha más reciente primero. */
export function armarComprobantesExternosCuenta<C extends ComprobanteExterno>(
  comprobantes: C[],
  hoy: string,
): FilaComprobanteExternoCuenta<C>[] {
  return comprobantes
    .map(c => {
      const anulado = c.estado !== 'vigente';
      const saldo = anulado ? 0 : redondear2(c.valoresFinancieros?.saldo ?? 0);
      const abierto = !anulado && !esCero(saldo);
      return {
        comprobante: c,
        tipoComprobante: c.tipoComprobante,
        numero: numeroLegible(c),
        fecha: c.fecha,
        periodo: c.periodo,
        categoria: c.categoria,
        sentido: c.sentido,
        total: redondear2(c.valores.total),
        pagado: redondear2(c.valoresFinancieros?.totalPagado ?? 0),
        ajustado: redondear2(c.valoresFinancieros?.totalAjustado ?? 0),
        saldo,
        dias: abierto ? diasEntreONulo(c.fecha, hoy) : null,
        abierto,
        anulado,
        estadoFinanciero: c.estadoFinanciero,
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));
}

// ---------------------------------------------------------------------------
// Mayor de la cuenta (F5b)
// ---------------------------------------------------------------------------

/** Una línea del Mayor. `debe` aumenta el saldo (liquidación: nos deben /
 *  les debemos más), `haber` lo baja (cobro, pago, anticipo, ajuste). */
export interface LineaMayor {
  fecha: string;                    // 'YYYY-MM-DD'
  tipo: 'liquidacion' | 'comprobante' | 'cobro' | 'pago' | 'ajuste';
  concepto: 'normal' | 'anticipo' | 'prestamo' | 'devolucion' | null;  // solo movimientos (F5c; devolución F7b)
  referencia: string;               // número del informe o del movimiento
  detalle: string;
  debe: number;
  haber: number;
  saldo: number;                    // acumulado después de la línea
  informativa: boolean;
  sinFacturar: boolean;             // liquidación emitida todavía sin factura
  idInfLiq: string | null;
  idMovimiento: string | null;
  idComprobante: string | null;     // comprobante externo (B6)
}

/** Saldo presentado al usuario (F5c): importe siempre positivo + qué
 *  significa según el sentido. Saldo > 0: la entidad nos debe ('ingreso')
 *  o le debemos ('egreso'); < 0: saldo a favor del otro lado. */
export interface SaldoPresentado {
  importe: number;
  texto: string;
  clase: 'saldo-deuda-cobrar' | 'saldo-deuda-pagar' | 'saldo-favor' | 'saldo-cero';
}

/** `contraparte` sólo cambia el texto del saldo a favor del otro lado en una
 *  cuenta que cobra: "a favor del cliente", o "a favor del proveedor" en la
 *  cuenta de un proveedor externo que da del lado que cobra (por una nota de
 *  crédito). Sin ella, el de siempre. */
export function presentarSaldo(saldo: number, sentido: SentidoFin, contraparte?: TipoContraparteFin): SaldoPresentado {
  if (esCero(saldo)) return { importe: 0, texto: 'saldado', clase: 'saldo-cero' };
  const ingreso = sentido === 'ingreso';
  if (saldo > 0) {
    return {
      importe: redondear2(saldo),
      texto: ingreso ? 'nos debe' : 'le debemos',
      clase: ingreso ? 'saldo-deuda-cobrar' : 'saldo-deuda-pagar',
    };
  }
  return {
    importe: redondear2(-saldo),
    texto: ingreso ? `a favor ${delOtro(contraparte)}` : 'a favor nuestro',
    clase: 'saldo-favor',
  };
}

function delOtro(contraparte: TipoContraparteFin | undefined): string {
  return contraparte === 'proveedorExterno' ? 'del proveedor' : 'del cliente';
}

/** "Saldo a favor del cliente" / "Anticipos / saldo a favor": la tarjeta y el
 *  renglón del saldo a favor según el lado (y la contraparte, ver
 *  presentarSaldo). */
export function etiquetaSaldoAFavor(sentido: SentidoFin, contraparte?: TipoContraparteFin): string {
  return sentido === 'ingreso' ? `Saldo a favor ${delOtro(contraparte)}` : 'Anticipos / saldo a favor';
}

export interface MayorCuenta {
  saldoAnterior: number;            // acumulado de lo anterior a `desde`
  lineas: LineaMayor[];
  totalDebe: number;
  totalHaber: number;
  saldoFinal: number;
}

const ETIQUETA_MOV: Readonly<Record<string, string>> = { cobro: 'Cobro', pago: 'Pago', ajuste: 'Ajuste' };
const ETIQUETA_CONCEPTO_MAYOR: Readonly<Record<string, string>> = {
  normal: '', anticipo: ' (anticipo)', prestamo: ' (préstamo)',
};
const ETIQUETA_MOTIVO_MAYOR: Readonly<Record<string, string>> = {
  incobrable: 'incobrable', bonificacion: 'bonificación', redondeo: 'redondeo', apertura: 'saldo de apertura', otro: 'otro',
};

/** "09/2026", "09/2026 · 1° q." — período corto para el Mayor. */
export function textoPeriodoCorto(periodo: InformeLiqNuevo['periodo']): string {
  const base = `${String(periodo.mes).padStart(2, '0')}/${periodo.anio}`;
  return periodo.tramo === 'mes' ? base : `${base} · ${periodo.tramo === '1q' ? '1°' : '2°'} q.`;
}

type InformeConId = InformeLiqNuevo & { idInfLiq: string };
type MovimientoConId = MovimientoFin & { idMovimiento: string };

const formatoValor = new FormatearValorPipe();
const pesos = (v: number) => formatoValor.transform(v, '$');

/** El total de un InformeLiq partido en lo que se reconoce en la EMISIÓN y lo
 *  que se reconoce en la FACTURA (B7b del frente tipos de factura, TF-23).
 *  Con TF-6, valoresFinancieros.total incluye los impuestos de la factura
 *  desde que se vincula. Ponerlo entero en la fecha de emisión mostraba base +
 *  IVA antes de que existiera la factura, y movía el renglón de emisión al
 *  vincular y al desvincular.
 *  - Con impuestos en el bloque fiscal de la factura: la emisión es la base
 *    (`valores.total`) y `impuestos` su suma, a la fecha de la factura.
 *  - Sin impuestos (Factura C, sin comprobante, factura anterior a TF-8 sin
 *    `fiscal`, o sin factura): todo en la emisión, el total financiero, como
 *    antes del bloque.
 *  Por TF-6, emision + impuestos = valoresFinancieros.total. Pura. */
export function partesDelTotalLiq(
  liq: Pick<InformeLiqNuevo, 'valores' | 'valoresFinancieros' | 'factura'>,
): { emision: number; impuestos: number } {
  const lineas = (liq.factura as { fiscal?: { impuestos?: { importe: number }[] } } | null)?.fiscal?.impuestos ?? [];
  const impuestos = redondear2(lineas.reduce((a, l) => a + l.importe, 0));
  if (esCero(impuestos)) {
    return { emision: normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).total, impuestos: 0 };
  }
  return { emision: redondear2(liq.valores.total), impuestos };
}

/** Mayor cronológico de la cuenta (F36/F37), orientado al `lado` de la cuenta
 *  (§10.5): el DEBE sube el saldo del lado y el HABER lo baja.
 *  - Liquidación emitida o facturada, o comprobante externo vigente: por su
 *    total, a la fecha de EMISIÓN (del comprobante, la suya); al debe si su
 *    sentido es el del lado, al haber si es el contrario (una nota de crédito
 *    en una cuenta a pagar). Las liquidaciones emitidas sin factura van
 *    marcadas. Una liquidación cuya factura trae impuestos va en dos
 *    renglones (B7b, partesDelTotalLiq): la base a la fecha de emisión y los
 *    impuestos a la fecha de la factura, así el renglón de emisión no se mueve
 *    al vincular ni al desvincular.
 *  - Cobro / pago / anticipo VIGENTE: por su total, a su fecha; al haber si
 *    su sentido es el del lado (un cobro en una cuenta que cobra) y al debe
 *    si es el contrario (una devolución, F7b).
 *  - Ajuste VIGENTE: no tiene sentido propio, toma el de los documentos que
 *    imputa (B5b): baja lo del lado de la cuenta (haber) y sube lo del
 *    contrario (debe; ajustar una nota de crédito en una cuenta a pagar sube
 *    lo que le debemos). El sentido de un comprobante externo sale de
 *    `comprobantes`, que son los de la cuenta; un InformeLiq siempre es del
 *    lado de su cuenta. Un cierre de saldo va al debe.
 *  - Borradores, revertidos, anulados y movimientos anulados no entran.
 *  Para las tres entidades del informe cada línea cae donde caía siempre.
 *  Saldo final = saldo total de la cuenta (resumirCuentaEntidad).
 *  `desde` / `hasta` ('YYYY-MM-DD' o null = sin límite): lo anterior a
 *  `desde` va al saldo anterior; lo posterior a `hasta` no se muestra. Mismo
 *  día: primero los documentos (0), después los impuestos de una factura (1)
 *  y al final los movimientos (2). Puro. */
export function armarMayor(
  informes: InformeConId[],
  movimientos: MovimientoConId[],
  desde: string | null,
  hasta: string | null,
  lado: LadoCuenta,
  comprobantes: ComprobanteExterno[],
): MayorCuenta {
  type Base = Omit<LineaMayor, 'saldo'> & { orden: number };
  const base: Base[] = [];
  /** Un documento sube el saldo del lado (debe) o lo baja (haber). */
  const columna = (sentido: SentidoFin, total: number) =>
    signoEnCuenta(sentido, lado) === 1 ? { debe: total, haber: 0 } : { debe: 0, haber: total };
  const sentidoComprobante = new Map(comprobantes.map(c => [c.idComprobante, c.sentido]));

  for (const liq of informes) {
    if (liq.estado !== 'emitido' && liq.estado !== 'facturado') continue;
    const fecha = liq.fechaEmision ?? liq.fechaCreacion;
    const { emision, impuestos } = partesDelTotalLiq(liq);
    const sinFacturar = liq.estado === 'emitido';
    const sentido = sentidoDeEntidadLiq(liq.tipo);
    base.push({
      fecha, orden: 0, tipo: 'liquidacion', concepto: null,
      referencia: liq.numeroInterno ?? liq.idInfLiq,
      detalle: `Liquidación ${textoPeriodoCorto(liq.periodo)}${sinFacturar ? ' (sin facturar)' : ''}`,
      ...columna(sentido, emision), informativa: false, sinFacturar,
      idInfLiq: liq.idInfLiq, idMovimiento: null, idComprobante: null,
    });
    // Los impuestos de la factura, en su fecha (B7b). `orden` 1: del lado de
    // los documentos —después de la emisión del mismo día, antes de los
    // movimientos (2)—, así un cobro del día de la factura queda después.
    if (impuestos !== 0 && liq.factura) {
      base.push({
        fecha: liq.factura.fecha, orden: 1, tipo: 'liquidacion', concepto: null,
        referencia: liq.numeroInterno ?? liq.idInfLiq,
        detalle: `Impuestos de la factura ${etiquetaComprobante(liq.factura)}`,
        ...columna(sentido, impuestos), informativa: false, sinFacturar: false,
        idInfLiq: liq.idInfLiq, idMovimiento: null, idComprobante: null,
      });
    }
  }

  for (const c of comprobantes) {
    if (c.estado !== 'vigente') continue;
    base.push({
      fecha: c.fecha, orden: 0, tipo: 'comprobante', concepto: null,
      referencia: numeroLegible(c) || ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante],
      detalle: `${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante]} · ${c.categoria} · ${c.periodo.slice(5, 7)}/${c.periodo.slice(0, 4)}`,
      ...columna(c.sentido, redondear2(c.valores.total)), informativa: false, sinFacturar: false,
      idInfLiq: null, idMovimiento: null, idComprobante: c.idComprobante,
    });
  }

  for (const m of movimientos) {
    if (m.estado !== 'vigente') continue;
    // F7b: un cierre de saldo (ajuste) o una devolución SUBEN el saldo — la
    // entidad deja de tener saldo a favor / anticipo —: van al debe. La
    // devolución lo hace por su sentido, contrario al del lado.
    const sobreSaldo = esSobreSaldo(m);
    // Lo que el movimiento baja del saldo del lado (negativo: lo sube).
    const neto = m.tipo !== 'ajuste'
      ? signoEnCuenta(sentidoDeMovimiento(m.tipo), lado) * redondear2(m.total)
      : sobreSaldo ? -redondear2(m.total) : netoDeAjuste(m, sentidoComprobante, lado);
    const origen = movimientoOrigenDe(m);
    const detalle = m.tipo === 'ajuste'
      ? `Ajuste${m.motivoAjuste ? ` (${ETIQUETA_MOTIVO_MAYOR[m.motivoAjuste] ?? m.motivoAjuste})` : ''}` +
        (sobreSaldo ? ` — cierra el saldo de ${origen}` : '')
      : sobreSaldo
        ? `Devolución — contra el saldo de ${origen}`
        : `${ETIQUETA_MOV[m.tipo] ?? m.tipo}${ETIQUETA_CONCEPTO_MAYOR[m.concepto] ?? ''}` +
          (m.sinImputar > 0 ? ` — sin imputar $ ${m.sinImputar.toFixed(2)}` : '');
    base.push({
      fecha: m.fecha, orden: 2, tipo: m.tipo, concepto: esDevolucion(m) ? 'devolucion' : m.concepto,
      referencia: m.numero, detalle,
      debe: neto < 0 ? -neto : 0, haber: neto > 0 ? neto : 0,
      informativa: false, sinFacturar: false,
      idInfLiq: null, idMovimiento: m.idMovimiento, idComprobante: null,
    });
  }

  base.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden || a.referencia.localeCompare(b.referencia));

  let saldo = 0;
  let saldoAnterior = 0;
  let totalDebe = 0;
  let totalHaber = 0;
  const lineas: LineaMayor[] = [];
  for (const { orden, ...l } of base) {
    saldo = redondear2(saldo + l.debe - l.haber);
    if (desde && l.fecha < desde) {
      saldoAnterior = saldo;
      continue;
    }
    if (hasta && l.fecha > hasta) continue;
    totalDebe = redondear2(totalDebe + l.debe);
    totalHaber = redondear2(totalHaber + l.haber);
    lineas.push({ ...l, saldo });
  }
  return {
    saldoAnterior,
    lineas,
    totalDebe,
    totalHaber,
    saldoFinal: redondear2(saldoAnterior + totalDebe - totalHaber),
  };
}

/** Lo que un ajuste baja del saldo del lado de la cuenta, imputación por
 *  imputación: la de un documento del lado baja (+), la de uno del sentido
 *  contrario sube (−). Un InformeLiq es siempre del lado de su cuenta; un
 *  comprobante externo que no esté entre los de la cuenta cuenta como del
 *  lado. Con todas del lado da el total del ajuste, como antes de B5b. */
function netoDeAjuste(m: MovimientoFin, sentidoComprobante: Map<string, SentidoFin>, lado: LadoCuenta): number {
  const signos = (m.imputaciones ?? []).map(i => (i.documento.tipo === 'comprobanteExterno'
    ? signoEnCuenta(sentidoComprobante.get(i.documento.id) ?? sentidoDeLado(lado), lado)
    : 1));
  if (signos.every(s => s === 1)) return redondear2(m.total);
  return redondear2((m.imputaciones ?? []).reduce((a, i, k) => a + signos[k] * i.importe, 0));
}

// ---------------------------------------------------------------------------
// Historia de un comprobante (F5b)
// ---------------------------------------------------------------------------

/** Un evento en la historia de un InformeLiq. `importe` negativo baja el
 *  saldo del comprobante; las informativas no lo mueven. */
export interface EventoComprobante {
  fecha: string;                    // 'YYYY-MM-DD'
  descripcion: string;
  importe: number;
  saldo: number;                    // saldo del comprobante después del evento
  informativa: boolean;
  anulada: boolean;                 // imputación de un movimiento anulado (revertida)
  idMovimiento: string | null;
}

/** Historia de un comprobante: emisión (+base), factura (+impuestos en su
 *  fecha, o informativa si no tiene: partesDelTotalLiq, B7b), cobros / pagos /
 *  imputaciones de saldo / ajustes (−), en orden de fecha; las imputaciones de movimientos ANULADOS se muestran
 *  tachadas sin mover el saldo; la reversión, informativa. El saldo final
 *  coincide con valoresFinancieros.saldo. `movimientos`: los de la entidad
 *  (se toman los que imputan a este informe). Puro. */
export function armarHistoriaComprobante(
  liq: InformeConId,
  movimientos: MovimientoConId[],
): EventoComprobante[] {
  type Base = Omit<EventoComprobante, 'saldo'> & { orden: number };
  const base: Base[] = [];
  const { emision, impuestos } = partesDelTotalLiq(liq);

  if (liq.fechaEmision) {
    base.push({
      fecha: liq.fechaEmision, orden: 0, descripcion: `Emisión ${liq.numeroInterno ?? ''} — total del servicio`,
      importe: emision, informativa: false, anulada: false, idMovimiento: null,
    });
  }
  if (liq.factura) {
    const f = liq.factura;
    const que = f.origen === 'sinComprobante'
      ? `Facturada sin comprobante — ${pesos(f.importe)}`
      : `Factura vinculada: ${etiquetaComprobante(f)} — ${pesos(f.importe)}`;
    base.push({
      fecha: f.fecha, orden: 1,
      descripcion: impuestos !== 0 ? `${que} — impuestos ${pesos(impuestos)}` : que,
      importe: impuestos, informativa: impuestos === 0, anulada: false, idMovimiento: null,
    });
  }
  for (const m of movimientos) {
    for (const i of m.imputaciones ?? []) {
      if (!mismoDocumento(i.documento, { tipo: 'informeLiq', id: liq.idInfLiq })) continue;
      const anulada = m.estado !== 'vigente';
      const que = m.tipo === 'ajuste'
        ? `Ajuste ${m.numero}${m.motivoAjuste ? ` (${ETIQUETA_MOTIVO_MAYOR[m.motivoAjuste] ?? m.motivoAjuste})` : ''}`
        : `${ETIQUETA_MOV[m.tipo] ?? m.tipo} ${m.numero}${i.origen === 'saldo' ? ' (imputación de saldo)' : ''}`;
      base.push({
        fecha: i.fecha, orden: 2,
        descripcion: anulada ? `${que} — anulado` : que,
        importe: -i.importe, informativa: anulada, anulada, idMovimiento: m.idMovimiento,
      });
    }
  }
  if (liq.reversion) {
    base.push({
      fecha: liq.reversion.fecha.slice(0, 10), orden: 3, descripcion: `Revertido — ${liq.reversion.motivo}`,
      importe: 0, informativa: true, anulada: false, idMovimiento: null,
    });
  }

  base.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden);
  let saldo = 0;
  return base.map(({ orden, ...e }) => {
    if (!e.informativa) saldo = redondear2(saldo + e.importe);
    return { ...e, saldo };
  });
}
