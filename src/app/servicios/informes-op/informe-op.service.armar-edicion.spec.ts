import { TestBed } from '@angular/core/testing';
import { Firestore, increment } from '@angular/fire/firestore';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { RegistroLog } from 'src/app/interfaces/registro-log';
import { ResultadoContraparteEdicion, ResultadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';
import { InformeOpService } from './informe-op.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { CAMPOS_DE_LA_EDICION_DE_INFORME_OP } from 'src/app/shared/utils/cierre-op.util';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';

/**
 * InformeOpService.armarEscriturasEdicion y editar (frente vigencia de tarifas,
 * bloque 2 (a), (b), (d) y (f)). Corre el armado real con LogRegistroService
 * real: sólo se simulan Firestore, la sesión (un usuario no dev, para que el
 * log se escriba) y DbFirestoreService (generarId; getById, que se cuenta: es
 * la lectura del diff; y una transacción en memoria para editar).
 *
 * "Los mismos logs de hoy" (porPieza): antes de este bloque el armado dejaba
 * un EDITAR de 'operaciones', uno del InformeOp editado y uno de la contraparte
 * si había contraparte, los tres con `msj` y con el diff leído por getById.
 */

const VALORES = {
  cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000, adExtraValor: 0 },
  chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800, adExtraValor: 0 },
};

function operacion(km: number): ConId<Operacion> {
  return {
    ...op({
      km,
      valoresNuevos: structuredClone(VALORES),
      informeOpCliente: 'infCl', informeOpChofer: 'infCh',
      estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } },
    }),
    id: 'op1',
  } as ConId<Operacion>;
}

function informe(id: string, tipo: 'cliente' | 'chofer', total: number): ConId<InformeOpNuevo> {
  return {
    id, idInfOp: id, idOperacion: 'op1', tipo, entidad: {} as any, fecha: '2026-11-10',
    valores: { tarifaBase: total, acompaniante: 0, kmMonto: 0, total },
    datosOperacion: {} as any, estado: 'activo', bloqueadoPorContraparte: false,
    contraParte: { idInfOp: id === 'infCl' ? 'infCh' : 'infCl', monto: 0, entidad: {} as any },
    idInfLiq: null, observacionInforme: '',
  } as ConId<InformeOpNuevo>;
}

function resultado(contraparte: ResultadoContraparteEdicion | null): ResultadoEdicionInformeOp {
  return { operacionVieja: operacion(50), operacion: operacion(60), informeEditado: informe('infCl', 'cliente', 1000), contraparte };
}

/** Contraparte en 'proforma'/'liquidado': sólo su monto, que pasa de 800 a 850. */
const SOLO_MONTO: ResultadoContraparteEdicion = {
  idInfOp: 'infCh', sync: 'soloMonto', informe: { contraParte: { monto: 850 } }, idInfLiq: 'liqCh', montoPrevio: 800,
};

