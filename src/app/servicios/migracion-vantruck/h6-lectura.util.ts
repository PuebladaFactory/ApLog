/* Herramientas de la migración a Vantruck — H6, la lectura de una liquidación vieja (`resumenLiq` o
 * `proforma`), su período y el signo de sus descuentos: puro. */

import { DescuentoLiq, PeriodoLiq, TipoEntidadLiq, ValoresLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { partesFecha } from 'src/app/shared/utils/fecha.util';
import { clasificarFecha } from './fecha-legada.util';
import { Agrupador } from './h5-operaciones.util';
import { OperacionMigrada } from './h5-tableros.util';
import { Lado, TOLERANCIA } from './h5-valores.util';
import { idInformeLiq, nombreNormalizado } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { esMapa, Mapa, valorLegible } from './valores-legados.util';

export type OrigenLiq = 'resumenLiq' | 'proforma';
export type Subtotales = Pick<ValoresLiq, 'totalTarifaBase' | 'totalAcompaniante' | 'totalKmMonto' | 'totalAdExtra'>;

export interface LiquidacionVieja {
  origen: OrigenLiq;
  /** El del documento nuevo. */
  id: string;
  /** Cómo se la nombra en un aviso: su número y su id de documento. */
  donde: string;
  tipo: TipoEntidadLiq;
  lado: Lado;
  estado: 'emitido' | 'anulado' | 'borrador';
  fecha: string;
  idInfLiq: number;
  numeroInterno: string | null;
  /** Id de documento de su entidad, por el mapeo. */
  idEntidad: string;
  /** Las que existen, en orden de numeroOperacion. */
  operaciones: OperacionMigrada[];
  /** Todas, en el orden en que venían. */
  referencias: ReferenciaOperacion[];
  periodo: PeriodoLiq;
  /** Tal cual, con `totalAdExtra` en 0 si no lo trae. */
  valores: ValoresLiq;
  descuentos: DescuentoLiq[];
  columnas: string[];
  observaciones: string;
  data: Mapa;
}

export interface ReferenciaOperacion {
  legado: string;
  /** null si la operación no existe. */
  op: OperacionMigrada | null;
}

/** Dónde se anota lo que se encuentra: por liquidación o por operación. */
export interface Anotadores {
  avisos: Agrupador;
  bloqueos: Agrupador;
}

export const TIPOS: readonly TipoEntidadLiq[] = ['cliente', 'chofer', 'proveedor'];
export const ladoDe = (tipo: TipoEntidadLiq): Lado => (tipo === 'cliente' ? 'cliente' : 'chofer');

// ── Período (RD18, I5) ──────────────────────────────────────────────────────────────

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const vacio = (v: unknown): boolean => v === undefined || v === null || v === '';

function numeroDeMes(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const nombre = nombreNormalizado(v);
  const i = MESES.indexOf(nombre === 'setiembre' ? 'septiembre' : nombre);
  return i < 0 ? null : i + 1;
}

function tramoDe(v: unknown, dias: readonly number[]): PeriodoLiq['tramo'] | null {
  if (vacio(v)) return 'mes';
  if (typeof v !== 'string') return null;
  const texto = nombreNormalizado(v);
  if (texto === 'mes') return 'mes';
  if (texto === 'quincena') {
    if (dias.every(d => d <= 15)) return '1q';
    return dias.every(d => d > 15) ? '2q' : 'mes';
  }
  const quincena = /^([12])[°º] ?quincena$/.exec(texto);
  return quincena ? (quincena[1] === '1' ? '1q' : '2q') : null;
}

/** `fechas`: las de sus operaciones. El mes guardado manda; sin él, el de las operaciones. */
export function periodoDe(
  guardado: { mes: unknown; anio: unknown; periodo: unknown }, fechas: readonly string[],
): { periodo: PeriodoLiq; aviso: string | null } | { problema: string } {
  const partes = fechas.map(partesFecha);
  const clave = (p: { anio: number; mes: number }) => p.anio * 100 + p.mes;
  const meses = new Map(partes.map(p => [clave(p), { anio: p.anio, mes: p.mes }]));

  const tramo = tramoDe(guardado.periodo, partes.map(p => p.dia));
  if (!tramo) return { problema: `su periodo no se reconoce (${valorLegible(guardado.periodo)})` };
  const { anio } = guardado;
  if (!vacio(anio) && !(typeof anio === 'number' && Number.isInteger(anio) && anio >= 2000 && anio < 2100)) {
    return { problema: `su anio no se reconoce (${valorLegible(anio)})` };
  }

  if (vacio(guardado.mes)) {
    if (meses.size !== 1) return { problema: 'no tiene mes guardado y sus operaciones caen en más de un mes' };
    const [unico] = meses.values();
    const distinto = !vacio(anio) && anio !== unico.anio;
    return {
      periodo: { ...unico, tramo },
      aviso: distinto ? 'Tiene año y no mes, y el año no es el de sus operaciones: va el de las operaciones' : null,
    };
  }

  const mes = numeroDeMes(guardado.mes);
  if (!mes) return { problema: `su mes no se reconoce (${valorLegible(guardado.mes)})` };
  let anioFinal = vacio(anio) ? null : anio as number;
  if (anioFinal === null) {
    // El año de las operaciones de ese mes; si ninguna es de ese mes, el de todas.
    const deEseMes = new Set(partes.filter(p => p.mes === mes).map(p => p.anio));
    const anios = [...(deEseMes.size > 0 ? deEseMes : new Set(partes.map(p => p.anio)))];
    if (anios.length !== 1) return { problema: 'tiene mes guardado sin año, y sus operaciones son de más de un año' };
    anioFinal = anios[0];
  }
  const coincide = meses.size === 1 && meses.has(clave({ anio: anioFinal, mes }));
  return {
    periodo: { anio: anioFinal, mes, tramo },
    aviso: coincide ? null : 'El mes guardado no es el de todas sus operaciones: queda el guardado',
  };
}

// ── Descuentos (RD7) ────────────────────────────────────────────────────────────────

export const sumaSubtotales = (v: Subtotales): number => v.totalTarifaBase + v.totalAcompaniante + v.totalKmMonto + v.totalAdExtra;
export const cierra = (subtotales: number, descuentos: number, total: number): boolean =>
  Math.abs(subtotales + descuentos - total) <= TOLERANCIA;

/** El signo se decide documento por documento, con la fórmula que explica su total: primero con los
 *  subtotales viejos y después con los nuevos. */
export function descuentosConSigno(
  viejos: readonly DescuentoLiq[], total: number, subtotalesViejos: number, subtotalesNuevos: number,
): { descuentos: DescuentoLiq[]; formula: 'suma' | 'resta' | 'ninguna' } {
  const suma = viejos.reduce((acc, d) => acc + d.valor, 0);
  for (const subtotales of [subtotalesViejos, subtotalesNuevos]) {
    if (cierra(subtotales, suma, total)) return { descuentos: viejos.map(d => ({ ...d })), formula: 'suma' };
    // `|| 0`: un -0 es 0.
    if (cierra(subtotales, -suma, total)) return { descuentos: viejos.map(d => ({ ...d, valor: -d.valor || 0 })), formula: 'resta' };
  }
  return { descuentos: viejos.map(d => ({ ...d })), formula: 'ninguna' };
}

// ── Columnas ────────────────────────────────────────────────────────────────────────

const COLUMNA_ACOMPANIANTE = { vieja: 'Acomp', nueva: 'Ad Acomp' } as const;

/** "Acomp" es la del adicional por acompañante: la app vieja la renombró "Ad Acomp" el 2026-02-26 y no
 *  tocó las guardadas. Conserva su lugar, y si estaban las dos queda una. */
export function columnasConNombreNuevo(columnas: readonly string[]): string[] {
  const { vieja, nueva } = COLUMNA_ACOMPANIANTE;
  if (!columnas.includes(vieja)) return [...columnas];
  const conNombre = columnas.map(c => (c === vieja ? nueva : c));
  return conNombre.filter((c, i) => c !== nueva || conNombre.indexOf(nueva) === i);
}

// ── Lectura ─────────────────────────────────────────────────────────────────────────

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function leerValores(v: unknown): ValoresLiq | null {
  if (!esMapa(v)) return null;
  const valores = {
    totalTarifaBase: v['totalTarifaBase'],
    totalAcompaniante: v['totalAcompaniante'],
    // El modelo viejo lo escribía con la k en minúscula.
    totalKmMonto: v['totalkmMonto'] ?? v['totalKmMonto'],
    totalAdExtra: v['totalAdExtra'] ?? 0,
    descuentoTotal: v['descuentoTotal'],
    total: v['total'],
    totalContraParte: v['totalContraParte'],
  };
  return Object.values(valores).every(esNumero) ? valores as ValoresLiq : null;
}

function leerDescuentos(v: unknown): DescuentoLiq[] | null {
  if (!Array.isArray(v)) return null;
  const salida: DescuentoLiq[] = [];
  for (const d of v as unknown[]) {
    if (!esMapa(d) || typeof d['concepto'] !== 'string' || !esNumero(d['valor'])) return null;
    salida.push({ concepto: d['concepto'], valor: d['valor'] });
  }
  return salida;
}

const ESTADOS: Readonly<Record<OrigenLiq, readonly string[]>> = { resumenLiq: ['emitido', 'anulado'], proforma: ['borrador'] };

/** Resuelve `operaciones[]` por el mapeo. null si algo impide seguir. */
function leerOperaciones(
  data: Mapa, donde: string, mapeo: MapeoIds, operaciones: ReadonlyMap<string, OperacionMigrada>,
  { avisos, bloqueos }: Anotadores, inexistentes: string[],
): { operaciones: OperacionMigrada[]; referencias: ReferenciaOperacion[] } | null {
  const guardadas = data['operaciones'];
  if (!Array.isArray(guardadas)) {
    bloqueos.agregar('operaciones no es una lista', donde);
    return null;
  }
  const encontradas = new Map<string, OperacionMigrada>();
  const referencias: ReferenciaOperacion[] = [];
  let sigue = true;
  const frenar = (mensaje: string) => {
    bloqueos.agregar(mensaje, donde);
    sigue = false;
  };
  for (const legado of guardadas as unknown[]) {
    const r = mapeo.resolver('operacion', legado);
    if (r.estado === 'idInvalido') frenar('Tiene una referencia a una operación con un id inválido');
    else if (r.estado === 'noEncontrado') {
      avisos.agregar('Tiene una referencia a una operación que no existe: se saca', donde);
      inexistentes.push(`${donde}: ${r.legado}`);
      referencias.push({ legado: r.legado, op: null });
    } else {
      const op = operaciones.get(r.id);
      if (r.entrada.descartada) frenar('Tiene una operación que H0 descartó');
      else if (!op) frenar('Tiene una operación que está en el mapeo y no en la base');
      else if (op.data.estado.ciclo === 'abierta') frenar('Tiene una operación abierta');
      else if (encontradas.has(r.id)) frenar('Tiene una operación repetida');
      else {
        encontradas.set(r.id, op);
        referencias.push({ legado: r.entrada.legado, op });
      }
    }
  }
  if (sigue && encontradas.size === 0) frenar('No le queda ninguna operación');
  if (!sigue) return null;
  return { operaciones: [...encontradas.values()].sort((a, b) => a.data.numeroOperacion - b.data.numeroOperacion), referencias };
}

export interface FuentesLectura {
  mapeo: MapeoIds;
  operaciones: ReadonlyMap<string, OperacionMigrada>;
  anotar: Anotadores;
  /** Se completa con las referencias que no existen. */
  inexistentes: string[];
}

/** null si algo impide migrarla: queda anotado en los bloqueos. */
export function leerLiquidacion(origen: OrigenLiq, { id, data }: DocLegado, f: FuentesLectura): LiquidacionVieja | null {
  const { avisos, bloqueos } = f.anotar;
  const numero = typeof data['numeroInterno'] === 'string' && data['numeroInterno'].trim() !== '' ? data['numeroInterno'] : null;
  const donde = numero ? `${numero} (${id})` : `${origen}/${id}`;
  let sigue = true;
  const frenar = (mensaje: string) => {
    bloqueos.agregar(mensaje, donde);
    sigue = false;
  };

  if (!vacio(data['numeroInterno']) && !numero) frenar('Su numeroInterno no es un texto');
  const tipo = TIPOS.find(t => t === data['tipo']);
  if (!tipo) frenar(`Su tipo no se reconoce (${valorLegible(data['tipo'])})`);
  const estado = data['estado'];
  if (!ESTADOS[origen].some(e => e === estado)) frenar(`Su estado no se reconoce en ${origen} (${valorLegible(estado)})`);
  const fecha = clasificarFecha(data['fecha']).dia;
  if (!fecha) frenar('Su fecha no se puede interpretar');
  const idInfLiq = data['idInfLiq'];
  if (!esNumero(idInfLiq)) frenar('Su idInfLiq no es un número');
  const valores = leerValores(data['valores']);
  if (!valores) frenar('Sus valores no son todos números');
  const descuentos = leerDescuentos(data['descuentos']);
  if (!descuentos) frenar('Sus descuentos no son una lista de concepto y valor');
  const columnas = data['columnas'];
  if (!Array.isArray(columnas) || !columnas.every((c: unknown) => typeof c === 'string')) frenar('Sus columnas no son una lista de textos');
  const observaciones = data['observaciones'];
  if (!vacio(observaciones) && typeof observaciones !== 'string') frenar('Sus observaciones no son un texto');

  let idEntidad: string | null = null;
  if (tipo) {
    const r = f.mapeo.resolver(tipo, esMapa(data['entidad']) ? data['entidad']['id'] : undefined);
    if (r.estado === 'resuelto') idEntidad = r.id;
    else frenar(`Su entidad no está en el mapeo como ${tipo}`);
  }
  const leidas = leerOperaciones(data, donde, f.mapeo, f.operaciones, f.anotar, f.inexistentes);
  if (!leidas) return null;
  const { operaciones, referencias } = leidas;
  const periodo = periodoDe({ mes: data['mes'], anio: data['anio'], periodo: data['periodo'] }, operaciones.map(o => o.data.fecha));
  if ('problema' in periodo) frenar(`${periodo.problema[0].toUpperCase()}${periodo.problema.slice(1)}`);
  if (!sigue || !tipo || !fecha || !valores || !descuentos || !idEntidad || 'problema' in periodo) return null;

  if (periodo.aviso) avisos.agregar(periodo.aviso, donde);
  if (origen === 'proforma' && numero) avisos.agregar('Es un borrador con numeroInterno: queda sin número', donde);
  if (Math.abs(descuentos.reduce((acc, d) => acc + d.valor, 0) - valores.descuentoTotal) > TOLERANCIA) {
    avisos.agregar('Su descuentoTotal no era la suma de sus descuentos: queda la suma', donde);
  }
  return {
    origen, id: idInformeLiq(id), donde, tipo, lado: ladoDe(tipo), estado: estado as LiquidacionVieja['estado'],
    fecha, idInfLiq: idInfLiq as number, numeroInterno: origen === 'proforma' ? null : numero, idEntidad, operaciones, referencias,
    periodo: periodo.periodo, valores, descuentos, columnas: columnasConNombreNuevo(columnas as string[]),
    observaciones: typeof observaciones === 'string' ? observaciones : '', data,
  };
}
