import { ComprobanteExterno, ValoresComprobante } from 'src/app/interfaces/comprobante-externo';
import { LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import {
  ComprobanteExternoFactoryService, ComprobanteExternoFormData, ResueltosComprobante,
} from './comprobante-externo-factory.service';
import { rechazoTotales, sumaDeValores } from 'src/app/shared/utils/valores-fiscales.util';

describe('ComprobanteExternoFactoryService', () => {
  let factory: ComprobanteExternoFactoryService;

  const resueltos = (cambios: Partial<ResueltosComprobante> = {}): ResueltosComprobante => ({
    entidad: { idProveedorExterno: 'ypf', nombreComercial: 'YPF Ruta 8', activo: true },
    categoria: { idCategoria: 'com', nombre: 'Combustible', activa: true },
    vehiculo: null,
    ...cambios,
  });

  const linea = (tipo: LineaImpuesto['tipo'], importe: number, alicuota: number | null = null, detalle = ''): LineaImpuesto =>
    ({ tipo, detalle, alicuota, importe });

  function datos(cambios: Partial<ComprobanteExternoFormData> = {}): ComprobanteExternoFormData {
    return {
      tipoComprobante: 'factura', letra: 'A', puntoVenta: '00003', numero: '00010167', sentido: 'egreso',
      idEntidad: 'ypf', razonSocial: 'YPF S.A.', cuit: '30-54668997-9',
      fecha: '2026-12-02', periodo: '2026-11', vencimiento: null,
      idCategoria: 'com', naturaleza: 'eventual', idVehiculo: '',
      valores: { neto: 100, impuestos: [linea('iva', 21, 21)], total: 121 },
      observaciones: '',
      ...cambios,
    };
  }

  const crear = (d: ComprobanteExternoFormData, r: ResueltosComprobante = resueltos()) =>
    factory.crearComprobante(d, r, 'admin@x.com');

  beforeEach(() => {
    factory = new ComprobanteExternoFactoryService();
  });

  // -------------------------------------------------------------------------
  // Las tres facturas reales del cliente (§5.1), con los datos de los PDFs:
  // identidad, fechas, razón social, CUIT e importes. Si alguna no cerrara al
  // centavo, el modelo estaría mal, no el test.
  // -------------------------------------------------------------------------
  describe('las tres facturas reales', () => {

    interface FacturaReal {
      nombre: string;
      identidad: Pick<ComprobanteExternoFormData, 'puntoVenta' | 'numero' | 'fecha' | 'periodo' | 'vencimiento' | 'razonSocial' | 'cuit'>;
      valores: ValoresComprobante;
    }

    // Período: Bizers lo declara ("MED Nov 2026"); en YPF y Pan American no
    // figura y se usa el mes de la fecha, que es lo que propone el formulario.
    const facturas: FacturaReal[] = [
      {
        nombre: 'YPF',
        identidad: {
          puntoVenta: '1420', numero: '00395653', fecha: '2026-10-31', periodo: '2026-10', vencimiento: '2026-11-16',
          razonSocial: 'YPF S.A.', cuit: '30-54668997-9',
        },
        valores: {
          neto: 22628.85,
          impuestos: [
            linea('iva', 4752.05, 21),
            linea('percepcionIva', 678.87, 3),
            linea('percepcionIibb', 678.87, 3, 'Capital Federal'),
          ],
          total: 28738.64,
        },
      },
      {
        nombre: 'Bizers',
        identidad: {
          puntoVenta: '00003', numero: '00010167', fecha: '2026-11-02', periodo: '2026-11', vencimiento: '2026-11-16',
          razonSocial: 'Bizers S.R.L.', cuit: '30-70935784-7',
        },
        valores: { neto: 468000, impuestos: [linea('iva', 23400, 5)], total: 491400 },
      },
      {
        nombre: 'Pan American',
        identidad: {
          puntoVenta: '8813', numero: '00012233', fecha: '2026-11-10', periodo: '2026-11', vencimiento: '2026-11-17',
          razonSocial: 'PAN AMERICAN ENERGY SL S.ARG', cuit: '30-69554247-6',
        },
        valores: {
          neto: 237891.45,
          impuestos: [
            linea('iva', 49957.20, 21),
            linea('percepcionIibb', 2378.91, 1, 'Mendoza'),
            linea('percepcionIva', 7136.74),
            linea('itc', 38966.86),
            linea('co2', 4441.25),
          ],
          total: 340772.41,
        },
      },
    ];

    for (const f of facturas) {
      it(`${f.nombre}: el invariante cierra al centavo y se construye como factura A ${f.identidad.puntoVenta}-${f.identidad.numero}`, () => {
        expect(rechazoTotales(f.valores)).toBeNull();
        expect(Math.round(sumaDeValores(f.valores) * 100)).toBe(Math.round(f.valores.total * 100));
        const c = crear(datos({ ...f.identidad, valores: f.valores }));
        expect([c.puntoVenta, c.numero]).toEqual([f.identidad.puntoVenta, f.identidad.numero]);
        expect([c.fecha, c.periodo, c.vencimiento]).toEqual([f.identidad.fecha, f.identidad.periodo, f.identidad.vencimiento]);
        expect(c.entidad.razonSocial).toBe(f.identidad.razonSocial);
        expect(c.entidad.cuit).toBe(Number(f.identidad.cuit.replace(/-/g, '')));
        expect(c.valores).toEqual(f.valores);
        expect(c.valoresFinancieros).toEqual({
          total: f.valores.total, totalPagado: 0, totalAjustado: 0, saldo: f.valores.total,
        });
        expect(c.estadoFinanciero).toBe('pendiente');
        expect(c.estado).toBe('vigente');
        expect(c.anulacion).toBeNull();
        expect(c.letra).toBe('A');
      });
    }

    it('Pan American: ITC y CO2 entran como líneas, sin alícuota', () => {
      const c = crear(datos({ ...facturas[2].identidad, valores: facturas[2].valores }));
      expect(c.valores.impuestos.filter(l => l.alicuota === null).map(l => l.tipo))
        .toEqual(['percepcionIva', 'itc', 'co2']);
    });
  });

  describe('alta', () => {

    it('nace vigente, pendiente, con el usuario, sin número propio y textos recortados', () => {
      const c = crear(datos({ puntoVenta: '  00003  ', numero: '  00010167  ', observaciones: '  nafta  ' }));
      expect(c.puntoVenta).toBe('00003');
      expect(c.numero).toBe('00010167');
      expect(c.observaciones).toBe('nafta');
      expect(c.usuario).toBe('admin@x.com');
      expect(c.idVehiculo).toBe('');
      expect(c.vehiculo).toBe('');
      expect(c.vencimiento).toBeNull();
    });

    it('sinComprobante: sin líneas de impuesto, letra null y sin número', () => {
      const c = crear(datos({
        tipoComprobante: 'sinComprobante', letra: null, puntoVenta: '', numero: '',
        valores: { neto: 50000, impuestos: [], total: 50000 },
      }));
      expect(c.tipoComprobante).toBe('sinComprobante');
      expect(c.letra).toBeNull();
      expect(c.puntoVenta).toBe('');
      expect(c.numero).toBe('');
      expect(c.valores.impuestos).toEqual([]);
      expect(c.valoresFinancieros.saldo).toBe(50000);
    });

    it('boleta: admite el bloque fiscal vacío y letra null', () => {
      const c = crear(datos({
        tipoComprobante: 'boleta', letra: null, puntoVenta: '', numero: 'VEP 123456',
        valores: { neto: 8000, impuestos: [], total: 8000 },
      }));
      expect(c.letra).toBeNull();
      expect(c.valores.impuestos).toEqual([]);
    });

    it('varias líneas de IVA a distintas alícuotas en el mismo comprobante', () => {
      const valores: ValoresComprobante = {
        neto: 3000,
        impuestos: [linea('iva', 210, 21), linea('iva', 105, 10.5), linea('iva', 27, 27), linea('iva', 0, 0)],
        total: 3342,
      };
      const c = crear(datos({ valores }));
      expect(c.valores.impuestos.map(l => l.alicuota)).toEqual([21, 10.5, 27, 0]);
    });

    it('una factura sin letra se rechaza; sinComprobante con letra también', () => {
      expect(() => crear(datos({ letra: null }))).toThrowError(/letra/);
      expect(() => crear(datos({ tipoComprobante: 'sinComprobante', letra: 'A' }))).toThrowError(/letra/);
    });

    it('factura y notas: punto de venta y número obligatorios, en dígitos y con su largo', () => {
      expect(() => crear(datos({ puntoVenta: '  ' }))).toThrowError(/punto de venta/);
      expect(() => crear(datos({ numero: '  ' }))).toThrowError(/número/);
      expect(() => crear(datos({ numero: 'A-00003-00010167' }))).toThrowError(/número del comprobante son hasta 8/);
      expect(() => crear(datos({ puntoVenta: '000003' }))).toThrowError(/punto de venta son hasta 5/);
      expect(() => crear(datos({ tipoComprobante: 'notaCredito', puntoVenta: '' }))).toThrowError(/punto de venta/);
    });

    for (const tipo of ['recibo', 'boleta', 'otro', 'sinComprobante'] as const) {
      it(`${tipo}: punto de venta y número pueden quedar vacíos`, () => {
        const c = crear(datos({ tipoComprobante: tipo, letra: null, puntoVenta: '', numero: '' }));
        expect([c.puntoVenta, c.numero]).toEqual(['', '']);
      });
    }

    it('fuera de factura y notas, punto de venta sin número se rechaza', () => {
      expect(() => crear(datos({ tipoComprobante: 'recibo', letra: null, puntoVenta: '0001', numero: '' })))
        .toThrowError(/falta el número/);
    });

    it('IVA a una alícuota fuera del juego real se rechaza', () => {
      expect(() => crear(datos({ valores: { neto: 100, impuestos: [linea('iva', 19, 19)], total: 119 } })))
        .toThrowError(/alícuota de IVA/);
    });

    it('fechas: fecha, período y vencimiento', () => {
      expect(() => crear(datos({ fecha: '2026-02-30' }))).toThrowError(/fecha del comprobante/);
      expect(() => crear(datos({ periodo: '2026-13' }))).toThrowError(/período/);
      expect(() => crear(datos({ vencimiento: '2026-1-5' }))).toThrowError(/vencimiento/);
      expect(crear(datos({ vencimiento: '2026-12-31' })).vencimiento).toBe('2026-12-31');
    });

    it('periodo y fecha se guardan por separado (servicio de noviembre facturado en diciembre)', () => {
      const c = crear(datos({ fecha: '2026-12-02', periodo: '2026-11' }));
      expect(c.fecha).toBe('2026-12-02');
      expect(c.periodo).toBe('2026-11');
    });
  });

  describe('invariante de totales', () => {

    it('rechaza un total que no coincide con neto + impuestos', () => {
      expect(() => crear(datos({ valores: { neto: 100, impuestos: [linea('iva', 21, 21)], total: 121.01 } })))
        .toThrowError(/revisá los importes/);
      expect(() => crear(datos({ valores: { neto: 100, impuestos: [linea('iva', 21, 21)], total: 112 } })))
        .toThrowError(/revisá los importes/);
    });

    it('acepta una diferencia dentro de la tolerancia (suma de flotantes que no da exacta)', () => {
      // 0.1 + 0.2 = 0.30000000000000004 en flotante: con === no cerraría.
      expect(0.1 + 0.2 === 0.3).toBeFalse();
      const c = crear(datos({
        tipoComprobante: 'sinComprobante', letra: null, puntoVenta: '', numero: '',
        valores: { neto: 0.1, impuestos: [linea('otro', 0.2)], total: 0.3 },
      }));
      expect(c.valores.total).toBe(0.3);
      // Y directo sobre el helper: medio centavo de diferencia es tolerancia.
      expect(rechazoTotales({ neto: 100, impuestos: [linea('iva', 21, 21)], total: 121.004 })).toBeNull();
      expect(rechazoTotales({ neto: 100, impuestos: [linea('iva', 21, 21)], total: 121.006 })).not.toBeNull();
    });
  });

  describe('snapshots congelados', () => {

    it('la razón social y el CUIT son los del comprobante, no los de la entidad (PE-11)', () => {
      // La entidad viva se llama distinto: el comprobante registra con qué razón social se facturó.
      const c = crear(
        datos({ razonSocial: 'Bizers S.R.L.', cuit: '' }),
        resueltos({ entidad: { idProveedorExterno: 'ypf', nombreComercial: 'Destefano', activo: true } }),
      );
      expect(c.entidad).toEqual({ id: 'ypf', nombreComercial: 'Destefano', razonSocial: 'Bizers S.R.L.', cuit: null });
    });

    it('categoría: congela el nombre al guardar', () => {
      const c = crear(datos(), resueltos({ categoria: { idCategoria: 'com', nombre: 'Combustible', activa: true } }));
      expect(c.idCategoria).toBe('com');
      expect(c.categoria).toBe('Combustible');
    });

    it('vehículo: congela el dominio; uno que no existe se rechaza', () => {
      const c = crear(datos({ idVehiculo: 'v1' }), resueltos({ vehiculo: { idVehiculo: 'v1', dominio: 'AB123CD' } }));
      expect(c.idVehiculo).toBe('v1');
      expect(c.vehiculo).toBe('AB123CD');
      expect(() => crear(datos({ idVehiculo: 'v9' }), resueltos({ vehiculo: undefined }))).toThrowError(/vehículo/);
    });

    it('editar conserva el vehículo dado de baja que el comprobante ya tenía', () => {
      const original = { ...crear(datos({ idVehiculo: 'v1' }), resueltos({ vehiculo: { idVehiculo: 'v1', dominio: 'AB123CD' } })), idComprobante: 'c1' };
      const editado = factory.editarComprobante(original, datos({ idVehiculo: 'v1', observaciones: 'x' }), resueltos({ vehiculo: undefined }));
      expect(editado.vehiculo).toBe('AB123CD');
    });

    it('editar NO refresca los snapshots aunque la entidad, la categoría y el vehículo hayan cambiado', () => {
      const original = {
        ...crear(datos({ idVehiculo: 'v1' }), resueltos({ vehiculo: { idVehiculo: 'v1', dominio: 'AB123CD' } })),
        idComprobante: 'c1',
      };
      // Después del alta: la entidad y la categoría se renombraron, y el vehículo cambió de dominio.
      const hoy = resueltos({
        entidad: { idProveedorExterno: 'ypf', nombreComercial: 'YPF Ruta 8 (nueva)', activo: true },
        categoria: { idCategoria: 'com', nombre: 'Combustibles y lubricantes', activa: true },
        vehiculo: { idVehiculo: 'v1', dominio: 'ZZ999ZZ' },
      });
      const editado = factory.editarComprobante(original, datos({ idVehiculo: 'v1', observaciones: 'corrijo la nota' }), hoy);
      expect(editado.observaciones).toBe('corrijo la nota');
      expect(editado.entidad.nombreComercial).toBe('YPF Ruta 8');
      expect(editado.categoria).toBe('Combustible');
      expect(editado.vehiculo).toBe('AB123CD');
    });

    it('editar re-congela sólo lo que el usuario cambia: otra categoría toma el nombre de la nueva', () => {
      const original = { ...crear(datos()), idComprobante: 'c1' };
      const editado = factory.editarComprobante(
        original, datos({ idCategoria: 'lub' }),
        resueltos({
          entidad: { idProveedorExterno: 'ypf', nombreComercial: 'YPF renombrada', activo: true },
          categoria: { idCategoria: 'lub', nombre: 'Lubricantes', activa: true },
        }),
      );
      expect([editado.idCategoria, editado.categoria]).toEqual(['lub', 'Lubricantes']);
      expect(editado.entidad.nombreComercial).toBe('YPF Ruta 8');
    });

    it('proveedor externo inactivo: no se elige, pero se conserva al editar', () => {
      const inactivo = resueltos({ entidad: { idProveedorExterno: 'ypf', nombreComercial: 'YPF Ruta 8', activo: false } });
      expect(() => crear(datos(), inactivo)).toThrowError(/inactivo/);
      const original = { ...crear(datos()), idComprobante: 'c1' };
      expect(factory.editarComprobante(original, datos({ observaciones: 'x' }), inactivo).observaciones).toBe('x');
    });
  });

  describe('edición', () => {

    const conAplicados = (c: ComprobanteExterno, totalPagado: number, totalAjustado: number): ComprobanteExterno => ({
      ...c,
      valoresFinancieros: { total: c.valores.total, totalPagado, totalAjustado, saldo: c.valores.total - totalPagado - totalAjustado },
      estadoFinanciero: 'parcial',
    });

    it('sin importes aplicados, cambiar los valores rehace saldo y estado financiero', () => {
      const original = { ...crear(datos()), idComprobante: 'c1' };
      const editado = factory.editarComprobante(original, datos({
        valores: { neto: 200, impuestos: [linea('iva', 42, 21)], total: 242 },
      }), resueltos());
      expect(editado.valoresFinancieros).toEqual({ total: 242, totalPagado: 0, totalAjustado: 0, saldo: 242 });
      expect(editado.idComprobante).toBe('c1');
      expect(editado.usuario).toBe('admin@x.com');
    });

    for (const [pagado, ajustado] of [[50, 0], [0, 10]]) {
      it(`con totalPagado ${pagado} / totalAjustado ${ajustado}: los valores no se cambian, el resto sí`, () => {
        const original = { ...conAplicados(crear(datos()), pagado, ajustado), idComprobante: 'c1' };
        expect(() => factory.editarComprobante(original, datos({
          valores: { neto: 200, impuestos: [linea('iva', 42, 21)], total: 242 },
        }), resueltos())).toThrowError(/no se pueden cambiar sus importes/);
        const editado = factory.editarComprobante(original, datos({ observaciones: 'con nota', periodo: '2026-10' }), resueltos());
        expect(editado.observaciones).toBe('con nota');
        expect(editado.periodo).toBe('2026-10');
        expect(editado.valoresFinancieros).toEqual(original.valoresFinancieros);
        expect(editado.estadoFinanciero).toBe('parcial');
      });

      it(`con totalPagado ${pagado} / totalAjustado ${ajustado}: no se cambian la entidad ni el sentido`, () => {
        const original = { ...conAplicados(crear(datos()), pagado, ajustado), idComprobante: 'c1' };
        const otra = resueltos({ entidad: { idProveedorExterno: 'shell', nombreComercial: 'Shell', activo: true } });
        expect(() => factory.editarComprobante(original, datos({ idEntidad: 'shell' }), otra))
          .toThrowError(/no se puede cambiar el proveedor externo/);
        expect(() => factory.editarComprobante(original, datos({ sentido: 'ingreso' }), resueltos()))
          .toThrowError(/no se puede cambiar el sentido/);
        // La razón social del comprobante sí (es texto de la factura, no la cuenta).
        expect(factory.editarComprobante(original, datos({ razonSocial: 'YPF Sociedad Anónima' }), resueltos()).entidad.razonSocial)
          .toBe('YPF Sociedad Anónima');
      });
    }

    it('sin importes aplicados, la entidad y el sentido sí se cambian', () => {
      const original = { ...crear(datos()), idComprobante: 'c1' };
      const otra = resueltos({ entidad: { idProveedorExterno: 'shell', nombreComercial: 'Shell', activo: true } });
      const editado = factory.editarComprobante(original, datos({ idEntidad: 'shell', sentido: 'ingreso' }), otra);
      expect(editado.entidad.id).toBe('shell');
      expect(editado.entidad.nombreComercial).toBe('Shell');
      expect(editado.sentido).toBe('ingreso');
    });

    it('un anulado no se edita', () => {
      const original: ComprobanteExterno = {
        ...crear(datos()), idComprobante: 'c1', estado: 'anulado', anulacion: { motivo: 'm', usuario: 'u', fecha: 'f' },
      };
      expect(() => factory.editarComprobante(original, datos(), resueltos())).toThrowError(/anulado/);
    });
  });
});
