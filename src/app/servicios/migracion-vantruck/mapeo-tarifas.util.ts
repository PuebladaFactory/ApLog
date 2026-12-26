/* Herramientas de la migración a Vantruck — el mapeo de tarifas que deja H4 y RD24: puro.
 *
 * `_backup_mapeoTarifas` tiene un documento por `idTarifa` viejo (su id es ese número) y un
 * `meta` con la cantidad. Viaja en el punto de control, como el mapeo de ids de H0.
 *
 * RD24, la regla con la que H5 arma `tarifaAplicada*` (las 766 operaciones de M11: el puntero
 * `idTarifa` de la ficha quedó desactualizado, el precio fue el vigente):
 * - el NIVEL sale del tarifaTipo de la operación (`nivelDelLado`);
 * - la VERSIÓN es la registrada si es de ese nivel y de esa entidad y la fecha de la operación
 *   es anterior a su reemplazo: el día del reemplazo ya rige la nueva, como en
 *   vigencia-tarifa.util;
 * - si no, la que regía en la fecha dentro del linaje de ese nivel y entidad, y si la fecha es
 *   anterior a la primera, la primera;
 * - si esa versión es una Especial sin la categoría del vehículo de la operación (RD26 le quitó el
 *   relleno), la General que regía en la fecha, con motivo 'sinCategoria'.
 * Una operación anterior al inicio de su registrada la conserva (carga tardía, M6). */

import { FAMILIAS_TARIFA, claveReferencia } from './mapeo-ids.util';
import { esMapa, Mapa } from './valores-legados.util';

export const COLECCION_MAPEO_TARIFAS = '_backup_mapeoTarifas';
export const ID_META_TARIFAS = 'meta';

export type FamiliaTarifa = typeof FAMILIAS_TARIFA[number];
export type LadoTarifa = 'cliente' | 'chofer' | 'proveedor';
export type NivelMigrado = 'general' | 'especial' | 'personalizada';

export interface EntradaMapeoTarifa {
  /** El idTarifa viejo, como texto. */
  idTarifa: string;
  familia: FamiliaTarifa;
  /** Id nuevo de la dueña. null en las Generales. */
  entidad: string | null;
  /** Id nuevo del cliente, si la Especial rige sólo con él. */
  alcance: string | null;
  /** Las versiones nuevas que la contienen, por vigencia. Una de la General puede quedar en
   *  varias versiones fundidas. Vacío si se descartó. */
  idsNuevos: string[];
  descartada: boolean;
  /** El idTarifa viejo de la que la reemplazó el mismo día. Sólo en las descartadas. */
  reemplazadaPor: string | null;
  /** 'YYYY-MM-DD'. `hasta` es el día de su reemplazo o de su baja, en el que ya no rige; null,
   *  sigue vigente. */
  desde: string;
  hasta: string | null;
}

export interface MetaMapeoTarifas {
  entradas: number;
}

function esTextoONulo(v: unknown): v is string | null {
  return v === null || (typeof v === 'string' && v !== '');
}

function esEntrada(id: string, v: unknown): v is EntradaMapeoTarifa {
  return esMapa(v)
    && v['idTarifa'] === id
    && (FAMILIAS_TARIFA as readonly unknown[]).includes(v['familia'])
    && esTextoONulo(v['entidad']) && esTextoONulo(v['alcance']) && esTextoONulo(v['reemplazadaPor'])
    && Array.isArray(v['idsNuevos']) && v['idsNuevos'].every(x => typeof x === 'string' && x !== '')
    && typeof v['descartada'] === 'boolean'
    && v['descartada'] === (v['idsNuevos'].length === 0)
    && v['descartada'] === (v['reemplazadaPor'] !== null)
    && typeof v['desde'] === 'string' && esTextoONulo(v['hasta']);
}

/** Lo que hace falta saber de cada versión nueva para elegirla. */
export interface VersionMapeada {
  vigenciaDesde: string;
  /** El `orden` de sus categorías, de todas sus secciones. */
  categorias: ReadonlySet<number>;
}

/** De los documentos de `tarifas` y `tarifasEspeciales`. Uno sin inicio o sin secciones queda
 *  afuera: `leerMapeoTarifas` lo da por inexistente. */
export function versionesMapeadas(tarifas: readonly { id: string; data: unknown }[]): Map<string, VersionMapeada> {
  const versiones = new Map<string, VersionMapeada>();
  for (const { id, data } of tarifas) {
    if (!esMapa(data) || typeof data['vigenciaDesde'] !== 'string' || !Array.isArray(data['secciones'])) continue;
    const categorias = data['secciones'].flatMap((s): unknown[] => (esMapa(s) && Array.isArray(s['categorias']) ? s['categorias'] : []));
    versiones.set(id, {
      vigenciaDesde: data['vigenciaDesde'],
      categorias: new Set(categorias.map(c => (esMapa(c) ? c['orden'] : null)).filter((o): o is number => typeof o === 'number')),
    });
  }
  return versiones;
}

