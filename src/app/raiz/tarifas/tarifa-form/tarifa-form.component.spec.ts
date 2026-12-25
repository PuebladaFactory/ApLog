import { FormBuilder } from '@angular/forms';
import Swal from 'sweetalert2';
import { ConIdType } from 'src/app/interfaces/conId';
import { CategoriaTarifa, Seccion, Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaFormData } from 'src/app/servicios/tarifario/tarifa-factory.service';
import { linajeDe } from 'src/app/shared/utils/vigencia-tarifa.util';
import { TarifaFormComponent } from './tarifa-form.component';

const categoria = (orden: number): CategoriaTarifa => ({ orden, nombre: `Cat ${orden}`, aCobrar: orden * 100, aPagar: orden * 80 });
const seccion = (orden: number, nombre: string | null, ordenes: number[]): Seccion<CategoriaTarifa> =>
  ({ orden, nombre, categorias: ordenes.map(categoria) });

function tarifa(n: number, nivel: 'general' | 'personalizada', secciones: Seccion<CategoriaTarifa>[]): ConIdType<Tarifa> {
  return {
    id: `t${n}`, type: 'added', idTarifa: `t${n}`, nivel, idEntidadDueño: nivel === 'general' ? null : 'c1',
    nombre: nivel === 'general' ? 'General' : 'Reparto', modoTarifacion: 'categoria',
    kmDistancia: nivel === 'general' ? { primerSector: 50, sectoresSiguientes: 10 } : null,
    secciones, acompanianteACobrar: 1, acompanianteAPagar: 1, usaValoresProveedor: false,
    activo: true, vigenciaDesde: `2025-0${n}-01`, versionAnteriorId: n > 1 ? `t${n - 1}` : null,
  } as ConIdType<Tarifa>;
}

/** El form abierto sobre la última de `versiones` ('editar'), sobre ella como plantilla
 *  ('duplicar') o sin ninguna ('nueva'). */
function abrir(nivel: 'general' | 'personalizada', versiones: ConIdType<Tarifa>[], modo: 'editar' | 'duplicar' | 'nueva' = 'editar') {
  const tarifario = {
    getLinaje: (id: string) => linajeDe(versiones, id),
    getTarifasPersonalizadasCabeza: () => [],
  };
  const c = new TarifaFormComponent(new FormBuilder(), { puede: () => true } as never, tarifario as never);
  c.nivel = nivel;
  c.idEntidadDueño = nivel === 'general' ? null : 'c1';
  const ultima = versiones[versiones.length - 1];
  if (modo === 'editar') c.tarifa = ultima;
  if (modo === 'duplicar') c.tarifaPlantilla = ultima;
  c.ngOnInit();
  return c;
}

async function guardar(c: TarifaFormComponent): Promise<Seccion<CategoriaTarifa>[]> {
  let emitido: TarifaFormData | undefined;
  c.guardar.subscribe(d => emitido = d);
  await c.onSubmit();
  return emitido!.secciones;
}

const nombrar = (c: TarifaFormComponent, si: number, i: number, nombre: string) =>
  c.categoriasDe(si).at(i).get('nombre')!.setValue(nombre);
const pares = (secciones: Seccion<CategoriaTarifa>[]) =>
  secciones.map(s => [s.orden, s.categorias.map(k => `${k.orden}:${k.nombre}`)]);

