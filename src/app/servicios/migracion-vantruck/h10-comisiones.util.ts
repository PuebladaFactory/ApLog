/* Herramientas de la migración a Vantruck — H10, las comisiones de venta y sus liquidaciones: puro.
 *
 * Las comisiones salen de lo REGISTRADO en la app vieja (RD34), no de un recálculo: una por
 * `informesVenta`, con su importe, y una liquidación pagada por `resumenVenta`. Después acomoda el
 * snapshot `cliente.comisiones` de las operaciones para que el Recálculo no invente ninguna. */

import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { LineaLiquidacionVenta, LiquidacionVenta } from 'src/app/interfaces/liquidacion-venta';
import { Operacion } from 'src/app/interfaces/operacion';
import { AsignacionVenta, VendedorNuevo } from 'src/app/interfaces/vendedor-nuevo';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { clasificarFecha } from './fecha-legada.util';
import { Agrupador } from './h5-operaciones.util';
import { idLiquidacionVenta } from './ids-derivados.util';
import { claveReferencia, DocLegado, TipoMapeo } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { operacionesMigradas } from './operaciones-migradas.util';
import { esMapa, Mapa, valorLegible } from './valores-legados.util';

export interface FuentesComisiones {
  informesVenta: DocLegado[];
  resumenVenta: DocLegado[];
  operaciones: DocLegado[];
  clientes: DocLegado[];
  vendedores: DocLegado[];
  numeradores: DocLegado[];
  comisionesVenta: DocLegado[];
  liquidacionesVenta: DocLegado[];
}

export const ID_NUMERADOR_VENTA = 'LVEN';

export interface ComisionMigrada { id: string; data: ComisionVenta }
export interface LiquidacionVentaMigrada { id: string; data: LiquidacionVenta }
export interface SnapshotComisiones { id: string; comisiones: AsignacionVenta[] }

export interface OperacionSinComision {
  id: string;
  numeroOperacion: number;
  fecha: string;
  cliente: string;
  aCobrar: number | null;
}

export interface TotalDeVendedor {
  idVendedor: string;
  nombre: string;
  comisiones: number;
  liquidadas: number;
  pendientes: number;
  monto: number;
  montoLiquidado: number;
  saldo: number;
}

export interface InformeComisiones {
  porVendedor: TotalDeVendedor[];
  liquidaciones: { numero: string; vendedor: string; periodo: number; comisiones: number; total: number }[];
  /** No abiertas, de un cliente con vendedor hoy, que nunca tuvieron comisión: quedan con []. */
  operacionesSinComision: OperacionSinComision[];
  /** Comisiones cuya base registrada no es el aCobrar de su operación. */
  conOtraBase: { numeroOperacion: number; idComision: string; registrada: number; aCobrar: number }[];
}

