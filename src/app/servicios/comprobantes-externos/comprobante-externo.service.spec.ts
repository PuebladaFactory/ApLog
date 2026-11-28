import { TestBed } from '@angular/core/testing';
import { MonoTypeOperatorFunction, Observable, Subscriber } from 'rxjs';
import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { ComprobanteExternoService } from './comprobante-externo.service';
import { ComprobanteExternoFactoryService, ComprobanteExternoFormData } from './comprobante-externo-factory.service';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';

describe('ComprobanteExternoService', () => {
  let listeners: { sub: Subscriber<unknown[]>; desde: string | number; hasta: string | number }[];
  let activos: number;
  let uid: string | null;
  let base: Record<string, Omit<ComprobanteExterno, 'idComprobante'>>;
  let commits: EscrituraBatch[][];
  let logs: { accion: string; id: string | number; msj: string; anterior: unknown }[];
  let errores: string[];
  let servicio: ComprobanteExternoService;
  /** Nombres vivos de la entidad y la categoría: un test los cambia después del alta. */
  let nombreEntidad: string;
  let nombreCategoria: string;

  function datos(cambios: Partial<ComprobanteExternoFormData> = {}): ComprobanteExternoFormData {
    return {
      tipoComprobante: 'factura', letra: 'A', puntoVenta: '00003', numero: '00000123', sentido: 'egreso',
      idEntidad: 'pe1', razonSocial: 'Bizers S.R.L.', cuit: '',
      fecha: '2026-12-02', periodo: '2026-11', vencimiento: null,
      idCategoria: 'seg', naturaleza: 'abono', idVehiculo: '',
      valores: { neto: 468000, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 5, importe: 23400 }], total: 491400 },
      observaciones: '',
      ...cambios,
    };
  }

  /** Un comprobante guardado en la base falsa. */
  function sembrar(id: string, cambios: Partial<Omit<ComprobanteExterno, 'idComprobante'>> = {}): void {
    const { idComprobante, ...c } = TestBed.inject(ComprobanteExternoFactoryService)
      .crearComprobante(datos(), {
        entidad: { idProveedorExterno: 'pe1', nombreComercial: 'Destefano', activo: true },
        categoria: { idCategoria: 'seg', nombre: 'Seguros', activa: true },
        vehiculo: null,
      }, 'admin@x.com');
    base[id] = { ...c, ...cambios };
  }

  beforeEach(() => {
    listeners = [];
    activos = 0;
    uid = 'admin';
    base = {};
    commits = [];
    logs = [];
    errores = [];
    nombreEntidad = 'Destefano';
    nombreCategoria = 'Seguros';
    TestBed.configureTestingModule({
      providers: [
        ComprobanteExternoService,
        ComprobanteExternoFactoryService,
        {
          provide: DbFirestoreService,
          useValue: {
            observarPorRango: (_c: string, _campo: string, desde: string | number, hasta: string | number) =>
              new Observable<unknown[]>(sub => {
                listeners.push({ sub, desde, hasta });
                activos++;
                return () => { activos--; };
              }),
            generarId: () => 'nuevoId',
            commitBatch: async (escrituras: EscrituraBatch[]) => { commits.push(escrituras); },
            getByField: async (_c: string, campo: string, valor: string) => {
              expect(campo).toBe('entidad.id');
              return Object.entries(base).filter(([, c]) => c.entidad.id === valor).map(([id, data]) => ({ id, data }));
            },
            getById: async (_c: string, id: string) => base[id] ?? null,
            leerEnTransaccion: async (_tx: unknown, _c: string, id: string) => base[id] ?? null,
            commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
              const { escrituras, resultado } = await armar({});
              commits.push(escrituras);
              return resultado;
            },
          },
        },
        {
          provide: LogRegistroService,
          useValue: {
            agregarAlBatch: async (_e: EscrituraBatch[], accion: string, _c: string, id: string | number, msj: string, anterior?: unknown) => {
              logs.push({ accion, id, msj, anterior });
            },
            registrarError: async (accion: string) => { errores.push(accion); },
          },
        },
        {
          provide: ProveedorExternoService,
          useValue: {
            getProveedorExternoPorId: (id: string) =>
              id === 'pe1' ? { idProveedorExterno: 'pe1', nombreComercial: nombreEntidad, activo: true }
                : id === 'pe2' ? { idProveedorExterno: 'pe2', nombreComercial: 'Otro', activo: true } : undefined,
          },
        },
        {
          provide: CategoriaComprobanteService,
          useValue: { getCategoriaPorId: (id: string) => (id === 'seg' ? { idCategoria: 'seg', nombre: nombreCategoria, activa: true, orden: 0 } : undefined) },
        },
        {
          provide: ChoferService,
          useValue: { getVehiculoPorId: (id: string) => (id === 'v1' ? { id: 'v1', dominio: 'AB123CD' } : undefined) },
        },
        { provide: UsuarioSesionService, useValue: { getUsuarioActual: () => (uid ? { uid, email: `${uid}@x.com` } : null) } },
        { provide: SesionInvalidaService, useValue: { vigilar: <T>(): MonoTypeOperatorFunction<T> => src => src } },
      ],
    });
    servicio = TestBed.inject(ComprobanteExternoService);
    spyOn(console, 'error');
  });

  const docListener = (id: string) => ({ id, ...base[id] });

  describe('estado en memoria por rango de períodos', () => {

    it('consulta por periodo y aplica idComprobante = id del documento', () => {
      sembrar('c1');
      servicio.cargarPeriodos('2026-10', '2026-12');
      expect([listeners[0].desde, listeners[0].hasta]).toEqual(['2026-10', '2026-12']);
      listeners[0].sub.next([docListener('c1')]);
      expect(servicio.getComprobantesActuales().map(c => c.idComprobante)).toEqual(['c1']);
    });

    it('una carga nueva corta la anterior: un snapshot tardío no la pisa', () => {
      sembrar('c1');
      servicio.cargarPeriodos('2026-10', '2026-10');
      const anterior = listeners[0].sub;
      servicio.cargarPeriodos('2026-11', '2026-11');
      expect(activos).toBe(1);
      listeners[1].sub.next([]);
      anterior.next([docListener('c1')]);
      expect(servicio.getComprobantesActuales()).toEqual([]);
    });
  });

  describe('corte de sesión (bloque 2c)', () => {

    it('con el mismo usuario, una carga nueva no vacía antes del primer snapshot', () => {
      sembrar('c1');
      servicio.cargarPeriodos('2026-11', '2026-11');
      listeners[0].sub.next([docListener('c1')]);
      servicio.cargarPeriodos('2026-11', '2026-12');
      expect(servicio.getComprobantesActuales().length).toBe(1);
    });

    it('con otro usuario, vacía lo del anterior antes del primer snapshot nuevo y cierra su listener', () => {
      sembrar('c1');
      servicio.cargarPeriodos('2026-11', '2026-11');
      listeners[0].sub.next([docListener('c1')]);
      uid = 'demo';
      servicio.cargarPeriodos('2026-11', '2026-11');
      expect(servicio.getComprobantesActuales()).toEqual([]);
      expect(activos).toBe(1);
    });
  });

  describe('crear', () => {

    it('ALTA en el mismo batch, sin el id en el body, con usuario y snapshots', async () => {
      const id = await servicio.crear(datos({ idVehiculo: 'v1' }));
      expect(id).toBe('nuevoId');
      const e = commits[0][0];
      expect([e.coleccion, e.id, e.modo]).toEqual(['comprobantesExternos', 'nuevoId', 'crear']);
      expect(e.data.idComprobante).toBeUndefined();
      expect(e.data.usuario).toBe('admin@x.com');
      expect(e.data.entidad).toEqual({ id: 'pe1', nombreComercial: 'Destefano', razonSocial: 'Bizers S.R.L.', cuit: null });
      expect(e.data.categoria).toBe('Seguros');
      expect(e.data.vehiculo).toBe('AB123CD');
      expect(logs.map(l => l.accion)).toEqual(['ALTA']);
    });

    it('la misma factura dos veces: rechaza sin escribir y registra el error', async () => {
      sembrar('c1');
      await expectAsync(servicio.crear(datos())).toBeRejectedWithError(/Ya está cargado/);
      expect(commits.length).toBe(0);
      expect(errores).toEqual(['ALTA']);
    });

    it('el mismo número como nota de crédito sí se carga', async () => {
      sembrar('c1');
      await servicio.crear(datos({ tipoComprobante: 'notaCredito', sentido: 'ingreso' }));
      expect(commits.length).toBe(1);
    });

    it('el mismo número en otro punto de venta sí se carga; "3" y "00003" son el mismo punto de venta', async () => {
      sembrar('c1');
      await servicio.crear(datos({ puntoVenta: '00004' }));
      expect(commits.length).toBe(1);
      await expectAsync(servicio.crear(datos({ puntoVenta: '3' }))).toBeRejectedWithError(/Ya está cargado/);
      expect(commits.length).toBe(1);
    });

    it('un anulado con el mismo número no bloquea la recarga', async () => {
      sembrar('c1', { estado: 'anulado', anulacion: { motivo: 'mal cargado', usuario: 'u', fecha: 'f' } });
      await servicio.crear(datos());
      expect(commits.length).toBe(1);
    });
  });

  describe('editar (transaccional)', () => {

    it('escritura parcial: no toca estado, anulación ni usuario; EDITAR con el releído como anterior', async () => {
      sembrar('c1');
      await servicio.editar('c1', datos({ observaciones: 'prima de noviembre' }));
      const e = commits[0][0];
      expect(e.modo).toBe('actualizar');
      expect(e.data.observaciones).toBe('prima de noviembre');
      for (const campo of ['estado', 'anulacion', 'usuario', 'idComprobante', 'valoresFinancieros', 'estadoFinanciero']) {
        expect(campo in e.data).withContext(campo).toBeFalse();
      }
      expect(logs[0].accion).toBe('EDITAR');
      expect(logs[0].anterior).toBe(base['c1']);
    });

    it('sin importes aplicados, cambiar el total escribe los valores financieros nuevos', async () => {
      sembrar('c1');
      await servicio.editar('c1', datos({ valores: { neto: 100, impuestos: [], total: 100 } }));
      expect(commits[0][0].data.valoresFinancieros).toEqual({ total: 100, totalPagado: 0, totalAjustado: 0, saldo: 100 });
    });

    it('con un pago aplicado en la base (aunque la pantalla no lo sepa): no cambia los importes', async () => {
      sembrar('c1', { valoresFinancieros: { total: 491400, totalPagado: 100000, totalAjustado: 0, saldo: 391400 }, estadoFinanciero: 'parcial' });
      await expectAsync(servicio.editar('c1', datos({ valores: { neto: 100, impuestos: [], total: 100 } })))
        .toBeRejectedWithError(/no se pueden cambiar sus importes/);
      expect(commits.length).toBe(0);
      expect(errores).toEqual(['EDITAR']);
    });

    it('cambiarle el número a uno que ya tiene otro comprobante vigente: rechaza', async () => {
      sembrar('c1');
      sembrar('c2', { numero: '00000999' });
      await expectAsync(servicio.editar('c2', datos())).toBeRejectedWithError(/Ya está cargado/);
      expect(commits.length).toBe(0);
    });

    it('con un pago aplicado en la base: no cambia la entidad ni el sentido', async () => {
      sembrar('c1', { valoresFinancieros: { total: 491400, totalPagado: 100000, totalAjustado: 0, saldo: 391400 }, estadoFinanciero: 'parcial' });
      await expectAsync(servicio.editar('c1', datos({ idEntidad: 'pe2' })))
        .toBeRejectedWithError(/no se puede cambiar el proveedor externo/);
      await expectAsync(servicio.editar('c1', datos({ sentido: 'ingreso' })))
        .toBeRejectedWithError(/no se puede cambiar el sentido/);
      expect(commits.length).toBe(0);
      expect(errores).toEqual(['EDITAR', 'EDITAR']);
    });

    it('los snapshots no se refrescan: la entidad y la categoría se renombraron después del alta', async () => {
      sembrar('c1');
      nombreEntidad = 'Destefano Seguros';
      nombreCategoria = 'Seguros generales';
      await servicio.editar('c1', datos({ observaciones: 'prima de noviembre' }));
      const e = commits[0][0];
      expect(e.data.entidad.nombreComercial).toBe('Destefano');
      expect(e.data.categoria).toBe('Seguros');
    });

    it('editar sin cambiarle la identidad no choca consigo mismo', async () => {
      sembrar('c1');
      await servicio.editar('c1', datos({ observaciones: 'x' }));
      expect(commits.length).toBe(1);
    });
  });

  describe('anular (transaccional)', () => {

    it('marca anulado con quién, cuándo y por qué, conserva el número; ANULAR con el releído', async () => {
      sembrar('c1');
      await servicio.anular('c1', '  cargado dos veces  ');
      const e = commits[0][0];
      expect(e.modo).toBe('actualizar');
      expect(Object.keys(e.data).sort()).toEqual(['anulacion', 'estado']);
      expect(e.data.estado).toBe('anulado');
      expect(e.data.anulacion.motivo).toBe('cargado dos veces');
      expect(e.data.anulacion.usuario).toBe('admin@x.com');
      expect(logs[0].accion).toBe('ANULAR');
      expect(logs[0].anterior).toBe(base['c1']);
    });

    it('con importes aplicados en la base: rechaza', async () => {
      sembrar('c1', { valoresFinancieros: { total: 491400, totalPagado: 0, totalAjustado: 400, saldo: 491000 } });
      await expectAsync(servicio.anular('c1', 'x')).toBeRejectedWithError(/pagos o ajustes/);
      expect(commits.length).toBe(0);
      expect(errores).toEqual(['ANULAR']);
    });

    it('sin motivo: rechaza antes de leer', async () => {
      sembrar('c1');
      await expectAsync(servicio.anular('c1', '  ')).toBeRejectedWithError(/motivo/);
      expect(commits.length).toBe(0);
    });
  });
});