describe('TarifaFormComponent — el orden es identidad', () => {
  const UNO_A_SIETE = [1, 2, 3, 4, 5, 6, 7];
  const general = () => tarifa(1, 'general', [seccion(0, null, UNO_A_SIETE)]);

  beforeEach(() => { spyOn(Swal, 'fire').and.resolveTo({ isConfirmed: true } as never); });

  it('editar una 1 a 7 sin tocar nada deja los mismos órdenes', async () => {
    const c = abrir('general', [general()]);
    expect(c.hayCambios()).toBeFalse();
    expect(pares(await guardar(c))).toEqual(pares(general().secciones));
  });

  it('quitar la del medio no renumera las demás', async () => {
    const c = abrir('general', [general()]);
    await c.quitarCategoria(0, 3);
    expect((await guardar(c))[0].categorias.map(k => `${k.orden}:${k.nombre}`))
      .toEqual(['1:Cat 1', '2:Cat 2', '3:Cat 3', '5:Cat 5', '6:Cat 6', '7:Cat 7']);
  });

  it('agregar: el máximo más uno', async () => {
    const c = abrir('general', [general()]);
    c.agregarCategoria(0);
    nombrar(c, 0, 7, 'Nueva');
    expect((await guardar(c))[0].categorias.map(k => k.orden)).toEqual([...UNO_A_SIETE, 8]);
  });

  it('duplicar una categoría: la copia va al lado, con orden propio', async () => {
    const c = abrir('general', [general()]);
    c.duplicarCategoria(0, 1);
    expect((await guardar(c))[0].categorias.slice(0, 4).map(k => `${k.orden}:${k.nombre}`))
      .toEqual(['1:Cat 1', '2:Cat 2', '8:Cat 2 (copia)', '3:Cat 3']);
  });

  it('quitar la última y agregar en la edición siguiente: no reusa su orden', async () => {
    const primera = abrir('general', [general()]);
    await primera.quitarCategoria(0, 6);
    const v2 = tarifa(2, 'general', await guardar(primera));
    expect(v2.secciones[0].categorias.map(k => k.orden)).toEqual([1, 2, 3, 4, 5, 6]);

    const segunda = abrir('general', [{ ...general(), activo: false }, v2]);
    segunda.agregarCategoria(0);
    nombrar(segunda, 0, 6, 'Nueva');
    expect((await guardar(segunda))[0].categorias.map(k => k.orden)).toEqual([1, 2, 3, 4, 5, 6, 8]);
  });

  it('dos secciones: cada una conserva lo suyo, y duplicar o agregar una le da orden nuevo', async () => {
    const v1 = tarifa(1, 'personalizada', [seccion(1, 'Zona A', [1, 2]), seccion(2, 'Zona B', [1, 2, 3])]);
    expect(pares(await guardar(abrir('personalizada', [v1])))).toEqual(pares(v1.secciones));

    const c = abrir('personalizada', [v1]);
    c.agregarCategoria(0);
    nombrar(c, 0, 2, 'Nueva');
    c.duplicarSeccion(0);
    expect((await guardar(c)).map(s => [s.orden, s.nombre, s.categorias.map(k => k.orden)])).toEqual([
      [1, 'Zona A', [1, 2, 3]], [3, 'Zona A (copia)', [0, 1, 2]], [2, 'Zona B', [1, 2, 3]],
    ]);

    const sinA = abrir('personalizada', [v1]);
    await sinA.quitarSeccion(0);
    expect(pares(await guardar(sinA))).toEqual(pares([v1.secciones[1]]));
  });

  it('tarifa nueva: por posición, desde 0', async () => {
    const c = abrir('general', [], 'nueva');
    c.agregarCategoria(0);
    nombrar(c, 0, 0, 'Uno');
    nombrar(c, 0, 1, 'Dos');
    c.form.get('kmSectoresSiguientes')!.setValue(10);
    expect(pares(await guardar(c))).toEqual([[0, ['0:Uno', '1:Dos']]]);
  });

  it('duplicar una tarifa da una nueva: por posición, desde 0', async () => {
    const v1 = tarifa(1, 'personalizada', [seccion(1, 'Zona A', [1, 3]), seccion(4, 'Zona B', [2])]);
    expect((await guardar(abrir('personalizada', [v1], 'duplicar'))).map(s => [s.orden, s.categorias.map(k => k.orden)]))
      .toEqual([[0, [0, 1]], [1, [0]]]);
  });
});
