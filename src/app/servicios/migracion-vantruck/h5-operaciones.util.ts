/* Herramientas de la migración a Vantruck — H5, las operaciones (pasos 4.8 y 4.8b): puro.
 *
 * Cada operación vieja pasa al modelo nuevo sobre su mismo documento. De las migradas salen los
 * tableros, los registros de eventuales y el numerador OPER (`h5-tableros.util`).
 *
 * Los valores se TRASLADAN: acá no interviene ninguna tarifa ni ningún motor. Se copian todos menos
 * la tarifa base, que la app vieja guardaba multiplicada en las cerradas y el modelo nuevo guarda sin
 * multiplicar: es el mismo dato en la otra convención (RD28, `convertirBase`).
 *
 * Lo que no se puede resolver es un bloqueo, agrupado por motivo con su cantidad y algunos ids; nunca
 * un valor por defecto en silencio. */

import { armarAdExtra, EstadoOp, Operacion, Valores } from 'src/app/interfaces/operacion';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { clasificarFecha } from './fecha-legada.util';
import { ArmadorReferencias, MotivoRef } from './h5-referencias.util';
import { armarRegistros, armarTableros, OperacionMigrada, RegistroMigrado, TableroMigrado } from './h5-tableros.util';
import { BuscadorVehiculos, VehiculoEncontrado } from './h5-vehiculos.util';
import { PREFIJO_ITEM_TABLERO, PREFIJO_REGISTRO_EVENTUAL, textoIdLegado } from './ids-derivados.util';
import { DocLegado, TipoMapeo } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { catOrdenDeOperacion, MapeoTarifas, nivelDelLado, vehiculoDeOperacion } from './mapeo-tarifas.util';
import { operacionesMigradas } from './operaciones-migradas.util';
import { esMapa, LectorLegado, Mapa, valorLegible } from './valores-legados.util';

export const ID_NUMERADOR = 'OPER';

export interface FuentesOperaciones {
  operaciones: DocLegado[];
  clientes: DocLegado[];
  choferes: DocLegado[];
  proveedores: DocLegado[];
  vehiculos: DocLegado[];
  tarifas: DocLegado[];
  tarifasEspeciales: DocLegado[];
  asignaciones: DocLegado[];
  registrosOpEventuales: DocLegado[];
  numeradores: DocLegado[];
}

/** El documento que se escribe: también lleva los campos que en la interfaz son opcionales y que
 *  la migración completa siempre. Si falta uno, no compila. */
type DocOperacion = Omit<Operacion, 'idOperacion'>
  & Required<Pick<Operacion, 'acompanianteCant' | 'resumenProcesado' | 'listaParaCerrar'>>;

export interface SumasPlata {
  aCobrar: number;
  aPagar: number;
}

type Lado = 'cliente' | 'chofer';
const LADOS: readonly Lado[] = ['cliente', 'chofer'];
export type FormaTotal = 'conMultiplicador' | 'soloSinMultiplicar' | 'ninguna';

/** Lo que identifica a una operación en el informe. */
interface FichaOp {
  id: string;
  numeroOperacion: number;
  fecha: string;
}

export interface InformeOperaciones {
  /** `id` es el de la operación; `idVehiculo`, el elegido. */
  vehiculosPorRevisar: (FichaOp & Omit<VehiculoEncontrado, 'id'> & { idVehiculo: string; patente: string; chofer: string })[];
  /** Los lados cuya tarifa base se dividió por el multiplicador (RD28). */
  basesConvertidas: (FichaOp & { lado: Lado; viva: boolean; multiplicador: number; baseVieja: number; baseNueva: number })[];
  /** Los que no cierran con ninguna de las dos cuentas: se copiaron igual. */
  valoresQueNoCierran: (FichaOp & { lado: Lado; viva: boolean; multiplicador: number; valores: Valores[Lado] })[];
  personalizadasConLaRegistrada: (FichaOp & { idTarifa: string })[];
  abiertas: (FichaOp & { idOperacionViejo: string })[];
  proformas: (FichaOp & { estadoViejo: string })[];
  vivasPorCategoria: Record<string, FichaOp[]>;
}

/** El total viejo de un lado, y si el nuevo tiene que cerrar con la cuenta del modelo nuevo. */
export interface ControlDeLado {
  id: string;
  lado: Lado;
  totalViejo: unknown;
  cierra: boolean;
}

export interface ArmadoOperaciones {
  operaciones: OperacionMigrada[];
  tableros: TableroMigrado[];
  registros: RegistroMigrado[];
  /** Las que se eliminan. */
  descartadas: string[];
  /** Las sumas de los documentos viejos. */
  sumasAntes: SumasPlata;
  /** Dos por operación migrada, para verificar cada una por separado. */
  controles: ControlDeLado[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  informe: InformeOperaciones;
}

const mapa = (v: unknown): Mapa => (esMapa(v) ? v : {});
const MAX_EJEMPLOS = 5;
const ejemplos = (ids: readonly string[]) => ids.slice(0, MAX_EJEMPLOS).join(', ');

/** Junta los mensajes iguales, con su cantidad y los primeros ids. */
export class Agrupador {
  private readonly grupos = new Map<string, { total: number; ids: string[] }>();

