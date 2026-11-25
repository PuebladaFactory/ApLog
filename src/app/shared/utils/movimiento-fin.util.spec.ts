import { ReversionDocumento, repartirReversiones, tipoMovimientoPara } from './movimiento-fin.util';

describe('movimiento-fin.util — tipoMovimientoPara', () => {

  it('el tipo de movimiento sale del sentido: ingreso → cobro, egreso → pago', () => {
    expect(tipoMovimientoPara('ingreso')).toBe('cobro');
    expect(tipoMovimientoPara('egreso')).toBe('pago');
  });
});

describe('movimiento-fin.util — repartirReversiones (anular)', () => {

  function rev(tipo: ReversionDocumento['tipo'], id: string, importe: number): ReversionDocumento {
    return { tipo, idDocumento: id, numeroDocumento: `N-${id}`, importe };
  }

  const reversiones: ReversionDocumento[] = [
    rev('informeLiq', 'L1', 100),
    rev('movimientoFin', 'M1', 30),
    rev('informeLiq', 'L2', 50),
    rev('movimientoFin', 'M2', 20),
    rev('informeLiq', 'L3', 10),
  ];

  it('da lo mismo que los dos filter por igualdad que reemplaza, con el mismo orden', () => {
    const reparto = repartirReversiones(reversiones);
    expect(reparto.informeLiq).toEqual(reversiones.filter(r => r.tipo === 'informeLiq'));
    expect(reparto.movimientoFin).toEqual(reversiones.filter(r => r.tipo === 'movimientoFin'));
    expect(reparto.informeLiq.map(r => r.idDocumento)).toEqual(['L1', 'L2', 'L3']);
    expect(reparto.movimientoFin.map(r => r.idDocumento)).toEqual(['M1', 'M2']);
  });

  it('no pierde ninguna reversión', () => {
    const reparto = repartirReversiones(reversiones);
    expect(reparto.informeLiq.length + reparto.movimientoFin.length).toBe(reversiones.length);
  });

  it('sin reversiones, los dos grupos vacíos', () => {
    expect(repartirReversiones([])).toEqual({ informeLiq: [], movimientoFin: [] });
  });
});
