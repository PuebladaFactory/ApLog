import { increment, Timestamp } from '@angular/fire/firestore';
import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { problemasDelPlan } from './validacion-plan.util';

const ok = (id: string, data: unknown = { a: 1 }): EscrituraBatch => ({ coleccion: 'choferes', id, data, modo: 'reemplazar' });

describe('problemasDelPlan — validación del plan antes de escribir (H0)', () => {
  it('un plan limpio no tiene problemas, con Timestamp, FieldValue, null y anidados', () => {
    const plan: EscrituraBatch[] = [
      ok('a', { n: 0, t: 'x', nulo: null, lista: [1, { b: 2 }], ts: Timestamp.fromMillis(0), inc: increment(1) }),
      { coleccion: 'choferes', id: 'b', data: null, modo: 'eliminar' },
    ];
    expect(problemasDelPlan(plan)).toEqual([]);
  });

  it('NaN anidado: dice colección, id y ruta', () => {
    const p = problemasDelPlan([ok('x1', { valores: { cliente: { total: NaN } } })]);
    expect(p).toEqual([{ coleccion: 'choferes', id: 'x1', ruta: 'valores.cliente.total', motivo: 'NaN' }]);
  });

  it('Infinity y -Infinity', () => {
    const p = problemasDelPlan([ok('x', { a: Infinity, b: [-Infinity] })]);
    expect(p.map(x => [x.ruta, x.motivo])).toEqual([['a', 'Infinity'], ['b[0]', '-Infinity']]);
  });

  it('undefined en un arreglo y como valor de un campo', () => {
    const p = problemasDelPlan([ok('x', { lista: [1, undefined, { c: undefined }], d: undefined })]);
    expect(p.map(x => x.ruta)).toEqual(['lista[1]', 'lista[2].c', 'd']);
    expect(p.every(x => x.motivo === 'undefined')).toBeTrue();
  });

  it('ids inválidos: vacío, "undefined", "null", con barra, "..", reservado y no texto', () => {
    const malos: unknown[] = ['', '  ', 'undefined', 'null', 'a/b', '..', '__x__', undefined, 12];
    // Una colección por caso: si no, "undefined" y el id undefined chocarían como duplicados.
    const p = problemasDelPlan(malos.map((id, i) => ({ coleccion: `c${i}`, id: id as string, data: {}, modo: 'crear' as const })));
    expect(p.length).toBe(malos.length);
    expect(p.find(x => x.id === 'a/b')!.motivo).toContain('"/"');
  });

  it('una colección con barra también es un problema', () => {
    const p = problemasDelPlan([{ coleccion: 'a/b', id: 'x', data: {}, modo: 'crear' }]);
    expect(p[0].motivo).toContain('colección');
  });

  it('dos escrituras sobre el mismo documento, aunque una sea eliminar', () => {
    const p = problemasDelPlan([
      ok('mismo'),
      { coleccion: 'otra', id: 'mismo', data: {}, modo: 'crear' },
      { coleccion: 'choferes', id: 'mismo', data: null, modo: 'eliminar' },
    ]);
    expect(p.length).toBe(1);
    expect(p[0]).toEqual(jasmine.objectContaining({ coleccion: 'choferes', id: 'mismo', ruta: '' }));
    expect(p[0].motivo).toContain('escrituras 1 y 3');
  });

  it('un modo que escribe sin objeto de datos', () => {
    const p = problemasDelPlan([ok('x', null), ok('y', [1, 2])]);
    expect(p.length).toBe(2);
  });

  it('el borrado no mira los datos', () => {
    expect(problemasDelPlan([{ coleccion: 'c', id: 'x', data: { a: NaN }, modo: 'eliminar' }])).toEqual([]);
  });
});
