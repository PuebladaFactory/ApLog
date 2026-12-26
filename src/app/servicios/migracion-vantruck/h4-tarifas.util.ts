/* Herramientas de la migración a Vantruck — H4, las tarifas (paso 4.7, RD23): puro.
 *
 * Lee las 14 colecciones viejas (7 vigentes y 7 historiales) y arma `tarifas`,
 * `tarifasEspeciales` y `_backup_mapeoTarifas`, con ids derivados. No toca operaciones.
 *
 * Vigencia: una versión rige desde el día argentino del instante de su `idTarifa`. Los linajes
 * quedan como los deja `versionarEnTransaccion`.
 *
 * - General: UN linaje que funde los tres lados, con una versión por cada fecha en que cambió
 *   alguno.
 * - Especial: un linaje por familia, dueña y alcance. Es un parche de la General: las categorías
 *   que el alta vieja completó con 0 no se cargan (RD26, `esRelleno`).
 * - Personalizada: un linaje por cliente (M11). En la app vieja el precio no se multiplicaba por
 *   los km: va siempre en modo 'categoria'. El adicional por km corría sólo con `adKmboolean`
 *   en true; el acompañante salía de la General de cada lado.
 *
 * Las categorías y las secciones conservan el `orden` viejo: `vehiculos.categoria.catOrden` y
 * `tarifaPersonalizada` de las operaciones apuntan a él. */

