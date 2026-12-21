'use strict';

/**
 * M3-4 — periodoClave.
 *
 * Sobre `resumenLiq` y `proforma`, todos: ausente / vacío / con valor de `periodo`, `mes` y
 * `anio`; cuántas tienen los tres con valor y cuántas ninguno; formatos de `periodo` y `mes`
 * (letras -> A, dígitos -> 9), con ejemplos al detalle; y, de las que no tienen `periodo`
 * con valor, cuántas tienen una `fecha` válida de la que derivarlo.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { ESTADOS, CON_VALOR, estadoCampo, formaTexto } = require('../lib/contenido');
const { clasificarFecha } = require('../lib/fechas');
const { tipoDe } = require('../lib/forma');

const COLECCIONES = ['resumenLiq', 'proforma'];
const CAMPOS = ['periodo', 'mes', 'anio'];
const MAX_EJEMPLOS = 5;

const formaDe = (v) => (typeof v === 'string' ? `"${formaTexto(v)}"` : tipoDe(v));

module.exports = {
  id: 'm3-4-periodo',
  titulo: 'M3-4 — periodoClave',

  async medir({ lectura }) {
    const md = [];
    const detalle = [];
    const json = {};
    for (const col of COLECCIONES) {
      const docs = await lectura.coleccionCompleta(DATOS + col);
      const porCampo = Object.fromEntries(CAMPOS.map((c) => [c, Object.fromEntries(ESTADOS.map((e) => [e, 0]))]));
      const combinaciones = {};
      const formas = { periodo: {}, mes: {} };
      const ejemplos = { periodo: Object.create(null), mes: Object.create(null) };
      const valoresMes = {};
      const tiposAnio = {};
      let anioMin = null, anioMax = null;
      const sinPeriodo = { total: 0, conFechaValida: 0, formatosFecha: {} };

      for (const { data } of docs) {
        const est = Object.fromEntries(CAMPOS.map((c) => [c, estadoCampo(data, c)]));
        for (const c of CAMPOS) porCampo[c][est[c]]++;
        const con = CAMPOS.filter((c) => est[c] === CON_VALOR);
        contar(combinaciones, con.length === 3 ? 'los tres' : con.length === 0 ? 'ninguno' : `sólo ${con.join(' + ')}`);
        for (const c of ['periodo', 'mes']) {
          if (est[c] !== CON_VALOR) continue;
          const f = formaDe(data[c]);
          contar(formas[c], f);
          const ej = (ejemplos[c][f] ||= []);
          if (ej.length < MAX_EJEMPLOS && ej.indexOf(data[c]) < 0) ej.push(data[c]);
        }
        if (est.mes === CON_VALOR) contar(valoresMes, String(data.mes));
        if (est.anio === CON_VALOR) {
          contar(tiposAnio, tipoDe(data.anio));
          if (typeof data.anio === 'number') { if (anioMin === null || data.anio < anioMin) anioMin = data.anio; if (anioMax === null || data.anio > anioMax) anioMax = data.anio; }
        }
        if (est.periodo !== CON_VALOR) {
          sinPeriodo.total++;
          const cf = clasificarFecha(data.fecha);
          contar(sinPeriodo.formatosFecha, cf.formato);
          if (cf.dia) sinPeriodo.conFechaValida++;
        }
      }

      const ord = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
      const mesesDistintos = Object.keys(valoresMes).length;
      md.push(`### \`${col}\` (${miles(docs.length)} documentos)`, '',
        ...tabla(['Campo', 'Ausente', 'Vacío', 'Con valor'], CAMPOS.map((c) => [`\`${c}\``, ...ESTADOS.map((e) => miles(porCampo[c][e]))]), ['---', '---:', '---:', '---:']), '',
        `Con valor: ${ord(combinaciones).map(([k, n]) => `${k} **${miles(n)}**`).join(', ')}.`, '',
        `Formatos de \`periodo\` (con valor): ${ord(formas.periodo).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—'}.`,
        `Formatos de \`mes\` (con valor): ${ord(formas.mes).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—'}.`,
        mesesDistintos && mesesDistintos <= 24 ? `Valores de \`mes\` (catálogo, ${mesesDistintos}): ${ord(valoresMes).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.` : `Valores distintos de \`mes\`: ${miles(mesesDistintos)}.`,
        `\`anio\` con valor: ${ord(tiposAnio).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—'}${anioMin !== null ? `, de ${anioMin} a ${anioMax}` : ''}.`, '',
        `Sin \`periodo\` con valor: **${miles(sinPeriodo.total)}**; de ellas con \`fecha\` válida para derivarlo: **${miles(sinPeriodo.conFechaValida)}** ` +
        `(formatos de \`fecha\`: ${ord(sinPeriodo.formatosFecha).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—'}).`, '');

      detalle.push(`### \`${col}\`: ejemplos por formato`, '');
      for (const c of ['periodo', 'mes']) {
        detalle.push(...tabla([`Formato de \`${c}\``, 'Ejemplos'], Object.entries(ejemplos[c]).map(([f, ej]) => [f, ej.map((e) => JSON.stringify(e)).join(', ')])), '');
      }
      json[col] = { documentos: docs.length, porCampo, combinaciones, formas, valoresMes: mesesDistintos <= 24 ? valoresMes : mesesDistintos, anio: { tipos: tiposAnio, min: anioMin, max: anioMax }, sinPeriodo };
    }
    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
