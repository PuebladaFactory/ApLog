import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { tipoArchivoDeUrl } from 'src/app/shared/utils/tipo-archivo.util';
import {
  ArchivosMigracion, ArchivosMigracionService, codigoDeError, MetadatosArchivo, RespuestaOrigen,
} from './archivos-migracion.service';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import {
  ArchivoLegajo, COLECCION_ARCHIVOS, enParalelo, FilaArchivo, juntarArchivos, precondicionesLegajos,
} from './h9-archivos.util';
import { ContextoTrabajoPrevio, HerramientaMigracion, PlanHerramienta, ResultadoTrabajoPrevio } from './herramienta-migracion';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';

/** Pedidos simultáneos de la preparación (getMetadata y HEAD). */
export const TOPE_CONSULTAS = 8;
/** Copias simultáneas: cada una tiene el archivo entero en memoria. */
export const TOPE_COPIAS = 4;
/** Espera antes del segundo y del tercer intento. */
const ESPERAS_MS: readonly number[] = [1000, 4000];
/** Fallas que entran en el mensaje de error. */
const MAX_FALLAS = 30;

/** 408 y 429 son 4xx, pero no dicen que el archivo falte: el origen pide probar más tarde. */
const esNoCopiable = (codigo: number) => codigo >= 400 && codigo < 500 && codigo !== 408 && codigo !== 429;
const esSinPermiso = (e: unknown) => ['storage/unauthorized', 'storage/unauthenticated'].includes(codigoDeError(e));
const textoDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

type ResultadoCopia = { fila: FilaArchivo } | { falla: string };

/** Copia un archivo. Reintenta la descarga; una subida que falla no, porque el SDK de Storage
 *  ya reintenta solo. Sin permiso en Storage, lanza: ningún archivo va a poder subir. */
async function copiar(a: ArchivoLegajo, archivos: ArchivosMigracion): Promise<ResultadoCopia> {
  let motivo = '';
  for (let intento = 0; intento <= ESPERAS_MS.length; intento++) {
    if (intento > 0) await archivos.esperar(ESPERAS_MS[intento - 1]);
    let r: Awaited<ReturnType<ArchivosMigracion['descargar']>>;
    try {
      r = await archivos.descargar(a.url);
    } catch (e) {
      motivo = `sin respuesta del origen (${textoDe(e)})`;
      continue;
    }
    const base = { urlOrigen: a.url, path: a.path, codigoHttp: r.codigo, contentType: r.contentType };
    if (esNoCopiable(r.codigo)) return { fila: { ...base, estado: 'noCopiable', url: null, bytes: null } };
    if (!r.contenido) {
      motivo = `el origen respondió ${r.codigo}`;
      continue;
    }
    if (r.contenido.size === 0) {
      motivo = 'el origen devolvió un archivo vacío';
      continue;
    }
    if (r.bytes !== null && r.bytes !== r.contenido.size) {
      motivo = `llegaron ${r.contenido.size} bytes de ${r.bytes}`;
      continue;
    }
    try {
      await archivos.subir(a.path, r.contenido, r.contentType, a.url);
      const url = await archivos.urlDescarga(a.path);
      return { fila: { ...base, estado: 'copiado', url, bytes: r.contenido.size } };
    } catch (e) {
      if (esSinPermiso(e)) throw e;
      return { falla: `${a.path}: falló la subida (${textoDe(e)})` };
    }
  }
  return { falla: `${a.path}: ${motivo}` };
}

const escrituraDe = (id: string, data: FilaArchivo): EscrituraBatch =>
  ({ coleccion: COLECCION_ARCHIVOS, id, data, modo: 'reemplazar' });

async function copiarTodos(
  faltan: readonly ArchivoLegajo[],
  archivos: ArchivosMigracion,
  { alAvanzar, renovarSesion }: ContextoTrabajoPrevio,
): Promise<ResultadoTrabajoPrevio> {
  let hechos = 0;
  const resultados = await enParalelo(faltan, TOPE_COPIAS, async a => {
    const r = await copiar(a, archivos);
    renovarSesion();
    alAvanzar(`Copiando archivos: ${++hechos} de ${faltan.length}…`);
    return r;
  });

  const fallas = resultados.flatMap(r => ('falla' in r ? [r.falla] : []));
  if (fallas.length > 0) {
    const resto = fallas.length > MAX_FALLAS ? ` · y ${fallas.length - MAX_FALLAS} más` : '';
    throw new Error(
      `No se pudieron copiar ${fallas.length} de ${faltan.length} archivos. Los demás quedaron en Storage: ` +
      `volvé a simular y a ejecutar, que se saltean. ${fallas.slice(0, MAX_FALLAS).join(' · ')}${resto}`,
    );
  }

  const escrituras: EscrituraBatch[] = [];
  const avisos: string[] = [];
  resultados.forEach((r, i) => {
    if (!('fila' in r)) return;
    escrituras.push(escrituraDe(faltan[i].id, r.fila));
    if (r.fila.estado === 'noCopiable') {
      avisos.push(`${faltan[i].donde}: el origen respondió ${r.fila.codigoHttp}. No se copió, y H2 deja su URL de Cloudinary.`);
    }
  });
  return { escrituras, avisos };
}

