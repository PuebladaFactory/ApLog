/* Herramientas de la migración a Vantruck — la bitácora de ejecuciones (H0): puro.
 *
 * Vive en `_backup_bitacora`, un documento por ejecución. Viaja en el punto de control, así
 * que dice en qué estado quedó una base restaurada.
 *
 * Estados:
 * - 'iniciada': se escribe ANTES del primer lote. Si queda así, la ejecución empezó a
 *   escribir y no se sabe hasta dónde llegó: falló un lote, se cerró la pestaña o se cortó
 *   la conexión. La base quedó a medias. Si falló un lote, `escriturasHechas` dice hasta dónde;
 * - 'terminada': escribió todo y la verificación dio bien;
 * - 'fallida': escribió todo y la verificación encontró diferencias.
 *
 * Una simulación no escribe en la bitácora. */

import { HerramientaMigracion } from './herramienta-migracion';

export const COLECCION_BITACORA = '_backup_bitacora';

export type EstadoEjecucion = 'iniciada' | 'terminada' | 'fallida';

export interface EntradaBitacora {
  herramienta: string;
  /** ISO UTC. */
  inicio: string;
  /** ISO UTC, o null mientras está 'iniciada'. */
  fin: string | null;
  estado: EstadoEjecucion;
  conteos: Record<string, number>;
  email: string;
  proyecto: string;
  /** Cuántas escrituras quedaron hechas. Sólo si falló un commit; las corridas anteriores al
   *  campo no lo tienen. */
  escriturasHechas?: number;
}

export const MENSAJE_RESTAURAR = 'restaurá el punto de control anterior';

/** La corrida más reciente de una herramienta (por `inicio`), o null si nunca corrió. */
export function ultimaCorrida(herramienta: string, entradas: readonly EntradaBitacora[]): EntradaBitacora | null {
  let ultima: EntradaBitacora | null = null;
  for (const e of entradas) {
    if (e.herramienta !== herramienta) continue;
    if (!ultima || e.inicio > ultima.inicio) ultima = e;
  }
  return ultima;
}

/** Los motivos por los que la bitácora impide ejecutar esta herramienta (vacío si nada).
 *  Una no reejecutable se bloquea con CUALQUIER corrida anterior, también 'fallida': escribió
 *  todo y la verificación encontró diferencias, así que volver a correrla leería su propia
 *  salida. */
export function bloqueosPorBitacora(
  herramienta: Pick<HerramientaMigracion, 'id' | 'dependeDe' | 'reejecutable'>,
  entradas: readonly EntradaBitacora[],
): string[] {
  const bloqueos: string[] = [];
  for (const dep of herramienta.dependeDe) {
    const u = ultimaCorrida(dep, entradas);
    if (!u) bloqueos.push(`Depende de ${dep}, que no corrió en esta base.`);
    else if (u.estado !== 'terminada') bloqueos.push(`Depende de ${dep}, cuya última corrida quedó '${u.estado}'.`);
  }
  if (!herramienta.reejecutable) {
    const u = ultimaCorrida(herramienta.id, entradas);
    if (u) {
      bloqueos.push(`${herramienta.id} no es reejecutable y su última corrida quedó '${u.estado}': ${MENSAJE_RESTAURAR}.`);
    }
  }
  return bloqueos;
}
