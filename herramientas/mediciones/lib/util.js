'use strict';

/**
 * Corre `fn` sobre cada item con a lo sumo `concurrencia` en vuelo. Conserva el orden.
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrencia
 * @param {(item: T, i: number) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function enParalelo(items, concurrencia, fn) {
  const resultados = new Array(items.length);
  let siguiente = 0;
  async function trabajador() {
    while (siguiente < items.length) {
      const i = siguiente++;
      resultados[i] = await fn(items[i], i);
    }
  }
  const n = Math.min(concurrencia, items.length);
  await Promise.all(Array.from({ length: n }, trabajador));
  return resultados;
}

/** Escapa un texto para una celda de tabla Markdown. */
function celda(v) {
  return String(v ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** `n` con separador de miles argentino. */
function miles(n) {
  return n.toLocaleString('es-AR');
}

function porcentaje(parte, total) {
  if (!total) return '—';
  return `${((parte / total) * 100).toFixed(1).replace('.', ',')} %`;
}

/** Prefijo de las colecciones de negocio. */
const DATOS = 'Vantruck/datos/';

/** Valor en una ruta con puntos (`datosPersonales.cuit`); undefined si falta algún tramo. */
function obtener(data, ruta) {
  let v = data;
  for (const k of ruta.split('.')) {
    if (v === null || typeof v !== 'object') return undefined;
    v = v[k];
  }
  return v;
}

/** Cuenta ocurrencias: `contar(obj, clave)` incrementa obj[clave]. */
function contar(obj, clave, n = 1) {
  obj[clave] = (obj[clave] || 0) + n;
}

/** Agrupa items por clave en un diccionario sin prototipo. */
function agrupar(items, claveDe) {
  const grupos = Object.create(null);
  for (const it of items) (grupos[claveDe(it)] ||= []).push(it);
  return grupos;
}

/** Tabla Markdown a partir de encabezados y filas ya armadas. */
function tabla(encabezados, filas, alineacion) {
  const al = alineacion || encabezados.map(() => '---');
  return [
    `| ${encabezados.join(' | ')} |`,
    `|${al.join('|')}|`,
    ...filas.map((f) => `| ${f.map(celda).join(' | ')} |`),
  ];
}

module.exports = { enParalelo, celda, miles, porcentaje, DATOS, obtener, contar, agrupar, tabla };
