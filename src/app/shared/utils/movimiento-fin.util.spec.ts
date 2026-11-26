import { ImputacionFin, OrigenImputacionFin, TipoDocumentoImputable } from 'src/app/interfaces/movimiento-fin';
import {
  ReversionDocumento, mismoDocumento, quitarImputacionesDe, repartirReversiones, reversionesDe, tipoMovimientoPara,
} from './movimiento-fin.util';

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

// ---------------------------------------------------------------------------
// Identidad del documento imputado: tipo + id (B1b, spec 10.3)
// ---------------------------------------------------------------------------

function imp(tipo: TipoDocumentoImputable, id: string, importe: number, origen: OrigenImputacionFin = 'directa'): ImputacionFin {
  return {
    documento: { tipo, id }, numeroDocumento: `N-${tipo}-${id}`, periodoClave: null, fechaFactura: null,
    totalDocumento: 1000, saldoAntes: 1000, importe, fecha: '2026-11-01', origen,
  };
}

/** Las dos funciones TAL COMO ERAN antes del bloque (agrupar y borrar por id
 *  solo): referencia de la no regresión con ids únicos entre tipos. */
function reversionesDeAntes(imputaciones: ImputacionFin[]): ReversionDocumento[] {
  const porDocumento = new Map<string, ReversionDocumento>();
  for (const i of imputaciones) {
    const r = porDocumento.get(i.documento.id);
    if (r) {
      r.importe = Math.round((r.importe + i.importe + Number.EPSILON) * 100) / 100;
    } else {
      porDocumento.set(i.documento.id, {
        tipo: i.documento.tipo, idDocumento: i.documento.id, numeroDocumento: i.numeroDocumento,
        importe: Math.round((i.importe + Number.EPSILON) * 100) / 100,
      });
    }
  }
  return [...porDocumento.values()].filter(r => Math.abs(r.importe) >= 0.005);
}
function restantesAntes(imputaciones: ImputacionFin[], idDocumento: string): ImputacionFin[] {
  return imputaciones.filter(i => i.documento.id !== idDocumento);
}

describe('movimiento-fin.util — mismoDocumento', () => {

  it('mismo documento sólo si coinciden tipo e id', () => {
    expect(mismoDocumento({ tipo: 'informeLiq', id: 'A' }, { tipo: 'informeLiq', id: 'A' })).toBeTrue();
    expect(mismoDocumento({ tipo: 'informeLiq', id: 'A' }, { tipo: 'movimientoFin', id: 'A' })).toBeFalse();
    expect(mismoDocumento({ tipo: 'informeLiq', id: 'A' }, { tipo: 'informeLiq', id: 'B' })).toBeFalse();
  });
});

describe('movimiento-fin.util — reversionesDe, identidad tipo + id', () => {

  it('mismo id y distinto tipo: dos reversiones, cada una con su tipo y su importe', () => {
    const revs = reversionesDe([imp('informeLiq', 'X', 100), imp('movimientoFin', 'X', 40)]);
    expect(revs).toEqual([
      { tipo: 'informeLiq', idDocumento: 'X', numeroDocumento: 'N-informeLiq-X', importe: 100 },
      { tipo: 'movimientoFin', idDocumento: 'X', numeroDocumento: 'N-movimientoFin-X', importe: 40 },
    ]);
  });

  it('no regresión: con ids únicos da exactamente lo mismo que antes (suma por documento, orden, ceros afuera)', () => {
    const imputaciones = [
      imp('informeLiq', 'L1', 100), imp('movimientoFin', 'M1', 30), imp('informeLiq', 'L1', 25.005, 'saldo'),
      imp('informeLiq', 'L2', 50), imp('informeLiq', 'L3', 0.001),
    ];
    expect(reversionesDe(imputaciones)).toEqual(reversionesDeAntes(imputaciones));
    expect(reversionesDe([])).toEqual([]);
  });
});

describe('movimiento-fin.util — quitarImputacionesDe, identidad tipo + id', () => {

  it('mismo id y distinto tipo: saca la del documento pedido y deja la otra intacta', () => {
    const delInforme = imp('informeLiq', 'X', 100);
    const espejo = imp('movimientoFin', 'X', 40, 'cierre');
    const r = quitarImputacionesDe({ numero: 'RC-1', total: 200, imputaciones: [delInforme, espejo] }, { tipo: 'movimientoFin', id: 'X' });
    expect(r.imputaciones).toEqual([delInforme]);
    expect(r.totalImputado).toBe(100);
    expect(r.sinImputar).toBe(100);
    expect(r.idsDocumentos).toEqual(['X']);
  });

  it('no regresión: con ids únicos deja las mismas imputaciones que antes y la misma forma del campo persistido', () => {
    const imputaciones = [imp('informeLiq', 'L1', 100), imp('movimientoFin', 'AJ1', 30, 'cierre'), imp('informeLiq', 'L2', 20)];
    const r = quitarImputacionesDe({ numero: 'RC-1', total: 200, imputaciones }, { tipo: 'movimientoFin', id: 'AJ1' });
    expect(r.imputaciones).toEqual(restantesAntes(imputaciones, 'AJ1'));
    expect(r.idsDocumentos).toEqual(['L1', 'L2']);
    expect(r.totalImputado).toBe(120);
    expect(r.sinImputar).toBe(80);
  });
});
