import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import {
  FiltrosInformeComprobantes, MAX_MESES_INFORME, armarInforme, excesoRangoInforme, mesesEntre, rangoInicialInforme,
  tieneRespaldoFiscal,
} from './informe-comprobantes-externos.util';

/** Comprobante mínimo: total = neto + impuestos (el invariante de B4a). */
function comp(p: Partial<ComprobanteExterno> & { neto?: number; iva?: number } = {}): ComprobanteExterno {
  const neto = p.neto ?? 1000;
  const iva = p.iva ?? 210;
  return {
    idComprobante: 'x', tipoComprobante: 'factura', letra: 'A', puntoVenta: '00001', numero: '00000001',
    sentido: 'egreso',
    entidad: { id: 'ypf', nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979 },
    fecha: '2026-10-15', periodo: '2026-10', vencimiento: null,
    idCategoria: 'comb', categoria: 'Combustible', naturaleza: 'eventual', idVehiculo: '', vehiculo: '',
    valores: { neto, impuestos: iva ? [{ tipo: 'iva', detalle: '', alicuota: 21, importe: iva }] : [], total: neto + iva },
    valoresFinancieros: { total: neto + iva, totalPagado: 0, totalAjustado: 0, saldo: neto + iva },
    estadoFinanciero: 'pendiente', observaciones: '', estado: 'vigente', anulacion: null, usuario: 'a@b.c',
    ...p,
  };
}

function filtros(p: Partial<FiltrosInformeComprobantes> = {}): FiltrosInformeComprobantes {
  return { desde: '2026-10', hasta: '2026-12', respaldo: 'todos', naturaleza: 'todas', idEntidad: '', idVehiculo: '', ...p };
}

