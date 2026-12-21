'use strict';

/**
 * M2-5 — noOperativo.
 *
 * Activas, `idChofer` que no resuelve contra `choferes`, rango de `desde` y `hasta` nulo
 * (no disponibilidad abierta).
 */

const { clasificarFecha } = require('../lib/fechas');
const { DATOS, miles, tabla } = require('../lib/util');

module.exports = {
  id: 'm2-5-no-operativo',
  titulo: 'M2-5 — noOperativo',

  async medir({ lectura }) {
    const docs = await lectura.coleccionCompleta(DATOS + 'noOperativo');
    const idsChofer = (await lectura.coleccionCompleta(DATOS + 'choferes')).map((c) => c.data.idChofer);

    const activas = docs.filter((d) => d.data.activa === true);
    const sinResolver = docs.filter((d) => !idsChofer.includes(d.data.idChofer));
    const hastaNulo = docs.filter((d) => d.data.hasta === null);
    const dias = docs.map((d) => clasificarFecha(d.data.desde).dia).filter(Boolean).sort();

    const md = [
      `- Documentos: ${miles(docs.length)}`,
      `- Con \`activa: true\`: **${miles(activas.length)}**`,
      `- \`idChofer\` que no resuelve contra \`choferes\`: **${miles(sinResolver.length)}**`,
      `- \`desde\`: de ${dias[0] ?? '—'} a ${dias[dias.length - 1] ?? '—'} ` +
        `(${miles(docs.length - dias.length)} no interpretables)`,
      `- Con \`hasta\` nulo (abiertas): **${miles(hastaNulo.length)}** ` +
        `(de ellas, activas: ${miles(hastaNulo.filter((d) => d.data.activa === true).length)})`,
    ];

    const detalle = sinResolver.length
      ? ['### idChofer sin resolver', '',
        ...tabla(['Doc', 'idNoDisponibilidad', 'idChofer', 'activa'],
          sinResolver.map((d) => [d.id, d.data.idNoDisponibilidad, d.data.idChofer, d.data.activa]))]
      : [];

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        documentos: docs.length, activas: activas.length, idChoferSinResolver: sinResolver.length,
        desdeMin: dias[0] ?? null, desdeMax: dias[dias.length - 1] ?? null,
        desdeNoInterpretables: docs.length - dias.length,
        hastaNulo: hastaNulo.length, hastaNuloActivas: hastaNulo.filter((d) => d.data.activa === true).length,
      },
    };
  },
};
