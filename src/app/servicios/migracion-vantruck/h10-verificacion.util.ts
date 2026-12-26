/* Herramientas de la migración a Vantruck — H10, la verificación: puro.
 *
 * Lo releído contra lo armado, y lo que tiene que valer sin mirar el armado: el saldo de cada comisión,
 * las liquidaciones y las comisiones entre sí, y que el Recálculo de comisiones no tenga nada que
 * agregar ni anular. */

import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { ConId } from 'src/app/interfaces/conId';
import { LiquidacionVenta } from 'src/app/interfaces/liquidacion-venta';
import { Operacion } from 'src/app/interfaces/operacion';
import { recalcularComisiones } from 'src/app/servicios/desarrollo/recalculo-comisiones.util';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { compararColeccion, MAX_PROBLEMAS } from './h5-verificacion.util';
import { ArmadoComisiones, asignacionesPorCliente, FuentesComisiones, ID_NUMERADOR_VENTA } from './h10-comisiones.util';
import { DocLegado } from './mapeo-ids.util';

/** `operacionesAntes`: las leídas al preparar. En ellas sólo puede cambiar `cliente.comisiones`. */
export function problemasDeComisiones(
  armado: Pick<ArmadoComisiones, 'comisiones' | 'liquidaciones' | 'snapshots'>,
  operacionesAntes: readonly DocLegado[],
  releido: FuentesComisiones,
): string[] {
  const problemas: string[] = [];
  const snapshots = new Map(armado.snapshots.map(s => [s.id, s.comisiones]));
  compararColeccion('operaciones', operacionesAntes.map(({ id, data }) => {
    const comisiones = snapshots.get(id);
    return { id, data: comisiones ? { ...data, cliente: { ...data['cliente'] as object, comisiones } } : data };
  }), releido.operaciones, problemas);
  compararColeccion('comisionesVenta', armado.comisiones, releido.comisionesVenta, problemas);
  compararColeccion('liquidacionesVenta', armado.liquidaciones, releido.liquidacionesVenta, problemas);
  const ultimo = releido.numeradores.find(d => d.id === ID_NUMERADOR_VENTA)?.data['ultimoNumero'];
  if (ultimo !== releido.liquidacionesVenta.length) {
    problemas.push(`numeradores/${ID_NUMERADOR_VENTA}: ultimoNumero es ${String(ultimo)} y hay ${releido.liquidacionesVenta.length} liquidaciones.`);
  }

  revisarSaldos(releido, problemas);
  problemas.push(...problemasDelRecalculo(releido));

  if (problemas.length <= MAX_PROBLEMAS) return problemas;
  return [`${problemas.length} problemas en total; se listan los primeros ${MAX_PROBLEMAS}.`, ...problemas.slice(0, MAX_PROBLEMAS)];
}

/** El saldo de cada comisión, y cada línea con su comisión y al revés. */
function revisarSaldos(releido: FuentesComisiones, problemas: string[]): void {
  const factory = new ComisionVentaFactoryService();
  const comisiones = new Map(releido.comisionesVenta.map(d => [d.id, d.data as unknown as ComisionVenta]));
  const enLineas = new Map<string, string[]>();
  for (const { id, data } of releido.liquidacionesVenta) {
    for (const linea of (data as unknown as LiquidacionVenta).lineas) {
      enLineas.set(linea.idComision, [...(enLineas.get(linea.idComision) ?? []), id]);
      const c = comisiones.get(linea.idComision);
      if (!c) problemas.push(`liquidacionesVenta/${id}: lleva la comisión ${linea.idComision}, que no existe.`);
      else if (linea.importe !== c.montoLiquidado) problemas.push(`liquidacionesVenta/${id}: el importe de ${linea.idComision} no es su montoLiquidado.`);
    }
  }
  for (const [id, c] of comisiones) {
    if (c.saldo !== factory.redondear(c.monto - c.montoLiquidado)) problemas.push(`comisionesVenta/${id}: su saldo no es monto − montoLiquidado.`);
    const suyas = enLineas.get(id) ?? [];
    if (suyas.join() !== (c.idsLiquidacion ?? []).join()) {
      problemas.push(`comisionesVenta/${id}: dice estar en ${(c.idsLiquidacion ?? []).join(', ') || 'ninguna liquidación'} y la llevan ${suyas.join(', ') || 'ninguna'}.`);
    }
    if (suyas.length === 0 && c.montoLiquidado !== 0) problemas.push(`comisionesVenta/${id}: tiene montoLiquidado y ninguna liquidación.`);
  }
}

/** El Recálculo sobre lo releído, sin escribir. Una comisión cuya base registrada no es el aCobrar de su
 *  operación da 'distinta' a propósito: queda lo registrado (RD34). Cualquier otra diferencia es un problema. */
export function problemasDelRecalculo(releido: Pick<FuentesComisiones, 'operaciones' | 'comisionesVenta' | 'clientes'>): string[] {
  const operaciones = new Map(releido.operaciones.map(d =>
    [d.id, { ...d.data, id: d.id, idOperacion: d.id } as unknown as ConId<Operacion>]));
  const guardadas = releido.comisionesVenta.map(d => ({ ...d.data, id: d.id }) as unknown as ConId<ComisionVenta>);
  const asignaciones = asignacionesPorCliente(releido.clientes);
  const { diferencias, errores, escriturasOps } = recalcularComisiones(
    [...operaciones.values()].filter(op => op.estado?.ciclo !== 'abierta'), guardadas,
    id => asignaciones.get(id) ?? [], new ComisionVentaFactoryService(), 0,
  );
  const conOtraBase = new Set(guardadas
    .filter(c => c.base !== operaciones.get(c.idOperacion)?.valoresNuevos?.cliente.aCobrar).map(c => c.id));
  const soloImportes = (campos: readonly string[]) => campos.every(c => /^(base|monto|saldo): /.test(c));
  return [
    ...errores.map(e => `Recálculo de comisiones: operaciones/${e.idOperacion}: ${e.mensaje}`),
    ...escriturasOps.map(e => `Recálculo de comisiones: completaría cliente.comisiones de operaciones/${e.id}.`),
    ...diferencias.filter(d => !(d.estado === 'distinta' && conOtraBase.has(d.id) && soloImportes(d.campos)))
      .map(d => `Recálculo de comisiones: ${d.id} daría '${d.estado}'${d.campos.length > 0 ? ` (${d.campos.join('; ')})` : ''}.`),
  ];
}
