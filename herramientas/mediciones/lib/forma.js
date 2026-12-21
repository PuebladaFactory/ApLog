'use strict';

/**
 * Derivación de la forma (esquema observado) de documentos de Firestore.
 *
 * Una ruta es el camino a un campo aplanado con puntos, hasta PROFUNDIDAD_MAX segmentos
 * (`datosPersonales.cuit`). Los arrays agregan `[]` sin sumar segmento y se describen por
 * su primer elemento (`vehiculo[].dominio`).
 *
 * Claves dinámicas: un mapa cuyas claves son datos (ids, patentes, emails) haría salir
 * VALORES en el resumen y además explotaría la lista de campos. Una clave que no tiene
 * forma de nombre de campo, o cualquier clave de un mapa con más de MAX_CLAVES_LITERALES,
 * se colapsa en `<clave>`. Las claves reales colapsadas van sólo al detalle.
 *
 * No usa Set ni Map a propósito: así un grep de los métodos de escritura sobre la
 * herramienta sólo podría encontrar escrituras de Firestore.
 */

const { Timestamp, GeoPoint, DocumentReference } = require('firebase-admin/firestore');

const PROFUNDIDAD_MAX = 3;
const MAX_CLAVES_LITERALES = 40;
/** Letras y guion bajo, con hasta dos dígitos al final (`direccion2`). */
const CLAVE_LITERAL = /^[A-Za-z_][A-Za-z_]{0,60}[0-9]{0,2}$/;
const CLAVE_DINAMICA = '<clave>';
const EJEMPLOS_POR_RUTA_COLAPSADA = 5;

/** @param {unknown} v */
function tipoDe(v) {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) return 'array';
  if (v instanceof Timestamp) return 'Timestamp';
  if (v instanceof GeoPoint) return 'GeoPoint';
  if (v instanceof DocumentReference) return 'DocumentReference';
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return 'bytes';
  const t = typeof v;
  if (t === 'string' || t === 'number' || t === 'boolean') return t;
  if (t === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) return 'map';
    return (proto && proto.constructor && proto.constructor.name) || 'object';
  }
  return t;
}

/**
 * Rutas y tipos de UN documento.
 * @param {Record<string, unknown>} data
 * @returns {{ rutas: Record<string, Record<string, true>>, colapsadas: Record<string, Record<string, true>> }}
 *   `colapsadas`: ruta con `<clave>` -> claves reales encontradas (sólo para el detalle)
 */
function formaDeDocumento(data) {
  const rutas = Object.create(null);
  const colapsadas = Object.create(null);

  function anotar(ruta, tipo) {
    if (!rutas[ruta]) rutas[ruta] = Object.create(null);
    rutas[ruta][tipo] = true;
  }

  function recorrerMapa(obj, prefijo, nivel) {
    const claves = Object.keys(obj);
    const todasDinamicas = claves.length > MAX_CLAVES_LITERALES;
    for (const clave of claves) {
      const dinamica = todasDinamicas || !CLAVE_LITERAL.test(clave);
      const nombre = dinamica ? CLAVE_DINAMICA : clave;
      const ruta = prefijo ? `${prefijo}.${nombre}` : nombre;
      if (dinamica) {
        if (!colapsadas[ruta]) colapsadas[ruta] = Object.create(null);
        colapsadas[ruta][clave] = true;
      }
      recorrerValor(obj[clave], ruta, nivel + 1);
    }
  }

  function recorrerValor(v, ruta, nivel) {
    const tipo = tipoDe(v);
    anotar(ruta, tipo);
    if (tipo === 'map' && nivel < PROFUNDIDAD_MAX) {
      recorrerMapa(v, ruta, nivel);
    } else if (tipo === 'array' && v.length > 0) {
      recorrerValor(v[0], `${ruta}[]`, nivel);
    }
  }

  recorrerMapa(data, '', 0);
  return { rutas, colapsadas };
}

/**
 * Acumulador de la forma de una colección a partir de su muestra.
 */
function crearAcumulador() {
  let documentos = 0;
  /** ruta -> { documentos, tipos: { tipo -> documentos } } */
  const campos = Object.create(null);
  /** ruta colapsada -> { clave real -> true } (hasta EJEMPLOS_POR_RUTA_COLAPSADA) */
  const ejemplosColapsados = Object.create(null);

  function agregarDocumento(data) {
    documentos++;
    const { rutas, colapsadas } = formaDeDocumento(data);
    for (const ruta of Object.keys(rutas)) {
      if (!campos[ruta]) campos[ruta] = { documentos: 0, tipos: Object.create(null) };
      campos[ruta].documentos++;
      for (const tipo of Object.keys(rutas[ruta])) {
        campos[ruta].tipos[tipo] = (campos[ruta].tipos[tipo] || 0) + 1;
      }
    }
    for (const ruta of Object.keys(colapsadas)) {
      if (!ejemplosColapsados[ruta]) ejemplosColapsados[ruta] = Object.create(null);
      for (const clave of Object.keys(colapsadas[ruta])) {
        if (Object.keys(ejemplosColapsados[ruta]).length >= EJEMPLOS_POR_RUTA_COLAPSADA) break;
        ejemplosColapsados[ruta][clave] = true;
      }
    }
  }

  /** Resultado ordenado y estable (para el diff entre pasadas). */
  function resultado() {
    const ordenados = {};
    for (const ruta of Object.keys(campos).sort()) {
      const tipos = {};
      for (const t of Object.keys(campos[ruta].tipos).sort()) tipos[t] = campos[ruta].tipos[t];
      ordenados[ruta] = { documentos: campos[ruta].documentos, tipos };
    }
    const colapsadas = {};
    for (const ruta of Object.keys(ejemplosColapsados).sort()) {
      colapsadas[ruta] = Object.keys(ejemplosColapsados[ruta]).sort();
    }
    return { documentos, campos: ordenados, colapsadas };
  }

  return { agregarDocumento, resultado };
}

module.exports = { tipoDe, formaDeDocumento, crearAcumulador, CLAVE_DINAMICA, PROFUNDIDAD_MAX };
