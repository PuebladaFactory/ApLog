import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { InformeLiqNuevo, TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import {
  EntidadMovimientoFin, ImputacionFin, OrigenImputacionFin, SentidoFin, TipoDocumentoImputable, TipoMovimientoFin,
} from 'src/app/interfaces/movimiento-fin';
import {
  DocumentoConDeuda, ReversionDocumento, acumuladoComprobanteDeMovimiento, esDocumentoConDeuda, mismoDocumento,
  quitarImputacionesDe, repartirReversiones, reversionesDe, sentidoDeDocumento, sentidoDeMovimiento,
  normalizarDatosAjuste, tipoMovimientoPara, validarAnulable, validarDatosAjuste, validarDocumentoImputable,
} from './movimiento-fin.util';

describe('movimiento-fin.util — tipoMovimientoPara', () => {

  it('el tipo de movimiento sale del sentido: ingreso → cobro, egreso → pago', () => {
    expect(tipoMovimientoPara('ingreso')).toBe('cobro');
    expect(tipoMovimientoPara('egreso')).toBe('pago');
  });

  it('sentidoDeMovimiento es su inversa: un cobro o un pago sabe su sentido por su tipo', () => {
    expect(sentidoDeMovimiento('cobro')).toBe('ingreso');
    expect(sentidoDeMovimiento('pago')).toBe('egreso');
    for (const s of ['ingreso', 'egreso'] as const) expect(sentidoDeMovimiento(tipoMovimientoPara(s))).toBe(s);
  });
});

describe('movimiento-fin.util — repartirReversiones (anular)', () => {

  function rev(tipo: ReversionDocumento['tipo'], id: string, importe: number): ReversionDocumento {
    return { tipo, idDocumento: id, numeroDocumento: `N-${id}`, importe };
  }

  const reversiones: ReversionDocumento[] = [
    rev('informeLiq', 'L1', 100),
    rev('movimientoFin', 'M1', 30),
    rev('comprobanteExterno', 'C1', 70),
    rev('informeLiq', 'L2', 50),
    rev('movimientoFin', 'M2', 20),
    rev('informeLiq', 'L3', 10),
    rev('comprobanteExterno', 'C2', 5),
  ];

  it('da lo mismo que los dos filter por igualdad que reemplaza, con el mismo orden', () => {
    const reparto = repartirReversiones(reversiones);
    expect(reparto.informeLiq).toEqual(reversiones.filter(r => r.tipo === 'informeLiq'));
    expect(reparto.movimientoFin).toEqual(reversiones.filter(r => r.tipo === 'movimientoFin'));
    expect(reparto.informeLiq.map(r => r.idDocumento)).toEqual(['L1', 'L2', 'L3']);
    expect(reparto.movimientoFin.map(r => r.idDocumento)).toEqual(['M1', 'M2']);
  });

  it('una reversión de un comprobante externo va a su propio grupo, en orden (B5a)', () => {
    const reparto = repartirReversiones(reversiones);
    expect(reparto.comprobanteExterno.map(r => [r.idDocumento, r.importe])).toEqual([['C1', 70], ['C2', 5]]);
    expect(reparto.informeLiq.some(r => r.tipo === 'comprobanteExterno')).toBeFalse();
  });

  it('no pierde ninguna reversión', () => {
    const reparto = repartirReversiones(reversiones);
    expect(reparto.informeLiq.length + reparto.movimientoFin.length + reparto.comprobanteExterno.length)
      .toBe(reversiones.length);
  });

  it('sin reversiones, los tres grupos vacíos', () => {
    expect(repartirReversiones([])).toEqual({ informeLiq: [], movimientoFin: [], comprobanteExterno: [] });
  });

  it('un cobro o un pago devuelven al comprobante en totalPagado; un ajuste, en totalAjustado', () => {
    expect(acumuladoComprobanteDeMovimiento('cobro')).toBe('totalPagado');
    expect(acumuladoComprobanteDeMovimiento('pago')).toBe('totalPagado');
    expect(acumuladoComprobanteDeMovimiento('ajuste')).toBe('totalAjustado');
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

describe('movimiento-fin.util — anular un anticipo imputado después de la factura (CF-9)', () => {

  // Un anticipo vigente cuya única imputación es la de Imputar saldo sobre
  // un informe facturado.
  const anticipo = {
    estado: 'vigente' as const,
    numero: 'PG-1',
    imputaciones: [imp('informeLiq', 'L1', 250, 'saldo')],
  };

  it('se puede anular: validarAnulable no lo rechaza', () => {
    expect(validarAnulable(anticipo)).toBeNull();
  });

  it('reversionesDe devuelve una sola reversión del informe, con su importe', () => {
    expect(reversionesDe(anticipo.imputaciones)).toEqual([
      { tipo: 'informeLiq', idDocumento: 'L1', numeroDocumento: 'N-informeLiq-L1', importe: 250 },
    ]);
  });

  it('repartirReversiones la pone en el grupo informeLiq', () => {
    const reparto = repartirReversiones(reversionesDe(anticipo.imputaciones));
    expect(reparto.informeLiq.map(r => r.idDocumento)).toEqual(['L1']);
    expect(reparto.movimientoFin).toEqual([]);
    expect(reparto.comprobanteExterno).toEqual([]);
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
    // B6: idsDocumentos ya no se escribe (no tenía ningún lector).
    expect('idsDocumentos' in r).toBeFalse();
  });

  it('no regresión: con ids únicos deja las mismas imputaciones que antes y la misma forma del campo persistido', () => {
    const imputaciones = [imp('informeLiq', 'L1', 100), imp('movimientoFin', 'AJ1', 30, 'cierre'), imp('informeLiq', 'L2', 20)];
    const r = quitarImputacionesDe({ numero: 'RC-1', total: 200, imputaciones }, { tipo: 'movimientoFin', id: 'AJ1' });
    expect(r.imputaciones).toEqual(restantesAntes(imputaciones, 'AJ1'));
    expect('idsDocumentos' in r).toBeFalse();
    expect(r.totalImputado).toBe(120);
    expect(r.sinImputar).toBe(80);
  });
});

// ---------------------------------------------------------------------------
// El documento con deuda y su sentido (B5a)
// ---------------------------------------------------------------------------

function informe(tipo: TipoEntidadLiq, estado: InformeLiqNuevo['estado'] = 'facturado', idEntidad = 'e1'): DocumentoConDeuda {
  const liq = {
    tipo, estado, numeroInterno: 'LIQ-1', entidad: { id: idEntidad, razonSocial: 'X', cuit: 0 },
  } as InformeLiqNuevo;
  return { tipo: 'informeLiq', id: 'L1', liq };
}

function comprobante(
  sentido: SentidoFin, estado: ComprobanteExterno['estado'] = 'vigente', idEntidad = 'x1',
): DocumentoConDeuda {
  const c = {
    sentido, estado, puntoVenta: '1420', numero: '00395653',
    entidad: { id: idEntidad, nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979 },
  } as ComprobanteExterno;
  return { tipo: 'comprobanteExterno', id: 'C1', comprobante: c };
}

function entidad(tipo: EntidadMovimientoFin['tipo'], id: string): EntidadMovimientoFin {
  return { tipo, id, razonSocial: 'Entidad', cuit: 0 };
}

describe('movimiento-fin.util — sentidoDeDocumento (una sola respuesta para cualquier documento)', () => {

  it('un informe lo deriva del tipo de su entidad', () => {
    expect(sentidoDeDocumento(informe('cliente'))).toBe('ingreso');
    expect(sentidoDeDocumento(informe('chofer'))).toBe('egreso');
    expect(sentidoDeDocumento(informe('proveedor'))).toBe('egreso');
  });

  it('un comprobante externo lo tiene escrito: egreso e ingreso (una nota de crédito)', () => {
    expect(sentidoDeDocumento(comprobante('egreso'))).toBe('egreso');
    expect(sentidoDeDocumento(comprobante('ingreso'))).toBe('ingreso');
  });

  it('documentos con deuda: informes y comprobantes; el espejo de un cierre o una devolución no', () => {
    expect(esDocumentoConDeuda('informeLiq')).toBeTrue();
    expect(esDocumentoConDeuda('comprobanteExterno')).toBeTrue();
    expect(esDocumentoConDeuda('movimientoFin')).toBeFalse();
  });
});

/** validarDocumentoImputable TAL COMO ERA antes de B5a: referencia de la no
 *  regresión para los informes. */
function validarInformeAntes(liq: InformeLiqNuevo, idInfLiq: string, e: EntidadMovimientoFin): void {
  const nro = liq.numeroInterno ?? idInfLiq;
  if (liq.estado !== 'facturado') {
    throw new Error(`El informe ${nro} está en estado '${liq.estado}': solo se cobra/paga un informe facturado.`);
  }
  if (liq.tipo !== e.tipo || liq.entidad.id !== e.id) {
    throw new Error(`El informe ${nro} no pertenece a ${e.razonSocial}.`);
  }
}

function mensajeDe(f: () => void): string | null {
  try {
    f();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

describe('movimiento-fin.util — validarDocumentoImputable, rama informeLiq', () => {

  const tipos: TipoEntidadLiq[] = ['cliente', 'chofer', 'proveedor'];
  const estados: InformeLiqNuevo['estado'][] = ['borrador', 'emitido', 'facturado', 'revertido', 'anulado'];

  tipos.forEach(tipo => {
    it(`${tipo}: mismo resultado y mismo mensaje que antes, en cada estado y con entidad propia o ajena`, () => {
      // Con el tipo de movimiento que le corresponde a la entidad (el único que
      // validarDatosMovimiento deja pasar) y con un ajuste.
      const propio: TipoMovimientoFin = tipo === 'cliente' ? 'cobro' : 'pago';
      for (const movTipo of [propio, 'ajuste'] as const) {
        for (const estado of estados) {
          for (const e of [entidad(tipo, 'e1'), entidad(tipo, 'otra'), entidad(tipo === 'cliente' ? 'chofer' : 'cliente', 'e1')]) {
            const doc = informe(tipo, estado);
            if (doc.tipo !== 'informeLiq') throw new Error('fixture');
            expect(mensajeDe(() => validarDocumentoImputable(doc, movTipo, e)))
              .toBe(mensajeDe(() => validarInformeAntes(doc.liq, doc.id, e)));
          }
        }
      }
    });
  });

  it('el informe facturado de la entidad se acepta', () => {
    expect(() => validarDocumentoImputable(informe('cliente'), 'cobro', entidad('cliente', 'e1'))).not.toThrow();
    expect(() => validarDocumentoImputable(informe('chofer'), 'pago', entidad('chofer', 'e1'))).not.toThrow();
  });

  it('la regla del sentido: un pago no cancela un informe de cliente (es redundante, nunca llegaba)', () => {
    expect(mensajeDe(() => validarDocumentoImputable(informe('cliente'), 'pago', entidad('cliente', 'e1'))))
      .toBe('El informe LIQ-1 es un ingreso (nos deben): se cancela con un cobro, no con un pago.');
  });
});

describe('movimiento-fin.util — validarDocumentoImputable, rama comprobanteExterno', () => {

  const externo = entidad('proveedorExterno', 'x1');

  it('un comprobante vigente se acepta sin pedir facturado: el comprobante ES la factura', () => {
    expect(() => validarDocumentoImputable(comprobante('egreso'), 'pago', externo)).not.toThrow();
  });

  it('un comprobante anulado se rechaza', () => {
    expect(mensajeDe(() => validarDocumentoImputable(comprobante('egreso', 'anulado'), 'pago', externo)))
      .toBe('El comprobante 1420-00395653 está anulado: no se puede pagar ni ajustar.');
  });

  it('el comprobante tiene que ser del proveedor externo del movimiento', () => {
    expect(mensajeDe(() => validarDocumentoImputable(comprobante('egreso', 'vigente', 'otro'), 'pago', externo)))
      .toBe('El comprobante 1420-00395653 no pertenece a Entidad.');
    // Mismo id, pero la contraparte no es un proveedor externo.
    expect(mensajeDe(() => validarDocumentoImputable(comprobante('egreso'), 'pago', entidad('proveedor', 'x1'))))
      .toBe('El comprobante 1420-00395653 no pertenece a Entidad.');
  });

  it('un pago que imputa un ingreso se rechaza, y un cobro que imputa un egreso también', () => {
    expect(mensajeDe(() => validarDocumentoImputable(comprobante('ingreso'), 'pago', externo)))
      .toBe('El comprobante 1420-00395653 es un ingreso (nos deben): se cancela con un cobro, no con un pago.');
    expect(mensajeDe(() => validarDocumentoImputable(comprobante('egreso'), 'cobro', externo)))
      .toBe('El comprobante 1420-00395653 es un egreso (les debemos): se cancela con un pago, no con un cobro.');
  });

  it('un cobro cancela un ingreso (una nota de crédito), y un ajuste toma el sentido del documento', () => {
    expect(() => validarDocumentoImputable(comprobante('ingreso'), 'cobro', externo)).not.toThrow();
    expect(() => validarDocumentoImputable(comprobante('ingreso'), 'ajuste', externo)).not.toThrow();
    expect(() => validarDocumentoImputable(comprobante('egreso'), 'ajuste', externo)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Los motivos de ajuste salen del LADO de la cuenta, no del tipo (B5b)
// ---------------------------------------------------------------------------

describe('movimiento-fin.util — motivos de ajuste por lado de la cuenta, para las cuatro contrapartes', () => {

  function ajuste(tipo: EntidadMovimientoFin['tipo'], lado: 'cobrar' | 'pagar', motivo: 'incobrable' | 'bonificacion') {
    return normalizarDatosAjuste({
      entidad: entidad(tipo, 'e1'), lado, fecha: '2026-11-10', motivo,
      imputaciones: [{ idDocumento: 'd1', importe: 10 }], observaciones: '',
    });
  }

  const casos: [EntidadMovimientoFin['tipo'], 'cobrar' | 'pagar'][] = [
    ['cliente', 'cobrar'], ['chofer', 'pagar'], ['proveedor', 'pagar'],
    // El proveedor externo puede estar de los dos lados (una nota de crédito que da vuelta la cuenta).
    ['proveedorExterno', 'pagar'], ['proveedorExterno', 'cobrar'],
  ];

  casos.forEach(([tipo, lado]) => {
    it(`${tipo} del lado ${lado}: incobrable ${lado === 'cobrar' ? 'sí' : 'no'}; bonificación siempre`, () => {
      expect(validarDatosAjuste(ajuste(tipo, lado, 'bonificacion'), '2026-11-20')).toBeNull();
      const incobrable = validarDatosAjuste(ajuste(tipo, lado, 'incobrable'), '2026-11-20');
      if (lado === 'cobrar') expect(incobrable).toBeNull();
      else expect(incobrable).toMatch(/Incobrable es solo/);
    });
  });

  it('las tres entidades viejas conservan su mensaje de siempre', () => {
    expect(validarDatosAjuste(ajuste('chofer', 'pagar', 'incobrable'), '2026-11-20'))
      .toBe('Incobrable es solo para clientes (lo que nos deben).');
    expect(validarDatosAjuste(ajuste('proveedorExterno', 'pagar', 'incobrable'), '2026-11-20'))
      .toBe('Incobrable es solo del lado que cobra (lo que nos deben).');
  });
});