export interface ArmadoComisiones {
  comisiones: ComisionMigrada[];
  liquidaciones: LiquidacionVentaMigrada[];
  snapshots: SnapshotComisiones[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  informe: InformeComisiones;
}

type OperacionLeida = Omit<Operacion, 'idOperacion'>;

const ejemplos = (ids: readonly string[]): string => ids.slice(0, 5).join(', ');
const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const esPorcentaje = (v: unknown): v is number => esNumero(v) && v > 0 && v <= 100;
const estaAbierta = (op: OperacionLeida): boolean => op.estado.ciclo === 'abierta';

export function asignacionesPorCliente(clientes: readonly DocLegado[]): Map<string, AsignacionVenta[]> {
  return new Map(clientes.map(({ id, data }) => {
    const lista = Array.isArray(data['comisionesVenta']) ? data['comisionesVenta'] as AsignacionVenta[] : [];
    return [id, lista.map(({ idVendedor, porcentaje }) => ({ idVendedor, porcentaje }))];
  }));
}

// ── Pre-condiciones ─────────────────────────────────────────────────────────────────

export function precondicionesComisiones(f: FuentesComisiones): string[] {
  const bloqueos: string[] = [];
  const frenar = (ids: readonly string[], mensaje: string) => {
    if (ids.length > 0) bloqueos.push(`${mensaje} (${ids.length}: ${ejemplos(ids)}).`);
  };
  const nuevas = new Set(operacionesMigradas(f.operaciones));
  if (f.operaciones.length === 0) bloqueos.push('operaciones está vacía. Falta H5.');
  frenar(f.operaciones.filter(d => !nuevas.has(d)).map(d => d.id), 'operaciones: hay documentos en la forma vieja. Falta H5');
  for (const coleccion of ['informesVenta', 'resumenVenta'] as const) {
    if (f[coleccion].length === 0) {
      bloqueos.push(`${coleccion} no está en esta base. Viaja desde R29; el export base-ensayos es anterior y no la tiene.`);
    }
  }
  const propias = new Set(f.resumenVenta.map(d => idLiquidacionVenta(d.id)));
  frenar(f.liquidacionesVenta.map(d => d.id).filter(id => !propias.has(id)), 'liquidacionesVenta: hay documentos que no son de la migración');
  const numerador = f.numeradores.find(d => d.id === ID_NUMERADOR_VENTA);
  if (numerador && numerador.data['ultimoNumero'] !== f.resumenVenta.length) {
    bloqueos.push(`numeradores/${ID_NUMERADOR_VENTA} ya existe con ultimoNumero ${valorLegible(numerador.data['ultimoNumero'])} ` +
      `y H10 escribiría ${f.resumenVenta.length}: alguien emitió una liquidación desde la app.`);
  }
  return bloqueos;
}

// ── Lectura ─────────────────────────────────────────────────────────────────────────

interface InformeLeido {
  idInfVenta: string;
  idComision: string;
  op: { id: string; data: OperacionLeida };
  idVendedor: string;
  base: number;
  pago: boolean;
}

interface ResumenLeido {
  id: string;
  idResumen: number;
  idVendedor: string;
  fecha: string;
  anio: number;
  mes: number;
  periodo: number;
  total: number;
  informes: InformeLeido[];
  /** Los porcentajes de cada cliente, por id de documento. */
  porcentajes: Map<string, unknown[]>;
}

interface Contexto {
  factory: ComisionVentaFactoryService;
  mapeo: MapeoIds;
  vendedorDe: (legado: unknown) => string | null;
  operaciones: ReadonlyMap<string, OperacionLeida>;
  avisos: Agrupador;
  bloqueos: Agrupador;
}

/** Un documento viejo mientras se lee: lo que no se pueda leer lo frena. */
class Caso {
  frenado = false;

  constructor(private readonly donde: string, private readonly c: Contexto) {}

  frenar(mensaje: string): void {
    this.frenado = true;
    this.c.bloqueos.agregar(mensaje, this.donde);
  }

  resolver(tipo: TipoMapeo, legado: unknown): string | null {
    const r = this.c.mapeo.resolver(tipo, legado);
    if (r.estado !== 'resuelto') this.frenar(`Su ${tipo} no resuelve en el mapeo`);
    else if (r.entrada.descartada) this.frenar(`Su ${tipo} es una de las que H0 descartó`);
    else return r.id;
    return null;
  }