/** Relee la tabla y la compara contra los archivos y contra Storage. */
async function verificarArchivos(
  esperados: readonly ArchivoLegajo[],
  leer: LeerColeccion,
  archivos: ArchivosMigracion,
): Promise<string[]> {
  const problemas: string[] = [];
  const filas = new Map((await leer(COLECCION_ARCHIVOS)).map(d => [d.id, d.data as FilaArchivo]));
  const ids = new Set(esperados.map(a => a.id));
  for (const id of filas.keys()) {
    if (!ids.has(id)) problemas.push(`${COLECCION_ARCHIVOS}/${id}: no corresponde a ningún archivo.`);
  }
  await enParalelo(esperados, TOPE_CONSULTAS, async a => {
    const fila = filas.get(a.id);
    if (!fila) {
      problemas.push(`${a.path}: sin fila en ${COLECCION_ARCHIVOS}.`);
      return;
    }
    if (fila.path !== a.path || fila.urlOrigen !== a.url) problemas.push(`${a.path}: su fila es de otro archivo.`);
    if (fila.estado !== 'copiado') return;
    if (!fila.url) problemas.push(`${a.path}: figura copiado y no tiene URL.`);
    const m = await archivos.metadatos(a.path);
    if (!m) problemas.push(`${a.path}: figura copiado y no está en Storage.`);
    else if (m.bytes === 0 || m.bytes !== fila.bytes) {
      problemas.push(`${a.path}: tiene ${m.bytes} bytes en Storage y ${fila.bytes} en su fila.`);
    }
  });
  return problemas;
}