import { AdicionalKmValores, CategoriaTarifa, KmDistancia, Seccion, Tarifa } from 'src/app/interfaces/tarifa';
import { CategoriaEspecial, TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { sumarDias } from 'src/app/shared/utils/fecha.util';
import { clasificarFecha } from './fecha-legada.util';
import { idTarifaGeneral, idTarifaMigrada, PREFIJO_TARIFA } from './ids-derivados.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { claveReferencia, COLECCIONES_VERSIONES_TARIFA, DocLegado, FAMILIAS_TARIFA } from './mapeo-ids.util';
import {
  catOrdenDeOperacion, EntradaMapeoTarifa, FamiliaTarifa, MapeoTarifas, nivelDelLado, resolverReferencia, versionesMapeadas,
} from './mapeo-tarifas.util';
import { esMapa, Mapa, valorLegible } from './valores-legados.util';

export const ACTUALIZADO_POR = 'Migración';
/** Ninguna tarifa es anterior a la app vieja. */
const PRIMER_DIA_TARIFAS = '2023-01-01';

export type TarifaDoc = Omit<Tarifa, 'idTarifa'>;
export type EspecialDoc = Omit<TarifaEspecial, 'idTarifa'>;

export interface FuentesTarifas {
  /** Colección → documentos: las 14 de `COLECCIONES_VERSIONES_TARIFA`. */
  versiones: Record<string, DocLegado[]>;
  clientes: DocLegado[];
  choferes: DocLegado[];
  proveedores: DocLegado[];
  operaciones: DocLegado[];
  /** Lo que ya hay en el destino. */
  tarifas: DocLegado[];
  tarifasEspeciales: DocLegado[];
}

export interface DocTarifa<T> {
  id: string;
  data: T;
}

export interface VersionGeneral {
  id: string;
  fecha: string;
  /** Los lados que tienen versión nueva ese día. */
  cambian: string[];
  /** De qué idTarifa viejo sale cada lado. */
  sale: { cliente: string; chofer: string; proveedor: string };
}

/** Operaciones cuya Especial perdió la categoría de su vehículo (RD26), de un lado. */
export interface ImpactoRelleno {
  operaciones: number;
  abiertas: number;
  /** Sin liquidar de ese lado. Incluye las abiertas. */
  sinLiquidar: number;
  /** Las que, contra lo esperado, tienen una tarifa base distinta de 0. */
  conTarifaBase: number;
}

export interface InformeTarifas {
  general: VersionGeneral[];
  descartadas: { familia: string; idTarifa: string; fecha: string; reemplazadaPor: string }[];
  dadosDeBaja: { familia: string; nombre: string; fin: string; ultimaOperacion: string | null }[];
  /** Las categorías de cada Especial vigente: las cargadas y las quitadas por relleno. */
  especialesVigentes: { id: string; nombre: string; quedan: string[]; quitadas: string[] }[];
  /** Categorías en 0 de una Especial vigente que se cargan: no son relleno. */
  especialesVigentesEnCero: { id: string; nombre: string; categorias: string[] }[];
  /** Entidades con sólo el nivel especial cuya Especial vigente no cubre todo: ahí la app nueva no
   *  deja cargar la operación hasta que se habilite la General o vaya como eventual. */
  entidadesConEspecialParcial: { tipo: string; id: string; nombre: string; activa: boolean; motivos: string[] }[];
  impactoRelleno: Record<'cliente' | 'chofer', ImpactoRelleno>;
}

export interface ArmadoTarifas {
  tarifas: DocTarifa<TarifaDoc>[];
  especiales: DocTarifa<EspecialDoc>[];
  mapeo: EntradaMapeoTarifa[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  informe: InformeTarifas;
}

interface Version {
  donde: string;
  /** Viene de la colección vigente, no del historial. */
  vigente: boolean;
  idTarifa: string;
  instante: number;
  desde: string;
  /** El inicio de la siguiente, el día de la baja o null. */
  hasta: string | null;
  data: Mapa;
}

interface Linaje {
  familia: FamiliaTarifa;
  entidad: string | null;
  alcance: string | null;
  /** Las que se cargan, por instante. */
  versiones: Version[];
  descartadas: { version: Version; reemplazo: Version }[];
  activo: boolean;
}

interface Salida {
  avisos: string[];
  bloqueos: string[];
}

const DUENIA: Record<FamiliaTarifa, { tipo: 'cliente' | 'chofer' | 'proveedor'; campo: string } | null> = {
  GralChofer: null, GralCliente: null, GralProveedor: null,
  EspChofer: { tipo: 'chofer', campo: 'idChofer' },
  EspCliente: { tipo: 'cliente', campo: 'idCliente' },
  EspProveedor: { tipo: 'proveedor', campo: 'idProveedor' },
  PersCliente: { tipo: 'cliente', campo: 'idCliente' },
};

const mapa = (v: unknown): Mapa => (esMapa(v) ? v : {});

// ── Pre-condiciones ─────────────────────────────────────────────────────────────────

export function precondicionesTarifas(f: FuentesTarifas): string[] {
  const bloqueos: string[] = [];
  for (const [coleccion, docs] of [['tarifas', f.tarifas], ['tarifasEspeciales', f.tarifasEspeciales]] as const) {
    const ajenos = docs.filter(d => !d.id.startsWith(PREFIJO_TARIFA));
    if (ajenos.length > 0) {
      bloqueos.push(`${coleccion}: ${ajenos.length} documento(s) que no son de la migración ` +
        `(${ajenos.slice(0, 5).map(d => d.id).join(', ')}). Los cargó la app: H4 no convive con ellos.`);
    }
  }
  const migradas = f.operaciones.filter(d => 'valoresNuevos' in d.data).length;
  if (migradas > 0) {
    bloqueos.push(`operaciones: ${migradas} ya migrada(s) (con valoresNuevos). Sus referencias apuntan a las ` +
      'tarifas de una corrida anterior: hay que volver al punto de control de 4.7.');
  }
  for (const coleccion of ['clientes', 'choferes', 'proveedores'] as const) {
    const sinMigrar = f[coleccion].filter(d => !('tarifasHabilitadas' in d.data)).length;
    if (sinMigrar > 0) bloqueos.push(`${coleccion}: ${sinMigrar} documento(s) sin tarifasHabilitadas. Falta H1.`);
  }
  return bloqueos;
}

// ── Lectura de las versiones viejas ─────────────────────────────────────────────────

/** El instante de un idTarifa: sus 13 primeros dígitos (algunos tienen 14 o 15). */
export function instanteDeIdTarifa(clave: string): { instante: number; dia: string } | null {
  if (!/^\d{13,15}$/.test(clave)) return null;
  const instante = Number(clave.slice(0, 13));
  const dia = clasificarFecha(new Date(instante).toISOString()).dia;
  return dia ? { instante, dia } : null;
}

function leerLinajes(f: FuentesTarifas, mapeo: MapeoIds, hoy: string, s: Salida): Linaje[] {
  const linajes = new Map<string, Linaje>();
  const vistos = new Map<string, string>();

  for (const familia of FAMILIAS_TARIFA) {
    for (const vigente of [false, true]) {
      const coleccion = `${vigente ? 'tarifas' : 'historialTarifas'}${familia}`;
      for (const d of f.versiones[coleccion] ?? []) {
        const donde = `${coleccion}/${d.id}`;
        const clave = claveReferencia(d.data['idTarifa']);
        const momento = clave ? instanteDeIdTarifa(clave) : null;
        if (!clave || !momento || momento.dia < PRIMER_DIA_TARIFAS || momento.dia > hoy) {
          s.bloqueos.push(`${donde}: su idTarifa (${valorLegible(d.data['idTarifa'])}) no da un instante entre 2023 y hoy.`);
          continue;
        }
        const repetido = vistos.get(clave);
        if (repetido) {
          s.bloqueos.push(`${donde}: su idTarifa ${clave} es el mismo que el de ${repetido}.`);
          continue;
        }
        vistos.set(clave, donde);

        const duenia = DUENIA[familia];
        let entidad: string | null = null;
        let alcance: string | null = null;
        if (duenia) {
          const r = mapeo.resolver(duenia.tipo, d.data[duenia.campo]);
          if (r.estado !== 'resuelto') {
            s.bloqueos.push(`${donde}: su ${duenia.campo} (${valorLegible(d.data[duenia.campo])}) no resuelve contra el mapeo.`);
            continue;
          }
          entidad = r.id;
        }
        if (familia === 'EspChofer' || familia === 'EspProveedor') {
          const legado = d.data['idCliente'];
          if (legado !== 0 && legado !== undefined && legado !== null) {
            const r = mapeo.resolver('cliente', legado);
            if (r.estado !== 'resuelto') {
              s.bloqueos.push(`${donde}: su idCliente (${valorLegible(legado)}), que es el alcance, no resuelve contra el mapeo.`);
              continue;
            }
            alcance = r.id;
          }
        }

        const k = `${familia}|${entidad}|${alcance}`;
        const linaje = linajes.get(k) ?? { familia, entidad, alcance, versiones: [], descartadas: [], activo: false };
        linajes.set(k, linaje);
        linaje.versiones.push({
          donde, vigente, idTarifa: clave, instante: momento.instante, desde: momento.dia, hasta: null, data: d.data,
        });
      }
    }
  }
  return [...linajes.values()];
}

/** Último día con operaciones no descartadas que guardaron cada idTarifa. */
function ultimaOperacionPorTarifa(operaciones: DocLegado[], mapeo: MapeoIds): Map<string, string> {
  const descartadas = new Set(mapeo.entradas('operacion').filter(e => e.descartada).map(e => e.id));
  const ultima = new Map<string, string>();
  for (const { id, data } of operaciones) {
    const { dia } = clasificarFecha(data['fecha']);
    if (!dia || descartadas.has(id)) continue;
    for (const lado of ['cliente', 'chofer']) {
      const clave = claveReferencia(mapa(data[lado])['idTarifa']);
      if (clave && dia > (ultima.get(clave) ?? '')) ultima.set(clave, dia);
    }
  }
  return ultima;
}

/** Ordena, descarta las reemplazadas el mismo día y pone el fin de cada versión. */
function cerrarLinaje(l: Linaje, nombre: string, ultimaOp: Map<string, string>, s: Salida, informe: InformeTarifas): void {
  const orden = l.versiones.sort((a, b) => a.instante - b.instante);
  const quien = `${l.familia} (${nombre})`;
  l.versiones = [];
  for (let i = 0; i < orden.length; i++) {
    const v = orden[i];
    if (i + 1 < orden.length && orden[i + 1].instante === v.instante) {
      s.bloqueos.push(`${quien}: ${v.donde} y ${orden[i + 1].donde} tienen el mismo instante: no se puede saber cuál es la última.`);
    }
    if (i + 1 === orden.length || orden[i + 1].desde !== v.desde) l.versiones.push(v);
  }
  for (const v of orden) {
    if (l.versiones.includes(v)) continue;
    const reemplazo = l.versiones.find(x => x.desde === v.desde) as Version;
    l.descartadas.push({ version: v, reemplazo });
    informe.descartadas.push({ familia: l.familia, idTarifa: v.idTarifa, fecha: v.desde, reemplazadaPor: reemplazo.idTarifa });
    s.avisos.push(`${v.donde} (${quien}): se reemplazó el mismo día (${v.desde}). No se carga; queda ${reemplazo.donde}.`);
  }

  l.versiones.forEach((v, i) => { v.hasta = l.versiones[i + 1]?.desde ?? null; });
  const ultima = l.versiones[l.versiones.length - 1];
  const vigentes = l.versiones.filter(v => v.vigente);
  if (vigentes.length > 1 || (vigentes.length === 1 && !ultima.vigente)) {
    s.bloqueos.push(`${quien}: el documento vigente tiene que ser uno solo y el último del linaje. ` +
      `Vigentes: ${vigentes.map(v => v.donde).join(', ')}; el último es ${ultima.donde}.`);
  }
  l.activo = ultima.vigente;
  if (l.activo) return;

  // Sólo historial: dado de baja. Rige hasta la última operación que guardó CUALQUIERA de sus
  // versiones: el puntero de la ficha podía estar desactualizado (M11).
  const dias = orden.map(v => ultimaOp.get(v.idTarifa)).filter((d): d is string => !!d).sort();
  const ultimaOperacion = dias[dias.length - 1] ?? null;
  const minimo = sumarDias(ultima.desde, 1);
  const porOperacion = ultimaOperacion ? sumarDias(ultimaOperacion, 1) : minimo;
  ultima.hasta = porOperacion > minimo ? porOperacion : minimo;
  informe.dadosDeBaja.push({ familia: l.familia, nombre, fin: ultima.hasta, ultimaOperacion });
  s.avisos.push(`${quien}: sólo tiene historial. Se carga dado de baja el ${ultima.hasta} ` +
    `(${ultimaOperacion ? `última operación: ${ultimaOperacion}` : 'sin operaciones que lo referencien'}).`);
}

// ── Valores ─────────────────────────────────────────────────────────────────────────

/** Un importe. null → 0 con aviso, o bloqueo si la versión es la vigente. */
function importe(v: unknown, donde: string, vigente: boolean, s: Salida): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v === null && !vigente) s.avisos.push(`${donde}: es null en una versión histórica: queda 0.`);
  else s.bloqueos.push(`${donde}: no es un número (${valorLegible(v)}).`);
  return 0;
}

