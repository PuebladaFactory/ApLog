'use strict';

/**
 * A3 — Volcado de dominios.
 *
 * Recorre `choferes` entero y extrae los dominios del array `vehiculo`.
 *
 * Al resumen, sólo agregados. Al detalle, la lista completa ordenada por dominio y los
 * duplicados agrupados. No clasifica ni marca patentes "sospechosas": la app valida el
 * formato, así que cualquier heurística daría falsos positivos; la revisión es a ojo.
 *
 * Para agrupar se compara el dominio normalizado (mayúsculas, sin espacios, puntos ni
 * guiones). Es comparación, no clasificación: el detalle muestra siempre el texto crudo.
 */

const { celda, miles } = require('../lib/util');

const RUTA_CHOFERES = 'Vantruck/datos/choferes';
const CAMPO_VEHICULOS = 'vehiculo';
const CAMPO_DOMINIO = 'dominio';
/** Campos del chofer que, si existen y son texto o número, identifican la fila en el detalle. */
const CAMPOS_ETIQUETA = ['idChofer', 'apellido', 'nombre'];

function normalizar(dominio) {
  return dominio.trim().toUpperCase().replace(/[\s.\-]/g, '');
}

function etiquetaDe(data) {
  const partes = {};
  for (const campo of CAMPOS_ETIQUETA) {
    const v = data[campo];
    if (typeof v === 'string' || typeof v === 'number') partes[campo] = String(v);
  }
  return partes;
}