  vendedor(legado: unknown): string | null {
    const id = this.c.vendedorDe(legado);
    if (!id) this.frenar('Su vendedor no resuelve en el mapeo');
    return id;
  }
}

function leerInforme({ id, data }: DocLegado, c: Contexto): InformeLeido | null {
  const donde = `informesVenta/${id}`;
  const caso = new Caso(donde, c);
  const idInfVenta = claveReferencia(data['idInfVenta']);
  if (!idInfVenta) caso.frenar('Su idInfVenta no es válido');
  const base = esMapa(data['valoresOp']) ? data['valoresOp']['totalCliente'] : undefined;
  if (!esNumero(base)) caso.frenar('Su valoresOp.totalCliente no es un número');
  const pago = data['pago'];
  if (typeof pago !== 'boolean') caso.frenar('Su pago no es un booleano');

  const idVendedor = caso.vendedor(data['idVendedor']);
  const idCliente = caso.resolver('cliente', data['idCliente']);
  const idOp = caso.resolver('operacion', data['idOperacion']);
  const op = idOp ? c.operaciones.get(idOp) : undefined;
  if (idOp && !op) caso.frenar('Su operación está en el mapeo y no en la base');
  if (op) {
    if (estaAbierta(op)) caso.frenar('Su operación está abierta');
    if (idCliente && op.cliente.id !== idCliente) caso.frenar('Su cliente no es el de su operación');
    if (clasificarFecha(data['fecha']).dia !== op.fecha) c.avisos.agregar('Su fecha no es la de su operación: queda la de la operación', donde);
  }
  if (caso.frenado || !idInfVenta || !idVendedor || !idOp || !op) return null;
  return {
    idInfVenta, idComision: c.factory.idComision(idOp, idVendedor), op: { id: idOp, data: op }, idVendedor,
    base: base as number, pago: pago as boolean,
  };
}

function leerPorcentajes(v: unknown, caso: Caso): Map<string, unknown[]> {
  const porCliente = new Map<string, unknown[]>();
  if (!Array.isArray(v) || !v.every(esMapa)) {
    caso.frenar('Sus asignacionesExt no son una lista de mapas');
    return porCliente;
  }
  for (const a of v) {
    const idCliente = caso.resolver('cliente', a['idCliente']);
    if (idCliente) porCliente.set(idCliente, [...(porCliente.get(idCliente) ?? []), a['porcentaje']]);
  }
  return porCliente;
}

/** `informes`: por idInfVenta. null: existe y ya quedó bloqueado. */
function leerResumen({ id, data }: DocLegado, informes: ReadonlyMap<string, InformeLeido | null>, c: Contexto): ResumenLeido | null {
  const donde = `resumenVenta/${id}`;
  const caso = new Caso(donde, c);
  const idResumen = data['idResumen'];
  if (!esNumero(idResumen)) caso.frenar('Su idResumen no es un número');
  const fecha = clasificarFecha(data['fecha']).dia;
  if (!fecha) caso.frenar('Su fecha no se puede interpretar');
  const total = data['total'];
  if (!esNumero(total)) caso.frenar('Su total no es un número');
  // La app vieja lo guardaba ya de 1 a 12 (`getMonth() + 1`).
  const { mes, anio } = esMapa(data['periodo']) ? data['periodo'] as { mes?: unknown; anio?: unknown } : {};
  const periodoValido = esNumero(mes) && Number.isInteger(mes) && mes >= 1 && mes <= 12
    && esNumero(anio) && Number.isInteger(anio) && anio >= 2000 && anio < 2100;
  if (!periodoValido) caso.frenar(`Su periodo no se reconoce (${valorLegible(data['periodo'])})`);
  const idVendedor = caso.vendedor(data['idVendedor']);
  const porcentajes = leerPorcentajes(data['asignacionesExt'], caso);

  const suyos: InformeLeido[] = [];
  const ids = data['idsInfVenta'];
  if (!Array.isArray(ids) || ids.length === 0) caso.frenar('Sus idsInfVenta no son una lista con elementos');
  else {
    for (const legado of ids as unknown[]) {
      const clave = claveReferencia(legado);
      const informe = clave ? informes.get(clave) : undefined;
      if (informe === undefined) caso.frenar('Tiene un informesVenta que no existe');
      else if (informe === null) caso.frenado = true;
      else {
        if (idVendedor && informe.idVendedor !== idVendedor) caso.frenar('Tiene un informesVenta de otro vendedor');
        suyos.push(informe);
      }
    }
  }
  if (caso.frenado || !idVendedor || !fecha) return null;

  const deSusInformes = suyos.map(i => `${i.op.id}: ${i.base}`).sort().join();
  const guardadas = Array.isArray(data['operaciones']) ? (data['operaciones'] as unknown[]).map(o => {
    const op: Mapa = esMapa(o) ? o : {};
    const r = c.mapeo.resolver('operacion', op['idOp']);
    return `${r.estado === 'resuelto' ? r.id : 'no resuelve'}: ${String(op['totalCliente'])}`;
  }).sort().join() : '';
  if (deSusInformes !== guardadas) c.avisos.agregar('Sus operaciones[] no son las de sus informesVenta, o tienen otro importe: valen los informesVenta', donde);
  const periodo = (anio as number) * 100 + (mes as number);
  return {
    id, idResumen: idResumen as number, idVendedor, fecha, anio: anio as number, mes: mes as number, periodo,
    total: total as number, informes: suyos, porcentajes,
  };
}

// ── Armado ──────────────────────────────────────────────────────────────────────────

/** `ahora`: el `actualizado` de las comisiones que todavía no lo tienen. */
export function armarComisiones(
  f: FuentesComisiones, mapeo: MapeoIds, vendedoresPorLegado: ReadonlyMap<string, string>, ahora: number,
): ArmadoComisiones {
  const factory = new ComisionVentaFactoryService();
  const avisosInf = new Agrupador('informesVenta');
  const avisosRes = new Agrupador('resumenVenta');
  const bloqueosInf = new Agrupador('informesVenta');
  const bloqueosRes = new Agrupador('resumenVenta');
  const sueltos: string[] = [];

  const vendedores = new Map(f.vendedores.map(d => [d.id, (d.data as unknown as VendedorNuevo).datosPersonales]));
  const nombreDe = (id: string) => `${vendedores.get(id)?.apellido ?? ''} ${vendedores.get(id)?.nombre ?? ''}`.trim();
  const asignaciones = asignacionesPorCliente(f.clientes);
  const operaciones = new Map(f.operaciones.map(d => [d.id, d.data as unknown as OperacionLeida]));
  const contexto = {
    factory, mapeo, operaciones,
    vendedorDe: (legado: unknown) => {
      const id = vendedoresPorLegado.get(claveReferencia(legado) ?? '');
      return id !== undefined && vendedores.has(id) ? id : null;
    },
  };
  for (const id of vendedoresPorLegado.values()) {
    if (!vendedores.has(id)) sueltos.push(`El mapeo de vendedores lleva a vendedores/${id}, que no existe.`);
  }

  // — Lectura —
  const informes = new Map<string, InformeLeido | null>();
  const porComision = new Map<string, InformeLeido>();
  for (const doc of [...f.informesVenta].sort((a, b) => a.id.localeCompare(b.id))) {
    const donde = `informesVenta/${doc.id}`;
    let leido = leerInforme(doc, { ...contexto, avisos: avisosInf, bloqueos: bloqueosInf });
    if (leido && porComision.has(leido.idComision)) {
      bloqueosInf.agregar('Hay otro informesVenta de la misma operación y vendedor', donde);
      leido = null;
    }
    const clave = claveReferencia(doc.data['idInfVenta']);
    if (!clave) continue;
    if (informes.has(clave)) {
      bloqueosInf.agregar('Su idInfVenta está repetido', donde);
      continue;
    }
    informes.set(clave, leido);
    if (leido) porComision.set(leido.idComision, leido);
  }
  const resumenes = f.resumenVenta
    .flatMap(d => leerResumen(d, informes, { ...contexto, avisos: avisosRes, bloqueos: bloqueosRes }) ?? [])
    .sort((a, b) => a.periodo - b.periodo || a.idResumen - b.idResumen);
  const resumenDe = new Map<string, ResumenLeido>();
  for (const r of resumenes) {
    for (const i of r.informes) {
      if (resumenDe.has(i.idComision)) bloqueosInf.agregar('Está más de una vez en los resúmenes', `idInfVenta ${i.idInfVenta}`);
      else resumenDe.set(i.idComision, r);
    }
  }
  // Los resúmenes con un bloqueo no están en `resumenes`: el `pago` de sus informes no se puede comparar.
  const resumenesCompletos = resumenes.length === f.resumenVenta.length;

  // — Comisiones —
  const previas = new Map(f.comisionesVenta.map(d => [d.id, d.data['actualizado']]));
  const comisiones: ComisionMigrada[] = [];
  const conOtraBase: InformeComisiones['conOtraBase'] = [];
  for (const i of porComision.values()) {
    const { data: op } = i.op;
    const donde = `operación ${op.numeroOperacion}`;
    const resumen = resumenDe.get(i.idComision);
    const deHoy = (asignaciones.get(op.cliente.id) ?? []).find(a => a.idVendedor === i.idVendedor)?.porcentaje;
    const candidatos = resumen ? resumen.porcentajes.get(op.cliente.id) ?? [] : [deHoy];
    if (candidatos.length > 1) {
      bloqueosInf.agregar('Su resumen tiene más de una asignación de su cliente', donde);
      continue;
    }
    const [porcentaje] = candidatos;
    if (!esPorcentaje(porcentaje)) {
      bloqueosInf.agregar(resumen
        ? 'Su resumen no tiene un porcentaje válido de su cliente' : 'Está pendiente y su vendedor no tiene hoy un porcentaje válido en su cliente', donde);
      continue;
    }
    if (resumen && porcentaje !== deHoy) avisosInf.agregar('El porcentaje de su resumen no es el de hoy: queda el del resumen', donde);
    if (resumenesCompletos && i.pago !== !!resumen) {
      avisosInf.agregar(i.pago ? 'Figura como pago y no está en ningún resumen: queda pendiente' : 'No figura como pago y está en un resumen: queda liquidada', donde);
    }
    const aCobrar = op.valoresNuevos?.cliente.aCobrar ?? 0;
    if (Math.abs(i.base - aCobrar) > ComisionVentaFactoryService.TOLERANCIA) {
      avisosInf.agregar('Su importe registrado no es el aCobrar de la operación: queda el registrado', `${op.numeroOperacion}: ${i.base} y ${aCobrar}`);
      conOtraBase.push({ numeroOperacion: op.numeroOperacion, idComision: i.idComision, registrada: i.base, aCobrar });
    }
    const monto = factory.montoDe(i.base, porcentaje);
    const previo = previas.get(i.idComision);
    comisiones.push({
      id: i.idComision,
      data: {
        ...factory.identidad({ ...op, idOperacion: i.op.id }, { idVendedor: i.idVendedor, porcentaje, base: i.base, monto }),
        base: i.base, monto, montoLiquidado: resumen ? monto : 0, saldo: resumen ? 0 : monto, anulada: false,
        idsLiquidacion: resumen ? [idLiquidacionVenta(resumen.id)] : [],
        actualizado: esNumero(previo) ? previo : ahora,
      } as ComisionVenta,
    });
  }

  // — Liquidaciones —
  const comisionPorId = new Map(comisiones.map(c => [c.id, c.data]));
  const liquidaciones = resumenes.map((r, i): LiquidacionVentaMigrada => {
    const donde = `resumenVenta/${r.id}`;
    // Las que faltan ya quedaron bloqueadas al armar su comisión.
    const lineas = r.informes.flatMap(({ idComision }) => {
      const c = comisionPorId.get(idComision);
      return c ? [lineaDe(idComision, c)] : [];
    }).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numeroOperacion - b.numeroOperacion);
    const suma = factory.redondear(lineas.reduce((acc, l) => acc + l.importe, 0));
    // El viejo sumaba sin redondear: hasta un centavo por línea. El resto es punto flotante.
    if (lineas.length === r.informes.length && Math.abs(suma - r.total) > 0.01 * lineas.length + 1e-6) {
      bloqueosRes.agregar(`Su total (${r.total}) no es la suma de sus comisiones (${suma})`, donde);
    }
    if (lineas.some(l => l.fecha.slice(0, 7) > `${r.anio}-${String(r.mes).padStart(2, '0')}`)) {
      avisosRes.agregar('Tiene operaciones posteriores a su período', donde);
    }
    const { apellido, nombre, cuit } = vendedores.get(r.idVendedor) as VendedorNuevo['datosPersonales'];
    return {
      id: idLiquidacionVenta(r.id),
      data: {
        numero: `${ID_NUMERADOR_VENTA}-${String(i + 1).padStart(4, '0')}`,
        idVendedor: r.idVendedor, vendedor: { apellido, nombre, cuit }, anio: r.anio, mes: r.mes, periodo: r.periodo,
        fechaEmision: r.fecha, lineas, total: r.total, estado: 'pagada',
        pago: { fecha: r.fecha, observacion: OBSERVACION_PAGO }, anulacion: null,
      },
    };
  });

