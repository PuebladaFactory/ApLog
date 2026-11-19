import { ConId } from 'src/app/interfaces/conId';
import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { AlcanceRecalculo, OpRecalculable, ResultadoRecalculoOp } from 'src/app/interfaces/recalculo-vigencia';
import { Resultado } from 'src/app/interfaces/resultado';
import { RecalculoVigenciaService } from './recalculo-vigencia.service';
import { OperacionService } from './operacion.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';

/** RecalculoVigenciaService (frente vigencia de tarifas, bloque 3, segunda entrega).
 *  Molde: cierre-lote-ejecucion.service.spec.ts. Se construye sin inyección
 *  (Object.create) con dobles de sus dependencias. */

function servicioCon(deps: Partial<Record<string, unknown>>): RecalculoVigenciaService {
  const serv = Object.create(RecalculoVigenciaService.prototype) as RecalculoVigenciaService;
  Object.assign(serv, deps);
  return serv;
}

describe('RecalculoVigenciaService.ejecutarTanda (con un OperacionService falso)', () => {
  type Respuesta = Resultado<'recalculada' | 'yaAlineada'>;
  const RECALCULADA: Respuesta = { exito: true, mensaje: '', objeto: 'recalculada' };
  const ALINEADA: Respuesta = { exito: true, mensaje: '', objeto: 'yaAlineada' };
  const FALLO: Respuesta = { exito: false, mensaje: 'falló' };

  function opDe(id: string): ConId<Operacion> {
    return { ...op({ idOperacion: id }), id } as ConId<Operacion>;
  }
  const item = (id: string): OpRecalculable => ({ op: opDe(id), lados: [], avisos: [], contraparteEnLiquidacion: null });

  function alcance(abiertas: string[], cerradas: string[]): AlcanceRecalculo {
    return {
      idsLinaje: ['V1', 'V2'], nombreTarifa: 'General', desde: '2026-03-01',
      abiertas: abiertas.map(item), cerradas: cerradas.map(item),
      excluidas: [], excluidasPorMotivo: {}, eventualesConAcompaniante: 0, leidas: 0,
    };
  }

  /** OperacionService falso: responde por id según `respuestas` (default recalculada). */
  function falso(respuestas: Record<string, Respuesta> = {}) {
    const llamadas: { id: string; ids: string[]; msj: string }[] = [];
    const operacionServ = {
      recalcularPorVigencia: async (id: string, ids: string[], msj: string) => {
        llamadas.push({ id, ids, msj });
        return respuestas[id] ?? RECALCULADA;
      },
    };
    return { operacionServ, llamadas };
  }

  const sinDetener = { alAvanzar: () => {}, detener: () => false };

  it('orden: abiertas primero, después cerradas; una llamada por operación con el texto fijo del log', async () => {
    const { operacionServ, llamadas } = falso();
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a1', 'a2'], ['c1']), sinDetener);
    expect(llamadas.map(l => l.id)).toEqual(['a1', 'a2', 'c1']);
    expect(llamadas.every(l => l.msj === 'Recálculo por vigencia: General desde 01/03/2026')).toBeTrue();
    expect(llamadas[0].ids).toEqual(['V1', 'V2']);
    expect(r.fin).toBe('completo');
    expect(r.resultados.map(x => x.estado)).toEqual(['recalculada', 'recalculada', 'recalculada']);
  });

  it('tamaño de tanda y quedan: procesa las primeras TAMANIO_TANDA y cuenta el resto', async () => {
    const T = RecalculoVigenciaService.TAMANIO_TANDA;
    const abiertas = Array.from({ length: T - 10 }, (_, i) => `a${i}`);
    const cerradas = Array.from({ length: 60 }, (_, i) => `c${i}`);
    const { operacionServ, llamadas } = falso();
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(abiertas, cerradas), sinDetener);
    expect(llamadas.length).toBe(T);
    expect(llamadas[T - 1].id).toBe('c9');     // las 10 primeras cerradas completan la tanda
    expect(r.resultados.length).toBe(T);
    expect(r.quedan).toBe(50);
  });

  it('corte por tres fallas seguidas: lo que sigue de la tanda queda sinProcesar', async () => {
    const { operacionServ, llamadas } = falso({ a1: FALLO, a2: FALLO, a3: FALLO });
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2', 'a3', 'a4'], []), sinDetener);
    expect(llamadas.map(l => l.id)).toEqual(['a0', 'a1', 'a2', 'a3']);
    expect(r.fin).toBe('fallasConsecutivas');
    expect(r.resultados.map(x => x.estado)).toEqual(['recalculada', 'fallo', 'fallo', 'fallo', 'sinProcesar']);
    expect(r.resultados[1].mensaje).toBe('falló');
  });

  it('la tercera falla en la última operación: la tanda terminó completa', async () => {
    const { operacionServ } = falso({ a0: FALLO, a1: FALLO, a2: FALLO });
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2'], []), sinDetener);
    expect(r.fin).toBe('completo');
  });

  it("'yaAlineada' es omitida: no suma a las fallas ni reinicia la cuenta", async () => {
    // fallo, fallo, omitida, fallo → la omitida no reinicia: corte tras la tercera falla.
    const { operacionServ, llamadas } = falso({ a0: FALLO, a1: FALLO, a2: ALINEADA, a3: FALLO });
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2', 'a3', 'a4'], []), sinDetener);
    expect(llamadas.map(l => l.id)).toEqual(['a0', 'a1', 'a2', 'a3']);
    expect(r.fin).toBe('fallasConsecutivas');
    expect(r.resultados[2]).toEqual(jasmine.objectContaining({ estado: 'omitida', motivoOmision: 'yaAlineada' }));
  });

  it("'yaAlineada' no suma: omitidas entre dos fallas no cortan", async () => {
    const { operacionServ, llamadas } = falso({ a0: FALLO, a1: ALINEADA, a2: ALINEADA, a3: FALLO });
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2', 'a3', 'a4'], []), sinDetener);
    expect(llamadas.length).toBe(5);
    expect(r.fin).toBe('completo');
  });

  it('una recalculada reinicia la cuenta de fallas', async () => {
    const { operacionServ } = falso({ a0: FALLO, a1: FALLO, a3: FALLO, a4: FALLO });
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'], []), sinDetener);
    expect(r.fin).toBe('completo');
    expect(r.resultados.filter(x => x.estado === 'sinProcesar')).toEqual([]);
  });

  it('Detener se consulta antes de cada operación: la que está en curso termina, el resto queda sinProcesar', async () => {
    const { operacionServ, llamadas } = falso();
    const avances: ResultadoRecalculoOp[] = [];
    let detener = false;
    const opciones = {
      alAvanzar: (i: number, _n: number, r: ResultadoRecalculoOp) => { avances.push(r); if (i === 2) detener = true; },
      detener: () => detener,
    };
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0', 'a1', 'a2'], ['c0']), opciones);
    expect(llamadas.map(l => l.id)).toEqual(['a0', 'a1']);
    expect(r.fin).toBe('detenido');
    expect(r.resultados.map(x => x.estado)).toEqual(['recalculada', 'recalculada', 'sinProcesar', 'sinProcesar']);
    expect(avances.length).toBe(2);
    expect(r.quedan).toBe(0);
  });

  it('una excepción del coordinador cuenta como falla (defensa)', async () => {
    const operacionServ = { recalcularPorVigencia: async () => { throw new Error('red'); } };
    const r = await servicioCon({ operacionServ }).ejecutarTanda(alcance(['a0'], []), sinDetener);
    expect(r.resultados[0]).toEqual(jasmine.objectContaining({ estado: 'fallo', mensaje: 'red' }));
  });
});

