/* Herramientas de la migración a Vantruck — H4, la verificación (B9): puro.
 *
 * No repite el armado. Parte de cada documento VIEJO y, por lo que dice el mapeo RELEÍDO, busca
 * en las tarifas RELEÍDAS dónde quedó cada valor. Los linajes se revisan con las funciones que
 * usa la app (`vigencia-tarifa.util`). */

import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { sumarDias } from 'src/app/shared/utils/fecha.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { cabezaDelLinaje, linajeDe, versionDelLinajeEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
import { ArmadoTarifas } from './h4-tarifas.util';
import { DocLegado, FAMILIAS_TARIFA } from './mapeo-ids.util';
import { COLECCION_MAPEO_TARIFAS, EntradaMapeoTarifa, FamiliaTarifa, ID_META_TARIFAS, leerMapeoTarifas, MapeoTarifas } from './mapeo-tarifas.util';
import { esMapa, Mapa, valorLegible } from './valores-legados.util';

export interface TarifasReleidas {
  tarifas: DocLegado[];
  tarifasEspeciales: DocLegado[];
  mapeo: DocLegado[];
}

type Nueva = Tarifa | TarifaEspecial;

const mapa = (v: unknown): Mapa => (esMapa(v) ? v : {});
/** Un par de sectores como lo leía la app vieja: lo que falta o es null cuenta 0. */
const par = (v: unknown) => ({
  primerSector: mapa(v)['primerSector'] ?? 0, sectoresSiguientes: mapa(v)['sectoresSiguientes'] ?? 0,
});
const lista = (v: unknown): Mapa[] => (Array.isArray(v) ? v.map(mapa) : []);

/** Dónde quedó cada lado de la General. */
const CAMPOS_GENERAL = {
  GralCliente: { precio: 'aCobrar', km: 'adicionalKmACobrar', acompaniante: 'acompanianteACobrar' },
  GralChofer: { precio: 'aPagar', km: 'adicionalKmAPagar', acompaniante: 'acompanianteAPagar' },
  GralProveedor: { precio: 'aPagarProveedor', km: 'adicionalKmAPagarProveedor', acompaniante: 'acompanianteAPagarProveedor' },
} as const;

function esGeneral(f: FamiliaTarifa): f is keyof typeof CAMPOS_GENERAL {
  return f in CAMPOS_GENERAL;
}

export function problemasDeTarifas(
  planeado: Pick<ArmadoTarifas, 'tarifas' | 'especiales' | 'mapeo'>,
  versiones: Record<string, DocLegado[]>,
  releido: TarifasReleidas,
  hoy: string,
): string[] {
  const problemas: string[] = [];
  revisarContenido('tarifas', planeado.tarifas, releido.tarifas, problemas);
  revisarContenido('tarifasEspeciales', planeado.especiales, releido.tarifasEspeciales, problemas);
  revisarContenido(COLECCION_MAPEO_TARIFAS, planeado.mapeo.map(e => ({ id: e.idTarifa, data: e })),
    releido.mapeo.filter(d => d.id !== ID_META_TARIFAS), problemas);

  let mapeo: MapeoTarifas;
  try {
    mapeo = leerMapeoTarifas(releido.mapeo, [...releido.tarifas, ...releido.tarifasEspeciales]);
  } catch (e) {
    return [...problemas, e instanceof Error ? e.message : String(e)];
  }

  const tarifas = releido.tarifas.map(d => ({ ...d.data, idTarifa: d.id }) as unknown as Tarifa);
  const especiales = releido.tarifasEspeciales.map(d => ({ ...d.data, idTarifa: d.id }) as unknown as TarifaEspecial);
  const porId = new Map<string, Nueva>([...tarifas, ...especiales].map(t => [t.idTarifa, t]));

  // RD26: el 0 sin adicional sólo vale si toda la versión está en 0.
  for (const e of especiales) {
    const categorias = e.secciones.flatMap(x => x.categorias);
    const relleno = categorias.filter(c => c.valor === 0 && !c.adicionalKm?.primerSector && !c.adicionalKm?.sectoresSiguientes);
    if (relleno.length > 0 && categorias.some(c => c.valor !== 0)) {
      problemas.push(`tarifasEspeciales/${e.idTarifa}: mezcla categorías en 0 sin adicional (${relleno.map(c => c.nombre).join(', ')}) con otras con valor.`);
    }
  }
  revisarLinajes('tarifas', tarifas, problemas);
  revisarLinajes('tarifasEspeciales', especiales, problemas);
  const generalesActivas = tarifas.filter(t => t.nivel === 'general' && t.activo).length;
  if (generalesActivas !== 1) problemas.push(`tarifas: hay ${generalesActivas} Generales activas; tiene que haber una.`);

  for (const familia of FAMILIAS_TARIFA) {
    const vigentes = versiones[`tarifas${familia}`] ?? [];
    for (const d of [...(versiones[`historialTarifas${familia}`] ?? []), ...vigentes]) {
      const donde = `${familia}/${d.id}`;
      const e = mapeo.entrada(d.data['idTarifa']);
      if (!e || e.familia !== familia) {
        problemas.push(`${donde}: su idTarifa no está en el mapeo.`);
        continue;
      }
      if (e.descartada) continue;
      const nuevas = e.idsNuevos.map(id => porId.get(id) as Nueva);
      for (const n of nuevas) {
        const mal = (que: string, viejo: unknown, nuevo: unknown) => {
          const esperado = viejo ?? 0;
          if (!igualesPorContenido(esperado, nuevo)) {
            problemas.push(`${donde} → ${n.idTarifa}: ${que} era ${valorLegible(viejo)} y quedó ${valorLegible(nuevo)}.`);
          }
        };
        if (n.nivel === 'especial') compararEspecial(d.data, n, mal);
        else if (esGeneral(familia)) compararGeneral(familia, vigentes.includes(d), d.data, n, mal);
        else compararPersonalizada(e, d.data, n, mapeo, versiones, hoy, mal);
      }
      if (vigentes.includes(d)) {
        const conjunto: Nueva[] = nuevas[0].nivel === 'especial' ? especiales : tarifas;
        const rige = versionDelLinajeEnFecha(linajeDe(conjunto, nuevas[0].idTarifa), hoy);
        if (rige.tipo !== 'una' || !e.idsNuevos.includes(rige.version.idTarifa)) {
          problemas.push(`${donde}: es el documento vigente y no es la versión que rige hoy.`);
        }
      }
    }
  }
  return problemas;
}

