/** Vigencia POR FECHA de tarifas versionadas (Tarifa / TarifaEspecial).
 *
 *  Las tarifas son append-only: cada edición/aumento crea una versión nueva
 *  con `versionAnteriorId` = id de la que reemplaza (un "linaje"), y la
 *  anterior queda `activo: false`. `activo` dice cuál es la ÚLTIMA versión,
 *  no cuál regía en una fecha: una operación del 05/10 tiene que tomar la
 *  versión vigente el 05/10 aunque hoy haya otra (y una versión cargada con
 *  `vigenciaDesde` futura todavía no rige).
 *
 *  Regla: una versión rige en la fecha F si `vigenciaDesde <= F < fin`, con
 *  `fin` (exclusivo):
 *   - la `vigenciaDesde` de la versión que la reemplaza (la que tiene
 *     `versionAnteriorId` = su id), si existe;
 *   - si no tiene sucesora y está dada de baja (`activo === false`):
 *     `fechaActualizacion` (si falta, la propia `vigenciaDesde` → nunca rige);
 *   - si no tiene sucesora y está activa: sin fin.
 *  El fin sale de la sucesora y no de `fechaActualizacion` porque el factory
 *  escribe `fechaActualizacion` = fecha de creación en toda versión nueva:
 *  en las reemplazadas antes de que el versionado la pisara con la fecha de
 *  corte, ese "fin" es falso.
 *
 *  Casos: varias versiones creadas el mismo día dejan a las intermedias con
 *  intervalo vacío [d, d) y gana la última; una fecha anterior a la primera
 *  versión de un linaje no tiene vigente en ese linaje. Fechas comparadas
 *  como string 'YYYY-MM-DD' (se recortan a 10 caracteres por si alguna trae
 *  hora). Funciones puras, sin Angular: testeables en Node.
 *
 *  Tres conceptos (docs/disenos/vigencia-de-tarifas-y-recalculo.md, "Modelo"):
 *   - CABEZA del linaje: sobre qué versión se encadena la próxima → la
 *     activa sin sucesora (cabezaDelLinaje);
 *   - VIGENTE HOY: qué rige hoy → vigentesEnFecha(versiones, hoyNegocio());
 *   - VIGENTE A UNA FECHA: qué regía el día de la operación → vigentesEnFecha.
 *  Coinciden salvo cuando la cabeza está PROGRAMADA (vigenciaDesde futura).
 *  Las pantallas que muestran "lo actual" ven cada linaje con lineaVigenteHoy:
 *  la vigente hoy, la cabeza y la marca de la programada. */

import { FechaNegocio, fechaLegible, sumarDias } from './fecha.util';

/** Campos que usa el cálculo — TarifaBase (con idTarifa poblado al leer) los
 *  cumple, tanto Tarifa como TarifaEspecial. */
export interface VersionConVigencia {
  idTarifa: string;
  activo: boolean;
  vigenciaDesde: string;
  versionAnteriorId?: string | null;   // documentos viejos no lo tienen
  fechaActualizacion?: string;
}

const dia = (f: string): string => f.slice(0, 10);

/** Mapa idTarifa → versión que la reemplaza. Si un linaje se bifurcó (dos
 *  versiones con el mismo versionAnteriorId), corta la de vigenciaDesde
 *  más temprana. */
function mapaSucesoras<T extends VersionConVigencia>(versiones: T[]): Map<string, T> {
  const sucesoras = new Map<string, T>();
  for (const v of versiones) {
    const anterior = v.versionAnteriorId ?? null;
    if (!anterior) continue;
    const actual = sucesoras.get(anterior);
    if (!actual || dia(v.vigenciaDesde) < dia(actual.vigenciaDesde)) {
      sucesoras.set(anterior, v);
    }
  }
  return sucesoras;
}

function finConSucesoras<T extends VersionConVigencia>(version: T, sucesoras: Map<string, T>): string | null {
  const sucesora = sucesoras.get(version.idTarifa);
  if (sucesora) return dia(sucesora.vigenciaDesde);
  if (version.activo === false) return dia(version.fechaActualizacion ?? version.vigenciaDesde);
  return null;
}

/** Desde y hasta cuándo rige una versión: `fin` es exclusivo, y null si no tiene. */
export interface IntervaloVigencia {
  inicio: string;
  fin: string | null;
}

/** El intervalo de cada versión, por idTarifa, con la misma regla que
 *  vigentesEnFecha. `versiones`: TODAS, activas e inactivas. */
export function intervalosDeVigencia<T extends VersionConVigencia>(versiones: T[]): Map<string, IntervaloVigencia> {
  const sucesoras = mapaSucesoras(versiones);
  return new Map(versiones.map(v => [v.idTarifa, { inicio: dia(v.vigenciaDesde), fin: finConSucesoras(v, sucesoras) }] as const));
}

/** Versiones que rigen en `fecha` ('YYYY-MM-DD'). `versiones`: TODAS las
 *  versiones del conjunto a evaluar (activas e inactivas) — sin las
 *  inactivas no se pueden calcular los fines. Se devuelven ordenadas por
 *  vigenciaDesde descendente (la más reciente primero). */
