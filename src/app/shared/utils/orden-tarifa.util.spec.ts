import { asignarOrdenes, SeccionConOrden } from './orden-tarifa.util';

const seccion = (orden: number, ...categorias: number[]): SeccionConOrden => ({ orden, categorias: categorias.map(o => ({ orden: o })) });

describe('asignarOrdenes', () => {
  it('sin linaje: por posición, desde 0', () => {
    expect(asignarOrdenes([{ orden: null, categorias: [null, null] }, { orden: null, categorias: [null] }], []))
      .toEqual([{ orden: 0, categorias: [0, 1] }, { orden: 1, categorias: [0] }]);
  });

  it('conserva los que ya tienen, con huecos y en cualquier posición', () => {
    expect(asignarOrdenes([{ orden: 4, categorias: [7, 2, 5] }, { orden: 1, categorias: [3] }], [[seccion(1, 3), seccion(4, 2, 5, 7)]]))
      .toEqual([{ orden: 4, categorias: [7, 2, 5] }, { orden: 1, categorias: [3] }]);
  });

  it('una agregada toma el máximo de todo el linaje más uno, no el de la última versión', () => {
    expect(asignarOrdenes([{ orden: 0, categorias: [1, null, 2, null] }], [[seccion(0, 1, 2, 9)], [seccion(0, 1, 2)]]))
      .toEqual([{ orden: 0, categorias: [1, 10, 2, 11] }]);
  });

  it('el máximo de las categorías es el de su sección', () => {
    expect(asignarOrdenes([{ orden: 1, categorias: [1, null] }, { orden: 2, categorias: [1, null] }], [[seccion(1, 1), seccion(2, 1, 2, 3)]]))
      .toEqual([{ orden: 1, categorias: [1, 2] }, { orden: 2, categorias: [1, 4] }]);
  });

  it('una sección agregada no reusa el orden de una que se quitó', () => {
    expect(asignarOrdenes([{ orden: 1, categorias: [1] }, { orden: null, categorias: [null, null] }], [[seccion(1, 1), seccion(2, 1, 2)], [seccion(1, 1)]]))
      .toEqual([{ orden: 1, categorias: [1] }, { orden: 3, categorias: [0, 1] }]);
  });
});