  agregar(mensaje: string, id: string): void {
    const g = this.grupos.get(mensaje) ?? { total: 0, ids: [] };
    g.total++;
    if (g.ids.length < MAX_EJEMPLOS) g.ids.push(id);
    this.grupos.set(mensaje, g);
  }

  lineas(): string[] {
    return [...this.grupos].map(([mensaje, { total, ids }]) =>
      `${mensaje}: ${total} operación(es) (${total > ids.length ? 'por ejemplo ' : ''}${ids.join(', ')}).`);
  }
}

// ── Pre-condiciones ─────────────────────────────────────────────────────────────────

function itemsDe(tablero: Mapa): unknown[] {
  return Array.isArray(tablero['items']) ? tablero['items'] : [];
}

export function precondicionesOperaciones(f: FuentesOperaciones, mapeo: MapeoIds | null): string[] {
  const bloqueos: string[] = [];
  const nuevas = operacionesMigradas(f.operaciones);
  if (nuevas.length > 0) {
    bloqueos.push(`operaciones: ${nuevas.length} ya en la forma nueva (${ejemplos(nuevas.map(d => d.id))}). H5 lee el modelo viejo.`);
  }
  const sinId = f.operaciones.filter(d => !nuevas.includes(d) && !textoIdLegado(d.data['idOperacion']));
  if (sinId.length > 0) {
    bloqueos.push(`operaciones: ${sinId.length} sin idOperacion numérico (${ejemplos(sinId.map(d => d.id))}).`);
  }
  if (mapeo && nuevas.length === 0) {
    const enMapeo = new Map(mapeo.entradas('operacion').map(e => [e.id, e.legado]));
    const ajenas = f.operaciones.filter(d => !sinId.includes(d) && enMapeo.get(d.id) !== textoIdLegado(d.data['idOperacion']));
    if (ajenas.length > 0) {
      bloqueos.push(`operaciones: ${ajenas.length} no están en el mapeo con su idOperacion (${ejemplos(ajenas.map(d => d.id))}). El mapeo no es de esta base.`);
    }
    const enBase = new Set(f.operaciones.map(d => d.id));
    const faltan = [...enMapeo.keys()].filter(id => !enBase.has(id));
    if (faltan.length > 0) {
      bloqueos.push(`operaciones: faltan ${faltan.length} que están en el mapeo (${ejemplos(faltan)}). El mapeo no es de esta base.`);
    }
  }
  if (f.vehiculos.length === 0) bloqueos.push('vehiculos está vacía. Falta H1.');
  const activas = generalesActivas(f.tarifas).length;
  if (activas !== 1) bloqueos.push(`tarifas: hay ${activas} Generales activas; tiene que haber una. Falta H4.`);

  const tableros = f.asignaciones.filter(d => {
    const items = itemsDe(d.data);
    return items.length === 0 || items.some(i => !String(mapa(i)['idItem'] ?? '').startsWith(PREFIJO_ITEM_TABLERO));
  });
  if (tableros.length > 0) {
    bloqueos.push(`asignaciones: ${tableros.length} tablero(s) que no son de la migración (${ejemplos(tableros.map(d => d.id))}). ` +
      'Son de una prueba en la app: hay que borrarlos.');
  }
  const registros = f.registrosOpEventuales.filter(d => !d.id.startsWith(PREFIJO_REGISTRO_EVENTUAL));
  if (registros.length > 0) {
    bloqueos.push(`registrosOpEventuales: ${registros.length} registro(s) que no son de la migración (${ejemplos(registros.map(d => d.id))}). ` +
      'Son de una prueba en la app: hay que borrarlos.');
  }
  return bloqueos;
}

function generalesActivas(tarifas: readonly DocLegado[]): DocLegado[] {
  return tarifas.filter(d => d.data['nivel'] === 'general' && d.data['activo'] === true);
}

// ── Estado (RD27) ───────────────────────────────────────────────────────────────────

const estado = (ciclo: EstadoOp['ciclo'], liquidacion: Lado[] = [], proforma: Lado[] = []): EstadoOp => ({
  ciclo,
  liquidacion: { cliente: liquidacion.includes('cliente'), chofer: liquidacion.includes('chofer') },
  proforma: { cliente: proforma.includes('cliente'), chofer: proforma.includes('chofer') },
});

/** Las claves en true de `estado`, en orden alfabético, y a qué se traducen. Las tres con
 *  proformaCl no están en la copia, pero pueden aparecer en el corte. */
export const ESTADOS: Readonly<Record<string, EstadoOp>> = {
  'facturada': estado('liquidada', ['cliente', 'chofer']),
  'facChofer + facCliente': estado('liquidada', ['cliente', 'chofer']),
  'facCliente': estado('cerrada', ['cliente']),
  'facChofer': estado('cerrada', ['chofer']),
  'cerrada': estado('cerrada'),
  'proformaCh': estado('cerrada', [], ['chofer']),
  'facCliente + proformaCh': estado('cerrada', ['cliente'], ['chofer']),
  'abierta': estado('abierta'),
  'proformaCl': estado('cerrada', [], ['cliente']),
  'facChofer + proformaCl': estado('cerrada', ['chofer'], ['cliente']),
  'proformaCh + proformaCl': estado('cerrada', [], ['cliente', 'chofer']),
};

/** Un valor que no es booleano entra en la combinación con su valor, y así no coincide con ninguna. */
export function combinacionDeEstado(v: unknown): string {
  const claves = Object.entries(mapa(v))
    .filter(([, x]) => x !== false && x !== null && x !== undefined)
    .map(([k, x]) => (x === true ? k : `${k}=${valorLegible(x)}`));
  return claves.sort().join(' + ') || 'ninguna clave en true';
}

// ── Plata ───────────────────────────────────────────────────────────────────────────

function enCentavos(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Suma en orden de id: el antes, el después y lo releído dan el mismo redondeo. */
function sumar(docs: readonly { id: string; data: object }[], campo: string): SumasPlata {
  const sumas = { aCobrar: 0, aPagar: 0 };
  for (const { data } of [...docs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const valores = mapa((data as Mapa)[campo]);
    const cobrar = mapa(valores['cliente'])['aCobrar'];
    const pagar = mapa(valores['chofer'])['aPagar'];
    if (typeof cobrar === 'number') sumas.aCobrar += cobrar;
    if (typeof pagar === 'number') sumas.aPagar += pagar;
  }
  return { aCobrar: enCentavos(sumas.aCobrar), aPagar: enCentavos(sumas.aPagar) };
}

export const sumasViejas = (docs: readonly { id: string; data: object }[]): SumasPlata => sumar(docs, 'valores');
export const sumasNuevas = (docs: readonly { id: string; data: object }[]): SumasPlata => sumar(docs, 'valoresNuevos');

export function problemasDePlata(antes: SumasPlata, despues: SumasPlata): string[] {
  return (['aCobrar', 'aPagar'] as const)
    .filter(k => antes[k] !== despues[k])
    .map(k => `Control de plata: la suma de ${k} era ${antes[k]} y quedó ${despues[k]}.`);
}

const TOLERANCIA_TOTAL = 0.01 + 1e-9;

/** Con qué cuenta cierra el total. El modelo nuevo guarda la tarifa base sin multiplicar; el viejo la
 *  guardaba ya multiplicada al cerrar, y sin multiplicar en una abierta o editada. */
export function formaDelTotal(base: number, multiplicador: number, resto: number, total: number): FormaTotal {
  if (Math.abs(base * multiplicador + resto - total) <= TOLERANCIA_TOTAL) return 'conMultiplicador';
  return Math.abs(base + resto - total) <= TOLERANCIA_TOTAL ? 'soloSinMultiplicar' : 'ninguna';
}

/** Medio centavo justo no entra: ahí el redondeo ya no reproduce la base vieja. */
const MEDIO_CENTAVO = 0.005 - 1e-9;

/** La base vieja en la convención del modelo nuevo, sin multiplicar (RD28). null: no se puede,
 *  porque el multiplicador es 0. */
export function convertirBase(base: number, multiplicador: number, forma: FormaTotal): number | null {
  if (forma !== 'soloSinMultiplicar') return base;
  if (multiplicador === 0) return null;
  const cociente = base / multiplicador;
  const redondeada = enCentavos(cociente);
  return Math.abs(redondeada * multiplicador - base) < MEDIO_CENTAVO ? redondeada : cociente;
}

const restoDe = (v: Valores[Lado]): number => v.kmAdicional + v.acompValor + (v.adExtraValor ?? 0);
export const totalDe = (v: Valores, lado: Lado): number => (lado === 'cliente' ? v.cliente.aCobrar : v.chofer.aPagar);

/** Si el lado cierra con la cuenta de los lectores del modelo nuevo. */
export function cierraEnElModeloNuevo(v: Valores, lado: Lado, multiplicador: number): boolean {
  return formaDelTotal(v[lado].tarifaBase, multiplicador, restoDe(v[lado]), totalDe(v, lado)) === 'conMultiplicador';
}

// ── Lectura de una operación ────────────────────────────────────────────────────────

/** Una operación mientras se arma: cualquier dato que no se pueda leer la bloquea. */
class Caso {
  bloqueada = false;

  constructor(readonly id: string, private readonly bloqueos: Agrupador) {}

  bloquear(mensaje: string): void {
    this.bloqueada = true;
    this.bloqueos.agregar(mensaje, this.id);
  }

  numero(origen: Mapa, campo: string, ruta: string): number {
    const v = origen[campo];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    this.bloquear(`${ruta}${campo} no es un número finito`);
    return 0;
  }

  /** `vacio`: null o ausente es un texto vacío. */
  texto(origen: Mapa, campo: string, ruta: string, vacio = false): string {
    const v = origen[campo];
    if (typeof v === 'string') return v;
    if (!vacio || (v !== null && v !== undefined)) this.bloquear(`${ruta}${campo} no es texto`);
    return '';
  }

  resolver(mapeo: MapeoIds, tipo: TipoMapeo, legado: unknown): string {
    const r = mapeo.resolver(tipo, legado);
    if (r.estado === 'resuelto') return r.id;
    this.bloquear(`su ${tipo} (${valorLegible(legado)}) no resuelve en el mapeo`);
    return '';
  }
}

const TIPO_TARIFA = ['idTarifa', 'tarifaAsignada', 'tarifaTipo'];
const COMUNES = [...TIPO_TARIFA, 'activo', 'visible', 'condFiscal', 'cuit', 'id', 'type'];
const VALORES = ['acompValor', 'kmAdicional', 'tarifaBase', 'adExtraValor'];
/** Los campos que se copian más los que se dejan a propósito, por ruta. */
const CONOCIDOS: Readonly<Record<string, readonly string[]>> = {
  '': [
    'acompaniante', 'acompanianteCant', 'acompanienteCant', 'adExtraConcepto', 'chofer', 'cliente', 'documentacion', 'estado',
    'facturaChofer', 'facturaCliente', 'fecha', 'hojaRuta', 'id', 'idOperacion', 'km', 'lockLiquidacion', 'multiplicadorChofer',
    'multiplicadorCliente', 'observaciones', 'patenteChofer', 'resumenProcesado', 'tarifaEventual', 'tarifaPersonalizada',
    'tarifaTipo', 'type', 'valores',
  ],
  'cliente': [
    ...COMUNES, 'idCliente', 'razonSocial', 'direccionFiscal', 'direccionOperativa', 'contactos', 'vendedor',
  ],
  'chofer': [
    ...COMUNES, 'idChofer', 'idProveedor', 'nombre', 'apellido', 'celularContacto', 'celularEmergencia', 'contactoEmergencia',
    'direccion', 'email', 'fechaNac', 'vehiculo', 'hojaDeRuta', 'observaciones', 'tEventual',
  ],
  'valores': ['cliente', 'chofer'],
  'valores.cliente': [...VALORES, 'aCobrar'],
  'valores.chofer': [...VALORES, 'aPagar'],
  'tarifaEventual': ['cliente', 'chofer'],
  'tarifaEventual.cliente': ['concepto', 'valor'],
  'tarifaEventual.chofer': ['concepto', 'valor'],
  'tarifaPersonalizada': ['aCobrar', 'aPagar', 'categoria', 'nombre', 'seccion'],
};

/** Un aviso por campo desconocido, no uno por operación. */
function revisarCampos(id: string, data: Mapa, avisos: Agrupador): void {
  const propios: string[] = [];
  for (const [ruta, conocidos] of Object.entries(CONOCIDOS)) {
    const valor = ruta === '' ? data : ruta.split('.').reduce<unknown>((v, k) => mapa(v)[k], data);
    if (esMapa(valor)) new LectorLegado(valor, id, propios, ruta).revisarCampos(conocidos);
  }
  for (const aviso of propios) {
    const campo = /campo desconocido "(.*?)" \(/.exec(aviso)?.[1] ?? aviso;
    avisos.agregar(`Campo desconocido "${campo}", que no se copia`, id);
  }
}

// ── Armado ──────────────────────────────────────────────────────────────────────────

function sumarConteo(conteos: Record<string, number>, clave: string): void {
  conteos[clave] = (conteos[clave] ?? 0) + 1;
}

/** Todo lo que se resuelve contra lo ya migrado. */
interface Contexto {
  mapeo: MapeoIds;
  vehiculos: BuscadorVehiculos;
  referencias: ArmadorReferencias;
  proveedores: Map<string, Mapa>;
  /** catOrden → nombre, de la General activa (RD9). */
  nombresCategoria: Map<number, string>;
  avisos: Agrupador;
  bloqueos: Agrupador;
  conteos: Record<string, number>;
  controles: ControlDeLado[];
  informe: InformeOperaciones;
}

interface PorMigrar {
  id: string;
  data: Mapa;
  idOperacion: number;
  fecha: string;
}

export function armarOperaciones(f: FuentesOperaciones, mapeo: MapeoIds, tarifas: MapeoTarifas): ArmadoOperaciones {
  const bloqueosSueltos: string[] = [];
  const avisos = new Agrupador();
  const bloqueos = new Agrupador();
  const informe: InformeOperaciones = {
    vehiculosPorRevisar: [], basesConvertidas: [], valoresQueNoCierran: [], personalizadasConLaRegistrada: [], abiertas: [], proformas: [],
    vivasPorCategoria: {},
  };
  const conteos = conteosEnCero();

  // El conjunto que se descarta lo fijó H0 (RD10).
  const descartadas = new Set(mapeo.entradas('operacion').filter(e => e.descartada).map(e => e.id));
  const porMigrar: PorMigrar[] = [];
  for (const { id, data } of f.operaciones) {
    if (descartadas.has(id)) {
      const combinacion = combinacionDeEstado(data['estado']);
      if (combinacion !== 'abierta') bloqueos.agregar(`H0 la descarta por su fecha y no está abierta (${combinacion})`, id);
      continue;
    }
    const { dia } = clasificarFecha(data['fecha']);
    if (!dia) bloqueos.agregar('su fecha no se puede interpretar y H0 no la descartó', id);
    porMigrar.push({ id, data, idOperacion: Number(data['idOperacion']), fecha: dia ?? '' });
  }
  porMigrar.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.idOperacion - b.idOperacion || (a.id < b.id ? -1 : 1));

  const contexto: Contexto = {
    mapeo, avisos, bloqueos, conteos, informe, controles: [],
    vehiculos: new BuscadorVehiculos(f.vehiculos),
    referencias: new ArmadorReferencias(tarifas, [...f.tarifas, ...f.tarifasEspeciales]),
    proveedores: new Map(f.proveedores.map(d => [d.id, d.data])),
    nombresCategoria: nombresDeCategoria(f.tarifas),
  };
  const operaciones = porMigrar.flatMap((op, i): OperacionMigrada[] => {
    const data = armarOperacion(op, i + 1, contexto);
    return data ? [{ id: op.id, data }] : [];
  });

  const previo = f.numeradores.find(d => d.id === ID_NUMERADOR);
  if (previo && previo.data['ultimoNumero'] !== porMigrar.length) {
    bloqueosSueltos.push(`numeradores/${ID_NUMERADOR} ya existe con ultimoNumero ${valorLegible(previo.data['ultimoNumero'])} y H5 ` +
      `escribiría ${porMigrar.length}. Es de una prueba en la app: hay que borrarlo.`);
  }

  const sumasAntes = sumasViejas(f.operaciones.filter(d => !descartadas.has(d.id)));
  const sumasDespues = sumasNuevas(operaciones);
  // Con alguna bloqueada las sumas difieren por eso, y el bloqueo ya está.
  if (operaciones.length === porMigrar.length) bloqueosSueltos.push(...problemasDePlata(sumasAntes, sumasDespues));

  const tableros = armarTableros(operaciones);
  const registros = armarRegistros(operaciones);
  Object.assign(conteos, {
    leidas: f.operaciones.length,
    eliminadas: descartadas.size,
    migradas: operaciones.length,
    tableros: tableros.length,
    registrosEventuales: registros.length,
    suma_aCobrar_antes: sumasAntes.aCobrar,
    suma_aCobrar_despues: sumasDespues.aCobrar,
    suma_aPagar_antes: sumasAntes.aPagar,
    suma_aPagar_despues: sumasDespues.aPagar,
  });
  return {
    operaciones, tableros, registros, descartadas: [...descartadas], sumasAntes, controles: contexto.controles, conteos, informe,
    avisos: [...avisosDeForma(conteos), ...avisos.lineas()],
    bloqueos: [...bloqueosSueltos, ...bloqueos.lineas()],
  };
}

/** Los conteos que conviene ver aunque den 0. */
function conteosEnCero(): Record<string, number> {
  const claves = [
    'leidas', 'eliminadas', 'migradas', 'ciclo_liquidada', 'ciclo_cerrada', 'ciclo_abierta',
    ...Object.keys(ESTADOS).map(k => `estado: ${k}`),
    'eventuales', 'registrosEventuales', 'tableros', 'acompanianteCant_completados',
    'vehiculo_delChofer', 'vehiculo_delDuenio', 'vehiculo_deOtro', 'vehiculo_desempate_congelado', 'vehiculo_desempate_primera',
    'personalizadas_conLaRegistradaPorSeccion',
    ...LADOS.flatMap(l => (['conMultiplicador', 'soloSinMultiplicar', 'ninguna'] as const)
      .flatMap(x => [`total_${l}_${x}`, `total_${l}_${x}_vivas`])),
    ...LADOS.flatMap(l => [`base_${l}_convertidas`, `base_${l}_convertidas_vivas`]),
  ];
  return Object.fromEntries(claves.map(k => [k, 0]));
}

function avisosDeForma(conteos: Record<string, number>): string[] {
  return LADOS.flatMap(lado => {
    const de = (clave: string) => `${conteos[clave]} (${conteos[`${clave}_vivas`]} vivas)`;
    const avisos: string[] = [];
    if (conteos[`base_${lado}_convertidas`] > 0) {
      avisos.push(`Lado ${lado}: ${de(`base_${lado}_convertidas`)} traían la tarifa base ya multiplicada. Se guarda dividida por el ` +
        'multiplicador; el total no cambia. El informe las lista en basesConvertidas.');
    }
    if (conteos[`total_${lado}_ninguna`] > 0) {
      avisos.push(`Lado ${lado}: ${de(`total_${lado}_ninguna`)} no cierran ni multiplicando la tarifa base ni sin multiplicarla. Se copian ` +
        'como están, y su InformeOp no va a dar el total de la operación. El informe las lista en valoresQueNoCierran.');
    }
    return avisos;
  });
}

function nombresDeCategoria(tarifas: readonly DocLegado[]): Map<number, string> {
  const nombres = new Map<number, string>();
  const secciones = generalesActivas(tarifas)[0]?.data['secciones'];
  for (const s of Array.isArray(secciones) ? secciones : []) {
    const categorias = mapa(s)['categorias'];
    for (const c of Array.isArray(categorias) ? categorias.map(mapa) : []) {
      if (typeof c['orden'] === 'number' && typeof c['nombre'] === 'string' && c['nombre'] !== '') nombres.set(c['orden'], c['nombre']);
    }
  }
  return nombres;
}

function armarOperacion({ id, data, idOperacion, fecha }: PorMigrar, numeroOperacion: number, c: Contexto): DocOperacion | null {
  const caso = new Caso(id, c.bloqueos);
  const ficha: FichaOp = { id, numeroOperacion, fecha };
  revisarCampos(id, data, c.avisos);

  const combinacion = combinacionDeEstado(data['estado']);
  const estadoNuevo = Object.hasOwn(ESTADOS, combinacion) ? ESTADOS[combinacion] : null;
  if (!estadoNuevo) caso.bloquear(`estado sin traducción (${combinacion})`);

  const documentacion = data['documentacion'];
  const sinDocumentacion = documentacion === null || documentacion === undefined || documentacion === ''
    || (Array.isArray(documentacion) && documentacion.length === 0);
  if (!sinDocumentacion) caso.bloquear('trae documentacion');

  // Entidades: el id por el mapeo y lo demás del snapshot viejo.
  const clienteViejo = mapa(data['cliente']);
  const choferViejo = mapa(data['chofer']);
  const cliente: Operacion['cliente'] = {
    id: caso.resolver(c.mapeo, 'cliente', clienteViejo['idCliente']),
    razonSocial: caso.texto(clienteViejo, 'razonSocial', 'cliente.'),
    cuit: caso.numero(clienteViejo, 'cuit', 'cliente.'),
  };
  const chofer: Operacion['chofer'] = {
    id: caso.resolver(c.mapeo, 'chofer', choferViejo['idChofer']),
    nombre: caso.texto(choferViejo, 'nombre', 'chofer.'),
    apellido: caso.texto(choferViejo, 'apellido', 'chofer.'),
    cuit: caso.numero(choferViejo, 'cuit', 'chofer.'),
  };
  const proveedor = armarProveedor(choferViejo['idProveedor'], caso, c);
  const vehiculo = armarVehiculo(data, chofer, proveedor?.id ?? null, ficha, caso, c);

  const valores = armarValores(mapa(data['valores']), caso);
  const multiplicadores: Record<Lado, number> = {
    cliente: caso.numero(data, 'multiplicadorCliente', ''),
    chofer: caso.numero(data, 'multiplicadorChofer', ''),
  };
  const concepto = caso.texto(data, 'adExtraConcepto', '', true);
  const acompaniante = data['acompaniante'];
  if (typeof acompaniante !== 'boolean') caso.bloquear('acompaniante no es verdadero ni falso');
  const { cantidad, completada } = cantidadDeAcompaniantes(data, acompaniante === true, caso);

  const eventual = nivelDelLado(data['tarifaTipo'], null) === 'eventual';
  const datosTarifaEventual = eventual ? armarEventual(mapa(data['tarifaEventual']), caso) : null;
  if (!eventual && tieneEventual(data['tarifaEventual'])) {
    c.avisos.agregar('No es eventual y trae tarifaEventual con datos, que no se copian', id);
  }
  // Con otro dato sin resolver, la referencia fallaría por eso.
  const referencias = eventual || caso.bloqueada
    ? null
    : armarReferencias(data, { cliente: cliente.id, chofer: chofer.id, proveedor: proveedor?.id ?? null, catOrden: vehiculo.categoria.catOrden }, ficha, caso, c);

  // Con un importe que no se pudo leer, la forma no significa nada.
  const bases = caso.bloqueada ? null : convertirBases(valores, multiplicadores, caso);

  const doc: DocOperacion = {
    numeroOperacion,
    fecha,
    km: caso.numero(data, 'km', ''),
    documentacion: [],
    hojaRuta: caso.texto(data, 'hojaRuta', '', true),
    observaciones: caso.texto(data, 'observaciones', '', true),
    cliente, chofer, vehiculo, proveedor,
    acompaniante: acompaniante === true,
    acompanianteCant: cantidad,
    // Los escribe H6, cuando crea los InformeOp.
    informeOpCliente: '',
    informeOpChofer: '',
    datosTarifaEventual,
    tarifaAplicadaCliente: referencias?.cliente ?? null,
    tarifaAplicadaChofer: referencias?.chofer ?? null,
    valoresNuevos: bases?.nuevos ?? valores,
    multiplicadorCliente: multiplicadores.cliente,
    multiplicadorChofer: multiplicadores.chofer,
    adExtra: armarAdExtra(concepto, valores.cliente.adExtraValor, valores.chofer.adExtraValor),
    estado: structuredClone(estadoNuevo ?? ESTADOS['abierta']),
    resumenProcesado: estadoNuevo?.ciclo !== 'abierta',
    listaParaCerrar: null,
  };
  if (caso.bloqueada || !estadoNuevo || !bases) return null;

  sumarConteo(c.conteos, `estado: ${combinacion}`);
  sumarConteo(c.conteos, `ciclo_${doc.estado.ciclo}`);
  if (eventual) sumarConteo(c.conteos, 'eventuales');
  if (completada) sumarConteo(c.conteos, 'acompanianteCant_completados');
  const viva = doc.estado.ciclo !== 'liquidada';
  if (viva) (c.informe.vivasPorCategoria[combinacion] ??= []).push(ficha);
  if (doc.estado.ciclo === 'abierta') c.informe.abiertas.push({ ...ficha, idOperacionViejo: String(idOperacion) });
  if (doc.estado.proforma.cliente || doc.estado.proforma.chofer) c.informe.proformas.push({ ...ficha, estadoViejo: combinacion });
  registrarValores(data, valores, bases, multiplicadores, viva, ficha, c);
  return doc;
}

function armarProveedor(legado: unknown, caso: Caso, c: Contexto): Operacion['proveedor'] {
  if (legado === 0) return null;
  const id = caso.resolver(c.mapeo, 'proveedor', legado);
  if (!id) return null;
  // La operación vieja no guarda la razón social: va la actual (I1).
  const actual = c.proveedores.get(id);
  if (!actual) {
    caso.bloquear(`su proveedor (${id}) no está en proveedores`);
    return null;
  }
  return { id, razonSocial: caso.texto(actual, 'razonSocial', 'proveedor.'), cuit: caso.numero(actual, 'cuit', 'proveedor.') };
}

function armarVehiculo(
  data: Mapa, chofer: Operacion['chofer'], idProveedor: string | null, ficha: FichaOp, caso: Caso, c: Contexto,
): Operacion['vehiculo'] {
  const dominio = caso.texto(data, 'patenteChofer', '');
  const catOrden = catOrdenDeOperacion(data);
  const nombre = catOrden === null ? undefined : c.nombresCategoria.get(catOrden);
  if (catOrden === null) caso.bloquear('su vehículo no tiene catOrden');
  else if (!nombre) caso.bloquear(`la General no tiene la categoría ${catOrden}`);

  const quien = `${chofer.apellido} ${chofer.nombre}`;
  const v = c.vehiculos.buscar({ patente: dominio, idChofer: chofer.id, idProveedor, congelado: vehiculoDeOperacion(data) });
  if (!v) {
    if (chofer.id) caso.bloquear(`la patente "${dominio}" de ${quien} (${chofer.id}) no está en vehiculos`);
  } else {
    sumarConteo(c.conteos, `vehiculo_${v.nivel}`);
    if (v.desempate !== 'no') sumarConteo(c.conteos, `vehiculo_desempate_${v.desempate}`);
    if (v.desempate === 'primera') c.avisos.agregar(`La patente "${dominio}" de ${quien} tiene ${v.candidatos.length} vehículos iguales: va el primero`, ficha.id);
    if (v.nivel === 'deOtro') c.avisos.agregar(`La patente "${dominio}" de ${quien} no es de su chofer ni de su dueño: va ${v.id}`, ficha.id);
    if (v.desempate !== 'no' || v.nivel === 'deOtro') {
      const { id: idVehiculo, ...comoSeEligio } = v;
      c.informe.vehiculosPorRevisar.push({ ...ficha, idVehiculo, ...comoSeEligio, patente: dominio, chofer: quien });
    }
  }
  return { id: v?.id ?? '', dominio, categoria: { catOrden: catOrden ?? 0, nombre: nombre ?? '' } };
}

/** La medición vio el campo como `acompanienteCant`; el modelo nuevo lo llama `acompanianteCant`.
 *  Sin cantidad, los dos motores cuentan 1. */
function cantidadDeAcompaniantes(data: Mapa, acompaniante: boolean, caso: Caso): { cantidad: number; completada: boolean } {
  const presentes = ['acompanienteCant', 'acompanianteCant'].filter(k => data[k] !== undefined && data[k] !== null);
  if (presentes.length === 0) return { cantidad: acompaniante ? 1 : 0, completada: true };
  if (presentes.length === 2 && data[presentes[0]] !== data[presentes[1]]) {
    caso.bloquear('acompanienteCant y acompanianteCant difieren');
  }
  return { cantidad: caso.numero(data, presentes[0], ''), completada: false };
}

function armarValores(v: Mapa, caso: Caso): Valores & { cliente: { adExtraValor: number }; chofer: { adExtraValor: number } } {
  const cliente = mapa(v['cliente']);
  const chofer = mapa(v['chofer']);
  const comunes = (lado: Mapa, ruta: string) => ({
    acompValor: caso.numero(lado, 'acompValor', ruta),
    kmAdicional: caso.numero(lado, 'kmAdicional', ruta),
    tarifaBase: caso.numero(lado, 'tarifaBase', ruta),
    adExtraValor: lado['adExtraValor'] === undefined || lado['adExtraValor'] === null ? 0 : caso.numero(lado, 'adExtraValor', ruta),
  });
  return {
    cliente: { ...comunes(cliente, 'valores.cliente.'), aCobrar: caso.numero(cliente, 'aCobrar', 'valores.cliente.') },
    chofer: { ...comunes(chofer, 'valores.chofer.'), aPagar: caso.numero(chofer, 'aPagar', 'valores.chofer.') },
  };
}

function armarEventual(v: Mapa, caso: Caso): NonNullable<Operacion['datosTarifaEventual']> {
  const de = (lado: Lado) => ({
    concepto: caso.texto(mapa(v[lado]), 'concepto', `tarifaEventual.${lado}.`, true),
    valor: caso.numero(mapa(v[lado]), 'valor', `tarifaEventual.${lado}.`),
  });
  return { chofer: de('chofer'), cliente: de('cliente') };
}

function tieneEventual(v: unknown): boolean {
  return LADOS.some(l => {
    const lado = mapa(mapa(v)[l]);
    return !!lado['valor'] || (typeof lado['concepto'] === 'string' && lado['concepto'].trim() !== '');
  });
}

/** Las dos referencias (RD24). La regla es `nivelDelLado` + `resolverReferencia`. */
function armarReferencias(
  data: Mapa, ids: { cliente: string; chofer: string; proveedor: string | null; catOrden: number }, ficha: FichaOp, caso: Caso, c: Contexto,
): Record<Lado, RefTarifaAplicada> | null {
  const comun = { cliente: ids.cliente, fecha: ficha.fecha, catOrden: ids.catOrden };
  const contar = (lado: Lado, nivel: string, motivo: MotivoRef) => sumarConteo(c.conteos, `ref_${lado}_${nivel}_${motivo}`);

  if (nivelDelLado(data['tarifaTipo'], null) === 'personalizada') {
    // Define los dos lados: una sola referencia, desde la registrada del cliente.
    const personalizada = mapa(data['tarifaPersonalizada']);
    const celda = {
      seccion: caso.numero(personalizada, 'seccion', 'tarifaPersonalizada.'),
      categoria: caso.numero(personalizada, 'categoria', 'tarifaPersonalizada.'),
    };
    if (caso.bloqueada) return null;
    const r = c.referencias.armar({
      ...comun, lado: 'cliente', nivel: 'personalizada', entidad: ids.cliente, idTarifaRegistrada: mapa(data['cliente'])['idTarifa'],
    }, celda);
    if ('problema' in r) {
      caso.bloquear(`Personalizada, ${r.problema}`);
      return null;
    }
    if (r.porSeccion) {
      sumarConteo(c.conteos, 'personalizadas_conLaRegistradaPorSeccion');
      c.avisos.agregar('La Personalizada de su fecha no tiene su sección y categoría: va la registrada', ficha.id);
      c.informe.personalizadasConLaRegistrada.push({ ...ficha, idTarifa: r.ref.idTarifa });
    }
    for (const lado of LADOS) contar(lado, r.ref.nivel, r.motivo);
    return { cliente: r.ref, chofer: { ...r.ref } };
  }

  const armar = (lado: Lado): RefTarifaAplicada | null => {
    const snapshot = mapa(data[lado]);
    const nivel = nivelDelLado(data['tarifaTipo'], snapshot['tarifaTipo']);
    if (nivel === null || nivel === 'eventual') {
      caso.bloquear(`lado ${lado}: tarifaTipo sin ningún nivel`);
      return null;
    }
    const r = c.referencias.armar({
      ...comun, nivel, lado: lado === 'chofer' && ids.proveedor ? 'proveedor' : lado,
      entidad: lado === 'cliente' ? ids.cliente : ids.proveedor ?? ids.chofer,
      idTarifaRegistrada: snapshot['idTarifa'],
    }, null);
    if ('problema' in r) {
      caso.bloquear(`lado ${lado}, ${r.problema}`);
      return null;
    }
    contar(lado, r.ref.nivel, r.motivo);
    return r.ref;
  };
  const cliente = armar('cliente');
  const chofer = armar('chofer');
  return cliente && chofer ? { cliente, chofer } : null;
}

interface BasesConvertidas {
  formas: Record<Lado, FormaTotal>;
  nuevos: Valores;
}

/** Decide la forma de cada lado con los valores viejos y convierte su tarifa base (RD28). Lo demás
 *  queda idéntico. */
function convertirBases(viejos: Valores, multiplicadores: Record<Lado, number>, caso: Caso): BasesConvertidas {
  const nuevos: Valores = { cliente: { ...viejos.cliente }, chofer: { ...viejos.chofer } };
  const convertir = (lado: Lado): FormaTotal => {
    const v = viejos[lado];
    const multiplicador = multiplicadores[lado];
    const forma = formaDelTotal(v.tarifaBase, multiplicador, restoDe(v), totalDe(viejos, lado));
    const base = convertirBase(v.tarifaBase, multiplicador, forma);
    if (base === null) {
      caso.bloquear(`lado ${lado}: el multiplicador es 0 y el total incluye la tarifa base, que no se puede dividir`);
      return forma;
    }
    nuevos[lado].tarifaBase = base;
    if (forma !== 'ninguna' && !cierraEnElModeloNuevo(nuevos, lado, multiplicador)) {
      caso.bloquear(`lado ${lado}: con la tarifa base convertida no da su total viejo`);
    }
    return forma;
  };
  return { formas: { cliente: convertir('cliente'), chofer: convertir('chofer') }, nuevos };
}

/** Los conteos `total_*` son de los valores viejos; los `base_*`, de lo que se convirtió. */
function registrarValores(
  data: Mapa, viejos: Valores, { formas, nuevos }: BasesConvertidas, multiplicadores: Record<Lado, number>, viva: boolean, ficha: FichaOp,
  c: Contexto,
): void {
  const contar = (clave: string) => {
    sumarConteo(c.conteos, clave);
    if (viva) sumarConteo(c.conteos, `${clave}_vivas`);
  };
  for (const lado of LADOS) {
    const forma = formas[lado];
    const comun = { ...ficha, lado, viva, multiplicador: multiplicadores[lado] };
    contar(`total_${lado}_${forma}`);
    if (forma === 'soloSinMultiplicar') {
      contar(`base_${lado}_convertidas`);
      c.informe.basesConvertidas.push({ ...comun, baseVieja: viejos[lado].tarifaBase, baseNueva: nuevos[lado].tarifaBase });
    }
    if (forma === 'ninguna') c.informe.valoresQueNoCierran.push({ ...comun, valores: viejos[lado] });
    // El total, del documento viejo y no de lo armado: si no, compararía lo armado consigo mismo.
    const totalViejo = mapa(mapa(data['valores'])[lado])[lado === 'cliente' ? 'aCobrar' : 'aPagar'];
    c.controles.push({ id: ficha.id, lado, totalViejo, cierra: forma !== 'ninguna' });
  }
}
