import { TestBed } from '@angular/core/testing';
import { DeclaracionFactura, InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { OperacionFactoryService } from 'src/app/servicios/operaciones/operacion-factory.service';
import { StorageArchivosService } from 'src/app/servicios/storage-archivos/storage-archivos.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { CargaManualComprobante, DatosQrAfip, declaracionNeutra } from 'src/app/shared/utils/factura-electronica.util';
import { InformeLiqService } from './informe-liq.service';

/** Vincular y desvincular una factura (frente tipos de factura, B5a), sobre
 *  InformeLiqService real con una base en memoria: cada transacción lee lo
 *  guardado y, si termina bien, aplica sus escrituras. Mismo molde que
 *  movimiento-fin.service.spec. */
describe('InformeLiqService — vincular y desvincular factura (B5a, B6)', () => {
  let base: Record<string, Record<string, Record<string, unknown>>>;
  let servicio: InformeLiqService;
  let logs: string[];
  let subidas: number;

  // Con dígito verificador válido: la carga manual lo exige (B6-addendum).
  const CUIT_PROVEEDOR = 30712345671;
  const CUIT_EMPRESA = 30798765430;
  const BASE = 468000;   // Bizers (comprobantes-y-pagos §5.1): neto 468.000,00, IVA 5 % 23.400,00
  const IVA: LineaImpuesto = { tipo: 'iva', detalle: '', alicuota: 5, importe: 23400 };

  const datosQr = (cambios: Partial<DatosQrAfip> = {}): DatosQrAfip => ({
    ver: 1, fecha: '2026-11-02', cuit: CUIT_PROVEEDOR, ptoVta: 3, tipoCmp: 1, nroCmp: 10167,
    importe: 491400, nroDocRec: CUIT_EMPRESA, codAut: 76451234567890, ...cambios,
  });
  const textoQr = (q: DatosQrAfip) => `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(q))}`;
  const archivo = new File(['%PDF'], 'factura.pdf', { type: 'application/pdf' });

  function emitido(id: string): void {
    const liq: Partial<InformeLiqNuevo> = {
      tipo: 'proveedor',
      entidad: { id: 'p1', razonSocial: 'Bizers S.R.L.', cuit: CUIT_PROVEEDOR },
      estado: 'emitido',
      numeroInterno: 'LQPR-00000001',
      fechaEmision: '2026-11-01',
      valores: { total: BASE } as InformeLiqNuevo['valores'],
      valoresFinancieros: { total: BASE, totalCobrado: 0, totalAjustado: 0, saldo: BASE },
      estadoFinanciero: 'pendiente',
      factura: null,
      facturaUrl: null,
    };
    base['informesLiq'][id] = liq as Record<string, unknown>;
  }
  const leer = (id: string) => base['informesLiq'][id] as unknown as InformeLiqNuevo;

  beforeEach(() => {
    base = { informesLiq: {}, facturasVinculadas: {} };
    logs = [];
    subidas = 0;
    TestBed.configureTestingModule({
      providers: [
        InformeLiqService,
        {
          provide: DbFirestoreService,
          useValue: {
            getById: async (col: string, id: string) => (base[col]?.[id] ? structuredClone(base[col][id]) : null),
            leerEnTransaccion: async (_tx: unknown, col: string, id: string) =>
              (base[col]?.[id] ? structuredClone(base[col][id]) : null),
            commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
              const { escrituras, resultado } = await armar({});
              for (const e of escrituras) {
                base[e.coleccion] ??= {};
                if (e.modo === 'eliminar') delete base[e.coleccion][e.id];
                else if (e.modo === 'crear') base[e.coleccion][e.id] = structuredClone(e.data);
                else base[e.coleccion][e.id] = { ...(base[e.coleccion][e.id] ?? {}), ...structuredClone(e.data) };
              }
              return resultado;
            },
          },
        },
        {
          provide: StorageArchivosService,
          useValue: {
            subirYObtenerPath: async () => { subidas++; return 'facturas/x/factura.pdf'; },
            eliminarPorUrl: async () => undefined,
          },
        },
        {
          provide: LogRegistroService,
          useValue: {
            agregarAlBatch: async (_e: EscrituraBatch[], _accion: string, _col: string, _id: string, detalle: string) => {
              logs.push(detalle);
            },
            registrarError: async () => undefined,
          },
        },
        { provide: UsuarioSesionService, useValue: { getUsuarioActual: () => ({ email: 'u@x' }) } },
        { provide: InformeOpService, useValue: {} },
        { provide: OperacionFactoryService, useValue: {} },
        { provide: NumeradorService, useValue: {} },
      ],
    });
    servicio = TestBed.inject(InformeLiqService);
  });

  it('TF-6: con el IVA declarado, valoresFinancieros.total es el total facturado y valores.total sigue siendo la base', async () => {
    emitido('L1');
    const q = datosQr();
    const declaracion: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [IVA] };
    const r = await servicio.vincularFactura('L1', archivo, textoQr(q), declaracion);
    expect(r.exito).withContext(r.mensaje).toBeTrue();

    const liq = leer('L1');
    expect(liq.estado).toBe('facturado');
    expect(liq.valores.total).toBe(BASE);
    expect(liq.valoresFinancieros).toEqual({ total: 491400, totalCobrado: 0, totalAjustado: 0, saldo: 491400 });
    expect(liq.factura?.validacion).toEqual({ importeOk: true, cuitOk: true, tipoOk: true });
    expect(liq.factura?.fiscal).toEqual({ base: BASE, impuestos: [IVA] });
  });

  it('TF-6: desvincular devuelve valoresFinancieros.total a la base', async () => {
    emitido('L1');
    const declaracion: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [IVA] };
    expect((await servicio.vincularFactura('L1', archivo, textoQr(datosQr()), declaracion)).exito).toBeTrue();

    const r = await servicio.desvincularFactura('L1', 'factura equivocada');
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    const liq = leer('L1');
    expect(liq.estado).toBe('emitido');
    expect(liq.factura).toBeNull();
    expect(liq.valoresFinancieros).toEqual({ total: BASE, totalCobrado: 0, totalAjustado: 0, saldo: BASE });
    expect(base['facturasVinculadas']).toEqual({});
  });

  // Ninguno de los dos gestos administra estadoFinanciero, a propósito (TF-6):
  // lo derivan las ediciones de un emitido (editarInformeOp, EIL-8). Este caso
  // está para que vincular no empiece a escribirlo. Para que afirme la
  // NO-escritura y no un valor, el informe arranca con un estado que
  // estadoFinancieroDe no daría para su vf ('cobrado' con saldo positivo, un
  // dato sembrado a mano). Si vincular o desvincular lo recalcularan, pasaría
  // a 'pendiente'.
  it('vincular y desvincular dejan estadoFinanciero igual que antes del gesto (no lo escriben)', async () => {
    emitido('L1');
    base['informesLiq']['L1']['estadoFinanciero'] = 'cobrado';
    const declaracion: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [IVA] };

    expect((await servicio.vincularFactura('L1', archivo, textoQr(datosQr()), declaracion)).exito).toBeTrue();
    expect(leer('L1').estado).toBe('facturado');
    expect(leer('L1').estadoFinanciero).toBe('cobrado');

    expect((await servicio.desvincularFactura('L1', 'factura equivocada')).exito).toBeTrue();
    expect(leer('L1').estado).toBe('emitido');
    expect(leer('L1').estadoFinanciero).toBe('cobrado');
  });

  it('con la declaración neutra el total facturado es la base (B5a no cambia nada en Finanzas)', async () => {
    emitido('L1');
    const q = datosQr({ importe: BASE });
    const r = await servicio.vincularFactura('L1', archivo, textoQr(q), declaracionNeutra(q));
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(leer('L1').valoresFinancieros).toEqual({ total: BASE, totalCobrado: 0, totalAjustado: 0, saldo: BASE });
  });

  // El log usa listarDiscrepancias, la misma lista que el modal: un tipo
  // declarado distinto del comprobante tiene que aparecer.
  it('el log FACTURAR nombra todas las discrepancias, el tipo incluido', async () => {
    emitido('L1');
    const declaraB: DeclaracionFactura = { tipoComprobante: 6, perfil: null, impuestos: [] };
    const r = await servicio.vincularFactura('L1', archivo, textoQr(datosQr()), declaraB);
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(leer('L1').factura?.validacion).toEqual({ importeOk: false, cuitOk: true, tipoOk: false });
    expect(logs.length).toBe(1);
    expect(logs[0]).toContain('vinculada con discrepancias (importe, tipo)');
  });

  it('el log FACTURAR sin discrepancias no las menciona', async () => {
    emitido('L1');
    const declaracion: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [IVA] };
    expect((await servicio.vincularFactura('L1', archivo, textoQr(datosQr()), declaracion)).exito).toBeTrue();
    expect(logs[0]).not.toContain('discrepancias');
  });

  // ---------------------------------------------------------------------------
  // B6 — carga manual y sin comprobante
  // ---------------------------------------------------------------------------

  // La misma factura de Bizers, tipeada (el CUIT con guiones, como lo copia
  // alguien del papel).
  const cargaBizers = (cambios: Partial<CargaManualComprobante> = {}): CargaManualComprobante => ({
    tipoComprobante: 1, puntoVenta: 3, numero: 10167, cuitEmisor: '30-71234567-1', cuitReceptor: String(CUIT_EMPRESA),
    cae: '76451234567890', fecha: '2026-11-02', importe: 491400, ...cambios,
  });
  const CLAVE_BIZERS = `${CUIT_PROVEEDOR}_3_1_10167`;
  const DECLARA_A: DeclaracionFactura = { tipoComprobante: 1, perfil: null, impuestos: [IVA] };

  describe("'manual'", () => {
    it('vincula con origen manual, qrData vacío, el PDF subido y el índice de unicidad escrito', async () => {
      emitido('L1');
      const r = await servicio.vincularFacturaManual('L1', archivo, cargaBizers(), DECLARA_A);
      expect(r.exito).withContext(r.mensaje).toBeTrue();

      const liq = leer('L1');
      expect(liq.estado).toBe('facturado');
      expect(liq.factura?.origen).toBe('manual');
      expect(liq.factura && liq.factura.origen !== 'sinComprobante' ? liq.factura.qrData : null).toBe('');
      expect(liq.factura?.validacion).toEqual({ importeOk: true, cuitOk: true, tipoOk: true });
      expect(liq.facturaUrl).toBe('facturas/x/factura.pdf');
      expect(liq.valoresFinancieros.total).toBe(491400);
      expect(subidas).toBe(1);
      expect(Object.keys(base['facturasVinculadas'])).toEqual([CLAVE_BIZERS]);
      expect(base['facturasVinculadas'][CLAVE_BIZERS]['idInfLiq']).toBe('L1');
      expect(logs[0]).toContain('(cargada a mano)');
    });

    it('la misma factura manual no se vincula dos veces (el índice)', async () => {
      emitido('L1');
      emitido('L2');
      expect((await servicio.vincularFacturaManual('L1', archivo, cargaBizers(), DECLARA_A)).exito).toBeTrue();
      const r = await servicio.vincularFacturaManual('L2', archivo, cargaBizers(), DECLARA_A);
      expect(r.exito).toBeFalse();
      expect(r.mensaje).toContain('ya está vinculado a la liquidación LQPR-00000001');
      expect(leer('L2').estado).toBe('emitido');
    });

    it('el índice reconoce la misma factura por los dos caminos: QR primero, manual después', async () => {
      emitido('L1');
      emitido('L2');
      expect((await servicio.vincularFactura('L1', archivo, textoQr(datosQr()), DECLARA_A)).exito).toBeTrue();
      expect((await servicio.vincularFacturaManual('L2', archivo, cargaBizers(), DECLARA_A)).exito).toBeFalse();
    });

    it('una carga incompleta se rechaza en el servicio, sin subir nada', async () => {
      emitido('L1');
      const r = await servicio.vincularFacturaManual('L1', archivo, cargaBizers({ cae: '' }), DECLARA_A);
      expect(r.exito).toBeFalse();
      expect(r.mensaje).toMatch(/CAE/);
      expect(subidas).toBe(0);
      expect(leer('L1').estado).toBe('emitido');
    });

    it('desvincular una manual borra su índice', async () => {
      emitido('L1');
      expect((await servicio.vincularFacturaManual('L1', archivo, cargaBizers(), DECLARA_A)).exito).toBeTrue();
      expect((await servicio.desvincularFactura('L1', 'tipeada mal')).exito).toBeTrue();
      expect(base['facturasVinculadas']).toEqual({});
    });
  });

  describe("'sinComprobante'", () => {
    it('factura sin PDF y sin índice, con fecha = fechaEmision e importe = la base', async () => {
      emitido('L1');
      const r = await servicio.facturarSinComprobante('L1');
      expect(r.exito).withContext(r.mensaje).toBeTrue();

      const liq = leer('L1');
      expect(liq.estado).toBe('facturado');
      expect(liq.factura?.origen).toBe('sinComprobante');
      expect(liq.factura?.fecha).toBe('2026-11-01');
      expect(liq.factura?.importe).toBe(BASE);
      expect(liq.factura?.validacion).toEqual({ importeOk: true, cuitOk: true, tipoOk: true });
      expect(liq.facturaUrl).toBeNull();
      expect(liq.valoresFinancieros).toEqual({ total: BASE, totalCobrado: 0, totalAjustado: 0, saldo: BASE });
      expect(subidas).toBe(0);
      expect(base['facturasVinculadas']).toEqual({});
      expect(logs[0]).toContain('facturada sin comprobante');
      expect(logs[0]).not.toContain('discrepancias');
    });

    it('dos liquidaciones sin comprobante no chocan (no hay clave que compartir)', async () => {
      emitido('L1');
      emitido('L2');
      expect((await servicio.facturarSinComprobante('L1')).exito).toBeTrue();
      expect((await servicio.facturarSinComprobante('L2')).exito).toBeTrue();
      expect(base['facturasVinculadas']).toEqual({});
    });

    it('sólo se factura un emitido', async () => {
      emitido('L1');
      base['informesLiq']['L1']['estado'] = 'borrador';
      expect((await servicio.facturarSinComprobante('L1')).exito).toBeFalse();
    });

    it('desvincular vuelve a emitido (la guarda "facturado sin factura" no la confunde: es un registro no nulo)', async () => {
      emitido('L1');
      expect((await servicio.facturarSinComprobante('L1')).exito).toBeTrue();
      const r = await servicio.desvincularFactura('L1', 'era con factura');
      expect(r.exito).withContext(r.mensaje).toBeTrue();
      expect(leer('L1').estado).toBe('emitido');
      expect(leer('L1').factura).toBeNull();
      expect(base['facturasVinculadas']).toEqual({});
    });
  });
});
