/* Tipo de un archivo a partir de su URL, para decidir la vista previa.
 *
 * La extensión se saca del PATH de la URL, decodificado y sin query ni fragmento: una URL de
 * Firebase Storage termina en `?alt=media&token=…` y lleva las barras del path codificadas
 * (`/o/legajos%2F<id>%2Ffoto.jpg`), así que mirar el final del texto no sirve. Una de
 * Cloudinary termina en la extensión y da lo mismo por los dos caminos. */

export type TipoArchivo = 'imagen' | 'pdf' | 'otro';

const EXTENSIONES_IMAGEN: readonly string[] = ['jpg', 'jpeg', 'png', 'gif'];

/** El path de la URL. Un texto que no es una URL absoluta se toma como path. */
function pathDe(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split(/[?#]/)[0];
  }
}

/** Decodifica el path; si tiene un `%` mal formado, lo deja como está. */
function decodificar(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** La extensión en minúsculas y sin el punto, o '' si el archivo no tiene. */
export function extensionDeUrl(url: string | null | undefined): string {
  const nombre = decodificar(pathDe((url ?? '').trim())).split('/').pop() ?? '';
  const punto = nombre.lastIndexOf('.');
  return punto === -1 ? '' : nombre.slice(punto + 1).toLowerCase();
}

export function tipoArchivoDeUrl(url: string | null | undefined): TipoArchivo {
  const extension = extensionDeUrl(url);
  if (EXTENSIONES_IMAGEN.includes(extension)) return 'imagen';
  return extension === 'pdf' ? 'pdf' : 'otro';
}
