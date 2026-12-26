/* Base sintética de los specs de H9 y H2: legajos del modelo viejo y dobles. Ningún dato real. */

import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { ArchivosMigracion, MetadatosArchivo, RespuestaOrigen } from './archivos-migracion.service';
import { EntradaMapeo, TipoMapeo } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';

export type Doc = Record<string, unknown>;
export type Base = Record<string, Record<string, Doc>>;

export const URL_BASE = 'https://res.cloudinary.com/cuenta/image/upload/v1/';
export const imagen = (archivo: string, nombre = archivo): Doc => ({ nombre, url: URL_BASE + archivo });
export const documentacion = (titulo: string, fechaVto: unknown, imagenes: unknown[] = [], extra: Doc = {}): Doc => ({
  titulo, fechaVto, sinVto: fechaVto === null, imagenes,
  estado: { enFecha: true, porVencer: false, vacio: false, vencido: false }, ...extra,
});
export const legajo = (idChofer: unknown, docs: unknown, extra: Doc = {}): Doc => ({
  idLegajo: 1, idChofer, documentacion: docs, visible: true, id: 'x', type: 'added',
  estadoGral: { enFecha: true, porVencer: false, vacio: false, vencido: false }, ...extra,
});

/** ch1 y ch2 existen; 2900 es un recreado; 2999 no resuelve. */
export function base(): Base {
  return {
    legajos: {
      l1: legajo(2001, [
        documentacion('DNI', null, [imagen('dni%201.jpg', 'frente'), imagen('dni%201.jpg', 'dorso')]),
        documentacion('Licencia', '2027-06-30', [imagen('lic.pdf')]),
      ]),
      l2: legajo(2002, [], { visible: false }),
      l3: legajo(2900, [documentacion('Seguro', '2026-12-01', [imagen('seg.png')])]),
      l4: legajo(2999, [documentacion('Seguro', '2026-12-01', [imagen('fuera.png')])]),
    },
    choferes: { ch1: {}, ch2: {}, mig_chofer_2900: {} },
    categoriasDocumentacion: {},
    _backup_archivosLegajos: {},
  };
}

export async function cargarMapeo(): Promise<MapeoIds> {
  const chofer: EntradaMapeo[] = [
    { legado: '2001', id: 'ch1' }, { legado: '2002', id: 'ch2' },
    { legado: '2900', id: 'mig_chofer_2900', recreado: { idOperacionFuente: 'op1' } },
  ];
  const entradas: Record<TipoMapeo, EntradaMapeo[]> = { cliente: [], chofer, proveedor: [], operacion: [] };
  return new MapeoIds({
    idCorrida: 'c', fechaReferencia: '2026-12-25', instante: '', trozos: 1, conteos: {},
    entradasPorTipo: { cliente: 0, chofer: 3, proveedor: 0, operacion: 0 },
  }, entradas);
}

export const lector = (b: Base) => async (c: string) =>
  Object.entries(b[c] ?? {}).map(([id, data]) => ({ id, data: structuredClone(data) }));

/** Una clave con punto escribe sobre su camino, como `update` de Firestore. */
function actualizar(doc: Doc, data: Doc): void {
  for (const [clave, valor] of Object.entries(data)) {
    const partes = clave.split('.');
    const ultima = partes.pop() as string;
    partes.reduce((nodo, p) => (nodo[p] ??= {}) as Doc, doc)[ultima] = valor;
  }
}

export function aplicar(b: Base, escrituras: EscrituraBatch[]): void {
  for (const e of escrituras) {
    b[e.coleccion] ??= {};
    if (e.modo === 'eliminar') delete b[e.coleccion][e.id];
    else if (e.modo === 'actualizar') actualizar(b[e.coleccion][e.id], structuredClone(e.data) as Doc);
    else b[e.coleccion][e.id] = structuredClone(e.data) as Doc;
  }
}

type Paso = 'red' | { codigo?: number; contenido?: string; bytes?: number | null };

/** Storage y el origen en memoria. `respuestas` da los pasos de cada archivo del origen, en
 *  orden; el último se repite. Sin pasos, responde 200 con el contenido "abc". */
export class ArchivosDoble implements ArchivosMigracion {
  storage = new Map<string, MetadatosArchivo>();
  respuestas: Record<string, Paso[]> = {};
  descargas: string[] = [];
  subidas: string[] = [];
  esperas: number[] = [];
  errorMetadatos: Error | null = null;
  errorSubida: Record<string, Error> = {};
  simultaneas = 0;
  maximoSimultaneas = 0;

  private paso(url: string, intento: number): Paso {
    const pasos = this.respuestas[url.split('/').pop() ?? ''] ?? [{}];
    return pasos[Math.min(intento, pasos.length - 1)];
  }

  private responder(paso: Paso): RespuestaOrigen & { contenido: Blob | null } {
    if (paso === 'red') throw new TypeError('Failed to fetch');
    const codigo = paso.codigo ?? 200;
    const contenido = codigo === 200 ? new Blob([paso.contenido ?? 'abc']) : null;
    return { codigo, contentType: 'image/jpeg', bytes: paso.bytes === undefined ? contenido?.size ?? null : paso.bytes, contenido };
  }

  async metadatos(path: string): Promise<MetadatosArchivo | null> {
    if (this.errorMetadatos) throw this.errorMetadatos;
    return this.storage.get(path) ?? null;
  }

  async urlDescarga(path: string): Promise<string> {
    return `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`;
  }

  async subir(path: string, contenido: Blob, contentType: string | null, urlOrigen: string): Promise<void> {
    if (this.errorSubida[path]) throw this.errorSubida[path];
    this.subidas.push(path);
    this.storage.set(path, { bytes: contenido.size, contentType, urlOrigen });
  }

  async cabecera(url: string): Promise<RespuestaOrigen> {
    const { codigo, contentType, bytes } = this.responder(this.paso(url, 0));
    return { codigo, contentType, bytes };
  }

  async descargar(url: string): Promise<RespuestaOrigen & { contenido: Blob | null }> {
    const intento = this.descargas.filter(u => u === url).length;
    this.descargas.push(url);
    this.maximoSimultaneas = Math.max(this.maximoSimultaneas, ++this.simultaneas);
    await new Promise(resolver => setTimeout(resolver));
    this.simultaneas--;
    return this.responder(this.paso(url, intento));
  }

  async esperar(ms: number): Promise<void> {
    this.esperas.push(ms);
  }
}