function parKm(v: unknown, donde: string, vigente: boolean, s: Salida): KmDistancia & AdicionalKmValores {
  const m = mapa(v);
  return {
    primerSector: importe(m['primerSector'], `${donde}.primerSector`, vigente, s),
    sectoresSiguientes: importe(m['sectoresSiguientes'], `${donde}.sectoresSiguientes`, vigente, s),
  };
}

const esCeroACero = (km: AdicionalKmValores): boolean => km.primerSector === 0 && km.sectoresSiguientes === 0;

/** Con el tramo en 0 y un primer sector, la app vieja dividía por cero.
 *  `admiteCero`: 0/0 es "no se cobra adicional por km" en las dos apps. Vale en la General y en la
 *  Especial; en la Personalizada no, porque ahí la vieja no miraba si el primer sector era 0. */
function revisarDistancia(km: KmDistancia, donde: string, vigente: boolean, admiteCero: boolean, s: Salida): void {
  if (km.primerSector > 0 && km.sectoresSiguientes > 0) return;
  if (admiteCero && esCeroACero(km)) {
    s.avisos.push(`${donde}: KmDistancia 0/0. No cobra adicional por km, en ninguna de las dos apps. Se carga así.`);
    return;
  }
  (vigente ? s.bloqueos : s.avisos).push(`${donde}: KmDistancia inválida (${valorLegible(km)}).`);
}

function porOrden(lista: unknown, donde: string, s: Salida): { orden: number; posicion: number; data: Mapa }[] {
  if (!Array.isArray(lista) || lista.length === 0) {
    s.bloqueos.push(`${donde}: no es una lista con elementos.`);
    return [];
  }
  const vistos = new Set<number>();
  const salida: { orden: number; posicion: number; data: Mapa }[] = [];
  lista.forEach((v, posicion) => {
    const orden = mapa(v)['orden'];
    if (typeof orden !== 'number' || !Number.isInteger(orden)) {
      s.bloqueos.push(`${donde}[${posicion}]: sin un orden válido (${valorLegible(orden)}).`);
    } else if (vistos.has(orden)) {
      s.bloqueos.push(`${donde}: el orden ${orden} está repetido.`);
    } else {
      vistos.add(orden);
      salida.push({ orden, posicion, data: v as Mapa });
    }
  });
  return salida.sort((a, b) => a.orden - b.orden);
}

/** El precio, el km y el acompañante de una versión General o Especial. */
interface ValoresLado {
  km: KmDistancia;
  acompaniante: number;
  categorias: Map<number, { valor: number; adicionalKm: AdicionalKmValores }>;
}

function valoresLado(v: Version, s: Salida): ValoresLado {
  const adicionales = mapa(v.data['adicionales']);
  const km = parKm(adicionales['KmDistancia'], `${v.donde} adicionales.KmDistancia`, v.vigente, s);
  revisarDistancia(km, v.donde, v.vigente, true, s);
  const categorias: ValoresLado['categorias'] = new Map(porOrden(v.data['cargasGenerales'], `${v.donde} cargasGenerales`, s).map(c => {
    const donde = `${v.donde} categoría ${c.orden}`;
    return [c.orden, {
      valor: importe(c.data['valor'], `${donde}, valor`, v.vigente, s),
      adicionalKm: parKm(c.data['adicionalKm'], `${donde}, adicionalKm`, v.vigente, s),
    }];
  }));
  const sinCobrar = [...categorias].filter(([, c]) => !esCeroACero(c.adicionalKm)).map(([orden]) => orden);
  if (esCeroACero(km) && sinCobrar.length > 0) {
    s.avisos.push(`${v.donde}: tiene adicionalKm cargado en la categoría ${sinCobrar.join(', ')} y no se cobra, por la KmDistancia 0/0.`);
  }
  return {
    km,
    acompaniante: importe(adicionales['acompaniante'], `${v.donde} adicionales.acompaniante`, v.vigente, s),
    categorias,
  };
}

