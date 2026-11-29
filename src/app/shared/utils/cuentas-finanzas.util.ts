import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { MovimientoFin, SentidoFin, TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { diasEntreONulo } from 'src/app/shared/utils/fecha.util';
import {
  TRAMOS_ANTIGUEDAD, TramoAntiguedad, esCero, normalizarValoresFinancieros, redondear2, sentidoDeEntidadLiq,
  sentidoHabitual, tramoAntiguedad,
} from 'src/app/shared/utils/finanzas.util';
import { sentidoDeMovimiento } from 'src/app/shared/utils/movimiento-fin.util';

/** Cuentas por entidad del Frente Finanzas — cuenta corriente CALCULADA al
 *  consultar (no hay agregado persistido, decisión F2 del diseño). PURO:
 *  recibe los documentos abiertos y devuelve una fila por entidad.
 *  Diseño: claude/diseno-finanzas.md §4.3, §4.5. */

/** A cobrar: lo que nos deben (sentido 'ingreso'). A pagar: lo que les
 *  debemos (sentido 'egreso'). Es el lado de la CUENTA, de presentación
 *  (ladoDeCuenta); los umbrales de antigüedad no salen de acá sino del
 *  sentido de cada documento (umbralesDeDocumento). */
export type LadoCuenta = 'cobrar' | 'pagar';

/** Antigüedad a partir de la cual el saldo se muestra como "+60 días". Sin
 *  plazo de pago por entidad todavía (F12): se cuenta desde la fecha de la
 *  factura. */
export const DIAS_ALERTA_ANTIGUEDAD = 60;

export interface CuentaEntidadFin {
  /** `${tipo}_${idEntidad}` — clave única (sin colisiones entre tipos). */
  clave: string;
  tipo: TipoContraparteFin;
  idEntidad: string;
  nombre: string;
  cuit: number;
  /** De presentación: ladoDeCuenta. */
  lado: LadoCuenta;
  /** Σ saldo de los InformeLiq facturados y de los comprobantes externos
   *  vigentes con saldo. Un documento del sentido contrario al lado (una nota
   *  de crédito) resta, acá y en tramos, saldoMas60 y saldoVencido. */
  saldoFacturado: number;
  cantidadFacturados: number;
  /** Parte de saldoFacturado con factura de más de DIAS_ALERTA_ANTIGUEDAD días. */
  saldoMas60: number;
  /** saldoFacturado repartido por antigüedad de la factura (F6a). */
  tramos: Record<TramoAntiguedad, number>;
  /** Días desde la factura abierta más antigua del lado de la cuenta (null si
   *  no hay facturados abiertos de ese lado). */
  diasMasAntiguo: number | null;
  /** Días promedio de las facturas abiertas del lado de la cuenta, ponderados
   *  por saldo (F47): Σ saldo × días / Σ saldo, redondeado. null si no hay
   *  facturados abiertos de ese lado con fecha válida. */
  diasPromedio: number | null;
  /** Saldo con factura de más de los días de atención del sentido de CADA
   *  documento (umbralesDeDocumento; cobrar: +60, pagar: +15) — lo "vencido"
   *  (F6b). Los del sentido contrario al lado restan. */
  saldoVencido: number;
  /** Facturas abiertas del lado de la cuenta con más de
   *  UMBRALES_ANTIGUEDAD[lado].critico días (cobrar: +90, pagar: +30) — se
   *  marcan aunque el promedio sea bajo (F47). */
  cantidadCriticas: number;
  /** Σ saldo de los InformeLiq emitidos sin factura (todavía no se cobran/pagan). */
  sinFacturar: number;
  cantidadSinFacturar: number;
  /** Σ sinImputar de los movimientos vigentes: saldo a favor del cliente /
   *  anticipos entregados al chofer o proveedor. */
  saldoAFavor: number;
  /** saldoFacturado − saldoAFavor. */
  neto: number;
}

export interface TotalesCuentas {
  cantidad: number;
  saldoFacturado: number;
  saldoMas60: number;
  saldoVencido: number;
  tramos: Record<TramoAntiguedad, number>;
  sinFacturar: number;
  saldoAFavor: number;
  neto: number;
}

/** Los cuatro tramos en 0 (objeto nuevo en cada llamada). */
export function tramosEnCero(): Record<TramoAntiguedad, number> {
  return { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
}

/** El lado sale del sentido, no del tipo de contraparte (PE-4). */
export function ladoDe(sentido: SentidoFin): LadoCuenta {
  return sentido === 'ingreso' ? 'cobrar' : 'pagar';
}

/** La inversa: el sentido de la plata de una cuenta de ese lado. */
export function sentidoDeLado(lado: LadoCuenta): SentidoFin {
  return lado === 'cobrar' ? 'ingreso' : 'egreso';
}

/** Lo que una cuenta necesita de un documento con deuda, venga de
 *  `informesLiq` o de `comprobantesExternos` (PE-13). Una cuenta tiene
 *  documentos de UNA sola colección (§10.5): un proveedor externo no se
 *  liquida y un comprobante externo sólo admite proveedores externos. */
export interface DocumentoConSaldo {
  tipo: TipoContraparteFin;
  idEntidad: string;
  nombre: string;
  cuit: number;
  sentido: SentidoFin;
  /** false: liquidación emitida todavía sin factura (sólo informes). */
  facturado: boolean;
  /** El saldo del documento, siempre ≥ 0: el signo lo pone su sentido
   *  respecto del lado de la cuenta (signoEnCuenta). */
  saldo: number;
  /** Desde cuándo envejece ('YYYY-MM-DD'). */
  fechaAntiguedad: string;
}

/** Un InformeLiq abierto como documento de la cuenta: emitido, o facturado
 *  con saldo. null si no cuenta (otro estado, o saldo 0). */
export function documentoDeInforme(liq: InformeLiqNuevo): DocumentoConSaldo | null {
  if (liq.estado !== 'facturado' && liq.estado !== 'emitido') return null;
  const saldo = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).saldo;
  if (esCero(saldo)) return null;
  return {
    tipo: liq.tipo, idEntidad: liq.entidad.id, nombre: nombreEntidadRef(liq.entidad), cuit: liq.entidad.cuit,
    sentido: sentidoDeEntidadLiq(liq.tipo), facturado: liq.estado === 'facturado', saldo,
    fechaAntiguedad: fechaBaseAntiguedad(liq),
  };
}

/** Un comprobante externo abierto como documento de la cuenta: vigente y con
 *  saldo. Es la factura (no hay "emitido sin facturar") y envejece desde su
 *  fecha. null si está anulado o saldado. */
export function documentoDeComprobante(c: ComprobanteExterno): DocumentoConSaldo | null {
  if (c.estado !== 'vigente') return null;
  const saldo = redondear2(c.valoresFinancieros?.saldo ?? 0);
  if (esCero(saldo)) return null;
  return {
    tipo: 'proveedorExterno', idEntidad: c.entidad.id, nombre: c.entidad.nombreComercial, cuit: c.entidad.cuit ?? 0,
    sentido: c.sentido, facturado: true, saldo, fechaAntiguedad: c.fecha,
  };
}

/** EL LADO DE LA CUENTA (§10.5). Es de presentación: en qué sección aparece
 *  la cuenta, qué dice su saldo ("nos debe" / "le debemos") y cómo se orienta
 *  su Mayor. Sale de la suma con signo de los DOCUMENTOS abiertos (ingreso
 *  suma, egreso resta), SIN el saldo a favor: un saldo a favor es una
 *  posición transitoria, no la naturaleza de la cuenta. Por eso un cliente
 *  con sólo un anticipo, o con más a favor que deuda, sigue del lado que
 *  cobra. Si los documentos suman cero o no hay, desempata el sentido de los
 *  movimientos con saldo; si tampoco hay, el sentido habitual de la
 *  contraparte (sentidoHabitual). Para las tres entidades del informe da
 *  siempre su lado de siempre: todos sus documentos tienen el mismo sentido. */
export function ladoDeCuenta(
  tipo: TipoContraparteFin,
  documentos: DocumentoConSaldo[],
  movimientos: Pick<MovimientoFin, 'tipo' | 'sinImputar'>[],
): LadoCuenta {
  const conSigno = (sentido: SentidoFin, importe: number) => (sentido === 'ingreso' ? importe : -importe);
  const porDocumentos = redondear2(documentos.reduce((a, d) => a + conSigno(d.sentido, d.saldo), 0));
  if (!esCero(porDocumentos)) return porDocumentos > 0 ? 'cobrar' : 'pagar';
  const porMovimientos = redondear2(movimientos.reduce(
    (a, m) => (m.tipo === 'ajuste' ? a : a + conSigno(sentidoDeMovimiento(m.tipo), m.sinImputar ?? 0)), 0,
  ));
  if (!esCero(porMovimientos)) return porMovimientos > 0 ? 'cobrar' : 'pagar';
  return ladoDe(sentidoHabitual(tipo));
}

/** +1 si el documento o el movimiento es del lado de la cuenta; −1 si es del
 *  sentido contrario (una nota de crédito en una cuenta a pagar), que resta:
 *  es netear. */
export function signoEnCuenta(sentido: SentidoFin, lado: LadoCuenta): 1 | -1 {
  return ladoDe(sentido) === lado ? 1 : -1;
}

/** LOS UMBRALES DE UN DOCUMENTO (§10.5): van por SU sentido, no por el lado
 *  de la cuenta. Un egreso envejece con los de "pagar" y un ingreso con los
 *  de "cobrar", aunque estén en la misma cuenta: si los decidiera el lado,
 *  una nota de crédito que da vuelta la suma re-clasificaría de golpe la
 *  antigüedad de todos los documentos del proveedor. */
export function umbralesDeDocumento(sentido: SentidoFin): { atencion: number; critico: number } {
  return UMBRALES_ANTIGUEDAD[ladoDe(sentido)];
}

/** Fecha desde la que se cuenta la antigüedad de un InformeLiq: la de la
 *  factura; si no tiene (emitido), la de emisión; en último caso la de
 *  creación. Todas 'YYYY-MM-DD'. */
export function fechaBaseAntiguedad(liq: InformeLiqNuevo): string {
  return liq.factura?.fecha ?? liq.fechaEmision ?? liq.fechaCreacion;
}

/** Arma una fila por entidad a partir de:
 *  - `informes`: InformeLiq 'emitido' (→ sinFacturar) y 'facturado' con
 *    saldo (→ saldoFacturado). Los de otros estados o con saldo 0 se
 *    ignoran.
 *  - `comprobantes`: comprobantes externos vigentes con saldo (→
 *    saldoFacturado); los anulados o saldados se ignoran (B6).
 *  - `movimientos`: movimientos con sinImputar > 0 (los anulados se
 *    ignoran) → saldoAFavor.
 *  El lado de cada cuenta, ladoDeCuenta. Un documento del sentido contrario al
 *  lado (una nota de crédito) resta en facturado, en su tramo, en +60 días y
 *  en el vencido, con los umbrales de su propio sentido. "Más antigua", el
 *  promedio ponderado y las críticas cuentan SÓLO los documentos del lado de
 *  la cuenta: un crédito a favor no es deuda que envejece, así que hay un solo
 *  juego de umbrales en juego (marcaCriticas no cambia). Orden: por nombre. */
export function armarCuentas(
  informes: InformeLiqNuevo[],
  movimientos: MovimientoFin[],
  hoy: string,
  comprobantes: ComprobanteExterno[],
): CuentaEntidadFin[] {
  interface Grupo {
    tipo: TipoContraparteFin; id: string; nombre: string; cuit: number;
    documentos: DocumentoConSaldo[]; movimientos: MovimientoFin[];
  }
  const grupos = new Map<string, Grupo>();
  const grupoDe = (tipo: TipoContraparteFin, id: string, nombre: string, cuit: number): Grupo => {
    const clave = `${tipo}_${id}`;
    let g = grupos.get(clave);
    if (!g) {
      g = { tipo, id, nombre, cuit, documentos: [], movimientos: [] };
      grupos.set(clave, g);
    }
    return g;
  };

  const documentos = [
    ...informes.map(documentoDeInforme),
    ...comprobantes.map(documentoDeComprobante),
  ].filter((d): d is DocumentoConSaldo => d !== null);
  for (const d of documentos) grupoDe(d.tipo, d.idEntidad, d.nombre, d.cuit).documentos.push(d);
  for (const mov of movimientos) {
    if (mov.estado !== 'vigente' || esCero(mov.sinImputar)) continue;
    grupoDe(mov.entidad.tipo, mov.entidad.id, mov.entidad.razonSocial, mov.entidad.cuit).movimientos.push(mov);
  }

  const cuentas = [...grupos.values()].map(g => cuentaDeGrupo(g, hoy));
  return cuentas.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Una cuenta a partir de sus documentos abiertos y sus movimientos con saldo
 *  (ver armarCuentas). */
function cuentaDeGrupo(
  g: { tipo: TipoContraparteFin; id: string; nombre: string; cuit: number; documentos: DocumentoConSaldo[]; movimientos: MovimientoFin[] },
  hoy: string,
): CuentaEntidadFin {
  const lado = ladoDeCuenta(g.tipo, g.documentos, g.movimientos);
  const c: CuentaEntidadFin = {
    clave: `${g.tipo}_${g.id}`, tipo: g.tipo, idEntidad: g.id, nombre: g.nombre, cuit: g.cuit, lado,
    saldoFacturado: 0, cantidadFacturados: 0, saldoMas60: 0, tramos: tramosEnCero(), diasMasAntiguo: null,
    diasPromedio: null, saldoVencido: 0, cantidadCriticas: 0,
    sinFacturar: 0, cantidadSinFacturar: 0, saldoAFavor: 0, neto: 0,
  };
  /** Promedio ponderado por saldo: Σ saldo × días y Σ saldo. */
  let suma = 0;
  let base = 0;

  for (const d of g.documentos) {
    const signo = signoEnCuenta(d.sentido, lado);
    const importe = signo * d.saldo;
    if (!d.facturado) {
      c.sinFacturar = redondear2(c.sinFacturar + importe);
      c.cantidadSinFacturar++;
      continue;
    }
    c.saldoFacturado = redondear2(c.saldoFacturado + importe);
    c.cantidadFacturados++;
    const dias = diasEntreONulo(d.fechaAntiguedad, hoy);
    const tramo = tramoAntiguedad(dias ?? 0);   // fecha rota → 0-30 (como resumirCuentaEntidad)
    c.tramos[tramo] = redondear2(c.tramos[tramo] + importe);
    if (dias === null) continue;
    if (dias > DIAS_ALERTA_ANTIGUEDAD) c.saldoMas60 = redondear2(c.saldoMas60 + importe);
    const u = umbralesDeDocumento(d.sentido);
    if (dias > u.atencion) c.saldoVencido = redondear2(c.saldoVencido + importe);
    if (signo === 1) {
      c.diasMasAntiguo = c.diasMasAntiguo === null ? dias : Math.max(c.diasMasAntiguo, dias);
      if (dias > u.critico) c.cantidadCriticas++;
      suma += d.saldo * Math.max(dias, 0);
      base += d.saldo;
    }
  }

  for (const m of g.movimientos) {
    // Un ajuste nunca tiene saldo sin imputar; si lo tuviera, cuenta como antes.
    const signo = m.tipo === 'ajuste' ? 1 : signoEnCuenta(sentidoDeMovimiento(m.tipo), lado);
    c.saldoAFavor = redondear2(c.saldoAFavor + signo * m.sinImputar);
  }

  c.neto = redondear2(c.saldoFacturado - c.saldoAFavor);
  c.diasPromedio = base > 0 ? Math.round(suma / base) : null;
  return c;
}

export function totalizarCuentas(cuentas: CuentaEntidadFin[]): TotalesCuentas {
  const t: TotalesCuentas = {
    cantidad: cuentas.length, saldoFacturado: 0, saldoMas60: 0, saldoVencido: 0, tramos: tramosEnCero(),
    sinFacturar: 0, saldoAFavor: 0, neto: 0,
  };
  for (const c of cuentas) {
    t.saldoFacturado += c.saldoFacturado;
    t.saldoMas60 += c.saldoMas60;
    t.saldoVencido += c.saldoVencido;
    for (const tr of TRAMOS_ANTIGUEDAD) t.tramos[tr] += c.tramos[tr];
    t.sinFacturar += c.sinFacturar;
    t.saldoAFavor += c.saldoAFavor;
    t.neto += c.neto;
  }
  return {
    cantidad: t.cantidad,
    saldoFacturado: redondear2(t.saldoFacturado),
    saldoMas60: redondear2(t.saldoMas60),
    saldoVencido: redondear2(t.saldoVencido),
    tramos: {
      '0-30': redondear2(t.tramos['0-30']),
      '31-60': redondear2(t.tramos['31-60']),
      '61-90': redondear2(t.tramos['61-90']),
      '90+': redondear2(t.tramos['90+']),
    },
    sinFacturar: redondear2(t.sinFacturar),
    saldoAFavor: redondear2(t.saldoAFavor),
    neto: redondear2(t.neto),
  };
}

// ---------------------------------------------------------------------------
// Antigüedad (F6a)
// ---------------------------------------------------------------------------

/** Estado de una cuenta (F43, F47). Reemplaza el "score de riesgo" del
 *  módulo viejo. Ver estadoCuenta. */
export type EstadoAntiguedad = 'al-dia' | 'atencion' | 'critico';

/** Umbrales en días por lado (F43): hasta `atencion` está al día; hasta
 *  `critico`, atención; más, crítico (a cobrar) / atrasado (a pagar).
 *  Clientes pagan a 30–60 días; choferes y proveedores se pagan a pocos días
 *  de recibir su factura. */
export const UMBRALES_ANTIGUEDAD: Readonly<Record<LadoCuenta, { atencion: number; critico: number }>> = {
  cobrar: { atencion: 60, critico: 90 },
  pagar: { atencion: 15, critico: 30 },
};

/** Estado para una cantidad de días según los umbrales del lado. null si
 *  no hay días (cuenta sin facturas abiertas). */
export function estadoAntiguedad(dias: number | null, lado: LadoCuenta): EstadoAntiguedad | null {
  if (dias === null) return null;
  const u = UMBRALES_ANTIGUEDAD[lado];
  if (dias <= u.atencion) return 'al-dia';
  if (dias <= u.critico) return 'atencion';
  return 'critico';
}

export const ESTADOS_ANTIGUEDAD: readonly EstadoAntiguedad[] = ['al-dia', 'atencion', 'critico'];

/** Texto del estado: el último cambia por lado (crítico para lo que nos
 *  deben, atrasado para lo que debemos). */
export function etiquetaEstadoAntiguedad(estado: EstadoAntiguedad, lado: LadoCuenta): string {
  if (estado === 'al-dia') return 'Al día';
  if (estado === 'atencion') return 'Atención';
  return lado === 'cobrar' ? 'Crítico' : 'Atrasado';
}

/** Clase de texto Bootstrap para el estado. */
export const CLASE_ESTADO_ANTIGUEDAD: Readonly<Record<EstadoAntiguedad, string>> = {
  'al-dia': 'text-success fw-semibold',
  atencion: 'text-warning-emphasis fw-semibold',
  critico: 'text-danger fw-bold',
};

/** Rango legible de un estado para un lado: "≤ 60 días", "61–90 días",
 *  "+90 días". */
export function rangoEstadoAntiguedad(estado: EstadoAntiguedad, lado: LadoCuenta): string {
  const u = UMBRALES_ANTIGUEDAD[lado];
  if (estado === 'al-dia') return `≤ ${u.atencion} días`;
  if (estado === 'atencion') return `${u.atencion + 1}–${u.critico} días`;
  return `+${u.critico} días`;
}

/** Porcentaje de cada tramo sobre el total facturado (0 si el total es 0).
 *  Para la barra y las tarjetas; no se redondea a 100. */
export function porcentajesTramos(tramos: Record<TramoAntiguedad, number>): Record<TramoAntiguedad, number> {
  const total = TRAMOS_ANTIGUEDAD.reduce((a, t) => a + tramos[t], 0);
  const r = tramosEnCero();
  if (esCero(total)) return r;
  for (const t of TRAMOS_ANTIGUEDAD) r[t] = Math.round((tramos[t] / total) * 1000) / 10;
  return r;
}

/** Estado de la cuenta (F47): por los días PROMEDIO ponderados por saldo
 *  (cuánto de la deuda está atrasada, no solo la factura más vieja). Si
 *  alguna factura supera el umbral crítico, sube como mínimo a 'atencion'
 *  (una factura trabada no queda oculta en el promedio). null si no hay
 *  facturas abiertas con fecha válida. */
export function estadoCuenta(c: CuentaEntidadFin): EstadoAntiguedad | null {
  const e = estadoAntiguedad(c.diasPromedio, c.lado);
  if (e === 'al-dia' && c.cantidadCriticas > 0) return 'atencion';
  return e;
}

/** Peso del estado para ordenar (crítico primero en orden descendente). */
export const PESO_ESTADO_ANTIGUEDAD: Readonly<Record<EstadoAntiguedad, number>> = {
  'al-dia': 1, atencion: 2, critico: 3,
};

/** "2 fact. +90" / "1 fact. +30" — marca de facturas críticas ('' si no hay). */
export function marcaCriticas(c: CuentaEntidadFin): string {
  return c.cantidadCriticas > 0 ? `${c.cantidadCriticas} fact. +${UMBRALES_ANTIGUEDAD[c.lado].critico}` : '';
}

/** Cantidad de cuentas por estado (las sin facturas abiertas no cuentan). */
export function contarPorEstado(cuentas: CuentaEntidadFin[]): Record<EstadoAntiguedad, number> {
  const r: Record<EstadoAntiguedad, number> = { 'al-dia': 0, atencion: 0, critico: 0 };
  for (const c of cuentas) {
    const e = estadoCuenta(c);
    if (e) r[e]++;
  }
  return r;
}

/** Top N por saldo vencido (> 0) del lado, de mayor a menor; a igual
 *  vencido, más días promedio primero (Resumen, F6b). */
export function topVencidos(cuentas: CuentaEntidadFin[], lado: LadoCuenta, n = 5): CuentaEntidadFin[] {
  return cuentas
    .filter(c => c.lado === lado && c.saldoVencido > 0)
    .sort((a, b) => b.saldoVencido - a.saldoVencido || (b.diasPromedio ?? 0) - (a.diasPromedio ?? 0))
    .slice(0, n);
}
