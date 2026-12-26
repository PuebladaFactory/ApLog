/* Base sintética de los specs de H10: las operaciones las migra H5 de verdad, y los informes y
 * resúmenes de venta viejos se arman sobre ellas. Ningún dato real. */

import { VendedorNuevo } from 'src/app/interfaces/vendedor-nuevo';
import { base as baseOperaciones, mapeoDe } from './h5-operaciones.fixtures';
import { prepararOperaciones } from './h5-operaciones.service';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { MapeoIds } from './mapeo-ids-persistencia.util';

export const AHORA = 1798300000000;

export interface Escenario {
  b: Base;
  mapeo: MapeoIds;
}

const vendedor = (apellido: string, cuit: number): Doc => {
  const v: VendedorNuevo = { datosPersonales: { apellido, nombre: 'Nombre', cuit, celular: '', email: '' }, activo: true };
  return v as unknown as Doc;
};

export const aCobrarDe = (b: Base, idOp: string): number =>
  (b['operaciones'][idOp]['valoresNuevos'] as { cliente: { aCobrar: number } }).cliente.aCobrar;

/**
 * Clientes: c3 con v1 (10 %) y v2 (5 %); c2 con v1 (4 %); c1 sin vendedor.
 * Comisiones: o1 de v1 y de v2; o2 y o3 (c3) de v1; o4 (c2) de v1.
 * Resúmenes: r1 (junio) lleva o1 de v1 y o4, y a c3 le pagó el 8 %; r2 (marzo) lleva o2 al 10 %.
 * Sin comisión: o6 y o8, cerradas de c3; o5, de c1; o7, abierta de c3.
 */
export async function escenario(): Promise<Escenario> {
  const b = await baseOperaciones();
  const legados = Object.fromEntries(Object.entries(b['operaciones']).map(([id, d]) => [id, d['idOperacion'] as number]));
  const mapeo = mapeoDe(b['operaciones']);
  const plan = await prepararOperaciones(lector(b), async () => mapeo);
  if (plan.bloqueos.length > 0) throw new Error(plan.bloqueos.join('\n'));
  aplicar(b, plan.escrituras);
  agregarVentas(b, legados);
  return { b, mapeo };
}

/** Los vendedores, los informes y los resúmenes de venta viejos, sobre las operaciones ya migradas. */
export function agregarVentas(b: Base, legados: Record<string, number>): void {
  const fecha = (id: string) => b['operaciones'][id]['fecha'];
  const informe = (idInfVenta: number, idOp: string, idVendedor: number, idCliente: number, pago: boolean): Doc => ({
    idInfVenta, idOperacion: legados[idOp], idVendedor, idCliente, fecha: fecha(idOp), pago,
    valoresOp: { totalCliente: aCobrarDe(b, idOp), totalChofer: 1 },
  });
  const asignacion = (idCliente: number, porcentaje: number): Doc => ({ idAsignacion: idCliente, idCliente, porcentaje, totalCliente: 1, totalComision: 1 });
  const enResumen = (idOp: string, idCliente: number): Doc =>
    ({ idOp: legados[idOp], idCliente, fecha: fecha(idOp), totalCliente: aCobrarDe(b, idOp), totalChofer: 1 });

  b['clientes']['c1']['comisionesVenta'] = [];
  b['clientes']['c2']['comisionesVenta'] = [{ idVendedor: 'v1', porcentaje: 4 }];
  b['clientes']['c3']['comisionesVenta'] = [{ idVendedor: 'v1', porcentaje: 10 }, { idVendedor: 'v2', porcentaje: 5 }];
  Object.assign(b, {
    vendedores: { v1: vendedor('Uno', 20111111112), v2: vendedor('Dos', 20222222223) },
    _backup_mapeoIds: { vendedores: { entradas: { '5001': 'v1', '5002': 'v2' } } },
    informesVenta: {
      i1: informe(901, 'o1', 5001, 1003, true), i2: informe(902, 'o1', 5002, 1003, false),
      i3: informe(903, 'o2', 5001, 1003, true), i4: informe(904, 'o3', 5001, 1003, false),
      i5: informe(905, 'o4', 5001, 1002, true),
    },
    resumenVenta: {
      r1: {
        idResumen: 701, idVendedor: 5001, fecha: '2025-07-03', periodo: { mes: 6, anio: 2025 }, idsInfVenta: [905, 901],
        operaciones: [enResumen('o4', 1002), enResumen('o1', 1003)], asignacionesExt: [asignacion(1003, 8), asignacion(1002, 4)],
        total: aCobrarDe(b, 'o1') * 0.08 + aCobrarDe(b, 'o4') * 0.04,
      },
      r2: {
        idResumen: 702, idVendedor: 5001, fecha: '2025-04-01', periodo: { mes: 3, anio: 2025 }, idsInfVenta: [903],
        operaciones: [enResumen('o2', 1003)], asignacionesExt: [asignacion(1003, 10)], total: aCobrarDe(b, 'o2') * 0.1,
      },
    },
    comisionesVenta: {}, liquidacionesVenta: {},
  });
}
