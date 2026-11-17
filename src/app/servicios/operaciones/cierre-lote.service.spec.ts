import { ConId } from 'src/app/interfaces/conId';
import { Operacion, armarAdExtra } from 'src/app/interfaces/operacion';
import { CierreLoteService } from 'src/app/servicios/operaciones/cierre-lote.service';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ResumenOpFactoryService } from 'src/app/servicios/reportes/resumenes-op/resumen-op-factory.service';
import { motor, op } from 'src/app/shared/utils/cierre-op.fixtures';

const FOTO = [{ nombre: 'foto', url: 'u', fechaCarga: '2026-11-16T18:00:00.000Z', usuario: 'a@b' }];
const MARCA = { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' };
const CERRADA = { ciclo: 'cerrada' as const, liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } };

/** Operación con id propio y valoresNuevos igual a su recálculo (pasa 1.1). */
function opDe(id: string, cambios: Partial<Operacion> = {}, valores = motor()): ConId<Operacion> {
  const o = op({ idOperacion: id, ...cambios }) as ConId<Operacion>;
  valores.calcularCierre(o);
  return o;
}

/** Completa: con km, documentación y adicional, sin avisos. */
function limpia(id: string, cambios: Partial<Operacion> = {}): ConId<Operacion> {
  return opDe(id, { km: 120, documentacion: FOTO, adExtra: armarAdExtra('Peaje', 10, 10), ...cambios });
}

/** El servicio con las reglas reales del cierre:
 *  - rechazoCierre / validarCierre reales, sobre el motor de valores real
 *    (tarifario en memoria simulado, cierre-op.fixtures);
 *  - armarCierre reemplazado por su parte que puede lanzar en los datos de
 *    prueba: ResumenOpFactoryService.escriturasSuma real (lanza con las dos
 *    tarifaAplicada* nulas sin ser eventual). El resto del armado necesita
 *    Firestore (generarId) y no aporta casos acá. */
function armar(opts: { conInforme?: string[]; valores?: ReturnType<typeof motor>; generalVigente?: boolean } = {}) {
  const operacionServ = Object.create(OperacionService.prototype) as OperacionService;
  Object.assign(operacionServ, { valoresTarifaServ: opts.valores ?? motor() });
  const resumenes = new ResumenOpFactoryService();
  const armarCierre = spyOn(operacionServ, 'armarCierre').and.callFake((o: ConId<Operacion>) => {
    resumenes.escriturasSuma({ ...o, estado: CERRADA }, 1);
    return { escrituras: [], detalleLog: '', opCerrada: o };
  });
  const informeOpServ = jasmine.createSpyObj<InformeOpService>('InformeOpService', ['idsOperacionConInforme']);
  informeOpServ.idsOperacionConInforme.and.resolveTo(new Set(opts.conInforme ?? []));
  const tarifario = {
    getTarifaGeneralVigente: () => (opts.generalVigente === false ? undefined : {}),
  } as unknown as TarifarioService;
  return { serv: new CierreLoteService(operacionServ, informeOpServ, tarifario), operacionServ, informeOpServ, armarCierre };
}

const ids = (xs: { op: ConId<Operacion> }[]) => xs.map(x => x.op.idOperacion);

