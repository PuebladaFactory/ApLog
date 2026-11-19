import { TestBed } from '@angular/core/testing';
import { Firestore, increment } from '@angular/fire/firestore';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { RegistroLog } from 'src/app/interfaces/registro-log';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { OperacionService } from './operacion.service';
import { OperacionFactoryService } from './operacion-factory.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { EdicionInformeOpService } from 'src/app/servicios/informes-op/edicion-informe-op.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { CAMPOS_DEL_RECALCULO_DE_ABIERTA } from 'src/app/shared/utils/cierre-op.util';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';

/**
 * OperacionService.recalcularPorVigencia (frente vigencia de tarifas, bloque 3).
 *
 * Todo real salvo lo que toca afuera: el motor (ValoresTarifaService) corre
 * sobre un tarifario en memoria con un linaje V1 → V2 sembrado; InformeOpService,
 * EdicionInformeOpService, LogRegistroService y los factories son los reales.
 * DbFirestoreService es una base en memoria: la transacción lee de `docs` y, si
 * el armado no tira, APLICA las escrituras a `docs` (así una segunda corrida ve
 * lo que dejó la primera). getById se cuenta: no tiene que llamarse nunca.
 */

/** General de una sola categoría, sin km ni acompañante: valores = tarifa base. */
function general(idTarifa: string, nombre: string, aCobrar: number, aPagar: number, vigenciaDesde: string,
  activo: boolean, versionAnteriorId: string | null, nombreCategoria = 'Chico') {
  return {
    idTarifa, nivel: 'general', nombre, modoTarifacion: 'categoria', kmDistancia: null,
    acompanianteACobrar: 0, acompanianteAPagar: 0, vigenciaDesde, activo, versionAnteriorId,
    ...(activo ? {} : { fechaActualizacion: '2026-03-01' }),
    secciones: [{ orden: 1, nombre: 'Única', categorias: [{ orden: 1, nombre: nombreCategoria, aCobrar, aPagar }] }],
  };
}

const LINAJE = ['V1', 'V2'];
const MSJ = 'Recálculo por vigencia: General desde 01/03/2026';

function ref(idTarifa: string, nombreTarifa = 'General'): RefTarifaAplicada {
  return { idTarifa, nivel: 'general', nombreTarifa, seccion: 1, nombreSeccion: 'Única', categoria: 1, nombreCategoria: 'Chico' };
}

/** valoresNuevos guardado. El lado chofer (tarifa OTRA, fuera del linaje) NO
 *  coincide con lo que daría el motor (500): si se escribiera recalculado, se notaría. */
const GUARDADO: Valores = {
  cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000, adExtraValor: 0 },
  chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 777, aPagar: 777, adExtraValor: 0 },
};