describe('InformeOpService.armarEscriturasEdicion (bloque 2 (d) y (f))', () => {
  let servicio: InformeOpService;
  let getById: jasmine.Spy;
  /** Documentos de la "base" que lee la transacción de editar, por 'coleccion/id'. */
  let docs: Record<string, any>;
  /** Lo que commiteó la última transacción. */
  let commiteado: EscrituraBatch[] | null;

  beforeEach(() => {
    let n = 0;
    docs = {};
    commiteado = null;
    getById = jasmine.createSpy('getById').and.callFake(async (col: string, id: string) => ({ marca: `${col}/${id}` }));
    const commitEnTransaccion = async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
      const r = await armar({});
      commiteado = r.escrituras;
      return r.resultado;
    };
    const leerEnTransaccion = async (_tx: unknown, col: string, id: string) =>
      docs[`${col}/${id}`] ? structuredClone(docs[`${col}/${id}`]) : null;
    TestBed.configureTestingModule({
      providers: [
        { provide: Firestore, useValue: {} },
        { provide: UsuarioSesionService, useValue: { esRol: () => false, getUsuarioActual: () => ({ uid: 'u1', email: 'u@demo' }) } },
        { provide: DbFirestoreService, useValue: { getById, generarId: () => `log${++n}`, commitEnTransaccion, leerEnTransaccion } },
        { provide: ProveedorService, useValue: {} },
      ],
    });
    servicio = TestBed.inject(InformeOpService);
    spyOn(TestBed.inject(LogRegistroService), 'registrarError').and.resolveTo();
  });

  const logs = (es: EscrituraBatch[]) => es.filter(e => e.coleccion === 'registroLog').map(e => e.data as RegistroLog);
  const hacia = (es: EscrituraBatch[], coleccion: string) => es.filter(e => e.coleccion === coleccion);

  describe("'porPieza' (el gesto manual)", () => {
    it('contraparte completa: los tres EDITAR de hoy, con el diff leído; sin InformeLiq', async () => {
      const contra: ResultadoContraparteEdicion = {
        idInfOp: 'infCh', sync: 'completo', informe: informe('infCh', 'chofer', 800), idInfLiq: null, montoPrevio: 1000,
      };
      const es = await servicio.armarEscriturasEdicion(resultado(contra), 'msj');
      expect(logs(es).map(l => [l.action, l.coleccion, l.idObjet, l.details])).toEqual([
        ['EDITAR', 'operaciones', 'op1', 'msj'],
        ['EDITAR', 'informesOp', 'infCl', 'msj'],
        ['EDITAR', 'informesOp', 'infCh', 'msj'],
      ]);
      expect(getById.calls.allArgs()).toEqual([['operaciones', 'op1'], ['informesOp', 'infCl'], ['informesOp', 'infCh']]);
      expect(hacia(es, 'informesLiq')).toEqual([]);
    });

    it('contraparte en un InformeLiq con delta: increment del totalContraParte y un EDITAR sin diff ni lectura', async () => {
      const es = await servicio.armarEscriturasEdicion(resultado(SOLO_MONTO), 'msj');
      const [liq] = hacia(es, 'informesLiq');
      expect(liq.id).toBe('liqCh');
      expect(liq.modo).toBe('actualizar');
      expect(Object.keys(liq.data)).toEqual(['valores.totalContraParte']);
      // Δ = monto nuevo de la contraparte (850) − montoPrevio (800) = 50.
      expect((liq.data['valores.totalContraParte'] as any).isEqual(increment(50))).toBeTrue();
      // La contraparte sigue recibiendo sólo su monto, como hoy.
      expect(hacia(es, 'informesOp').find(e => e.id === 'infCh')!.data).toEqual({ 'contraParte.monto': 850 });

      const entradas = logs(es);
      expect(entradas.map(l => [l.coleccion, l.idObjet])).toEqual([
        ['operaciones', 'op1'], ['informesOp', 'infCl'], ['informesOp', 'infCh'], ['informesLiq', 'liqCh'],
      ]);
      const delLiq = entradas[3];
      expect(delLiq.details).toBe('Actualización de total contraparte por edición del informe infCl (Δ +$ 50.00)');
      expect(delLiq.cambios).toBeUndefined();
      // Las tres lecturas de hoy; ninguna del InformeLiq.
      expect(getById.calls.allArgs().map(a => a[0])).toEqual(['operaciones', 'informesOp', 'informesOp']);
    });

    it('delta negativo: el texto lleva el signo', async () => {
      const contra = { ...SOLO_MONTO, informe: { contraParte: { monto: 700 } } };
      const es = await servicio.armarEscriturasEdicion(resultado(contra), 'msj');
      expect((hacia(es, 'informesLiq')[0].data['valores.totalContraParte'] as any).isEqual(increment(-100))).toBeTrue();
      expect(logs(es)[3].details).toContain('(Δ -$ 100.00)');
    });

    it('sin delta (el monto no cambió): ni escritura ni EDITAR del InformeLiq', async () => {
      const contra = { ...SOLO_MONTO, informe: { contraParte: { monto: 800 } } };
      const es = await servicio.armarEscriturasEdicion(resultado(contra), 'msj');
      expect(hacia(es, 'informesLiq')).toEqual([]);
      expect(logs(es).length).toBe(3);
    });

    it('soloMonto sin InformeLiq conocido: ni escritura ni EDITAR del InformeLiq', async () => {
      const es = await servicio.armarEscriturasEdicion(resultado({ ...SOLO_MONTO, idInfLiq: null }), 'msj');
      expect(hacia(es, 'informesLiq')).toEqual([]);
      expect(logs(es).length).toBe(3);
    });

    it('contraparte anulada (null): los dos EDITAR de hoy', async () => {
      const es = await servicio.armarEscriturasEdicion(resultado(null), 'msj');
      expect(logs(es).map(l => [l.coleccion, l.idObjet])).toEqual([['operaciones', 'op1'], ['informesOp', 'infCl']]);
      expect(hacia(es, 'informesLiq')).toEqual([]);
    });
  });

  describe('escritura parcial de la operación (bloque 2 (a))', () => {
    it('escribe sólo los campos propios del gesto; un campo ajeno de la copia no se escribe', async () => {
      const r = resultado(null);
      r.operacion.documentacion = [{ ajeno: true } as any];
      r.operacion.listaParaCerrar = { usuario: 'x', instante: 'y' } as any;
      const es = await servicio.armarEscriturasEdicion(r, 'msj');
      const [escOp] = hacia(es, 'operaciones');
      expect(escOp.modo).toBe('actualizar');
      expect(Object.keys(escOp.data).every(k => (CAMPOS_DE_LA_EDICION_DE_INFORME_OP as readonly string[]).includes(k))).toBeTrue();
      expect(escOp.data['km']).toBe(60);
      expect(escOp.data['valoresNuevos']).toEqual(VALORES);
      for (const ajeno of ['documentacion', 'listaParaCerrar', 'estado', 'informeOpCliente', 'resumenProcesado', 'fecha']) {
        expect(ajeno in escOp.data).withContext(ajeno).toBeFalse();
      }
    });

    it('un campo propio ausente en la copia no va (Firestore rechaza undefined)', async () => {
      const r = resultado(null);
      delete (r.operacion as any).tarifaBaseManualChofer;
      const es = await servicio.armarEscriturasEdicion(r, 'msj');
      expect('tarifaBaseManualChofer' in hacia(es, 'operaciones')[0].data).toBeFalse();
    });
  });

  describe('conContraparteReleida (el montoPrevio de editarInformeOp y de editar)', () => {
    it('con el monto espejo cambiado entre la apertura y el guardado, el delta es exacto', async () => {
      // El editor abrió con montoPrevio 800; al guardar, la contraparte tiene 820
      // (otra edición en el medio). El monto nuevo es 850 → Δ exacto = 30, no 50.
      const releida = {
        ...informe('infCh', 'chofer', 800), estado: 'proforma', idInfLiq: 'liqCh',
        contraParte: { idInfOp: 'infCl', monto: 820, entidad: {} },
      } as any;
      const ajustado = servicio.conContraparteReleida(resultado(SOLO_MONTO), releida);
      expect(ajustado.contraparte!.montoPrevio).toBe(820);
      const es = await servicio.armarEscriturasEdicion(ajustado, 'msj');
      expect((hacia(es, 'informesLiq')[0].data['valores.totalContraParte'] as any).isEqual(increment(30))).toBeTrue();
    });

    it('si la contraparte releída ya no está en un InformeLiq (o no existe), no hay delta', async () => {
      const suelta = { ...informe('infCh', 'chofer', 800), idInfLiq: null } as any;
      const conSuelta = servicio.conContraparteReleida(resultado(SOLO_MONTO), suelta);
      const sinLectura = servicio.conContraparteReleida(resultado(SOLO_MONTO), null);
      expect(hacia(await servicio.armarEscriturasEdicion(conSuelta, 'msj'), 'informesLiq')).toEqual([]);
      expect(hacia(await servicio.armarEscriturasEdicion(sinLectura, 'msj'), 'informesLiq')).toEqual([]);
    });
  });

  describe('editar: transacción con relectura y guardas (bloque 2 (a) y (b))', () => {
    /** La base tal como la dejó el cierre: la operación vieja (con la marca,
     *  que este gesto no toca) y el par activo. */
    function sembrar(cambios: { op?: Partial<Operacion>; infCl?: Partial<InformeOpNuevo>; infCh?: Partial<InformeOpNuevo> } = {}): void {
      const { idOperacion, id, ...op } = operacion(50) as any;
      docs['operaciones/op1'] = { ...op, listaParaCerrar: { usuario: 'u', instante: 'i' }, ...cambios.op };
      const { id: a, idInfOp: b, ...cl } = informe('infCl', 'cliente', 1000) as any;
      const { id: c, idInfOp: d, ...ch } = informe('infCh', 'chofer', 800) as any;
      docs['informesOp/infCl'] = { ...cl, ...cambios.infCl };
      docs['informesOp/infCh'] = { ...ch, ...cambios.infCh };
    }
    const COMPLETO: ResultadoContraparteEdicion = {
      idInfOp: 'infCh', sync: 'completo', informe: informe('infCh', 'chofer', 800), idInfLiq: null, montoPrevio: 1000,
    };

    it('sin cambios en el medio: escribe parcial, no lee fuera de la transacción y los EDITAR salen de lo releído', async () => {
      sembrar();
      const r = await servicio.editar(resultado(COMPLETO), 'msj');
      expect(r.exito).toBeTrue();
      expect(getById).not.toHaveBeenCalled();
      const escOp = hacia(commiteado!, 'operaciones')[0];
      expect(escOp.modo).toBe('actualizar');
      expect('listaParaCerrar' in escOp.data).toBeFalse();
      const logOp = logs(commiteado!).find(l => l.coleccion === 'operaciones')!;
      expect(logOp.cambios).toEqual([jasmine.objectContaining({ campo: 'km', anterior: 50, nuevo: 60 })]);
    });

    it('edición concurrente de la operación: rechaza con "cambió desde que la abriste", sin punto doble', async () => {
      sembrar({ op: { km: 55 } });
      const r = await servicio.editar(resultado(COMPLETO), 'msj');
      expect(r.exito).toBeFalse();
      expect(r.mensaje).toBe('Error al guardar la edición: La operación 101 cambió desde que la abriste (km). Volvé a abrirla para ver los cambios.');
      expect(commiteado).toBeNull();
    });

    it('la operación ya no está cerrada: rechaza', async () => {
      sembrar({ op: { estado: { ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } } } });
      const r = await servicio.editar(resultado(COMPLETO), 'msj');
      expect(r.mensaje).toContain("ya no está cerrada (ahora 'liquidada')");
    });

    it('el InformeOp editado ya no está libre: rechaza (estado o bloqueo)', async () => {
      sembrar({ infCl: { estado: 'proforma', idInfLiq: 'liqCl' } });
      expect((await servicio.editar(resultado(COMPLETO), 'msj')).mensaje).toContain("ahora está 'proforma'");
      sembrar({ infCl: { bloqueadoPorContraparte: true } });
      expect((await servicio.editar(resultado(COMPLETO), 'msj')).mensaje).toContain('quedó bloqueado por la proforma de su contraparte');
    });

    it('la contraparte pasó a un borrador con el editor abierto: rechaza en vez de escribirla completa', async () => {
      sembrar({ infCh: { estado: 'proforma', idInfLiq: 'liqCh' } });
      const r = await servicio.editar(resultado(COMPLETO), 'msj');
      expect(r.mensaje).toBe(
        'Error al guardar la edición: La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'activo', ahora 'proforma'). Volvé a abrirlo para ver los cambios.",
      );
      expect(commiteado).toBeNull();
    });

    it('(c) una excepción de un factory del armado vuelve como error, no se escapa', async () => {
      sembrar();
      const r = resultado(COMPLETO);
      // ResumenOpFactoryService.escriturasEdicion no acepta una operación sin valoresNuevos.
      r.operacion.valoresNuevos = null;
      const res = await servicio.editar(r, 'msj');
      expect(res.exito).toBeFalse();
      expect(res.mensaje).toMatch(/^Error al guardar la edición: ResumenOpFactory: la operación .* no tiene valoresNuevos.$/);
      expect(commiteado).toBeNull();
      expect(TestBed.inject(LogRegistroService).registrarError).toHaveBeenCalled();
    });

    it('contraparte en un InformeLiq: el delta usa el monto releído en la transacción', async () => {
      sembrar({ infCh: { estado: 'proforma', idInfLiq: 'liqCh', contraParte: { idInfOp: 'infCl', monto: 820, entidad: {} as any } } });
      const r = await servicio.editar(resultado(SOLO_MONTO), 'msj');
      expect(r.exito).toBeTrue();
      expect((hacia(commiteado!, 'informesLiq')[0].data['valores.totalContraParte'] as any).isEqual(increment(30))).toBeTrue();
    });
  });

  describe('unaEntrada (el recálculo por vigencia)', () => {
    it('un solo EDITAR, de la operación, con el diff contra el anterior recibido y sin lecturas', async () => {
      const anterior = operacion(50);
      const es = await servicio.armarEscriturasEdicion(resultado(SOLO_MONTO), 'Recálculo', { unaEntrada: { anterior } });
      const entradas = logs(es);
      expect(entradas.length).toBe(1);
      expect(entradas[0].coleccion).toBe('operaciones');
      expect(entradas[0].details).toBe('Recálculo');
      // El diff sale de `anterior` (km 50) contra lo escrito (km 60).
      expect(entradas[0].cambios).toEqual([jasmine.objectContaining({ campo: 'km' })]);
      expect(getById).not.toHaveBeenCalled();
      // Las escrituras de negocio no dependen de la política: el delta sigue.
      expect(hacia(es, 'informesLiq').length).toBe(1);
      expect(hacia(es, 'informesOp').length).toBe(2);
    });
  });
});
