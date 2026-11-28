import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import {
  aplicarImporteComprobante, buscarDuplicado, claveUnicidadComprobante, estadoFinancieroComprobanteDe, rechazoAnulacion,
  tieneImportesAplicados, valoresFinancierosIniciales,
} from './comprobante-externo.util';

describe('comprobante-externo.util', () => {

  type Identidad = Pick<ComprobanteExterno, 'entidad' | 'tipoComprobante' | 'letra' | 'puntoVenta' | 'numero' | 'estado'>
    & { idComprobante: string };

  const ent = (id: string) => ({ id, nombreComercial: id, razonSocial: id, cuit: null });
  const comp = (cambios: Partial<Identidad> = {}): Identidad => ({
    idComprobante: 'c1', entidad: ent('ypf'), tipoComprobante: 'factura', letra: 'A',
    puntoVenta: '00003', numero: '00010167', estado: 'vigente',
    ...cambios,
  });

  describe('unicidad: entidad + tipoComprobante + letra + puntoVenta + numero', () => {

    it('misma entidad y mismo número con distinto tipoComprobante no chocan', () => {
      const factura = comp();
      const notaCredito = comp({ idComprobante: 'c2', tipoComprobante: 'notaCredito' });
      expect(claveUnicidadComprobante(factura)).not.toBe(claveUnicidadComprobante(notaCredito));
      expect(buscarDuplicado(notaCredito, [factura])).toBeNull();
    });

    it('mismo número en distinto punto de venta no choca', () => {
      const pv3 = comp();
      const pv4 = comp({ idComprobante: 'c2', puntoVenta: '00004' });
      expect(claveUnicidadComprobante(pv3)).not.toBe(claveUnicidadComprobante(pv4));
      expect(buscarDuplicado(pv4, [pv3])).toBeNull();
    });

    it('iguales sí chocan: recortados y con ceros a la izquierda hasta 5 y 8 dígitos', () => {
      const existente = comp();
      expect(buscarDuplicado(comp({ idComprobante: 'nuevo' }), [existente])).toBe(existente);
      expect(buscarDuplicado(comp({ idComprobante: 'nuevo', puntoVenta: ' 3 ', numero: '10167 ' }), [existente])).toBe(existente);
      // YPF y Pan American imprimen el punto de venta en 4 dígitos (1420, 8813): es el mismo que con 5.
      const ypf = comp({ puntoVenta: '1420', numero: '00395653' });
      expect(buscarDuplicado(comp({ idComprobante: 'nuevo', puntoVenta: '01420', numero: '395653' }), [ypf])).toBe(ypf);
    });

    it('un número con letras no se rellena: se compara recortado y sin distinguir mayúsculas', () => {
      const vep = comp({ tipoComprobante: 'boleta', letra: null, puntoVenta: '', numero: 'VEP 123456' });
      expect(buscarDuplicado(comp({ idComprobante: 'n', tipoComprobante: 'boleta', letra: null, puntoVenta: '', numero: ' vep 123456 ' }), [vep]))
        .toBe(vep);
    });

    it('distinta letra o distinta entidad no chocan', () => {
      expect(buscarDuplicado(comp({ idComprobante: 'n', letra: 'B' }), [comp()])).toBeNull();
      expect(buscarDuplicado(comp({ idComprobante: 'n', entidad: ent('shell') }), [comp()])).toBeNull();
    });

    it('un anulado no bloquea, el propio (al editar) tampoco, y sin número no hay clave', () => {
      expect(buscarDuplicado(comp({ idComprobante: 'n' }), [comp({ estado: 'anulado' })])).toBeNull();
      expect(buscarDuplicado(comp(), [comp()], 'c1')).toBeNull();
      const sin = { tipoComprobante: 'sinComprobante' as const, letra: null, puntoVenta: '', numero: '' };
      expect(buscarDuplicado(comp({ idComprobante: 'n', ...sin }), [comp(sin)])).toBeNull();
    });
  });

  describe('anulación', () => {

    const base = { estado: 'vigente' as const, valoresFinancieros: valoresFinancierosIniciales(121) };

    it('se puede anular un vigente sin importes aplicados', () => {
      expect(rechazoAnulacion(base)).toBeNull();
    });

    it('no se anula con totalPagado o totalAjustado distintos de cero (la guarda de B5)', () => {
      expect(rechazoAnulacion({ ...base, valoresFinancieros: { total: 121, totalPagado: 21, totalAjustado: 0, saldo: 100 } }))
        .toMatch(/pagos o ajustes/);
      expect(rechazoAnulacion({ ...base, valoresFinancieros: { total: 121, totalPagado: 0, totalAjustado: 1, saldo: 120 } }))
        .toMatch(/pagos o ajustes/);
    });

    it('un anulado no se vuelve a anular', () => {
      expect(rechazoAnulacion({ ...base, estado: 'anulado' })).toMatch(/ya está anulado/);
    });

    it('medio centavo de residuo no cuenta como importe aplicado', () => {
      expect(tieneImportesAplicados({ total: 1, totalPagado: 0.004, totalAjustado: 0, saldo: 0.996 })).toBeFalse();
    });
  });
});

describe('comprobante-externo.util — reversión de un importe (anular, B5a)', () => {

  // YPF: total 32.339,09, con un pago de 30.000 y un ajuste de 2.339,09 aplicados.
  const aplicado = { total: 32339.09, totalPagado: 30000, totalAjustado: 2339.09, saldo: 0 };

  it('revertir un pago lo resta de totalPagado y devuelve el saldo', () => {
    const vf = aplicarImporteComprobante(aplicado, 'totalPagado', -30000);
    expect(vf).toEqual({ total: 32339.09, totalPagado: 0, totalAjustado: 2339.09, saldo: 30000 });
    expect(estadoFinancieroComprobanteDe(vf, 'pagado')).toBe('parcial');
  });

  it('revertir el ajuste también: vuelve a pendiente, con el saldo igual al total', () => {
    const sinPago = aplicarImporteComprobante(aplicado, 'totalPagado', -30000);
    const vf = aplicarImporteComprobante(sinPago, 'totalAjustado', -2339.09);
    expect(vf).toEqual(valoresFinancierosIniciales(32339.09));
    expect(estadoFinancieroComprobanteDe(vf, 'parcial')).toBe('pendiente');
  });

  it('no deja un acumulado negativo ni un saldo negativo', () => {
    expect(() => aplicarImporteComprobante(aplicado, 'totalPagado', -30000.02)).toThrowError(/negativo/);
    expect(() => aplicarImporteComprobante(valoresFinancierosIniciales(100), 'totalPagado', 100.02)).toThrowError(/supera el saldo/);
  });

  it('el estado financiero: saldo 0 → pagado, salvo incobrable, que se conserva', () => {
    expect(estadoFinancieroComprobanteDe(aplicado)).toBe('pagado');
    expect(estadoFinancieroComprobanteDe(aplicado, 'incobrable')).toBe('incobrable');
    expect(estadoFinancieroComprobanteDe(valoresFinancierosIniciales(100))).toBe('pendiente');
  });
});
