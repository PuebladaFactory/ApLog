import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { AsignacionVenta } from 'src/app/interfaces/vendedor-nuevo';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { recalcularComisiones } from './recalculo-comisiones.util';

const op = (id: string, comisiones?: AsignacionVenta[], valoresNuevos: unknown = { cliente: { aCobrar: 1000 } }) => ({
  id, idOperacion: id, numeroOperacion: 7, fecha: '2026-03-10', valoresNuevos,
  cliente: { id: 'c1', razonSocial: 'Uno', cuit: 1, ...(comisiones ? { comisiones } : {}) },
}) as unknown as ConId<Operacion>;
const V1 = [{ idVendedor: 'v1', porcentaje: 10 }];
const factory = new ComisionVentaFactoryService();
const correr = (ops: ConId<Operacion>[], guardadas: ConId<ComisionVenta>[] = []) => recalcularComisiones(ops, guardadas, () => V1, factory, 5);
const guardar = (ops: ConId<Operacion>[]) => [...correr(ops).esperadas].map(([id, c]) => ({ ...c, id }) as ConId<ComisionVenta>);

describe('recalcularComisiones', () => {
  it('sin snapshot, la completa con las asignaciones; con [] no toca nada', () => {
    const r = correr([op('a'), op('b', [])]);
    expect(r.diferencias.map(d => [d.id, d.estado])).toEqual([['a_v1', 'nueva']]);
    expect(r.escriturasOps).toEqual([{ coleccion: 'operaciones', id: 'a', modo: 'actualizar', data: { 'cliente.comisiones': V1 } }]);
    expect(r.opsConVendedores).toBe(1);
  });

  it('lo guardado igual no se escribe; distinto, conserva lo liquidado', () => {
    const [guardada] = guardar([op('a', V1)]);
    expect(correr([op('a', V1)], [guardada])).toEqual(jasmine.objectContaining({ iguales: 1, diferencias: [], escriturasComisiones: [] }));
    const r = correr([op('a', V1)], [{ ...guardada, base: 500, monto: 50, montoLiquidado: 50, saldo: 0, idsLiquidacion: ['l1'] }]);
    expect(r.diferencias[0]).toEqual({ id: 'a_v1', estado: 'distinta', numeroOperacion: 7, campos: ['base: 500 → 1000', 'monto: 50 → 100', 'saldo: 0 → 50'] });
    expect(r.escriturasComisiones[0].data).toEqual(jasmine.objectContaining({ montoLiquidado: 50, saldo: 50, idsLiquidacion: ['l1'], actualizado: 5 }));
  });

  it('la que ya no corresponde queda anulada, sin id en el cuerpo', () => {
    const [guardada] = guardar([op('a', V1)]);
    const r = correr([], [{ ...guardada, montoLiquidado: 100, saldo: 0 }]);
    expect(r.diferencias[0].estado).toBe('anular');
    expect(r.escriturasComisiones[0].data).toEqual(jasmine.objectContaining({ monto: 0, saldo: -100, anulada: true }));
    expect('id' in r.escriturasComisiones[0].data).toBeFalse();
  });

  it('una operación sin valores es un error y no se completa', () => {
    const r = correr([op('a', undefined, null)]);
    expect(r.errores.map(e => e.idOperacion)).toEqual(['a']);
    expect(r.escriturasOps).toEqual([]);
  });
});