/** Lo que las versiones de un linaje llevan igual: el encadenado, la vigencia y la firma. */
function encadenado(l: Linaje, i: number, id: (v: Version) => string) {
  const v = l.versiones[i];
  const activo = l.activo && i === l.versiones.length - 1;
  return {
    activo,
    vigenciaDesde: v.desde,
    versionAnteriorId: i === 0 ? null : id(l.versiones[i - 1]),
    fechaActualizacion: activo ? v.desde : v.hasta as string,
    actualizadoPor: ACTUALIZADO_POR,
  };
}

// ── General ─────────────────────────────────────────────────────────────────────────

type Lado = 'cliente' | 'chofer' | 'proveedor';
const LADOS: readonly Lado[] = ['cliente', 'chofer', 'proveedor'];
const FAMILIA_GENERAL: Record<Lado, FamiliaTarifa> = {
  cliente: 'GralCliente', chofer: 'GralChofer', proveedor: 'GralProveedor',
};

/** Los nombres de categoría por orden: los de `tarifasGralChofer` vigente (RD9). */
function nombresDeCategoria(chofer: Linaje, s: Salida): Map<number, string> {
  const ultima = chofer.versiones[chofer.versiones.length - 1];
  const nombres = new Map<number, string>();
  const lista = ultima.data['cargasGenerales'];
  for (const c of Array.isArray(lista) ? lista.map(mapa) : []) {
    const nombre = typeof c['nombre'] === 'string' ? c['nombre'].trim() : '';
    if (nombre === '') s.bloqueos.push(`${ultima.donde}: la categoría ${valorLegible(c['orden'])} no tiene nombre.`);
    else if ([...nombres.values()].includes(nombre)) s.bloqueos.push(`${ultima.donde}: el nombre "${nombre}" está repetido.`);
    else nombres.set(c['orden'] as number, nombre);
  }
  return nombres;
}

function versionAlDia(l: Linaje, dia: string): Version {
  const empezadas = l.versiones.filter(v => v.desde <= dia);
  return empezadas[empezadas.length - 1] ?? l.versiones[0];
}

function armarGeneral(
  lados: Record<Lado, Linaje>, nombres: Map<number, string>, s: Salida, informe: InformeTarifas,
): { docs: DocTarifa<TarifaDoc>[]; idsNuevos: Map<string, string[]> } {
  const valores = new Map<Version, ValoresLado>();
  for (const lado of LADOS) for (const v of lados[lado].versiones) valores.set(v, valoresLado(v, s));

  const fechas = [...new Set(LADOS.flatMap(l => lados[l].versiones.map(v => v.desde)))].sort();
  const idsNuevos = new Map<string, string[]>();
  const docs = fechas.map((fecha, i): DocTarifa<TarifaDoc> => {
    const id = idTarifaGeneral(fecha);
    const activo = i === fechas.length - 1;
    const v = { cliente: versionAlDia(lados.cliente, fecha), chofer: versionAlDia(lados.chofer, fecha), proveedor: versionAlDia(lados.proveedor, fecha) };
    for (const lado of LADOS) {
      idsNuevos.set(v[lado].idTarifa, [...(idsNuevos.get(v[lado].idTarifa) ?? []), id]);
      if (v[lado].desde > fecha) {
        s.avisos.push(`General del ${fecha}: el lado ${lado} todavía no tenía versión. Se usa la primera, del ${v[lado].desde}.`);
      }
    }
    informe.general.push({
      id, fecha,
      cambian: LADOS.filter(l => v[l].desde === fecha),
      sale: { cliente: v.cliente.idTarifa, chofer: v.chofer.idTarifa, proveedor: v.proveedor.idTarifa },
    });

    const [cli, cho, pro] = LADOS.map(l => valores.get(v[l]) as ValoresLado);
    const km = [cli, cho, pro].map(x => `${x.km.primerSector}/${x.km.sectoresSiguientes}`);
    if (new Set(km).size > 1) {
      (activo ? s.bloqueos : s.avisos).push(`General del ${fecha}: KmDistancia difiere entre los lados ` +
        `(cliente ${km[0]}, chofer ${km[1]}, proveedor ${km[2]}).${activo ? '' : ' Queda la de cliente.'}`);
    }
    const ordenes = [cli, cho, pro].map(x => [...x.categorias.keys()].join(','));
    if (new Set(ordenes).size > 1) {
      s.bloqueos.push(`General del ${fecha}: los lados no tienen las mismas categorías ` +
        `(cliente ${ordenes[0]}; chofer ${ordenes[1]}; proveedor ${ordenes[2]}).`);
    }
    const categorias: CategoriaTarifa[] = [];
    for (const [orden, c] of cli.categorias) {
      const [ch, pr] = [cho.categorias.get(orden), pro.categorias.get(orden)];
      const nombre = nombres.get(orden);
      if (!ch || !pr) continue; // ya es bloqueo
      if (!nombre) {
        s.bloqueos.push(`General del ${fecha}: la categoría ${orden} no está en la General de chofer vigente, de donde sale el nombre.`);
        continue;
      }
      categorias.push({
        orden, nombre, aCobrar: c.valor, aPagar: ch.valor, aPagarProveedor: pr.valor,
        adicionalKmACobrar: c.adicionalKm, adicionalKmAPagar: ch.adicionalKm, adicionalKmAPagarProveedor: pr.adicionalKm,
      });
    }
    return {
      id,
      data: {
        nivel: 'general', idEntidadDueño: null, nombre: 'General', modoTarifacion: 'categoria', kmDistancia: cli.km,
        secciones: [{ orden: 0, nombre: null, categorias }],
        acompanianteACobrar: cli.acompaniante, acompanianteAPagar: cho.acompaniante, acompanianteAPagarProveedor: pro.acompaniante,
        usaValoresProveedor: true,
        activo,
        vigenciaDesde: fecha,
        versionAnteriorId: i === 0 ? null : idTarifaGeneral(fechas[i - 1]),
        fechaActualizacion: activo ? fecha : fechas[i + 1],
        actualizadoPor: ACTUALIZADO_POR,
      },
    };
  });
  return { docs, idsNuevos };
}

