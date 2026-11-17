import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { ResultadoCierreEnLote } from 'src/app/interfaces/cierre-lote';
import { Resultado } from 'src/app/interfaces/resultado';
import { RechazoCierre } from 'src/app/shared/utils/cierre-op.util';
import { CierreLoteService } from 'src/app/servicios/operaciones/cierre-lote.service';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';

const MARCA = { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' };

function o(id: string, cambios: Partial<Operacion> = {}): ConId<Operacion> {
  return op({ idOperacion: id, ...cambios }) as ConId<Operacion>;
}

/** OperacionService falso: el estado "en memoria" del listener es `memoria`
 *  (se puede cambiar entre operaciones para simular otra pestaña), las
 *  reglas del cierre devuelven lo que diga `rechazos` y cerrarOperacion lo
 *  que diga `cierres` (éxito por defecto). */
function armar() {
  const memoria = new Map<string, ConId<Operacion>>();
  const rechazos = new Map<string, RechazoCierre>();
  const cierres = new Map<string, Resultado<void>>();
  const llamadas: { op: ConId<Operacion>; base: Operacion; msj: string }[] = [];
  let antesDeCerrar: (id: string) => void = () => {};

  const operacionServ = {
    getOperacionesActuales: () => [...memoria.values()],
    rechazoCierre: (x: Operacion) => rechazos.get(x.idOperacion) ?? null,
    cerrarOperacion: async (x: ConId<Operacion>, base: Operacion, msj: string): Promise<Resultado<void>> => {
      antesDeCerrar(x.idOperacion);
      llamadas.push({ op: x, base, msj });
      return cierres.get(x.idOperacion) ?? { exito: true, mensaje: 'ok' };
    },
  } as unknown as OperacionService;

  const serv = new CierreLoteService(operacionServ, {} as InformeOpService, {} as TarifarioService);
  const poner = (...ops: ConId<Operacion>[]) => ops.forEach(x => memoria.set(x.idOperacion, x));
  return {
    serv, memoria, rechazos, cierres, llamadas, poner,
    alCerrar: (f: (id: string) => void) => { antesDeCerrar = f; },
  };
}

const sinDetener = { alAvanzar: () => {}, detener: () => false };
const estados = (rs: ResultadoCierreEnLote[]) => rs.map(r => `${r.op.idOperacion}:${r.estado}${r.motivoOmision ? '/' + r.motivoOmision : ''}`);
const FALLA: Resultado<void> = { exito: false, mensaje: 'Error al cerrar la operación: red.' };

describe('CierreLoteService.ejecutar (cierre en lote, bloque 7)', () => {

  it('cierra todo en serie, primero las marcadas y después las sin marcar', async () => {
    const t = armar();
    const m1 = o('m1', { listaParaCerrar: MARCA }); const s1 = o('s1');
    t.poner(m1, s1);
    const r = await t.serv.ejecutar({ marcadas: [m1], sinMarcar: [s1] }, sinDetener);
    expect(r.fin).toBe('completo');
    expect(estados(r.resultados)).toEqual(['m1:cerrada', 's1:cerrada']);
    expect(t.llamadas.map(l => l.op.idOperacion)).toEqual(['m1', 's1']);
    expect(t.llamadas.every(l => l.msj === 'Cierre de Operación — en lote')).toBeTrue();
  });

  it('cierra con la copia FRESCA del listener, y la misma copia es la base', async () => {
    const t = armar();
    const deLaRevision = o('a', { km: 10 });
    const fresca = o('a', { km: 99 });
    t.poner(fresca);
    await t.serv.ejecutar({ marcadas: [], sinMarcar: [deLaRevision] }, sinDetener);
    expect(t.llamadas[0].op).toBe(fresca);
    expect(t.llamadas[0].base).toBe(fresca);
  });

  it('progreso: alAvanzar con i de n después de cada operación', async () => {
    const t = armar();
    t.poner(o('a'), o('b'), o('c'));
    const avances: string[] = [];
    await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('a'), o('b'), o('c')] }, {
      alAvanzar: (i, n, r) => avances.push(`${i}/${n}:${r.op.idOperacion}`),
      detener: () => false,
    });
    expect(avances).toEqual(['1/3:a', '2/3:b', '3/3:c']);
  });

  describe('omitidas: no se intentan', () => {
    it('ya no está en memoria', async () => {
      const t = armar();
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('fuera')] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['fuera:omitida/noEsta']);
      expect(t.llamadas).toEqual([]);
    });

    it('la regla del cierre cambió (otra pestaña la cerró): omitida con el motivo de rechazoCierre', async () => {
      const t = armar();
      t.poner(o('a'));
      t.rechazos.set('a', { motivo: 'noAbierta', mensaje: "La operación 101 ya no está abierta (ciclo 'cerrada')." });
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('a')] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['a:omitida/cambio']);
      expect(r.resultados[0].mensaje).toContain('ya no está abierta');
      expect(t.llamadas).toEqual([]);
    });
  });

  describe('guarda de marca vigente, según el grupo de origen', () => {
    it('entró por marcadas y perdió la marca: omitida "desmarcada", no se cierra', async () => {
      const t = armar();
      t.poner(o('m', { listaParaCerrar: null }));
      const r = await t.serv.ejecutar({ marcadas: [o('m', { listaParaCerrar: MARCA })], sinMarcar: [] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['m:omitida/desmarcada']);
      expect(t.llamadas).toEqual([]);
    });

    it('entró por marcadas y otro la volvió a marcar: presencia, no identidad → se cierra', async () => {
      const t = armar();
      t.poner(o('m', { listaParaCerrar: { usuario: 'otro@x', instante: '2026-11-17T10:00:00.000Z' } }));
      const r = await t.serv.ejecutar({ marcadas: [o('m', { listaParaCerrar: MARCA })], sinMarcar: [] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['m:cerrada']);
    });

    it('entró por sin marcar: no exige marca', async () => {
      const t = armar();
      t.poner(o('s'));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('s')] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['s:cerrada']);
    });

    it('entró por sin marcar y la recibió mientras corría: se cierra normalmente', async () => {
      const t = armar();
      t.poner(o('s', { listaParaCerrar: MARCA }));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('s')] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['s:cerrada']);
    });

    it('la marca se lee en el momento de cerrar cada una, no al empezar', async () => {
      const t = armar();
      const m1 = o('m1', { listaParaCerrar: MARCA }); const m2 = o('m2', { listaParaCerrar: MARCA });
      t.poner(m1, m2);
      // Mientras se cierra la primera, otra pestaña desmarca la segunda.
      t.alCerrar(id => { if (id === 'm1') t.memoria.set('m2', o('m2', { listaParaCerrar: null })); });
      const r = await t.serv.ejecutar({ marcadas: [m1, m2], sinMarcar: [] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['m1:cerrada', 'm2:omitida/desmarcada']);
    });
  });

  describe('corte por fallas consecutivas', () => {
    it('tres fallos seguidos cortan y lo que queda es sinProcesar', async () => {
      const t = armar();
      const ids = ['a', 'b', 'c', 'd', 'e'];
      ids.forEach(id => t.poner(o(id)));
      ['a', 'b', 'c'].forEach(id => t.cierres.set(id, FALLA));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: ids.map(id => o(id)) }, sinDetener);
      expect(r.fin).toBe('fallasConsecutivas');
      expect(estados(r.resultados)).toEqual(['a:fallo', 'b:fallo', 'c:fallo', 'd:sinProcesar', 'e:sinProcesar']);
      expect(r.resultados[0].mensaje).toBe(FALLA.mensaje);
      expect(t.llamadas.length).toBe(3);
    });

    it('fallas no consecutivas no cortan: una cerrada reinicia la cuenta', async () => {
      const t = armar();
      const ids = ['a', 'b', 'c', 'd', 'e'];
      ids.forEach(id => t.poner(o(id)));
      ['a', 'b', 'd', 'e'].forEach(id => t.cierres.set(id, FALLA));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: ids.map(id => o(id)) }, sinDetener);
      expect(r.fin).toBe('completo');
      expect(estados(r.resultados)).toEqual(['a:fallo', 'b:fallo', 'c:cerrada', 'd:fallo', 'e:fallo']);
    });

    it('una omisión intercalada no suma ni reinicia: el tercer fallo real corta igual', async () => {
      const t = armar();
      ['a', 'b', 'c', 'd', 'e'].forEach(id => t.poner(o(id)));
      t.memoria.delete('c'); // c se omite: ya no está
      ['a', 'b', 'd'].forEach(id => t.cierres.set(id, FALLA));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: ['a', 'b', 'c', 'd', 'e'].map(id => o(id)) }, sinDetener);
      expect(r.fin).toBe('fallasConsecutivas');
      expect(estados(r.resultados)).toEqual(['a:fallo', 'b:fallo', 'c:omitida/noEsta', 'd:fallo', 'e:sinProcesar']);
    });

    it('omitidas seguidas, por muchas que sean, no cortan', async () => {
      const t = armar();
      t.poner(o('ok'));
      const sel = ['x1', 'x2', 'x3', 'x4', 'ok'].map(id => o(id));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: sel }, sinDetener);
      expect(r.fin).toBe('completo');
      expect(r.resultados.map(x => x.estado)).toEqual(['omitida', 'omitida', 'omitida', 'omitida', 'cerrada']);
    });

    it('un throw inesperado de cerrarOperacion cuenta como fallo', async () => {
      const t = armar();
      t.poner(o('a'));
      t.alCerrar(() => { throw new Error('boom'); });
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('a')] }, sinDetener);
      expect(estados(r.resultados)).toEqual(['a:fallo']);
      expect(r.resultados[0].mensaje).toBe('boom');
    });
  });

  describe('Detener', () => {
    it('termina la operación en curso y para ahí; el resto queda sinProcesar', async () => {
      const t = armar();
      ['a', 'b', 'c', 'd'].forEach(id => t.poner(o(id)));
      let detener = false;
      t.alCerrar(id => { if (id === 'b') detener = true; }); // se pide mientras b está en curso
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: ['a', 'b', 'c', 'd'].map(id => o(id)) }, {
        alAvanzar: () => {}, detener: () => detener,
      });
      expect(r.fin).toBe('detenido');
      expect(estados(r.resultados)).toEqual(['a:cerrada', 'b:cerrada', 'c:sinProcesar', 'd:sinProcesar']);
      expect(t.llamadas.map(l => l.op.idOperacion)).toEqual(['a', 'b']);
    });

    it('detener antes de empezar no cierra nada', async () => {
      const t = armar();
      t.poner(o('a'));
      const r = await t.serv.ejecutar({ marcadas: [], sinMarcar: [o('a')] }, { alAvanzar: () => {}, detener: () => true });
      expect(r.fin).toBe('detenido');
      expect(estados(r.resultados)).toEqual(['a:sinProcesar']);
      expect(t.llamadas).toEqual([]);
    });
  });
});