describe('RecalculoVigenciaService.calcularAlcance (con dobles de las lecturas)', () => {
  /** General de una sola categoría, sin km ni acompañante: valores = tarifa base. */
  function general(idTarifa: string, aCobrar: number, aPagar: number, vigenciaDesde: string, activo: boolean, versionAnteriorId: string | null) {
    return {
      idTarifa, nivel: 'general', nombre: idTarifa === 'V2' ? 'General 2026' : 'General', modoTarifacion: 'categoria',
      kmDistancia: null, acompanianteACobrar: 0, acompanianteAPagar: 0, vigenciaDesde, activo, versionAnteriorId,
      ...(activo ? {} : { fechaActualizacion: '2026-03-01' }),
      secciones: [{ orden: 1, nombre: 'Única', categorias: [{ orden: 1, nombre: 'Chico', aCobrar, aPagar }] }],
    };
  }
  const TARIFAS: Record<string, any> = {
    V1: general('V1', 1000, 800, '2026-01-01', false, null),
    V2: general('V2', 1100, 900, '2026-03-01', true, 'V1'),
    OTRA: general('OTRA', 9999, 500, '2026-01-01', true, null),
  };
  const ref = (idTarifa: string): RefTarifaAplicada =>
    ({ idTarifa, nivel: 'general', nombreTarifa: 'X', seccion: 1, nombreSeccion: 'Única', categoria: 1, nombreCategoria: 'Chico' });
  /** El chofer (tarifa OTRA, fuera del linaje) guardado en 777: el motor daría 500. */
  const GUARDADO: Valores = {
    cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000, adExtraValor: 0 },
    chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 777, aPagar: 777, adExtraValor: 0 },
  };
  const LIBRE = { liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } };

  /** Operación del rango (fecha >= 01/03, rige V2): cliente en V1, chofer en OTRA. */
  function oper(id: string, numero: number, cambios: Partial<Operacion> = {}): Operacion & { id: string } {
    const { idOperacion, ...resto } = op({
      numeroOperacion: numero, fecha: '2026-03-10',
      tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('OTRA'),
      valoresNuevos: structuredClone(GUARDADO),
      informeOpCliente: `${id}-cl`, informeOpChofer: `${id}-ch`,
      ...cambios,
    });
    return { ...resto, id } as Operacion & { id: string };
  }
  function inf(id: string, idOperacion: string, estado: InformeOpNuevo['estado'], idInfLiq: string | null = null): ConId<InformeOpNuevo> {
    return { id, idInfOp: id, idOperacion, estado, idInfLiq } as ConId<InformeOpNuevo>;
  }

  let consultas: { informes: string[][]; liqs: string[]; comisiones: string[][] };

  function servicio(ops: ReturnType<typeof oper>[], informes: ConId<InformeOpNuevo>[], comisiones: any[] = []) {
    consultas = { informes: [], liqs: [], comisiones: [] };
    const tarifario = {
      getTarifaPorId: (id: string) => TARIFAS[id],
      getTarifaEspecialPorId: () => undefined,
      getTarifaGeneralVigente: () => TARIFAS['V2'],
      getLinaje: () => [TARIFAS['V1'], TARIFAS['V2']],
    } as unknown as TarifarioService;
    const choferes = { getChoferPorId: () => ({ contratacion: { tipo: 'directo' } }) } as unknown as ChoferService;
    const operacionServ = Object.create(OperacionService.prototype) as OperacionService;
    Object.assign(operacionServ, { tarifario, valoresTarifaServ: new ValoresTarifaService(tarifario, choferes) });
    return servicioCon({
      operacionServ,
      tarifario,
      db: { consultarPorRango: async (col: string, campo: string, desde: string) => {
        expect([col, campo, desde]).toEqual(['operaciones', 'fecha', '2026-03-01']);
        return structuredClone(ops);
      } },
      informeOpServ: { obtenerPorOperaciones: async (ids: string[]) => { consultas.informes.push(ids); return informes; } },
      informeLiqServ: { obtenerPorId: async (id: string) => { consultas.liqs.push(id); return { idInfLiq: id, numeroInterno: null, estado: 'borrador' }; } },
      comisionConsulta: { obtenerPorOperaciones: async (ids: string[]) => { consultas.comisiones.push(ids); return comisiones; } },
    });
  }

  it('clasifica en abiertas, cerradas y excluidas, cuenta por motivo y no lee lo que no hace falta', async () => {
    const ops = [
      oper('cerr', 5, { estado: { ciclo: 'cerrada', ...LIBRE } }),
      oper('ab2', 3, { fecha: '2026-03-12' }),
      oper('ab1', 4),                                                      // misma fecha que cerr, número mayor que ab2
      oper('alineada', 6, { tarifaAplicadaCliente: ref('V2') }),           // ya alineada: no aparece
      oper('otra', 7, { tarifaAplicadaCliente: ref('OTRA') }),             // ningún lado en el linaje: no aparece
      oper('noLibre', 8, { estado: { ciclo: 'abierta', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: true, chofer: false } } }),
      oper('liquidada', 9, { estado: { ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } } }),
      oper('incons', 10, { estado: { ciclo: 'cerrada', ...LIBRE } }),
      oper('borde', 11, { fecha: '2026-03-01' }),                         // el mismo día de desde: entra
    ];
    const informes = [
      inf('cerr-cl', 'cerr', 'activo'), inf('cerr-ch', 'cerr', 'activo'),
      inf('incons-cl', 'incons', 'proforma', 'liqX'), inf('incons-ch', 'incons', 'activo'),
    ];
    const a = await servicio(ops, informes).calcularAlcance('V2', 'general');

    expect(a.idsLinaje).toEqual(['V1', 'V2']);
    expect(a.nombreTarifa).toBe('General 2026');
    expect(a.desde).toBe('2026-03-01');
    expect(a.leidas).toBe(9);
    expect(a.abiertas.map(r => r.op.idOperacion)).toEqual(['borde', 'ab1', 'ab2']);   // por fecha y número
    expect(a.cerradas.map(r => r.op.idOperacion)).toEqual(['cerr']);
    expect(a.excluidas.map(e => [e.op.idOperacion, e.motivo]).sort()).toEqual([
      ['incons', 'inconsistente'], ['liquidada', 'ladoNoLibre'], ['noLibre', 'ladoNoLibre'],
    ]);
    expect(a.excluidasPorMotivo).toEqual({ ladoNoLibre: 2, inconsistente: 1 });
    // El plan del lado: cliente de V1 (1000) a V2 (1100).
    expect(a.abiertas[1].lados).toEqual([jasmine.objectContaining({ lado: 'cliente', totalActual: 1000, totalNuevo: 1100 })]);
    expect(a.abiertas[1].lados[0].refNueva.idTarifa).toBe('V2');
    // Una sola lectura agrupada de InformeOp, sólo de las cerradas recalculables; sin InformeLiq ni comisiones.
    expect(consultas.informes).toEqual([['cerr', 'incons']]);
    expect(consultas.liqs).toEqual([]);
    expect(consultas.comisiones).toEqual([]);
  });

  it("aviso 'otroLadoDesfasado': el lado conservado daría otro número en seco (777 guardado, 500 el motor)", async () => {
    const a = await servicio([oper('ab', 1)], []).calcularAlcance('V2', 'general');
    expect(a.abiertas[0].avisos).toEqual(['otroLadoDesfasado']);
    const alDia = oper('ab', 1);
    alDia.valoresNuevos!.chofer = { acompValor: 0, kmAdicional: 0, tarifaBase: 500, aPagar: 500, adExtraValor: 0 };
    expect((await servicio([alDia], []).calcularAlcance('V2', 'general')).abiertas[0].avisos).toEqual([]);
  });

  it("avisos 'contraparteEnLiquidacion' (con el estado del informe) y 'comisionLiquidada'", async () => {
    const cerrada = oper('c', 1, {
      estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: true } },
      cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [{ idVendedor: 'v1', porcentaje: 5 }] as any },
    });
    const informes = [inf('c-cl', 'c', 'activo'), inf('c-ch', 'c', 'proforma', 'liqCh')];
    const comisiones = [{ idOperacion: 'c', idVendedor: 'v1', montoLiquidado: 50, anulada: false }];
    const a = await servicio([cerrada], informes, comisiones).calcularAlcance('V2', 'general');
    const r = a.cerradas[0];
    expect(r.avisos).toEqual(['otroLadoDesfasado', 'contraparteEnLiquidacion', 'comisionLiquidada']);
    expect(r.contraparteEnLiquidacion).toEqual({ idInfLiq: 'liqCh', numeroInterno: null, estado: 'borrador' });
    expect(consultas.liqs).toEqual(['liqCh']);
    expect(consultas.comisiones).toEqual([['c']]);
  });

  it("sin 'comisionLiquidada' si la comisión no se liquidó o está anulada", async () => {
    const cerrada = oper('c', 1, {
      estado: { ciclo: 'cerrada', ...LIBRE },
      cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [{ idVendedor: 'v1', porcentaje: 5 }] as any },
    });
    const informes = [inf('c-cl', 'c', 'activo'), inf('c-ch', 'c', 'activo')];
    for (const comision of [{ montoLiquidado: 0, anulada: false }, { montoLiquidado: 50, anulada: true }]) {
      const a = await servicio([cerrada], informes, [{ idOperacion: 'c', ...comision }]).calcularAlcance('V2', 'general');
      expect(a.cerradas[0].avisos).not.toContain('comisionLiquidada');
    }
  });

  it('eventualesConAcompaniante sólo se llena cuando el linaje es la General', async () => {
    const eventual = oper('ev', 1, {
      tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, datosTarifaEventual: {} as any, acompaniante: true, acompanianteCant: 1,
    });
    const sinAcomp = oper('ev2', 2, { tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, datosTarifaEventual: {} as any });
    expect((await servicio([eventual, sinAcomp], []).calcularAlcance('V2', 'general')).eventualesConAcompaniante).toBe(1);
    expect((await servicio([eventual, sinAcomp], []).calcularAlcance('V2', 'personalizada')).eventualesConAcompaniante).toBe(0);
    const a = await servicio([eventual], []).calcularAlcance('V2', 'general');
    expect(a.abiertas).toEqual([]);   // la eventual no entra al recálculo: sólo se informa
  });
});
