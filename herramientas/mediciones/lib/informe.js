'use strict';

/**
 * Acumula las secciones de cada medición y emite:
 *   <marca>-resumen.md    compartible: conteos, formas, agregados. Sin valores de datos.
 *   <marca>-resumen.json  lo mismo en estructura, para diffear pasadas entre sí.
 *   <marca>-detalle.md    LOCAL: listas crudas (patentes, ids, claves reales).
 */

const fs = require('node:fs');
const path = require('node:path');
const { miles } = require('./util');

/** Marca de tiempo local para nombres de archivo: 2026-12-21T15-04-05 */
function marcaDeTiempo(fecha) {
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}` +
    `T${p(fecha.getHours())}-${p(fecha.getMinutes())}-${p(fecha.getSeconds())}`
  );
}

function fechaLegible(fecha) {
  return fecha.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' });
}

/**
 * @typedef {Object} Seccion
 * @property {string} id
 * @property {string} titulo
 * @property {string[]} resumenMd  líneas Markdown, sin valores de datos
 * @property {string[]} detalleMd  líneas Markdown, con valores (local)
 * @property {unknown} resumenJson
 * @property {number} duracionMs
 */

function crearInforme({ proyecto, inicio, solo = null }) {
  /** @type {Seccion[]} */
  const secciones = [];
  const meta = {
    proyecto,
    inicio: inicio.toISOString(),
    /** id de la única medición corrida con `--solo`, o null si fue la tanda completa. */
    solo,
    totalDocumentos: /** @type {number|null} */ (null),
    totalEsperado: /** @type {number|null} */ (null),
    duracionMs: /** @type {number|null} */ (null),
    lecturas: /** @type {unknown} */ (null),
  };

  function agregarSeccion(seccion) {
    secciones.push(seccion);
  }

  function encabezado(tipo) {
    const lineas = [
      `# Mediciones de Vantruck — ${tipo}`,
      '',
      `- Corrida: ${fechaLegible(inicio)}`,
      `- Proyecto medido: \`${meta.proyecto}\``,
    ];
    if (meta.solo) lineas.push(`- Corrida parcial: sólo \`${meta.solo}\` (\`--solo\`)`);
    if (meta.totalDocumentos !== null) {
      const contraste =
        meta.totalEsperado === null
          ? ''
          : meta.totalDocumentos === meta.totalEsperado
            ? ` (coincide con los ${miles(meta.totalEsperado)} del import)`
            : ` (**no coincide** con los ${miles(meta.totalEsperado)} del import: ` +
              `diferencia ${miles(meta.totalDocumentos - meta.totalEsperado)})`;
      lineas.push(`- Total de documentos: ${miles(meta.totalDocumentos)}${contraste}`);
    }
    if (meta.duracionMs !== null) {
      lineas.push(`- Duración: ${(meta.duracionMs / 1000).toFixed(1)} s`);
    }
    lineas.push('');
    return lineas;
  }

  /**
   * @param {string} dir carpeta de salida (se crea si no existe)
   * @returns {{ resumenMd: string, resumenJson: string, detalleMd: string }}
   */
  function escribir(dir) {
    fs.mkdirSync(dir, { recursive: true });
    const marca = marcaDeTiempo(inicio);
    const rutas = {
      resumenMd: path.join(dir, `${marca}-resumen.md`),
      resumenJson: path.join(dir, `${marca}-resumen.json`),
      detalleMd: path.join(dir, `${marca}-detalle.md`),
    };

    const resumen = [...encabezado('resumen (compartible)')];
    const detalle = [
      ...encabezado('detalle (LOCAL, no compartir)'),
      '> Este archivo contiene datos del cliente (patentes, ids, claves reales). No se comparte.',
      '',
    ];
    for (const s of secciones) {
      resumen.push(`## ${s.titulo}`, '', ...s.resumenMd, '');
      if (s.detalleMd.length) detalle.push(`## ${s.titulo}`, '', ...s.detalleMd, '');
    }

    const json = { meta, mediciones: {} };
    for (const s of secciones) json.mediciones[s.id] = s.resumenJson;

    fs.writeFileSync(rutas.resumenMd, resumen.join('\n'), 'utf8');
    fs.writeFileSync(rutas.resumenJson, JSON.stringify(json, null, 2) + '\n', 'utf8');
    fs.writeFileSync(rutas.detalleMd, detalle.join('\n'), 'utf8');
    return rutas;
  }

  return { meta, agregarSeccion, escribir };
}

module.exports = { crearInforme };