module.exports = {
  id: 'dominios',
  titulo: 'A3 — Dominios de los vehículos de choferes',

  async medir({ lectura }) {
    let choferes = 0;
    let vehiculos = 0;
    let sinCampo = 0;
    let noArray = 0;
    let arrayVacio = 0;
    let vehiculosSinDominio = 0;
    let crudoDistintoDeNormalizado = 0;

    /** @type {Array<{dominio: string, crudo: string, idDoc: string, posicion: number, etiqueta: Record<string,string>}>} */
    const filas = [];
    /** dominio normalizado -> filas */
    const porDominio = Object.create(null);

    for (const { id, data } of await lectura.coleccionCompleta(RUTA_CHOFERES)) {
      choferes++;
      const arr = data[CAMPO_VEHICULOS];
      if (arr === undefined) { sinCampo++; continue; }
      if (!Array.isArray(arr)) { noArray++; continue; }
      if (arr.length === 0) { arrayVacio++; continue; }
      const etiqueta = etiquetaDe(data);
      arr.forEach((v, posicion) => {
        vehiculos++;
        const crudo = v && typeof v === 'object' ? v[CAMPO_DOMINIO] : undefined;
        if (typeof crudo !== 'string' || crudo.trim() === '') { vehiculosSinDominio++; return; }
        const dominio = normalizar(crudo);
        if (dominio !== crudo) crudoDistintoDeNormalizado++;
        const fila = { dominio, crudo, idDoc: id, posicion, etiqueta };
        filas.push(fila);
        (porDominio[dominio] ||= []).push(fila);
      });
    }

    const distintos = Object.keys(porDominio).sort();

    /** Dominios en más de un chofer, y en cuántos. */
    const enVariosChoferes = [];
    /** (chofer, dominio) con el dominio repetido dentro del mismo array. */
    const repetidosEnChofer = [];
    for (const dominio of distintos) {
      const grupo = porDominio[dominio];
      const porChofer = Object.create(null);
      for (const f of grupo) (porChofer[f.idDoc] ||= []).push(f);
      const idsChofer = Object.keys(porChofer);
      if (idsChofer.length > 1) enVariosChoferes.push({ dominio, choferes: idsChofer.length, filas: grupo });
      for (const idDoc of idsChofer) {
        if (porChofer[idDoc].length > 1) repetidosEnChofer.push({ dominio, idDoc, filas: porChofer[idDoc] });
      }
    }

    const histograma = {};
    for (const d of enVariosChoferes) histograma[d.choferes] = (histograma[d.choferes] || 0) + 1;
    const choferesConRepetidos = repetidosEnChofer.reduce(
      (acc, r) => (acc.includes(r.idDoc) ? acc : [...acc, r.idDoc]), []).length;
    const choferesSinVehiculos = sinCampo + noArray + arrayVacio;

    // ---- Resumen (sólo agregados)
    const md = [
      `Fuente: \`${RUTA_CHOFERES}\`, campo \`${CAMPO_VEHICULOS}[].${CAMPO_DOMINIO}\`, recorrida completa. ` +
        'Para agrupar se compara el dominio normalizado (mayúsculas, sin espacios, puntos ni guiones).',
      '',
      `- Choferes: ${miles(choferes)}`,
      `- Vehículos: ${miles(vehiculos)}`,
      `- Choferes sin vehículos: ${miles(choferesSinVehiculos)} ` +
        `(campo ausente ${miles(sinCampo)}, array vacío ${miles(arrayVacio)}, no es array ${miles(noArray)})`,
      `- Vehículos sin dominio (ausente, vacío o no texto): ${miles(vehiculosSinDominio)}`,
      `- Dominios cuyo texto crudo difiere del normalizado: ${miles(crudoDistintoDeNormalizado)}`,
      `- Dominios distintos: ${miles(distintos.length)}`,
      `- Dominios en más de un chofer: ${miles(enVariosChoferes.length)}`,
      `- Dominios repetidos dentro del mismo chofer: ${miles(repetidosEnChofer.length)} ` +
        `(en ${miles(choferesConRepetidos)} choferes) — **este es el caso que rompe la resolución por patente**`,
      '',
    ];
    if (enVariosChoferes.length) {
      md.push(
        'Dominios en más de un chofer, por cantidad de choferes:',
        '',
        '| Choferes | Dominios |',
        '|---:|---:|',
        ...Object.keys(histograma).sort((a, b) => a - b).map((k) => `| ${k} | ${miles(histograma[k])} |`),
      );
    }

    // ---- Detalle (local)
    const etq = (f) => CAMPOS_ETIQUETA.map((c) => celda(f.etiqueta[c])).join(' | ');
    const encabezadoFilas = [
      `| Dominio | Texto crudo | Doc chofer | Posición | ${CAMPOS_ETIQUETA.join(' | ')} |`,
      `|---|---|---|---:|${CAMPOS_ETIQUETA.map(() => '---').join('|')}|`,
    ];
    const filaMd = (f) => `| ${celda(f.dominio)} | ${celda(f.crudo)} | ${celda(f.idDoc)} | ${f.posicion} | ${etq(f)} |`;
    const ordenadas = [...filas].sort((a, b) =>
      a.dominio.localeCompare(b.dominio) || a.idDoc.localeCompare(b.idDoc) || a.posicion - b.posicion);

    const detalle = [];
    detalle.push('### Repetidos dentro del mismo chofer', '');
    if (repetidosEnChofer.length) {
      detalle.push(...encabezadoFilas, ...repetidosEnChofer.flatMap((r) => r.filas.map(filaMd)), '');
    } else {
      detalle.push('- Ninguno.', '');
    }
    detalle.push('### Dominios en más de un chofer', '');
    if (enVariosChoferes.length) {
      for (const d of enVariosChoferes) {
        detalle.push(`#### ${d.dominio} — ${d.choferes} choferes`, '', ...encabezadoFilas, ...d.filas.map(filaMd), '');
      }
    } else {
      detalle.push('- Ninguno.', '');
    }
    detalle.push(`### Lista completa (${miles(ordenadas.length)} vehículos con dominio), ordenada por dominio`, '',
      ...encabezadoFilas, ...ordenadas.map(filaMd));

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        choferes, vehiculos, choferesSinVehiculos,
        choferesSinCampo: sinCampo, choferesArrayVacio: arrayVacio, choferesNoArray: noArray,
        vehiculosSinDominio, crudoDistintoDeNormalizado,
        dominiosDistintos: distintos.length,
        dominiosEnVariosChoferes: enVariosChoferes.length,
        histogramaChoferesPorDominio: histograma,
        repetidosEnMismoChofer: repetidosEnChofer.length,
        choferesConRepetidos,
      },
    };
  },
};