describe('informe-comprobantes-externos.util (B7)', () => {

  describe('rango', () => {
    it('mesesEntre: inclusive, cruzando el año; vacío si está invertido', () => {
      expect(mesesEntre('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
      expect(mesesEntre('2026-03', '2026-03')).toEqual(['2026-03']);
      expect(mesesEntre('2026-04', '2026-03')).toEqual([]);
    });

    it('el rango por defecto son los últimos 12 meses, el actual incluido', () => {
      expect(rangoInicialInforme('2026-11-29')).toEqual({ desde: '2025-12', hasta: '2026-11' });
      expect(rangoInicialInforme('2026-01-05')).toEqual({ desde: '2025-02', hasta: '2026-01' });
      expect(mesesEntre('2025-12', '2026-11').length).toBe(12);
    });

    it('el tope del rango', () => {
      expect(excesoRangoInforme('2025-01', '2026-12')).toBeNull();
      expect(MAX_MESES_INFORME).toBe(24);
      expect(excesoRangoInforme('2024-12', '2026-12')).toContain('24 meses');
    });
  });

  it('agrupa varias categorías y varios meses, con los tres totales (fila, columna, general)', () => {
    const informe = armarInforme([
      comp({ periodo: '2026-10', neto: 1000, iva: 210 }),                                         // Combustible oct 1210
      comp({ periodo: '2026-10', neto: 500, iva: 105 }),                                          // Combustible oct 605
      comp({ periodo: '2026-12', neto: 2000, iva: 420 }),                                         // Combustible dic 2420
      comp({ periodo: '2026-10', idCategoria: 'seg', categoria: 'Seguros', neto: 3000, iva: 0 }), // Seguros oct 3000
      comp({ periodo: '2026-11', idCategoria: 'seg', categoria: 'Seguros', neto: 3000, iva: 0 }), // Seguros nov 3000
    ], filtros());

    const t = informe.egresos;
    expect(t.meses).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(t.filas.map(f => f.categoria)).toEqual(['Combustible', 'Seguros']);

    const [comb, seg] = t.filas;
    expect(comb.porMes.map(c => c.total)).toEqual([1815, 0, 2420]);
    expect(comb.porMes.map(c => c.neto)).toEqual([1500, 0, 2000]);
    expect(comb.porMes.map(c => c.cantidad)).toEqual([2, 0, 1]);
    expect(comb.total).toEqual({ total: 4235, neto: 3500, cantidad: 3 });
    expect(seg.total).toEqual({ total: 6000, neto: 6000, cantidad: 2 });

    expect(t.totalPorMes.map(c => c.total)).toEqual([4815, 3000, 2420]);
    expect(t.totalPorMes.map(c => c.neto)).toEqual([4500, 3000, 2000]);
    expect(t.total).toEqual({ total: 10235, neto: 9500, cantidad: 5 });
    expect(informe.ingresos.filas).toEqual([]);
  });

  it('agrupa por el PERÍODO (mes del servicio), no por la fecha: un transporte de noviembre facturado en diciembre es de noviembre', () => {
    const t = armarInforme([
      comp({ idCategoria: 'tr', categoria: 'Transporte', periodo: '2026-11', fecha: '2026-12-03', neto: 800, iva: 168 }),
    ], filtros()).egresos;
    expect(t.filas[0].porMes.map(c => c.total)).toEqual([0, 968, 0]);
    expect(t.totalPorMes.map(c => c.total)).toEqual([0, 968, 0]);
  });

  it('un mes sin comprobantes aparece en cero, no desaparece de la tabla', () => {
    const t = armarInforme([comp({ periodo: '2026-10' })], filtros({ desde: '2026-09', hasta: '2026-12' })).egresos;
    expect(t.meses).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(t.filas[0].porMes.length).toBe(4);
    expect(t.totalPorMes).toEqual([
      { total: 0, neto: 0, cantidad: 0 },
      { total: 1210, neto: 1000, cantidad: 1 },
      { total: 0, neto: 0, cantidad: 0 },
      { total: 0, neto: 0, cantidad: 0 },
    ]);
    // Sin ningún comprobante, la tabla conserva sus columnas en cero.
    const vacia = armarInforme([], filtros()).egresos;
    expect(vacia.totalPorMes.length).toBe(3);
    expect(vacia.total).toEqual({ total: 0, neto: 0, cantidad: 0 });
  });

  it('devengado: un comprobante anulado no entra; uno impago sí', () => {
    const t = armarInforme([
      comp({ estado: 'anulado', neto: 9000, iva: 0 }),
      comp({ estadoFinanciero: 'pendiente', neto: 1000, iva: 210 }),
    ], filtros()).egresos;
    expect(t.total).toEqual({ total: 1210, neto: 1000, cantidad: 1 });
  });

  it('egresos e ingresos no se mezclan: un reintegro y un gasto no se cancelan', () => {
    const informe = armarInforme([
      comp({ sentido: 'egreso', neto: 1000, iva: 210 }),
      comp({ sentido: 'ingreso', tipoComprobante: 'notaCredito', neto: 200, iva: 42 }),
    ], filtros());
    expect(informe.egresos.filas[0].porMes[0]).toEqual({ total: 1210, neto: 1000, cantidad: 1 });
    expect(informe.egresos.total.total).toBe(1210);
    expect(informe.ingresos.filas[0].porMes[0]).toEqual({ total: 242, neto: 200, cantidad: 1 });
    expect(informe.ingresos.total.total).toBe(242);
  });

  describe('cortes', () => {
    const lista = [
      comp({ tipoComprobante: 'factura', neto: 1000, iva: 210, naturaleza: 'abono' }),
      comp({ tipoComprobante: 'boleta', neto: 300, iva: 0, naturaleza: 'abono' }),
      comp({ tipoComprobante: 'sinComprobante', letra: null, neto: 50, iva: 0, naturaleza: 'eventual' }),
    ];

    it('con respaldo fiscal, sin él y juntos', () => {
      expect(tieneRespaldoFiscal('factura')).toBeTrue();
      expect(tieneRespaldoFiscal('boleta')).toBeTrue();
      expect(tieneRespaldoFiscal('sinComprobante')).toBeFalse();
      expect(armarInforme(lista, filtros({ respaldo: 'conRespaldo' })).egresos.total.total).toBe(1510);
      expect(armarInforme(lista, filtros({ respaldo: 'sinRespaldo' })).egresos.total.total).toBe(50);
      expect(armarInforme(lista, filtros({ respaldo: 'todos' })).egresos.total.total).toBe(1560);
    });

    it('abono y eventual', () => {
      expect(armarInforme(lista, filtros({ naturaleza: 'abono' })).egresos.total.total).toBe(1510);
      expect(armarInforme(lista, filtros({ naturaleza: 'eventual' })).egresos.total.total).toBe(50);
    });

    it('por vehículo: seguro, combustible y mantenimiento de una camioneta', () => {
      const camioneta = { idVehiculo: 'v1', vehiculo: 'AB123CD' };
      const informe = armarInforme([
        comp({ ...camioneta, idCategoria: 'seg', categoria: 'Seguros', neto: 3000, iva: 0 }),
        comp({ ...camioneta, idCategoria: 'comb', categoria: 'Combustible', neto: 1000, iva: 210 }),
        comp({ ...camioneta, idCategoria: 'man', categoria: 'Mantenimiento', neto: 500, iva: 105 }),
        comp({ idVehiculo: 'v2', vehiculo: 'ZZ999ZZ', neto: 7000, iva: 0 }),
        comp({ neto: 100, iva: 0 }),
      ], filtros({ idVehiculo: 'v1' }));
      expect(informe.egresos.filas.map(f => f.categoria)).toEqual(['Combustible', 'Mantenimiento', 'Seguros']);
      expect(informe.egresos.total).toEqual({ total: 4815, neto: 4500, cantidad: 3 });
    });

    it('por proveedor', () => {
      const informe = armarInforme([
        comp({ neto: 1000, iva: 210 }),
        comp({ entidad: { id: 'pan', nombreComercial: 'Pan American', razonSocial: 'PAE', cuit: null }, neto: 400, iva: 0 }),
      ], filtros({ idEntidad: 'pan' }));
      expect(informe.egresos.total.total).toBe(400);
    });
  });

  it('una categoría renombrada en el rango se muestra con su nombre más reciente, en una sola fila', () => {
    const t = armarInforme([
      comp({ periodo: '2026-11', categoria: 'Nafta y gasoil' }),
      comp({ periodo: '2026-10', categoria: 'Combustible' }),
    ], filtros()).egresos;
    expect(t.filas.length).toBe(1);
    expect(t.filas[0].categoria).toBe('Nafta y gasoil');
  });
});
