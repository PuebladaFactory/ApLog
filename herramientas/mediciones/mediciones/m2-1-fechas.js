'use strict';

/**
 * M2-1 — Formatos de fecha.
 *
 * Clasifica TODOS los valores de los campos de fecha (no una muestra). Al resumen, el
 * conteo por formato y el rango de días interpretables; los ejemplos de "otro" (hasta 20
 * por campo) van al detalle.
 */

const { clasificarFecha, FORMATOS } = require('../lib/fechas');
const { DATOS, miles, contar, tabla } = require('../lib/util');

const EJEMPLOS_OTRO = 20;

/** [colección, ruta del campo]. `x[].y` recorre todos los elementos del array x. */
const CAMPOS = [
  ['operaciones', 'fecha'],
  ['tarifasEventuales', 'fecha'],
  ['tarifasGralChofer', 'fecha'],
  ['tarifasGralCliente', 'fecha'],
  ['tarifasGralProveedor', 'fecha'],
  ['tarifasEspChofer', 'fecha'],
  ['tarifasEspCliente', 'fecha'],
  ['tarifasEspProveedor', 'fecha'],
  ['tarifasPersCliente', 'fecha'],
  ['historialTarifasGralChofer', 'fecha'],
  ['historialTarifasGralCliente', 'fecha'],
  ['historialTarifasGralProveedor', 'fecha'],
  ['historialTarifasEspChofer', 'fecha'],
  ['historialTarifasEspCliente', 'fecha'],
  ['historialTarifasEspProveedor', 'fecha'],
  ['historialTarifasPersCliente', 'fecha'],
  ['legajos', 'documentacion[].fechaVto'],
  ['noOperativo', 'desde'],
  ['noOperativo', 'hasta'],
  ['choferes', 'fechaNac'],
];

/** Valores del campo en un documento: uno, o uno por elemento si la ruta pasa por `[]`. */
function valoresDe(data, ruta) {
  const i = ruta.indexOf('[].');
  if (i < 0) return [{ presente: Object.prototype.hasOwnProperty.call(data, ruta), valor: data[ruta] }];
  const arr = data[ruta.slice(0, i)];
  const sub = ruta.slice(i + 3);
  if (!Array.isArray(arr)) return [];
  return arr.map((el) => ({
    presente: el !== null && typeof el === 'object' && Object.prototype.hasOwnProperty.call(el, sub),
    valor: el && typeof el === 'object' ? el[sub] : undefined,
  }));
}

module.exports = {
  id: 'm2-1-fechas',
  titulo: 'M2-1 — Formatos de fecha',

  async medir({ lectura }) {
    const resultados = [];
    for (const [coleccion, ruta] of CAMPOS) {
      const docs = await lectura.coleccionCompleta(DATOS + coleccion);
      const formatos = {};
      const otros = [];
      let valores = 0;
      let min = null;
      let max = null;
      for (const { id, data } of docs) {
        for (const { presente, valor } of valoresDe(data, ruta)) {
          valores++;
          const { formato, dia } = presente ? clasificarFecha(valor) : { formato: 'ausente', dia: null };
          contar(formatos, formato);
          if (formato === 'otro' && otros.length < EJEMPLOS_OTRO) otros.push({ id, valor });
          if (dia) {
            if (min === null || dia < min) min = dia;
            if (max === null || dia > max) max = dia;
          }
        }
      }
      resultados.push({ coleccion, ruta, documentos: docs.length, valores, formatos, min, max, otros });
    }

    // Columnas: los formatos conocidos y, al final, cualquier otro que haya aparecido.
    const extra = [];
    for (const r of resultados) for (const f of Object.keys(r.formatos)) if (!FORMATOS.includes(f) && !extra.includes(f)) extra.push(f);
    const columnas = [...FORMATOS, ...extra.sort()];

    const md = [
      'Todos los valores, no una muestra. Una fecha con forma reconocida pero inexistente ' +
        '(31/02, mes 13, o un MM/DD leído como DD/MM) cuenta como "otro". "ausente": el campo no ' +
        'está en el documento (o en el elemento del array). Rango: días interpretables, como fecha de negocio.',
      '',
      ...tabla(
        ['Colección', 'Campo', 'Valores', ...columnas, 'Desde', 'Hasta'],
        resultados.map((r) => [
          r.coleccion, r.ruta, miles(r.valores),
          ...columnas.map((c) => (r.formatos[c] ? miles(r.formatos[c]) : '·')),
          r.min || '—', r.max || '—',
        ]),
        ['---', '---', '---:', ...columnas.map(() => '---:'), '---', '---'],
      ),
    ];

    const detalle = [];
    for (const r of resultados.filter((x) => x.otros.length)) {
      detalle.push(`### ${r.coleccion}.${r.ruta} — "otro" (hasta ${EJEMPLOS_OTRO})`, '',
        ...tabla(['Doc', 'Valor'], r.otros.map((o) => [o.id, JSON.stringify(o.valor)])), '');
    }

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        campos: resultados.map((r) => ({
          coleccion: r.coleccion, campo: r.ruta, documentos: r.documentos, valores: r.valores,
          formatos: r.formatos, desde: r.min, hasta: r.max,
        })),
      },
    };
  },
};
