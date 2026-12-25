import { Injectable, inject } from '@angular/core';
import { Storage, getDownloadURL, getMetadata, ref, uploadBytes } from '@angular/fire/storage';

/** Lo que Storage dice de un archivo que existe. */
export interface MetadatosArchivo {
  bytes: number;
  contentType: string | null;
  /** La URL de la que se copió, si lo subió H9; si no, null. */
  urlOrigen: string | null;
}

/** La respuesta del origen (Cloudinary). */
export interface RespuestaOrigen {
  codigo: number;
  contentType: string | null;
  /** El content-length, si vino. */
  bytes: number | null;
}

/** El acceso a Storage y a la red que usa H9. Es una interfaz para que los specs no los toquen. */
export interface ArchivosMigracion {
  /** null si el archivo no existe. Cualquier otro error de Storage se lanza. */
  metadatos(path: string): Promise<MetadatosArchivo | null>;
  urlDescarga(path: string): Promise<string>;
  subir(path: string, contenido: Blob, contentType: string | null, urlOrigen: string): Promise<void>;
  /** HEAD. Lanza si no hubo respuesta. */
  cabecera(url: string): Promise<RespuestaOrigen>;
  /** GET. `contenido` es null si la respuesta no es 2xx. Lanza si no hubo respuesta. */
  descargar(url: string): Promise<RespuestaOrigen & { contenido: Blob | null }>;
  esperar(ms: number): Promise<void>;
}

export function codigoDeError(e: unknown): string {
  const codigo = (e as { code?: unknown } | null)?.code;
  return typeof codigo === 'string' ? codigo : '';
}

/** null sólo si el archivo no existe: un error de permisos o de red NO es "no existe", y
 *  tomarlo así haría copiar todo de nuevo. */
export async function nuloSiNoExiste<T>(leer: () => Promise<T>): Promise<T | null> {
  try {
    return await leer();
  } catch (e) {
    if (codigoDeError(e) === 'storage/object-not-found') return null;
    throw e;
  }
}

function respuestaDe(r: Response): RespuestaOrigen {
  const largo = r.headers.get('content-length');
  return {
    codigo: r.status,
    contentType: r.headers.get('content-type'),
    bytes: largo !== null && /^\d+$/.test(largo) ? Number(largo) : null,
  };
}

/** El acceso real. No usa `StorageArchivosService.subir`: agrega un timestamp al nombre, y H9
 *  necesita un destino que se pueda recalcular. */
@Injectable({ providedIn: 'root' })
export class ArchivosMigracionService implements ArchivosMigracion {
  private storage = inject(Storage);

  metadatos(path: string): Promise<MetadatosArchivo | null> {
    return nuloSiNoExiste(async () => {
      const m = await getMetadata(ref(this.storage, path));
      return {
        bytes: m.size,
        contentType: m.contentType ?? null,
        urlOrigen: m.customMetadata?.['urlOrigen'] ?? null,
      };
    });
  }

  urlDescarga(path: string): Promise<string> {
    return getDownloadURL(ref(this.storage, path));
  }

  async subir(path: string, contenido: Blob, contentType: string | null, urlOrigen: string): Promise<void> {
    await uploadBytes(ref(this.storage, path), contenido, {
      ...(contentType ? { contentType } : {}),
      customMetadata: { urlOrigen },
    });
  }

  // `no-store`: si el navegador ya mostró la imagen en un <img>, la copia de su caché no trae
  // los encabezados de CORS y el fetch fallaría.
  async cabecera(url: string): Promise<RespuestaOrigen> {
    return respuestaDe(await fetch(url, { method: 'HEAD', cache: 'no-store' }));
  }

  async descargar(url: string): Promise<RespuestaOrigen & { contenido: Blob | null }> {
    const r = await fetch(url, { cache: 'no-store' });
    return { ...respuestaDe(r), contenido: r.ok ? await r.blob() : null };
  }

  esperar(ms: number): Promise<void> {
    return new Promise(resolver => setTimeout(resolver, ms));
  }
}
