/** El `orden` de las secciones y categorías de una tarifa: puro.
 *
 *  El orden es IDENTIDAD, no posición. Lo guardan los vehículos
 *  (`Vehiculo.categoria.catOrden`) y las referencias de las operaciones
 *  (`RefTarifaAplicada.seccion` / `.categoria`; ver refReapuntada, que además
 *  exige el mismo nombre). Por eso, dentro de un linaje:
 *   - una sección o categoría conserva su orden de una versión a la otra;
 *   - una agregada toma el máximo usado en TODO el linaje más uno: el de una
 *     que se quitó, aunque haya sido la última, no se vuelve a usar;
 *   - quitar una no renumera las demás (quedan huecos).
 *  La posición en pantalla es la del array y no cambia el orden. */

/** Lo que hace falta de una sección ya guardada (Tarifa la cumple). */
export interface SeccionConOrden {
  orden: number;
  categorias: { orden: number }[];
}

/** Una sección del form. `null`: agregada en esta edición, todavía sin orden. */
export interface SeccionSinResolver {
  orden: number | null;
  categorias: (number | null)[];
}

export interface OrdenesSeccion {
  orden: number;
  categorias: number[];
}

/** Completa los `null` con el máximo de `usados` y de los propios más uno, en
 *  el orden en que aparecen. Sin ninguno usado empieza en 0. */
function completar(ordenes: (number | null)[], usados: number[]): number[] {
  let siguiente = Math.max(-1, ...usados, ...ordenes.filter((o): o is number => o !== null)) + 1;
  return ordenes.map(o => o ?? siguiente++);
}

/** Los órdenes de la versión que se va a guardar. `linaje`: las secciones de
 *  cada versión del linaje, activas e inactivas; vacío en una tarifa nueva,
 *  que queda numerada por posición desde 0. El orden de una categoría es
 *  relativo a su sección, así que el máximo se busca en las secciones del
 *  linaje con el mismo orden: las de una sección agregada empiezan en 0. */
export function asignarOrdenes(secciones: SeccionSinResolver[], linaje: SeccionConOrden[][]): OrdenesSeccion[] {
  const usadas = linaje.flat();
  const ordenes = completar(secciones.map(s => s.orden), usadas.map(s => s.orden));
  return secciones.map((s, si) => ({
    orden: ordenes[si],
    categorias: completar(
      s.categorias,
      usadas.filter(u => u.orden === ordenes[si]).flatMap(u => u.categorias.map(c => c.orden)),
    ),
  }));
}
