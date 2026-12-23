/* Herramientas de la migración a Vantruck (H0). Fechas del modelo viejo: puro.
 *
 * Port de `clasificarFecha` de herramientas/mediciones/lib/fechas.js: el mismo criterio que
 * midió M3-5 (las 37 operaciones descartadas). Si uno cambia, cambia el otro.
 *
 * Formatos: 'YYYY-MM-DD', 'DD/MM/YYYY', 'D/M/YYYY' (algún componente de un dígito),
 * 'ISO con hora', 'vacío', 'null', 'no es texto: <tipo>' y 'otro'. Un valor con forma
 * reconocida pero fecha inexistente (31/02, mes 13: también el MM/DD que se lee como DD/MM)
 * es 'otro'. `dia` es la fecha de negocio 'YYYY-MM-DD' que representa el valor, o null. Un
 * ISO con zona (Z u offset) se lleva al huso de Argentina (UTC-3, sin horario de verano);
 * sin zona se toma la parte de la fecha tal cual. Un Timestamp de Firestore se reconoce por
 * su `toMillis`, sin importar el SDK. */

export interface FechaClasificada {
  formato: string;
  dia: string | null;
}

const OFFSET_AR_MS = -3 * 60 * 60 * 1000;

const p2 = (n: number) => String(n).padStart(2, '0');
const armarDia = (a: number, m: number, d: number) => `${a}-${p2(m)}-${p2(d)}`;

function diaValido(a: number, m: number, d: number): boolean {
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

function diaArgentinoDe(ms: number): string {
  const f = new Date(ms + OFFSET_AR_MS);
  return armarDia(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate());
}

function tipoDe(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'object' && v !== null) {
    if (typeof (v as { toMillis?: unknown }).toMillis === 'function') return 'Timestamp';
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) return 'map';
    return proto?.constructor?.name || 'object';
  }
  return typeof v;
}

export function clasificarFecha(v: unknown): FechaClasificada {
  if (v === null) return { formato: 'null', dia: null };
  if (typeof v !== 'string') {
    const tipo = tipoDe(v);
    if (tipo === 'Timestamp') {
      const ms = (v as { toMillis(): number }).toMillis();
      return { formato: 'no es texto: Timestamp', dia: Number.isFinite(ms) ? diaArgentinoDe(ms) : null };
    }
    return { formato: `no es texto: ${tipo}`, dia: null };
  }
  const s = v;
  if (s.trim() === '') return { formato: 'vacío', dia: null };

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return diaValido(a, mes, d) ? { formato: 'YYYY-MM-DD', dia: s } : { formato: 'otro', dia: null };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!diaValido(a, mes, d)) return { formato: 'otro', dia: null };
    const estricto = m[1].length === 2 && m[2].length === 2;
    return { formato: estricto ? 'DD/MM/YYYY' : 'D/M/YYYY', dia: armarDia(a, mes, d) };
  }
  m = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (m) {
    const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!diaValido(a, mes, d)) return { formato: 'otro', dia: null };
    if (m[4]) {
      const ms = Date.parse(s);
      return Number.isNaN(ms) ? { formato: 'otro', dia: null } : { formato: 'ISO con hora', dia: diaArgentinoDe(ms) };
    }
    return { formato: 'ISO con hora', dia: armarDia(a, mes, d) };
  }
  return { formato: 'otro', dia: null };
}

/** Primer día de operaciones que se migran (4.8, M3-5). */
export const DESDE_OPERACIONES = '2025-01-01';

export type MotivoDescarte = 'fechaNoInterpretable' | 'anteriorAlInicio' | 'posteriorALaReferencia';

/** Motivo por el que 4.8 descarta una operación por su `fecha`, o null si se migra.
 *  `fechaReferencia` es la que fija H0 en su corrida y guarda en el mapeo: 4.8 lee las
 *  marcas, no recalcula "posterior a hoy" otro día (RD10, R14). */
export function motivoDescarte(fecha: unknown, fechaReferencia: string): MotivoDescarte | null {
  const { dia } = clasificarFecha(fecha);
  if (!dia) return 'fechaNoInterpretable';
  if (dia < DESDE_OPERACIONES) return 'anteriorAlInicio';
  if (dia > fechaReferencia) return 'posteriorALaReferencia';
  return null;
}
