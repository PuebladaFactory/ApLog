/* Base sintética de los specs de H6: las operaciones las migra H5 de verdad, y las liquidaciones
 * viejas se arman sobre ellas. Ningún dato real. */

import { TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { base as baseOperaciones, choferViejo, estadoViejo, mapeoDe, opVieja, unidad } from './h5-operaciones.fixtures';
import { prepararOperaciones } from './h5-operaciones.service';
import { OperacionMigrada } from './h5-tableros.util';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { MapeoIds } from './mapeo-ids-persistencia.util';

export const AHORA = '2026-12-26T18:30:00.000Z';

const LEGADO: Record<TipoEntidadLiq, Record<string, number>> = {
  cliente: { c1: 1001, c2: 1002, c3: 1003 }, chofer: { ch1: 2001, ch2: 2002, mig_chofer_2900: 2900 }, proveedor: { p1: 3001 },
};

const lado = (tarifaBase: number, total: number, kmAdicional: number, adExtraValor: number): Doc =>
  ({ tarifaBase, kmAdicional, acompValor: 0, adExtraValor, ...{ aCobrar: total, aPagar: total } });

/** Los ids legados de las operaciones de la base, por id de documento. */
export type Legados = Record<string, number>;

export interface Escenario {
  b: Base;
  mapeo: MapeoIds;
  legados: Legados;
}

/** Una liquidación vieja de esas operaciones, con sus importes. `signo`: la fórmula del modelo viejo. */
export function liqVieja(
  { b, legados }: Escenario, tipo: TipoEntidadLiq, numero: number, entidad: string, ops: string[], extra: Doc = {},
  descuentos: Doc[] = [], signo: 1 | -1 = 1,
): Doc {
  const cliente = tipo === 'cliente';
  const suma = (de: (op: OperacionMigrada['data']) => number) =>
    ops.reduce((acc, id) => acc + (b['operaciones'][id] ? de(b['operaciones'][id] as unknown as OperacionMigrada['data']) : 0), 0);
  const valores = {
    totalTarifaBase: suma(o => (cliente
      ? (o.valoresNuevos?.cliente.tarifaBase ?? 0) * o.multiplicadorCliente
      : (o.valoresNuevos?.chofer.tarifaBase ?? 0) * o.multiplicadorChofer)),
    totalAcompaniante: suma(o => o.valoresNuevos?.[cliente ? 'cliente' : 'chofer'].acompValor ?? 0),
    totalkmMonto: suma(o => o.valoresNuevos?.[cliente ? 'cliente' : 'chofer'].kmAdicional ?? 0),
    totalAdExtra: suma(o => o.valoresNuevos?.[cliente ? 'cliente' : 'chofer'].adExtraValor ?? 0),
  };
  const descuentoTotal = descuentos.reduce((acc, d) => acc + (d['valor'] as number), 0);
  const total = Object.values(valores).reduce((acc, v) => acc + v, 0) + signo * descuentoTotal;
  const prefijo = { cliente: 'LQCL', chofer: 'LQCH', proveedor: 'LQPR' }[tipo];
  return {
    idInfLiq: 1800000000000 + numero, numeroInterno: `${prefijo}-${String(numero).padStart(4, '0')}`, tipo, fecha: '2025-07-02',
    entidad: { id: LEGADO[tipo][entidad], razonSocial: `Entidad ${entidad}`, cuit: 30222222229 },
    operaciones: ops.map(id => legados[id]), valores: { ...valores, descuentoTotal, total, totalContraParte: 1 },
    descuentos, columnas: ['Fecha', 'A Cobrar'], observaciones: 'nota', estado: 'emitido', cobrado: false, ...extra,
  };
}

/**
 * Las de H5 más: o10 de proveedor y con multiplicador en los dos lados; o11 con base manual, cliente
 * liquidado y chofer en proforma; o12 con el cliente en multiplicador 0. Liquidaciones:
 * cl1 (o2, o3), cl2 (o1, o8, o10, o11, o12), ch1 (o2), ch2 (o1, o4, o12, descuento que suma), ch3 (o8,
 * descuento que resta) y pr1 (o10); borrador pf1 (o5, o11).
 */
export async function escenario(): Promise<Escenario> {
  const b = await baseOperaciones();
  Object.assign(b['operaciones'], {
    o10: opVieja(1700000000010, {
      chofer: choferViejo(2002, 3001, { vehiculo: [unidad('BBB222')] }), patenteChofer: 'BBB222',
      multiplicadorCliente: 1.5, multiplicadorChofer: 0.5, valores: { cliente: lado(1650, 1725.5, 50, 25.5), chofer: lado(450, 480, 30, 0) },
    }),
    o11: opVieja(1700000000011, {
      estado: estadoViejo('facCliente', 'proformaCh'), valores: { cliente: lado(5000, 5075.5, 50, 25.5), chofer: lado(900, 930, 30, 0) },
    }),
    o12: opVieja(1700000000012, {
      multiplicadorCliente: 0, valores: { cliente: lado(0, 0, 0, 0), chofer: lado(900, 930, 30, 0) },
    }),
  });
  const legados: Legados = Object.fromEntries(Object.entries(b['operaciones']).map(([id, d]) => [id, d['idOperacion'] as number]));
  const mapeo = mapeoDe(b['operaciones']);
  const plan = await prepararOperaciones(lector(b), async () => mapeo);
  if (plan.bloqueos.length > 0) throw new Error(plan.bloqueos.join('\n'));
  aplicar(b, plan.escrituras);

  const e: Escenario = { b, mapeo, legados };
  b['resumenLiq'] = {
    cl1: liqVieja(e, 'cliente', 1, 'c3', ['o3', 'o2']),
    cl2: liqVieja(e, 'cliente', 2, 'c3', ['o1', 'o8', 'o10', 'o11', 'o12'], { mes: 'Junio', anio: 2025, periodo: 'mes', cobrado: true }),
    ch1: liqVieja(e, 'chofer', 1, 'ch1', ['o2'], { mes: 'Marzo', periodo: '1° quincena' }),
    ch2: liqVieja(e, 'chofer', 2, 'ch1', ['o1', 'o4', 'o12'], { mes: 'Junio', anio: 2025, periodo: 'quincena' }, [{ concepto: 'gasoil', valor: -100 }]),
    ch3: liqVieja(e, 'chofer', 3, 'mig_chofer_2900', ['o8'], {}, [{ concepto: 'gasoil', valor: 50 }, { concepto: 'nada', valor: 0 }], -1),
    pr1: liqVieja(e, 'proveedor', 1, 'p1', ['o10']),
  };
  b['proforma'] = {
    pf1: liqVieja(e, 'chofer', 9, 'ch1', ['o5', 'o11'], { estado: 'borrador', numeroInterno: '', mes: 'Junio', anio: 2025, periodo: '2° quincena' }),
  };
  Object.assign(b['numeradores'], { LQCH: { ultimoNumero: 9 }, LQPR: { ultimoNumero: 9 } });
  return e;
}
