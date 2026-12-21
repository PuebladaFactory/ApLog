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

module.exports = { enParalelo, celda, miles, porcentaje };
