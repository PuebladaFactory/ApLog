import { TestBed } from '@angular/core/testing';
import { MonoTypeOperatorFunction, Observable, Subscriber } from 'rxjs';
import { ProveedorExternoService } from './proveedor-externo.service';
import { ProveedorExternoFactoryService, ProveedorExternoFormData } from './proveedor-externo-factory.service';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';

describe('ProveedorExternoService', () => {
  let listeners: Subscriber<unknown[]>[];
  let activos: number;
  let uid: string | null;
  let commits: EscrituraBatch[][];
  let logs: { accion: string; id: string | number; msj: string; anterior: unknown }[];
  let errores: string[];
  let fallarCommit: boolean;
  let servicio: ProveedorExternoService;

  const categorias: Record<string, { idCategoria: string; nombre: string; activa: boolean; orden: number }> = {
    seg: { idCategoria: 'seg', nombre: 'Seguros', activa: true, orden: 0 },
    com: { idCategoria: 'com', nombre: 'Combustible', activa: true, orden: 1 },
  };

  /** Documento como lo trae el listener (con id y type). */
  const doc = (type: string, id: string, cuit: number | null, activo = true) => ({
    id, type, nombreComercial: `Prov ${id}`, razonSocial: `Razón ${id}`, cuit,
    condicionIva: 'responsable_inscripto', idCategoria: 'seg', categoria: 'Seguros', periodicidad: 'mensual',
    direccion: null, telefono: '', email: '', contacto: '', observaciones: '', activo,
  });

  function datos(cambios: Partial<ProveedorExternoFormData> = {}): ProveedorExternoFormData {
    return {
      nombreComercial: 'Destefano', razonSocial: 'Bizers S.R.L.', cuit: '30-71234567-1',
      condicionIva: 'responsable_inscripto', idCategoria: 'seg', periodicidad: 'mensual',
      direccion: { provincia: '', municipio: '', localidad: '', domicilio: '' },
      telefono: '', email: '', contacto: '', observaciones: '',
      ...cambios,
    };
  }

  beforeEach(() => {
    listeners = [];
    activos = 0;
    uid = 'admin';
    commits = [];
    logs = [];
    errores = [];
    fallarCommit = false;
    TestBed.configureTestingModule({
      providers: [
        ProveedorExternoService,
        ProveedorExternoFactoryService,
        {
          provide: DbFirestoreService,
          useValue: {
            getAllStateChanges: () => new Observable<unknown[]>(sub => {
              listeners.push(sub);
              activos++;
              return () => { activos--; };
            }),
            generarId: () => 'nuevoId',
            commitBatch: async (escrituras: EscrituraBatch[]) => {
              if (fallarCommit) throw new Error('sin red');
              commits.push(escrituras);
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
        { provide: CategoriaComprobanteService, useValue: { getCategoriaPorId: (id: string) => categorias[id] } },
        { provide: UsuarioSesionService, useValue: { getUsuarioActual: () => (uid ? { uid } : null) } },
        { provide: SesionInvalidaService, useValue: { vigilar: <T>(): MonoTypeOperatorFunction<T> => src => src } },
      ],
    });
    servicio = TestBed.inject(ProveedorExternoService);
    spyOn(console, 'error');   // el callback de error propio del servicio
  });

  /** Dos activos (p1, p2) y uno inactivo (p3). */
  function cargar(): void {
    servicio.init();
    listeners[0].next([doc('added', 'p1', 30712345671), doc('added', 'p2', 20123456786), doc('added', 'p3', 27000000006, false)]);
  }

  describe('estado en memoria', () => {

    it('aplica added, modified y removed, con idProveedorExterno = id del documento', () => {
      cargar();
      listeners[0].next([{ ...doc('modified', 'p1', 30712345671), nombreComercial: 'Nuevo' }, doc('removed', 'p3', 27000000006, false)]);
      expect(servicio.getProveedoresExternosActuales().map(p => p.idProveedorExterno)).toEqual(['p1', 'p2']);
      expect(servicio.getProveedorExternoPorId('p1')?.nombreComercial).toBe('Nuevo');
    });

    it('verificarCuitDuplicado mira activos e inactivos y puede excluir uno', () => {
      cargar();
      expect(servicio.verificarCuitDuplicado(27000000006)?.idProveedorExterno).toBe('p3');
      expect(servicio.verificarCuitDuplicado(30712345671, 'p1')).toBeNull();
    });
  });

  describe('CUIT opcional y dirección', () => {

    it('un proveedor sin CUIT se crea bien y no choca con otro sin CUIT', async () => {
      servicio.init();
      listeners[0].next([doc('added', 'sinCuit', null)]);
      await servicio.altaProveedorExterno(datos({ cuit: '' }));
      expect(commits.length).toBe(1);
      expect(commits[0][0].data.cuit).toBeNull();
      expect(servicio.verificarCuitDuplicado(null)).toBeNull();
    });

    it('un CUIT presente sigue siendo único', async () => {
      cargar();
      await expectAsync(servicio.altaProveedorExterno(datos({ cuit: '20-12345678-6' }))).toBeRejectedWithError(/CUIT/);
      expect(commits.length).toBe(0);
    });

    it('una dirección nula y una parcial se guardan y se leen', async () => {
      servicio.init();
      const parcial = { provincia: 'Córdoba', municipio: '', localidad: '', domicilio: '' };
      listeners[0].next([doc('added', 'nula', null), { ...doc('added', 'parcial', null), direccion: parcial }]);
      expect(servicio.getProveedorExternoPorId('nula')?.direccion).toBeNull();
      expect(servicio.getProveedorExternoPorId('parcial')?.direccion).toEqual(parcial);

      await servicio.editarProveedorExterno('nula', datos({ cuit: '', direccion: parcial }));
      expect(commits[0][0].data.direccion).toEqual(parcial);
      await servicio.editarProveedorExterno('parcial', datos({ cuit: '' }));
      expect(commits[1][0].data.direccion).toBeNull();
    });
  });

  describe('corte de sesión (bloque 2c)', () => {

    it('con el mismo usuario, varios init() no abren listeners nuevos ni vacían', () => {
      cargar();
      servicio.init();
      servicio.init();
      expect(listeners.length).toBe(1);
      expect(servicio.getProveedoresExternosActuales().length).toBe(3);
    });

    it('con otro usuario, cierra el listener anterior', () => {
      cargar();
      uid = 'demo';
      servicio.init();
      expect(listeners.length).toBe(2);
      expect(activos).toBe(1);
    });

    it('con otro usuario, vacía lo del anterior antes del primer snapshot nuevo', () => {
      cargar();
      uid = 'demo';
      servicio.init();
      expect(servicio.getProveedoresExternosActuales()).toEqual([]);
    });

    it('un snapshot tardío del listener anterior no vuelve a llenar la lista', () => {
      cargar();
      const anterior = listeners[0];
      uid = 'demo';
      servicio.init();
      anterior.next([doc('added', 'viejo', 30712345671)]);
      expect(servicio.getProveedorExternoPorId('viejo')).toBeUndefined();
    });

    it('si el listener murió, el próximo init() vuelve a suscribir aunque sea el mismo usuario', () => {
      servicio.init();
      listeners[0].error({ name: 'FirebaseError', code: 'permission-denied' });
      servicio.init();
      expect(listeners.length).toBe(2);
      expect(activos).toBe(1);
    });
  });

  describe('gestos, cada uno con su log en el mismo batch', () => {

    it('alta: ALTA, crea sin el id en el body, con la categoría congelada y activo', async () => {
      servicio.init();
      listeners[0].next([]);
      const id = await servicio.altaProveedorExterno(datos({ idCategoria: 'com' }));
      expect(id).toBe('nuevoId');
      const e = commits[0][0];
      expect([e.coleccion, e.id, e.modo]).toEqual(['proveedoresExternos', 'nuevoId', 'crear']);
      expect(e.data.idProveedorExterno).toBeUndefined();
      expect(e.data.idCategoria).toBe('com');
      expect(e.data.categoria).toBe('Combustible');
      expect(e.data.activo).toBeTrue();
      expect(logs[0].accion).toBe('ALTA');
    });

    it('alta con un CUIT que ya tiene otro proveedor externo (aunque inactivo): rechaza sin escribir', async () => {
      cargar();
      await expectAsync(servicio.altaProveedorExterno(datos({ cuit: '27-00000000-6' }))).toBeRejectedWithError(/inactivo/);
      expect(commits.length).toBe(0);
    });

    it('edición: EDITAR parcial sin `activo`, contra el estado en memoria', async () => {
      cargar();
      await servicio.editarProveedorExterno('p1', datos({ cuit: '30-71234567-1', nombreComercial: 'Destefano' }));
      const e = commits[0][0];
      expect([e.id, e.modo]).toEqual(['p1', 'actualizar']);
      expect('activo' in e.data).toBeFalse();
      expect('idProveedorExterno' in e.data).toBeFalse();
      expect(e.data.nombreComercial).toBe('Destefano');
      expect(logs[0].accion).toBe('EDITAR');
      expect(logs[0].anterior).toEqual(jasmine.objectContaining({ nombreComercial: 'Prov p1' }));
      expect(logs[0].anterior).not.toEqual(jasmine.objectContaining({ id: 'p1' }));
    });

    it('edición con el CUIT de otro: rechaza sin escribir', async () => {
      cargar();
      await expectAsync(servicio.editarProveedorExterno('p1', datos({ cuit: '20-12345678-6' }))).toBeRejected();
      expect(commits.length).toBe(0);
    });

    it('desactivar: BAJA, sólo activo false, con el motivo en el log', async () => {
      cargar();
      await servicio.desactivar('p1', '  ya no trabajamos con ellos ');
      expect(commits[0][0]).toEqual({ coleccion: 'proveedoresExternos', id: 'p1', modo: 'actualizar', data: { activo: false } });
      expect(logs[0].accion).toBe('BAJA');
      expect(logs[0].msj).toContain('Motivo: ya no trabajamos con ellos');
    });

    it('desactivar sin motivo, o uno ya inactivo: rechaza sin escribir', async () => {
      cargar();
      await expectAsync(servicio.desactivar('p1', '  ')).toBeRejectedWithError(/motivo/);
      await expectAsync(servicio.desactivar('p3', 'x')).toBeRejectedWithError(/inactivo/);
      expect(commits.length).toBe(0);
    });

    it('reactivar: RESTAURAR, sólo activo true; uno activo se rechaza', async () => {
      cargar();
      await servicio.reactivar('p3');
      expect(commits[0][0].data).toEqual({ activo: true });
      expect(logs[0].accion).toBe('RESTAURAR');
      await expectAsync(servicio.reactivar('p1')).toBeRejectedWithError(/activo/);
      expect(commits.length).toBe(1);
    });

    it('si el commit falla, registra el error con la misma acción y relanza', async () => {
      cargar();
      fallarCommit = true;
      await expectAsync(servicio.reactivar('p3')).toBeRejectedWithError('sin red');
      expect(errores).toEqual(['RESTAURAR']);
    });
  });
});