// ── Especial ────────────────────────────────────────────────────────────────────────

/** RD26. El alta vieja guardaba todas las categorías y completaba con 0 las que el usuario no
 *  cargó. Con todas en 0 es una decisión (viaje sin costo), y con un adicional también. */
function esRelleno(c: CategoriaEspecial, todas: CategoriaEspecial[]): boolean {
  return c.valor === 0 && esCeroACero(c.adicionalKm as AdicionalKmValores) && todas.some(x => x.valor !== 0);
}

interface Quitadas {
  /** Id nuevo de la versión → el orden de las que se le quitaron. */
  porVersion: Map<string, Set<number>>;
  vigentes: number;
  versionesEnCero: number;
}

function armarEspecial(
  l: Linaje, nombre: string, nombres: Map<number, string>, s: Salida, informe: InformeTarifas, quitadas: Quitadas,
): DocTarifa<EspecialDoc>[] {
  const id = (v: Version) => idTarifaMigrada(l.familia, v.idTarifa);
  return l.versiones.map((v, i) => {
    const valores = valoresLado(v, s);
    const todas: CategoriaEspecial[] = [];
    for (const [orden, c] of valores.categorias) {
      const nombreCategoria = nombres.get(orden);
      if (nombreCategoria) todas.push({ orden, nombre: nombreCategoria, valor: c.valor, adicionalKm: c.adicionalKm });
      else s.bloqueos.push(`${v.donde} (${nombre}): la categoría ${orden} no existe en la General.`);
    }
    const relleno = todas.filter(c => esRelleno(c, todas));
    const categorias = todas.filter(c => !relleno.includes(c));
    const enCero = categorias.filter(c => c.valor === 0).map(c => c.nombre);
    if (relleno.length > 0) {
      quitadas.porVersion.set(id(v), new Set(relleno.map(c => c.orden)));
      if (v.vigente) quitadas.vigentes++;
    }
    if (enCero.length > 0 && enCero.length === todas.length) quitadas.versionesEnCero++;
    else if (enCero.length > 0) {
      s.avisos.push(`${v.donde} (${nombre}): ${enCero.join(', ')} en 0 con adicional por km cargado. No es relleno: se carga.`);
    }
    if (v.vigente) {
      informe.especialesVigentes.push({ id: id(v), nombre, quedan: categorias.map(c => c.nombre), quitadas: relleno.map(c => c.nombre) });
    }
    if (v.vigente && enCero.length > 0) informe.especialesVigentesEnCero.push({ id: id(v), nombre, categorias: enCero });
    return {
      id: id(v),
      data: {
        nivel: 'especial', entidadTipo: (DUENIA[l.familia] as { tipo: Lado }).tipo, idEntidadDueño: l.entidad as string,
        alcance: l.alcance ? { tipo: 'entidadCliente', idCliente: l.alcance } : { tipo: 'entidad' },
        nombre, modoTarifacion: 'categoria', kmDistancia: valores.km,
        secciones: [{ orden: 0, nombre: null, categorias }],
        adicionalAcompaniante: valores.acompaniante,
        ...encadenado(l, i, id),
      },
    };
  });
}

// ── Personalizada ───────────────────────────────────────────────────────────────────

/** El acompañante que cobraba la app vieja con esta Personalizada: el de la General de cada
 *  lado. Se toma el del último día en que rige la versión. */
function acompanianteDeLaGeneral(v: Version, lados: Record<Lado, Linaje>, hoy: string, nombre: string, s: Salida) {
  const ultimoDia = v.hasta ? sumarDias(v.hasta, -1) : hoy;
  const de = (lado: Lado, dia: string) => mapa(versionAlDia(lados[lado], dia).data['adicionales'])['acompaniante'];
  const valor = (lado: Lado) => {
    const x = de(lado, ultimoDia);
    return typeof x === 'number' ? x : 0; // lo que no es número ya es bloqueo o aviso en la General
  };
  for (const lado of LADOS) {
    const distintos = new Set([v.desde, ...lados[lado].versiones.map(x => x.desde).filter(d => d > v.desde && d <= ultimoDia)]
      .map(d => de(lado, d)));
    if (lado !== 'proveedor' && distintos.size > 1) {
      s.avisos.push(`${v.donde} (${nombre}): el acompañante de la General de ${lado} cambió mientras regía ` +
        `(${[...distintos].map(valorLegible).join(', ')}). Queda ${valor(lado)}, el del último día.`);
    }
  }
  if (valor('proveedor') !== valor('chofer')) {
    s.avisos.push(`${v.donde} (${nombre}): el acompañante de un chofer de proveedor era ${valor('proveedor')} y el de uno ` +
      `directo ${valor('chofer')}. La Personalizada guarda uno solo para los dos: queda ${valor('chofer')}.`);
  }
  return { cobrar: valor('cliente'), pagar: valor('chofer') };
}

