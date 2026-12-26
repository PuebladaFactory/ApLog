/* Herramientas de la migración a Vantruck — H6, los InformeOp y las liquidaciones (4.9 y 4.10): puro.
 *
 * El `total` de cada liquidación se COPIA; los subtotales salen de los InformeOp. Lo que no cierra
 * conserva su total y se lista. H6 no lee el Excel de las facturadas (RD31): todo lo emitido entra
 * 'emitido'. */

import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo, InformeLiqSnapshot, ReversionLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import { columnasPorTipo } from 'src/app/shared/utils/columnas-liquidacion.util';
import { estadoFinancieroDe, normalizarValoresFinancieros } from 'src/app/shared/utils/finanzas.util';
import { Agrupador, revisarCampos } from './h5-operaciones.util';
import { OperacionMigrada } from './h5-tableros.util';
import { enCentavos, LADOS } from './h5-valores.util';
import { armarPar, ParInformesOp } from './h6-informes-op.util';
import { cierra, descuentosConSigno, leerLiquidacion, LiquidacionVieja, OrigenLiq, sumaSubtotales } from './h6-lectura.util';
import { problemasDeInformesOp, problemasDeTotales } from './h6-plata.util';
import { perdedorasDeA15, reversionDeAnulada, reversionInventada, snapshotDe } from './h6-revertidos.util';
import { idInformeOp, PREFIJO_INFORME_LIQ, PREFIJO_INFORME_OP } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { operacionesMigradas } from './operaciones-migradas.util';
import { esMapa, Mapa } from './valores-legados.util';

export interface FuentesLiquidaciones {
  operaciones: DocLegado[];
  resumenLiq: DocLegado[];
  proforma: DocLegado[];
  clientes: DocLegado[];
  choferes: DocLegado[];
  proveedores: DocLegado[];
  numeradores: DocLegado[];
  informesOp: DocLegado[];
  informesLiq: DocLegado[];
  informesLiqSnapshots: DocLegado[];
  facturasVinculadas: DocLegado[];
  movimientosFin: DocLegado[];
}

export interface LiquidacionMigrada {
  id: string;
  data: Omit<InformeLiqNuevo, 'idInfLiq'>;
}

export interface SnapshotMigrado {
  id: string;
  data: InformeLiqSnapshot;
}

export interface PunterosDeOperacion {
  id: string;
  data: { informeOpCliente: string; informeOpChofer: string };
}

/** Sólo para el informe descargable. */
export interface InformeLiquidaciones {
  noCierran: { liquidacion: string; total: number; diferencia: number; operaciones: number[] }[];
  descuentosSinFormula: { liquidacion: string; descuentos: number[] }[];
  cobradas: string[];
  revertidas: { liquidacion: string; motivo: string; usuario: string; fecha: string }[];
  referenciasInexistentes: string[];
}

