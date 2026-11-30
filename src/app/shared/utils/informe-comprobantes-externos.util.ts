import { ComprobanteExterno, NaturalezaComprobante, TipoComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { redondear2 } from 'src/app/shared/utils/finanzas.util';

/** Informe de comprobantes externos por categoría y período (frente
 *  comprobantes y pagos a proveedores externos, B7; spec §1.1, §5.2, §9.1,
 *  §9.4, PE-10, PE-15). Utils PUROS: el componente sólo los aplica.
 *
 *  - **En memoria**, sobre los comprobantes del rango consultado (§9.1). El
 *    agregado con `fusionar` + `increment` al estilo `resumenesOp` queda como
 *    salida si el volumen lo justifica.
 *  - **Eje temporal: `periodo`** (el mes del servicio), no `fecha` (la de la
 *    factura) ni la del pago: un transporte de noviembre facturado en
 *    diciembre es gasto de noviembre.
 *  - **Devengado, no caja:** entran todos los VIGENTES del rango, pagados o
 *    no; los anulados no entran. La mirada de caja es el flujo del mes.
 *  - **Total y neto**, dos hechos. No hay "costo real": qué impuestos son
 *    recuperables lo define el contador (§9.4).
 *  - **Egresos e ingresos en tablas separadas**, nunca sumados con signo: un
 *    reintegro (o una nota de crédito) y un gasto no se cancelan en un informe
 *    de gastos por categoría. */

export type FiltroRespaldoFiscal = 'todos' | 'conRespaldo' | 'sinRespaldo';
export type FiltroNaturaleza = 'todas' | NaturalezaComprobante;

export interface FiltrosInformeComprobantes {
  desde: string;                  // 'YYYY-MM', período (la consulta)
  hasta: string;                  // 'YYYY-MM'
  respaldo: FiltroRespaldoFiscal;
  naturaleza: FiltroNaturaleza;
  idEntidad: string;              // '' = todos
  idVehiculo: string;             // '' = todos
}

/** Sin respaldo fiscal: el comprobante que se carga "para tener el registro"
 *  (§5.2, que lo modela con 'sinComprobante'). El resto —factura, notas,
 *  recibo, boleta (impuestos con boleta o VEP), otro— es el conjunto del
 *  contador. Un solo lugar a tocar si el criterio cambia. */
export const TIPOS_SIN_RESPALDO_FISCAL: readonly TipoComprobanteExterno[] = ['sinComprobante'];

export function tieneRespaldoFiscal(tipo: TipoComprobanteExterno): boolean {
  return !TIPOS_SIN_RESPALDO_FISCAL.includes(tipo);
}

/** Tope del rango: una columna por mes, con dos cifras cada una. */
export const MAX_MESES_INFORME = 24;

/** Rango por defecto: los últimos 12 meses, el mes de `hoy` incluido (el de
 *  Reportes, `ultimos12Meses`, expresado en 'YYYY-MM'). */
export function rangoInicialInforme(hoy: string): { desde: string; hasta: string } {
  const [a, m] = hoy.split('-').map(Number);
  const meses = a * 12 + (m - 1) - 11;
  const desde = `${Math.floor(meses / 12)}-${String((meses % 12) + 1).padStart(2, '0')}`;
  return { desde, hasta: hoy.slice(0, 7) };
}

/** Los meses 'YYYY-MM' de [desde, hasta], inclusive y en orden. Vacío si el
 *  rango está invertido o mal formado. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const formato = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!formato.test(desde ?? '') || !formato.test(hasta ?? '') || desde > hasta) return [];
  const [ad, md] = desde.split('-').map(Number);
  const [ah, mh] = hasta.split('-').map(Number);
  const meses: string[] = [];
  for (let i = ad * 12 + md - 1; i <= ah * 12 + mh - 1; i++) {
    meses.push(`${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
  }
  return meses;
}

/** Mensaje del tope del rango, o null. El formato y el orden los valida
 *  `validarRangoPeriodos` (comprobante-externo-form.util), como en el listado. */
export function excesoRangoInforme(desde: string, hasta: string): string | null {
  return mesesEntre(desde, hasta).length > MAX_MESES_INFORME
    ? `El informe abarca como mucho ${MAX_MESES_INFORME} meses.`
    : null;
}

/** Las dos cifras de una celda, más la cantidad de comprobantes. */
export interface CifraInforme {
  total: number;
  neto: number;
  cantidad: number;
}

export interface FilaInformeCategoria {
  idCategoria: string;
  categoria: string;              // el nombre más reciente del rango (snapshot)
  porMes: CifraInforme[];         // una por mes de `meses`, en orden
  total: CifraInforme;            // de la fila
}

/** Una tabla: un sentido. Las filas son las categorías con comprobantes; las
 *  columnas, TODOS los meses del rango (un mes sin comprobantes va en cero). */
export interface TablaInformeComprobantes {
  sentido: SentidoFin;
  meses: string[];
  filas: FilaInformeCategoria[];
  totalPorMes: CifraInforme[];    // el total de cada columna
  total: CifraInforme;            // el general
}

export interface InformeComprobantes {
  meses: string[];
  egresos: TablaInformeComprobantes;
  ingresos: TablaInformeComprobantes;
}

type ComprobanteInforme = Pick<
  ComprobanteExterno,
  'estado' | 'sentido' | 'periodo' | 'idCategoria' | 'categoria' | 'tipoComprobante' | 'naturaleza'
  | 'entidad' | 'idVehiculo' | 'valores'
>;

/** Los que entran: vigentes, del rango y de los cortes elegidos. */
export function comprobantesDelInforme<T extends ComprobanteInforme>(
  lista: readonly T[],
  f: FiltrosInformeComprobantes,
): T[] {
  return lista.filter(c =>
    c.estado === 'vigente'
    && c.periodo >= f.desde && c.periodo <= f.hasta
    && (f.respaldo === 'todos' || tieneRespaldoFiscal(c.tipoComprobante) === (f.respaldo === 'conRespaldo'))
    && (f.naturaleza === 'todas' || c.naturaleza === f.naturaleza)
    && (!f.idEntidad || c.entidad.id === f.idEntidad)
    && (!f.idVehiculo || c.idVehiculo === f.idVehiculo));
}

/** El informe entero: filtra (`comprobantesDelInforme`) y arma una tabla por
 *  sentido. */
export function armarInforme(lista: readonly ComprobanteInforme[], f: FiltrosInformeComprobantes): InformeComprobantes {
  const meses = mesesEntre(f.desde, f.hasta);
  const incluidos = comprobantesDelInforme(lista, f);
  return {
    meses,
    egresos: armarTabla(incluidos.filter(c => c.sentido === 'egreso'), 'egreso', meses),
    ingresos: armarTabla(incluidos.filter(c => c.sentido === 'ingreso'), 'ingreso', meses),
  };
}

function cero(): CifraInforme {
  return { total: 0, neto: 0, cantidad: 0 };
}

function sumar(a: CifraInforme, c: ComprobanteInforme): void {
  a.total += c.valores.total;
  a.neto += c.valores.neto;
  a.cantidad++;
}

function redondearCifra(a: CifraInforme): CifraInforme {
  return { total: redondear2(a.total), neto: redondear2(a.neto), cantidad: a.cantidad };
}

function armarTabla(lista: readonly ComprobanteInforme[], sentido: SentidoFin, meses: string[]): TablaInformeComprobantes {
  const indiceMes = new Map(meses.map((m, i) => [m, i]));
  const porCategoria = new Map<string, { fila: FilaInformeCategoria; periodoNombre: string }>();
  const totalPorMes = meses.map(cero);
  const total = cero();

  for (const c of lista) {
    const i = indiceMes.get(c.periodo);
    if (i === undefined) continue;
    let g = porCategoria.get(c.idCategoria);
    if (!g) {
      g = {
        fila: { idCategoria: c.idCategoria, categoria: c.categoria, porMes: meses.map(cero), total: cero() },
        periodoNombre: c.periodo,
      };
      porCategoria.set(c.idCategoria, g);
    } else if (c.periodo > g.periodoNombre) {
      // Una categoría renombrada en el medio: manda el nombre más reciente.
      g.fila.categoria = c.categoria;
      g.periodoNombre = c.periodo;
    }
    sumar(g.fila.porMes[i], c);
    sumar(g.fila.total, c);
    sumar(totalPorMes[i], c);
    sumar(total, c);
  }

  const filas = [...porCategoria.values()]
    .map(({ fila }) => ({ ...fila, porMes: fila.porMes.map(redondearCifra), total: redondearCifra(fila.total) }))
    .sort((a, b) => a.categoria.localeCompare(b.categoria));
  return { sentido, meses, filas, totalPorMes: totalPorMes.map(redondearCifra), total: redondearCifra(total) };
}
