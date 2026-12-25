/* Herramientas de la migración a Vantruck — H9, los archivos de los legajos (RD20): puro.
 *
 * Junta las imágenes de los legajos que se migran y calcula a dónde va cada una en Storage:
 * `legajos/{id de documento del chofer}/{último segmento de la URL, decodificado}`. El destino
 * sale sólo de los datos, sin timestamp: así un archivo no se copia dos veces y H2 vuelve a
 * calcular el mismo para buscar su fila en `_backup_archivosLegajos`. */

import { idArchivo } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { esMapa, LectorLegado, valorLegible } from './valores-legados.util';

export const COLECCION_ARCHIVOS = '_backup_archivosLegajos';
export const HOST_ORIGEN = 'res.cloudinary.com';

/** Una fila de `_backup_archivosLegajos`: un documento por archivo, con id `idArchivo(path)`. */
export interface FilaArchivo {
  urlOrigen: string;
  path: string;
  estado: 'copiado' | 'noCopiable';
  /** La URL de descarga de Storage. null si no se pudo copiar. */
  url: string | null;
  /** La respuesta del origen. null si el archivo ya estaba en Storage. */
  codigoHttp: number | null;
  contentType: string | null;
  bytes: number | null;
}

export interface ArchivoLegajo {
  id: string;
  path: string;
  url: string;
  /** Dónde aparece, para los mensajes. */
  donde: string;
}

/** El path de destino de una URL, o el motivo por el que no se puede calcular. */
export function destinoDeArchivo(idDocChofer: string, url: unknown): { path: string } | { motivo: string } {
  if (typeof url !== 'string' || url.trim() === '') return { motivo: `sin URL (${valorLegible(url)})` };
  let partes: URL;
  try {
    partes = new URL(url);
  } catch {
    return { motivo: `URL inválida (${valorLegible(url)})` };
  }
  if (partes.protocol !== 'https:' || partes.hostname !== HOST_ORIGEN) {
    return { motivo: `la URL no es https de ${HOST_ORIGEN} (${valorLegible(url)})` };
  }
  let nombre = partes.pathname.split('/').pop() ?? '';
  try {
    nombre = decodeURIComponent(nombre);
  } catch {
    // Un "%" mal formado: queda como está.
  }
  // Las reglas de Storage admiten un solo segmento después del chofer.
  if (nombre.trim() === '' || nombre === '.' || nombre === '..' || nombre.includes('/')) {
    return { motivo: `la URL no da un nombre de archivo válido (${valorLegible(url)})` };
  }
  return { path: `legajos/${idDocChofer}/${nombre}` };
}

/** Lo que impide leer `legajos` como modelo viejo. Lo usan H9 y H2. */
export function precondicionesLegajos(legajos: readonly DocLegado[]): string[] {
  if (legajos.length === 0) return ['legajos está vacía.'];
  const migrados = legajos.filter(d =>
    typeof d.data['idChofer'] === 'string'
    || (Array.isArray(d.data['documentacion']) && d.data['documentacion'].some(e => esMapa(e) && 'idCategoria' in e)));
  return migrados.length === 0 ? [] : [
    `legajos: ${migrados.length} documentos ya parecen migrados (por ejemplo ${migrados[0].id}). Esta herramienta lee el modelo viejo.`,
  ];
}

export interface ArchivosJuntados {
  archivos: ArchivoLegajo[];
  /** Imágenes en los legajos que se migran, con repetidas. */
  entradas: number;
  legajos: number;
  legajosFuera: number;
  avisos: string[];
  bloqueos: string[];
}

export function juntarArchivos(legajos: readonly DocLegado[], mapeo: MapeoIds): ArchivosJuntados {
  const avisos: string[] = [];
  const bloqueos: string[] = [];
  const porPath = new Map<string, ArchivoLegajo>();
  let entradas = 0;
  let legajosFuera = 0;

  for (const legajo of legajos) {
    const chofer = mapeo.resolver('chofer', legajo.data['idChofer']);
    if (chofer.estado !== 'resuelto') {
      legajosFuera++;
      continue;
    }
    const lector = new LectorLegado(legajo.data, `legajos/${legajo.id}`, avisos);
    for (const documento of lector.mapas('documentacion')) {
      for (const imagen of documento.lector.mapas('imagenes')) {
        entradas++;
        const donde = `legajos/${legajo.id}: documentacion[${documento.posicion}].imagenes[${imagen.posicion}]`;
        const url = imagen.lector.data['url'];
        const destino = destinoDeArchivo(chofer.id, url);
        if ('motivo' in destino) {
          bloqueos.push(`${donde}: ${destino.motivo}.`);
          continue;
        }
        const { path } = destino;
        const anterior = porPath.get(path);
        if (!anterior) {
          porPath.set(path, { id: idArchivo(path), path, url: url as string, donde });
        } else if (anterior.url !== url) {
          bloqueos.push(`${donde}: su URL y la de ${anterior.donde} son distintas y dan el mismo destino (${path}).`);
        }
      }
    }
  }

  const archivos = [...porPath.values()];
  for (const a of archivos) {
    if (!/\.[^.]+$/.test(a.path.split('/').pop() ?? '')) {
      avisos.push(`${a.donde}: "${a.path}" no tiene extensión, y la vista previa la necesita.`);
    }
  }
  return { archivos, entradas, legajos: legajos.length - legajosFuera, legajosFuera, avisos, bloqueos };
}

/** Corre `tarea` sobre cada elemento, con hasta `tope` a la vez. Devuelve los resultados en el
 *  orden de entrada. Si una tarea lanza, no empieza ninguna más y se lanza ese error. */
export async function enParalelo<T, R>(
  elementos: readonly T[],
  tope: number,
  tarea: (elemento: T, indice: number) => Promise<R>,
): Promise<R[]> {
  const salida = new Array<R>(elementos.length);
  let siguiente = 0;
  let cortado = false;
  const trabajador = async (): Promise<void> => {
    while (!cortado && siguiente < elementos.length) {
      const i = siguiente++;
      try {
        salida[i] = await tarea(elementos[i], i);
      } catch (e) {
        cortado = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(tope, elementos.length) }, trabajador));
  return salida;
}
