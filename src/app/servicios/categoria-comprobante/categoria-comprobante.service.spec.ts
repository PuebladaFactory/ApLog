import { TestBed } from '@angular/core/testing';
import { MonoTypeOperatorFunction, Observable, Subscriber } from 'rxjs';
import { CategoriaComprobanteService } from './categoria-comprobante.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';

describe('CategoriaComprobanteService', () => {
  let listeners: Subscriber<unknown[]>[];
  let activos: number;
  let uid: string | null;
  let commits: EscrituraBatch[][];
  let logs: { accion: string; id: string | number; anterior: unknown }[];
  let errores: string[];
  let fallarCommit: boolean;
  let servicio: CategoriaComprobanteService;

  const cambio = (type: string, id: string, nombre: string, activa: boolean, orden: number) =>
    ({ id, type, nombre, activa, orden });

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
        CategoriaComprobanteService,
        {
          provide: DbFirestoreService,
          useValue: {
            getAllStateChanges: () => new Observable<unknown[]>(sub => {
              listeners.push(sub);
              activos++;
              return () => { activos--; };
            }),
            generarId: () => 'nuevaId',
            commitBatch: async (escrituras: EscrituraBatch[]) => {
              if (fallarCommit) throw new Error('sin red');
              commits.push(escrituras);
            },
          },
        },
        {
          provide: LogRegistroService,
          useValue: {
            agregarAlBatch: async (_e: EscrituraBatch[], accion: string, _c: string, id: string | number, _m: string, anterior?: unknown) => {
              logs.push({ accion, id, anterior });
            },
            registrarError: async (accion: string) => { errores.push(accion); },
          },
        },
        { provide: UsuarioSesionService, useValue: { getUsuarioActual: () => (uid ? { uid } : null) } },
        { provide: SesionInvalidaService, useValue: { vigilar: <T>(): MonoTypeOperatorFunction<T> => src => src } },
      ],
    });
    servicio = TestBed.inject(CategoriaComprobanteService);
    spyOn(console, 'error');   // el callback de error propio del servicio
  });

  /** Catálogo cargado: Seguros (orden 1), Combustible (orden 0), Alquiler inactiva (orden 2). */
  function cargar(): void {
    servicio.init();
    listeners[0].next([
      cambio('added', 'seg', 'Seguros', true, 1),
      cambio('added', 'com', 'Combustible', true, 0),
      cambio('added', 'alq', 'Alquiler', false, 2),
    ]);
  }

  describe('estado en memoria', () => {

    it('aplica added, modified y removed, con idCategoria = id del documento', () => {
      cargar();
      expect(servicio.getCategoriasActuales().map(c => c.idCategoria)).toEqual(['seg', 'com', 'alq']);
      listeners[0].next([cambio('modified', 'seg', 'Seguros y pólizas', true, 1), cambio('removed', 'alq', 'Alquiler', false, 2)]);
      expect(servicio.getCategoriasActuales().map(c => c.nombre)).toEqual(['Seguros y pólizas', 'Combustible']);
      expect(servicio.getCategoriaPorId('seg')?.nombre).toBe('Seguros y pólizas');
      expect(servicio.getCategoriaPorId('alq')).toBeUndefined();
    });

    it('un added repetido no duplica', () => {
      cargar();
      listeners[0].next([cambio('added', 'seg', 'Seguros', true, 1)]);
      expect(servicio.getCategoriasActuales().length).toBe(3);
    });

    it('getCategoriasActivas: sólo las activas, ordenadas por orden', () => {
      cargar();
      expect(servicio.getCategoriasActivas().map(c => c.idCategoria)).toEqual(['com', 'seg']);
    });
  });

  describe('corte de sesión (bloque 2c)', () => {

    it('con el mismo usuario, varios init() no abren listeners nuevos ni vacían', () => {
      cargar();
      servicio.init();
      servicio.init();
      expect(listeners.length).toBe(1);
      expect(servicio.getCategoriasActuales().length).toBe(3);
    });

    it('con otro usuario, cierra el listener anterior', () => {
      cargar();
      uid = 'demo';
      servicio.init();
      expect(listeners.length).toBe(2);
      expect(activos).toBe(1);
    });

    it('con otro usuario, vacía el catálogo del anterior antes del primer snapshot nuevo', () => {
      cargar();
      uid = 'demo';
      servicio.init();
      expect(servicio.getCategoriasActuales()).toEqual([]);
    });

    it('un snapshot tardío del listener anterior no vuelve a llenar el catálogo', () => {
      cargar();
      const anterior = listeners[0];
      uid = 'demo';
      servicio.init();
      anterior.next([cambio('added', 'vieja', 'Del usuario anterior', true, 9)]);
      expect(servicio.getCategoriaPorId('vieja')).toBeUndefined();
    });

    it('si el listener murió, el próximo init() vuelve a suscribir aunque sea el mismo usuario', () => {
      servicio.init();
      listeners[0].error({ name: 'FirebaseError', code: 'permission-denied' });
      servicio.init();
      expect(listeners.length).toBe(2);
      expect(activos).toBe(1);
    });
  });

  describe('escrituras con log en el mismo batch', () => {

    it('alta: al final del orden, activa, ALTA', async () => {
      cargar();
      const id = await servicio.crearCategoria('Honorarios');
      expect(id).toBe('nuevaId');
      expect(commits.length).toBe(1);
      expect(commits[0][0]).toEqual({
        coleccion: 'categoriasComprobante', id: 'nuevaId', modo: 'crear',
        data: { nombre: 'Honorarios', activa: true, orden: 3 },
      });
      expect(logs[0].accion).toBe('ALTA');
    });

    it('alta con el catálogo vacío: orden 0', async () => {
      servicio.init();
      listeners[0].next([]);
      await servicio.crearCategoria('Combustible');
      expect(commits[0][0].data).toEqual({ nombre: 'Combustible', activa: true, orden: 0 });
    });

    it('renombrar y reordenar: EDITAR parcial, con el estado en memoria como anterior', async () => {
      cargar();
      await servicio.editarNombreCategoria('seg', 'Seguros y pólizas');
      await servicio.actualizarOrden('seg', 5);
      expect(commits.map(c => [c[0].modo, c[0].data])).toEqual([
        ['actualizar', { nombre: 'Seguros y pólizas' }],
        ['actualizar', { orden: 5 }],
      ]);
      expect(logs.map(l => l.accion)).toEqual(['EDITAR', 'EDITAR']);
      expect(logs[0].anterior).toEqual(jasmine.objectContaining({ idCategoria: 'seg', nombre: 'Seguros' }));
    });

    it('baja lógica: activa false con BAJA; no borra el documento', async () => {
      cargar();
      await servicio.desactivarCategoria('seg');
      expect(commits[0][0]).toEqual({ coleccion: 'categoriasComprobante', id: 'seg', modo: 'actualizar', data: { activa: false } });
      expect(logs[0].accion).toBe('BAJA');
    });

    it('reactivar: activa true con RESTAURAR', async () => {
      cargar();
      await servicio.reactivarCategoria('alq');
      expect(commits[0][0].data).toEqual({ activa: true });
      expect(logs[0].accion).toBe('RESTAURAR');
    });

    it('desactivar una inactiva o reactivar una activa se rechaza sin escribir', async () => {
      cargar();
      await expectAsync(servicio.desactivarCategoria('alq')).toBeRejected();
      await expectAsync(servicio.reactivarCategoria('seg')).toBeRejected();
      expect(commits.length).toBe(0);
    });

    it('una categoría que no existe se rechaza sin escribir', async () => {
      cargar();
      await expectAsync(servicio.editarNombreCategoria('nada', 'X')).toBeRejected();
      expect(commits.length).toBe(0);
    });

    it('si el commit falla, registra el error con la misma acción y relanza', async () => {
      cargar();
      fallarCommit = true;
      await expectAsync(servicio.desactivarCategoria('seg')).toBeRejectedWithError('sin red');
      expect(errores).toEqual(['BAJA']);
    });
  });
});