/** Lo releído contra lo planeado, y nada de más. */
function revisarContenido(coleccion: string, planeados: { id: string; data: object }[], leidos: DocLegado[], problemas: string[]): void {
  const enBase = new Map(leidos.map(d => [d.id, d.data]));
  for (const { id, data } of planeados) {
    const real = enBase.get(id);
    if (!real) problemas.push(`${coleccion}/${id}: no está en la base.`);
    else if (!igualesPorContenido(real, data)) problemas.push(`${coleccion}/${id}: distinto de lo planeado.`);
    enBase.delete(id);
  }
  for (const id of enBase.keys()) problemas.push(`${coleccion}/${id}: está en la base y no en el plan.`);
}

function revisarLinajes(coleccion: string, versiones: Nueva[], problemas: string[]): void {
  problemas.push(...problemasDeLinajes(versiones).map(p => `${coleccion}/${p.id}: ${p.texto}`));
}

/** De qué regla es el problema de un linaje. H4 las junta; H8 las reparte en sus controles. */
export type ReglaDeLinaje = 'anterior' | 'bifurcacion' | 'cabeza' | 'inicio' | 'sinRaiz';
export interface ProblemaDeLinaje { regla: ReglaDeLinaje; id: string; texto: string }

export function problemasDeLinajes(versiones: Nueva[]): ProblemaDeLinaje[] {
  const problemas: ProblemaDeLinaje[] = [];
  const mal = (regla: ReglaDeLinaje, id: string, texto: string) => problemas.push({ regla, id, texto });
  const ids = new Set(versiones.map(v => v.idTarifa));
  for (const v of versiones) {
    if (v.versionAnteriorId && !ids.has(v.versionAnteriorId)) mal('anterior', v.idTarifa, 'su versión anterior no existe.');
  }
  for (const raiz of versiones.filter(v => !v.versionAnteriorId)) {
    const linaje = linajeDe(versiones, raiz.idTarifa);
    for (const v of linaje) ids.delete(v.idTarifa);
    const anteriores = linaje.map(v => v.versionAnteriorId).filter(a => a);
    if (new Set(anteriores).size !== anteriores.length) mal('bifurcacion', raiz.idTarifa, 'su linaje se bifurca.');
    const activas = linaje.filter(v => v.activo);
    if (activas.length > 1 || (activas.length === 1 && cabezaDelLinaje(linaje) !== activas[0])) {
      mal('cabeza', raiz.idTarifa, 'su linaje no tiene una sola cabeza.');
    }
    for (const v of linaje) {
      const rige = versionDelLinajeEnFecha(linaje, v.vigenciaDesde);
      if (rige.tipo !== 'una' || rige.version !== v) {
        mal('inicio', v.idTarifa, `no es la que rige en su propio inicio (${v.vigenciaDesde}).`);
      }
    }
  }
  for (const id of ids) mal('sinRaiz', id, 'no pertenece a ningún linaje con raíz.');
  return problemas;
}

type Comparar = (que: string, viejo: unknown, nuevo: unknown) => void;