export function vigentesEnFecha<T extends VersionConVigencia>(versiones: T[], fecha: string): T[] {
  const f = dia(fecha);
  const sucesoras = mapaSucesoras(versiones);
  return versiones
    .filter(v => {
      if (dia(v.vigenciaDesde) > f) return false;
      const fin = finConSucesoras(v, sucesoras);
      return fin === null || f < fin;
    })
    .sort((a, b) => dia(b.vigenciaDesde).localeCompare(dia(a.vigenciaDesde)));
}

/** Las versiones del linaje de `idTarifa`: hacia atrás por versionAnteriorId
 *  hasta la raíz (una versión sin versionAnteriorId, o con uno que no está en
 *  `versiones`) y hacia adelante por TODAS las sucesoras. Con una
 *  bifurcación incluye las dos ramas: la ambigüedad la reporta
 *  versionDelLinajeEnFecha, no se esconde acá. [] si el id no está. */
export function linajeDe<T extends VersionConVigencia>(versiones: T[], idTarifa: string): T[] {
  const porId = new Map(versiones.map(v => [v.idTarifa, v] as const));
  let raiz = porId.get(idTarifa);
  if (!raiz) return [];

  const vistos = new Set<string>([raiz.idTarifa]);
  while (raiz.versionAnteriorId && porId.has(raiz.versionAnteriorId) && !vistos.has(raiz.versionAnteriorId)) {
    raiz = porId.get(raiz.versionAnteriorId)!;
    vistos.add(raiz.idTarifa);
  }

  const hijas = new Map<string, T[]>();
  for (const v of versiones) {
    const anterior = v.versionAnteriorId ?? null;
    if (!anterior) continue;
    const lista = hijas.get(anterior) ?? [];
    lista.push(v);
    hijas.set(anterior, lista);
  }

  const linaje: T[] = [];
  const enLinaje = new Set<string>();
  const pendientes: T[] = [raiz];
  while (pendientes.length > 0) {
    const v = pendientes.shift()!;
    if (enLinaje.has(v.idTarifa)) continue;
    enLinaje.add(v.idTarifa);
    linaje.push(v);
    pendientes.push(...(hijas.get(v.idTarifa) ?? []));
  }
  return linaje;
}

/** La cabeza del linaje: activa y sin sucesora dentro del linaje. null si el
 *  linaje está dado de baja, o si hay más de una (bifurcación): el que llama
 *  la trata como linaje ambiguo. */
export function cabezaDelLinaje<T extends VersionConVigencia>(linaje: T[]): T | null {
  const conSucesora = new Set(linaje.map(v => v.versionAnteriorId ?? null).filter((id): id is string => !!id));
  const cabezas = linaje.filter(v => v.activo === true && !conSucesora.has(v.idTarifa));
  return cabezas.length === 1 ? cabezas[0] : null;
}

/** La versión del linaje que rige en `fecha`, sin elegir por el caller. */
export type VersionEnFecha<T> =
  | { tipo: 'una'; version: T }
  | { tipo: 'ninguna' }                    // fecha anterior a la raíz, o linaje dado de baja antes
  | { tipo: 'varias'; versiones: T[] };    // solapamiento (retrodatado anterior a la guarda)

export function versionDelLinajeEnFecha<T extends VersionConVigencia>(linaje: T[], fecha: string): VersionEnFecha<T> {
  const vigentes = vigentesEnFecha(linaje, fecha);
  if (vigentes.length === 0) return { tipo: 'ninguna' };
  if (vigentes.length === 1) return { tipo: 'una', version: vigentes[0] };
  return { tipo: 'varias', versiones: vigentes };
}

/** La primera vigenciaDesde que acepta una versión nueva encadenada sobre
 *  `cabeza`: el día siguiente a la suya (guarda de la decisión 3: igual no
 *  vale, porque dejaría a la cabeza con intervalo vacío). Es el `min` del
 *  input y la base de rechazoVigenciaNueva. */
export function minimaVigenciaNueva(cabeza: Pick<VersionConVigencia, 'vigenciaDesde'>): FechaNegocio {
  return sumarDias(dia(cabeza.vigenciaDesde), 1);
}

/** La vigenciaDesde con la que se precarga el input de los forms (frente
 *  vigencia de tarifas, 0.6): hoy, salvo que con una versión anterior la
 *  mínima (minimaVigenciaNueva) sea posterior — max(hoy, mínima). Así la
 *  precarga nunca cae debajo del mínimo que exige la guarda. */
export function vigenciaPrecargada(
  anterior: Pick<VersionConVigencia, 'vigenciaDesde'> | null | undefined,
  hoy: FechaNegocio,
): FechaNegocio {
  if (!anterior) return hoy;
  const minima = minimaVigenciaNueva(anterior);
  return minima > hoy ? minima : hoy;
}

/** Texto de rechazo de la guarda de fecha, o null si pasa. Lo usan
 *  TarifarioService.versionarEnTransaccion (sobre la cabeza releída, la
 *  guarda real) y los forms (sobre la de memoria, cortesía). */
