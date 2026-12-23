'use strict';

/**
 * M5 — `idTarifa` en las operaciones.
 *
 * M5-1. Sobre TODAS las operaciones: cobertura de `chofer.idTarifa` y `cliente.idTarifa`
 *   (con valor = número distinto de 0). De las que no lo tienen, cuántas son eventuales por
 *   tres criterios separados: `tarifaTipo.eventual === true`, `tarifaEventual` con contenido
 *   real (algún `valor` ≠ 0 o `concepto` no vacío en chofer o cliente) y presencia de su
 *   `idOperacion` en `tarifasEventuales`. De las que lo tienen: si el id resuelve contra las
 *   versiones de las 14 colecciones de tarifas (vigente o historial, y de qué familia), si
 *   la versión es de la misma entidad que la operación, y si no resuelve, si está en
 *   `tarifasEventuales.idTarifa`.
 *
 * M5-2. Para las colisiones reales de M4-1 (misma `fecha`, mismo día en Argentina):
 *   anterior y posterior por `idTarifa`, minutos entre ambas, y cuántas operaciones
 *   referencian cada una por `chofer.idTarifa` o `cliente.idTarifa`.
 */

const { DATOS, miles, tabla, contar } = require('../lib/util');
const { anioMes } = require('../lib/contenido');
const { clasificarFecha, hoyArgentina } = require('../lib/fechas');

const FAMILIAS = ['GralChofer', 'GralCliente', 'GralProveedor', 'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente'];
const conValor = (v) => typeof v === 'number' && Number.isFinite(v) && v !== 0;

