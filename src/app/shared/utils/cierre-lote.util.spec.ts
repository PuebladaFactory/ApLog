import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { OpCerrable } from 'src/app/interfaces/cierre-lote';
import { op } from './cierre-op.fixtures';
import {
  alternarSeleccion, armarSeleccionLote, contarAvisos, podarSeleccion, preseleccionMarcadas,
  resumenMotivos, seleccionVisible,
} from './cierre-lote.util';

const MARCA = { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' };
const CERRADA = { ciclo: 'cerrada' as const, liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } };

function o(id: string, cambios: Partial<Operacion> = {}): ConId<Operacion> {
  return op({ idOperacion: id, ...cambios }) as ConId<Operacion>;
}
const ids = (xs: { idOperacion: string }[]) => xs.map(x => x.idOperacion);

describe('cierre-lote.util (bloque 6: selección y revisión)', () => {

  describe('preseleccionMarcadas', () => {
    it('preselecciona sólo las abiertas marcadas de lo visible', () => {
      const visibles = [
        o('marcada', { listaParaCerrar: MARCA }),
        o('sinMarca'),
        o('sinMarcaNull', { listaParaCerrar: null }),
        o('cerradaMarcada', { listaParaCerrar: MARCA, estado: CERRADA }),
      ];
      const { seleccion, recortadas } = preseleccionMarcadas(visibles, 100);
      expect([...seleccion]).toEqual(['marcada']);
      expect(recortadas).toBe(0);
    });

    it('respeta el tope en el orden de la pantalla y cuenta las recortadas', () => {
      const visibles = ['a', 'b', 'c', 'd'].map(id => o(id, { listaParaCerrar: MARCA }));
      const { seleccion, recortadas } = preseleccionMarcadas(visibles, 2);
      expect([...seleccion]).toEqual(['a', 'b']);
      expect(recortadas).toBe(2);
    });
  });

  describe('alternarSeleccion (el tope se aplica al tildar)', () => {
    it('tilda y destilda', () => {
      const sel = new Set<string>();
      expect(alternarSeleccion(sel, o('a'), 100)).toBe('agregada');
      expect(sel.has('a')).toBeTrue();
      expect(alternarSeleccion(sel, o('a'), 100)).toBe('quitada');
      expect(sel.size).toBe(0);
    });

    it('en el tope rechaza la siguiente y no la agrega', () => {
      const sel = new Set(['a', 'b']);
      expect(alternarSeleccion(sel, o('c'), 2)).toBe('tope');
      expect([...sel]).toEqual(['a', 'b']);
    });

    it('el tope cuenta también lo que el filtro esconde', () => {
      const sel = new Set(['oculta1', 'oculta2']);
      expect(alternarSeleccion(sel, o('visible'), 2)).toBe('tope');
    });

    it('en el tope se puede destildar', () => {
      const sel = new Set(['a', 'b']);
      expect(alternarSeleccion(sel, o('a'), 2)).toBe('quitada');
      expect(alternarSeleccion(sel, o('c'), 2)).toBe('agregada');
    });

    it('una no abierta no se tilda', () => {
      const sel = new Set<string>();
      expect(alternarSeleccion(sel, o('c', { estado: CERRADA }), 100)).toBe('noCerrable');
      expect(sel.size).toBe(0);
    });
  });

  describe('seleccionVisible (la acción vale sobre la intersección con lo visible)', () => {
    it('deja afuera lo que el filtro esconde, en el orden de la pantalla', () => {
      const sel = new Set(['b', 'oculta', 'a']);
      expect(ids(seleccionVisible(sel, [o('a'), o('b'), o('c')]))).toEqual(['a', 'b']);
    });

    it('deja afuera las que ya no están abiertas aunque sigan seleccionadas', () => {
      const sel = new Set(['a', 'b']);
      expect(ids(seleccionVisible(sel, [o('a'), o('b', { estado: CERRADA })]))).toEqual(['a']);
    });

    it('al volver a mostrarse, la oculta vuelve a contar', () => {
      const sel = new Set(['a', 'b']);
      expect(seleccionVisible(sel, [o('a')]).length).toBe(1);
      expect(seleccionVisible(sel, [o('a'), o('b')]).length).toBe(2);
    });
  });

  describe('podarSeleccion (otra emisión del mismo rango)', () => {
    it('saca las que se cerraron o desaparecieron y no agrega nada', () => {
      const sel = new Set(['abierta', 'seCerro', 'desaparecio']);
      const periodo = [o('abierta'), o('seCerro', { estado: CERRADA }), o('nueva', { listaParaCerrar: MARCA })];
      expect([...podarSeleccion(sel, periodo)]).toEqual(['abierta']);
    });
  });

  describe('armarSeleccionLote (la salida de la revisión)', () => {
    const cerrable = (id: string, marcada: boolean): OpCerrable => ({
      op: o(id, marcada ? { listaParaCerrar: MARCA } : {}), avisos: [],
    });
    const marcadas = [cerrable('m1', true), cerrable('m2', true)];
    const sinMarcar = [cerrable('s1', false), cerrable('s2', false)];

    it('separa por el grupo por el que entraron y respeta los destildes', () => {
      const tildadas = new Set(['m1', 's1', 's2']);
      const r = armarSeleccionLote(marcadas, sinMarcar, tildadas, true);
      expect(ids(r.marcadas.map(x => x))).toEqual(['m1']);
      expect(ids(r.sinMarcar)).toEqual(['s1', 's2']);
    });

    it('sin el tilde del grupo, ninguna sin marcar entra, aunque esté tildada', () => {
      const tildadas = new Set(['m1', 'm2', 's1', 's2']);
      const r = armarSeleccionLote(marcadas, sinMarcar, tildadas, false);
      expect(ids(r.marcadas)).toEqual(['m1', 'm2']);
      expect(r.sinMarcar).toEqual([]);
    });
  });

  describe('resúmenes de la revisión', () => {
    it('contarAvisos: sólo los presentes, con su cantidad', () => {
      const c = (avisos: OpCerrable['avisos']): OpCerrable => ({ op: o('x'), avisos });
      expect(contarAvisos([c(['sinKm', 'sinDocumentacion']), c(['sinKm']), c([])])).toEqual([
        { aviso: 'sinKm', cantidad: 2 },
        { aviso: 'sinDocumentacion', cantidad: 1 },
      ]);
    });

    it('resumenMotivos: "3 sin valores · 1 ya tiene informe"', () => {
      expect(resumenMotivos({ informeOpExistente: 1, sinValores: 3 })).toBe('3 sin valores · 1 ya tiene informe');
      expect(resumenMotivos({})).toBe('');
    });
  });
});
