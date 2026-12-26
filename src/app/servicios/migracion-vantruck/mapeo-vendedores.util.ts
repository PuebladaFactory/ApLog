/* Herramientas de la migración a Vantruck — el id legado de los vendedores: puro.
 *
 * H1 guarda los vendedores sin su `idVendedor`, y `informesVenta` y `resumenVenta` los nombran por él.
 * H0 deja la correspondencia en `_backup_mapeoIds/vendedores`: `{ entradas: { <idVendedor>: <id de documento> } }`.
 * Es un documento aparte de los trozos para que el mapeo de una corrida anterior de H0 siga valiendo. */

import { claveReferencia, DocLegado } from './mapeo-ids.util';
import { esMapa, valorLegible } from './valores-legados.util';

export const ID_MAPEO_VENDEDORES = 'vendedores';

export function armarMapeoVendedores(vendedores: readonly DocLegado[]): { entradas: Record<string, string>; bloqueos: string[] } {
  const entradas: Record<string, string> = {};
  const bloqueos: string[] = [];
  for (const { id, data } of vendedores) {
    const legado = claveReferencia(data['idVendedor']);
    const mal = (que: string) => bloqueos.push(`vendedores/${id}: su idVendedor (${valorLegible(data['idVendedor'])}) ${que}.`);
    if (!legado) mal('no es válido');
    else if (legado in entradas) mal('está repetido');
    else entradas[legado] = id;
  }
  return { entradas, bloqueos };
}

/** Id legado → id de documento. Lanza si no está o si no es una correspondencia uno a uno. */
export function leerMapeoVendedores(docsDelMapeo: readonly { id: string; data: unknown }[]): Map<string, string> {
  const donde = `_backup_mapeoIds/${ID_MAPEO_VENDEDORES}`;
  const data = docsDelMapeo.find(d => d.id === ID_MAPEO_VENDEDORES)?.data;
  if (!esMapa(data) || !esMapa(data['entradas'])) {
    throw new Error(`Mapeo de ids: falta ${donde}. H0 lo escribe desde R29. Si H0 corrió antes, hay que crearlo a mano (runbook, 4.11).`);
  }
  const mapa = new Map<string, string>();
  for (const [legado, id] of Object.entries(data['entradas'])) {
    if (claveReferencia(legado) !== legado || typeof id !== 'string' || id.trim() === '') {
      throw new Error(`Mapeo de ids: entrada inválida en ${donde} (${legado}: ${valorLegible(id)}).`);
    }
    mapa.set(legado, id);
  }
  if (new Set(mapa.values()).size !== mapa.size) throw new Error(`Mapeo de ids: ${donde} lleva dos ids al mismo vendedor.`);
  return mapa;
}