  // — El snapshot de las operaciones —
  const registradas = new Map<string, AsignacionVenta[]>();
  for (const { data: c } of comisiones) {
    registradas.set(c.idOperacion, [...(registradas.get(c.idOperacion) ?? []), { idVendedor: c.idVendedor, porcentaje: c.porcentaje }]);
  }
  const snapshots: SnapshotComisiones[] = [];
  const sinComision: OperacionSinComision[] = [];
  const ajenas: string[] = [];
  let abiertas = 0;
  for (const [id, op] of operaciones) {
    const deHoy = asignaciones.get(op.cliente.id) ?? [];
    const suyas = registradas.get(id);
    if (estaAbierta(op)) {
      if (deHoy.length > 0) {
        abiertas++;
        snapshots.push({ id, comisiones: deHoy });
      } else if (op.cliente.comisiones?.length) ajenas.push(id);
    } else if (suyas) {
      snapshots.push({ id, comisiones: suyas.sort((a, b) => a.idVendedor.localeCompare(b.idVendedor)) });
    } else if (deHoy.length > 0) {
      snapshots.push({ id, comisiones: [] });
      sinComision.push({
        id, numeroOperacion: op.numeroOperacion, fecha: op.fecha, cliente: op.cliente.razonSocial, aCobrar: op.valoresNuevos?.cliente.aCobrar ?? null,
      });
    } else if (op.cliente.comisiones?.length) ajenas.push(id);
  }
  if (ajenas.length > 0) {
    sueltos.push(`operaciones: ${ajenas.length} ya tienen cliente.comisiones y H10 no les daría ninguna (${ejemplos(ajenas)}).`);
  }

