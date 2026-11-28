import {
  ALICUOTAS_IVA, ComprobanteExterno, EstadoFinancieroComprobante, NaturalezaComprobante, TipoComprobanteExterno,
  TipoImpuesto, ValoresComprobante,
} from 'src/app/interfaces/comprobante-externo';
import { SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { PeriodicidadProveedorExterno, ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import { FormatearValorPipe } from 'src/app/shared/pipes/formatear-valor.pipe';
import {
  TIPOS_COMPROBANTE_FISCALES, sumaDeValores, tieneImportesAplicados,
} from 'src/app/shared/utils/comprobante-externo.util';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { esFechaNegocio } from 'src/app/shared/utils/fecha.util';
import { importesIguales, redondear2 } from 'src/app/shared/utils/finanzas.util';

/** Utils PUROS de la pantalla de comprobantes externos (frente comprobantes y
 *  pagos a proveedores externos, B4b): los valores por defecto del
 *  formulario, qué campos pide cada tipo, el cuadre del total en vivo, los
 *  bloqueos por importes aplicados y el filtro del listado. Sin Angular ni
 *  Firestore: el componente sólo los aplica. Las reglas son las de B4a
 *  (comprobante-externo.util y el factory), expresadas para la UI; el
 *  factory las vuelve a validar al guardar. */

const formato = new FormatearValorPipe();
const pesos = (v: number) => formato.transform(v, '$');

// ---------------------------------------------------------------------------
// Identificación: qué pide cada tipo de comprobante
// ---------------------------------------------------------------------------

export interface ReglasIdentificacion {
  /** 'obligatoria' en factura y notas; 'prohibida' en sin comprobante. */
  letra: 'obligatoria' | 'opcional' | 'prohibida';
  /** Punto de venta y número obligatorios y sólo dígitos (factura y notas).
   *  Si no, los dos pueden ir vacíos, pero punto de venta sin número no. */
  numeroObligatorio: boolean;
}

export function reglasIdentificacion(tipo: TipoComprobanteExterno): ReglasIdentificacion {
  if (TIPOS_COMPROBANTE_FISCALES.includes(tipo)) return { letra: 'obligatoria', numeroObligatorio: true };
  if (tipo === 'sinComprobante') return { letra: 'prohibida', numeroObligatorio: false };
  return { letra: 'opcional', numeroObligatorio: false };
}

/** "A 00003-00010167", "VEP 123456", '' sin número. Lo usan el listado y el
 *  log del servicio. */
export function numeroLegible(c: Pick<ComprobanteExterno, 'letra' | 'puntoVenta' | 'numero'>): string {
  const numero = [c.puntoVenta, c.numero].filter(Boolean).join('-');
  return [c.letra, numero].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Líneas de impuesto: qué pide cada tipo
// ---------------------------------------------------------------------------

/** Cómo se carga la alícuota de una línea:
 *  - 'select': IVA, del juego legal (ALICUOTAS_IVA). No se tipea.
 *  - 'ninguna': ITC y CO2, impuestos internos en monto fijo.
 *  - 'opcional': el resto; una percepción puede venir sin alícuota impresa
 *    (la de IVA de Pan American). */
export type ModoAlicuota = 'select' | 'opcional' | 'ninguna';

export function modoAlicuota(tipo: TipoImpuesto): ModoAlicuota {
  if (tipo === 'iva') return 'select';
  if (tipo === 'itc' || tipo === 'co2') return 'ninguna';
  return 'opcional';
}

/** El detalle es la jurisdicción: lo llevan los impuestos provinciales o
 *  municipales, y 'otro' (para decir cuál es). IVA, percepción de IVA, ITC y
 *  CO2 son nacionales. */
export function llevaDetalle(tipo: TipoImpuesto): boolean {
  return tipo === 'percepcionIibb' || tipo === 'sellos' || tipo === 'tasaMunicipal' || tipo === 'otro';
}

// ---------------------------------------------------------------------------
// Valores por defecto
// ---------------------------------------------------------------------------

/** Mes de la fecha ('YYYY-MM'), o '' si la fecha no es válida. */
export function periodoDeFecha(fecha: string): string {
  return esFechaNegocio(fecha) ? fecha.slice(0, 7) : '';
}

/** El período se PROPONE desde la fecha, no se deduce: un transporte de
 *  noviembre facturado en diciembre. Al cambiar la fecha, el período sigue a
 *  la fecha sólo si todavía era el propuesto (vacío o el mes de la fecha
 *  anterior); si el usuario lo cambió a mano, se respeta. */
export function periodoPropuesto(fechaNueva: string, fechaAnterior: string, periodoActual: string): string {
  if (!periodoActual || periodoActual === periodoDeFecha(fechaAnterior)) return periodoDeFecha(fechaNueva) || periodoActual;
  return periodoActual;
}

/** El sentido que propone el formulario al cambiar el tipo (PE-14). Una nota
 *  de crédito es un comprobante de sentido OPUESTO AL HABITUAL (el habitual es
 *  egreso): cargada como egreso duplicaría la deuda en vez de netearla, en
 *  silencio. Entrar a nota de crédito propone ingreso; salir de nota de
 *  crédito a otro tipo vuelve al habitual (si no, ir y volver dejaría una
 *  factura como ingreso). Cualquier otro cambio de tipo no lo toca, y el
 *  usuario lo puede cambiar después: es una propuesta. La nota de débito no
 *  cambia nada: aumenta lo que se debe, igual que una factura. */
export function sentidoPropuesto(
  tipoNuevo: TipoComprobanteExterno,
  tipoAnterior: TipoComprobanteExterno,
  sentidoActual: SentidoFin,
): SentidoFin {
  const entra = tipoNuevo === 'notaCredito' && tipoAnterior !== 'notaCredito';
  const sale = tipoAnterior === 'notaCredito' && tipoNuevo !== 'notaCredito';
  if (entra) return 'ingreso';
  if (sale) return 'egreso';
  return sentidoActual;
}

/** Mensual → abono; eventual → eventual (PE-10). */
export function naturalezaPorPeriodicidad(periodicidad: PeriodicidadProveedorExterno): NaturalezaComprobante {
  return periodicidad === 'mensual' ? 'abono' : 'eventual';
}

export interface DefaultsEntidad {
  razonSocial: string;
  cuit: string;               // como se tipea (xx-xxxxxxxx-x), '' sin CUIT
  idCategoria: string;
  naturaleza: NaturalezaComprobante;
}

/** Lo que se precarga al elegir el proveedor externo. Razón social y CUIT
 *  quedan editables (PE-11: son los del comprobante). La categoría por
 *  defecto sólo si se puede elegir (activa): si no, queda vacía y el usuario
 *  elige otra. */
export function defaultsDeEntidad(
  p: Pick<ProveedorExterno, 'razonSocial' | 'cuit' | 'idCategoria' | 'periodicidad'>,
  idsCategoriasElegibles: readonly string[],
): DefaultsEntidad {
  return {
    razonSocial: p.razonSocial,
    cuit: formatearCuit(p.cuit),
    idCategoria: idsCategoriasElegibles.includes(p.idCategoria) ? p.idCategoria : '',
    naturaleza: naturalezaPorPeriodicidad(p.periodicidad),
  };
}

// ---------------------------------------------------------------------------
// El bloque fiscal: valores del formulario y cuadre en vivo
// ---------------------------------------------------------------------------

/** Una línea tal como la tiene el formulario (los inputs vacíos dan null). */
export interface LineaImpuestoForm {
  tipo: TipoImpuesto;
  detalle: string | null;
  alicuota: number | string | null;
  importe: number | null;
}

export interface ValoresForm {
  neto: number | null;
  impuestos: LineaImpuestoForm[];
  total: number | null;
}

/** Los valores para el factory. **El total es el TIPEADO, nunca la suma**:
 *  es toda la razón de ser del invariante. Si la app lo calculara, una línea
 *  mal tipeada produciría en silencio un total que no coincide con el papel;
 *  así, el usuario carga lo que dice la factura y la app confirma. Lo que el
 *  tipo de impuesto no lleva (detalle, alícuota) se descarta. */
export function valoresDelFormulario(v: ValoresForm): ValoresComprobante {
  return {
    neto: Number(v.neto) || 0,
    impuestos: (v.impuestos ?? []).map(l => ({
      tipo: l.tipo,
      detalle: llevaDetalle(l.tipo) ? (l.detalle ?? '').trim() : '',
      alicuota: modoAlicuota(l.tipo) === 'ninguna' || l.alicuota === null || l.alicuota === '' || l.alicuota === undefined
        ? null
        : Number(l.alicuota),
      importe: Number(l.importe) || 0,
    })),
    total: Number(v.total) || 0,
  };
}

export interface CuadreTotales {
  /** neto + Σ impuestos, a centavos. */
  suma: number;
  /** total tipeado − suma, a centavos: > 0 falta cargar, < 0 sobra. */
  diferencia: number;
  /** Con la tolerancia del invariante (importesIguales), no con ===. */
  cierra: boolean;
  /** Para el usuario, null si cierra: dice cuánto falta o cuánto sobra, para
   *  que encuentre el renglón equivocado. */
  mensaje: string | null;
}

/** El cuadre que la pantalla muestra en vivo al lado del total. Misma
 *  comparación que `rechazoTotales` (el que valida al guardar). */
export function cuadreTotales(v: ValoresComprobante): CuadreTotales {
  const sumaExacta = sumaDeValores(v);
  const suma = redondear2(sumaExacta);
  if (importesIguales(sumaExacta, v.total)) return { suma, diferencia: 0, cierra: true, mensaje: null };
  const diferencia = redondear2(v.total - sumaExacta);
  const mensaje = diferencia > 0
    ? `Faltan ${pesos(diferencia)}: neto más impuestos da ${pesos(suma)} y el total de la factura es ` +
      `${pesos(v.total)}. Falta cargar un importe, o hay uno de menos.`
    : `Sobran ${pesos(-diferencia)}: neto más impuestos da ${pesos(suma)} y supera el total de la factura ` +
      `(${pesos(v.total)}). Hay un importe de más, o repetido.`;
  return { suma, diferencia, cierra: false, mensaje };
}

/** Aviso (NO bloqueo) cuando la alícuota de IVA elegida no es la que implica
 *  la aritmética. Pan American no imprime la alícuota: el usuario la deduce, y
 *  si elige otra el invariante pasa igual (suma el importe). Quedaría un
 *  desglose de IVA equivocado con totales correctos, y ese desglose es lo que
 *  usa el contador.
 *
 *  Acotado para no dar falsos positivos:
 *  - sólo con EXACTAMENTE una línea de IVA (con varias, la base de cada una no
 *    es el neto: no hay nada que deducir) y neto > 0;
 *  - compara el cociente importe / neto contra cada alícuota del juego legal
 *    con `importesIguales` (medio punto: el juego legal está separado por 2,5
 *    puntos como mínimo, así que a lo sumo una calza). Se compara el
 *    cociente y no el importe porque los proveedores calculan el IVA renglón
 *    por renglón: el de YPF queda a 0,0085 de neto × 21 %, fuera de la
 *    tolerancia de un importe, y no se reconocería;
 *  - si no calza ninguna (parte exenta, base distinta del neto), no avisa;
 *  - si no hay alícuota elegida, tampoco (lo marca el validador del select).
 *  null si no hay nada que avisar. */
export function avisoAlicuotaIva(v: ValoresComprobante): string | null {
  const ivas = v.impuestos.filter(l => l.tipo === 'iva');
  if (ivas.length !== 1 || !(v.neto > 0)) return null;
  const [iva] = ivas;
  if (iva.alicuota === null) return null;
  const cociente = iva.importe / v.neto;
  const implicada = ALICUOTAS_IVA.find(a => importesIguales(cociente, a / 100));
  if (implicada === undefined || implicada === iva.alicuota) return null;
  const pct = (a: number) => `${String(a).replace('.', ',')} %`;
  return `El IVA de ${pesos(iva.importe)} sobre un neto de ${pesos(v.neto)} da ${pct(implicada)}, ` +
    `no ${pct(iva.alicuota)}: revisá la alícuota. El total cierra igual, pero el desglose de IVA queda mal ` +
    `(es el que usa el contador).`;
}

// ---------------------------------------------------------------------------
// Edición con importes aplicados
// ---------------------------------------------------------------------------

/** Controles del formulario que bloquean las guardas de B4a cuando el
 *  comprobante tiene pagos o ajustes aplicados: los valores, la entidad y el
 *  sentido. La razón social y el CUIT del comprobante no (son texto de la
 *  factura, no la cuenta). */
export const CONTROLES_BLOQUEADOS_POR_IMPORTES = ['idEntidad', 'sentido', 'neto', 'impuestos', 'total'] as const;

export const MOTIVO_BLOQUEO_POR_IMPORTES =
  'Tiene pagos o ajustes aplicados: los importes, el proveedor externo y el sentido no se pueden cambiar. ' +
  'Para corregirlos, anulá primero esos movimientos.';

/** Los controles a deshabilitar al editar `c` (vacío si no tiene importes
 *  aplicados). La UI los muestra deshabilitados con el motivo, en vez de
 *  dejar que la edición falle al guardar. */
export function controlesBloqueados(
  c: Pick<ComprobanteExterno, 'valoresFinancieros'> | null,
): readonly (typeof CONTROLES_BLOQUEADOS_POR_IMPORTES)[number][] {
  return c && tieneImportesAplicados(c.valoresFinancieros) ? CONTROLES_BLOQUEADOS_POR_IMPORTES : [];
}

// ---------------------------------------------------------------------------
// Listado
// ---------------------------------------------------------------------------

export const ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE: Readonly<Record<EstadoFinancieroComprobante, string>> = {
  pendiente: 'Pendiente',
  parcial: 'Parcial',
  pagado: 'Pagado',
  incobrable: 'Incobrable',
};

export interface FiltrosComprobantesExternos {
  desde: string;              // 'YYYY-MM', período (la consulta)
  hasta: string;              // 'YYYY-MM'
  idCategoria: string;        // '' = todas (en memoria)
  idEntidad: string;          // '' = todos (en memoria)
  verAnulados: boolean;       // apagado por defecto
}

/** Rango inicial de períodos: de dos meses atrás al mes de `hoy` (como el
 *  de Movimientos, en meses). */
export function rangoInicialPeriodos(hoy: string): { desde: string; hasta: string } {
  const [a, m] = hoy.split('-').map(Number);
  const meses = a * 12 + (m - 1) - 2;
  const desde = `${Math.floor(meses / 12)}-${String((meses % 12) + 1).padStart(2, '0')}`;
  return { desde, hasta: hoy.slice(0, 7) };
}

/** Mensaje de error del rango, o null si es válido. */
export function validarRangoPeriodos(desde: string, hasta: string): string | null {
  const periodo = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!periodo.test(desde ?? '') || !periodo.test(hasta ?? '')) return 'Elegí los dos meses del rango.';
  if (desde > hasta) return 'El mes "desde" es posterior al mes "hasta".';
  return null;
}

/** Categoría, proveedor y anulados, en memoria (el período ya lo filtró la
 *  consulta). */
export function filtrarComprobantes<T extends Pick<ComprobanteExterno, 'idCategoria' | 'entidad' | 'estado'>>(
  lista: readonly T[],
  f: Pick<FiltrosComprobantesExternos, 'idCategoria' | 'idEntidad' | 'verAnulados'>,
): T[] {
  return lista.filter(c =>
    (f.verAnulados || c.estado !== 'anulado')
    && (!f.idCategoria || c.idCategoria === f.idCategoria)
    && (!f.idEntidad || c.entidad.id === f.idEntidad));
}