function armarPersonalizada(l: Linaje, nombre: string, lados: Record<Lado, Linaje>, hoy: string, s: Salida): DocTarifa<TarifaDoc>[] {
  const id = (v: Version) => idTarifaMigrada(l.familia, v.idTarifa);
  return l.versiones.map((v, i) => {
    const distancia = mapa(v.data['adicionales'])['KmDistancia'];
    const usaKm = v.data['adKmboolean'] === true && esMapa(v.data['adicionales']);
    let kmDistancia: KmDistancia | null = null;
    if (usaKm) {
      kmDistancia = parKm(distancia, `${v.donde} adicionales.KmDistancia`, v.vigente, s);
      revisarDistancia(kmDistancia, v.donde, v.vigente, false, s);
    } else if (typeof mapa(distancia)['primerSector'] === 'number' && (mapa(distancia)['primerSector'] as number) > 0) {
      s.avisos.push(`${v.donde} (${nombre}): tiene KmDistancia cargada y adKmboolean en ${valorLegible(v.data['adKmboolean'])}. ` +
        'La app vieja no cobraba el adicional: no se carga.');
    }

    const secciones = porOrden(v.data['secciones'], `${v.donde} secciones`, s).map((sec): Seccion<CategoriaTarifa> => {
      const dondeSec = `${v.donde} sección ${sec.orden}`;
      const descripcion = typeof sec.data['descripcion'] === 'string' ? sec.data['descripcion'].trim() : '';
      const categorias = porOrden(sec.data['categorias'], `${dondeSec} categorias`, s).map((c): CategoriaTarifa => {
        const donde = `${dondeSec} categoría ${c.orden}`;
        const nombreCat = typeof c.data['nombre'] === 'string' ? c.data['nombre'].trim() : '';
        if (nombreCat === '') (v.vigente ? s.bloqueos : s.avisos).push(`${donde}: sin nombre.`);
        // La app vieja busca el precio por orden y el adicional por posición.
        if (usaKm && (c.orden !== c.posicion + 1 || sec.orden !== sec.posicion + 1)) {
          s.avisos.push(`${donde}: su orden no es su posición. La app vieja le cobraba el adicional por km de otra categoría.`);
        }
        const adicional = (campo: string) => {
          const m = mapa(c.data[campo]);
          return parKm({ primerSector: m['primerSector'] ?? 0, sectoresSiguientes: m['sectoresSiguientes'] ?? 0 }, `${donde}, ${campo}`, v.vigente, s);
        };
        return {
          orden: c.orden, nombre: nombreCat,
          aCobrar: importe(c.data['aCobrar'], `${donde}, aCobrar`, v.vigente, s),
          aPagar: importe(c.data['aPagar'], `${donde}, aPagar`, v.vigente, s),
          ...(usaKm ? { adicionalKmACobrar: adicional('adicionalKmACobrar'), adicionalKmAPagar: adicional('adicionalKmAPagar') } : {}),
        };
      });
      return { orden: sec.orden, nombre: descripcion || null, categorias };
    });

    const acompaniante = acompanianteDeLaGeneral(v, lados, hoy, nombre, s);
    return {
      id: id(v),
      data: {
        nivel: 'personalizada', idEntidadDueño: l.entidad, nombre, modoTarifacion: 'categoria', kmDistancia, secciones,
        acompanianteACobrar: acompaniante.cobrar, acompanianteAPagar: acompaniante.pagar, usaValoresProveedor: false,
        ...encadenado(l, i, id),
      },
    };
  });
}

// ── Nombres y niveles habilitados ───────────────────────────────────────────────────

/** Razón social, o apellido y nombre, por tipo e id. '' si falta. */
function nombresDeEntidades(f: FuentesTarifas): Record<Lado, Map<string, string>> {
  const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const razonSocial = (d: DocLegado): [string, string] => [d.id, texto(d.data['razonSocial'])];
  return {
    cliente: new Map(f.clientes.map(razonSocial)),
    proveedor: new Map(f.proveedores.map(razonSocial)),
    chofer: new Map(f.choferes.map((d): [string, string] => {
      const p = mapa(d.data['datosPersonales']);
      return [d.id, `${texto(p['apellido'])} ${texto(p['nombre'])}`.trim()];
    })),
  };
}

function nombreDeTarifa(l: Linaje, entidades: Record<Lado, Map<string, string>>, s: Salida): string {
  const duenia = DUENIA[l.familia];
  if (!duenia) return 'General';
  const partes = [entidades[duenia.tipo].get(l.entidad as string) ?? ''];
  if (l.alcance) partes.push(entidades.cliente.get(l.alcance) ?? '');
  if (partes.includes('')) s.bloqueos.push(`${l.familia} de ${l.entidad}: falta el nombre de la entidad o el del cliente de su alcance.`);
  return `${l.familia === 'PersCliente' ? 'Personalizada' : 'Especial'} ${partes.join(' - ')}`;
}

/** El validador de los formularios no admite dos tarifas activas de una entidad con el mismo
 *  nombre. */
function revisarNombres(docs: { data: TarifaDoc | EspecialDoc }[], s: Salida): void {
  const vistos = new Set<string>();
  for (const { data } of docs.filter(d => d.data.activo)) {
    const entidad = data.nivel === 'especial' ? data.entidadTipo : data.nivel;
    const clave = `${entidad}|${data.idEntidadDueño}|${data.nombre.trim().toLowerCase()}`;
    if (vistos.has(clave)) s.bloqueos.push(`Hay dos tarifas activas "${data.nombre}" de la misma entidad.`);
    vistos.add(clave);
  }
}

function avisosDeNiveles(f: FuentesTarifas, linajes: Linaje[], entidades: Record<Lado, Map<string, string>>, s: Salida): number {
  let avisados = 0;
  for (const [tipo, docs] of [['cliente', f.clientes], ['chofer', f.choferes], ['proveedor', f.proveedores]] as const) {
    for (const d of docs) {
      const habilitadas = d.data['tarifasHabilitadas'];
      const niveles = Array.isArray(habilitadas) ? habilitadas.map(h => mapa(h)['nivel']) : [];
      const quien = `${tipo} ${entidades[tipo].get(d.id) || d.id}`;
      for (const nivel of ['especial', 'personalizada'] as const) {
        const tiene = linajes.some(l => l.activo && l.entidad === d.id && DUENIA[l.familia]?.tipo === tipo
          && (l.familia === 'PersCliente') === (nivel === 'personalizada'));
        if (tiene === niveles.includes(nivel)) continue;
        avisados++;
        s.avisos.push(tiene
          ? `${quien}: tiene una tarifa ${nivel} vigente y su nivel habilitado es ` +
            `${habilitadas === null ? 'el que hereda del proveedor' : niveles.map(String).join(', ') || 'ninguno'}: no se le va a aplicar.`
          : `${quien}: tiene habilitado el nivel ${nivel} y ninguna tarifa ${nivel} vigente: no se le va a poder cargar una operación.`);
      }
      const activos = linajes.filter(l => l.activo && l.entidad === d.id && DUENIA[l.familia]?.tipo === tipo && l.familia !== 'PersCliente');
      if (activos.length > 1) {
        s.avisos.push(`${quien}: tiene ${activos.length} Especiales vigentes con distinto alcance. La app vieja usaba siempre la primera; ` +
          'la nueva usa la del cliente de la operación y, si no hay, la que no tiene cliente.');
      }
    }
  }
  return avisados;
}

