'use strict';

/**
 * Fachada de SOLO LECTURA sobre Firestore.
 *
 * Es el único archivo de la herramienta que ve el objeto `Firestore`. Las mediciones
 * reciben esta fachada y nunca una referencia a una colección o a un documento, así que
 * no tienen a mano ningún método de escritura: para verificar el invariante de solo
 * lectura alcanza con leer este archivo.
 *
 * Devuelve datos planos (`{ id, data }`, ids, números), nunca snapshots ni referencias.
 */

const { FieldPath } = require('firebase-admin/firestore');

const TAMANIO_PAGINA = 500;

/**
 * @param {import('firebase-admin/firestore').Firestore} db
 */
function crearLectura(db) {
  /** Contadores de uso, para dar una idea del costo de la corrida. */
  const contadores = { documentosLeidos: 0, agregaciones: 0, listados: 0 };

  /** @returns {Promise<string[]>} ids de las colecciones de la raíz */
  async function coleccionesRaiz() {
    contadores.listados++;
    const cols = await db.listCollections();
    return cols.map((c) => c.id);
  }

  /**
   * @param {string} rutaDoc p. ej. 'Vantruck/datos'
   * @returns {Promise<string[]>} ids de las subcolecciones del documento (exista o no)
   */
  async function subcolecciones(rutaDoc) {
    contadores.listados++;
    const cols = await db.doc(rutaDoc).listCollections();
    return cols.map((c) => c.id);
  }

  /**
   * Ids de los documentos de una colección, incluidos los "fantasma" (sin campos, que
   * sólo existen porque tienen subcolecciones, como `Vantruck/datos`). Usar sólo en
   * colecciones chicas.
   * @param {string} rutaCol
   * @returns {Promise<string[]>}
   */
  async function idsDeDocumentos(rutaCol) {
    contadores.listados++;
    const refs = await db.collection(rutaCol).listDocuments();
    return refs.map((r) => r.id);
  }

  /** @param {string} rutaCol @returns {Promise<number>} */
  async function contar(rutaCol) {
    contadores.agregaciones++;
    const snap = await db.collection(rutaCol).count().get();
    return snap.data().count;
  }

  /** Conteo sobre todas las colecciones con ese nombre, a cualquier profundidad. */
  async function contarGrupo(nombre) {
    contadores.agregaciones++;
    const snap = await db.collectionGroup(nombre).count().get();
    return snap.data().count;
  }

  /**
   * Los primeros `n` documentos por id.
   * @param {string} rutaCol
   * @param {number} n
   * @returns {Promise<Array<{id: string, data: Record<string, unknown>}>>}
   */
  async function muestra(rutaCol, n) {
    const snap = await db.collection(rutaCol).orderBy(FieldPath.documentId()).limit(n).get();
    contadores.documentosLeidos += snap.size;
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }

  /** @returns {Promise<string|null>} id del primer documento, o null si está vacía */
  async function primerDocumento(rutaCol) {
    const docs = await muestra(rutaCol, 1);
    return docs.length ? docs[0].id : null;
  }

  /**
   * Recorre la colección entera, paginada por id.
   * @param {string} rutaCol
   * @returns {AsyncGenerator<{id: string, data: Record<string, unknown>}>}
   */
  async function* recorrer(rutaCol) {
    let ultimo = null;
    for (;;) {
      let q = db.collection(rutaCol).orderBy(FieldPath.documentId()).limit(TAMANIO_PAGINA);
      if (ultimo !== null) q = q.startAfter(ultimo);
      const snap = await q.get();
      contadores.documentosLeidos += snap.size;
      for (const d of snap.docs) yield { id: d.id, data: d.data() };
      if (snap.size < TAMANIO_PAGINA) return;
      ultimo = snap.docs[snap.docs.length - 1].id;
    }
  }

  /** Colecciones completas ya leídas: cada una se trae una sola vez por corrida. */
  const cache = Object.create(null);

  /**
   * La colección entera en memoria, leída una sola vez aunque la pidan varias mediciones.
   * @param {string} rutaCol
   * @returns {Promise<Array<{id: string, data: Record<string, unknown>}>>}
   */
  function coleccionCompleta(rutaCol) {
    if (!cache[rutaCol]) {
      cache[rutaCol] = (async () => {
        const docs = [];
        for await (const d of recorrer(rutaCol)) docs.push(d);
        return docs;
      })();
    }
    return cache[rutaCol];
  }

  return Object.freeze({
    contadores,
    coleccionCompleta,
    coleccionesRaiz,
    subcolecciones,
    idsDeDocumentos,
    contar,
    contarGrupo,
    muestra,
    primerDocumento,
    recorrer,
  });
}

module.exports = { crearLectura };
