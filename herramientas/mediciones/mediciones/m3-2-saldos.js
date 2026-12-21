'use strict';

/**
 * M3-2 — Saldos.
 *
 * `resumenLiq`, sobre los que tienen `valoresFinancieros`: cuántos tienen `saldo`, `total` o
 * `totalCobrado` distintos de 0, y la suma de cada uno, por `tipo`.
 *
 * `resumenFinanzas`: cuántos tienen cada métrica distinta de 0 y sus sumas, por
 * `tipoEntidad`; rango y conteo por año-mes de `updatedAt` (y de `createdAt`); `entidadId`
 * number contra string, cruzado con `tipoEntidad` y con el año-mes de `updatedAt`.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { distintoDeCero, importe, AUSENTE, VACIO, CON_VALOR, estadoCampo } = require('../lib/contenido');
const { tipoDe } = require('../lib/forma');
const { diaArgentinoDe } = require('../lib/fechas');

const CAMPOS_VF = ['saldo', 'total', 'totalCobrado'];
const METRICAS_RF = ['saldoPendiente', 'totalFacturado', 'totalCobrado', 'cantidadInformes', 'cantidadPendientes'];

const diaDe = (v) => (tipoDe(v) === 'Timestamp' ? diaArgentinoDe(v.toMillis()) : null);

module.exports = {
  id: 'm3-2-saldos',
  titulo: 'M3-2 — Saldos',

  async medir({ lectura }) {
    const md = [];
    const json = {};
    let algoDistintoDeCero = 0;

    // --- resumenLiq.valoresFinancieros
    const liq = await lectura.coleccionCompleta(DATOS + 'resumenLiq');
    const porTipo = Object.create(null);
    const presencia = { [AUSENTE]: 0, [VACIO]: 0, [CON_VALOR]: 0 };
    const tiposCampo = {};
    const formaInicial = { 'saldo === total y totalCobrado === 0': 0, 'otra combinación': 0 };
    for (const { data } of liq) {
      presencia[estadoCampo(data, 'valoresFinancieros')]++;
      const vf = data.valoresFinancieros;
      if (vf === undefined) continue;
      const t = (porTipo[String(data.tipo)] ||= { docs: 0, ...Object.fromEntries(CAMPOS_VF.flatMap((c) => [[`n_${c}`, 0], [`s_${c}`, 0]])) });
      t.docs++;
      if (vf && typeof vf === 'object') contar(formaInicial, vf.saldo === vf.total && vf.totalCobrado === 0 ? 'saldo === total y totalCobrado === 0' : 'otra combinación');
      for (const c of CAMPOS_VF) {
        const v = vf && typeof vf === 'object' ? vf[c] : undefined;
        contar(tiposCampo, `${c}: ${tipoDe(v)}`);
        if (distintoDeCero(v)) { t[`n_${c}`]++; t[`s_${c}`] += v; algoDistintoDeCero++; }
      }
    }
    const tipos = Object.keys(porTipo).sort();
    md.push('### `resumenLiq.valoresFinancieros`', '',
      `Presencia de \`valoresFinancieros\` sobre ${miles(liq.length)}: ausente ${miles(presencia[AUSENTE])}, vacío ${miles(presencia[VACIO])}, con valor ${miles(presencia[CON_VALOR])}.`,
      `Tipos de los subcampos: ${Object.entries(tiposCampo).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.`,
      `Documento por documento: ${Object.entries(formaInicial).map(([k, n]) => `${k} **${miles(n)}**`).join(', ')}.`, '',
      ...tabla(['`tipo`', 'Con `valoresFinancieros`', ...CAMPOS_VF.flatMap((c) => [`\`${c}\` ≠ 0`, `Σ \`${c}\``])],
        tipos.map((k) => [k, miles(porTipo[k].docs), ...CAMPOS_VF.flatMap((c) => [miles(porTipo[k][`n_${c}`]), importe(porTipo[k][`s_${c}`])])]),
        ['---', '---:', ...CAMPOS_VF.flatMap(() => ['---:', '---:'])]), '');
    json.resumenLiq = { presencia, tiposCampo, formaInicial, porTipo };

    // --- resumenFinanzas
    const rf = await lectura.coleccionCompleta(DATOS + 'resumenFinanzas');
    const porEntidad = Object.create(null);
    const mesUpd = {}, mesCre = {};
    let minU = null, maxU = null, minC = null, maxC = null;
    const idPorTipo = Object.create(null), idPorMes = Object.create(null);
    let igualesCreUpd = 0;
    const formaRf = { 'saldoPendiente === totalFacturado, totalCobrado === 0 y cantidadPendientes === cantidadInformes': 0, 'otra combinación': 0 };
    for (const { data } of rf) {
      contar(formaRf, data.saldoPendiente === data.totalFacturado && data.totalCobrado === 0 && data.cantidadPendientes === data.cantidadInformes
        ? 'saldoPendiente === totalFacturado, totalCobrado === 0 y cantidadPendientes === cantidadInformes' : 'otra combinación');
      const te = String(data.tipoEntidad);
      const e = (porEntidad[te] ||= { docs: 0, ...Object.fromEntries(METRICAS_RF.flatMap((c) => [[`n_${c}`, 0], [`s_${c}`, 0]])) });
      e.docs++;
      for (const c of METRICAS_RF) if (distintoDeCero(data[c])) { e[`n_${c}`]++; e[`s_${c}`] += data[c]; algoDistintoDeCero++; }
      const du = diaDe(data.updatedAt), dc = diaDe(data.createdAt);
      const mu = du ? du.slice(0, 7) : `no es Timestamp (${tipoDe(data.updatedAt)})`;
      contar(mesUpd, mu);
      contar(mesCre, dc ? dc.slice(0, 7) : `no es Timestamp (${tipoDe(data.createdAt)})`);
      if (du) { if (!minU || du < minU) minU = du; if (!maxU || du > maxU) maxU = du; }
      if (dc) { if (!minC || dc < minC) minC = dc; if (!maxC || dc > maxC) maxC = dc; }
      if (tipoDe(data.updatedAt) === 'Timestamp' && tipoDe(data.createdAt) === 'Timestamp' && data.updatedAt.toMillis() === data.createdAt.toMillis()) igualesCreUpd++;
      const ti = tipoDe(data.entidadId);
      contar((idPorTipo[te] ||= {}), ti);
      contar((idPorMes[mu] ||= {}), ti);
    }
    const entidades = Object.keys(porEntidad).sort();
    const tiposId = ['number', 'string'];
    md.push(`### \`resumenFinanzas\` (${miles(rf.length)} documentos)`, '',
      ...tabla(['`tipoEntidad`', 'Docs', ...METRICAS_RF.flatMap((c) => [`\`${c}\` ≠ 0`, `Σ`])],
        entidades.map((k) => [k, miles(porEntidad[k].docs), ...METRICAS_RF.flatMap((c) => [miles(porEntidad[k][`n_${c}`]),
          c.startsWith('cantidad') ? miles(porEntidad[k][`s_${c}`]) : importe(porEntidad[k][`s_${c}`])])]),
        ['---', '---:', ...METRICAS_RF.flatMap(() => ['---:', '---:'])]), '',
      `Documento por documento: ${Object.entries(formaRf).map(([k, n]) => `${k} **${miles(n)}**`).join(', ')}.`, '',
      `\`updatedAt\`: mínimo **${minU ?? '—'}**, máximo **${maxU ?? '—'}**. \`createdAt\`: mínimo ${minC ?? '—'}, máximo ${maxC ?? '—'}. Documentos con \`updatedAt\` igual a \`createdAt\` (nunca actualizados): **${miles(igualesCreUpd)}** de ${miles(rf.length)}.`, '',
      ...tabla(['Año-mes', '`updatedAt`', '`createdAt`'],
        [...Object.keys(mesUpd), ...Object.keys(mesCre)].filter((m, i, a) => a.indexOf(m) === i).sort().map((m) => [m, miles(mesUpd[m] || 0), miles(mesCre[m] || 0)]),
        ['---', '---:', '---:']), '',
      '`entidadId` por `tipoEntidad`:', '',
      ...tabla(['`tipoEntidad`', ...tiposId, 'otro'], entidades.map((k) => [k, ...tiposId.map((t) => miles(idPorTipo[k][t] || 0)),
        miles(Object.entries(idPorTipo[k]).filter(([t]) => !tiposId.includes(t)).reduce((s, [, n]) => s + n, 0))]), ['---', '---:', '---:', '---:']), '',
      '`entidadId` por año-mes de `updatedAt`:', '',
      ...tabla(['Año-mes', ...tiposId], Object.keys(idPorMes).sort().map((m) => [m, ...tiposId.map((t) => miles(idPorMes[m][t] || 0))]), ['---', '---:', '---:']), '');
    json.resumenFinanzas = { porEntidad, updatedAt: { min: minU, max: maxU, porMes: mesUpd }, createdAt: { min: minC, max: maxC, porMes: mesCre },
      nuncaActualizados: igualesCreUpd, formaRf, entidadIdPorTipoEntidad: idPorTipo, entidadIdPorMes: idPorMes };

    md.push(algoDistintoDeCero === 0
      ? '**Conclusión: todo da en cero. No hay fuente de saldos dentro de la base: la apertura depende enteramente de una fuente externa.**'
      : `**Hay ${miles(algoDistintoDeCero)} valores distintos de 0 entre las dos colecciones** (ver tablas): la conclusión no es "todo en cero".`);
    json.valoresDistintosDeCero = algoDistintoDeCero;

    return { resumenMd: md, detalleMd: [], resumenJson: json };
  },
};
