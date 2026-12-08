import { FacturaLiq, InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { armarHistoriaComprobante, armarMayor, partesDelTotalLiq } from './cuenta-entidad.util';
import { CLIENTE_IVA, INFORMES_CUENTAS, MOVIMIENTOS_CUENTAS, movimientosDe } from './cuentas-finanzas.fixtures';
import { totalFacturado } from './factura-electronica.util';
import { normalizarValoresFinancieros, redondear2 } from './finanzas.util';

/* B7b del frente tipos de factura (TF-23): el Mayor y la historia de un
 * comprobante ponen la base en la fecha de emisión y los impuestos de la
 * factura en la fecha de la factura. Fixtures: los de las cuentas. L9 es una
 * Factura A de 1000 + IVA 210 (emitida el 03/11, facturada el 05/11, con un
 * cobro M11 el mismo 05/11); L10 un sin comprobante; L8 una factura cargada
 * a mano sin impuestos. */

type Informe = InformeLiqNuevo & { idInfLiq: string };

const informe = (id: string) => INFORMES_CUENTAS.find(l => l.idInfLiq === id)!;

/** Los informes cuyos fixtures son consistentes con sus movimientos: la Factura
 *  A con IVA (L9), el sin comprobante (L10), la cargada a mano (L8) y otros
 *  con y sin cobros. No todos lo son: L3 tiene un ajuste vigente (M3) que su
 *  valoresFinancieros no refleja, porque la foto de las cuentas no lo
 *  necesitaba. Corregirlo mueve la foto. */
const CONSISTENTES = ['L1', 'L2', 'L4', 'L7', 'L8', 'L9', 'L10', 'K1', 'K3', 'K5'];

/** El informe como estaba antes de vincular la factura, o como queda al
 *  desvincularla: sin factura, con el total financiero en la base (lo que
 *  escribe recalcularValoresFinancieros con valores.total). */
function sinFactura(liq: Informe): Informe {
  return {
    ...liq, estado: 'emitido', factura: null, facturaUrl: null,
    valoresFinancieros: normalizarValoresFinancieros({ ...liq.valoresFinancieros, total: liq.valores.total }, liq.valores.total),
  } as Informe;
}

/** Vincular `factura` a un emitido, como lo deja vincularComprobante (TF-6). */
function conFactura(liq: Informe, factura: FacturaLiq): Informe {
  const total = totalFacturado(factura.fiscal);
  return {
    ...liq, estado: 'facturado', factura,
    valoresFinancieros: normalizarValoresFinancieros({ ...liq.valoresFinancieros, total }, total),
  } as Informe;
}

const renglonesDe = (mayor: ReturnType<typeof armarMayor>, id: string) =>
  mayor.lineas.filter(l => l.idInfLiq === id).map(l => [l.fecha, l.detalle, l.debe, l.haber]);

describe('cuenta-entidad.util — partesDelTotalLiq (B7b)', () => {

  it('con impuestos: la base en la emisión, los impuestos aparte, y suman el total financiero (TF-6)', () => {
    const l9 = informe('L9');
    expect(partesDelTotalLiq(l9)).toEqual({ emision: 1000, impuestos: 210 });
    expect(1000 + 210).toBe(l9.valoresFinancieros!.total);
  });

  it('sin impuestos —manual sin IVA, sin comprobante, sin factura—: todo en la emisión, como antes', () => {
    expect(partesDelTotalLiq(informe('L8'))).toEqual({ emision: 100, impuestos: 0 });
    expect(partesDelTotalLiq(informe('L10'))).toEqual({ emision: 500, impuestos: 0 });
    expect(partesDelTotalLiq(informe('L4'))).toEqual({ emision: 400, impuestos: 0 });
  });

  it('una factura anterior a TF-8, sin bloque fiscal: todo en la emisión', () => {
    const l9 = informe('L9');
    const { fiscal, ...vieja } = l9.factura as FacturaLiq;
    expect(partesDelTotalLiq({ ...l9, factura: vieja as FacturaLiq })).toEqual({ emision: 1210, impuestos: 0 });
  });
});

describe('cuenta-entidad.util — el Mayor fecha los impuestos en la factura (B7b)', () => {

  /** Los movimientos que imputan a L9 (M10 y M11; M12 es de L10). */
  const movimientos = movimientosDe(CLIENTE_IVA).filter(m => m.imputaciones.some(i => i.documento.id === 'L9'));

  it('la emisión lleva la base y los impuestos van en la fecha de la factura, con el comprobante', () => {
    const mayor = armarMayor([informe('L9')], movimientos, null, null, 'cobrar', []);
    expect(renglonesDe(mayor, 'L9')).toEqual([
      ['2026-11-03', 'Liquidación 11/2026', 1000, 0],
      ['2026-11-05', 'Impuestos de la factura Factura A 0003-00000009', 210, 0],
    ]);
  });

  it('el orden intradía: el renglón de impuestos queda antes que el cobro del mismo día', () => {
    const mayor = armarMayor([informe('L9')], movimientos, null, null, 'cobrar', []);
    const delDia = mayor.lineas.filter(l => l.fecha === '2026-11-05');
    expect(delDia.map(l => [l.referencia, l.debe, l.haber, l.saldo])).toEqual([
      ['LIQ-L9', 210, 0, 1210],
      ['RC-M11', 0, 100, 1110],
    ]);
  });

  it('el orden intradía: la emisión queda antes que el cobro del mismo día', () => {
    const mayor = armarMayor([informe('L10')], movimientosDe(CLIENTE_IVA), null, null, 'cobrar', []);
    const delDia = mayor.lineas.filter(l => l.fecha === '2026-10-20');
    expect(delDia.map(l => [l.referencia, l.saldo])).toEqual([['LIQ-L10', 500], ['RC-M12', 400]]);
  });

  it('un Mayor cortado entre la emisión y la factura muestra la base, no base + IVA', () => {
    const hasta = armarMayor([informe('L9')], [], null, '2026-11-04', 'cobrar', []);
    expect(hasta.saldoFinal).toBe(1000);
    // Con `desde` entre las dos fechas, el saldo anterior es la base y los
    // impuestos son un renglón del rango.
    const desde = armarMayor([informe('L9')], [], '2026-11-04', null, 'cobrar', []);
    expect(desde.saldoAnterior).toBe(1000);
    expect(desde.lineas.map(l => [l.fecha, l.debe])).toEqual([['2026-11-05', 210]]);
  });

  it('la emisión no se mueve: vincular la factura no cambia el Mayor cortado antes de la factura', () => {
    const emitido = sinFactura(informe('L9'));
    const facturado = conFactura(emitido, informe('L9').factura as FacturaLiq);
    expect(facturado.valoresFinancieros!.total).toBe(1210);  // TF-6: el total financiero sí cambió
    const antes = armarMayor([emitido], [], null, '2026-11-04', 'cobrar', []);
    const despues = armarMayor([facturado], [], null, '2026-11-04', 'cobrar', []);
    expect(despues.lineas.map(l => [l.fecha, l.debe, l.saldo])).toEqual(antes.lineas.map(l => [l.fecha, l.debe, l.saldo]));
    expect(despues.saldoFinal).toBe(antes.saldoFinal);
  });

  it('la emisión no se mueve: desvincular la factura no cambia el Mayor cortado antes de la factura', () => {
    const facturado = informe('L9');
    const desvinculado = sinFactura(facturado);
    expect(desvinculado.valoresFinancieros!.total).toBe(1000);
    const antes = armarMayor([facturado], [], null, '2026-11-04', 'cobrar', []);
    const despues = armarMayor([desvinculado], [], null, '2026-11-04', 'cobrar', []);
    expect(despues.lineas.map(l => [l.fecha, l.debe, l.saldo])).toEqual(antes.lineas.map(l => [l.fecha, l.debe, l.saldo]));
    // Y el renglón de emisión es el mismo en el Mayor completo.
    const emision = (liq: Informe) => armarMayor([liq], [], null, null, 'cobrar', [])
      .lineas.filter(l => l.fecha === liq.fechaEmision).map(l => l.debe);
    expect(emision(desvinculado)).toEqual(emision(facturado));
  });

  it('invariante: base + Σ impuestos − imputaciones = valoresFinancieros.saldo, informe por informe', () => {
    for (const liq of CONSISTENTES.map(informe)) {
      const { emision, impuestos } = partesDelTotalLiq(liq);
      const imputado = MOVIMIENTOS_CUENTAS
        .filter(m => m.estado === 'vigente')
        .flatMap(m => m.imputaciones)
        .filter(i => i.documento.tipo === 'informeLiq' && i.documento.id === liq.idInfLiq)
        .reduce((a, i) => a + i.importe, 0);
      const saldo = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).saldo;
      expect(redondear2(emision + impuestos - imputado)).withContext(liq.idInfLiq).toBe(saldo);
    }
  });
});

