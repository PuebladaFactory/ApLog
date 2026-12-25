/* Herramientas de la migración a Vantruck — H2, los legajos al modelo nuevo (paso 4.5): puro.
 *
 * Cada legajo se reescribe en su mismo documento con la forma de `Legajo`, con el chofer
 * resuelto por el mapeo de H0, la documentación referida a `categoriasDocumentacion` y las
 * imágenes con la URL de Storage que anotó H9. Los legajos que no resuelven a ningún chofer
 * se eliminan: quedarían en el formato viejo dentro de la colección que lee la app nueva.
 *
 * Los valores por defecto y los campos desconocidos los avisa `LectorLegado`. */

import {
  calcularEstadoDocumentacion, CategoriaDocumentacion, Documentacion, Legajo,
} from 'src/app/interfaces/legajo';
import { esFechaNegocio } from 'src/app/shared/utils/fecha.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { destinoDeArchivo, FilaArchivo } from './h9-archivos.util';
import { idArchivo, idCategoria, nombreNormalizado } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { LectorLegado, Mapa, valorLegible } from './valores-legados.util';

/** Los títulos de documentación de la app vieja. Copia de los de `LegajoMigrationService`. */
export const TITULOS_LEGACY: readonly string[] = [
  'DNI',
  'Antecedentes Penales',
  'Licencia',
  'LINTI',
  'Libreta Sanitaria',
  'ART/ACC. Personales',
  'Cedula',
  'Título',
  'Seguro',
  'VTV/RTO',
  'RUTA',
  'Senasa',
  'Fotos Camioneta',
];

export type LegajoDoc = Omit<Legajo, 'idLegajo'>;
export type CategoriaDoc = Omit<CategoriaDocumentacion, 'idCategoria'>;

export interface FuentesLegajos {
  legajos: DocLegado[];
  archivos: DocLegado[];
  categorias: DocLegado[];
  choferes: DocLegado[];
}

export interface ResultadoLegajos {
  legajos: { id: string; data: LegajoDoc }[];
  categorias: { id: string; data: CategoriaDoc }[];
  /** Ids de los legajos que no resuelven a ningún chofer. */
  eliminados: string[];
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
}

const CAMPOS_LEGAJO = ['idChofer', 'documentacion', 'visible', 'idLegajo', 'id', 'type', 'estadoGral'];
const CAMPOS_DOCUMENTO = ['titulo', 'fechaVto', 'sinVto', 'imagenes', 'estado'];
const CAMPOS_IMAGEN = ['nombre', 'url'];

const esVacio = (v: unknown): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Una entrada sin título, sin imágenes y sin fecha: no guarda nada. Con cualquiera de los tres
 *  deja de serlo, y sin título no se puede asignar a una categoría. */
function esEntradaVacia(data: Mapa): boolean {
  const imagenes = data['imagenes'];
  return esVacio(data['titulo']) && esVacio(data['fechaVto'])
    && (imagenes === null || imagenes === undefined || (Array.isArray(imagenes) && imagenes.length === 0));
}

/** Las categorías a usar por nombre normalizado, y las que hay que crear. */
function resolverCategorias(existentes: readonly DocLegado[], bloqueos: string[], avisos: string[]) {
  const porNombre = new Map<string, string>();
  let ordenMax = -1;
  for (const { id, data } of existentes) {
    if (typeof data['orden'] === 'number') ordenMax = Math.max(ordenMax, data['orden']);
    if (typeof data['nombre'] !== 'string') {
      bloqueos.push(`categoriasDocumentacion/${id}: sin nombre.`);
      continue;
    }
    const nombre = nombreNormalizado(data['nombre']);
    const otra = porNombre.get(nombre);
    if (otra) bloqueos.push(`categoriasDocumentacion: ${otra} y ${id} tienen el mismo nombre (${data['nombre']}).`);
    porNombre.set(nombre, id);
  }

  const idsExistentes = new Set(existentes.map(d => d.id));
  const nuevas: ResultadoLegajos['categorias'] = [];
  const conocidas = new Map<string, string>();
  for (const nombre of TITULOS_LEGACY) {
    const clave = nombreNormalizado(nombre);
    const existente = porNombre.get(clave);
    if (existente) {
      conocidas.set(clave, existente);
      if (existentes.find(d => d.id === existente)?.data['activa'] !== true) {
        avisos.push(`categoriasDocumentacion/${existente}: "${nombre}" existe y no está activa. El tablero de legajos no la muestra.`);
      }
      continue;
    }
    const id = idCategoria(nombre);
    if (idsExistentes.has(id)) {
      bloqueos.push(`categoriasDocumentacion/${id}: ya existe con otro nombre. Crear "${nombre}" lo pisaría.`);
    }
    nuevas.push({ id, data: { nombre, activa: true, orden: ++ordenMax } });
    conocidas.set(clave, id);
  }
  return { conocidas, nuevas, existentes: conocidas.size - nuevas.length };
}