/** Arma el plan de H9. Separado del servicio para que los specs lo prueben con dobles. */
export async function prepararArchivos(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  archivos: ArchivosMigracion,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes = await leerTodas(leer, ['legajos', COLECCION_ARCHIVOS] as const, alAvanzar);
  const { legajos } = fuentes;
  const previos = precondicionesLegajos(legajos);
  let mapeo: MapeoIds | null = null;
  try {
    mapeo = await cargarMapeo();
  } catch (e) {
    previos.push(textoDe(e));
  }
  if (!mapeo || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  const juntados = juntarArchivos(legajos, mapeo);
  const { avisos, bloqueos } = juntados;

  let consultados = 0;
  const enStorage = await enParalelo(juntados.archivos, TOPE_CONSULTAS, async a => {
    let m: MetadatosArchivo | null;
    try {
      m = await archivos.metadatos(a.path);
    } catch (e) {
      throw new Error(`No se pudo consultar ${a.path} en Storage: ${textoDe(e)}`);
    }
    // Con otra URL de origen no es este archivo: saltearlo dejaría el que no es en el legajo.
    if (m && (m.bytes === 0 || m.urlOrigen !== a.url)) {
      bloqueos.push(`${a.path}: ya existe en Storage y ${m.bytes === 0 ? 'está vacío' : `no se copió de su URL (origen: ${m.urlOrigen ?? 'ninguno'})`}.`);
    }
    const url = m ? await archivos.urlDescarga(a.path) : null;
    alAvanzar?.(`Consultando Storage: ${++consultados} de ${juntados.archivos.length}…`);
    return m ? { ...m, url } : null;
  });

  const escrituras: EscrituraBatch[] = [];
  const faltan: ArchivoLegajo[] = [];
  juntados.archivos.forEach((a, i) => {
    const m = enStorage[i];
    if (!m) {
      faltan.push(a);
      return;
    }
    escrituras.push(escrituraDe(a.id, {
      urlOrigen: a.url, path: a.path, estado: 'copiado', url: m.url,
      codigoHttp: null, contentType: m.contentType, bytes: m.bytes,
    }));
  });

  let revisados = 0;
  const cabeceras = await enParalelo(faltan, TOPE_CONSULTAS, async (a): Promise<RespuestaOrigen | null> => {
    const r = await archivos.cabecera(a.url).catch(() => null);
    alAvanzar?.(`Consultando el origen: ${++revisados} de ${faltan.length}…`);
    return r;
  });

  const conteos: Record<string, number> = {
    legajos: juntados.legajos,
    legajosFuera: juntados.legajosFuera,
    entradas: juntados.entradas,
    archivosDistintos: juntados.archivos.length,
    yaCopiados: escrituras.length,
    aCopiar: faltan.length,
    origenSinRespuesta: cabeceras.filter(r => !r).length,
    origenSinTamanio: 0,
    mbACopiar: 0,
    tipoImagen: 0, tipoPdf: 0, tipoOtro: 0,
    filasABorrar: 0,
  };
  const CONTEO_DE_TIPO = { imagen: 'tipoImagen', pdf: 'tipoPdf', otro: 'tipoOtro' } as const;
  for (const a of juntados.archivos) conteos[CONTEO_DE_TIPO[tipoArchivoDeUrl(a.url)]]++;
  let bytes = 0;
  cabeceras.forEach((r, i) => {
    if (!r) return;
    if (r.codigo >= 200 && r.codigo < 300) {
      if (r.bytes === null) conteos['origenSinTamanio']++;
      else bytes += r.bytes;
      return;
    }
    const clave = `origenError${r.codigo}`;
    conteos[clave] = (conteos[clave] ?? 0) + 1;
    avisos.push(`${faltan[i].donde}: el origen responde ${r.codigo}.`);
  });
  conteos['mbACopiar'] = Math.round(bytes / 1024 / 1024 * 10) / 10;

  const vigentes = new Set(juntados.archivos.map(a => a.id));
  for (const fila of fuentes[COLECCION_ARCHIVOS]) {
    if (vigentes.has(fila.id)) continue;
    escrituras.push({ coleccion: COLECCION_ARCHIVOS, id: fila.id, data: null, modo: 'eliminar' });
    conteos['filasABorrar']++;
  }

  return {
    escrituras,
    conteos,
    avisos,
    bloqueos,
    informe: {
      yaCopiados: juntados.archivos.filter((_, i) => enStorage[i]).map(a => a.path),
      aCopiar: faltan.map((a, i) => ({ path: a.path, url: a.url, donde: a.donde, origen: cabeceras[i] })),
    },
    trabajoPrevio: contexto => copiarTodos(faltan, archivos, contexto),
    verificar: () => verificarArchivos(juntados.archivos, leer, archivos),
  };
}

/** H9 — los archivos de los legajos, de Cloudinary a Storage (paso 4.5, RD20). Reejecutable:
 *  lo que ya está en Storage no se vuelve a copiar. */
@Injectable({ providedIn: 'root' })
export class HerramientaArchivosService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);
  private archivos = inject(ArchivosMigracionService);

  readonly id = 'H9';
  readonly titulo = 'Archivos de los legajos: de Cloudinary a Storage';
  readonly paso = '4.5';
  readonly dependeDe: readonly string[] = ['H0'];
  readonly reejecutable = true;
  readonly ayuda: readonly string[] = [
    'Copia cada archivo de documentacion[].imagenes[] a legajos/{chofer}/{nombre} en Storage y ' +
      'anota el resultado en _backup_archivosLegajos, de donde H2 toma las URL. No cambia los legajos.',
    'La simulación consulta Storage y pide al origen sólo las cabeceras: no descarga ni copia. Las ' +
      'escrituras que muestra son las de los archivos ya copiados; las de los que faltan se suman ' +
      'al ejecutar.',
    'Si algún archivo falla, la corrida queda iniciada y lo copiado queda en Storage: volver a ' +
      'simular y ejecutar sigue con los que faltan. No cerrar la pestaña mientras copia.',
    'Un archivo que el origen niega o ya no tiene (4xx) queda como noCopiable y H2 conserva su URL ' +
      'de Cloudinary. Volver a correr H9 lo intenta de nuevo.',
    'Esperado sobre la copia del 2026-12-21 (no son guardas): hasta 536 imágenes en 59 legajos, ' +
      'todas en res.cloudinary.com, medidas sobre los 126 legajos. Se corre antes de H2: después, ' +
      'los legajos ya no están en el modelo viejo.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararArchivos(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      this.archivos,
      alAvanzar,
    );
  }
}
