'use strict';

/**
 * M7 — Cruce entre `resumenLiq.operaciones[]` y las filas de `infOpLiq*`.
 *
 * En el modelo viejo la fila de `infOpLiq*` no guarda a qué liquidación pertenece
 * (`interfaces/informe-op.ts` de `main`: no hay `idInfLiq`). La liquidación encuentra sus
 * renglones por `idOperacion` en la colección de su `tipo`
 * (`facturacion-listado.obtenerInformesOp`: cliente → `infOpLiqClientes`, chofer →
 * `infOpLiqChoferes`, proveedor → `infOpLiqProveedores`). El cruce se mide sobre ese par
 * (tipo, idOperacion).
 *
 * Dos direcciones:
 *  1. referencias de `operaciones[]` sin fila en la colección de su tipo;
 *  2. filas de `infOpLiq*` cuyo `idOperacion` no está en el `operaciones[]` de ninguna
 *     liquidación de ese tipo.
 * Y la conciliación de la diferencia de cantidades: referencias − filas =
 *   (referencias repetidas) − (filas repetidas) + (pares sin fila) − (filas sin referencia).
 *
 * `proforma` se mide aparte. Las 17.301 que citaba M6 eran las referencias de `resumenLiq` y
 * `proforma` juntas que resuelven a una operación, no las de `resumenLiq` solo.
 *
 * Además, las operaciones vivas con la traducción de estado del paso 4.8 (viva = no liquidada de
 * los dos lados), sin las descartadas por fecha. Corrige el "vivas" de M6-E, que contaba
 * `estado.facturada !== true` y así incluía las `facChofer + facCliente` (liquidadas de los dos
 * lados) y las descartadas.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { clasificarFecha, hoyArgentina } = require('../lib/fechas');

// Mismo criterio de descarte que M3-5 y el paso 4.8 del runbook.
const DESDE = '2025-01-01';
const CANDIDATAS = ['2025-11-19', '2026-01-01', '2026-04-01', '2026-06-01', '2026-10-01'];

const COL_DE_TIPO = { cliente: 'infOpLiqClientes', chofer: 'infOpLiqChoferes', proveedor: 'infOpLiqProveedores' };
const TIPO_DE_COL = { infOpLiqClientes: 'cliente', infOpLiqChoferes: 'chofer', infOpLiqProveedores: 'proveedor' };
const TIPOS = ['cliente', 'chofer', 'proveedor'];

const vacio = (v) => v === undefined || v === null || v === '' || v === 0;
const forma = (v) => (v === null ? 'null' : v === undefined ? 'undefined' : typeof v === 'number' ? (v === 0 ? 'number 0' : 'number') : typeof v === 'string' ? (v === '' ? "string ''" : /^\d+$/.test(v) ? 'string numérico' : 'string otro') : typeof v);
const etiquetaEstadoLiq = (e) => (typeof e === 'string' ? e : e === undefined ? '(sin estado)' : `(${typeof e})`);
const CLAVES_ESTADO_OP = ['abierta', 'cerrada', 'facChofer', 'facCliente', 'facturada', 'proformaCh', 'proformaCl'];
const estadoOp = (est) => (est && typeof est === 'object' ? CLAVES_ESTADO_OP.filter((k) => est[k] === true).join(' + ') || '(ninguna en true)' : '(sin estado)');
const contarAProc = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—';

module.exports = {
  id: 'm7-cruce-liq-infop',
  titulo: 'M7 — Cruce entre `resumenLiq.operaciones[]` e `infOpLiq*`',

  async medir({ lectura }) {
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const opPorId = Object.create(null);
    for (const { data } of ops) opPorId[String(data.idOperacion)] = data;

    // Filas de infOpLiq*: por tipo, idOperacion -> cantidad de filas
    const filas = Object.create(null); // tipo -> { idOp -> n }
    const enCol = Object.create(null); // idOp -> [tipos con fila]
    const filasJson = {};
    for (const col of Object.keys(TIPO_DE_COL)) {
      const tipo = TIPO_DE_COL[col];
      const docs = await lectura.coleccionCompleta(DATOS + col);
      const m = (filas[tipo] = Object.create(null));
      const formas = {};
      let sinId = 0;
      for (const { data } of docs) {
        const v = data.idOperacion;
        contar(formas, forma(v));
        if (vacio(v)) { sinId++; continue; }
        const k = String(v);
        m[k] = (m[k] || 0) + 1;
        (enCol[k] ||= []).push(tipo);
      }
      const distintas = Object.keys(m).length;
      filasJson[tipo] = { coleccion: col, filas: docs.length, sinIdOperacion: sinId, idOperacionDistintos: distintas, filasRepetidas: docs.length - sinId - distintas, formas };
    }

    async function medirFuente(nombre) {
      const liqs = await lectura.coleccionCompleta(DATOS + nombre);
      const refsPorTipo = Object.create(null); // tipo -> { idOp -> [ {numero, estado} ] }
      for (const t of TIPOS) refsPorTipo[t] = Object.create(null);
      const formasRef = {}, tiposLiq = {}, sinArray = { n: 0 };
      let refs = 0, refsVacias = 0, repetidasEnMismaLiq = 0;
      for (const { id, data } of liqs) {
        const tipo = data.tipo;
        contar(tiposLiq, typeof tipo === 'string' ? tipo : `(${typeof tipo})`);
        if (!Array.isArray(data.operaciones)) { sinArray.n++; continue; }
        const vistos = Object.create(null);
        for (const v of data.operaciones) {
          refs++;
          contar(formasRef, forma(v));
          if (vacio(v)) { refsVacias++; continue; }
          const k = String(v);
          if (vistos[k]) { repetidasEnMismaLiq++; }
          vistos[k] = true;
          if (!refsPorTipo[tipo]) refsPorTipo[tipo] = Object.create(null);
          (refsPorTipo[tipo][k] ||= []).push({ id, numero: data.numeroInterno, estado: etiquetaEstadoLiq(data.estado) });
        }
      }
      return { liqs, refsPorTipo, formasRef, tiposLiq, sinArray: sinArray.n, refs, refsVacias, repetidasEnMismaLiq };
    }

    const R = await medirFuente('resumenLiq');
    const P = await medirFuente('proforma');

    // Dirección 1: referencias sin fila en la colección de su tipo
    const d1 = { refs: 0, pares: 0, porTipo: {}, filaEnOtroTipo: 0, opExiste: 0, opNoExiste: 0, estadoOp: {}, estadoLiq: {} };
    const d1Detalle = [];
    let paresDistintos = 0, refsValidas = 0;
    for (const tipo of Object.keys(R.refsPorTipo)) {
      const m = R.refsPorTipo[tipo];
      for (const k of Object.keys(m)) {
        paresDistintos++;
        refsValidas += m[k].length;
        if (filas[tipo] && filas[tipo][k]) continue;
        d1.pares++; d1.refs += m[k].length;
        contar(d1.porTipo, tipo, m[k].length);
        const otros = (enCol[k] || []).filter((t) => t !== tipo);
        if (otros.length) d1.filaEnOtroTipo += m[k].length;
        const op = opPorId[k];
        if (op) { d1.opExiste += m[k].length; contar(d1.estadoOp, estadoOp(op.estado), m[k].length); } else d1.opNoExiste += m[k].length;
        for (const r of m[k]) { contar(d1.estadoLiq, r.estado); d1Detalle.push([tipo, r.numero || '(vacío)', k, op ? estadoOp(op.estado) : '(op inexistente)', otros.join(', ') || '—']); }
      }
    }

    // Dirección 2: filas cuyo idOperacion no está en ninguna liquidación de su tipo
    const d2 = { filas: 0, ids: 0, porTipo: {}, enProformaMismoTipo: 0, enResumenOtroTipo: 0, enNinguna: 0, opExiste: 0, opNoExiste: 0, estadoOp: {} };
    const d2Detalle = [];
    let filasDistintas = 0, filasValidas = 0;
    for (const tipo of TIPOS) {
      const m = filas[tipo];
      for (const k of Object.keys(m)) {
        filasDistintas++; filasValidas += m[k];
        if (R.refsPorTipo[tipo] && R.refsPorTipo[tipo][k]) continue;
        d2.ids++; d2.filas += m[k];
        contar(d2.porTipo, tipo, m[k]);
        const enProf = !!(P.refsPorTipo[tipo] && P.refsPorTipo[tipo][k]);
        const otroTipo = TIPOS.filter((t) => t !== tipo && R.refsPorTipo[t] && R.refsPorTipo[t][k]);
        if (enProf) d2.enProformaMismoTipo += m[k];
        else if (otroTipo.length) d2.enResumenOtroTipo += m[k];
        else d2.enNinguna += m[k];
        const op = opPorId[k];
        if (op) { d2.opExiste += m[k]; contar(d2.estadoOp, estadoOp(op.estado), m[k]); } else d2.opNoExiste += m[k];
        d2Detalle.push([tipo, k, String(m[k]), enProf ? 'proforma' : otroTipo.length ? `resumenLiq ${otroTipo.join(', ')}` : '—', op ? estadoOp(op.estado) : '(op inexistente)']);
      }
    }

    // Repeticiones
    const refsRepetidas = refsValidas - paresDistintos; // misma op en >1 referencia del mismo tipo
    const entreLiqs = refsRepetidas - R.repetidasEnMismaLiq;
    const filasRepetidas = filasValidas - filasDistintas;
    const totalFilas = TIPOS.reduce((s, t) => s + filasJson[t].filas, 0);
    const sinIdFilas = TIPOS.reduce((s, t) => s + filasJson[t].sinIdOperacion, 0);

    // Operaciones en más de una liquidación del mismo tipo
    const multi = { pares: 0, conAnulada: 0, sinAnulada: 0, porCantidad: {}, porTipo: {}, estadoOp: {} };
    const multiDetalle = [];
    for (const tipo of Object.keys(R.refsPorTipo)) for (const k of Object.keys(R.refsPorTipo[tipo])) {
      const l = R.refsPorTipo[tipo][k];
      const liqsDistintas = [...new Map(l.map((r) => [r.id, r])).values()];
      if (liqsDistintas.length < 2) continue;
      multi.pares++;
      contar(multi.porCantidad, String(liqsDistintas.length));
      contar(multi.porTipo, tipo);
      const op = opPorId[k];
      contar(multi.estadoOp, op ? estadoOp(op.estado) : '(op inexistente)');
      if (liqsDistintas.some((r) => r.estado === 'anulado')) multi.conAnulada++; else multi.sinAnulada++;
      multiDetalle.push([tipo, k, liqsDistintas.map((r) => `${r.numero || '(vacío)'} (${r.estado})`).join(' · ')]);
    }

    // Operaciones referenciadas que no existen (las "2 que no resuelven")
    const noResuelven = { refs: 0, conFila: 0 };
    for (const tipo of Object.keys(R.refsPorTipo)) for (const k of Object.keys(R.refsPorTipo[tipo])) {
      if (opPorId[k]) continue;
      noResuelven.refs += R.refsPorTipo[tipo][k].length;
      if (filas[tipo] && filas[tipo][k]) noResuelven.conFila += R.refsPorTipo[tipo][k].length;
    }

    // Operaciones vivas con la traducción de estado de 4.8 (sin las descartadas por fecha)
    const hoy = hoyArgentina();
    const vivas = { descartadas: 0, migradas: 0, liquidadas: 0, total: 0, porCategoria: {}, conLadoLibre: 0, sinLadoLibre: 0, anteriores: {} };
    for (const c of CANDIDATAS) vivas.anteriores[c] = 0;
    for (const { data } of ops) {
      const { dia } = clasificarFecha(data.fecha);
      if (!dia || dia < DESDE || dia > hoy) { vivas.descartadas++; continue; }
      vivas.migradas++;
      const e = data.estado && typeof data.estado === 'object' ? data.estado : {};
      const liqCl = e.facCliente === true || e.facturada === true;
      const liqCh = e.facChofer === true || e.facturada === true;
      if (liqCl && liqCh) { vivas.liquidadas++; continue; }
      vivas.total++;
      const abierta = e.cerrada !== true && !liqCl && !liqCh && e.proformaCh !== true && e.proformaCl !== true;
      const cat = abierta ? 'abierta' : liqCl ? 'cerrada, cliente liquidado' : liqCh ? 'cerrada, chofer liquidado' : 'cerrada, ningún lado liquidado';
      contar(vivas.porCategoria, cat + (e.proformaCh === true ? ' + proforma chofer' : '') + (e.proformaCl === true ? ' + proforma cliente' : ''));
      const libreCl = !liqCl && e.proformaCl !== true, libreCh = !liqCh && e.proformaCh !== true;
      if (libreCl || libreCh) vivas.conLadoLibre++; else vivas.sinLadoLibre++;
      for (const c of CANDIDATAS) if (dia < c) vivas.anteriores[c]++;
    }

    const filasTipo = TIPOS.map((t) => {
      const refsT = R.refsPorTipo[t] ? Object.values(R.refsPorTipo[t]).reduce((s, l) => s + l.length, 0) : 0;
      const paresT = R.refsPorTipo[t] ? Object.keys(R.refsPorTipo[t]).length : 0;
      const f = filasJson[t];
      return [t, miles(refsT), miles(paresT), `\`${f.coleccion}\``, miles(f.filas), miles(f.idOperacionDistintos), miles(f.sinIdOperacion), miles(d1.porTipo[t] || 0), miles(d2.porTipo[t] || 0)];
    });

    const diferencia = R.refs - totalFilas;
    const md = [
      'Vínculo medido: (`tipo` de la liquidación → su colección `infOpLiq*`, `idOperacion`). La fila de `infOpLiq*` no guarda a qué liquidación pertenece.', '',
      `**\`resumenLiq\`:** ${miles(R.liqs.length)} liquidaciones (${contarAProc(R.tiposLiq)}), ${miles(R.refs)} referencias en \`operaciones[]\` (formas: ${contarAProc(R.formasRef)}); vacías ${miles(R.refsVacias)}; sin arreglo \`operaciones\` ${miles(R.sinArray)}.`,
      `**\`proforma\`:** ${miles(P.liqs.length)} liquidaciones (${contarAProc(P.tiposLiq)}), ${miles(P.refs)} referencias. No entran en el cruce principal.`,
      `**\`infOpLiq*\`:** ${miles(totalFilas)} filas, ${miles(sinIdFilas)} sin \`idOperacion\`.`, '',
      ...tabla(['Tipo', 'Referencias', 'Pares distintos', 'Colección', 'Filas', '`idOperacion` distintos', 'Filas sin id', 'Dir. 1: refs sin fila', 'Dir. 2: filas sin ref'], filasTipo,
        ['---', '---:', '---:', '---', '---:', '---:', '---:', '---:', '---:']), '',
      '### Dirección 1 — referencias sin fila en la colección de su tipo', '',
      `**${miles(d1.refs)}** referencias (${miles(d1.pares)} pares distintos). Con fila en la colección de **otro** tipo: ${miles(d1.filaEnOtroTipo)}. ` +
      `La operación existe: ${miles(d1.opExiste)}; no existe: ${miles(d1.opNoExiste)}.`, '',
      `Estado de la operación: ${contarAProc(d1.estadoOp)}. Estado de la liquidación: ${contarAProc(d1.estadoLiq)}.`, '',
      '### Dirección 2 — filas sin referencia en ninguna liquidación de su tipo', '',
      `**${miles(d2.filas)}** filas (${miles(d2.ids)} \`idOperacion\` distintos). De ellas: en una \`proforma\` del mismo tipo ${miles(d2.enProformaMismoTipo)}; ` +
      `en un \`resumenLiq\` de otro tipo ${miles(d2.enResumenOtroTipo)}; en ninguna ${miles(d2.enNinguna)}. La operación existe: ${miles(d2.opExiste)}; no existe: ${miles(d2.opNoExiste)}.`, '',
      `Estado de la operación: ${contarAProc(d2.estadoOp)}.`, '',
      '### Repeticiones', '',
      `- Referencias a una operación ya referenciada por el mismo tipo: **${miles(refsRepetidas)}** (dentro de una misma liquidación ${miles(R.repetidasEnMismaLiq)}; entre liquidaciones distintas ${miles(entreLiqs)}).`,
      `- Filas con un \`idOperacion\` repetido dentro de su colección: **${miles(filasRepetidas)}**.`,
      `- Operaciones en más de una liquidación del mismo tipo: **${miles(multi.pares)}** (por tipo: ${contarAProc(multi.porTipo)}; por cantidad de liquidaciones: ${contarAProc(multi.porCantidad)}). ` +
      `Con alguna de esas liquidaciones anulada: ${miles(multi.conAnulada)}; todas emitidas o sin anular: ${miles(multi.sinAnulada)}. Estado de la operación: ${contarAProc(multi.estadoOp)}.`, '',
      '### Conciliación de la diferencia', '',
      `Referencias − filas = ${miles(R.refs)} − ${miles(totalFilas)} = **${miles(diferencia)}**.`, '',
      ...tabla(['Componente', 'Cantidad'], [
        ['+ referencias vacías', miles(R.refsVacias)],
        ['+ referencias repetidas (mismo tipo, misma op)', miles(refsRepetidas)],
        ['− filas sin `idOperacion`', miles(sinIdFilas)],
        ['− filas repetidas', miles(filasRepetidas)],
        ['+ pares sin fila (dir. 1)', miles(d1.pares)],
        ['− `idOperacion` de fila sin referencia (dir. 2)', miles(d2.ids)],
        ['= suma', miles(R.refsVacias + refsRepetidas - sinIdFilas - filasRepetidas + d1.pares - d2.ids)],
      ], ['---', '---:']), '',
      `**Referencias a operaciones inexistentes:** ${miles(noResuelven.refs)}; de ellas con fila en \`infOpLiq*\` de su tipo: ${miles(noResuelven.conFila)}.`, '',
      '### Operaciones vivas, con la traducción de estado de 4.8', '',
      `Viva = no liquidada de los dos lados (\`facCliente\`/\`facturada\` y \`facChofer\`/\`facturada\`). Sin las ${miles(vivas.descartadas)} descartadas por \`fecha\` (no interpretable, anterior a ${DESDE} o posterior a hoy). ` +
      `Migradas ${miles(vivas.migradas)}: liquidadas de los dos lados ${miles(vivas.liquidadas)}, **vivas ${miles(vivas.total)}**.`, '',
      ...tabla(['Categoría', 'Operaciones'], Object.entries(vivas.porCategoria).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
      `Con al menos un lado libre (sin liquidar y sin proforma): ${miles(vivas.conLadoLibre)}; sin ninguno: ${miles(vivas.sinLadoLibre)}.`, '',
      ...tabla(['Candidata', 'Vivas con `fecha` anterior'], CANDIDATAS.map((c) => [c, miles(vivas.anteriores[c])]), ['---', '---:']),
    ];

    const det = [
      '### Dirección 1 — referencias sin fila (tipo, `numeroInterno`, `idOperacion`, estado de la op, fila en otro tipo)', '',
      ...(d1Detalle.length ? tabla(['Tipo', 'Liquidación', 'idOperacion', 'Estado op', 'Fila en'], d1Detalle) : ['(ninguna)']), '',
      '### Dirección 2 — filas sin referencia (tipo, `idOperacion`, filas, dónde aparece, estado de la op)', '',
      ...(d2Detalle.length ? tabla(['Tipo', 'idOperacion', 'Filas', 'Aparece en', 'Estado op'], d2Detalle) : ['(ninguna)']), '',
      '### Operaciones en más de una liquidación del mismo tipo (tipo, `idOperacion`, liquidaciones)', '',
      ...(multiDetalle.length ? tabla(['Tipo', 'idOperacion', 'Liquidaciones'], multiDetalle) : ['(ninguna)']), '',
    ];

    return {
      resumenMd: md,
      detalleMd: det,
      resumenJson: {
        resumenLiq: { liquidaciones: R.liqs.length, tipos: R.tiposLiq, referencias: R.refs, formas: R.formasRef, vacias: R.refsVacias, sinArreglo: R.sinArray, repetidasEnMismaLiq: R.repetidasEnMismaLiq, repetidasEntreLiqs: entreLiqs },
        proforma: { liquidaciones: P.liqs.length, referencias: P.refs },
        infOpLiq: filasJson,
        direccion1: d1, direccion2: d2, diferencia, refsRepetidas, filasRepetidas, noResuelven,
        vivas,
        enVariasLiquidaciones: { pares: multi.pares, conAnulada: multi.conAnulada, sinAnulada: multi.sinAnulada, porCantidad: multi.porCantidad, porTipo: multi.porTipo, estadoOp: multi.estadoOp },
      },
    };
  },
};