/** Entidades con el nivel especial y sin la General cuya Especial vigente no alcanza a todo, con el
 *  criterio de `ValoresTarifaService.listarCandidatosLado`. */
function especialesParciales(
  f: FuentesTarifas, especiales: DocTarifa<EspecialDoc>[], nombres: Map<number, string>, entidades: Record<Lado, Map<string, string>>,
): InformeTarifas['entidadesConEspecialParcial'] {
  const parciales: InformeTarifas['entidadesConEspecialParcial'] = [];
  for (const [tipo, docs] of [['cliente', f.clientes], ['chofer', f.choferes], ['proveedor', f.proveedores]] as const) {
    for (const d of docs) {
      const habilitadas = d.data['tarifasHabilitadas'];
      const niveles = Array.isArray(habilitadas) ? habilitadas.map(h => mapa(h)['nivel']) : [];
      const suyas = especiales.map(e => e.data).filter(e => e.activo && e.entidadTipo === tipo && e.idEntidadDueño === d.id);
      // Sin ninguna vigente ya lo dice avisosDeNiveles.
      if (!niveles.includes('especial') || niveles.includes('general') || suyas.length === 0) continue;
      const nombreAlcance = (e: EspecialDoc) => (e.alcance.tipo === 'entidadCliente' ? entidades.cliente.get(e.alcance.idCliente) ?? e.alcance.idCliente : null);
      const motivos: string[] = [];
      if (suyas.every(e => nombreAlcance(e) !== null)) motivos.push(`sólo vale con ${suyas.map(nombreAlcance).join(', ')}`);
      for (const e of suyas) {
        const cargadas = new Set(e.secciones.flatMap(x => x.categorias).map(c => c.orden));
        const faltan = [...nombres].filter(([orden]) => !cargadas.has(orden)).map(([, nombre]) => nombre);
        const alcance = nombreAlcance(e);
        if (faltan.length > 0) motivos.push(`${alcance ? `con ${alcance}, ` : ''}sin ${faltan.join(', ')}`);
      }
      if (motivos.length > 0) {
        parciales.push({ tipo, id: d.id, nombre: entidades[tipo].get(d.id) || d.id, activa: d.data['activo'] !== false, motivos });
      }
    }
  }
  return parciales;
}

/** Las operaciones que se migran y cuya referencia (RD24) cae en una Especial a la que se le quitó
 *  la categoría de su vehículo. Sólo cuenta: la referencia la pone H5. */
function medirImpacto(
  operaciones: DocLegado[], mapeo: MapeoIds, tarifas: MapeoTarifas, quitadas: Quitadas, s: Salida,
): { impacto: InformeTarifas['impactoRelleno']; sinEvaluar: number } {
  const vacio = (): ImpactoRelleno => ({ operaciones: 0, abiertas: 0, sinLiquidar: 0, conTarifaBase: 0 });
  const impacto = { cliente: vacio(), chofer: vacio() };
  let sinEvaluar = 0;
  const descartadas = new Set(mapeo.entradas('operacion').filter(e => e.descartada).map(e => e.id));
  for (const { id, data } of operaciones) {
    if (descartadas.has(id)) continue;
    const { dia } = clasificarFecha(data['fecha']);
    const catOrden = catOrdenDeOperacion(data);
    const cliente = mapeo.resolver('cliente', mapa(data['cliente'])['idCliente']);
    for (const lado of ['cliente', 'chofer'] as const) {
      const snapshot = mapa(data[lado]);
      if (nivelDelLado(data['tarifaTipo'], snapshot['tarifaTipo']) !== 'especial') continue;
      const deProveedor = lado === 'chofer' && snapshot['idProveedor'] !== 0;
      const entidad = lado === 'cliente' ? cliente
        : deProveedor ? mapeo.resolver('proveedor', snapshot['idProveedor']) : mapeo.resolver('chofer', snapshot['idChofer']);
      const r = dia && catOrden !== null && cliente.estado === 'resuelto' && entidad.estado === 'resuelto'
        ? resolverReferencia(tarifas, {
          lado: deProveedor ? 'proveedor' : lado, nivel: 'especial', entidad: entidad.id, cliente: cliente.id,
          idTarifaRegistrada: snapshot['idTarifa'], fecha: dia, catOrden,
        })
        : null;
      if (!r || r.estado === 'sinVersion') {
        sinEvaluar++;
        continue;
      }
      if (r.motivo !== 'sinCategoria' || !quitadas.porVersion.get(r.especial)?.has(catOrden as number)) continue;
      const estado = mapa(data['estado']);
      const x = impacto[lado];
      x.operaciones++;
      if (estado['abierta'] === true) x.abiertas++;
      if (estado['facturada'] !== true && estado[lado === 'cliente' ? 'facCliente' : 'facChofer'] !== true) x.sinLiquidar++;
      if ((mapa(mapa(data['valores'])[lado])['tarifaBase'] ?? 0) !== 0) x.conTarifaBase++;
    }
  }
  if (impacto.cliente.operaciones + impacto.chofer.operaciones > 0) {
    const de = (lado: 'cliente' | 'chofer') => {
      const x = impacto[lado];
      return `lado ${lado}, ${x.operaciones} (${x.abiertas} abiertas, ${x.sinLiquidar} sin liquidar, ${x.conTarifaBase} con tarifa base distinta de 0)`;
    };
    s.avisos.push('Operaciones cuya Especial perdió la categoría de su vehículo, que la app vieja valorizó en 0: ' +
      `${de('cliente')}; ${de('chofer')}. H5 les pone la General de la fecha y conserva sus valores.`);
  }
  if (sinEvaluar > 0) {
    s.avisos.push(`${sinEvaluar} lado(s) de operaciones de nivel especial no se pudieron evaluar: les falta la entidad, la categoría ` +
      'del vehículo o una versión que corresponda a la fecha.');
  }
  return { impacto, sinEvaluar };
}