export function armarLegajos(fuentes: FuentesLegajos, mapeo: MapeoIds, hoy: string): ResultadoLegajos {
  const avisos: string[] = [];
  const bloqueos: string[] = [];
  const categorias = resolverCategorias(fuentes.categorias, bloqueos, avisos);
  const filas = new Map(fuentes.archivos.map(d => [d.id, d.data as unknown as FilaArchivo]));
  const choferes = new Set(fuentes.choferes.map(d => d.id));

  const legajos: ResultadoLegajos['legajos'] = [];
  const eliminados: string[] = [];
  const legajoDeChofer = new Map<string, string>();
  const titulosSinCruce = new Map<string, number>();
  const conteos: Record<string, number> = {
    legajos: 0, legajosDeRecreados: 0, legajosEliminados: 0, choferesSinLegajo: 0,
    legajosConDocumentacion: 0, legajosSinDocumentacion: 0,
    entradas: 0, entradasVacias: 0, conVencimiento: 0, sinVencimiento: 0,
    estado_enFecha: 0, estado_porVencer: 0, estado_vencido: 0, estado_sinVto: 0,
    imagenesDeStorage: 0, imagenesEnCloudinary: 0,
    categoriasCreadas: categorias.nuevas.length, categoriasExistentes: categorias.existentes,
  };

  const urlNueva = (idChofer: string, url: unknown, donde: string): string => {
    const destino = destinoDeArchivo(idChofer, url);
    if ('motivo' in destino) {
      bloqueos.push(`${donde}: ${destino.motivo}.`);
      return '';
    }
    const fila = filas.get(idArchivo(destino.path));
    if (!fila || fila.urlOrigen !== url) {
      bloqueos.push(`${donde}: su archivo (${destino.path}) no está en la tabla de H9. Corré H9 de nuevo.`);
      return '';
    }
    if (fila.estado === 'copiado' && fila.url) {
      conteos['imagenesDeStorage']++;
      return fila.url;
    }
    if (fila.estado === 'noCopiable') {
      conteos['imagenesEnCloudinary']++;
      avisos.push(`${donde}: H9 no la pudo copiar (el origen respondió ${fila.codigoHttp}). Conserva su URL de Cloudinary.`);
      return fila.urlOrigen;
    }
    bloqueos.push(`${donde}: su fila en la tabla de H9 no es válida (${valorLegible(fila)}).`);
    return '';
  };

  const documento = (lector: LectorLegado, idChofer: string, donde: string): Documentacion => {
    lector.revisarCampos(CAMPOS_DOCUMENTO);
    const titulo = lector.texto('titulo');
    const categoria = categorias.conocidas.get(nombreNormalizado(titulo));
    if (!categoria) titulosSinCruce.set(titulo, (titulosSinCruce.get(titulo) ?? 0) + 1);

    const fecha = lector.data['fechaVto'];
    let fechaVto: string | null = null;
    if (lector.booleano('sinVto', false)) {
      if (fecha !== null && fecha !== undefined && fecha !== '') {
        avisos.push(`${donde}: sinVto es verdadero y trae fecha (${valorLegible(fecha)}). Queda sin vencimiento.`);
      }
    } else if (typeof fecha === 'string' && esFechaNegocio(fecha)) {
      fechaVto = fecha;
    } else {
      bloqueos.push(`${donde}: fechaVto no es una fecha válida (${valorLegible(fecha)}) y sinVto es falso.`);
    }
    const estado = calcularEstadoDocumentacion(fechaVto, hoy);
    conteos['entradas']++;
    conteos[fechaVto ? 'conVencimiento' : 'sinVencimiento']++;
    conteos[`estado_${estado}`]++;

    const imagenes = lector.mapas('imagenes').map(({ posicion, lector: imagen }) => {
      imagen.revisarCampos(CAMPOS_IMAGEN);
      return {
        nombre: imagen.texto('nombre'),
        url: urlNueva(idChofer, imagen.data['url'], `${donde}.imagenes[${posicion}]`),
      };
    });
    return { idCategoria: categoria ?? '', titulo, fechaVto, estado, imagenes };
  };

  for (const { id, data } of fuentes.legajos) {
    const donde = `legajos/${id}`;
    const chofer = mapeo.resolver('chofer', data['idChofer']);
    if (chofer.estado !== 'resuelto') {
      const n = Array.isArray(data['documentacion']) ? data['documentacion'].length : 0;
      avisos.push(`${donde}: su idChofer (${valorLegible(data['idChofer'])}) no resuelve a ningún chofer. Se elimina, con ${n} entradas de documentación.`);
      eliminados.push(id);
      continue;
    }
    if (!choferes.has(chofer.id)) bloqueos.push(`${donde}: su chofer (${chofer.id}) no existe en choferes.`);
    const otro = legajoDeChofer.get(chofer.id);
    if (otro) bloqueos.push(`${donde}: es del mismo chofer (${chofer.id}) que legajos/${otro}.`);
    legajoDeChofer.set(chofer.id, id);
    if (!Array.isArray(data['documentacion'])) {
      bloqueos.push(`${donde}: documentacion no es un arreglo (${valorLegible(data['documentacion'])}).`);
      continue;
    }

    const lector = new LectorLegado(data, donde, avisos);
    lector.revisarCampos(CAMPOS_LEGAJO);
    const documentacion = lector.mapas('documentacion')
      .filter(d => {
        if (!esEntradaVacia(d.lector.data)) return true;
        conteos['entradasVacias']++;
        avisos.push(`${donde}: documentacion[${d.posicion}] no tiene título, imágenes ni fecha (${valorLegible(d.lector.data)}). Se descarta.`);
        return false;
      })
      .map(d => documento(d.lector, chofer.id, `${donde}: documentacion[${d.posicion}]`));

    // La app busca la documentación por categoría y toma la primera (tablero, Próximos
    // Vencimientos, guardarDocumentacion): una segunda quedaría escondida.
    const porCategoria = new Map<string, number>();
    for (const d of documentacion) {
      if (d.idCategoria) porCategoria.set(d.idCategoria, (porCategoria.get(d.idCategoria) ?? 0) + 1);
    }
    for (const [idCat, n] of porCategoria) {
      if (n > 1) bloqueos.push(`${donde}: tiene ${n} documentaciones de la categoría ${idCat}, y la app admite una.`);
    }

    const recreado = !!chofer.entrada.recreado;
    conteos['legajos']++;
    if (recreado) conteos['legajosDeRecreados']++;
    conteos[documentacion.length > 0 ? 'legajosConDocumentacion' : 'legajosSinDocumentacion']++;
    legajos.push({
      id,
      data: { idChofer: chofer.id, documentacion, visible: recreado ? false : lector.booleano('visible', true) },
    });
  }
  conteos['legajosEliminados'] = eliminados.length;

  for (const [titulo, n] of titulosSinCruce) {
    bloqueos.push(`Título de documentación desconocido: ${valorLegible(titulo)}, en ${n} entradas.`);
  }
  for (const id of choferes) {
    if (legajoDeChofer.has(id)) continue;
    conteos['choferesSinLegajo']++;
    avisos.push(`choferes/${id}: no tiene legajo. No se le va a poder cargar documentación.`);
  }
  return { legajos, categorias: categorias.nuevas, eliminados, conteos, avisos, bloqueos };
}