describe('CierreLoteService.validar (cierre en lote, bloque 5)', () => {

  it('una operación cerrable y limpia, marcada: va a cerrablesMarcadas sin avisos', async () => {
    const { serv } = armar();
    const v = await serv.validar([limpia('a', { listaParaCerrar: MARCA })], []);
    expect(v.cerrablesMarcadas).toEqual([{ op: jasmine.objectContaining({ idOperacion: 'a' }), avisos: [] }]);
    expect(v.cerrablesSinMarcar).toEqual([]);
    expect(v.rechazadas).toEqual([]);
    expect(v.rechazosPorMotivo).toEqual({});
  });

  it('con avisos (0 km, sin documentación, sin adicional) se puede cerrar igual', async () => {
    const { serv } = armar();
    const v = await serv.validar([opDe('a', { listaParaCerrar: MARCA })], []);
    expect(v.rechazadas).toEqual([]);
    expect(v.cerrablesMarcadas[0].avisos).toEqual(['sinKm', 'sinDocumentacion', 'sinAdicional']);
  });

  it('sin marca se puede cerrar igual: va a cerrablesSinMarcar, no a rechazadas', async () => {
    const { serv } = armar();
    const v = await serv.validar([limpia('a'), limpia('b', { listaParaCerrar: null })], []);
    expect(ids(v.cerrablesSinMarcar)).toEqual(['a', 'b']);
    expect(v.rechazadas).toEqual([]);
  });

  it('el aviso de eventual sin General vigente sale del tarifario en memoria', async () => {
    const { serv } = armar({ generalVigente: false });
    const eventual = limpia('a', {
      tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, acompaniante: true, acompanianteCant: 1,
      datosTarifaEventual: { cliente: { concepto: 'Viaje', valor: 5000 }, chofer: { concepto: 'Viaje', valor: 4000 } },
    });
    const v = await serv.validar([eventual], []);
    expect(v.cerrablesSinMarcar[0].avisos).toEqual(['acompEventualSinGeneral']);
  });

  describe('un caso por motivo de rechazo', () => {
    const casos: { motivo: string; o: () => ConId<Operacion>; opts?: Parameters<typeof armar>[0] }[] = [
      { motivo: 'noAbierta', o: () => limpia('x', { estado: CERRADA }) },
      { motivo: 'enLiquidacion', o: () => limpia('x', { estado: { ...CERRADA, ciclo: 'abierta', proforma: { cliente: true, chofer: false } } }) },
      { motivo: 'resumenProcesado', o: () => limpia('x', { resumenProcesado: true }) },
      { motivo: 'numeroInvalido', o: () => { const o = limpia('x'); o.multiplicadorChofer = NaN; return o; } },
      { motivo: 'sinValores', o: () => op({ idOperacion: 'x', tarifaAplicadaChofer: null }) as ConId<Operacion> },
      { motivo: 'valoresNoFinitos', o: () => op({ idOperacion: 'x' }) as ConId<Operacion>, opts: { valores: motor(NaN) } },
      { motivo: 'valoresDesfasados', o: () => { const o = limpia('x'); o.km = 300; return o; } },
      { motivo: 'informeOpExistente', o: () => limpia('x'), opts: { conInforme: ['x'] } },
      {
        // El caso pendiente del bloque 1: validarCierre no lo rechaza (el
        // recálculo sale sin tocar nada) y revienta al armar.
        motivo: 'armadoFallido',
        o: () => { const o = limpia('x'); o.tarifaAplicadaCliente = null; o.tarifaAplicadaChofer = null; return o; },
      },
    ];

    for (const caso of casos) {
      it(`${caso.motivo}: rechazada con ese motivo, contada y fuera de los dos grupos de cerrables`, async () => {
        const { serv } = armar(caso.opts);
        // Con el motor en NaN, cualquier compañera también se rechazaría: va sola.
        const conCompania = !caso.opts?.valores;
        const v = await serv.validar(conCompania ? [caso.o(), limpia('ok')] : [caso.o()], []);
        expect(v.rechazadas.map(r => r.motivo)).toEqual([caso.motivo as never]);
        expect(v.rechazadas[0].mensaje).toBeTruthy();
        expect(v.rechazosPorMotivo).toEqual({ [caso.motivo]: 1 });
        expect(ids(v.cerrablesSinMarcar)).toEqual(conCompania ? ['ok'] : []);
        expect(v.cerrablesMarcadas).toEqual([]);
      });
    }

    it('armadoFallido lleva el texto del throw', async () => {
      const { serv } = armar();
      const o = limpia('x');
      o.tarifaAplicadaCliente = null;
      o.tarifaAplicadaChofer = null;
      const v = await serv.validar([o], []);
      expect(v.rechazadas[0].mensaje).toContain('no tiene tarifa aplicada');
    });

    it('informeOpExistente lleva el texto del pre-chequeo del cierre individual', async () => {
      const { serv } = armar({ conInforme: ['x'] });
      const v = await serv.validar([limpia('x')], []);
      expect(v.rechazadas[0].mensaje).toBe('Ya existe un InformeOp para la operación x.');
    });
  });

  it('lo que la pasada rechaza por reglas coincide con lo que validarCierre rechaza, con el mismo texto', async () => {
    const { serv, operacionServ } = armar();
    const desfasada = limpia('desfasada'); desfasada.km = 999;
    const sinNumero = limpia('sinNumero'); sinNumero.km = NaN;
    const conjunto = [
      limpia('ok1'),
      opDe('ok2'),
      limpia('marcada', { listaParaCerrar: MARCA }),
      limpia('cerrada', { estado: CERRADA }),
      limpia('proforma', { estado: { ...CERRADA, ciclo: 'abierta', proforma: { cliente: false, chofer: true } } }),
      limpia('procesada', { resumenProcesado: true }),
      sinNumero,
      op({ idOperacion: 'sinValores', tarifaAplicadaCliente: null }) as ConId<Operacion>,
      desfasada,
    ];
    const v = await serv.validar(conjunto, []);

    const esperadas = conjunto.filter(o => operacionServ.validarCierre(o) !== null);
    expect(ids(v.rechazadas)).toEqual(esperadas.map(o => o.idOperacion));
    for (const r of v.rechazadas) {
      expect(r.mensaje).toBe(operacionServ.validarCierre(r.op)!);
    }
    expect([...ids(v.cerrablesMarcadas), ...ids(v.cerrablesSinMarcar)].sort())
      .toEqual(conjunto.filter(o => operacionServ.validarCierre(o) === null).map(o => o.idOperacion).sort());
  });

  it('una sola consulta agrupada de InformeOp, con los ids de toda la selección', async () => {
    const { serv, informeOpServ } = armar();
    await serv.validar([limpia('a'), limpia('b'), limpia('c')], []);
    expect(informeOpServ.idsOperacionConInforme).toHaveBeenCalledTimes(1);
    expect(informeOpServ.idsOperacionConInforme).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('una operación con InformeOp no llega a armarse (mismo orden que cerrarOperacion)', async () => {
    const { serv, armarCierre } = armar({ conInforme: ['a'] });
    await serv.validar([limpia('a')], []);
    expect(armarCierre).not.toHaveBeenCalled();
  });

  it('abiertasSinMarcar: las abiertas del filtro sin marca que no se seleccionaron', async () => {
    const { serv } = armar();
    const sel = limpia('sel');
    const v = await serv.validar([sel], [
      sel,
      limpia('libre'),
      limpia('marcadaLibre', { listaParaCerrar: MARCA }),
      limpia('cerradaLibre', { estado: CERRADA }),
    ]);
    expect(v.abiertasSinMarcar.map(o => o.idOperacion)).toEqual(['libre']);
  });

  it('cuenta por motivo varias rechazadas (la medición de valoresNuevos desfasado)', async () => {
    const { serv } = armar();
    const d1 = limpia('d1'); d1.km = 500;
    const d2 = limpia('d2'); d2.km = 600;
    const v = await serv.validar([d1, d2, limpia('c', { estado: CERRADA }), limpia('ok')], []);
    expect(v.rechazosPorMotivo).toEqual({ valoresDesfasados: 2, noAbierta: 1 });
  });

  it('no escribe nada y no muta las operaciones recibidas', async () => {
    const { serv } = armar();
    const sel = [limpia('a'), opDe('b', { listaParaCerrar: MARCA })];
    const antes = structuredClone(sel);
    await serv.validar(sel, []);
    expect(sel).toEqual(antes);
  });
});
