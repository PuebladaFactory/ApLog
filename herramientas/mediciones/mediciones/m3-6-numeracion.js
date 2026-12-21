'use strict';

/**
 * M3-6 — Numeración de liquidaciones (`numeroInterno` de `resumenLiq` y `proforma`).
 *
 * Prefijo = el texto antes de los dígitos finales; número = los dígitos finales. Se compara
 * el máximo por prefijo contra el numerador cuyo id son las letras del prefijo (LQCH, LQCL,
 * LQPR). Repetidos y huecos (entre 1 y el máximo) por prefijo, sobre las dos colecciones
 * juntas y también por colección.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { formaTexto } = require('../lib/contenido');
const { tipoDe } = require('../lib/forma');

const COLECCIONES = ['resumenLiq', 'proforma'];
const MAX_RANGOS_RESUMEN = 40;

function rangos(nums) {
  const r = [];
  for (const n of nums) {
    const u = r[r.length - 1];
    if (u && n === u[1] + 1) u[1] = n; else r.push([n, n]);
  }
  return r.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`));
}

module.exports = {
  id: 'm3-6-numeracion',
  titulo: 'M3-6 — Numeración de liquidaciones',

  async medir({ lectura }) {
    const numeradores = Object.create(null);
    for (const { id, data } of await lectura.coleccionCompleta(DATOS + 'numeradores')) numeradores[id] = data.ultimoNumero;

    const entradas = [];
    const formas = {}, sinNumero = {}, tipoPrefijo = {};
    for (const col of COLECCIONES) {
      for (const { id, data } of await lectura.coleccionCompleta(DATOS + col)) {
        const v = data.numeroInterno;
        if (typeof v !== 'string') { contar(sinNumero, `${col}: ${tipoDe(v)}`); continue; }
        contar(formas, `${col}: "${formaTexto(v)}"`);
        const m = /^(.*?)(\d+)$/.exec(v.trim());
        if (!m) { contar(sinNumero, `${col}: texto sin dígitos finales`); continue; }
        const prefijo = m[1];
        entradas.push({ col, id, valor: v, prefijo, numero: Number(m[2]), tipo: String(data.tipo) });
        contar(tipoPrefijo, `${col} | ${data.tipo} | ${prefijo}`);
      }
    }

    const md = [];
    const detalle = [];
    const json = { formas, sinNumero, numeradores, prefijos: {} };
    const ord = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
    md.push(`Formatos de \`numeroInterno\`: ${ord(formas).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.`,
      Object.keys(sinNumero).length ? `Sin número interpretable: ${ord(sinNumero).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.` : 'Todos los `numeroInterno` son texto con dígitos finales.', '',
      'Colección × `tipo` × prefijo:', '',
      ...tabla(['Colección', '`tipo`', 'Prefijo', 'Docs'], ord(tipoPrefijo).map(([k, n]) => [...k.split(' | ').map((x, i) => (i === 2 ? `"${x}"` : x)), miles(n)]), ['---', '---', '---', '---:']), '');

    const prefijos = entradas.map((e) => e.prefijo).filter((p, i, a) => a.indexOf(p) === i).sort();
    const filas = [];
    for (const p of prefijos) {
      const delP = entradas.filter((e) => e.prefijo === p);
      const clave = p.replace(/[^A-Za-z]/g, '');
      const ultimo = Object.prototype.hasOwnProperty.call(numeradores, clave) ? numeradores[clave] : undefined;
      const max = Math.max(...delP.map((e) => e.numero));
      const min = Math.min(...delP.map((e) => e.numero));
      const porNumero = Object.create(null);
      for (const e of delP) (porNumero[e.numero] ||= []).push(e);
      const repetidos = Object.entries(porNumero).filter(([, es]) => es.length > 1);
      const distintos = Object.keys(porNumero).length;
      const faltan = [];
      for (let n = 1; n <= max; n++) if (!porNumero[n]) faltan.push(n);
      const rs = rangos(faltan);
      const estado = ultimo === undefined ? 'sin numerador' : max === ultimo ? 'al día' : max > ultimo ? `ADELANTADO (+${max - ultimo})` : `atrasado (−${ultimo - max})`;
      const porCol = COLECCIONES.map((c) => `${c} ${miles(delP.filter((e) => e.col === c).length)}`).join(', ');
      filas.push([`"${p}"`, porCol, miles(min), miles(max), ultimo === undefined ? '—' : `${clave} ${miles(ultimo)}`, estado, miles(repetidos.length), miles(faltan.length)]);
      md.push(`- \`"${p}"\`: huecos entre 1 y ${max}: **${miles(faltan.length)}** números en ${miles(rs.length)} rangos` +
        (rs.length === 0 ? '.' : rs.length <= MAX_RANGOS_RESUMEN ? `: ${rs.join(', ')}.` : ` (los rangos, en el detalle).`) +
        (repetidos.length ? ` Repetidos: ${repetidos.map(([n, es]) => `${n} ×${es.length} (${es.map((e) => e.col).join(', ')})`).join('; ')}.` : ''));
      detalle.push(`### Prefijo "${p}"`, '', `Huecos: ${rs.join(', ') || 'ninguno'}`, '',
        ...(repetidos.length ? tabla(['Número', 'Documentos'], repetidos.map(([n, es]) => [n, es.map((e) => `${e.col}/${e.id} (${e.valor})`).join(', ')])) : ['- Sin repetidos.']), '');
      json.prefijos[p] = { porColeccion: porCol, min, max, numerador: clave, ultimoNumero: ultimo, estado, distintos, repetidos: repetidos.length, huecos: faltan.length, rangosHuecos: rs.length };
    }
    md.unshift(...tabla(['Prefijo', 'Docs por colección', 'Mín', 'Máx', 'Numerador', 'Estado', 'Números repetidos', 'Huecos'], filas,
      ['---', '---', '---:', '---:', '---', '---', '---:', '---:']), '');
    const sinUso = Object.keys(numeradores).filter((n) => !prefijos.some((p) => p.replace(/[^A-Za-z]/g, '') === n));
    md.push('', sinUso.length ? `Numeradores sin prefijo asociado: ${sinUso.join(', ')}.` : 'Todos los numeradores tienen prefijo asociado.');
    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
