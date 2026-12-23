/* Herramientas de la migración a Vantruck — H0: el mapeo en la base y su lectura. Puro.
 *
 * El mapeo se guarda en `_backup_mapeoIds` (RD10, R14), dentro de la propia base: así
 * viaja en el punto de control y no puede quedar desfasado de los datos. `_backup_*` la
 * cubre `esBackup()` en firestore.rules: sólo `dev` la lee y la escribe.
 *
 * Forma:
 * - `meta`: idCorrida, fecha de referencia, instante, cantidad de trozos, entradas por tipo
 *   y los conteos de la corrida;
 * - `trozo_000`, `trozo_001`…: `idCorrida`, `orden`, `tipo` y `contenido`, un JSON en un
 *   campo string con las entradas de un solo tipo.
 *
 * Por qué JSON en un string y no un mapa: Firestore indexa cada campo de un mapa, y un mapa
 * con miles de claves son miles de entradas de índice por documento (límite 40.000). Un
 * string es una sola entrada; de un string largo Firestore indexa sólo los primeros 1.500
 * bytes. El tope de un trozo (MAX_BYTES_TROZO) deja margen bajo el máximo de un campo
 * (1 MiB − 89 bytes) y del documento (1 MiB). */

import { claveReferencia, EntradaMapeo, TIPOS_MAPEO, TipoMapeo } from './mapeo-ids.util';
import { MotivoDescarte } from './fecha-legada.util';

export const COLECCION_MAPEO = '_backup_mapeoIds';
export const ID_META = 'meta';
export const MAX_BYTES_TROZO = 400 * 1024;

export interface MetaMapeo {
  idCorrida: string;
  fechaReferencia: string;
  /** ISO UTC de la corrida. */
  instante: string;
  trozos: number;
  entradasPorTipo: Record<TipoMapeo, number>;
  conteos: Record<string, number>;
}

export interface TrozoMapeo {
  idCorrida: string;
  orden: number;
  tipo: TipoMapeo;
  contenido: string;
}

/** Forma compacta de una entrada en el JSON del trozo. */
interface EntradaCompacta {
  l: string;
  i: string;
  d?: MotivoDescarte;
  r?: string;
}

const MOTIVOS: readonly MotivoDescarte[] = ['fechaNoInterpretable', 'anteriorAlInicio', 'posteriorALaReferencia'];

export function idTrozo(orden: number): string {
  return `trozo_${String(orden).padStart(3, '0')}`;
}

function compactar(e: EntradaMapeo): EntradaCompacta {
  const c: EntradaCompacta = { l: e.legado, i: e.id };
  if (e.descartada) c.d = e.descartada;
  if (e.recreado) c.r = e.recreado.idOperacionFuente;
  return c;
}

function expandir(c: unknown): EntradaMapeo | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  if (typeof o['l'] !== 'string' || typeof o['i'] !== 'string' || !o['l'] || !o['i']) return null;
  const e: EntradaMapeo = { legado: o['l'], id: o['i'] };
  if (o['d'] !== undefined) {
    if (!MOTIVOS.includes(o['d'] as MotivoDescarte)) return null;
    e.descartada = o['d'] as MotivoDescarte;
  }
  if (o['r'] !== undefined) {
    if (typeof o['r'] !== 'string' || !o['r']) return null;
    e.recreado = { idOperacionFuente: o['r'] };
  }
  return e;
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Parte las entradas en trozos de un solo tipo, cada uno con su JSON bajo `maxBytes`. */
export function armarTrozos(
  entradas: Record<TipoMapeo, EntradaMapeo[]>,
  idCorrida: string,
  maxBytes: number = MAX_BYTES_TROZO,
): TrozoMapeo[] {
  const trozos: TrozoMapeo[] = [];
  for (const tipo of TIPOS_MAPEO) {
    let actual: string[] = [];
    let tamanio = 2; // los corchetes
    const cerrar = () => {
      trozos.push({ idCorrida, orden: trozos.length, tipo, contenido: `[${actual.join(',')}]` });
      actual = [];
      tamanio = 2;
    };
    for (const e of entradas[tipo]) {
      const json = JSON.stringify(compactar(e));
      const t = bytes(json) + 1;
      if (t + 2 > maxBytes) throw new Error(`armarTrozos: una entrada sola supera ${maxBytes} bytes.`);
      if (actual.length > 0 && tamanio + t > maxBytes) cerrar();
      actual.push(json);
      tamanio += t;
    }
    if (actual.length > 0) cerrar();
  }
  return trozos;
}

export type ResolucionMapeo =
  | { estado: 'resuelto'; id: string; entrada: EntradaMapeo }
  | { estado: 'noEncontrado'; legado: string }
  | { estado: 'idInvalido'; valor: unknown };

/** El mapeo leído y validado. Resuelve por tipo; nunca devuelve undefined ni ''. */
export class MapeoIds {
  private readonly indice: Record<TipoMapeo, Map<string, EntradaMapeo>>;

