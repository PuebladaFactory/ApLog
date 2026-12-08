import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import {
  CHOFER_UNO, CLIENTE_A_FAVOR, CLIENTE_IVA, HOY_CUENTAS, INFORMES_CUENTAS, informesDe,
} from './cuentas-finanzas.fixtures';
import { documentosAbiertosDe, filaDeComprobante, filaDeInforme } from './documentos-imputables.util';

/** Los documentos imputables de los modales de cobro / pago, imputar saldo y
 *  ajuste: el comprobante de la factura se ve en la fila (B7 del frente tipos
 *  de factura). */
describe('documentos-imputables.util — el comprobante en la fila (B7)', () => {

  const informe = (id: string) => INFORMES_CUENTAS.find(l => l.idInfLiq === id)! as unknown as ConId<InformeLiqNuevo>;
  const periodo = () => '11/2026';
  const de = (e: typeof CLIENTE_IVA) => informesDe(e) as unknown as ConId<InformeLiqNuevo>[];

  it('filaDeInforme: fecha de la factura y su texto, distinto por origen', () => {
    const qr = filaDeInforme(informe('L9'), '11/2026', HOY_CUENTAS);
    expect([qr.fecha, qr.fechaOrden, qr.comprobante]).toEqual(['05/11/2026', '2026-11-05', 'Factura A 0003-00000009']);
    expect(filaDeInforme(informe('L8'), '10/2026', HOY_CUENTAS).comprobante)
      .toBe('Factura A 0003-00000008 (cargada a mano)');
    const sin = filaDeInforme(informe('L10'), '10/2026', HOY_CUENTAS);
    expect([sin.fecha, sin.comprobante]).toEqual(['20/10/2026', 'Sin comprobante']);
  });

  it('el total y el saldo son los financieros: con IVA, base + IVA (TF-6)', () => {
    const f = filaDeInforme(informe('L9'), '11/2026', HOY_CUENTAS);
    expect([f.total, f.saldo]).toEqual([1210, 1000]);
  });

  it('documentosAbiertosDe: los facturados de la entidad, cada uno con su comprobante, del más antiguo al más nuevo', () => {
    const filas = documentosAbiertosDe(CLIENTE_IVA, de(CLIENTE_IVA), [], periodo, HOY_CUENTAS, null);
    expect(filas.map(f => [f.id, f.comprobante])).toEqual([
      ['L10', 'Sin comprobante'],
      ['L9', 'Factura A 0003-00000009'],
    ]);
    expect(documentosAbiertosDe(CLIENTE_A_FAVOR, de(CLIENTE_A_FAVOR), [], periodo, HOY_CUENTAS, null)
      .map(f => f.comprobante)).toEqual(['Factura A 0003-00000008 (cargada a mano)']);
    expect(documentosAbiertosDe(CHOFER_UNO, de(CHOFER_UNO), [], periodo, HOY_CUENTAS, null)
      .every(f => /^Factura C 0003-\d{8}$/.test(f.comprobante ?? ''))).toBeTrue();
  });

  it('un comprobante externo no lleva texto de factura: su número ya es `numero`', () => {
    const c = {
      idComprobante: 'X1', periodo: '2026-11', fecha: '2026-11-03', sentido: 'egreso',
      valores: { total: 100 }, valoresFinancieros: { saldo: 100 },
      tipoComprobante: 'factura', puntoVenta: 3, numero: 10167,
    } as unknown as ConId<ComprobanteExterno>;
    expect(filaDeComprobante(c, HOY_CUENTAS).comprobante).toBeNull();
  });
});
