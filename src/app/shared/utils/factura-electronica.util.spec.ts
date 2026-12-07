import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
import {
  DeclaracionFactura, FacturaConComprobante, FacturaSinComprobante, InformeLiqNuevo, ValidacionFactura,
} from 'src/app/interfaces/informe-liq-nuevo';
import { LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import {
  CODIGOS_COMPROBANTE_SIN_LETRA, DatosQrAfip, claveComprobante, claveComprobanteQr, declaracionNeutra,
  decodificarQrAfip, descripcionTipoComprobante, etiquetaComprobante, facturaDesdeQr, fechaComprobanteLegible,
  ivaDiscriminado, listarDiscrepancias, numeroComprobante, totalFacturado, tratamientoIva,
  validarFacturaContraInforme,
} from './factura-electronica.util';

/* Red del frente tipos de factura (B1). Documentaba lo que el util hacía antes
 * del frente; los casos que el frente cambió a propósito (TF-4, TF-21, TF-22, en
 * B5a) dicen en su comentario qué los cambió. */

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

  // La declaración neutra de B5a (el tipo del propio QR, sin perfil ni bloque
  // fiscal), salvo que el caso declare otra cosa.
  const validar = (q: DatosQrAfip, l: LiqValidada, d: DeclaracionFactura = declaracionNeutra(q)) =>
    validarFacturaContraInforme(q, l, d);

  const iva = (importe: number, alicuota: number): LineaImpuesto =>
    ({ tipo: 'iva', detalle: '', alicuota, importe });
  // YPF, A 1420-00395653 (comprobantes-y-pagos §5.1): neto 22.628,85, IVA 21 %
  // 4.752,05, percepción IVA 678,87, percepción IIBB 678,87, total 28.738,64.
  const IMPUESTOS_YPF: LineaImpuesto[] = [
    iva(4752.05, 21),
    { tipo: 'percepcionIva', detalle: '', alicuota: null, importe: 678.87 },
    { tipo: 'percepcionIibb', detalle: 'Capital Federal', alicuota: 3, importe: 678.87 },
  ];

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

    // TF-22 (B5a): antes, un '+' sin escapar rompía la decodificación.
    it("un '+' sin escapar en la URL (llega como espacio) se decodifica igual", () => {
      const p = btoa(JSON.stringify({
        fecha: '2026-11-02', cuit: CUIT_EMISOR, ptoVta: 3, tipoCmp: 1, nroCmp: 10167, importe: 491400, codAut: CAE,
        x: '?~~~',
      }));
      expect(p).toContain('+');                                         // precondición
      expect(new URL(urlQr(p)).searchParams.get('p')).toContain(' ');   // precondición
      const d = decodificarQrAfip(urlQr(p));
      expect(d.nroCmp).toBe(10167);
      expect((d as unknown as { x: string }).x).toBe('?~~~');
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

    // TF-22 (B5a): antes, un requerido con un espacio pasaba como 0.
    for (const campo of REQUERIDOS) {
      it(`${campo} con sólo espacios cuenta como faltante (no se convierte en 0)`, () => {
        expect(() => decodificarQrAfip(textoQr({ [campo]: '  ' })))
          .toThrowError(`Al QR le faltan datos: ${campo}.`);
      });
    }

    // TF-22 (B5a): antes, cuit: "abc" pasaba como NaN.
    const NUMERICOS = ['cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'codAut', 'nroDocRec'];
    for (const campo of NUMERICOS) {
      it(`${campo} que no es un número → se rechaza con mensaje, no pasa como NaN`, () => {
        expect(() => decodificarQrAfip(textoQr({ [campo]: 'abc' })))
          .toThrowError(`El QR trae datos que no son números: ${campo}.`);
      });
    }

    it('un número no finito o de otro tipo también se rechaza', () => {
      expect(() => decodificarQrAfip(textoQr({ importe: 'Infinity' })))
        .toThrowError('El QR trae datos que no son números: importe.');
      expect(() => decodificarQrAfip(textoQr({ cuit: true, ptoVta: { n: 3 } })))
        .toThrowError('El QR trae datos que no son números: cuit, ptoVta.');
    });

    it('nroDocRec con sólo espacios queda undefined, como ausente', () => {
      expect(decodificarQrAfip(textoQr({ nroDocRec: ' ' })).nroDocRec).toBeUndefined();
    });

    it('varios faltantes → los lista todos, en el orden de la lista de requeridos', () => {
      const j = jsonQr({ importe: null, cuit: '' });
      delete j['codAut'];
      expect(() => decodificarQrAfip(urlQr(btoa(JSON.stringify(j)))))
        .toThrowError('Al QR le faltan datos: cuit, importe, codAut.');
    });
  });

  describe('validarFacturaContraInforme', () => {

    // TF-2 (B5a): el tipo declarado contra el tipoCmp del comprobante. Con la
    // declaración neutra (el tipo del QR) da verdadero, como en B4.
    it('tipoOk: el tipo declarado contra el del comprobante', () => {
      expect(validar(qr(), liq('proveedor', CUIT_EMISOR, 491400)).tipoOk).toBeTrue();
      expect(validar(qr({ tipoCmp: 11 }), liq('cliente', 0, 1)).tipoOk).toBeTrue();
      const declaraB: DeclaracionFactura = { tipoComprobante: 6, perfil: null, impuestos: [] };
      expect(validar(qr({ tipoCmp: 1 }), liq('proveedor', CUIT_EMISOR, 491400), declaraB).tipoOk).toBeFalse();
      expect(validar(qr({ tipoCmp: 6 }), liq('proveedor', CUIT_EMISOR, 491400), declaraB).tipoOk).toBeTrue();
    });

    it('cliente: compara el CUIT RECEPTOR (nroDocRec), no el emisor', () => {
      expect(validar(qr(), liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk).toBeTrue();
      expect(validar(qr(), liq('cliente', CUIT_EMISOR, 491400)).cuitOk).toBeFalse();
    });

    for (const tipo of ['chofer', 'proveedor'] as const) {
      it(`${tipo}: compara el CUIT EMISOR (cuit), no el receptor`, () => {
        expect(validar(qr(), liq(tipo, CUIT_EMISOR, 491400)).cuitOk).toBeTrue();
        expect(validar(qr(), liq(tipo, CUIT_RECEPTOR, 491400)).cuitOk).toBeFalse();
      });
    }

    it('importe exactamente igual → importeOk', () => {
      expect(validar(qr(), liq('proveedor', CUIT_EMISOR, 491400)).importeOk).toBeTrue();
    });

    // TF-4 (B5a): el literal `Math.abs(a - b) < 0.01` se fue. Ahora hay una sola
    // tolerancia en el proyecto, `importesIguales` de finanzas.util (medio
    // centavo, TOLERANCIA_IMPORTE). Los bordes de B1 se movieron a propósito:
    // 0,009 pasaba con el literal y ya no pasa.
    it('diferencia por debajo de medio centavo → importeOk', () => {
      expect(validar(qr({ importe: 491400.004 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeTrue();
      expect(validar(qr({ importe: 491399.996 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeTrue();
    });

    it('diferencia por encima de medio centavo → importeOk falso (0,009 pasaba con el literal de B1)', () => {
      expect(validar(qr({ importe: 491400.006 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
      expect(validar(qr({ importe: 491400.009 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
      expect(validar(qr({ importe: 491399.991 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
    });

    // B1 midió que con el literal un centavo exacto pasaba sobre 1.000 y no
    // sobre 491.400 (punto flotante). Con la tolerancia única da lo mismo.
    it('un centavo exacto de diferencia → importeOk falso, sobre cualquier monto', () => {
      expect(validar(qr({ importe: 1000.01 }), liq('proveedor', CUIT_EMISOR, 1000)).importeOk).toBeFalse();
      expect(validar(qr({ importe: 491400.01 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk).toBeFalse();
    });

    it('diferencia de un peso → importeOk falso', () => {
      expect(validar(qr({ importe: 491401 }), liq('proveedor', CUIT_EMISOR, 491400)).importeOk)
        .toBeFalse();
    });

    // Sigue FALSO a propósito: con la declaración neutra nadie declara el IVA,
    // y base + [] no es el importe con IVA. Cierra cuando el usuario declara el
    // bloque fiscal (B5b): ver el caso del invariante, abajo.
    it('Factura A con IVA (Bizers, neto 468.000,00 + IVA 5 % = 491.400,00) sin bloque declarado → importeOk FALSO', () => {
      const v = validar(qr({ tipoCmp: 1, importe: 491400 }), liq('proveedor', CUIT_EMISOR, 468000));
      expect(v.importeOk).toBeFalse();
      expect(v.cuitOk).toBeTrue();
    });

    // Igual que Bizers: sin bloque declarado no cierra; cierra en B5b.
    it('Factura A con IVA y percepciones (YPF) sin bloque declarado → importeOk FALSO', () => {
      const v = validar(
        qr({ ptoVta: 1420, nroCmp: 395653, fecha: '2026-10-31', importe: 28738.64 }),
        liq('proveedor', CUIT_EMISOR, 22628.85),
      );
      expect(v.importeOk).toBeFalse();
    });

    // Lo cambió TF-21 (B5a): era FALSO. `0` significa "no sé" (chofer
    // pendiente, informe migrado), y la ausencia de expectativa no es una
    // discrepancia: sin perfiles y sin un CUIT usable, cuitOk da verdadero.
    it('liq.entidad.cuit = 0, sin perfil → cuitOk VERDADERO (TF-21)', () => {
      expect(validar(qr(), liq('proveedor', 0, 491400)).cuitOk).toBeTrue();
      expect(validar(qr(), liq('cliente', 0, 491400)).cuitOk).toBeTrue();
    });

    // Los dos siguientes también los cambió TF-21: eran falsos.
    it('liq.entidad.cuit ausente, sin perfil → cuitOk verdadero (TF-21)', () => {
      const l = liq('proveedor', undefined, 491400);
      delete (l.entidad as unknown as Record<string, unknown>)['cuit'];
      expect(validar(qr(), l).cuitOk).toBeTrue();
    });

    it('liq.entidad.cuit null, sin perfil → cuitOk verdadero (TF-21)', () => {
      expect(validar(qr(), liq('proveedor', null, 491400)).cuitOk).toBeTrue();
    });

    it('cliente con entidad sin CUIT y QR sin nroDocRec → cuitOk verdadero (TF-21: no hay expectativa)', () => {
      expect(validar(qr({ nroDocRec: undefined }), liq('cliente', null, 491400)).cuitOk)
        .toBeTrue();
    });

    it('cliente cuyo QR no trae nroDocRec → cuitOk falso', () => {
      expect(validar(qr({ nroDocRec: undefined }), liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk)
        .toBeFalse();
    });

    it('mismo CUIT en distinto tipo (number en la entidad, string en el QR) → cuitOk verdadero', () => {
      const qrString = qr({
        cuit: String(CUIT_EMISOR) as unknown as number, nroDocRec: String(CUIT_RECEPTOR) as unknown as number,
      });
      expect(validar(qrString, liq('proveedor', CUIT_EMISOR, 491400)).cuitOk).toBeTrue();
      expect(validar(qrString, liq('cliente', CUIT_RECEPTOR, 491400)).cuitOk).toBeTrue();
    });

    it('mismo CUIT en distinto tipo (string en la entidad, number en el QR) → cuitOk verdadero', () => {
      expect(validar(qr(), liq('proveedor', String(CUIT_EMISOR), 491400)).cuitOk).toBeTrue();
    });

    describe('el invariante: base + Σ impuestos = importe (TF-4)', () => {
      const declara = (impuestos: LineaImpuesto[]): DeclaracionFactura =>
        ({ tipoComprobante: 1, perfil: null, impuestos });

      it('Bizers con el IVA declarado (468.000,00 + 23.400,00 = 491.400,00) → importeOk', () => {
        expect(validar(qr(), liq('proveedor', CUIT_EMISOR, 468000), declara([iva(23400, 5)])).importeOk).toBeTrue();
      });

      it('YPF con IVA y las dos percepciones declaradas → importeOk', () => {
        const v = validar(
          qr({ ptoVta: 1420, nroCmp: 395653, fecha: '2026-10-31', importe: 28738.64 }),
          liq('proveedor', CUIT_EMISOR, 22628.85),
          declara(IMPUESTOS_YPF),
        );
        expect(v.importeOk).toBeTrue();
      });

      it('falta una línea (YPF sin la percepción de IIBB) → importeOk falso', () => {
        const v = validar(
          qr({ importe: 28738.64 }), liq('proveedor', CUIT_EMISOR, 22628.85), declara(IMPUESTOS_YPF.slice(0, 2)),
        );
        expect(v.importeOk).toBeFalse();
      });

      it('sobra un impuesto (IVA declarado sobre un comprobante sin IVA) → importeOk falso', () => {
        expect(validar(qr({ importe: 468000 }), liq('proveedor', CUIT_EMISOR, 468000), declara([iva(23400, 5)])).importeOk)
          .toBeFalse();
      });

      it('con impuestos: [] es la comparación de la base contra el importe', () => {
        expect(validar(qr({ importe: 468000 }), liq('proveedor', CUIT_EMISOR, 468000), declara([])).importeOk).toBeTrue();
      });
    });

    describe('cuitOk contra el perfil declarado (TF-13)', () => {
      const perfil = (cuit: number): PerfilFacturacion =>
        ({ cuit, razonSocial: 'Otra razón social', condicionIva: 'responsable_inscripto' });
      const conPerfil = (cuit: number): DeclaracionFactura => ({ tipoComprobante: 1, perfil: perfil(cuit), impuestos: [] });

      it('con perfil, compara contra el CUIT del perfil y no contra el de la entidad', () => {
        // La entidad tiene otro CUIT: con el perfil del emisor, coincide.
        expect(validar(qr(), liq('proveedor', CUIT_RECEPTOR, 491400), conPerfil(CUIT_EMISOR)).cuitOk).toBeTrue();
        // La entidad coincide, el perfil no: manda el perfil.
        expect(validar(qr(), liq('proveedor', CUIT_EMISOR, 491400), conPerfil(CUIT_RECEPTOR)).cuitOk).toBeFalse();
      });

      it('cliente: el perfil se compara contra el RECEPTOR', () => {
        expect(validar(qr(), liq('cliente', 0, 491400), conPerfil(CUIT_RECEPTOR)).cuitOk).toBeTrue();
        expect(validar(qr(), liq('cliente', 0, 491400), conPerfil(CUIT_EMISOR)).cuitOk).toBeFalse();
      });

      it('con perfil y entidad.cuit = 0, el perfil es la expectativa (TF-21 no aplica)', () => {
        expect(validar(qr(), liq('proveedor', 0, 491400), conPerfil(CUIT_RECEPTOR)).cuitOk).toBeFalse();
      });
    });
  });

  const NEUTRA: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [] };

  describe('facturaDesdeQr', () => {
    const texto = textoQr();
    const validacion: ValidacionFactura = { importeOk: false, cuitOk: true, tipoOk: true };

    it('ningún campo queda undefined (Firestore no los acepta), con y sin nroDocRec', () => {
      for (const q of [qr(), qr({ nroDocRec: undefined })]) {
        const f = facturaDesdeQr(q, texto, NEUTRA, validacion, 468000, 'usuario@demo', '2026-11-05T12:00:00.000Z');
        const indefinidos = Object.entries(f).filter(([, v]) => v === undefined).map(([k]) => k);
        expect(indefinidos).toEqual([]);
        expect(Object.values(f.validacion).every(v => v !== undefined)).toBeTrue();
      }
    });

    it('arma la factura normalizada', () => {
      const f = facturaDesdeQr(qr(), texto, NEUTRA, validacion, 468000, 'usuario@demo', '2026-11-05T12:00:00.000Z');
      const esperada: FacturaConComprobante = {
        cuitEmisor: String(CUIT_EMISOR), cuitReceptor: String(CUIT_RECEPTOR), puntoVenta: 3, tipoComprobante: 1,
        numero: 10167, cae: String(CAE), fecha: '2026-11-02', importe: 491400, qrData: texto, origen: 'qr',
        fiscal: { base: 468000, impuestos: [] }, perfil: null,
        validacion: { importeOk: false, cuitOk: true, tipoOk: true }, vinculadaPor: 'usuario@demo',
        fechaVinculacion: '2026-11-05T12:00:00.000Z',
      };
      expect(f).toEqual(esperada);
    });

    it("cuitReceptor es '' cuando el QR no trae nroDocRec", () => {
      expect(facturaDesdeQr(qr({ nroDocRec: undefined }), texto, NEUTRA, validacion, 1, 'u', 'i').cuitReceptor).toBe('');
    });

    it("origen es 'qr'", () => {
      expect(facturaDesdeQr(qr(), texto, NEUTRA, validacion, 1, 'u', 'i').origen).toBe('qr');
    });

    it('congela los impuestos y el perfil declarados, como copias (TF-15)', () => {
      const perfil: PerfilFacturacion = { cuit: CUIT_EMISOR, razonSocial: 'Bizers S.R.L.', condicionIva: 'responsable_inscripto' };
      const declaracion: DeclaracionFactura = { tipoComprobante: 1, perfil, impuestos: [iva(23400, 5)] };
      const f = facturaDesdeQr(qr(), texto, declaracion, validacion, 468000, 'u', 'i');
      expect(f.fiscal).toEqual({ base: 468000, impuestos: [iva(23400, 5)] });
      expect(f.perfil).toEqual(perfil);
      expect(f.perfil).not.toBe(perfil);
      expect(f.fiscal.impuestos[0]).not.toBe(declaracion.impuestos[0]);
    });

    it('el tipo es el del comprobante aunque la declaración diga otro (la diferencia queda en validacion)', () => {
      const declaraB: DeclaracionFactura = { tipoComprobante: 6, perfil: null, impuestos: [] };
      expect(facturaDesdeQr(qr(), texto, declaraB, validacion, 1, 'u', 'i').tipoComprobante).toBe(1);
    });

    it('con la declaración neutra: la base a fiscal.base, sin impuestos y sin perfil', () => {
      const f = facturaDesdeQr(qr(), texto, NEUTRA, validacion, 22628.85, 'u', 'i');
      expect(f.fiscal).toEqual({ base: 22628.85, impuestos: [] });
      expect(f.perfil).toBeNull();
    });

    it('validacion se copia tal cual la recibida, sin recalcular', () => {
      // El QR coincide en todo con lo que validaría; la validación recibida dice lo contrario.
      const recibida: ValidacionFactura = { importeOk: false, cuitOk: false, tipoOk: false };
      const f = facturaDesdeQr(qr(), texto, NEUTRA, recibida, 1, 'u', 'i');
      expect(f.validacion).toEqual({ importeOk: false, cuitOk: false, tipoOk: false });
      expect(f.validacion).not.toBe(recibida);
    });
  });

  describe('totalFacturado (TF-6)', () => {
    it('base + Σ impuestos, a centavos', () => {
      expect(totalFacturado({ base: 468000, impuestos: [iva(23400, 5)] })).toBe(491400);
      expect(totalFacturado({ base: 22628.85, impuestos: IMPUESTOS_YPF })).toBe(28738.64);
    });

    it('sin impuestos es la base', () => {
      expect(totalFacturado({ base: 22628.85, impuestos: [] })).toBe(22628.85);
    });
  });

  describe('declaracionNeutra', () => {
    it('el tipo del comprobante, sin perfil ni bloque fiscal', () => {
      expect(declaracionNeutra(qr({ tipoCmp: 11 }))).toEqual({ tipoComprobante: 11, perfil: null, impuestos: [] });
    });
  });

  describe('claveComprobante y claveComprobanteQr', () => {

    it('dan la MISMA clave para los mismos datos', () => {
      const q = qr();
      const f = facturaDesdeQr(q, textoQr(), NEUTRA, { importeOk: true, cuitOk: true, tipoOk: true }, 1, 'u', 'i');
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

    // Factura vinculada antes de TF-8: el documento no trae tipoOk. Sin el
    // campo no hay discrepancia de tipo (TF-21).
    it('factura anterior a TF-8 (sin tipoOk): las cuatro combinaciones, con importe antes que CUIT', () => {
      expect(listarDiscrepancias({ importeOk: true, cuitOk: true })).toEqual([]);
      expect(listarDiscrepancias({ importeOk: false, cuitOk: true })).toEqual(['importe']);
      expect(listarDiscrepancias({ importeOk: true, cuitOk: false })).toEqual(['CUIT']);
      expect(listarDiscrepancias({ importeOk: false, cuitOk: false })).toEqual(['importe', 'CUIT']);
    });

    it('con tipoOk: las ocho combinaciones, en el orden importe, CUIT, tipo', () => {
      for (const importeOk of [true, false]) {
        for (const cuitOk of [true, false]) {
          for (const tipoOk of [true, false]) {
            const esperado = [importeOk ? null : 'importe', cuitOk ? null : 'CUIT', tipoOk ? null : 'tipo']
              .filter(x => x !== null);
            expect(listarDiscrepancias({ importeOk, cuitOk, tipoOk }))
              .withContext(JSON.stringify({ importeOk, cuitOk, tipoOk })).toEqual(esperado as string[]);
          }
        }
      }
    });

    it('una factura que coincide en importe y CUIT no lista discrepancias: la de tipo no aparece sin expectativa (TF-21)', () => {
      expect(listarDiscrepancias(validar(qr(), liq('proveedor', CUIT_EMISOR, 491400)))).toEqual([]);
    });
  });

  describe('etiquetaComprobante', () => {
    const base = {
      fecha: '2026-11-02', importe: 491400, fiscal: { base: 491400, impuestos: [] }, perfil: null,
      validacion: { importeOk: true, cuitOk: true, tipoOk: true }, vinculadaPor: 'u', fechaVinculacion: 'i',
    };

    it('con comprobante: tipo y número, lo mismo que mostraban los lectores', () => {
      const f = facturaDesdeQr(qr(), textoQr(), NEUTRA, base.validacion, 491400, 'u', 'i');
      expect(etiquetaComprobante(f)).toBe('Factura A 0003-00010167');
      expect(etiquetaComprobante(f)).toBe(`${descripcionTipoComprobante(f.tipoComprobante)} ${numeroComprobante(f)}`);
    });

    it("sin comprobante: 'Sin comprobante'", () => {
      const f: FacturaSinComprobante = { ...base, origen: 'sinComprobante' };
      expect(etiquetaComprobante(f)).toBe('Sin comprobante');
    });
  });

  describe('tratamientoIva e ivaDiscriminado (TF-3)', () => {

    // Como los Record exhaustivos por estado: un código nuevo en el catálogo
    // sin decisión hace fallar este caso.
    it('todo código de TIPOS_COMPROBANTE queda clasificado', () => {
      for (const t of TIPOS_COMPROBANTE) {
        expect(tratamientoIva(t.codigo)).withContext(`${t.codigo} ${t.descripcion}`).not.toBeNull();
      }
    });

    it('familias A y B → conIva; familia C → sinIva', () => {
      expect(tratamientoIva(1)).toBe('conIva');     // Factura A
      expect(tratamientoIva(3)).toBe('conIva');     // Nota de Crédito A
      expect(tratamientoIva(6)).toBe('conIva');     // Factura B
      expect(tratamientoIva(206)).toBe('conIva');   // Factura de Crédito electrónica MiPyMEs (FCE) B
      expect(tratamientoIva(11)).toBe('sinIva');    // Factura C
      expect(tratamientoIva(41)).toBe('sinIva');    // Otros comprobantes C
      expect(tratamientoIva(211)).toBe('sinIva');   // Factura de Crédito electrónica MiPyMEs (FCE) C
    });

    it('Factura M (51): con IVA y discriminado', () => {
      expect(tratamientoIva(51)).toBe('conIva');
      expect(ivaDiscriminado(51)).toBeTrue();
      expect(descripcionTipoComprobante(51)).toContain('"M"');
    });

    it('FCE A (201): con IVA y discriminado, como su letra', () => {
      expect(tratamientoIva(201)).toBe('conIva');
      expect(ivaDiscriminado(201)).toBeTrue();
      expect(descripcionTipoComprobante(201)).toBe('Factura de Crédito electrónica MiPyMEs (FCE) A');
    });

    // 23 a 29, 31 y 43 a 50 tenían etiquetas que no son las de la tabla de ARCA
    // ("MIPE", "Liquidación A", FCE en 46 a 51): se sacaron del catálogo.
    it('los códigos retirados quedan sin decisión, no con una etiqueta inventada', () => {
      for (const codigo of [23, 29, 31, 43, 45, 46, 49, 50]) {
        expect(tratamientoIva(codigo)).withContext(String(codigo)).toBeNull();
        expect(descripcionTipoComprobante(codigo)).toBe(`Comprobante tipo ${codigo}`);
      }
    });

    it('los sin letra (exportación, exterior, bienes usados) → sinIva, por decisión explícita', () => {
      expect([...CODIGOS_COMPROBANTE_SIN_LETRA].sort((a, b) => a - b)).toEqual([19, 20, 21, 22, 30]);
      for (const codigo of CODIGOS_COMPROBANTE_SIN_LETRA) expect(tratamientoIva(codigo)).toBe('sinIva');
    });

    it('la lista de sin letra es exactamente la de los códigos del catálogo cuya descripción no trae letra', () => {
      const sinLetra = TIPOS_COMPROBANTE
        .filter(t => !/(?:^|\s)[ABCM](?=\s|$)/.test(t.descripcion))
        .map(t => t.codigo);
      expect(sinLetra).toEqual([...CODIGOS_COMPROBANTE_SIN_LETRA]);
    });

    it('un código fuera del catálogo queda sin decisión (null)', () => {
      expect(tratamientoIva(14)).toBeNull();
      expect(tratamientoIva(999)).toBeNull();
    });

    it('ivaDiscriminado: sólo la familia A (la B trae IVA pero no lo discrimina)', () => {
      expect(ivaDiscriminado(1)).toBeTrue();
      expect(ivaDiscriminado(39)).toBeTrue();       // Otros comprobantes A que cumplan con la R.G. 1415
      expect(ivaDiscriminado(207)).toBeFalse();     // Nota de Débito electrónica MiPyMEs (FCE) B
      expect(ivaDiscriminado(30)).toBeFalse();      // Comprobante de compra de bienes usados
      expect(ivaDiscriminado(6)).toBeFalse();
      expect(ivaDiscriminado(11)).toBeFalse();
      expect(ivaDiscriminado(19)).toBeFalse();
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
