'use strict';

/**
 * M3-1 — Estado y uso real de los campos financieros de las liquidaciones viejas.
 *
 * Sobre TODOS los documentos de `resumenLiq` y `proforma`:
 * - valores de `estado` y de `tipo`;
 * - valores de `estadoFinanciero`, más ausentes y vacíos;
 * - ausente / vacío / con valor de `facturaVinculada`, `fechaCobro`, `formaPago`,
 *   `valoresFinancieros` (y `estadoFinanciero`), en total y por año-mes de `fecha`.
 * Extra: `cobrado` (boolean del modelo viejo), porque también diría si hubo cobros.
 *
 * Los valores de `formaPago` y `estadoFinanciero` son de catálogo y van al resumen; los de
 * `fechaCobro` y `facturaVinculada`, sólo al detalle (la forma de `facturaVinculada` la
 * mide M3-7).
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { ESTADOS, CON_VALOR, AUSENTE, VACIO, estadoCampo, anioMes } = require('../lib/contenido');
const { clasificarFecha } = require('../lib/fechas');

const COLECCIONES = ['resumenLiq', 'proforma'];
const CAMPOS = ['estadoFinanciero', 'facturaVinculada', 'fechaCobro', 'formaPago', 'valoresFinancieros'];

const valorDe = (data, campo) => {
  const e = estadoCampo(data, campo);
  if (e === AUSENTE) return '(ausente)';
  if (e === VACIO) return `(vacío: ${JSON.stringify(data[campo])})`;
  return String(data[campo]);
};

module.exports = {
  id: 'm3-1-campos-financieros',
  titulo: 'M3-1 — Estado y uso real de los campos financieros',

  async medir({ lectura }) {
    const md = [];
    const detalle = [];
    const json = {};
    let conValorTotal = 0;

    for (const col of COLECCIONES) {
      const docs = await lectura.coleccionCompleta(DATOS + col);
      const estado = {}, tipo = {}, estadoFin = {}, formaPago = {}, cobrado = {}, formatosFecha = {};
      const porCampo = Object.create(null);
      const porMes = Object.create(null);
      const conValor = Object.create(null); // campo -> [{id, valor}]
      for (const c of CAMPOS) { porCampo[c] = { [AUSENTE]: 0, [VACIO]: 0, [CON_VALOR]: 0 }; conValor[c] = []; }

      for (const { id, data } of docs) {
        contar(estado, valorDe(data, 'estado'));
        contar(tipo, valorDe(data, 'tipo'));
        contar(estadoFin, valorDe(data, 'estadoFinanciero'));
        contar(cobrado, Object.prototype.hasOwnProperty.call(data, 'cobrado') ? String(data.cobrado) : '(ausente)');
        contar(formatosFecha, clasificarFecha(data.fecha).formato);
        const mes = anioMes(data.fecha);
        const fila = (porMes[mes] ||= { docs: 0, cobradoTrue: 0, campos: Object.create(null) });
        fila.docs++;
        if (data.cobrado === true) fila.cobradoTrue++;
        for (const c of CAMPOS) {
          const e = estadoCampo(data, c);
          porCampo[c][e]++;
          const fc = (fila.campos[c] ||= { [AUSENTE]: 0, [VACIO]: 0, [CON_VALOR]: 0 });
          fc[e]++;
          if (e === CON_VALOR) {
            conValor[c].push({ id, fecha: data.fecha, valor: data[c] });
            if (c === 'formaPago') contar(formaPago, String(data[c]));
          }
        }
      }

      const ordenar = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
      md.push(`### \`${col}\` (${miles(docs.length)} documentos, todos)`, '',
        `Formato de \`fecha\`: ${ordenar(formatosFecha).map(([f, n]) => `${f} ${miles(n)}`).join(', ')}.`, '',
        ...tabla(['`estado`', 'Docs'], ordenar(estado).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
        ...tabla(['`tipo`', 'Docs'], ordenar(tipo).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
        ...tabla(['`estadoFinanciero`', 'Docs'], ordenar(estadoFin).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
        'Ausente / vacío / con valor, sobre todos los documentos:', '',
        ...tabla(['Campo', 'Ausente', 'Vacío', 'Con valor'],
          CAMPOS.map((c) => [`\`${c}\``, miles(porCampo[c][AUSENTE]), miles(porCampo[c][VACIO]), `**${miles(porCampo[c][CON_VALOR])}**`]),
          ['---', '---:', '---:', '---:']), '',
        `Extra, \`cobrado\`: ${ordenar(cobrado).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.`, '');
      if (Object.keys(formaPago).length) {
        md.push(`Valores de \`formaPago\` con valor: ${ordenar(formaPago).map(([k, n]) => `"${k}" ${miles(n)}`).join(', ')}.`, '');
      }

      const meses = Object.keys(porMes).sort();
      const celdaMes = (f, c) => {
        const x = f.campos[c] || { [AUSENTE]: 0, [VACIO]: 0, [CON_VALOR]: 0 };
        return `${x[AUSENTE]} / ${x[VACIO]} / ${x[CON_VALOR] ? `**${x[CON_VALOR]}**` : 0}`;
      };
      md.push(`Por año-mes de \`fecha\` (cada celda: ausente / vacío / con valor):`, '',
        ...tabla(['Año-mes', 'Docs', ...CAMPOS.map((c) => `\`${c}\``), '`cobrado` true'],
          meses.map((m) => [m, miles(porMes[m].docs), ...CAMPOS.map((c) => celdaMes(porMes[m], c)), miles(porMes[m].cobradoTrue)]),
          ['---', '---:', ...CAMPOS.map(() => '---:'), '---:']), '');

      const totalConValor = CAMPOS.reduce((s, c) => s + porCampo[c][CON_VALOR], 0);
      conValorTotal += totalConValor;
      md.push(totalConValor === 0
        ? `**En \`${col}\`, la columna "con valor" da 0 en los cinco campos y en todos los meses.**`
        : `**En \`${col}\` hay ${miles(totalConValor)} celdas con valor** (sumando los cinco campos). Ver M3-2 y M3-7 y el detalle.`, '');

      detalle.push(`### \`${col}\`: documentos con valor por campo`, '');
      for (const c of CAMPOS) {
        detalle.push(`#### \`${c}\` (${miles(conValor[c].length)})`, '');
        detalle.push(...(conValor[c].length
          ? tabla(['Doc', 'fecha', 'Valor'], conValor[c].slice(0, 200).map((x) => [x.id, x.fecha, JSON.stringify(x.valor)]))
          : ['- Ninguno.']), '');
      }

      json[col] = { documentos: docs.length, formatosFecha, estado, tipo, estadoFinanciero: estadoFin, cobrado, formaPago, porCampo,
        porMes: Object.fromEntries(meses.map((m) => [m, porMes[m]])), celdasConValor: totalConValor };
    }

    md.push(conValorTotal === 0
      ? '**Conclusión: en `resumenLiq` y `proforma` ninguno de los campos financieros llevó nunca un valor. Queda confirmado que el módulo de Facturación no se usó.**'
      : `**Conclusión: hay ${miles(conValorTotal)} celdas con valor entre las dos colecciones; NO queda confirmado que los campos estén vacíos en toda la historia.** Ver la tabla por campo.`);
    json.celdasConValor = conValorTotal;

    return { resumenMd: md, detalleMd: detalle, resumenJson: json, datos: { celdasConValor: conValorTotal } };
  },
};
