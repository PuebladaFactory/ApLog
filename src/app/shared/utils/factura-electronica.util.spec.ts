import { FacturaElectronicaLiq, InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import {
  DatosQrAfip, ValidacionFactura, claveComprobante, claveComprobanteQr, decodificarQrAfip,
  descripcionTipoComprobante, facturaDesdeQr, fechaComprobanteLegible, listarDiscrepancias,
  numeroComprobante, validarFacturaContraInforme,
} from './factura-electronica.util';

/* Red del frente tipos de factura (B1). Documenta lo que el util hace HOY, sin
 * cambiarlo. Los casos marcados "COMPORTAMIENTO ACTUAL" son los que el frente va
 * a cambiar a propósito (TF-4, TF-21): cuando cambien, el diff de este spec lo
 * tiene que mostrar. */

describe('factura-electronica.util', () => {

  // Identidad de la factura de Bizers, copiada de
  // docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md §5.1:
  // A 00003-00010167, 02/11, neto 468.000,00, IVA 5 % 23.400,00, total 491.400,00.
  // Los CUIT y el CAE no figuran en la spec: son inventados.
  const CUIT_EMISOR = 30712345678;
  const CUIT_RECEPTOR = 30798765432;
  const CAE = 76451234567890;

  const jsonQr = (cambios: Record<string, unknown> = {}): Record<string, unknown> => ({
    ver: 1, fecha: '2026-11-02', cuit: CUIT_EMISOR, ptoVta: 3, tipoCmp: 1, nroCmp: 10167,
    importe: 491400, moneda: 'PES', ctz: 1, tipoDocRec: 80, nroDocRec: CUIT_RECEPTOR,
    tipoCodAut: 'E', codAut: CAE,
    ...cambios,
  });
  const urlQr = (p: string) => `https://www.afip.gob.ar/fe/qr/?p=${p}`;
  const textoQr = (cambios: Record<string, unknown> = {}) => urlQr(btoa(JSON.stringify(jsonQr(cambios))));

  const qr = (cambios: Partial<DatosQrAfip> = {}): DatosQrAfip => ({
    ver: 1, fecha: '2026-11-02', cuit: CUIT_EMISOR, ptoVta: 3, tipoCmp: 1, nroCmp: 10167,
    importe: 491400, nroDocRec: CUIT_RECEPTOR, codAut: CAE,
    ...cambios,
  });

  type LiqValidada = Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores'>;
  const liq = (tipo: InformeLiqNuevo['tipo'], cuit: unknown, total: number): LiqValidada =>
    ({ tipo, entidad: { id: 'e1', razonSocial: 'Entidad', cuit }, valores: { total } }) as unknown as LiqValidada;

  describe('decodificarQrAfip', () => {

    it('decodifica un QR válido con los campos numéricos coercionados a number', () => {
      const t = textoQr({
        cuit: String(CUIT_EMISOR), ptoVta: '3', tipoCmp: '1', nroCmp: '10167', importe: '491400',
        codAut: String(CAE), nroDocRec: String(CUIT_RECEPTOR),
      });
      const d = decodificarQrAfip(t);
      expect(d.cuit).toBe(CUIT_EMISOR);
      expect(d.ptoVta).toBe(3);
      expect(d.tipoCmp).toBe(1);
      expect(d.nroCmp).toBe(10167);
      expect(d.importe).toBe(491400);
      expect(d.codAut).toBe(CAE);
      expect(d.nroDocRec).toBe(CUIT_RECEPTOR);
      expect(d.fecha).toBe('2026-11-02');
    });

    it('nroDocRec ausente queda undefined (no 0, no NaN)', () => {
      const j = jsonQr();
      delete j['nroDocRec'];
      const d = decodificarQrAfip(urlQr(btoa(JSON.stringify(j))));
      expect(d.nroDocRec).toBeUndefined();
    });

    it('nroDocRec null queda undefined (no 0, no NaN)', () => {
      const d = decodificarQrAfip(textoQr({ nroDocRec: null }));
      expect(d.nroDocRec).toBeUndefined();
    });

    describe('base64 estándar y base64url, con y sin relleno', () => {
      // El campo `x` está elegido para que el base64 tenga '+', '/' y relleno:
      // si no, los cuatro casos serían el mismo texto y no probarían nada.
      const estandar = btoa(JSON.stringify({
        fecha: '2026-11-02', cuit: CUIT_EMISOR, ptoVta: 3, tipoCmp: 1, nroCmp: 10167, importe: 491400, codAut: CAE,
        x: '?~~~',
      }));
      const url = estandar.replace(/\+/g, '-').replace(/\//g, '_');

      it('precondición: el base64 tiene +, / y relleno', () => {
        expect(estandar).toContain('+');
        expect(estandar).toContain('/');
        expect(estandar.endsWith('=')).toBeTrue();
      });

      const casos: [string, string][] = [
        ['estándar con relleno', estandar],
        ['estándar sin relleno', estandar.replace(/=+$/, '')],
        ['base64url con relleno', url],
        ['base64url sin relleno', url.replace(/=+$/, '')],
      ];
      for (const [nombre, p] of casos) {
        it(nombre, () => {
          // encodeURIComponent: un '+' sin escapar en la query se lee como espacio.
          const d = decodificarQrAfip(urlQr(encodeURIComponent(p)));
          expect(d.nroCmp).toBe(10167);
          expect((d as unknown as { x: string }).x).toBe('?~~~');
        });
      }
    });

    it('texto que no es una URL → mensaje de URL inválida', () => {
      expect(() => decodificarQrAfip('no soy una url')).toThrowError('El QR no contiene una URL válida de AFIP.');
    });

    it('URL sin el parámetro p → mensaje del parámetro faltante', () => {
      expect(() => decodificarQrAfip('https://www.afip.gob.ar/fe/qr/?q=abc'))
        .toThrowError('El QR no tiene el parámetro de datos de AFIP (p).');
    });

    it('p que no es base64 → no se pudieron decodificar', () => {
      expect(() => decodificarQrAfip(urlQr('%%%')))
        .toThrowError('No se pudieron decodificar los datos del QR.');
    });

    it('p que es base64 pero no JSON → no se pudieron decodificar', () => {
      expect(() => decodificarQrAfip(urlQr(btoa('esto no es json'))))
        .toThrowError('No se pudieron decodificar los datos del QR.');
    });

    // Uno por requerido: sacar cualquiera de la lista `requeridos` tiene que
    // hacer fallar su caso.
    const REQUERIDOS = ['fecha', 'cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'codAut'];
    for (const campo of REQUERIDOS) {
      it(`falta ${campo} → el mensaje lo nombra`, () => {
        const j = jsonQr();
        delete j[campo];
        expect(() => decodificarQrAfip(urlQr(btoa(JSON.stringify(j)))))
          .toThrowError(`Al QR le faltan datos: ${campo}.`);
      });

      it(`${campo} en cadena vacía cuenta como faltante`, () => {
        expect(() => decodificarQrAfip(textoQr({ [campo]: '' })))
          .toThrowError(`Al QR le faltan datos: ${campo}.`);
      });
    }

    it('varios faltantes → los lista todos, en el orden de la lista de requeridos', () => {
      const j = jsonQr({ importe: null, cuit: '' });
      delete j['codAut'];
      expect(() => decodificarQrAfip(urlQr(btoa(JSON.stringify(j)))))
        .toThrowError('Al QR le faltan datos: cuit, importe, codAut.');
    });
  });

  describe('validarFacturaContraInforme', () => {

    it('cliente: compara el CUIT RECEPTOR (nroDocRec), no el emisor', () => {
      expect(validarFacturaContraInforme(qr(), liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk).toBeTrue();
      expect(validarFacturaContraInforme(qr(), liq('cliente', CUIT_EMISOR, 491400)).cuitOk).toBeFalse();
    });

    for (const tipo of ['chofer', 'proveedor'] as const) {
      it(`${tipo}: compara el CUIT EMISOR (cuit), no el receptor`, () => {
        expect(validarFacturaContraInforme(qr(), liq(tipo, CUIT_EMISOR, 491400)).cuitOk).toBeTrue();
        expect(validarFacturaContraInforme(qr(), liq(tipo, CUIT_RECEPTOR, 491400)).cuitOk).toBeFalse();
      });
    }

    it('importe exactamente igual → importeOk', () => {
      expect(validarFacturaContraInforme(qr(), liq('proveedor', CUIT_EMISOR, 491400)).importeOk).toBeTrue();
    });

    it('diferencia justo por debajo de un centavo → importeOk', () => {
      expect(validarFacturaContraInforme(qr({ importe: 491400.009 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeTrue();
      expect(validarFacturaContraInforme(qr({ importe: 491399.991 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeTrue();
    });

    it('diferencia justo por encima de un centavo → importeOk falso', () => {
      expect(validarFacturaContraInforme(qr({ importe: 491400.011 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
      expect(validarFacturaContraInforme(qr({ importe: 491399.989 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
    });

    it('diferencia de un peso → importeOk falso', () => {
      expect(validarFacturaContraInforme(qr({ importe: 491401 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
    });

    // COMPORTAMIENTO ACTUAL — TF-4 lo cambia. La liquidación no tiene neto
    // (CF-3): el importe del QR (total con IVA) se compara contra
    // valores.total, que es el neto liquidado. Una Factura A correcta da
    // discrepancia de importe.
    it('Factura A con IVA (Bizers, neto 468.000,00 + IVA 5 % = 491.400,00) → importeOk FALSO', () => {
      const v = validarFacturaContraInforme(qr({ tipoCmp: 1, importe: 491400 }), liq('proveedor', CUIT_EMISOR, 468000));
      expect(v.importeOk).toBeFalse();
      expect(v.cuitOk).toBeTrue();
    });

    // COMPORTAMIENTO ACTUAL — TF-4 lo cambia. YPF, A 1420-00395653: neto
    // 22.628,85, IVA 4.752,05, percepciones 678,87 + 678,87, total 28.738,64.
    it('Factura A con IVA y percepciones (YPF) → importeOk FALSO', () => {
      const v = validarFacturaContraInforme(
        qr({ ptoVta: 1420, nroCmp: 395653, fecha: '2026-10-31', importe: 28738.64 }),
        liq('proveedor', CUIT_EMISOR, 22628.85),
      );
      expect(v.importeOk).toBeFalse();
    });

    // COMPORTAMIENTO ACTUAL — TF-21 lo cambia. Una entidad cargada con CUIT 0
    // no coincide con ninguna factura.
    it('liq.entidad.cuit = 0 → cuitOk FALSO', () => {
      expect(validarFacturaContraInforme(qr(), liq('proveedor', 0, 491400)).cuitOk).toBeFalse();
      expect(validarFacturaContraInforme(qr(), liq('cliente', 0, 491400)).cuitOk).toBeFalse();
    });

    it('liq.entidad.cuit ausente → cuitOk falso', () => {
      const l = liq('proveedor', undefined, 491400);
      delete (l.entidad as unknown as Record<string, unknown>)['cuit'];
      expect(validarFacturaContraInforme(qr(), l).cuitOk).toBeFalse();
    });

    it('liq.entidad.cuit null → cuitOk falso', () => {
      expect(validarFacturaContraInforme(qr(), liq('proveedor', null, 491400)).cuitOk).toBeFalse();
    });

    it('cliente con entidad sin CUIT y QR sin nroDocRec → cuitOk falso (dos vacíos no coinciden)', () => {
      expect(validarFacturaContraInforme(qr({ nroDocRec: undefined }), liq('cliente', null, 491400)).cuitOk)
        .toBeFalse();
    });

    it('cliente cuyo QR no trae nroDocRec → cuitOk falso', () => {
      expect(validarFacturaContraInforme(qr({ nroDocRec: undefined }), liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk)
        .toBeFalse();
    });

    it('mismo CUIT en distinto tipo (number en la entidad, string en el QR) → cuitOk verdadero', () => {
      const qrString = qr({
        cuit: String(CUIT_EMISOR) as unknown as number, nroDocRec: String(CUIT_RECEPTOR) as unknown as number,
      });
      expect(validarFacturaContraInforme(qrString, liq('proveedor', CUIT_EMISOR, 491400)).cuitOk).toBeTrue();
      expect(validarFacturaContraInforme(qrString, liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk).toBeTrue();
    });

    it('mismo CUIT en distinto tipo (string en la entidad, number en el QR) → cuitOk verdadero', () => {
      expect(validarFacturaContraInforme(qr(), liq('proveedor', String(CUIT_EMISOR), 491400)).cuitOk).toBeTrue();
    });
  });

  describe('facturaDesdeQr', () => {
    const texto = textoQr();
    const validacion: ValidacionFactura = { importeOk: false, cuitOk: true };

    it('ningún campo queda undefined (Firestore no los acepta), con y sin nroDocRec', () => {
      for (const q of [qr(), qr({ nroDocRec: undefined })]) {
        const f = facturaDesdeQr(q, texto, validacion, 'usuario@demo', '2026-11-05T12:00:00.000Z');
        const indefinidos = Object.entries(f).filter(([, v]) => v === undefined).map(([k]) => k);
        expect(indefinidos).toEqual([]);
        expect(Object.values(f.validacion).every(v => v !== undefined)).toBeTrue();
      }
    });

    it('arma la factura normalizada', () => {
      const f = facturaDesdeQr(qr(), texto, validacion, 'usuario@demo', '2026-11-05T12:00:00.000Z');
      const esperada: FacturaElectronicaLiq = {
        cuitEmisor: String(CUIT_EMISOR), cuitReceptor: String(CUIT_RECEPTOR), puntoVenta: 3, tipoComprobante: 1,
        numero: 10167, cae: String(CAE), fecha: '2026-11-02', importe: 491400, qrData: texto, origen: 'qr',
        validacion: { importeOk: false, cuitOk: true }, vinculadaPor: 'usuario@demo',
        fechaVinculacion: '2026-11-05T12:00:00.000Z',
      };
      expect(f).toEqual(esperada);
    });

    it("cuitReceptor es '' cuando el QR no trae nroDocRec", () => {
      expect(facturaDesdeQr(qr({ nroDocRec: undefined }), texto, validacion, 'u', 'i').cuitReceptor).toBe('');
    });

    it("origen es 'qr'", () => {
      expect(facturaDesdeQr(qr(), texto, validacion, 'u', 'i').origen).toBe('qr');
    });

    it('validacion se copia tal cual la recibida, sin recalcular', () => {
      // El QR coincide en todo con lo que validaría; la validación recibida dice lo contrario.
      const recibida: ValidacionFactura = { importeOk: false, cuitOk: false };
      const f = facturaDesdeQr(qr(), texto, recibida, 'u', 'i');
      expect(f.validacion).toEqual({ importeOk: false, cuitOk: false });
      expect(f.validacion).not.toBe(recibida);
    });
  });

  describe('claveComprobante y claveComprobanteQr', () => {

    it('dan la MISMA clave para los mismos datos', () => {
      const q = qr();
      const f = facturaDesdeQr(q, textoQr(), { importeOk: true, cuitOk: true }, 'u', 'i');
      expect(claveComprobanteQr(q)).toBe(claveComprobante(f));
    });

    it('la clave es cuitEmisor_puntoVenta_tipoComprobante_numero', () => {
      expect(claveComprobanteQr(qr())).toBe(`${CUIT_EMISOR}_3_1_10167`);
    });

    it('mismo número con otro tipo de comprobante da otra clave', () => {
      const factura = { cuitEmisor: String(CUIT_EMISOR), puntoVenta: 3, tipoComprobante: 1, numero: 10167 };
      const notaCredito = { ...factura, tipoComprobante: 3 };
      expect(claveComprobante(factura)).not.toBe(claveComprobante(notaCredito));
      expect(claveComprobanteQr(qr())).not.toBe(claveComprobanteQr(qr({ tipoCmp: 3 })));
    });
  });

  describe('numeroComprobante', () => {

    it('rellena el punto de venta a 4 y el número a 8 dígitos', () => {
      expect(numeroComprobante({ puntoVenta: 3, numero: 10167 })).toBe('0003-00010167');
      expect(numeroComprobante({ puntoVenta: 1420, numero: 395653 })).toBe('1420-00395653');
    });

    it('un número que ya excede el ancho no se trunca', () => {
      expect(numeroComprobante({ puntoVenta: 12345, numero: 123456789 })).toBe('12345-123456789');
    });
  });

  describe('descripcionTipoComprobante', () => {

    it('un código del catálogo', () => {
      expect(descripcionTipoComprobante(1)).toBe('Factura A');
      expect(descripcionTipoComprobante(8)).toBe('Nota de Crédito B');
    });

    it('un código fuera del catálogo → texto de fallback', () => {
      expect(descripcionTipoComprobante(14)).toBe('Comprobante tipo 14');
    });
  });

  describe('listarDiscrepancias', () => {

    it('las cuatro combinaciones, con importe antes que CUIT', () => {
      expect(listarDiscrepancias({ importeOk: true, cuitOk: true })).toEqual([]);
      expect(listarDiscrepancias({ importeOk: false, cuitOk: true })).toEqual(['importe']);
      expect(listarDiscrepancias({ importeOk: true, cuitOk: false })).toEqual(['CUIT']);
      expect(listarDiscrepancias({ importeOk: false, cuitOk: false })).toEqual(['importe', 'CUIT']);
    });
  });

  describe('fechaComprobanteLegible', () => {

    it("'YYYY-MM-DD' → 'DD/MM/AAAA'", () => {
      expect(fechaComprobanteLegible('2026-11-02')).toBe('02/11/2026');
    });

    it("cadena vacía → ''", () => {
      expect(fechaComprobanteLegible('')).toBe('');
    });
  });
});