function compararGeneral(familia: keyof typeof CAMPOS_GENERAL, vigente: boolean, vieja: Mapa, n: Tarifa, mal: Comparar): void {
  const campos = CAMPOS_GENERAL[familia];
  const adicionales = mapa(vieja['adicionales']);
  mal('acompañante', adicionales['acompaniante'], n[campos.acompaniante]);
  // En una histórica la distancia puede diferir entre los lados: queda la de cliente (aviso).
  if (familia === 'GralCliente' || vigente) mal('KmDistancia', par(adicionales['KmDistancia']), n.kmDistancia);
  const viejas = lista(vieja['cargasGenerales']);
  const nuevas = n.secciones.flatMap(x => x.categorias);
  mal('cantidad de categorías', viejas.length, nuevas.length);
  for (const c of viejas) {
    const nueva = nuevas.find(x => x.orden === c['orden']);
    mal(`${campos.precio} de la categoría ${c['orden']}`, c['valor'], nueva?.[campos.precio]);
    mal(`${campos.km} de la categoría ${c['orden']}`, par(c['adicionalKm']), nueva?.[campos.km]);
  }
}

/** RD26, desde el documento viejo: en 0, sin adicional y con alguna otra con valor. */
function eraRelleno(c: Mapa, todas: Mapa[]): boolean {
  const adicional = par(c['adicionalKm']);
  return (c['valor'] ?? 0) === 0 && adicional.primerSector === 0 && adicional.sectoresSiguientes === 0
    && todas.some(x => (x['valor'] ?? 0) !== 0);
}

function compararEspecial(vieja: Mapa, n: TarifaEspecial, mal: Comparar): void {
  const adicionales = mapa(vieja['adicionales']);
  mal('acompañante', adicionales['acompaniante'], n.adicionalAcompaniante);
  mal('KmDistancia', par(adicionales['KmDistancia']), n.kmDistancia);
  const viejas = lista(vieja['cargasGenerales']);
  const nuevas = n.secciones.flatMap(x => x.categorias);
  mal('cantidad de categorías sin las de relleno', viejas.filter(c => !eraRelleno(c, viejas)).length, nuevas.length);
  for (const c of viejas) {
    const nueva = nuevas.find(x => x.orden === c['orden']);
    if (eraRelleno(c, viejas)) {
      mal(`categoría ${c['orden']} de relleno, cargada`, false, nueva !== undefined);
      continue;
    }
    mal(`valor de la categoría ${c['orden']}`, c['valor'], nueva?.valor);
    mal(`adicionalKm de la categoría ${c['orden']}`, par(c['adicionalKm']), nueva?.adicionalKm);
  }
}

function compararPersonalizada(
  e: EntradaMapeoTarifa, vieja: Mapa, n: Tarifa, mapeo: MapeoTarifas,
  versiones: Record<string, DocLegado[]>, hoy: string, mal: Comparar,
): void {
  // El acompañante salía de la General de cada lado, en el último día en que rigió la versión.
  const ultimoDia = e.hasta ? sumarDias(e.hasta, -1) : hoy;
  for (const familia of ['GralCliente', 'GralChofer'] as const) {
    const delLado = mapeo.entradas.filter(x => x.familia === familia && !x.descartada)
      .sort((a, b) => a.desde.localeCompare(b.desde));
    const general = delLado.find(x => x.desde <= ultimoDia && (x.hasta === null || ultimoDia < x.hasta)) ?? delLado[0];
    const doc = [...(versiones[`tarifas${familia}`] ?? []), ...(versiones[`historialTarifas${familia}`] ?? [])]
      .find(d => mapeo.entrada(d.data['idTarifa']) === general);
    mal(`acompañante (${familia})`, mapa(doc?.data['adicionales'])['acompaniante'], n[CAMPOS_GENERAL[familia].acompaniante]);
  }

  const conKm = vieja['adKmboolean'] === true && esMapa(vieja['adicionales']);
  mal('modoTarifacion', 'categoria', n.modoTarifacion);
  if (conKm) mal('KmDistancia', par(mapa(vieja['adicionales'])['KmDistancia']), n.kmDistancia);
  else mal('sin adicional por km', true, n.kmDistancia === null);

  const viejas = lista(vieja['secciones']);
  mal('cantidad de secciones', viejas.length, n.secciones.length);
  for (const sec of viejas) {
    const nuevas = n.secciones.find(x => x.orden === sec['orden'])?.categorias ?? [];
    const categorias = lista(sec['categorias']);
    mal(`cantidad de categorías de la sección ${sec['orden']}`, categorias.length, nuevas.length);
    for (const c of categorias) {
      const donde = `de la sección ${sec['orden']}, categoría ${c['orden']}`;
      const nueva = nuevas.find(x => x.orden === c['orden']);
      mal(`aCobrar ${donde}`, c['aCobrar'], nueva?.aCobrar);
      mal(`aPagar ${donde}`, c['aPagar'], nueva?.aPagar);
      for (const campo of ['adicionalKmACobrar', 'adicionalKmAPagar'] as const) {
        if (!conKm) {
          mal(`sin ${campo} ${donde}`, true, nueva?.[campo] === undefined);
          continue;
        }
        mal(`${campo} ${donde}`, par(c[campo]), nueva?.[campo]);
      }
    }
  }
}
