import { TestBed } from '@angular/core/testing';
import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import {
  EntidadMovimientoFin, MedioMovimientoFin, MovimientoFin, PREFIJO_MOVIMIENTO_FIN, SentidoFin, TipoMovimientoFin,
} from 'src/app/interfaces/movimiento-fin';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { DatosMovimientoFin } from 'src/app/shared/utils/movimiento-fin.util';
import { armarDocumentoRecibo } from 'src/app/shared/utils/recibo-movimiento.util';
import { MovimientoFinService } from './movimiento-fin.service';

/** El pago de una contraparte externa de punta a punta (B5b), sobre
 *  MovimientoFinService real con una base en memoria: cada transacción lee lo
 *  guardado y, si termina bien, aplica sus escrituras. Si tira Error, no se
 *  aplica nada, como en Firestore. */
describe('MovimientoFinService — contraparte externa (B5b)', () => {
  const HOY = toISODateString(new Date());
  let base: Record<string, Record<string, Record<string, unknown>>>;
  let servicio: MovimientoFinService;
  let ids: number;

  const YPF: EntidadMovimientoFin = { tipo: 'proveedorExterno', id: 'x1', razonSocial: 'YPF S.A.', cuit: 30546689979 };

  function comprobante(id: string, sentido: SentidoFin, total: number, cambios: Partial<ComprobanteExterno> = {}): void {
    const c = {
      tipoComprobante: sentido === 'ingreso' ? 'notaCredito' : 'factura', letra: 'A', puntoVenta: '1420',
      numero: id === 'C1' ? '00395653' : `0000000${id.length}`, sentido,
      entidad: { id: 'x1', nombreComercial: 'YPF', razonSocial: 'YPF S.A. (en el comprobante)', cuit: 30546689979 },
      fecha: '2026-10-31', periodo: '2026-10', vencimiento: null, idCategoria: 'cat', categoria: 'Combustible',
      naturaleza: 'eventual', idVehiculo: '', vehiculo: '', valores: { neto: total, impuestos: [], total },
      valoresFinancieros: { total, totalPagado: 0, totalAjustado: 0, saldo: total },
      estadoFinanciero: 'pendiente', observaciones: '', estado: 'vigente', anulacion: null, usuario: 'u@x',
      ...cambios,
    };
    base['comprobantesExternos'][id] = c as unknown as Record<string, unknown>;
  }

  const leer = (col: string, id: string) => base[col][id] as any;
  const comp = (id: string) => leer('comprobantesExternos', id) as ComprobanteExterno;

  function medio(importe: number): MedioMovimientoFin {
    return { tipo: 'transferencia', importe, referencia: '', banco: 'Banco', fechaCobro: null, retencion: null };
  }

  function datos(tipo: 'cobro' | 'pago', total: number, imputaciones: { idDocumento: string; importe: number }[]): DatosMovimientoFin {
    return {
      tipo, entidad: YPF, fecha: HOY, concepto: imputaciones.length ? 'normal' : 'anticipo',
      medios: [medio(total)], imputaciones, observaciones: '',
    };
  }

  beforeEach(() => {
    base = { comprobantesExternos: {}, movimientosFin: {}, informesLiq: {}, numeradores: {} };
    ids = 0;
    TestBed.configureTestingModule({
      providers: [
        MovimientoFinService,
        {
          provide: DbFirestoreService,
          useValue: {
            generarId: (col: string) => `${col}-${++ids}`,
            leerEnTransaccion: async (_tx: unknown, col: string, id: string) =>
              (base[col]?.[id] ? structuredClone(base[col][id]) : null),
            commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
              const { escrituras, resultado } = await armar({});
              for (const e of escrituras) {
                base[e.coleccion] ??= {};
                base[e.coleccion][e.id] = e.modo === 'crear'
                  ? structuredClone(e.data)
                  : { ...(base[e.coleccion][e.id] ?? {}), ...structuredClone(e.data) };
              }
              return resultado;
            },
          },
        },
        {
          provide: NumeradorService,
          useValue: {
            leerProximoNumeroMovimientoFin: async (_tx: unknown, tipo: TipoMovimientoFin) => ({
              numero: `${PREFIJO_MOVIMIENTO_FIN[tipo]}-${String(++ids).padStart(6, '0')}`,
              escritura: { coleccion: 'numeradores', id: tipo, modo: 'actualizar', data: { n: ids } },
            }),
          },
        },
        {
          provide: LogRegistroService,
          useValue: { agregarAlBatch: async () => undefined, registrarError: async () => undefined },
        },
        {
          provide: InformeLiqService,
          useValue: {
            agregarEscrituraInformeLiqParcial: (escrituras: EscrituraBatch[], id: string, data: Record<string, unknown>) =>
              escrituras.push({ coleccion: 'informesLiq', id, modo: 'actualizar', data }),
          },
        },
        { provide: UsuarioSesionService, useValue: { getUsuarioActual: () => ({ email: 'u@x' }) } },
      ],
    });
    servicio = TestBed.inject(MovimientoFinService);
  });

  it('el circuito: comprobante abierto → pago que lo imputa → saldo en cero y pagado → anular devuelve el saldo', async () => {
    comprobante('C1', 'egreso', 32339.09);
    const r = await servicio.registrar(datos('pago', 32339.09, [{ idDocumento: 'C1', importe: 32339.09 }]));
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(comp('C1').valoresFinancieros).toEqual({ total: 32339.09, totalPagado: 32339.09, totalAjustado: 0, saldo: 0 });
    expect(comp('C1').estadoFinanciero).toBe('pagado');

    const mov = leer('movimientosFin', r.objeto!.idMovimiento) as MovimientoFin;
    expect(mov.tipo).toBe('pago');
    expect(mov.entidad).toEqual(YPF);
    expect(mov.imputaciones.map(i => [i.documento, i.numeroDocumento, i.periodoClave, i.fechaFactura, i.importe])).toEqual([
      [{ tipo: 'comprobanteExterno', id: 'C1' }, 'A 1420-00395653', '2026-10', '2026-10-31', 32339.09],
    ]);
    expect(mov.sinImputar).toBe(0);

    const anulado = await servicio.anular(r.objeto!.idMovimiento, 'cargado por error');
    expect(anulado.exito).withContext(anulado.mensaje).toBeTrue();
    expect(comp('C1').valoresFinancieros).toEqual({ total: 32339.09, totalPagado: 0, totalAjustado: 0, saldo: 32339.09 });
    expect(comp('C1').estadoFinanciero).toBe('pendiente');
  });

  it('un pago parcial deja el comprobante en parcial', async () => {
    comprobante('C1', 'egreso', 1000);
    const r = await servicio.registrar(datos('pago', 400, [{ idDocumento: 'C1', importe: 400 }]));
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(comp('C1').valoresFinancieros.saldo).toBe(600);
    expect(comp('C1').estadoFinanciero).toBe('parcial');
  });

  it('un cobro sobre la contraparte externa imputa un comprobante ingreso (una nota de crédito)', async () => {
    comprobante('NC', 'ingreso', 300);
    const r = await servicio.registrar(datos('cobro', 300, [{ idDocumento: 'NC', importe: 300 }]));
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(comp('NC').valoresFinancieros.totalPagado).toBe(300);
    expect(comp('NC').estadoFinanciero).toBe('pagado');
    expect((leer('movimientosFin', r.objeto!.idMovimiento) as MovimientoFin).tipo).toBe('cobro');
  });

  it('un pago no puede imputar un comprobante ingreso, ni un cobro uno egreso, y no escribe nada', async () => {
    comprobante('NC', 'ingreso', 300);
    comprobante('C1', 'egreso', 1000);
    const pago = await servicio.registrar(datos('pago', 300, [{ idDocumento: 'NC', importe: 300 }]));
    expect(pago.exito).toBeFalse();
    expect(pago.mensaje).toContain('es un ingreso (nos deben): se cancela con un cobro, no con un pago.');
    const cobro = await servicio.registrar(datos('cobro', 1000, [{ idDocumento: 'C1', importe: 1000 }]));
    expect(cobro.exito).toBeFalse();
    expect(cobro.mensaje).toContain('es un egreso (les debemos): se cancela con un pago, no con un cobro.');
    expect(comp('NC').valoresFinancieros.saldo).toBe(300);
    expect(comp('C1').valoresFinancieros.saldo).toBe(1000);
    expect(Object.keys(base['movimientosFin'])).toEqual([]);
  });

  it('no se puede imputar un comprobante anulado', async () => {
    comprobante('C1', 'egreso', 1000, { estado: 'anulado' });
    const r = await servicio.registrar(datos('pago', 1000, [{ idDocumento: 'C1', importe: 1000 }]));
    expect(r.exito).toBeFalse();
    expect(r.mensaje).toContain('está anulado: no se puede pagar ni ajustar.');
    expect(comp('C1').valoresFinancieros.saldo).toBe(1000);
  });

  it('el saldo de un comprobante no queda negativo: imputar más que el saldo se rechaza', async () => {
    comprobante('C1', 'egreso', 1000);
    const r = await servicio.registrar(datos('pago', 1200, [{ idDocumento: 'C1', importe: 1200 }]));
    expect(r.exito).toBeFalse();
    expect(r.mensaje).toContain('supera el saldo del comprobante');
    expect(comp('C1').valoresFinancieros).toEqual({ total: 1000, totalPagado: 0, totalAjustado: 0, saldo: 1000 });
    expect(Object.keys(base['movimientosFin'])).toEqual([]);
  });

  it('imputar el saldo de un anticipo a un comprobante de la misma contraparte', async () => {
    comprobante('C1', 'egreso', 1000);
    const anticipo = await servicio.registrar(datos('pago', 500, []));
    expect(anticipo.exito).withContext(anticipo.mensaje).toBeTrue();
    const r = await servicio.imputarSaldo(anticipo.objeto!.idMovimiento, [{ idDocumento: 'C1', importe: 500 }]);
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(comp('C1').valoresFinancieros.saldo).toBe(500);
    const mov = leer('movimientosFin', anticipo.objeto!.idMovimiento) as MovimientoFin;
    expect(mov.sinImputar).toBe(0);
    expect(mov.imputaciones.map(i => [i.documento.tipo, i.origen])).toEqual([['comprobanteExterno', 'saldo']]);
  });

  it('un ajuste sobre un comprobante externo baja su saldo en totalAjustado', async () => {
    comprobante('C1', 'egreso', 1000);
    const r = await servicio.registrarAjuste({
      entidad: YPF, lado: 'pagar', fecha: HOY, motivo: 'bonificacion',
      imputaciones: [{ idDocumento: 'C1', importe: 100 }], observaciones: '',
    });
    expect(r.exito).withContext(r.mensaje).toBeTrue();
    expect(comp('C1').valoresFinancieros).toEqual({ total: 1000, totalPagado: 0, totalAjustado: 100, saldo: 900 });
    expect(comp('C1').estadoFinanciero).toBe('parcial');
  });

  it('un incobrable sólo va sobre un documento ingreso, aunque el lado que se declare sea el que cobra', async () => {
    comprobante('NC', 'ingreso', 300);
    comprobante('C1', 'egreso', 1000);
    const bien = await servicio.registrarAjuste({
      entidad: YPF, lado: 'cobrar', fecha: HOY, motivo: 'incobrable',
      imputaciones: [{ idDocumento: 'NC', importe: 300 }], observaciones: '',
    });
    expect(bien.exito).withContext(bien.mensaje).toBeTrue();
    expect(comp('NC').estadoFinanciero).toBe('incobrable');
    expect(comp('NC').valoresFinancieros.saldo).toBe(0);
    const mal = await servicio.registrarAjuste({
      entidad: YPF, lado: 'cobrar', fecha: HOY, motivo: 'incobrable',
      imputaciones: [{ idDocumento: 'C1', importe: 1000 }], observaciones: '',
    });
    expect(mal.exito).toBeFalse();
    expect(mal.mensaje).toContain('es un egreso: un incobrable sólo va sobre lo que nos deben.');
    expect(comp('C1').valoresFinancieros.saldo).toBe(1000);
  });

  it('cerrar saldo y devolución funcionan sobre la contraparte externa, en los dos sentidos', async () => {
    // Un anticipo que le dimos y no recuperamos: cierre por incobrable.
    const anticipo = await servicio.registrar(datos('pago', 300, []));
    const cierre = await servicio.cerrarSaldo(anticipo.objeto!.idMovimiento, {
      fecha: HOY, motivo: 'incobrable', importe: 300, observaciones: '',
    });
    expect(cierre.exito).withContext(cierre.mensaje).toBeTrue();
    expect((leer('movimientosFin', anticipo.objeto!.idMovimiento) as MovimientoFin).sinImputar).toBe(0);

    // Un anticipo que nos dio y le devolvemos: la devolución es un pago.
    const recibido = await servicio.registrar(datos('cobro', 200, []));
    const devolucion = await servicio.registrarDevolucion(recibido.objeto!.idMovimiento, {
      fecha: HOY, medio: medio(200), observaciones: '',
    });
    expect(devolucion.exito).withContext(devolucion.mensaje).toBeTrue();
    const dev = leer('movimientosFin', devolucion.objeto!.idMovimiento) as MovimientoFin;
    expect([dev.tipo, dev.entidad.tipo]).toEqual(['pago', 'proveedorExterno']);
    expect((leer('movimientosFin', recibido.objeto!.idMovimiento) as MovimientoFin).sinImputar).toBe(0);
  });

  it('la orden de pago sale con la identidad del snapshot y el comprobante por su número legible', async () => {
    comprobante('C1', 'egreso', 1000);
    const r = await servicio.registrar(datos('pago', 1000, [{ idDocumento: 'C1', importe: 1000 }]));
    const mov = leer('movimientosFin', r.objeto!.idMovimiento) as MovimientoFin;
    const doc = armarDocumentoRecibo(mov, null);
    expect(doc.titulo).toBe('ORDEN DE PAGO');
    // La razón social y el CUIT del movimiento, no los del comprobante ni los de la entidad viva.
    expect(doc.textoPrincipal).toContain('Pagamos a YPF S.A. (CUIT 30-54668997-9)');
    expect(doc.imputaciones.map(i => [i.documento, i.periodo, i.factura, i.importe])).toEqual([
      ['A 1420-00395653', '10/2026', '31/10/2026', 1000],
    ]);
  });

  /** CF-9 (frente compensaciones fuera de las liquidaciones): el único camino
   *  que queda para aplicar un anticipo a una liquidación es Imputar saldo
   *  sobre el informe facturado. Fija la reversión de ese camino al anular.
   *  No prueba nada sobre el origen 'compensacion': que reversionesDe no lo
   *  distinga deja de importar porque nada lo escribe más, no por este test. */
  describe('anticipo imputado a un informe de liquidación (CF-9)', () => {
    const CHOFER: EntidadMovimientoFin = { tipo: 'chofer', id: 'ch1', razonSocial: 'Pérez Juan', cuit: 20123456786 };
    const liq = (id: string) => leer('informesLiq', id) as InformeLiqNuevo;

    function informeFacturado(id: string, total: number): void {
      base['informesLiq'][id] = {
        tipo: 'chofer', entidad: { id: 'ch1', razonSocial: 'Pérez Juan', cuit: 20123456786 },
        estado: 'facturado', numeroInterno: 'LQCH-000001', periodoClave: '2026-10',
        factura: { fecha: '2026-10-31', importe: total },
        valores: { total },
        valoresFinancieros: { total, totalCompensado: 0, totalCobrado: 0, totalAjustado: 0, saldo: total },
        estadoFinanciero: 'pendiente',
      };
    }

    it('anular el anticipo devuelve el importe a totalCobrado y al saldo del informe, sin tocar totalCompensado', async () => {
      informeFacturado('L1', 1000);
      const anticipo = await servicio.registrar({ ...datos('pago', 400, []), entidad: CHOFER });
      expect(anticipo.exito).withContext(anticipo.mensaje).toBeTrue();
      const idMov = anticipo.objeto!.idMovimiento;
      const imputado = await servicio.imputarSaldo(idMov, [{ idDocumento: 'L1', importe: 400 }]);
      expect(imputado.exito).withContext(imputado.mensaje).toBeTrue();

      const antes = leer('movimientosFin', idMov) as MovimientoFin;
      expect(antes.imputaciones.map(i => [i.documento, i.origen, i.importe])).toEqual([
        [{ tipo: 'informeLiq', id: 'L1' }, 'saldo', 400],
      ]);
      expect(liq('L1').valoresFinancieros).toEqual({
        total: 1000, totalCompensado: 0, totalCobrado: 400, totalAjustado: 0, saldo: 600,
      });

      const anulado = await servicio.anular(idMov, 'cargado por error');
      expect(anulado.exito).withContext(anulado.mensaje).toBeTrue();
      expect(liq('L1').valoresFinancieros).toEqual({
        total: 1000, totalCompensado: 0, totalCobrado: 0, totalAjustado: 0, saldo: 1000,
      });
      expect((leer('movimientosFin', idMov) as MovimientoFin).estado).toBe('anulado');
    });
  });
});