/** El mapeo leído y validado, con el inicio y las categorías de cada versión nueva. */
export class MapeoTarifas {
  private readonly porId: Map<string, EntradaMapeoTarifa>;

  constructor(
    readonly entradas: readonly EntradaMapeoTarifa[],
    private readonly versiones: ReadonlyMap<string, VersionMapeada>,
  ) {
    this.porId = new Map(entradas.map(e => [e.idTarifa, e]));
  }

  entrada(idTarifa: unknown): EntradaMapeoTarifa | null {
    const clave = claveReferencia(idTarifa);
    return (clave && this.porId.get(clave)) || null;
  }

  /** De las versiones nuevas que contienen a `e`, la última que ya había empezado en `fecha`;
   *  si ninguna, la primera. */
  versionNueva(e: EntradaMapeoTarifa, fecha: string): string {
    const empezadas = e.idsNuevos.filter(id => (this.versiones.get(id) as VersionMapeada).vigenciaDesde <= fecha);
    return empezadas.length > 0 ? empezadas[empezadas.length - 1] : e.idsNuevos[0];
  }

  tieneCategoria(idNuevo: string, orden: number): boolean {
    return this.versiones.get(idNuevo)?.categorias.has(orden) ?? false;
  }
}

/** Reconstruye el mapeo desde la base. Con cualquier diferencia, lanza: no se usa a medias.
 *  `tarifas`: los documentos de `tarifas` y de `tarifasEspeciales`. */
export function leerMapeoTarifas(
  docs: { id: string; data: unknown }[],
  tarifas: { id: string; data: unknown }[],
): MapeoTarifas {
  const meta = docs.find(d => d.id === ID_META_TARIFAS)?.data;
  if (!esMapa(meta) || !Number.isInteger(meta['entradas'])) {
    throw new Error(`Mapeo de tarifas: falta ${COLECCION_MAPEO_TARIFAS}/${ID_META_TARIFAS}. Ejecutá H4.`);
  }
  const versiones = versionesMapeadas(tarifas);
  const entradas: EntradaMapeoTarifa[] = [];
  for (const { id, data } of docs) {
    if (id === ID_META_TARIFAS) continue;
    if (!esEntrada(id, data)) throw new Error(`Mapeo de tarifas: la entrada ${id} no es válida.`);
    entradas.push(data);
  }
  if (entradas.length !== meta['entradas']) {
    throw new Error(`Mapeo de tarifas: hay ${entradas.length} entradas y los metadatos dicen ${meta['entradas']}.`);
  }
  const porId = new Map(entradas.map(e => [e.idTarifa, e]));
  for (const e of entradas) {
    const falta = e.idsNuevos.find(id => !versiones.has(id));
    if (falta) throw new Error(`Mapeo de tarifas: ${e.idTarifa} apunta a ${falta}, que no existe.`);
    if (e.reemplazadaPor && porId.get(e.reemplazadaPor)?.descartada !== false) {
      throw new Error(`Mapeo de tarifas: ${e.idTarifa} fue reemplazada por ${e.reemplazadaPor}, que no está o también se descartó.`);
    }
  }
  return new MapeoTarifas(entradas, versiones);
}

// ── RD24 ────────────────────────────────────────────────────────────────────────────

function marcado(tipo: unknown, nivel: string): boolean {
  return esMapa(tipo) && tipo[nivel] === true;
}

/** El nivel de un lado, como lo decide la app vieja (`ValoresOpService`): en una operación
 *  especial, el lado cuya entidad no es especial usa la General. null: tarifaTipo sin nivel. */
export function nivelDelLado(tipoOperacion: unknown, tipoEntidadDelLado: unknown): NivelMigrado | 'eventual' | null {
  if (marcado(tipoOperacion, 'general')) return 'general';
  if (marcado(tipoOperacion, 'especial')) return marcado(tipoEntidadDelLado, 'especial') ? 'especial' : 'general';
  if (marcado(tipoOperacion, 'personalizada')) return 'personalizada';
  return marcado(tipoOperacion, 'eventual') ? 'eventual' : null;
}

/** El vehículo congelado de una operación vieja: el de `patenteChofer` en su propio
 *  `chofer.vehiculo[]`, y con más de uno, el primero (como la app vieja). null si no hay. */
export function vehiculoDeOperacion(op: Mapa): Mapa | null {
  const chofer = op['chofer'];
  const vehiculos = esMapa(chofer) && Array.isArray(chofer['vehiculo']) ? chofer['vehiculo'] : [];
  const vehiculo = vehiculos.find(v => esMapa(v) && v['dominio'] === op['patenteChofer']);
  return esMapa(vehiculo) ? vehiculo : null;
}

/** El `catOrden` de ese vehículo. */
export function catOrdenDeOperacion(op: Mapa): number | null {
  const categoria = vehiculoDeOperacion(op)?.['categoria'];
  const orden = esMapa(categoria) ? categoria['catOrden'] : null;
  return typeof orden === 'number' ? orden : null;
}