export interface ArmadoLiquidaciones {
  informesOp: ConId<InformeOpNuevo>[];
  liquidaciones: LiquidacionMigrada[];
  snapshots: SnapshotMigrado[];
  punteros: PunterosDeOperacion[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  informe: InformeLiquidaciones;
}

/** El tope de InformeOp por liquidación de `InformeLiqService`. */
const MAX_INFORMES_OP = 150;

const ejemplos = (ids: readonly string[]): string => ids.slice(0, 5).join(', ');

// ── Pre-condiciones ─────────────────────────────────────────────────────────────────

export function precondicionesLiquidaciones(f: FuentesLiquidaciones): string[] {
  const bloqueos: string[] = [];
  const frenar = (ids: readonly string[], mensaje: string) => {
    if (ids.length > 0) bloqueos.push(`${mensaje} (${ids.length}: ${ejemplos(ids)}).`);
  };
  const ids = (docs: readonly DocLegado[]) => docs.map(d => d.id);

  const nuevas = new Set(operacionesMigradas(f.operaciones));
  if (f.operaciones.length === 0) bloqueos.push('operaciones está vacía. Falta H5.');
  frenar(ids(f.operaciones.filter(d => !nuevas.has(d))), 'operaciones: hay documentos en la forma vieja. Falta H5');
  for (const [coleccion, prefijo] of [
    ['informesOp', PREFIJO_INFORME_OP], ['informesLiq', PREFIJO_INFORME_LIQ], ['informesLiqSnapshots', PREFIJO_INFORME_LIQ],
  ] as const) {
    frenar(ids(f[coleccion]).filter(id => !id.startsWith(prefijo)), `${coleccion}: hay documentos que no son de la migración`);
  }
  for (const coleccion of ['movimientosFin', 'facturasVinculadas'] as const) {
    frenar(ids(f[coleccion]), `${coleccion}: tiene documentos, y tiene que estar vacía`);
  }
  const deProforma = new Set(ids(f.proforma));
  frenar(ids(f.resumenLiq).filter(id => deProforma.has(id)), 'El mismo id existe en resumenLiq y en proforma');

  const conOtroPuntero = [...nuevas].filter(({ id, data }) => {
    const abierta = esMapa(data['estado']) && data['estado']['ciclo'] === 'abierta';
    const admitido = (puntero: unknown, derivado: string) => puntero === '' || (!abierta && puntero === derivado);
    return !admitido(data['informeOpCliente'], idInformeOp(id, 'cliente')) || !admitido(data['informeOpChofer'], idInformeOp(id, 'chofer'));
  });
  frenar(ids(conOtroPuntero), 'operaciones: hay punteros a un InformeOp que no es de la migración');
  return bloqueos;
}

// ── Campos conocidos ────────────────────────────────────────────────────────────────

/** Los que se copian o se leen, más los que se dejan a propósito, por ruta. */
const CONOCIDOS: Readonly<Record<string, readonly string[]>> = {
  '': [
    'anio', 'anuladoMotivo', 'anuladoPor', 'cobrado', 'columnas', 'descuentos', 'entidad', 'estado', 'estadoFinanciero', 'factura',
    'facturaUrl', 'facturaVinculada', 'fecha', 'fechaAnulacion', 'fechaCobro', 'formaPago', 'id', 'idInfLiq', 'mes', 'numeroInterno',
    'observaciones', 'operaciones', 'periodo', 'tipo', 'type', 'valores', 'valoresFinancieros',
  ],
  'entidad': ['cuit', 'id', 'razonSocial'],
  'valores': [
    'descuentoTotal', 'total', 'totalAcompaniante', 'totalAdExtra', 'totalContraParte', 'totalKmMonto', 'totalTarifaBase', 'totalkmMonto',
  ],
  'valoresFinancieros': ['saldo', 'total', 'totalCobrado'],
};

// ── Numeración ──────────────────────────────────────────────────────────────────────

const PREFIJO_SERIE = { cliente: 'LQCL', chofer: 'LQCH', proveedor: 'LQPR' } as const;

/** No renumera nada: avisa lo raro, y bloquea si el numerador daría un número ya usado. */
function revisarNumeracion(
  liquidaciones: readonly LiquidacionVieja[], numeradores: readonly DocLegado[], raros: Agrupador, avisos: string[], bloqueos: string[],
): void {
  const porNumero = new Map<string, LiquidacionVieja[]>();
  const maximos = new Map<string, number>();
  for (const liq of liquidaciones) {
    if (!liq.numeroInterno) continue;
    porNumero.set(liq.numeroInterno, [...(porNumero.get(liq.numeroInterno) ?? []), liq]);
    const partes = /^(LQCL|LQCH|LQPR)-(\d{4,})$/.exec(liq.numeroInterno);
    if (!partes || partes[1] !== PREFIJO_SERIE[liq.tipo]) raros.agregar('Su numeroInterno no tiene la forma de su serie: queda como está', liq.donde);
    if (partes) maximos.set(partes[1], Math.max(maximos.get(partes[1]) ?? 0, Number(partes[2])));
  }
  for (const [numero, suyas] of porNumero) {
    if (suyas.length < 2) continue;
    const [prefijo, cifras] = numero.split('-');
    const anterior = `${prefijo}-${String(Number(cifras) - 1).padStart(4, '0')}`;
    const falta = Number(cifras) > 1 && !porNumero.has(anterior) ? ` Falta la ${anterior}.` : '';
    const cada = suyas.map(l => `${l.fecha}, ${nombreDe(l)}, ${l.valores.total.toFixed(2)}`).join('; ');
    avisos.push(`El número ${numero} está ${suyas.length} veces: ${cada}.${falta} No se renumera.`);
  }
  for (const [prefijo, maximo] of maximos) {
    const ultimo = numeradores.find(d => d.id === prefijo)?.data['ultimoNumero'];
    if (typeof ultimo !== 'number' || ultimo < maximo) {
      bloqueos.push(`numeradores/${prefijo}: ultimoNumero es ${String(ultimo)} y la serie llega a ${maximo}. La próxima liquidación repetiría un número.`);
    }
  }
}

function nombreDe(liq: LiquidacionVieja): string {
  const { entidad } = liq.data;
  return esMapa(entidad) ? String(entidad['razonSocial']) : liq.idEntidad;
}

// ── Armado ──────────────────────────────────────────────────────────────────────────

const factory = new InformeLiqFactoryService();

/** El documento nuevo. `informes`, los de sus operaciones, en orden de numeroOperacion. */
function armarLiquidacion(
  liq: LiquidacionVieja, informes: readonly ConId<InformeOpNuevo>[], reversion: ReversionLiq | null,
): { data: Omit<InformeLiqNuevo, 'idInfLiq'>; formula: 'suma' | 'resta' | 'ninguna' } {
  const nuevos = factory.calcularValores([...informes], []);
  const { descuentos, formula } = descuentosConSigno(liq.descuentos, liq.valores.total, sumaSubtotales(liq.valores), sumaSubtotales(nuevos));
  const descuentoTotal = descuentos.reduce((acc, d) => acc + d.valor, 0);
  const { total } = liq.valores;
  const valoresFinancieros = normalizarValoresFinancieros({ total, totalCobrado: 0, totalAjustado: 0 }, total);
  const borrador = liq.estado === 'borrador';
  return {
    formula,
    data: {
      tipo: liq.tipo,
      entidad: informes[0].entidad,
      estado: reversion ? 'revertido' : borrador ? 'borrador' : 'emitido',
      numeroInterno: liq.numeroInterno,
      fechaCreacion: liq.fecha,
      fechaEmision: borrador ? null : liq.fecha,
      periodo: { ...liq.periodo },
      periodoClave: factory.clavePeriodo(liq.periodo),
      // En un revertido llevaría a InformeOp que están en otra liquidación vigente. No unificar con cantidadOperaciones.
      informesOp: reversion ? [] : informes.map(i => i.idInfOp),
      cantidadOperaciones: informes.length,
      // Un revertido no tiene InformeOp de los que derivarlos: van los suyos.
      valores: { ...(reversion ? liq.valores : nuevos), descuentoTotal, total },
      descuentos,
      columnas: liq.columnas,
      observaciones: liq.observaciones,
      valoresFinancieros,
      estadoFinanciero: borrador ? 'pendiente' : estadoFinancieroDe(valoresFinancieros),
      facturaUrl: null,
      factura: null,
      reversion,
      anulacion: null,
    },
  };
}

/** El tipo y la entidad de la liquidación son los de cada InformeOp suyo, y la entidad existe. */
function revisarEntidad(liq: LiquidacionVieja, informes: readonly InformeOpNuevo[], enBase: ReadonlySet<string>, bloqueos: Agrupador): void {
  if (informes.some(i => i.tipo !== liq.tipo)) bloqueos.agregar('Su tipo (chofer o proveedor) no es el de todas sus operaciones', liq.donde);
  else if (informes.some(i => i.entidad.id !== liq.idEntidad)) bloqueos.agregar('Su entidad no es la de todas sus operaciones', liq.donde);
  if (!enBase.has(`${liq.tipo}/${liq.idEntidad}`)) bloqueos.agregar('Su entidad no existe en la base', liq.donde);
}

/** Cada lado liquidado o en proforma tiene su liquidación o su borrador vigente, y al revés. */
function cruzarConOperaciones(
  operaciones: readonly OperacionMigrada[], vigentes: ReadonlyMap<string, LiquidacionVieja[]>, bloqueos: Agrupador,
): void {
  for (const { id, data } of operaciones) {
    for (const lado of LADOS) {
      const suyas = vigentes.get(`${lado}/${id}`) ?? [];
      for (const [bandera, que, cuantas] of [
        [data.estado.liquidacion[lado], 'liquidado', suyas.filter(l => l.estado !== 'borrador').length],
        [data.estado.proforma[lado], 'en proforma', suyas.filter(l => l.estado === 'borrador').length],
      ] as const) {
        const documento = que === 'liquidado' ? 'liquidación vigente' : 'borrador';
        if (bandera && cuantas === 0) bloqueos.agregar(`Su lado ${lado} está ${que} y no tiene ${documento}`, id);
        else if (!bandera && cuantas > 0) bloqueos.agregar(`Su lado ${lado} no está ${que} y tiene ${documento}`, id);
        else if (cuantas > 1) bloqueos.agregar(`Su lado ${lado} tiene más de una: ${documento}`, id);
      }
    }
  }
}

/** Una liquidación migrada que la app ya movió no se puede volver a escribir. */
function revisarYaMigradas(enBase: readonly DocLegado[], armadas: readonly LiquidacionMigrada[], avisos: Agrupador, bloqueos: Agrupador): void {
  const estados = new Map(armadas.map(l => [l.id, l.data.estado]));
  for (const { id, data } of enBase) {
    const [anterior, nuevo] = [data['estado'], estados.get(id)];
    if (!nuevo || anterior === nuevo) continue;
    if (anterior === 'facturado' && nuevo === 'emitido') {
      avisos.agregar("Está 'facturado': H6 la vuelve a 'emitido', y después hay que correr H6b", id);
    } else bloqueos.agregar(`Ya está migrada y su estado pasó a '${String(anterior)}' (H6 escribe '${nuevo}')`, id);
  }
}

/** Avisos que no cambian lo que se escribe. */
function avisarRarezas(liq: LiquidacionVieja, columnasConocidas: ReadonlySet<string>, avisos: Agrupador): void {
  const { donde, data } = liq;
  if (liq.estado !== 'borrador' && !liq.numeroInterno) avisos.agregar('No tiene numeroInterno: queda en null', donde);
  if (liq.valores.total < 0) avisos.agregar('Su total es negativo', donde);
  if (data['cobrado'] === true) avisos.agregar('Tiene cobrado en true, que no se copia', donde);
  if (data['factura'] || data['facturaUrl']) avisos.agregar('Tiene una factura vinculada en la app vieja, que no se copia', donde);
  if (liq.operaciones.length > MAX_INFORMES_OP) {
    avisos.agregar(`Tiene más de ${MAX_INFORMES_OP} operaciones, el tope de la app para crear una liquidación`, donde);
  }
  for (const c of new Set(liq.columnas)) {
    if (!columnasConocidas.has(c)) avisos.agregar(`Tiene la columna "${c}", que la app nueva no ofrece para ${liq.tipo}: queda como está`, donde);
  }
  revisarCampos(donde, data, CONOCIDOS, avisos);
  const deUnDescuento = Array.isArray(data['descuentos']) ? (data['descuentos'] as Mapa[]).flatMap(d => Object.keys(d)) : [];
  for (const k of new Set(deUnDescuento)) {
    if (k !== 'concepto' && k !== 'valor') avisos.agregar(`Campo desconocido "descuentos[].${k}", que no se copia`, donde);
  }
}

export function armarLiquidaciones(f: FuentesLiquidaciones, mapeo: MapeoIds, ahora: string): ArmadoLiquidaciones {
  const avisosLiq = new Agrupador('liquidación(es)');
  const bloqueosLiq = new Agrupador('liquidación(es)');
  const bloqueosOp = new Agrupador();
  const avisos: string[] = [];
  const bloqueos: string[] = [];
  const informe: InformeLiquidaciones = {
    noCierran: [], descuentosSinFormula: [], cobradas: [], revertidas: [], referenciasInexistentes: [],
  };

  // InformeOp.
  const operaciones = f.operaciones.map(d => ({ id: d.id, data: d.data as unknown as OperacionMigrada['data'] }));
  const pares = new Map<string, ParInformesOp>();
  for (const op of operaciones) {
    if (op.data.estado.ciclo === 'abierta') continue;
    if (!op.data.valoresNuevos) bloqueosOp.agregar('No tiene valoresNuevos', op.id);
    else pares.set(op.id, armarPar(op));
  }

  // Liquidaciones viejas.
  const porId = new Map(operaciones.map(op => [op.id, op]));
  const leer = (origen: OrigenLiq): LiquidacionVieja[] => f[origen].flatMap(doc =>
    leerLiquidacion(origen, doc, {
      mapeo, operaciones: porId, anotar: { avisos: avisosLiq, bloqueos: bloqueosLiq }, inexistentes: informe.referenciasInexistentes,
    }) ?? []);
  const viejas = [...leer('resumenLiq'), ...leer('proforma')];
  const perdedoras = perdedorasDeA15(viejas, bloqueosLiq, bloqueosOp);

  const liquidaciones: LiquidacionMigrada[] = [];
  const snapshots: SnapshotMigrado[] = [];
  const vigentes = new Map<string, LiquidacionVieja[]>();
  const enBase = new Set([
    ...f.clientes.map(d => `cliente/${d.id}`), ...f.choferes.map(d => `chofer/${d.id}`), ...f.proveedores.map(d => `proveedor/${d.id}`),
  ]);
  const columnas = {
    cliente: new Set(columnasPorTipo('cliente').map(c => c.nombre)),
    chofer: new Set(columnasPorTipo('chofer').map(c => c.nombre)),
    proveedor: new Set(columnasPorTipo('proveedor').map(c => c.nombre)),
  };
  let invertidas = 0;

  for (const liq of viejas) {
    const informes = liq.operaciones.flatMap(op => pares.get(op.id)?.[liq.lado] ?? []);
    if (informes.length !== liq.operaciones.length) continue;
    revisarEntidad(liq, informes, enBase, bloqueosLiq);
    avisarRarezas(liq, columnas[liq.tipo], avisosLiq);
    if (liq.data['cobrado'] === true) informe.cobradas.push(liq.donde);

    const ganadoras = perdedoras.get(liq.id);
    let reversion: ReversionLiq | null = null;
    if (liq.estado === 'anulado') {
      reversion = reversionDeAnulada(liq);
      if (!reversion) {
        bloqueosLiq.agregar('Está anulada y le falta el motivo, el usuario o la fecha de la anulación', liq.donde);
        continue;
      }
    } else if (ganadoras) reversion = reversionInventada(liq, ganadoras, f.informesLiq, ahora);

    const { data, formula } = armarLiquidacion(liq, informes, reversion);
    liquidaciones.push({ id: liq.id, data });
    if (formula === 'resta') invertidas++;
    if (reversion) {
      snapshots.push({ id: liq.id, data: snapshotDe(liq.id, reversion.fecha, informes) });
      informe.revertidas.push({ liquidacion: liq.donde, ...reversion });
    } else {
      for (const inf of informes) {
        inf.estado = liq.estado === 'borrador' ? 'proforma' : 'liquidado';
        inf.idInfLiq = liq.id;
        const clave = `${liq.lado}/${inf.idOperacion}`;
        vigentes.set(clave, [...(vigentes.get(clave) ?? []), liq]);
      }
    }

    const { valores, descuentos } = data;
    if (!cierra(sumaSubtotales(valores), valores.descuentoTotal, valores.total)) {
      avisosLiq.agregar('Sus subtotales y descuentos no dan su total, que se conserva', liq.donde);
      informe.noCierran.push({
        liquidacion: liq.donde, total: valores.total,
        diferencia: enCentavos(valores.total - sumaSubtotales(valores) - valores.descuentoTotal),
        operaciones: liq.operaciones.map(op => op.data.numeroOperacion),
      });
    }
    if (formula === 'ninguna' && descuentos.length > 0) {
      avisosLiq.agregar('Ninguna fórmula explica su total con sus descuentos: quedan con su signo', liq.donde);
      informe.descuentosSinFormula.push({ liquidacion: liq.donde, descuentos: descuentos.map(d => d.valor) });
    }
  }

  // El cliente queda bloqueado mientras el lado chofer esté en un borrador, esté como esté el suyo.
  const informesOp: ConId<InformeOpNuevo>[] = [];
  for (const par of pares.values()) {
    par.cliente.bloqueadoPorContraparte = par.chofer.estado === 'proforma';
    informesOp.push(par.cliente, par.chofer);
  }

  revisarNumeracion(viejas, f.numeradores, avisosLiq, avisos, bloqueos);
  revisarYaMigradas(f.informesLiq, liquidaciones, avisosLiq, bloqueosLiq);
  bloqueos.push(...problemasDeInformesOp(operaciones, informesOp.map(i => ({ id: i.id, data: i }))));
  // Sin todas las liquidaciones armadas, el cruce y las sumas repetirían la misma falla con otro nombre.
  if (liquidaciones.length === f.resumenLiq.length + f.proforma.length) {
    cruzarConOperaciones(operaciones, vigentes, bloqueosOp);
    bloqueos.push(...problemasDeTotales(f.resumenLiq, f.proforma, liquidaciones));
  } else bloqueos.push('El cruce con las operaciones y el control de totales no se hicieron: hay liquidaciones que no se pudieron armar.');

  const cuantos = <T>(lista: readonly T[], cumple: (x: T) => boolean) => lista.filter(cumple).length;
  return {
    informesOp, liquidaciones, snapshots,
    punteros: [...pares].map(([id, par]) => ({ id, data: { informeOpCliente: par.cliente.id, informeOpChofer: par.chofer.id } })),
    conteos: {
      informesOp: informesOp.length,
      informesOpActivos: cuantos(informesOp, i => i.estado === 'activo'),
      informesOpEnProforma: cuantos(informesOp, i => i.estado === 'proforma'),
      informesOpLiquidados: cuantos(informesOp, i => i.estado === 'liquidado'),
      informesOpBloqueados: cuantos(informesOp, i => i.bloqueadoPorContraparte),
      liquidaciones: liquidaciones.length,
      emitidas: cuantos(liquidaciones, l => l.data.estado === 'emitido'),
      borradores: cuantos(liquidaciones, l => l.data.estado === 'borrador'),
      revertidas: snapshots.length,
      operacionesConPunteros: pares.size,
      referenciasInexistentes: informe.referenciasInexistentes.length,
      conDescuentosInvertidos: invertidas,
      noCierran: informe.noCierran.length,
      cobradas: informe.cobradas.length,
    },
    avisos: [...avisos, ...avisosLiq.lineas()],
    bloqueos: [...bloqueos, ...bloqueosLiq.lineas(), ...bloqueosOp.lineas()],
    informe,
  };
}
