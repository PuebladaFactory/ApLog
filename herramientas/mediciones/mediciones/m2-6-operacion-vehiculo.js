'use strict';

/**
 * M2-6 — Resolución operación → vehículo.
 *
 * Sobre TODAS las operaciones: cuántas entradas de `op.chofer.vehiculo[]` (el snapshot
 * congelado de la propia operación) tienen `dominio === op.patenteChofer`. Una → resuelve;
 * ninguna → la patente no está ni en el array congelado; varias → ambigua.
 *
 * Las ambiguas se agrupan por (chofer.idChofer, patenteChofer). En el resumen la patente
 * va reemplazada por una etiqueta ("patente #1"); la equivalencia está en el detalle.
 *
 * En la misma pasada: `resumenProcesado` presente/ausente/falsy, exacto.
 */

const { DATOS, miles, contar, tabla, agrupar } = require('../lib/util');

const norm = (s) => String(s).trim().toUpperCase().replace(/[\s.\-]/g, '');

module.exports = {
  id: 'm2-6-operacion-vehiculo',
  titulo: 'M2-6 — Resolución operación → vehículo',

  async medir({ lectura }) {
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const choferes = await lectura.coleccionCompleta(DATOS + 'choferes');
    /** idChofer -> dominios normalizados del chofer vivo */
    const dominiosVivos = Object.create(null);
    for (const { data } of choferes) {
      dominiosVivos[data.idChofer] = (Array.isArray(data.vehiculo) ? data.vehiculo : [])
        .map((v) => (v && typeof v.dominio === 'string' ? norm(v.dominio) : null)).filter(Boolean);
    }

    const conteo = { una: 0, ninguna: 0, varias: 0 };
    const ninguna = [];
    const varias = [];
    const motivosNinguna = {};
    const resumenProcesado = {};

    for (const { id, data } of ops) {
      // resumenProcesado
      const rp = data.resumenProcesado;
      contar(resumenProcesado, !Object.prototype.hasOwnProperty.call(data, 'resumenProcesado') ? 'ausente'
        : rp === true ? 'true' : rp === false ? 'false' : `otro (${rp === null ? 'null' : typeof rp})`);

      const patente = data.patenteChofer;
      const chofer = data.chofer && typeof data.chofer === 'object' ? data.chofer : null;
      const arr = chofer && Array.isArray(chofer.vehiculo) ? chofer.vehiculo : null;
      const n = arr ? arr.filter((v) => v && v.dominio === patente).length : 0;
      const fila = { id, idOperacion: data.idOperacion, fecha: data.fecha, idChofer: chofer ? chofer.idChofer : undefined, patente };
      if (n === 1) { conteo.una++; continue; }
      if (n > 1) { conteo.varias++; varias.push(fila); continue; }
      conteo.ninguna++;
      ninguna.push(fila);
      // Por qué no resolvió (sólo para entender el número; no cambia la clasificación)
      let motivo;
      if (typeof patente !== 'string' || patente.trim() === '') motivo = 'patenteChofer vacía o no texto';
      else if (!arr) motivo = 'sin chofer.vehiculo (o no es array)';
      else if (arr.length === 0) motivo = 'chofer.vehiculo vacío';
      else if (arr.some((v) => v && typeof v.dominio === 'string' && norm(v.dominio) === norm(patente))) motivo = 'coincide sólo normalizando (mayúsculas/espacios/guiones)';
      else if ((dominiosVivos[fila.idChofer] || []).includes(norm(patente))) motivo = 'no está en el snapshot, sí en el chofer vivo';
      else motivo = 'no está ni en el snapshot ni en el chofer vivo';
      contar(motivosNinguna, motivo);
    }

    // Ambiguas agrupadas por (idChofer, patente), con etiqueta en lugar de la patente
    const grupos = agrupar(varias, (f) => `${f.idChofer}|${f.patente}`);
    const etiquetas = Object.create(null);
    const filasGrupos = Object.entries(grupos)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([, fs]) => {
        const { idChofer, patente } = fs[0];
        etiquetas[patente] ||= `patente #${Object.keys(etiquetas).length + 1}`;
        return { idChofer, etiqueta: etiquetas[patente], patente, ops: fs.length };
      });

    const md = [
      `Sobre las ${miles(ops.length)} operaciones.`,
      '',
      `- Resuelve (exactamente una entrada con \`dominio === patenteChofer\`): **${miles(conteo.una)}**`,
      `- Ninguna: **${miles(conteo.ninguna)}**`,
      `- Varias (ambigua): **${miles(conteo.varias)}**`,
      '',
    ];
    if (conteo.ninguna) {
      md.push('Motivo de las "ninguna" (sólo para leer el número):', '',
        ...tabla(['Motivo', 'Operaciones'], Object.entries(motivosNinguna).sort((a, b) => b[1] - a[1]).map(([m, n]) => [m, miles(n)]), ['---', '---:']), '');
    }
    if (filasGrupos.length) {
      md.push('Ambiguas por (chofer, patente). La patente va con etiqueta; la real está en el detalle:', '',
        ...tabla(['chofer.idChofer', 'Patente', 'Operaciones'], filasGrupos.map((g) => [g.idChofer, g.etiqueta, miles(g.ops)]), ['---:', '---', '---:']), '');
    }
    md.push(`\`resumenProcesado\` sobre las ${miles(ops.length)}:`, '',
      ...tabla(['Valor', 'Operaciones'], Object.entries(resumenProcesado).sort().map(([k, n]) => [k, miles(n)]), ['---', '---:']),
      '',
      `Ausente o falsy: **${miles(ops.length - (resumenProcesado.true || 0))}**`);

    const detalle = [];
    if (filasGrupos.length) {
      detalle.push('### Etiquetas de las patentes ambiguas', '',
        ...tabla(['Etiqueta', 'Patente', 'chofer.idChofer', 'Operaciones'], filasGrupos.map((g) => [g.etiqueta, g.patente, g.idChofer, g.ops])), '');
    }
    detalle.push(`### Operaciones sin entrada que coincida (${miles(ninguna.length)})`, '',
      ...(ninguna.length
        ? tabla(['idOperacion', 'fecha', 'chofer.idChofer', 'patenteChofer', 'Doc'],
          ninguna.sort((a, b) => (a.idOperacion ?? 0) - (b.idOperacion ?? 0)).map((f) => [f.idOperacion, f.fecha, f.idChofer, f.patente, f.id]))
        : ['- Ninguna.']));

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        operaciones: ops.length, ...conteo, motivosNinguna,
        ambiguasPorGrupo: filasGrupos.map((g) => ({ idChofer: g.idChofer, patente: g.etiqueta, operaciones: g.ops })),
        resumenProcesado, resumenProcesadoAusenteOFalsy: ops.length - (resumenProcesado.true || 0),
      },
    };
  },
};
