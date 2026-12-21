'use strict';

/**
 * M2-4 — Legajos contra choferes.
 *
 * Join `legajos.idChofer` = `choferes.idChofer`. Huérfanos, choferes con más de un legajo,
 * choferes sin legajo, legajos con `documentacion` vacía y, en los que tienen, entradas con
 * `fechaVto` nula y `sinVto` en falso (documentación con vencimiento y sin fecha).
 */

const { DATOS, miles, tabla, agrupar } = require('../lib/util');

module.exports = {
  id: 'm2-4-legajos',
  titulo: 'M2-4 — Legajos contra choferes',

  async medir({ lectura }) {
    const choferes = await lectura.coleccionCompleta(DATOS + 'choferes');
    const legajos = await lectura.coleccionCompleta(DATOS + 'legajos');
    const idsChofer = choferes.map((c) => c.data.idChofer);

    const huerfanos = legajos.filter((l) => !idsChofer.includes(l.data.idChofer));
    const porChofer = agrupar(legajos.filter((l) => idsChofer.includes(l.data.idChofer)), (l) => l.data.idChofer);
    const duplicados = Object.entries(porChofer).filter(([, ls]) => ls.length > 1);
    const sinLegajo = choferes.filter((c) => !porChofer[c.data.idChofer]);

    let docVacia = 0;
    let docNoArray = 0;
    let conDoc = 0;
    let entradas = 0;
    let vtoNuloSinVtoFalso = 0;
    let vtoVacioSinVtoFalso = 0;
    let legajosAfectados = 0;
    for (const { data } of legajos) {
      const doc = data.documentacion;
      if (!Array.isArray(doc)) { docNoArray++; continue; }
      if (doc.length === 0) { docVacia++; continue; }
      conDoc++;
      let afectado = false;
      for (const e of doc) {
        entradas++;
        if (e && e.sinVto === false && e.fechaVto === null) { vtoNuloSinVtoFalso++; afectado = true; }
        if (e && e.sinVto === false && typeof e.fechaVto === 'string' && e.fechaVto.trim() === '') { vtoVacioSinVtoFalso++; afectado = true; }
      }
      if (afectado) legajosAfectados++;
    }

    const md = [
      `- Legajos: ${miles(legajos.length)}; choferes: ${miles(choferes.length)}`,
      `- Legajos huérfanos (su \`idChofer\` no está en \`choferes\`): **${miles(huerfanos.length)}**`,
      `- Choferes con más de un legajo: **${miles(duplicados.length)}** ` +
        `(${miles(duplicados.reduce((s, [, ls]) => s + ls.length, 0))} legajos)`,
      `- Choferes sin legajo: **${miles(sinLegajo.length)}**`,
      `- Legajos con \`documentacion\` vacía: **${miles(docVacia)}** de ${miles(legajos.length)}` +
        (docNoArray ? ` (y ${docNoArray} donde no es array)` : ''),
      `- Legajos con documentación: ${miles(conDoc)}, con ${miles(entradas)} entradas`,
      `- Entradas con \`fechaVto\` nula y \`sinVto\` falso: **${miles(vtoNuloSinVtoFalso)}**` +
        (vtoVacioSinVtoFalso ? ` (más ${vtoVacioSinVtoFalso} con \`fechaVto\` vacía)` : '') +
        `, en ${miles(legajosAfectados)} legajos`,
    ];

    const detalle = [
      '### Huérfanos', '',
      ...(huerfanos.length
        ? tabla(['Doc', 'idLegajo', 'idChofer'], huerfanos.map((l) => [l.id, l.data.idLegajo, l.data.idChofer]))
        : ['- Ninguno.']),
      '', '### Choferes con más de un legajo', '',
      ...(duplicados.length
        ? tabla(['idChofer', 'Legajos (idLegajo / doc)'],
          duplicados.map(([idChofer, ls]) => [idChofer, ls.map((l) => `${l.data.idLegajo} / ${l.id}`).join('; ')]))
        : ['- Ninguno.']),
      '', '### Choferes sin legajo', '',
      ...(sinLegajo.length ? tabla(['Doc', 'idChofer'], sinLegajo.map((c) => [c.id, c.data.idChofer])) : ['- Ninguno.']),
    ];

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        legajos: legajos.length, choferes: choferes.length, huerfanos: huerfanos.length,
        choferesConVariosLegajos: duplicados.length, choferesSinLegajo: sinLegajo.length,
        documentacionVacia: docVacia, documentacionNoArray: docNoArray, legajosConDocumentacion: conDoc,
        entradas, vtoNuloSinVtoFalso, vtoVacioSinVtoFalso, legajosAfectados,
      },
    };
  },
};
