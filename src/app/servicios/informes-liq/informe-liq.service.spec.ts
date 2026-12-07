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
import { DatosQrAfip, declaracionNeutra } from 'src/app/shared/utils/factura-electronica.util';
import { InformeLiqService } from './informe-liq.service';

/** Vincular y desvincular una factura (frente tipos de factura, B5a), sobre
 *  InformeLiqService real con una base en memoria: cada transacción lee lo
 *  guardado y, si termina bien, aplica sus escrituras. Mismo molde que
 *  movimiento-fin.service.spec. */
describe('InformeLiqService — vincular y desvincular factura (B5a)', () => {
  let base: Record<string, Record<string, Record<string, unknown>>>;
  let servicio: InformeLiqService;
  let logs: string[];

  const CUIT_PROVEEDOR = 30712345678;
  const CUIT_EMPRESA = 30798765432;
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
          useValue: { subirYObtenerPath: async () => 'facturas/x/factura.pdf', eliminarPorUrl: async () => undefined },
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

  // Ninguno de los dos gestos administra estadoFinanciero. Para que el caso
  // afirme la NO-escritura y no un valor, el informe arranca con un estado que
  // estadoFinancieroDe no daría para su vf ('cobrado' con saldo positivo: el
  // estado viejo que deja editarInformeOp, deuda en CLAUDE.md). Si vincular o
  // desvincular lo recalcularan, pasaría a 'pendiente'.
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
});
