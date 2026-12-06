import {
  ComprobanteExterno, EstadoFinancieroComprobante, NaturalezaComprobante, TipoComprobanteExterno,
} from 'src/app/interfaces/comprobante-externo';
import { SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { PeriodicidadProveedorExterno, ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import {
  TIPOS_COMPROBANTE_FISCALES, tieneImportesAplicados,
} from 'src/app/shared/utils/comprobante-externo.util';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { esFechaNegocio } from 'src/app/shared/utils/fecha.util';

/** Utils PUROS de la pantalla de comprobantes externos (frente comprobantes y
 *  pagos a proveedores externos, B4b): los valores por defecto del
 *  formulario, qué campos pide cada tipo, los bloqueos por importes
 *  aplicados y el filtro del listado (el cuadre del total en vivo y las
 *  líneas de impuesto viven en valores-fiscales.util). Sin Angular ni
 *  Firestore: el componente sólo los aplica. Las reglas son las de B4a
 *  (comprobante-externo.util y el factory), expresadas para la UI; el
 *  factory las vuelve a validar al guardar. */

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