export interface PedidoReferencia {
  /** 'proveedor' si el chofer es de proveedor. */
  lado: LadoTarifa;
  nivel: NivelMigrado;
  /** Id nuevo de la entidad del lado. */
  entidad: string;
  /** Id nuevo del cliente de la operación. */
  cliente: string;
  /** El idTarifa que guardó la operación en ese lado. Con nivel 'personalizada', el del cliente
   *  en los DOS lados: la Personalizada define los dos. */
  idTarifaRegistrada: unknown;
  /** Fecha de la operación, 'YYYY-MM-DD'. */
  fecha: string;
  /** `catOrden` del vehículo de la operación (`catOrdenDeOperacion`). No se usa en una
   *  Personalizada, que tiene sus propias secciones y categorías. */
  catOrden: number;
}

export type MotivoReferencia = 'registrada' | 'porFecha' | 'primera';

export type ReferenciaResuelta =
  | { estado: 'resuelta'; nivel: NivelMigrado; idTarifa: string; motivo: MotivoReferencia }
  /** `especial`: la versión que le tocaba y no tiene la categoría. */
  | { estado: 'resuelta'; nivel: 'general'; idTarifa: string; motivo: 'sinCategoria'; especial: string }
  | { estado: 'sinVersion'; nivel: NivelMigrado; detalle: string };

const FAMILIA_DE_LADO: Record<'general' | 'especial', Record<LadoTarifa, FamiliaTarifa>> = {
  general: { cliente: 'GralCliente', chofer: 'GralChofer', proveedor: 'GralProveedor' },
  especial: { cliente: 'EspCliente', chofer: 'EspChofer', proveedor: 'EspProveedor' },
};

/** La versión nueva de un lado de una operación (RD24). Nunca elige en silencio: si no hay
 *  ninguna que corresponda, lo dice y decide H5. */
export function resolverReferencia(mapeo: MapeoTarifas, pedido: PedidoReferencia): ReferenciaResuelta {
  const { nivel, lado, cliente, fecha, catOrden } = pedido;
  const familia = nivel === 'personalizada' ? 'PersCliente' : FAMILIA_DE_LADO[nivel][lado];
  const entidad = nivel === 'general' ? null : nivel === 'personalizada' ? cliente : pedido.entidad;
  const deLaEntidad = (e: EntradaMapeoTarifa) => e.familia === familia && e.entidad === entidad;
  const aplica = (e: EntradaMapeoTarifa) => deLaEntidad(e) && (e.alcance === null || e.alcance === cliente);
  const resuelta = (e: EntradaMapeoTarifa, motivo: MotivoReferencia): ReferenciaResuelta => {
    const idTarifa = mapeo.versionNueva(e, fecha);
    if (nivel === 'personalizada' || mapeo.tieneCategoria(idTarifa, catOrden)) return { estado: 'resuelta', nivel, idTarifa, motivo };
    if (nivel === 'general') return { estado: 'sinVersion', nivel, detalle: `${idTarifa} no tiene la categoría ${catOrden}` };
    const general = resolverReferencia(mapeo, { ...pedido, nivel: 'general', idTarifaRegistrada: null });
    return general.estado === 'resuelta'
      ? { estado: 'resuelta', nivel: 'general', idTarifa: general.idTarifa, motivo: 'sinCategoria', especial: idTarifa }
      : general;
  };

  const registrada = mapeo.entrada(pedido.idTarifaRegistrada);
  if (registrada && aplica(registrada) && (registrada.hasta === null || fecha < registrada.hasta)) {
    const cargada = registrada.descartada ? mapeo.entrada(registrada.reemplazadaPor) : registrada;
    if (cargada) return resuelta(cargada, 'registrada');
  }

  const candidatas = mapeo.entradas.filter(e => aplica(e) && !e.descartada);
  if (candidatas.length === 0) {
    // Una Especial de chofer o proveedor con alcance a otro cliente no se aplicaba: la app
    // vieja usaba la General.
    if (nivel === 'especial' && mapeo.entradas.some(deLaEntidad)) {
      return resolverReferencia(mapeo, { ...pedido, nivel: 'general' });
    }
    return { estado: 'sinVersion', nivel, detalle: `no hay ninguna tarifa ${familia} de ${entidad ?? 'la General'}` };
  }
  // El linaje propio de ese cliente le gana al de alcance 'entidad', como en el motor.
  const linajes = [candidatas.filter(e => e.alcance !== null), candidatas.filter(e => e.alcance === null)]
    .map(l => l.sort((a, b) => a.desde.localeCompare(b.desde)))
    .filter(l => l.length > 0);
  for (const linaje of linajes) {
    const vigente = linaje.find(e => e.desde <= fecha && (e.hasta === null || fecha < e.hasta));
    if (vigente) return resuelta(vigente, 'porFecha');
  }
  const futuro = linajes.find(l => fecha < l[0].desde);
  if (futuro) return resuelta(futuro[0], 'primera');
  return { estado: 'sinVersion', nivel, detalle: `el linaje ${familia} de ${entidad} terminó antes del ${fecha}` };
}