describe('OperacionService.recalcularPorVigencia (bloque 3)', () => {
  let servicio: OperacionService;
  let docs: Record<string, any>;
  let commits: EscrituraBatch[][];
  let getById: jasmine.Spy;
  let tarifas: Record<string, any>;

  /** Aplica una escritura a la base en memoria (lo necesario para releer). */
  function aplicar(e: EscrituraBatch): void {
    const clave = `${e.coleccion}/${e.id}`;
    if (e.modo === 'actualizar') {
      const d = structuredClone(docs[clave] ?? {});
      for (const [k, v] of Object.entries(e.data)) {
        if (v && typeof (v as any).isEqual === 'function') continue;   // increment: no hace falta releerlo
        const partes = k.split('.');
        let nodo = d;
        partes.slice(0, -1).forEach(p => { nodo[p] = nodo[p] ?? {}; nodo = nodo[p]; });
        nodo[partes[partes.length - 1]] = structuredClone(v);
      }
      docs[clave] = d;
    } else if (e.modo !== 'fusionar') {
      docs[clave] = structuredClone(e.data);
    }
  }

  beforeEach(() => {
    let n = 0;
    docs = {};
    commits = [];
    tarifas = {
      V1: general('V1', 'General', 1000, 800, '2026-01-01', false, null),
      V2: general('V2', 'General 2026', 1100, 900, '2026-03-01', true, 'V1'),
      OTRA: general('OTRA', 'Otra', 9999, 500, '2026-01-01', true, null),
    };
    getById = jasmine.createSpy('getById');
    const db = {
      getById,
      generarId: () => `log${++n}`,
      leerEnTransaccion: async (_tx: unknown, col: string, id: string) =>
        docs[`${col}/${id}`] ? structuredClone(docs[`${col}/${id}`]) : null,
      commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
        const r = await armar({});
        commits.push(r.escrituras);
        r.escrituras.forEach(aplicar);
        return r.resultado;
      },
    };
    const tarifario = {
      getTarifaPorId: (id: string) => tarifas[id],
      getTarifaEspecialPorId: () => undefined,
      getTarifaGeneralVigente: () => tarifas['V2'],
    } as unknown as TarifarioService;
    const choferes = { getChoferPorId: () => ({ contratacion: { tipo: 'directo' } }) } as unknown as ChoferService;

    TestBed.configureTestingModule({
      providers: [
        { provide: Firestore, useValue: {} },
        { provide: UsuarioSesionService, useValue: { esRol: () => false, getUsuarioActual: () => ({ uid: 'u1', email: 'u@demo' }) } },
        { provide: DbFirestoreService, useValue: db },
        { provide: ProveedorService, useValue: {} },
        { provide: ValoresTarifaService, useValue: new ValoresTarifaService(tarifario, choferes) },
      ],
    });
    const logRegistro = TestBed.inject(LogRegistroService);
    spyOn(logRegistro, 'registrarError').and.resolveTo();
    servicio = Object.create(OperacionService.prototype) as OperacionService;
    Object.assign(servicio, {
      db,
      tarifario,
      logRegistro,
      valoresTarifaServ: TestBed.inject(ValoresTarifaService),
      operacionFactory: TestBed.inject(OperacionFactoryService),
      informeOpServ: TestBed.inject(InformeOpService),
      edicionInformeOp: TestBed.inject(EdicionInformeOpService),
    });
  });

  const logs = (es: EscrituraBatch[]) => es.filter(e => e.coleccion === 'registroLog').map(e => e.data as RegistroLog);
  const hacia = (es: EscrituraBatch[], coleccion: string) => es.filter(e => e.coleccion === coleccion);

  /** Operación del 10/03 (rige V2) con el cliente en V1 y el chofer en otra tarifa. */
  function sembrarOperacion(cambios: Partial<Operacion> = {}): void {
    const { idOperacion, ...resto } = op({
      fecha: '2026-03-10',
      tarifaAplicadaCliente: ref('V1'),
      tarifaAplicadaChofer: ref('OTRA', 'Otra'),
      valoresNuevos: structuredClone(GUARDADO),
      listaParaCerrar: { usuario: 'u@demo', instante: '2026-03-10T12:00:00.000Z' },
      ...cambios,
    });
    docs['operaciones/op1'] = resto;
  }

  function informe(id: string, tipo: 'cliente' | 'chofer', total: number, cambios: Partial<InformeOpNuevo> = {}): Omit<InformeOpNuevo, 'idInfOp'> {
    return {
      idOperacion: 'op1', tipo, entidad: {} as any, fecha: '2026-03-10',
      valores: { tarifaBase: total, acompaniante: 0, kmMonto: 0, total },
      datosOperacion: {
        km: 0, vehiculo: {} as any, chofer: {} as any,
        tarifaAplicada: tipo === 'cliente' ? ref('V1') : ref('OTRA', 'Otra'),
        datosEventual: null, observaciones: '', hojaRuta: '',
      },
      estado: 'activo', bloqueadoPorContraparte: false,
      contraParte: { idInfOp: id === 'infCl' ? 'infCh' : 'infCl', monto: tipo === 'cliente' ? 777 : 1000, entidad: {} as any },
      idInfLiq: null, observacionInforme: '',
      ...cambios,
    } as Omit<InformeOpNuevo, 'idInfOp'>;
  }

  const CERRADA = { ciclo: 'cerrada' as const, liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } };

  describe('abierta', () => {
    it('escritura parcial de los cuatro campos y un EDITAR con la operación releída como anterior', async () => {
      sembrarOperacion();
      const r = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r).toEqual(jasmine.objectContaining({ exito: true, objeto: 'recalculada' }));

      const [escrituras] = commits;
      expect(escrituras.length).toBe(2);
      const [escOp] = hacia(escrituras, 'operaciones');
      expect(escOp.modo).toBe('actualizar');
      expect(Object.keys(escOp.data).sort()).toEqual([...CAMPOS_DEL_RECALCULO_DE_ABIERTA].sort());
      // El cliente apunta a V2 con las etiquetas de V2; el chofer, fuera del linaje, igual.
      expect(escOp.data['tarifaAplicadaCliente']).toEqual({ ...ref('V2'), nombreTarifa: 'General 2026' });
      expect(escOp.data['tarifaAplicadaChofer']).toEqual(ref('OTRA', 'Otra'));
      // Cliente recalculado con V2 (1100); chofer conservado tal cual estaba (777, no los 500 del motor).
      expect(escOp.data['valoresNuevos']).toEqual({
        cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1100, aCobrar: 1100, adExtraValor: 0 },
        chofer: GUARDADO.chofer,
      });
      expect(escOp.data['listaParaCerrar']).toBeNull();

      const [log] = logs(escrituras);
      expect([log.action, log.coleccion, log.idObjet, log.details]).toEqual(['EDITAR', 'operaciones', 'op1', MSJ]);
      expect(log.cambios!.map(c => c.campo).sort()).toEqual(['listaParaCerrar', 'tarifaAplicadaCliente', 'valoresNuevos']);
      expect(getById).not.toHaveBeenCalled();
    });

    it('idempotencia: la segunda corrida devuelve yaAlineada y produce CERO escrituras', async () => {
      sembrarOperacion();
      await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      const r2 = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r2.objeto).toBe('yaAlineada');
      expect(commits.length).toBe(2);
      expect(commits[1]).toEqual([]);
    });

    it('categoría reordenada en la versión nueva: queda EXCLUIDA (noCalculable), sin escribir nada', async () => {
      // En V2 el orden 1 es otra categoría: con sólo el orden se recalcularía con su valor.
      tarifas['V2'] = general('V2', 'General 2026', 5000, 4000, '2026-03-01', true, 'V1', 'Grande');
      sembrarOperacion();
      const r = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r.exito).toBeFalse();
      expect(r.mensaje).toBe(
        'La operación 101 no se recalcula: no se pudieron calcular los valores con la versión nueva ' +
        '(la categoría Chico cambió en la versión nueva).',
      );
      expect(commits).toEqual([]);
      expect(docs['operaciones/op1'].tarifaAplicadaCliente).toEqual(ref('V1'));
    });
  });

  describe('cerrada', () => {
    /** Cerrada con el chofer en un borrador: su InformeOp en proforma (liqCh) y
     *  el del cliente BLOQUEADO por esa proforma. La observación del InformeOp
     *  del cliente cambió en la base después de armar el alcance. */
    function sembrarCerrada(): void {
      sembrarOperacion({
        estado: { ...CERRADA, proforma: { cliente: false, chofer: true } },
        informeOpCliente: 'infCl', informeOpChofer: 'infCh', resumenProcesado: true,
      });
      docs['informesOp/infCl'] = informe('infCl', 'cliente', 1000, { bloqueadoPorContraparte: true, observacionInforme: 'cambiada en la base' });
      docs['informesOp/infCh'] = informe('infCh', 'chofer', 777, { estado: 'proforma', idInfLiq: 'liqCh' });
    }

    it('cliente bloqueadoPorContraparte que SÍ se recalcula: lado conservado intacto, referencia re-apuntada en el InformeOp, delta de la contraparte y un solo EDITAR', async () => {
      sembrarCerrada();
      const r = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r).toEqual(jasmine.objectContaining({ exito: true, objeto: 'recalculada' }));
      const [es] = commits;

      // Operación (escritura parcial del bloque 2): cliente a V2, chofer conservado.
      const [escOp] = hacia(es, 'operaciones');
      expect(escOp.modo).toBe('actualizar');
      expect(escOp.data['tarifaAplicadaCliente']).toEqual({ ...ref('V2'), nombreTarifa: 'General 2026' });
      expect(escOp.data['valoresNuevos'].chofer).toEqual(GUARDADO.chofer);
      expect(escOp.data['valoresNuevos'].cliente.aCobrar).toBe(1100);
      expect('estado' in escOp.data).toBeFalse();

      // InformeOp del cliente: valores con V2 y datosOperacion.tarifaAplicada re-apuntada (0.3).
      const infCl = hacia(es, 'informesOp').find(e => e.id === 'infCl')!;
      expect(infCl.modo).toBe('reemplazar');
      expect(infCl.data['valores'].total).toBe(1100);
      expect(infCl.data['datosOperacion'].tarifaAplicada).toEqual({ ...ref('V2'), nombreTarifa: 'General 2026' });
      expect(infCl.data['bloqueadoPorContraparte']).toBeTrue();

      // Contraparte en proforma: sólo su monto espejo, y el delta de su InformeLiq
      // (1100 nuevo − 1000 que tenía releído = 100).
      expect(hacia(es, 'informesOp').find(e => e.id === 'infCh')!.data).toEqual({ 'contraParte.monto': 1100 });
      const [liq] = hacia(es, 'informesLiq');
      expect(liq.id).toBe('liqCh');
      expect((liq.data['valores.totalContraParte'] as any).isEqual(increment(100))).toBeTrue();

      // Un solo EDITAR, de la operación, con diff contra la releída; ninguna lectura extra.
      expect(logs(es).map(l => [l.coleccion, l.idObjet, l.details])).toEqual([['operaciones', 'op1', MSJ]]);
      expect(logs(es)[0].cambios!.length).toBeGreaterThan(0);
      expect(getById).not.toHaveBeenCalled();
    });

    it('un campo del InformeOp que el recálculo no toca y que cambió en la base sobrevive (sale de lo releído, no de una copia)', async () => {
      sembrarCerrada();
      await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(docs['informesOp/infCl'].observacionInforme).toBe('cambiada en la base');
      expect(hacia(commits[0], 'informesOp').find(e => e.id === 'infCl')!.data['observacionInforme']).toBe('cambiada en la base');
    });

    it('idempotencia: la segunda corrida devuelve yaAlineada y produce CERO escrituras', async () => {
      sembrarCerrada();
      await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      const r2 = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r2.objeto).toBe('yaAlineada');
      expect(commits[1]).toEqual([]);
    });

    it('InformeOp del lado a recalcular fuera de "activo" con las banderas libres → inconsistente', async () => {
      sembrarCerrada();
      docs['informesOp/infCl'] = informe('infCl', 'cliente', 1000, { estado: 'proforma', idInfLiq: 'liqCl' });
      const r = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r.exito).toBeFalse();
      expect(r.mensaje).toContain('el estado de la operación no coincide con el de sus InformeOp');
      expect(commits).toEqual([]);
    });

    it('lado a recalcular no libre → ladoNoLibre; liquidada → rechazo', async () => {
      sembrarCerrada();
      docs['operaciones/op1'].estado = { ...CERRADA, proforma: { cliente: true, chofer: true } };
      expect((await servicio.recalcularPorVigencia('op1', LINAJE, MSJ)).mensaje).toContain('proforma o liquidado');
      docs['operaciones/op1'].estado = { ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } };
      expect((await servicio.recalcularPorVigencia('op1', LINAJE, MSJ)).mensaje).toContain('la operación está liquidada');
      expect(commits).toEqual([]);
    });

    it('liquidada YA alineada: yaAlineada (no falla, no cuenta para el corte) y cero escrituras', async () => {
      sembrarCerrada();
      const opDoc = docs['operaciones/op1'];
      opDoc.tarifaAplicadaCliente = { ...ref('V2'), nombreTarifa: 'General 2026' };
      opDoc.estado = { ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } };
      const r = await servicio.recalcularPorVigencia('op1', LINAJE, MSJ);
      expect(r).toEqual(jasmine.objectContaining({ exito: true, objeto: 'yaAlineada' }));
      expect(commits).toEqual([[]]);
    });
  });
});
