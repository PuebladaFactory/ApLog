/* Herramientas de la migración a Vantruck (runbook, "Herramientas por construir", H0).
 * Guarda de acceso: puro, sin Firebase ni sesión. Entra proyecto, rol y modo; sale el
 * motivo del rechazo, o null si se permite.
 *
 * Es una lista de PERMITIDOS, no de prohibidos: un proyecto o un rol que no figura acá
 * queda rechazado. pf-logistics figura sólo para dar un mensaje más claro. */

import { RolUsuario } from 'src/app/interfaces/usuario';

export type ModoHerramienta = 'simular' | 'ejecutar';

export const PROYECTO_DESTINO = 'vantruck-logistics';
export const PROYECTO_DEMO = 'demoapplog';
export const PROYECTO_PRODUCCION_VIEJA = 'pf-logistics';

/** Proyecto → modos permitidos para el rol `dev`. Ningún otro rol entra. */
const MODOS_POR_PROYECTO: Readonly<Record<string, readonly ModoHerramienta[]>> = {
  // El destino: lo que existe para esto.
  [PROYECTO_DESTINO]: ['simular', 'ejecutar'],
  // Demo ya está en el modelo nuevo y sus colecciones se llaman igual que las que se
  // migran: ejecutar pisaría datos buenos. Sólo se prueban la pantalla y la simulación.
  [PROYECTO_DEMO]: ['simular'],
};

export function rechazoAcceso(
  proyecto: string,
  rol: RolUsuario | null | undefined,
  modo: ModoHerramienta,
): string | null {
  if (proyecto === PROYECTO_PRODUCCION_VIEJA) {
    return `Bloqueado: ${PROYECTO_PRODUCCION_VIEJA} es la producción del modelo viejo. ` +
      'Las herramientas de la migración no corren ahí, tampoco para simular.';
  }
  const modos = Object.prototype.hasOwnProperty.call(MODOS_POR_PROYECTO, proyecto)
    ? MODOS_POR_PROYECTO[proyecto]
    : null;
  if (!modos) {
    return `Bloqueado: el proyecto "${proyecto}" no está entre los permitidos ` +
      `(${PROYECTO_DESTINO} para simular y ejecutar, ${PROYECTO_DEMO} sólo para simular).`;
  }
  if (rol !== 'dev') {
    return 'Bloqueado: las herramientas de la migración requieren rol dev.';
  }
  if (!modos.includes(modo)) {
    return `Bloqueado: en ${proyecto} sólo se puede simular. Ejecutar pisaría datos del modelo nuevo.`;
  }
  return null;
}