// ── Armado ──────────────────────────────────────────────────────────────────────────

export function armarTarifas(f: FuentesTarifas, mapeo: MapeoIds, hoy: string): ArmadoTarifas {
  const s: Salida = { avisos: [], bloqueos: [] };
  const sinImpacto = { operaciones: 0, abiertas: 0, sinLiquidar: 0, conTarifaBase: 0 };
  const informe: InformeTarifas = {
    general: [], descartadas: [], dadosDeBaja: [], especialesVigentes: [], especialesVigentesEnCero: [],
    entidadesConEspecialParcial: [], impactoRelleno: { cliente: sinImpacto, chofer: sinImpacto },
  };
  const vacio = (): ArmadoTarifas => ({ tarifas: [], especiales: [], mapeo: [], conteos: {}, ...s, informe });

  const linajes = leerLinajes(f, mapeo, hoy, s);
  const entidades = nombresDeEntidades(f);
  const ultimaOp = ultimaOperacionPorTarifa(f.operaciones, mapeo);
  const nombreDe = new Map(linajes.map(l => [l, nombreDeTarifa(l, entidades, s)]));
  for (const l of linajes) cerrarLinaje(l, nombreDe.get(l) as string, ultimaOp, s, informe);

  const lados = {} as Record<Lado, Linaje>;
  for (const lado of LADOS) {
    const l = linajes.find(x => x.familia === FAMILIA_GENERAL[lado]);
    if (l?.activo) lados[lado] = l;
    else s.bloqueos.push(`${FAMILIA_GENERAL[lado]}: no tiene un documento vigente. Sin la General de los tres lados no se arma nada.`);
  }
  if (LADOS.some(l => !lados[l])) return vacio();

  const nombres = nombresDeCategoria(lados.chofer, s);
  const general = armarGeneral(lados, nombres, s, informe);
  const deFamilia = (...familias: FamiliaTarifa[]) => linajes.filter(l => familias.includes(l.familia));
  const quitadas: Quitadas = { porVersion: new Map(), vigentes: 0, versionesEnCero: 0 };
  const especiales = deFamilia('EspCliente', 'EspChofer', 'EspProveedor')
    .flatMap(l => armarEspecial(l, nombreDe.get(l) as string, nombres, s, informe, quitadas));
  const personalizadas = deFamilia('PersCliente')
    .flatMap(l => armarPersonalizada(l, nombreDe.get(l) as string, lados, hoy, s));
  const docs = [...general.docs, ...personalizadas, ...especiales];
  revisarNombres(docs, s);
  const nivelesPorRevisar = avisosDeNiveles(f, linajes, entidades, s);

  const mapeoTarifas = linajes.flatMap((l): EntradaMapeoTarifa[] => {
    const comun = { familia: l.familia, entidad: l.entidad, alcance: l.alcance };
    return [
      ...l.versiones.map(v => ({
        ...comun, idTarifa: v.idTarifa, descartada: false, reemplazadaPor: null, desde: v.desde, hasta: v.hasta,
        idsNuevos: DUENIA[l.familia] ? [idTarifaMigrada(l.familia, v.idTarifa)] : general.idsNuevos.get(v.idTarifa) as string[],
      })),
      ...l.descartadas.map(({ version, reemplazo }) => ({
        ...comun, idTarifa: version.idTarifa, descartada: true, reemplazadaPor: reemplazo.idTarifa,
        desde: version.desde, hasta: reemplazo.desde, idsNuevos: [],
      })),
    ];
  }).sort((a, b) => a.idTarifa.localeCompare(b.idTarifa));

  informe.entidadesConEspecialParcial = especialesParciales(f, especiales, nombres, entidades);
  const { impacto, sinEvaluar } = medirImpacto(f.operaciones, mapeo, new MapeoTarifas(mapeoTarifas, versionesMapeadas(docs)), quitadas, s);
  informe.impactoRelleno = impacto;

  const conteos: Record<string, number> = {
    versionesViejas: COLECCIONES_VERSIONES_TARIFA.reduce((n, c) => n + (f.versiones[c]?.length ?? 0), 0),
    general_versiones: general.docs.length,
    especial_versiones: especiales.length,
    personalizada_versiones: personalizadas.length,
  };
  for (const familia of FAMILIAS_TARIFA) {
    const suyos = deFamilia(familia);
    conteos[`${familia}_versionesCargadas`] = suyos.reduce((n, l) => n + l.versiones.length, 0);
    conteos[`${familia}_linajes`] = suyos.length;
  }
  conteos['descartadasMismoDia'] = informe.descartadas.length;
  conteos['linajesDadosDeBaja'] = informe.dadosDeBaja.length;
  conteos['relleno_categoriasQuitadas'] = [...quitadas.porVersion.values()].reduce((n, q) => n + q.size, 0);
  conteos['relleno_versionesAfectadas'] = quitadas.porVersion.size;
  conteos['relleno_vigentesAfectadas'] = quitadas.vigentes;
  conteos['especial_versionesEnterasEnCero'] = quitadas.versionesEnCero;
  conteos['especialesVigentesConCategoriasEnCero'] = informe.especialesVigentesEnCero.length;
  conteos['entidadesConEspecialParcial'] = informe.entidadesConEspecialParcial.length;
  for (const lado of ['cliente', 'chofer'] as const) {
    conteos[`relleno_${lado}_operaciones`] = impacto[lado].operaciones;
    conteos[`relleno_${lado}_abiertas`] = impacto[lado].abiertas;
    conteos[`relleno_${lado}_sinLiquidar`] = impacto[lado].sinLiquidar;
  }
  conteos['relleno_ladosSinEvaluar'] = sinEvaluar;
  conteos['entidadesConNivelPorRevisar'] = nivelesPorRevisar;
  conteos['entradasDelMapeo'] = mapeoTarifas.length;

  return { tarifas: [...general.docs, ...personalizadas], especiales, mapeo: mapeoTarifas, conteos, ...s, informe };
}