export function rechazoVigenciaNueva(
  cabeza: Pick<VersionConVigencia, 'vigenciaDesde'>,
  vigenciaDesdeNueva: string,
): string | null {
  const minima = minimaVigenciaNueva(cabeza);
  if (dia(vigenciaDesdeNueva) >= minima) return null;
  return `La versión actual de la tarifa rige desde el ${fechaLegible(dia(cabeza.vigenciaDesde))}: ` +
    `la nueva puede regir desde el ${fechaLegible(minima)} en adelante (no el mismo día ni antes).`;
}

/** true si la versión todavía no rige (vigenciaDesde posterior a `hoy`). */
export function esProgramada(version: Pick<VersionConVigencia, 'vigenciaDesde'>, hoy: FechaNegocio): boolean {
  return dia(version.vigenciaDesde) > dia(hoy);
}

/** Motivo por el que no se puede dar de baja una cabeza programada (0.8), o
 *  null si se puede. Lo usan darDeBajaEnTransaccion (el rechazo) y las
 *  pantallas (el botón deshabilitado con el motivo a la vista). */
export function motivoSinBajaProgramada(cabeza: Pick<VersionConVigencia, 'vigenciaDesde'>, hoy: FechaNegocio): string | null {
  if (!esProgramada(cabeza, hoy)) return null;
  return `Tiene una versión programada desde el ${fechaLegible(dia(cabeza.vigenciaDesde))}: hay que esperar a que rija.`;
}

/** Marca de un linaje cuya cabeza está programada (frente vigencia de
 *  tarifas, punto 1). 'programada': el linaje tiene una versión rigiendo hoy
 *  y la cabeza empieza después; 'rigeDesde': la única versión del linaje es
 *  futura y todavía no rige ninguna. */
export interface MarcaProgramada {
  tipo: 'programada' | 'rigeDesde';
  desde: FechaNegocio;
  texto: string;
}

/** Un linaje visto hoy: lo que se muestra y sobre qué se encadena. */
export interface LineaVigenteHoy<T> {
  /** La que se muestra: la vigente hoy; si el linaje todavía no rige, la cabeza. */
  vigenteHoy: T;
  /** Sobre la que se encadenan "Editar" y "Aumentar" y la que se da de baja. */
  cabeza: T;
  /** null si la cabeza ya rige (vigenteHoy === cabeza). */
  marca: MarcaProgramada | null;
}

/** La cadena de `cabeza` hacia atrás por versionAnteriorId (sin las ramas
 *  de una bifurcación: cada cabeza activa da su propia línea, como antes). */
function cadenaHasta<T extends VersionConVigencia>(versiones: T[], cabeza: T): T[] {
  const porId = new Map(versiones.map(v => [v.idTarifa, v] as const));
  const cadena: T[] = [cabeza];
  const vistos = new Set<string>([cabeza.idTarifa]);
  let actual = cabeza;
  while (actual.versionAnteriorId && porId.has(actual.versionAnteriorId) && !vistos.has(actual.versionAnteriorId)) {
    actual = porId.get(actual.versionAnteriorId)!;
    vistos.add(actual.idTarifa);
    cadena.push(actual);
  }
  return cadena;
}

/** El linaje de `cabeza` visto `hoy`, con su marca. Única implementación de
 *  la marca de programada: la usan la ficha y las tres pantallas de Tarifas
 *  (vía los getters `getLinea…Hoy` de TarifarioService). `versiones`: todas
 *  las del conjunto (activas e inactivas), como vigentesEnFecha. */
export function lineaVigenteHoy<T extends VersionConVigencia>(versiones: T[], cabeza: T, hoy: FechaNegocio): LineaVigenteHoy<T> {
  if (!esProgramada(cabeza, hoy)) return { vigenteHoy: cabeza, cabeza, marca: null };
  const desde = dia(cabeza.vigenciaDesde);
  const rigiendo = vigentesEnFecha(cadenaHasta(versiones, cabeza), hoy)[0];
  if (!rigiendo) {
    return { vigenteHoy: cabeza, cabeza, marca: { tipo: 'rigeDesde', desde, texto: `Rige desde ${fechaLegible(desde)}` } };
  }
  return { vigenteHoy: rigiendo, cabeza, marca: { tipo: 'programada', desde, texto: `Programada desde ${fechaLegible(desde)}` } };
}

/** Aviso del form cuando "Editar" o "Aumentar" encadenan sobre una cabeza
 *  programada: lo que se ve en pantalla (la vigente hoy) no es lo que el form
 *  precarga. null si no hace falta (sin marca, o 'rigeDesde': ahí lo que se
 *  ve ya es la cabeza). */
export function avisoEncadenaSobreProgramada(marca: MarcaProgramada | null): string | null {
  if (marca?.tipo !== 'programada') return null;
  return `Esta versión nueva se encadena sobre la programada desde el ${fechaLegible(marca.desde)}, ` +
    'no sobre la que rige hoy: el form trae los valores de la programada.';
}