describe('cuenta-entidad.util — armarHistoriaComprobante', () => {

  const historia = (id: string) => {
    const liq = informe(id);
    const movs = MOVIMIENTOS_CUENTAS.filter(m => m.entidad.tipo === liq.tipo && m.entidad.id === liq.entidad.id);
    return armarHistoriaComprobante(liq, movs);
  };
  const filas = (id: string) => historia(id).map(e => [e.fecha, e.descripcion, e.importe, e.informativa, e.saldo]);

  it('Factura A con IVA (QR): la emisión con la base, los impuestos en la fecha de la factura y el saldo final', () => {
    expect(filas('L9')).toEqual([
      ['2026-11-03', 'Emisión LIQ-L9 — total del servicio', 1000, false, 1000],
      ['2026-11-05', 'Factura vinculada: Factura A 0003-00000009 — $ 1.210,00 — impuestos $ 210,00', 210, false, 1210],
      ['2026-11-05', 'Cobro RC-M11', -100, false, 1110],
      ['2026-11-15', 'Cobro RC-M10', -210, false, 900],
    ]);
    expect(historia('L9').at(-1)!.saldo).toBe(informe('L9').valoresFinancieros!.saldo);
  });

  it('cargada a mano sin impuestos: la factura es informativa y lo dice', () => {
    expect(filas('L8')).toEqual([
      ['2026-10-25', 'Emisión LIQ-L8 — total del servicio', 100, false, 100],
      ['2026-10-29', 'Factura vinculada: Factura A 0003-00000008 (cargada a mano) — $ 100,00', 0, true, 100],
    ]);
  });

  it('sin comprobante: informativa, en la fecha de la emisión (TF-11), antes del cobro del mismo día', () => {
    expect(filas('L10')).toEqual([
      ['2026-10-20', 'Emisión LIQ-L10 — total del servicio', 500, false, 500],
      ['2026-10-20', 'Facturada sin comprobante — $ 500,00', 0, true, 500],
      ['2026-10-20', 'Cobro RC-M12', -100, false, 400],
    ]);
  });

  it('el saldo final coincide con valoresFinancieros.saldo', () => {
    for (const liq of CONSISTENTES.map(informe)) {
      const h = historia(liq.idInfLiq);
      expect(h.at(-1)!.saldo).withContext(liq.idInfLiq)
        .toBe(normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).saldo);
    }
  });

  it('el importe de la factura va con el formato argentino, no con toFixed', () => {
    const texto = historia('L9').find(e => e.descripcion.startsWith('Factura'))!.descripcion;
    expect(texto).toContain('$ 1.210,00');
    expect(texto).not.toContain('1210.00');
  });

  it('sin factura (emitido): sólo la emisión, con el total', () => {
    expect(filas('L4')).toEqual([['2026-11-20', 'Emisión LIQ-L4 — total del servicio', 400, false, 400]]);
  });

  it('la emisión de la historia no se mueve al vincular ni al desvincular', () => {
    const facturado = informe('L9');
    const emitido = sinFactura(facturado);
    const revinculado = conFactura(emitido, facturado.factura as FacturaLiq);
    const emision = (liq: Informe) => armarHistoriaComprobante(liq, [])[0].importe;
    expect([emision(emitido), emision(revinculado), emision(facturado)]).toEqual([1000, 1000, 1000]);
  });

  it('una imputación de un movimiento anulado se muestra y no mueve el saldo', () => {
    const liq = informe('L3');
    const movs = MOVIMIENTOS_CUENTAS.filter(m => m.entidad.id === liq.entidad.id).map(m =>
      m.idMovimiento === 'M3' ? { ...m, estado: 'anulado' as const } : m);
    const h = armarHistoriaComprobante(liq, movs);
    const anulada = h.find(e => e.anulada)!;
    expect(anulada.informativa).toBeTrue();
    expect(h.at(-1)!.saldo).toBe(200);
  });
});