  constructor(readonly meta: MetaMapeo, entradas: Record<TipoMapeo, EntradaMapeo[]>) {
    this.indice = {
      cliente: new Map(), chofer: new Map(), proveedor: new Map(), operacion: new Map(),
    };
    for (const tipo of TIPOS_MAPEO) {
      for (const e of entradas[tipo]) this.indice[tipo].set(e.legado, e);
    }
  }

  get fechaReferencia(): string {
    return this.meta.fechaReferencia;
  }

  resolver(tipo: TipoMapeo, legado: unknown): ResolucionMapeo {
    const clave = claveReferencia(legado);
    if (!clave) return { estado: 'idInvalido', valor: legado };
    const entrada = this.indice[tipo].get(clave);
    return entrada ? { estado: 'resuelto', id: entrada.id, entrada } : { estado: 'noEncontrado', legado: clave };
  }

  entradas(tipo: TipoMapeo): EntradaMapeo[] {
    return [...this.indice[tipo].values()];
  }
}

function esMeta(v: unknown): v is MetaMapeo {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  const porTipo = m['entradasPorTipo'] as Record<string, unknown> | undefined;
  return typeof m['idCorrida'] === 'string' && m['idCorrida'] !== ''
    && typeof m['fechaReferencia'] === 'string'
    && typeof m['instante'] === 'string'
    && Number.isInteger(m['trozos'])
    && !!porTipo && typeof porTipo === 'object'
    && TIPOS_MAPEO.every(t => Number.isInteger(porTipo[t]));
}

/**
 * Reconstruye el mapeo desde los documentos de `_backup_mapeoIds` y lo valida contra los
 * metadatos: todos los trozos de la corrida, en orden y sin huecos, ninguno de otra corrida
 * (con el mismo id), cada uno con JSON válido, las entradas por tipo iguales a las de
 * `meta` y ningún legado repetido. Con cualquier diferencia, lanza: un mapeo incompleto no
 * se usa.
 */
export function leerMapeo(docs: { id: string; data: unknown }[]): MapeoIds {
  const meta = docs.find(d => d.id === ID_META)?.data;
  if (!esMeta(meta)) {
    throw new Error(`Mapeo de ids: falta ${COLECCION_MAPEO}/${ID_META} o está incompleto. Ejecutá H0.`);
  }
  const entradas: Record<TipoMapeo, EntradaMapeo[]> = { cliente: [], chofer: [], proveedor: [], operacion: [] };
  const vistos: Record<TipoMapeo, Set<string>> = {
    cliente: new Set(), chofer: new Set(), proveedor: new Set(), operacion: new Set(),
  };
  for (let orden = 0; orden < meta.trozos; orden++) {
    const id = idTrozo(orden);
    const t = docs.find(d => d.id === id)?.data as Partial<TrozoMapeo> | undefined;
    if (!t) throw new Error(`Mapeo de ids: falta el trozo ${id} de ${meta.trozos}.`);
    if (t.idCorrida !== meta.idCorrida || t.orden !== orden) {
      throw new Error(`Mapeo de ids: el trozo ${id} es de otra corrida (${String(t.idCorrida)}).`);
    }
    if (!TIPOS_MAPEO.includes(t.tipo as TipoMapeo) || typeof t.contenido !== 'string') {
      throw new Error(`Mapeo de ids: el trozo ${id} no tiene tipo o contenido válidos.`);
    }
    let lista: unknown;
    try {
      lista = JSON.parse(t.contenido);
    } catch {
      throw new Error(`Mapeo de ids: el contenido del trozo ${id} no es JSON válido.`);
    }
    if (!Array.isArray(lista)) throw new Error(`Mapeo de ids: el trozo ${id} no es una lista.`);
    const tipo = t.tipo as TipoMapeo;
    for (const c of lista) {
      const e = expandir(c);
      if (!e) throw new Error(`Mapeo de ids: entrada inválida en el trozo ${id}.`);
      if (vistos[tipo].has(e.legado)) throw new Error(`Mapeo de ids: ${tipo} ${e.legado} repetido.`);
      vistos[tipo].add(e.legado);
      entradas[tipo].push(e);
    }
  }
  const sobrantes = docs.filter(d => /^trozo_\d+$/.test(d.id) && Number(d.id.slice(6)) >= meta.trozos);
  if (sobrantes.length > 0) {
    throw new Error(`Mapeo de ids: hay trozos fuera de la corrida (${sobrantes.map(d => d.id).join(', ')}).`);
  }
  for (const tipo of TIPOS_MAPEO) {
    if (entradas[tipo].length !== meta.entradasPorTipo[tipo]) {
      throw new Error(`Mapeo de ids: ${tipo} tiene ${entradas[tipo].length} entradas y los metadatos dicen ${meta.entradasPorTipo[tipo]}.`);
    }
  }
  return new MapeoIds(meta, entradas);
}
