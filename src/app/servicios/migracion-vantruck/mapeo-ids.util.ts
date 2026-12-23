/* Herramientas de la migración a Vantruck — H0, el mapeo de ids legados (RD10): puro.
 *
 * Arma, desde los documentos del modelo viejo ya leídos, la tabla id legado → id de
 * documento por tipo (cliente, chofer, proveedor, operación), con:
 * - las operaciones que 4.8 descarta por `fecha`, marcadas con su motivo y con la fecha de
 *   referencia de ESTA corrida (se guarda; 4.8 lee las marcas);
 * - los choferes que ya no existen y se recrean como inactivos (RD16), con su id derivado y
 *   la operación de la que H1 va a sacar sus datos;
 * - los legajos huérfanos: los que engancha un recreado y los que no se migran;
 * - la revisión de que cada referencia de las colecciones que viajan resuelva contra el
 *   mapeo. Lo que no resuelve es un BLOQUEO, salvo tres casos conocidos que son AVISO.
 *
 * No lee ni escribe: lo llama `HerramientaMapeoService`. */

import { clasificarFecha, MotivoDescarte, motivoDescarte } from './fecha-legada.util';
import { idChoferRecreado, textoIdLegado } from './ids-derivados.util';

export type TipoMapeo = 'cliente' | 'chofer' | 'proveedor' | 'operacion';
export const TIPOS_MAPEO: readonly TipoMapeo[] = ['cliente', 'chofer', 'proveedor', 'operacion'];

export interface EntradaMapeo {
  /** Id legado como texto (el número, sin decimales). */
  legado: string;
  /** Id de documento en el destino. */
  id: string;
  /** Sólo operaciones: 4.8 la descarta, por este motivo. */
  descartada?: MotivoDescarte;
  /** Sólo choferes: no existe en `choferes` y H1 lo recrea (RD16). */
  recreado?: { idOperacionFuente: string };
}

export interface DocLegado {
  id: string;
  data: Record<string, unknown>;
}

export interface FuentesMapeo {
  clientes: DocLegado[];
  choferes: DocLegado[];
  proveedores: DocLegado[];
  operaciones: DocLegado[];
  legajos: DocLegado[];
  vendedores: DocLegado[];
  noOperativo: DocLegado[];
  resumenLiq: DocLegado[];
  proforma: DocLegado[];
  tarifasEventuales: DocLegado[];
  /** Colección de versiones de tarifa → sus documentos (las 14: 7 vigentes y 7 historiales). */
  versionesTarifa: Record<string, DocLegado[]>;
}

export interface ChoferRecreado {
  legado: string;
  id: string;
  idOperacionFuente: string;
  /** Operaciones no descartadas que lo referencian. */
  operaciones: number;
}

export interface LegajoHuerfano {
  idLegajo: string;
  idChoferLegado: string | null;
}

export interface ResultadoMapeo {
  fechaReferencia: string;
  entradas: Record<TipoMapeo, EntradaMapeo[]>;
  choferesRecreados: ChoferRecreado[];
  legajosEnganchados: LegajoHuerfano[];
  legajosNoMigrados: LegajoHuerfano[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
}

/** Las 7 familias del tarifario viejo; cada una con su colección vigente y su historial. */
export const FAMILIAS_TARIFA = [
  'GralChofer', 'GralCliente', 'GralProveedor',
  'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente',
] as const;

export const COLECCIONES_VERSIONES_TARIFA: readonly string[] = FAMILIAS_TARIFA.flatMap(f => [
  `tarifas${f}`, `historialTarifas${f}`,
]);

/** Tipo de la entidad dueña de cada familia; las Generales no tienen dueña. */
const DUENIA_DE_FAMILIA: Partial<Record<string, 'cliente' | 'chofer' | 'proveedor'>> = {
  EspChofer: 'chofer', EspCliente: 'cliente', EspProveedor: 'proveedor', PersCliente: 'cliente',
};
/** Familias cuyo `idCliente` distinto de 0 es alcance (`entidadCliente`), no dueña. */
const CON_ALCANCE_CLIENTE = ['EspChofer', 'EspProveedor'];

const CAMPO_LEGADO: Record<TipoMapeo, string> = {
  cliente: 'idCliente', chofer: 'idChofer', proveedor: 'idProveedor', operacion: 'idOperacion',
};
const COLECCION_DE_TIPO: Record<TipoMapeo, keyof FuentesMapeo> = {
  cliente: 'clientes', chofer: 'choferes', proveedor: 'proveedores', operacion: 'operaciones',
};

function familiaDe(coleccion: string): string | null {
  const m = /^(?:historialTarifas|tarifas)(.+)$/.exec(coleccion);
  return m && (FAMILIAS_TARIFA as readonly string[]).includes(m[1]) ? m[1] : null;
}

/** La clave de una referencia: un número entero distinto de 0, o su texto de dígitos. */
export function claveReferencia(v: unknown): string | null {
  if (typeof v === 'number') return textoIdLegado(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim()) && !/^-?0+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) ? String(n) : null;
  }
  return null;
}

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
}