  const bloqueos = [...sueltos, ...bloqueosInf.lineas(), ...bloqueosRes.lineas()];
  if (bloqueos.length === 0) {
    // Con otro bloqueo faltan comisiones por armar, y ésta acusaría a las propias.
    const deMas = f.comisionesVenta.map(d => d.id).filter(id => !comisionPorId.has(id));
    if (deMas.length > 0) bloqueos.push(`comisionesVenta: hay documentos que H10 no escribiría (${deMas.length}: ${ejemplos(deMas)}).`);
  }

  // — Conteos —
  const porVendedor = [...vendedores.keys()].flatMap((idVendedor): TotalDeVendedor[] => {
    const suyas = comisiones.filter(c => c.data.idVendedor === idVendedor).map(c => c.data);
    const suma = (campo: 'monto' | 'montoLiquidado' | 'saldo') => factory.redondear(suyas.reduce((acc, c) => acc + c[campo], 0));
    const liquidadas = suyas.filter(c => c.idsLiquidacion?.length).length;
    return suyas.length === 0 ? [] : [{
      idVendedor, nombre: nombreDe(idVendedor), comisiones: suyas.length, liquidadas, pendientes: suyas.length - liquidadas,
      monto: suma('monto'), montoLiquidado: suma('montoLiquidado'), saldo: suma('saldo'),
    }];
  });
  const total = (campo: 'comisiones' | 'liquidadas' | 'pendientes' | 'monto' | 'montoLiquidado' | 'saldo') =>
    factory.redondear(porVendedor.reduce((acc, v) => acc + v[campo], 0));
  const conteos: Record<string, number> = {
    comisiones: total('comisiones'), comisionesLiquidadas: total('liquidadas'), comisionesPendientes: total('pendientes'),
    montoComisiones: total('monto'), montoLiquidado: total('montoLiquidado'), saldoPendiente: total('saldo'),
    comisionesConOtraBase: conOtraBase.length,
    liquidaciones: liquidaciones.length, totalLiquidaciones: factory.redondear(liquidaciones.reduce((acc, l) => acc + l.data.total, 0)),
    operacionesConSuComision: registradas.size, operacionesSinComision: sinComision.length, operacionesAbiertasConVendedor: abiertas,
    operacionesSinTocar: operaciones.size - snapshots.length,
  };
  for (const v of porVendedor) {
    // Con dos vendedores del mismo nombre, el id los separa.
    const nombre = porVendedor.some(o => o !== v && o.nombre === v.nombre) ? `${v.nombre} (${v.idVendedor})` : v.nombre;
    conteos[`${nombre}: comisiones`] = v.comisiones;
    conteos[`${nombre}: monto`] = v.monto;
    conteos[`${nombre}: liquidado`] = v.montoLiquidado;
    conteos[`${nombre}: pendiente`] = v.saldo;
  }

  return {
    comisiones, liquidaciones, snapshots, conteos, bloqueos,
    avisos: [...avisosInf.lineas(), ...avisosRes.lineas()],
    informe: {
      porVendedor, operacionesSinComision: sinComision.sort((a, b) => a.numeroOperacion - b.numeroOperacion), conOtraBase,
      liquidaciones: liquidaciones.map(({ data: l }) => ({
        numero: l.numero, vendedor: nombreDe(l.idVendedor), periodo: l.periodo, comisiones: l.lineas.length, total: l.total,
      })),
    },
  };
}

export const OBSERVACION_PAGO = 'Migrada del sistema anterior, donde figuraba como resumen emitido. ' +
  'La fecha real de pago no estaba registrada.';

/** Como la arma `LiquidacionVentaService.emitir` para una comisión nunca liquidada. */
function lineaDe(idComision: string, c: ComisionVenta): LineaLiquidacionVenta {
  return {
    idComision, idOperacion: c.idOperacion, numeroOperacion: c.numeroOperacion, fecha: c.fecha, idCliente: c.idCliente,
    razonSocial: c.razonSocial, base: c.base, porcentaje: c.porcentaje, monto: c.monto, previo: 0, importe: c.monto, ajuste: false,
  };
}
