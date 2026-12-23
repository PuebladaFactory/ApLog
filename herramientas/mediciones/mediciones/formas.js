'use strict';

/**
 * A2 — Forma de cada colección.
 *
 * Esquema observado sobre una muestra: todos los documentos si son 200 o menos, si no los
 * primeros 200 por id. Por campo: ruta, tipos observados y en cuántos documentos de la
 * muestra apareció. Un campo con más de un tipo es un hallazgo aparte.
 *
 * Ningún valor sale en el resumen: sólo nombres de campo, tipos y frecuencias. Las claves
 * de mapa que son datos se colapsan en `<clave>` (ver lib/forma.js); las reales van al
 * detalle.
 */

const { crearAcumulador, CLAVE_DINAMICA, PROFUNDIDAD_MAX } = require('../lib/forma');
const { enParalelo, celda, miles, porcentaje } = require('../lib/util');

const TAMANIO_MUESTRA = 200;
const CONCURRENCIA = 6;

module.exports = {
  id: 'formas',
  titulo: 'A2 — Forma de cada colección',
  /** Lee `resultados.inventario.colecciones`: no se corre sola (`--solo`). */
  dependeDe: ['inventario'],

  async medir({ lectura, resultados }) {
    /** @type {import('./inventario').ColeccionMedida[]} */
    const colecciones = resultados.inventario.colecciones.filter((c) => c.conteo > 0);

    const formas = await enParalelo(colecciones, CONCURRENCIA, async (c) => {
      const acc = crearAcumulador();
      const docs = await lectura.muestra(c.ruta, TAMANIO_MUESTRA);
      for (const d of docs) acc.agregarDocumento(d.data);
      return { ruta: c.ruta, total: c.conteo, ...acc.resultado() };
    });

    // Campos con más de un tipo
    const multitipo = [];
    for (const f of formas) {
      for (const [ruta, campo] of Object.entries(f.campos)) {
        const tipos = Object.keys(campo.tipos);
        if (tipos.length > 1) {
          multitipo.push({
            coleccion: f.ruta, campo: ruta, tipos: campo.tipos,
            soloPorNull: tipos.length === 2 && tipos.includes('null'),
          });
        }
      }
    }

    // ---- Resumen
    const tiposTexto = (tipos) => Object.entries(tipos).map(([t, n]) => `${t} (${n})`).join(', ');
    const md = [
      `Muestra: hasta ${TAMANIO_MUESTRA} documentos por colección (todos si hay ${TAMANIO_MUESTRA} o menos; ` +
        `si no, los primeros ${TAMANIO_MUESTRA} por id). Rutas aplanadas hasta ${PROFUNDIDAD_MAX} niveles; ` +
        '`x[]` es la forma del primer elemento de un array. `' + CLAVE_DINAMICA + '` agrupa claves de mapa ' +
        'que son datos (ids, patentes…): las reales están en el detalle. Entre paréntesis, en cuántos ' +
        'documentos de la muestra apareció cada tipo.',
      '',
      '### Campos con más de un tipo',
      '',
    ];
    if (multitipo.length) {
      md.push(
        '| Colección | Campo | Tipos | Sólo por `null` |',
        '|---|---|---|:---:|',
        ...multitipo.map((m) =>
          `| ${celda(m.coleccion)} | ${celda(m.campo)} | ${celda(tiposTexto(m.tipos))} | ${m.soloPorNull ? 'sí' : '**no**'} |`),
        '',
      );
    } else {
      md.push('- Ninguno.', '');
    }

    for (const f of formas) {
      md.push(
        `### ${f.ruta}`,
        '',
        `Muestra: ${miles(f.documentos)} de ${miles(f.total)} documentos.`,
        '',
        '| Campo | Tipos | Presencia |',
        '|---|---|---:|',
        ...Object.entries(f.campos).map(([ruta, campo]) =>
          `| ${celda(ruta)} | ${celda(tiposTexto(campo.tipos))} | ` +
            `${campo.documentos}/${f.documentos} (${porcentaje(campo.documentos, f.documentos)}) |`),
        '',
      );
    }

    // ---- Detalle: claves reales colapsadas
    const detalle = [];
    const conColapsadas = formas.filter((f) => Object.keys(f.colapsadas).length);
    if (conColapsadas.length) {
      detalle.push(`Claves de mapa colapsadas en \`${CLAVE_DINAMICA}\` (hasta 5 ejemplos por ruta):`, '');
      for (const f of conColapsadas) {
        detalle.push(`### ${f.ruta}`, '');
        for (const [ruta, claves] of Object.entries(f.colapsadas)) {
          detalle.push(`- \`${ruta}\`: ${claves.map((k) => `\`${k}\``).join(', ')}`);
        }
        detalle.push('');
      }
    }

    // JSON: sin los ejemplos de claves colapsadas (son valores)
    const formasJson = {};
    for (const f of formas) {
      formasJson[f.ruta] = { muestra: f.documentos, total: f.total, campos: f.campos };
    }

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: { tamanioMuestra: TAMANIO_MUESTRA, multitipo, formas: formasJson },
      datos: { formas },
    };
  },
};