function textoNoVacio(v: unknown): boolean {
  if (typeof v === 'string') return v.trim() !== '';
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0;
  return false;
}

/** idOperacion legado como número, para desempatar (16 dígitos entran en un entero seguro). */
function numeroDeId(legado: string): number {
  return Number(legado);
}

export function armarMapeo(fuentes: FuentesMapeo, fechaReferencia: string): ResultadoMapeo {
  const bloqueos: string[] = [];
  const avisos: string[] = [];
  const entradas: Record<TipoMapeo, EntradaMapeo[]> = { cliente: [], chofer: [], proveedor: [], operacion: [] };
  /** tipo → legado → entrada (para resolver referencias). */
  const indice: Record<TipoMapeo, Map<string, EntradaMapeo>> = {
    cliente: new Map(), chofer: new Map(), proveedor: new Map(), operacion: new Map(),
  };
  /** Ids legados repetidos dentro de un tipo: ya son bloqueo, y no son "faltantes". */
  const ambiguos: Record<TipoMapeo, Set<string>> = {
    cliente: new Set(), chofer: new Set(), proveedor: new Set(), operacion: new Set(),
  };

  // ── a) Mapeo id legado → id de documento ─────────────────────────────────────────
  for (const tipo of TIPOS_MAPEO) {
    const campo = CAMPO_LEGADO[tipo];
    const coleccion = COLECCION_DE_TIPO[tipo];
    const docs = fuentes[coleccion] as DocLegado[];
    const porLegado = new Map<string, string[]>();
    for (const d of docs) {
      const legado = textoIdLegado(d.data[campo]);
      if (!legado) {
        bloqueos.push(`${coleccion}/${d.id}: sin campo legado válido (${campo} = ${JSON.stringify(d.data[campo]) ?? 'ausente'}; tiene que ser un número entero distinto de 0).`);
        continue;
      }
      const ids = porLegado.get(legado) ?? [];
      ids.push(d.id);
      porLegado.set(legado, ids);
    }
    for (const [legado, ids] of porLegado) {
      if (ids.length > 1) {
        bloqueos.push(`${coleccion}: ${campo} ${legado} repetido en ${ids.length} documentos (${ids.join(', ')}). Un id ambiguo resuelve a cualquiera de los dos: se frena y se decide.`);
        ambiguos[tipo].add(legado);
        continue;
      }
      const entrada: EntradaMapeo = { legado, id: ids[0] };
      entradas[tipo].push(entrada);
      indice[tipo].set(legado, entrada);
    }
  }

  // ── b) Operaciones descartadas por fecha (4.8) ──────────────────────────────────
  const datosOp = new Map<string, Record<string, unknown>>(fuentes.operaciones.map(d => [d.id, d.data]));
  const descartesPorMotivo: Record<MotivoDescarte, number> = {
    fechaNoInterpretable: 0, anteriorAlInicio: 0, posteriorALaReferencia: 0,
  };
  for (const e of entradas.operacion) {
    const motivo = motivoDescarte(datosOp.get(e.id)?.['fecha'], fechaReferencia);
    if (motivo) {
      e.descartada = motivo;
      descartesPorMotivo[motivo]++;
    }
  }
  /** Las operaciones que se migran: en el mapeo y sin marca de descarte. */
  const opsMigradas = entradas.operacion.filter(e => !e.descartada);

  // ── c) Choferes a recrear (RD16) ─────────────────────────────────────────────────
  // Los idChofer de operaciones migradas que no están en `choferes`. La operación fuente es
  // la más reciente por fecha; a igual fecha, la de idOperacion mayor.
  const faltantes = new Map<string, { fuente: EntradaMapeo; dia: string; operaciones: number }>();
  for (const e of opsMigradas) {
    const data = datosOp.get(e.id) ?? {};
    const clave = claveReferencia(obj(data['chofer'])['idChofer']);
    if (!clave || indice.chofer.has(clave) || ambiguos.chofer.has(clave)) continue;
    const dia = clasificarFecha(data['fecha']).dia ?? '';
    const actual = faltantes.get(clave);
    if (!actual) {
      faltantes.set(clave, { fuente: e, dia, operaciones: 1 });
      continue;
    }
    actual.operaciones++;
    const masReciente = dia > actual.dia || (dia === actual.dia && numeroDeId(e.legado) > numeroDeId(actual.fuente.legado));
    if (masReciente) {
      actual.fuente = e;
      actual.dia = dia;
    }
  }
  const idsDeChoferes = new Set(fuentes.choferes.map(d => d.id));
  const choferesRecreados: ChoferRecreado[] = [];
  for (const [legado, f] of [...faltantes].sort(([a], [b]) => a.localeCompare(b))) {
    const id = idChoferRecreado(legado);
    const choferOp = obj(datosOp.get(f.fuente.id)?.['chofer']);
    const faltan = ['nombre', 'apellido', 'cuit'].filter(k => !textoNoVacio(choferOp[k]));
    if (faltan.length > 0) {
      bloqueos.push(`Chofer a recrear ${legado}: su operación fuente (operaciones/${f.fuente.id}) no trae ${faltan.join(', ')} en el chofer. H1 no tiene de dónde sacar los datos personales.`);
    }
    if (idsDeChoferes.has(id)) {
      bloqueos.push(`Chofer a recrear ${legado}: el id derivado ${id} ya existe en choferes.`);
    }
    const entrada: EntradaMapeo = { legado, id, recreado: { idOperacionFuente: f.fuente.id } };
    entradas.chofer.push(entrada);
    indice.chofer.set(legado, entrada);
    choferesRecreados.push({ legado, id, idOperacionFuente: f.fuente.id, operaciones: f.operaciones });
  }

  // ── d) Legajos huérfanos ─────────────────────────────────────────────────────────
  const legajosEnganchados: LegajoHuerfano[] = [];
  const legajosNoMigrados: LegajoHuerfano[] = [];
  for (const d of fuentes.legajos) {
    const clave = claveReferencia(d.data['idChofer']);
    if (clave && ambiguos.chofer.has(clave)) continue; // ya es bloqueo en (a)
    const chofer = clave ? indice.chofer.get(clave) : undefined;
    if (chofer && !chofer.recreado) continue;
    const huerfano = { idLegajo: d.id, idChoferLegado: clave };
    if (chofer) legajosEnganchados.push(huerfano);
    else {
      legajosNoMigrados.push(huerfano);
      avisos.push(`legajos/${d.id}: su idChofer (${clave ?? 'sin id'}) no resuelve ni a un chofer ni a un recreado. No se migra.`);
    }
  }

  // ── e) Referencias ───────────────────────────────────────────────────────────────
  let referenciasRevisadas = 0;
  let eventualesSinOperacion = 0;
  let liqSinOperacion = 0;

  /** Una referencia que tiene que resolver. `opcional`: 0 o ausente no es referencia. */
  function revisar(tipo: TipoMapeo, valor: unknown, donde: string, opcional = false): EntradaMapeo | null {
    const clave = claveReferencia(valor);
    if (!clave) {
      if (opcional && (valor === 0 || valor === undefined || valor === null || valor === '0')) return null;
      bloqueos.push(`${donde}: ${CAMPO_LEGADO[tipo]} ausente o inválido (${JSON.stringify(valor) ?? 'ausente'}).`);
      return null;
    }
    referenciasRevisadas++;
    if (ambiguos[tipo].has(clave)) {
      bloqueos.push(`${donde}: ${CAMPO_LEGADO[tipo]} ${clave} es ambiguo (repetido en ${COLECCION_DE_TIPO[tipo]}).`);
      return null;
    }
    const e = indice[tipo].get(clave);
    if (!e) bloqueos.push(`${donde}: ${CAMPO_LEGADO[tipo]} ${clave} no resuelve contra el mapeo de ${tipo}.`);
    return e ?? null;
  }

  // Operaciones migradas: cliente, chofer y proveedor del chofer.
  for (const e of opsMigradas) {
    const data = datosOp.get(e.id) ?? {};
    const donde = `operaciones/${e.id}`;
    revisar('cliente', obj(data['cliente'])['idCliente'], donde);
    revisar('chofer', obj(data['chofer'])['idChofer'], donde);
    revisar('proveedor', obj(data['chofer'])['idProveedor'], donde, true);
  }

  // resumenLiq y proforma: la entidad según `tipo`, y las operaciones.
  for (const [coleccion, docs] of [['resumenLiq', fuentes.resumenLiq], ['proforma', fuentes.proforma]] as const) {
    for (const d of docs) {
      const donde = `${coleccion}/${d.id}`;
      const tipo = d.data['tipo'];
      if (tipo === 'cliente' || tipo === 'chofer' || tipo === 'proveedor') {
        revisar(tipo, obj(d.data['entidad'])['id'], `${donde} (entidad)`);
      } else {
        bloqueos.push(`${donde}: tipo "${String(tipo)}" fuera de cliente, chofer o proveedor.`);
      }
      const ops = d.data['operaciones'];
      if (!Array.isArray(ops)) {
        bloqueos.push(`${donde}: sin arreglo de operaciones.`);
        continue;
      }
      for (const v of ops) {
        const clave = claveReferencia(v);
        if (!clave) {
          bloqueos.push(`${donde}: referencia de operación vacía o inválida (${JSON.stringify(v)}).`);
          continue;
        }
        referenciasRevisadas++;
        if (ambiguos.operacion.has(clave)) {
          bloqueos.push(`${donde}: la operación ${clave} es ambigua (idOperacion repetido).`);
          continue;
        }
        const op = indice.operacion.get(clave);
        if (!op) {
          if (coleccion === 'resumenLiq') {
            liqSinOperacion++;
            avisos.push(`${donde}: la operación ${clave} no existe (rareza conocida de 4.10: la liquidación se migra sin ese renglón).`);
          } else {
            bloqueos.push(`${donde}: la operación ${clave} no existe.`);
          }
        } else if (op.descartada) {
          bloqueos.push(`${donde}: referencia a la operación ${clave}, que 4.8 descarta por fecha (${op.descartada}). Ninguna descartada debería estar en una liquidación (M3-5).`);
        }
      }
    }
  }

  // tarifasEventuales: entidades y operación.
  for (const d of fuentes.tarifasEventuales) {
    const donde = `tarifasEventuales/${d.id}`;
    revisar('cliente', d.data['idCliente'], donde);
    revisar('chofer', d.data['idChofer'], donde);
    revisar('proveedor', d.data['idProveedor'], donde, true);
    const clave = claveReferencia(d.data['idOperacion']);
    const op = clave ? indice.operacion.get(clave) : undefined;
    if (clave) referenciasRevisadas++;
    if (clave && ambiguos.operacion.has(clave)) {
      bloqueos.push(`${donde}: la operación ${clave} es ambigua (idOperacion repetido).`);
    } else if (!op) {
      eventualesSinOperacion++;
      avisos.push(`${donde}: su idOperacion (${clave ?? 'sin id'}) no existe. RD19: los registros nuevos salen de las operaciones; éste sólo sirve para comparar.`);
    } else if (op.descartada) {
      avisos.push(`${donde}: apunta a la operación ${clave}, que 4.8 descarta por fecha.`);
    }
  }

  // Versiones de tarifa: dueña y alcance.
  for (const [coleccion, docs] of Object.entries(fuentes.versionesTarifa)) {
    const familia = familiaDe(coleccion);
    if (!familia) {
      bloqueos.push(`${coleccion}: no es una colección de versiones de tarifa conocida.`);
      continue;
    }
    const duenia = DUENIA_DE_FAMILIA[familia];
    for (const d of docs) {
      const donde = `${coleccion}/${d.id}`;
      if (duenia) revisar(duenia, d.data[CAMPO_LEGADO[duenia]], `${donde} (dueña)`);
      if (CON_ALCANCE_CLIENTE.includes(familia)) revisar('cliente', d.data['idCliente'], `${donde} (alcance)`, true);
    }
  }

  // Vendedores, noOperativo y legajos.
  for (const d of fuentes.vendedores) {
    const asignaciones = d.data['asignaciones'];
    if (asignaciones === undefined) continue;
    if (!Array.isArray(asignaciones)) {
      bloqueos.push(`vendedores/${d.id}: asignaciones no es un arreglo.`);
      continue;
    }
    asignaciones.forEach((a, i) => revisar('cliente', obj(a)['idCliente'], `vendedores/${d.id} (asignaciones[${i}])`));
  }
  for (const d of fuentes.noOperativo) revisar('chofer', d.data['idChofer'], `noOperativo/${d.id}`);
  // legajos.idChofer: lo que no resuelve ya quedó como aviso en (d).

  for (const tipo of TIPOS_MAPEO) entradas[tipo].sort((a, b) => a.legado.localeCompare(b.legado));

  const conteos: Record<string, number> = {
    clientes: entradas.cliente.length,
    choferes: entradas.chofer.length - choferesRecreados.length,
    choferesRecreados: choferesRecreados.length,
    proveedores: entradas.proveedor.length,
    operaciones: entradas.operacion.length,
    operacionesDescartadas: entradas.operacion.length - opsMigradas.length,
    descartadasFechaNoInterpretable: descartesPorMotivo.fechaNoInterpretable,
    descartadasAnterioresAlInicio: descartesPorMotivo.anteriorAlInicio,
    descartadasPosterioresALaReferencia: descartesPorMotivo.posteriorALaReferencia,
    legajosEnganchados: legajosEnganchados.length,
    legajosNoMigrados: legajosNoMigrados.length,
    eventualesSinOperacion,
    referenciasLiqSinOperacion: liqSinOperacion,
    referenciasRevisadas,
  };

  return {
    fechaReferencia, entradas, choferesRecreados, legajosEnganchados, legajosNoMigrados,
    conteos, avisos, bloqueos,
  };
}