// ── Verificación ────────────────────────────────────────────────────────────────────

function esDeStorage(url: string): boolean {
  try {
    return new URL(url).hostname === 'firebasestorage.googleapis.com';
  } catch {
    return false;
  }
}

/** Compara lo releído contra lo planeado, y revisa las referencias sobre lo releído. */
export function problemasDeLegajos(
  planeado: Pick<ResultadoLegajos, 'legajos' | 'categorias'>,
  leido: FuentesLegajos,
): string[] {
  const problemas: string[] = [];
  const comparar = (coleccion: string, planeados: { id: string; data: object }[], docs: DocLegado[]) => {
    const enBase = new Map(docs.map(d => [d.id, d.data]));
    for (const { id, data } of planeados) {
      const real = enBase.get(id);
      if (!real) problemas.push(`${coleccion}/${id}: no está en la base.`);
      else if (!igualesPorContenido(data, real)) problemas.push(`${coleccion}/${id}: distinto de lo planeado.`);
    }
  };
  comparar('legajos', planeado.legajos, leido.legajos);
  comparar('categoriasDocumentacion', planeado.categorias, leido.categorias);

  const idsPlan = new Set(planeado.legajos.map(d => d.id));
  const choferes = new Set<unknown>(leido.choferes.map(d => d.id));
  const categorias = new Set<unknown>(leido.categorias.map(d => d.id));
  const noCopiables = new Set<unknown>(
    leido.archivos.filter(d => d.data['estado'] === 'noCopiable').map(d => d.data['urlOrigen']));

  for (const { id, data } of leido.legajos) {
    if (!idsPlan.has(id)) {
      problemas.push(`legajos/${id}: está en la base y no en el plan.`);
      continue;
    }
    if (!choferes.has(data['idChofer'])) problemas.push(`legajos/${id}: su chofer (${valorLegible(data['idChofer'])}) no existe.`);
    const documentacion = (Array.isArray(data['documentacion']) ? data['documentacion'] : []) as Mapa[];
    documentacion.forEach((d, i) => {
      if (!categorias.has(d['idCategoria'])) problemas.push(`legajos/${id}: documentacion[${i}] tiene una categoría que no existe (${valorLegible(d['idCategoria'])}).`);
      for (const imagen of (Array.isArray(d['imagenes']) ? d['imagenes'] : []) as Mapa[]) {
        const url = imagen['url'];
        if (typeof url !== 'string' || (!esDeStorage(url) && !noCopiables.has(url))) {
          problemas.push(`legajos/${id}: documentacion[${i}] tiene una imagen fuera de Storage que H9 no marcó noCopiable (${valorLegible(url)}).`);
        }
      }
    });
  }
  return problemas;
}