const p2 = (n) => String(n).padStart(2, '0');
function msDe(v) {
  const t = String(v);
  const ms = t.length > 13 ? Number(t.slice(0, 13)) : v;
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}
function instanteAR(ms) {
  const f = new Date(ms - 3 * 3600 * 1000);
  return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())} ${p2(f.getUTCHours())}:${p2(f.getUTCMinutes())}:${p2(f.getUTCSeconds())}`;
}

module.exports = {
  id: 'm5-idtarifa-operaciones',
  titulo: 'M5 — idTarifa en las operaciones',
  /** M5-2 lee las colisiones de M4; sola, las daría vacías sin avisar. */
  dependeDe: ['m4-tarifas-y-total'],

  async medir({ lectura, resultados }) {
    // Índice de versiones por idTarifa (puede haber el mismo id en vigente e historial).
    const versiones = Object.create(null);
    for (const fam of FAMILIAS) {
      for (const [col, origen] of [[`tarifas${fam}`, 'vigente'], [`historialTarifas${fam}`, 'historial']]) {
        for (const { data } of await lectura.coleccionCompleta(DATOS + col)) {
          (versiones[String(data.idTarifa)] ||= []).push({ fam, origen, idCliente: data.idCliente, idChofer: data.idChofer, idProveedor: data.idProveedor });
        }
      }
    }
    // Intervalo de cada versión: inicio = día AR del instante de idTarifa; fin = inicio de la siguiente del linaje.
    const diaAR = (ms) => instanteAR(ms).slice(0, 10);
    const intervalo = Object.create(null);
    {
      const linajes = Object.create(null);
      for (const [id, vs] of Object.entries(versiones)) {
        const v = vs[0];
        const ent = ['idCliente', 'idChofer', 'idProveedor'].filter((c) => conValor(v[c])).map((c) => c + '=' + v[c]).join(',') || 'general';
        (linajes[v.fam + '|' + ent] ||= []).push({ id, ms: msDe(Number(id)) });
      }
      for (const lista of Object.values(linajes)) {
        lista.sort((a, b) => a.ms - b.ms);
        lista.forEach((x, i) => { intervalo[x.id] = { desde: diaAR(x.ms), hasta: lista[i + 1] ? diaAR(lista[i + 1].ms) : null }; });
      }
    }
    const eventuales = await lectura.coleccionCompleta(DATOS + 'tarifasEventuales');
    const idOpEventual = Object.create(null);
    const idTarifaEventual = Object.create(null);
    for (const { data } of eventuales) { idOpEventual[String(data.idOperacion)] = true; idTarifaEventual[String(data.idTarifa)] = true; }

    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const refs = Object.create(null); // idTarifa -> { chofer, cliente }
    const lados = {};
    const sinIdCriterios = {};
    const detalleNoResuelven = [];
    const sinIdNoEventual = {}; // lado -> { porMes, porTipoLado, porEstado }

    // R7: vivas (no liquidadas de los dos lados, sin las descartadas por fecha) con una referencia
    // fuera del intervalo en un lado libre (sin liquidar y sin proforma).
    const panel = { vivas: 0, conRefFueraEnLadoLibre: 0, porLado: { chofer: 0, cliente: 0 } };

    for (const { id, data } of ops) {
      const evTipo = !!(data.tarifaTipo && data.tarifaTipo.eventual === true);
      const est = data.estado && typeof data.estado === 'object' ? data.estado : {};
      const diaOp = clasificarFecha(data.fecha).dia;
      const migrada = !!diaOp && diaOp >= '2025-01-01' && diaOp <= hoyArgentina();
      const liq = { cliente: est.facCliente === true || est.facturada === true, chofer: est.facChofer === true || est.facturada === true };
      const viva = migrada && !(liq.cliente && liq.chofer);
      const libre = { cliente: !liq.cliente && est.proformaCl !== true, chofer: !liq.chofer && est.proformaCh !== true };
      if (viva) panel.vivas++;
      let fueraLibre = false;
      const te = data.tarifaEventual;
      const evContenido = !!te && typeof te === 'object' &&
        ['chofer', 'cliente'].some((l) => te[l] && (conValor(te[l].valor) || (typeof te[l].concepto === 'string' && te[l].concepto.trim() !== '')));
      const evColeccion = !!idOpEventual[String(data.idOperacion)];

      for (const lado of ['chofer', 'cliente']) {
        const L = (lados[lado] ||= { conId: 0, sinId: 0, resuelve: 0, resuelveVigente: 0, resuelveSoloHistorial: 0,
          porFamilia: {}, entidadCoincide: 0, entidadNoCoincide: 0, noResuelve: 0, noResuelveEsEventual: 0,
          noResuelvePorTipoOp: {}, conIdYEventualTipo: 0 });
        const ref = data[lado] && data[lado].idTarifa;
        if (!conValor(ref)) {
          L.sinId++;
          const k = `tarifaTipo.eventual ${evTipo ? 'sí' : 'no'} · tarifaEventual con contenido ${evContenido ? 'sí' : 'no'} · en tarifasEventuales ${evColeccion ? 'sí' : 'no'}`;
          contar((sinIdCriterios[lado] ||= {}), k);
          if (!evTipo && !evContenido && !evColeccion) {
            const S = (sinIdNoEventual[lado] ||= { porMes: {}, porTipoLado: {}, valorRef: {} });
            contar(S.porMes, anioMes(data.fecha));
            const tl = (data[lado] && data[lado].tarifaTipo) || {};
            contar(S.porTipoLado, ['general', 'especial', 'personalizada', 'eventual'].filter((t) => tl[t] === true).join('+') || '(ninguno)');
            contar(S.valorRef, ref === undefined ? 'ausente' : ref === null ? 'null' : ref === 0 ? '0' : typeof ref);
          }
          continue;
        }
        L.conId++;
        if (evTipo) L.conIdYEventualTipo++;
        (refs[String(ref)] ||= { chofer: 0, cliente: 0 })[lado]++;
        const vs = versiones[String(ref)];
        if (!vs) {
          L.noResuelve++;
          if (idTarifaEventual[String(ref)]) L.noResuelveEsEventual++;
          const tt = data.tarifaTipo || {};
          contar(L.noResuelvePorTipoOp, ['general', 'especial', 'personalizada', 'eventual'].filter((t) => tt[t] === true).join('+') || '(ninguno)');
          detalleNoResuelven.push([id, data.idOperacion, data.fecha, lado, ref, idTarifaEventual[String(ref)] ? 'sí' : 'no']);
          continue;
        }
        L.resuelve++;
        if (vs.some((v) => v.origen === 'vigente')) L.resuelveVigente++; else L.resuelveSoloHistorial++;
        contar(L.porFamilia, vs[0].fam);
        // Entidad: la versión es general (todos los ids en 0) o su id ≠ 0 coincide con el de la operación.
        const v = vs[0];
        const opIds = { idCliente: data.cliente && data.cliente.idCliente, idChofer: data.chofer && data.chofer.idChofer,
          idProveedor: data.chofer && data.chofer.idProveedor };
        const propios = ['idCliente', 'idChofer', 'idProveedor'].filter((c) => conValor(v[c]));
        const coincide = propios.every((c) => v[c] === opIds[c] || (c === 'idProveedor' && v[c] === data.idProveedor));
        if (coincide) L.entidadCoincide++; else L.entidadNoCoincide++;
        const iv = intervalo[String(ref)];
        const dia = clasificarFecha(data.fecha).dia;
        const pos = !dia ? 'fecha no interpretable' : dia < iv.desde ? 'antes del inicio' : iv.hasta && dia >= iv.hasta ? 'después del fin' : 'dentro';
        contar((L.intervalo ||= {}), pos);
        if (pos !== 'dentro' && pos !== 'fecha no interpretable' && viva && libre[lado]) { panel.porLado[lado]++; fueraLibre = true; }
        if (pos !== 'dentro' && pos !== 'fecha no interpretable') {
          const dist = pos === 'después del fin' ? (dia === iv.hasta ? 'el mismo día del fin' : 'días después del fin')
            : 'antes del inicio';
          contar((L.fuera ||= {}), `${vs[0].fam} · ${dist}`);
        }
      }
      if (fueraLibre) panel.conRefFueraEnLadoLibre++;
    }

    const md = [`Operaciones: **${miles(ops.length)}**. Versiones de tarifa indexadas: **${miles(Object.values(versiones).reduce((s, x) => s + x.length, 0))}** ` +
      `(${miles(Object.keys(versiones).length)} \`idTarifa\` distintos). \`tarifasEventuales\`: ${miles(eventuales.length)}.`, ''];
    md.push('Intervalo de una versión: desde el día (Argentina) del instante de su `idTarifa` hasta el de la siguiente del mismo linaje (familia vieja y entidad), sin incluir ese día.', '');
    md.push(...tabla(['', 'chofer', 'cliente'], [
      ['con `idTarifa` (≠ 0)', miles(lados.chofer.conId), miles(lados.cliente.conId)],
      ['sin `idTarifa`', miles(lados.chofer.sinId), miles(lados.cliente.sinId)],
      ['— con id y `tarifaTipo.eventual`', miles(lados.chofer.conIdYEventualTipo), miles(lados.cliente.conIdYEventualTipo)],
      ['resuelve contra las versiones', miles(lados.chofer.resuelve), miles(lados.cliente.resuelve)],
      ['— a una vigente', miles(lados.chofer.resuelveVigente), miles(lados.cliente.resuelveVigente)],
      ['— sólo a una del historial', miles(lados.chofer.resuelveSoloHistorial), miles(lados.cliente.resuelveSoloHistorial)],
      ['— versión de la misma entidad (o general)', miles(lados.chofer.entidadCoincide), miles(lados.cliente.entidadCoincide)],
      ['— versión de otra entidad', miles(lados.chofer.entidadNoCoincide), miles(lados.cliente.entidadNoCoincide)],
      ...['dentro', 'antes del inicio', 'después del fin', 'fecha no interpretable'].map((k) =>
        [`— \`fecha\` de la op ${k} del intervalo de la versión`, miles((lados.chofer.intervalo || {})[k] || 0), miles((lados.cliente.intervalo || {})[k] || 0)]),
      ['no resuelve', miles(lados.chofer.noResuelve), miles(lados.cliente.noResuelve)],
      ['— está en `tarifasEventuales.idTarifa`', miles(lados.chofer.noResuelveEsEventual), miles(lados.cliente.noResuelveEsEventual)],
    ], ['---', '---:', '---:']), '');
    for (const lado of ['chofer', 'cliente']) {
      md.push(`Lado ${lado}, familia de la versión a la que resuelve: ` +
        (Object.entries(lados[lado].porFamilia).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—') + '.');
      md.push(`Lado ${lado}, no resuelve, por \`tarifaTipo\` de la operación: ` +
        (Object.entries(lados[lado].noResuelvePorTipoOp).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—') + '.', '');
    }
    for (const lado of ['chofer', 'cliente']) {
      md.push(`Lado ${lado}, fuera del intervalo, por familia: ` +
        (Object.entries(lados[lado].fuera || {}).sort().map(([k, n]) => `${k} ${miles(n)}`).join('; ') || '—') + '.', '');
    }
    md.push(`**Candidatas al panel de desalineadas (R7):** de ${miles(panel.vivas)} operaciones vivas (no liquidadas de los dos lados, sin las descartadas por \`fecha\`), ` +
      `**${miles(panel.conRefFueraEnLadoLibre)}** tienen una referencia fuera del intervalo de su versión en un lado libre (sin liquidar y sin proforma): ` +
      `chofer ${miles(panel.porLado.chofer)}, cliente ${miles(panel.porLado.cliente)}. Intervalos por linaje viejo (familia y entidad); la General nueva fusiona linajes, así que es una aproximación.`, '');
    md.push('Sin `idTarifa`, por los tres criterios de eventual:', '');
    for (const lado of ['chofer', 'cliente']) {
      md.push(`- ${lado}:`);
      for (const [k, n] of Object.entries(sinIdCriterios[lado] || {}).sort((a, b) => b[1] - a[1])) md.push(`  - ${k}: ${miles(n)}`);
    }
    md.push('');
    for (const lado of ['chofer', 'cliente']) {
      const S = sinIdNoEventual[lado];
      if (!S) continue;
      md.push(`Sin \`idTarifa\` y no eventual por ninguno de los tres, lado ${lado}:`, '',
        `- \`${lado}.idTarifa\`: ` + Object.entries(S.valorRef).map(([k, n]) => `${k} ${miles(n)}`).join(', ') + '.',
        `- \`${lado}.tarifaTipo\`: ` + Object.entries(S.porTipoLado).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${miles(n)}`).join(', ') + '.',
        '- Por año-mes de `fecha`: ' + Object.keys(S.porMes).sort().map((k) => `${k} ${miles(S.porMes[k])}`).join(', ') + '.', '');
    }

    // M5-2
    const colisiones = ((resultados['m4-tarifas-y-total'] || {}).colisiones || []).filter((c) => c.diasArgentinaDistintos === 1);
    md.push('#### M5-2 — Colisiones reales (mismo día en Argentina)', '');
    const filas = colisiones.map((c) => {
      const [ant, pos] = c.versiones; // ya ordenadas por instante
      const mAnt = msDe(ant.idTarifa), mPos = msDe(pos.idTarifa);
      const r = (x) => refs[String(x)] || { chofer: 0, cliente: 0 };
      return [c.entidad, `${ant.idTarifa} (${instanteAR(mAnt)}, ${ant.origen})`, `${pos.idTarifa} (${instanteAR(mPos)}, ${pos.origen})`,
        ((mPos - mAnt) / 60000).toFixed(1).replace('.', ','),
        `${r(ant.idTarifa).chofer} / ${r(ant.idTarifa).cliente}`, `${r(pos.idTarifa).chofer} / ${r(pos.idTarifa).cliente}`];
    });
    md.push(...tabla(['Entidad', 'Anterior', 'Posterior', 'Minutos', 'Ops → anterior (chofer / cliente)', 'Ops → posterior (chofer / cliente)'],
      filas, ['---', '---', '---', '---:', '---:', '---:']), '');

    const detalle = detalleNoResuelven.length
      ? tabla(['Doc', 'idOperacion', 'fecha', 'Lado', 'idTarifa', 'En tarifasEventuales'], detalleNoResuelven)
      : ['- Todas resuelven.'];

    return { resumenMd: md, detalleMd: ['### Referencias que no resuelven', '', ...detalle],
      resumenJson: { lados, sinIdCriterios, colisiones: filas, panelDesalineadas: panel } };
  },
};
