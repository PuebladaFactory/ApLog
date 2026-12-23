'use strict';

/**
 * M10 — Referencias, vehículos, eventuales, período, suma de control y archivos (runbook, R13).
 *
 * Lee sólo colecciones que viajan en el export del corte (RD1), así que mide igual sobre la
 * copia completa y sobre la base de los ensayos (runbook, 3.1).
 *
 * Cada cifra dice sobre qué población está contada. Las operaciones se informan sobre todas y
 * sobre las que quedan al descartar las de `fecha` inválida (criterio de M3-5 y 4.8,
 * `lib/operaciones.js`). "Viva" es el criterio de M7.
 *
 * M10-A. Referencias por id legado a entidades que no existen hoy en `choferes`, `clientes` o
 *   `proveedores`: operaciones, `resumenLiq` y `proforma` (`entidad.id` según `tipo`),
 *   `tarifasEventuales`, las 14 colecciones de versiones de tarifa (dueña y, en las Especiales
 *   de chofer y de proveedor, el `idCliente` de alcance) y `vendedores.asignaciones[]`. Un id
 *   ausente, 0 o que no es número no es una referencia: se cuenta aparte como "sin id". Cruza
 *   los choferes faltantes con los `idChofer` de los legajos huérfanos.
 * M10-B. `patenteChofer` de cada operación contra el `vehiculo[]` ACTUAL de su chofer (no el
 *   array congelado de la operación, que es lo que mide M2-6). Dominio normalizado.
 * M10-C. Los elementos de `vehiculo[]` por dueño en el modelo nuevo (chofer directo o
 *   proveedor), deduplicados por (dueño, dominio normalizado), con los campos que difieren.
 * M10-D. `tarifasEventuales` contra las operaciones, en las dos direcciones.
 * M10-E. Catálogo de `periodo` y la inferencia del tramo por las fechas de las operaciones.
 * M10-F. Σ `valores.total` de `resumenLiq` por tipo y por estado (HU3 del runbook).
 * M10-G. Host de las URL de `legajos.documentacion[].imagenes[]`. Al resumen, sólo hosts.
 *
 * No usa Set ni Map: el grep de sólo lectura del README tiene que seguir limpio.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { clasificarFecha, hoyArgentina } = require('../lib/fechas');
const { CON_VALOR, estadoCampo, formaTexto, importe, redondear } = require('../lib/contenido');
const { descartadaPorFecha, esViva, esAbierta } = require('../lib/operaciones');

const FAMILIAS = ['GralChofer', 'GralCliente', 'GralProveedor', 'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente'];
/** Tipo de la entidad dueña de cada familia vieja; las Generales no tienen dueña. */
const DUENIA_DE_FAMILIA = { EspChofer: 'chofer', EspCliente: 'cliente', EspProveedor: 'proveedor', PersCliente: 'cliente' };
/** Familias cuyo `idCliente` distinto de 0 es alcance (`entidadCliente`), no dueña. */
const CON_ALCANCE_CLIENTE = ['EspChofer', 'EspProveedor'];
const CAMPO_DE_TIPO = { cliente: 'idCliente', chofer: 'idChofer', proveedor: 'idProveedor' };
const TIPOS = ['cliente', 'chofer', 'proveedor'];
const TRAMO_GUARDADO = { mes: 'mes', '1° quincena': '1q', '2° quincena': '2q' };
const MAX_CATALOGO = 15;

const esId = (v) => typeof v === 'number' && Number.isFinite(v) && v !== 0;
const normDominio = (s) => String(s).trim().toUpperCase().replace(/[\s.\-]/g, '');
const ordenar = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const enLinea = (o) => ordenar(o).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—';
const distintas = (o) => Object.keys(o).length;

/** JSON con las claves ordenadas, para comparar mapas sin depender del orden de inserción. */
function estable(v) {
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${estable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

/** Días entre dos fechas 'YYYY-MM-DD' (b − a), por partes. */
function diasEntre(a, b) {
  const ms = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((ms(b) - ms(a)) / 86400000);
}

function indicePor(docs, campo) {
  const ind = Object.create(null);
  for (const d of docs) if (esId(d.data[campo])) (ind[String(d.data[campo])] ||= []).push(d);
  return ind;
}

function nuevoConteo() {
  return { conId: 0, sinId: 0, noResuelven: 0, faltantes: Object.create(null), vivasNoResuelven: 0 };
}

module.exports = {
  id: 'm10-referencias',
  titulo: 'M10 — Referencias, vehículos, eventuales, período, suma de control y archivos',

  async medir({ lectura }) {
    const hoy = hoyArgentina();
    const choferes = await lectura.coleccionCompleta(DATOS + 'choferes');
    const clientes = await lectura.coleccionCompleta(DATOS + 'clientes');
    const proveedores = await lectura.coleccionCompleta(DATOS + 'proveedores');
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const resumenLiq = await lectura.coleccionCompleta(DATOS + 'resumenLiq');
    const proforma = await lectura.coleccionCompleta(DATOS + 'proforma');
    const eventuales = await lectura.coleccionCompleta(DATOS + 'tarifasEventuales');
    const vendedores = await lectura.coleccionCompleta(DATOS + 'vendedores');
    const legajos = await lectura.coleccionCompleta(DATOS + 'legajos');

    const indice = {
      cliente: indicePor(clientes, 'idCliente'),
      chofer: indicePor(choferes, 'idChofer'),
      proveedor: indicePor(proveedores, 'idProveedor'),
    };

    // Población de operaciones, calculada una vez
    const infoOp = ops.map(({ id, data }) => ({
      id, data, migrada: !descartadaPorFecha(data.fecha, hoy), viva: esViva(data, hoy),
    }));
    const nMigradas = infoOp.filter((o) => o.migrada).length;
    const nVivas = infoOp.filter((o) => o.viva).length;
    const opPorIdOperacion = Object.create(null);
    let idOperacionRepetidoEnOps = 0;
    for (const o of infoOp) {
      const k = String(o.data.idOperacion);
      if (opPorIdOperacion[k]) idOperacionRepetidoEnOps++; else opPorIdOperacion[k] = o;
    }

    const md = [
      `Poblaciones de operaciones: **todas** ${miles(ops.length)}; **migradas** ${miles(nMigradas)} ` +
        `(sin las ${miles(ops.length - nMigradas)} descartadas por \`fecha\`, criterio de M3-5); **vivas** ${miles(nVivas)} ` +
        '(migradas no liquidadas de los dos lados, criterio de M7). Hoy: ' + hoy + '.',
      idOperacionRepetidoEnOps ? `Hay ${miles(idOperacionRepetidoEnOps)} operaciones con un \`idOperacion\` ya visto: los cruces por \`idOperacion\` toman la primera.` : 'Ningún `idOperacion` repetido entre las operaciones.',
      '',
    ];
    const detalle = [];
    const json = { poblaciones: { operaciones: ops.length, migradas: nMigradas, vivas: nVivas, idOperacionRepetidoEnOps } };

    // ================================================================ M10-A
    /** tipo -> id legado faltante -> { fuente: referencias } (población: todas) */
    const faltantesPorTipo = { cliente: Object.create(null), chofer: Object.create(null), proveedor: Object.create(null) };
    const filasA = [];
    const jsonA = [];

    function registrar(c, v, tipo, fuente, viva) {
      if (!esId(v)) { c.sinId++; return; }
      c.conId++;
      if (indice[tipo][String(v)]) return;
      c.noResuelven++;
      contar(c.faltantes, String(v));
      if (viva) c.vivasNoResuelven++;
      if (fuente) contar((faltantesPorTipo[tipo][String(v)] ||= Object.create(null)), fuente);
    }
    function fila(nombre, poblacion, c, conVivas) {
      filasA.push([nombre, poblacion, miles(c.conId), miles(c.sinId), miles(c.noResuelven), miles(distintas(c.faltantes)), conVivas ? miles(c.vivasNoResuelven) : '—']);
      jsonA.push({ referencia: nombre, poblacion, conId: c.conId, sinId: c.sinId, noResuelven: c.noResuelven, entidadesFaltantes: distintas(c.faltantes), ...(conVivas ? { vivasNoResuelven: c.vivasNoResuelven } : {}) });
    }

    // Operaciones
    const refsOp = [
      ['`op.cliente.idCliente`', 'cliente', (d) => d.cliente && d.cliente.idCliente],
      ['`op.chofer.idChofer`', 'chofer', (d) => d.chofer && d.chofer.idChofer],
      ['`op.chofer.idProveedor` (≠ 0)', 'proveedor', (d) => d.chofer && d.chofer.idProveedor],
    ];
    for (const [nombre, tipo, valor] of refsOp) {
      const todas = nuevoConteo();
      const mig = nuevoConteo();
      for (const o of infoOp) {
        registrar(todas, valor(o.data), tipo, 'operaciones', false);
        if (o.migrada) registrar(mig, valor(o.data), tipo, null, o.viva);
      }
      fila(nombre, `operaciones, todas (${miles(ops.length)})`, todas, false);
      fila(nombre, `operaciones, migradas (${miles(nMigradas)})`, mig, true);
    }

    // resumenLiq y proforma: entidad.id según tipo
    for (const [col, docs] of [['resumenLiq', resumenLiq], ['proforma', proforma]]) {
      const porTipo = Object.create(null);
      let tipoDesconocido = 0;
      for (const { data } of docs) {
        if (!TIPOS.includes(data.tipo)) { tipoDesconocido++; continue; }
        const c = (porTipo[data.tipo] ||= { c: nuevoConteo(), n: 0 });
        c.n++;
        registrar(c.c, data.entidad && data.entidad.id, data.tipo, col, false);
      }
      for (const t of TIPOS) if (porTipo[t]) fila(`\`${col}.entidad.id\`, tipo ${t}`, `${col} de ${t} (${miles(porTipo[t].n)})`, porTipo[t].c, false);
      if (tipoDesconocido) md.push(`\`${col}\`: ${miles(tipoDesconocido)} documentos con \`tipo\` fuera de cliente/chofer/proveedor, no cruzados.`);
    }

    // tarifasEventuales
    for (const tipo of TIPOS) {
      const c = nuevoConteo();
      for (const { data } of eventuales) registrar(c, data[CAMPO_DE_TIPO[tipo]], tipo, 'tarifasEventuales', false);
      fila(`\`tarifasEventuales.${CAMPO_DE_TIPO[tipo]}\``, `registros (${miles(eventuales.length)})`, c, false);
    }

    // Versiones de tarifa: dueña y alcance
    for (const fam of FAMILIAS) {
      const docsVig = await lectura.coleccionCompleta(DATOS + `tarifas${fam}`);
      const docsHist = await lectura.coleccionCompleta(DATOS + `historialTarifas${fam}`);
      const todas = docsVig.concat(docsHist);
      const pob = `versiones ${fam} (${miles(todas.length)}: ${miles(docsVig.length)} vigentes + ${miles(docsHist.length)} historial)`;
      const duenia = DUENIA_DE_FAMILIA[fam];
      if (duenia) {
        const c = nuevoConteo();
        for (const { data } of todas) registrar(c, data[CAMPO_DE_TIPO[duenia]], duenia, `tarifas ${fam}`, false);
        fila(`dueña de ${fam} (\`${CAMPO_DE_TIPO[duenia]}\`)`, pob, c, false);
      } else {
        // General: no tiene dueña. Se informa si alguna versión trae ids de entidad distintos de 0.
        const conIds = todas.filter(({ data }) => ['idCliente', 'idChofer', 'idProveedor'].some((k) => esId(data[k]))).length;
        md.push(`${fam}: General, sin entidad dueña. Versiones con algún id de entidad distinto de 0: ${miles(conIds)} de ${miles(todas.length)}.`);
      }
      if (CON_ALCANCE_CLIENTE.includes(fam)) {
        const c = nuevoConteo();
        for (const { data } of todas) registrar(c, data.idCliente, 'cliente', `alcance ${fam}`, false);
        fila(`alcance de ${fam} (\`idCliente\` ≠ 0)`, pob, c, false);
      }
    }

    // vendedores.asignaciones[].idCliente
    {
      const c = nuevoConteo();
      let asignaciones = 0;
      for (const { data } of vendedores) for (const a of Array.isArray(data.asignaciones) ? data.asignaciones : []) {
        asignaciones++;
        registrar(c, a && a.idCliente, 'cliente', 'vendedores', false);
      }
      fila('`vendedores.asignaciones[].idCliente`', `asignaciones (${miles(asignaciones)}) de ${miles(vendedores.length)} vendedores`, c, false);
    }

    // Choferes faltantes contra legajos huérfanos
    const huerfanos = Object.create(null);
    for (const { data } of legajos) if (!indice.chofer[String(data.idChofer)]) huerfanos[String(data.idChofer)] = true;
    const faltCh = Object.keys(faltantesPorTipo.chofer);
    const faltChOps = faltCh.filter((k) => faltantesPorTipo.chofer[k].operaciones);
    const enAmbos = faltCh.filter((k) => huerfanos[k]);
    const cruceLegajos = {
      choferesFaltantes: faltCh.length, choferesFaltantesEnOperaciones: faltChOps.length,
      idChoferHuerfanosDeLegajo: distintas(huerfanos), enAmbos: enAmbos.length,
      soloFaltantes: faltCh.length - enAmbos.length, soloHuerfanos: distintas(huerfanos) - enAmbos.length,
    };

    md.push('', '### M10-A — Referencias a entidades que no existen hoy', '',
      'Contra `clientes.idCliente`, `choferes.idChofer` y `proveedores.idProveedor` actuales. "Sin id": ausente, 0 o no número; no es una referencia y no se cruza. ' +
      '"Entidades": ids legados distintos que no resuelven. "Vivas": de las que no resuelven, las operaciones vivas (sólo en la fila de migradas).', '',
      ...tabla(['Referencia', 'Población', 'Con id', 'Sin id', 'No resuelven', 'Entidades', 'Vivas'], filasA, ['---', '---', '---:', '---:', '---:', '---:', '---:']), '',
      `Entidades faltantes, uniendo todas las fuentes: clientes ${miles(distintas(faltantesPorTipo.cliente))}, choferes ${miles(faltCh.length)}, proveedores ${miles(distintas(faltantesPorTipo.proveedor))}.`, '',
      `**Choferes faltantes contra los legajos huérfanos:** ${miles(faltCh.length)} \`idChofer\` faltantes en alguna fuente (${miles(faltChOps.length)} de ellos en operaciones); ` +
      `${miles(cruceLegajos.idChoferHuerfanosDeLegajo)} \`idChofer\` distintos en los legajos huérfanos. En los dos: **${miles(enAmbos.length)}**; ` +
      `sólo faltantes: ${miles(cruceLegajos.soloFaltantes)}; sólo huérfanos: ${miles(cruceLegajos.soloHuerfanos)}.`, '');

    detalle.push('### M10-A — Entidades faltantes (id legado, referencias por fuente, población: todas)', '');
    for (const t of TIPOS) {
      const ids = Object.keys(faltantesPorTipo[t]).sort();
      detalle.push(`#### ${t} (${ids.length})`, '',
        ...(ids.length ? tabla(['id legado', 'Referencias por fuente', 'Legajo huérfano'], ids.map((k) => [k, enLinea(faltantesPorTipo[t][k]), t === 'chofer' && huerfanos[k] ? 'sí' : '—'])) : ['- Ninguna.']), '');
    }
    json.m10a = { referencias: jsonA, faltantesPorTipo: { cliente: distintas(faltantesPorTipo.cliente), chofer: faltCh.length, proveedor: distintas(faltantesPorTipo.proveedor) }, cruceLegajos };

    // ================================================================ M10-B
    const choferPorId = Object.create(null);
    const choferesDeDominio = Object.create(null); // dominio normalizado -> [{ idChofer, idProveedor }]
    for (const { data } of choferes) {
      if (esId(data.idChofer)) choferPorId[String(data.idChofer)] = data;
      for (const v of Array.isArray(data.vehiculo) ? data.vehiculo : []) {
        if (!v || typeof v.dominio !== 'string' || v.dominio.trim() === '') continue;
        (choferesDeDominio[normDominio(v.dominio)] ||= []).push({ idChofer: data.idChofer, idProveedor: data.idProveedor });
      }
    }
    const B = { todas: {}, migradas: {}, vivas: {} };
    let soloNormalizando = 0;
    const detalleB = [];
    for (const o of infoOp) {
      const d = o.data;
      const idCh = d.chofer && d.chofer.idChofer;
      const idPr = d.chofer && d.chofer.idProveedor;
      const pat = d.patenteChofer;
      let cat;
      if (typeof pat !== 'string' || pat.trim() === '') cat = 'patenteChofer vacía o no texto';
      else if (!choferPorId[String(idCh)]) cat = 'el chofer no existe hoy (M10-A)';
      else {
        const actual = (Array.isArray(choferPorId[String(idCh)].vehiculo) ? choferPorId[String(idCh)].vehiculo : [])
          .filter((v) => v && typeof v.dominio === 'string' && normDominio(v.dominio) === normDominio(pat));
        if (actual.length === 1) {
          cat = 'una';
          if (actual[0].dominio !== pat) soloNormalizando++;
        } else if (actual.length > 1) cat = 'varias';
        else {
          const otros = (choferesDeDominio[normDominio(pat)] || []).filter((x) => x.idChofer !== idCh);
          if (esId(idPr) && otros.some((x) => x.idProveedor === idPr)) cat = 'ninguna: está en otro chofer actual del mismo proveedor';
          else if (otros.length) cat = 'ninguna: está en otro chofer actual (de otro dueño)';
          else cat = 'ninguna: no está en ningún chofer actual';
        }
      }
      contar(B.todas, cat);
      if (o.migrada) contar(B.migradas, cat);
      if (o.viva) contar(B.vivas, cat);
      if (cat !== 'una') detalleB.push([d.idOperacion, d.fecha, idCh, idPr, pat, cat, o.migrada ? (o.viva ? 'viva' : 'sí') : 'descartada', o.id]);
    }
    const catsB = ['una', 'varias', 'ninguna: está en otro chofer actual del mismo proveedor', 'ninguna: está en otro chofer actual (de otro dueño)',
      'ninguna: no está en ningún chofer actual', 'el chofer no existe hoy (M10-A)', 'patenteChofer vacía o no texto'];
    md.push('### M10-B — Vehículo de la operación contra los vehículos actuales', '',
      '`patenteChofer` contra el `vehiculo[]` **actual** del chofer de la operación (por `op.chofer.idChofer`), dominio normalizado (mayúsculas, sin espacios, puntos ni guiones). ' +
      'Es de donde sale `op.vehiculo.id` en 4.8. No es M2-6, que compara contra el array congelado de la propia operación.', '',
      ...tabla(['Resultado', `Todas (${miles(ops.length)})`, `Migradas (${miles(nMigradas)})`, `Vivas (${miles(nVivas)})`],
        catsB.map((k) => [k, miles(B.todas[k] || 0), miles(B.migradas[k] || 0), miles(B.vivas[k] || 0)]), ['---', '---:', '---:', '---:']), '',
      `De las "una" (todas), coinciden sólo normalizando el dominio: ${miles(soloNormalizando)}.`, '');
    detalle.push('### M10-B — Operaciones que no resuelven a un solo vehículo actual', '',
      ...(detalleB.length ? tabla(['idOperacion', 'fecha', 'chofer.idChofer', 'chofer.idProveedor', 'patenteChofer', 'Resultado', 'Migrada', 'Doc'], detalleB) : ['- Ninguna.']), '');
    json.m10b = { todas: B.todas, migradas: B.migradas, vivas: B.vivas, unaSoloNormalizando: soloNormalizando };

    // ================================================================ M10-C
    const elementos = [];
    let sinDominio = 0;
    for (const { id, data } of choferes) {
      for (const [pos, v] of (Array.isArray(data.vehiculo) ? data.vehiculo : []).entries()) {
        const idPr = data.idProveedor;
        const tipoDuenio = !esId(idPr) ? 'chofer directo' : indice.proveedor[String(idPr)] ? 'proveedor' : 'proveedor que no existe hoy';
        const duenio = tipoDuenio === 'chofer directo' ? `chofer:${id}` : `proveedor:${idPr}`;
        const tieneDominio = v && typeof v.dominio === 'string' && v.dominio.trim() !== '';
        if (!tieneDominio) sinDominio++;
        elementos.push({ idDoc: id, idChofer: data.idChofer, pos, v: v || {}, tipoDuenio, duenio, dominio: tieneDominio ? normDominio(v.dominio) : null });
      }
    }
    const grupos = Object.create(null);
    for (const e of elementos) (grupos[e.dominio ? `${e.duenio}|${e.dominio}` : `sin dominio|${e.idDoc}|${e.pos}`] ||= []).push(e);
    const porTipoDuenio = {};
    for (const e of elementos) { const t = (porTipoDuenio[e.tipoDuenio] ||= { elementos: 0, documentos: 0 }); t.elementos++; }
    for (const g of Object.values(grupos)) porTipoDuenio[g[0].tipoDuenio].documentos++;
    const C = { gruposVarios: 0, elementosEnGruposVarios: 0, mismoChofer: 0, variosChoferes: 0, conDiferencias: 0, porCampo: {}, catOrdenDifiere: 0 };
    const detalleC = [];
    for (const [clave, g] of Object.entries(grupos)) {
      if (g.length < 2) continue;
      C.gruposVarios++;
      C.elementosEnGruposVarios += g.length;
      const choferesG = Object.create(null);
      for (const e of g) choferesG[e.idDoc] = true;
      if (distintas(choferesG) === 1) C.mismoChofer++; else C.variosChoferes++;
      const campos = Object.create(null);
      for (const e of g) for (const k of Object.keys(e.v)) campos[k] = true;
      const difieren = [];
      for (const k of Object.keys(campos).sort()) {
        if (k === 'categoria') {
          const ords = Object.create(null), noms = Object.create(null);
          for (const e of g) { const c = e.v.categoria || {}; ords[estable(c.catOrden)] = true; noms[estable(c.nombre)] = true; }
          if (distintas(ords) > 1) { difieren.push('categoria.catOrden'); C.catOrdenDifiere++; }
          if (distintas(noms) > 1) difieren.push('categoria.nombre');
          continue;
        }
        const vals = Object.create(null);
        for (const e of g) vals[estable(e.v[k])] = true;
        if (distintas(vals) > 1) difieren.push(k === 'dominio' ? 'dominio (texto crudo)' : k);
      }
      if (difieren.length) C.conDiferencias++;
      for (const k of difieren) contar(C.porCampo, k);
      detalleC.push([clave.split('|')[0], g[0].dominio, g.length, g.map((e) => e.idChofer).join(', '), difieren.join(', ') || '—']);
    }
    // Dominios en más de un chofer
    const porDominio = Object.create(null);
    for (const e of elementos) if (e.dominio) (porDominio[e.dominio] ||= []).push(e);
    const enVarios = { dominios: 0, mismoProveedor: 0, duenosDistintos: 0 };
    const detalleCV = [];
    for (const [dom, es] of Object.entries(porDominio)) {
      const chs = Object.create(null), dus = Object.create(null);
      for (const e of es) { chs[e.idDoc] = true; dus[e.duenio] = true; }
      if (distintas(chs) < 2) continue;
      enVarios.dominios++;
      const mismo = distintas(dus) === 1 && es[0].tipoDuenio !== 'chofer directo';
      if (mismo) enVarios.mismoProveedor++; else enVarios.duenosDistintos++;
      detalleCV.push([dom, distintas(chs), Object.keys(dus).join(', '), mismo ? 'mismo proveedor' : 'dueños distintos']);
    }
    const totalDocsC = Object.keys(grupos).length;
    md.push('### M10-C — Dueño de los vehículos en el modelo nuevo', '',
      `Población: los ${miles(elementos.length)} elementos de \`vehiculo[]\` de los ${miles(choferes.length)} choferes. Dueño: el chofer si su \`idProveedor\` es 0; si no, su proveedor ` +
      '(invariante de `docs/disenos/no-disponibilidad.md`). Se deduplica por (dueño, dominio normalizado); un elemento sin dominio queda solo.', '',
      ...tabla(['Dueño', 'Elementos', 'Documentos tras deduplicar'], Object.entries(porTipoDuenio).map(([k, x]) => [k, miles(x.elementos), miles(x.documentos)]), ['---', '---:', '---:']), '',
      `Total: ${miles(elementos.length)} elementos → **${miles(totalDocsC)} documentos**. Elementos sin dominio: ${miles(sinDominio)}.`, '',
      `Grupos con más de un elemento: **${miles(C.gruposVarios)}** (${miles(C.elementosEnGruposVarios)} elementos): dentro de un mismo chofer ${miles(C.mismoChofer)}, entre choferes distintos ${miles(C.variosChoferes)}. ` +
      `Con algún campo distinto: **${miles(C.conDiferencias)}**. **\`categoria.catOrden\` distinto (cambia la tarifa): ${miles(C.catOrdenDifiere)}.**`, '',
      `Campos que difieren, en cuántos grupos: ${enLinea(C.porCampo)}.`, '',
      `Dominios en más de un chofer: **${miles(enVarios.dominios)}**: dentro de un mismo proveedor ${miles(enVarios.mismoProveedor)}, entre dueños distintos ${miles(enVarios.duenosDistintos)}.`, '');
    detalle.push('### M10-C — Grupos (dueño, dominio) con más de un elemento', '',
      ...(detalleC.length ? tabla(['Dueño', 'Dominio', 'Elementos', 'idChofer', 'Campos que difieren'], detalleC) : ['- Ninguno.']), '',
      '### M10-C — Dominios en más de un chofer', '',
      ...(detalleCV.length ? tabla(['Dominio', 'Choferes', 'Dueños', 'Clase'], detalleCV) : ['- Ninguno.']), '');
    json.m10c = { elementos: elementos.length, documentos: totalDocsC, sinDominio, porTipoDuenio, grupos: C, dominiosEnVariosChoferes: enVarios };

    // ================================================================ M10-D
    const esEventual = (d) => !!(d.tarifaTipo && d.tarifaTipo.eventual === true);
    const D = { noExiste: 0, descartada: 0, noEventual: 0, abierta: 0, limpios: 0, fechaDistinta: 0, difDias: {} };
    const vecesIdOp = Object.create(null);
    const detalleD = [];
    for (const { id, data } of eventuales) {
      const k = String(data.idOperacion);
      contar(vecesIdOp, k);
      const o = opPorIdOperacion[k];
      const marcas = [];
      if (!o) { D.noExiste++; marcas.push('no existe'); }
      else {
        if (!o.migrada) { D.descartada++; marcas.push('de una descartada'); }
        if (!esEventual(o.data)) { D.noEventual++; marcas.push('operación no eventual'); }
        if (esAbierta(o.data.estado)) { D.abierta++; marcas.push('operación abierta'); }
        const a = clasificarFecha(data.fecha).dia, b = clasificarFecha(o.data.fecha).dia;
        if (a !== b) {
          D.fechaDistinta++;
          marcas.push('fecha distinta');
          contar(D.difDias, a && b ? (() => { const n = diasEntre(b, a); return n === 1 || n === -1 ? `${n > 0 ? '+' : ''}${n} día` : `${n > 0 ? '+' : ''}${n} días`; })() : 'alguna no interpretable');
        }
      }
      if (!marcas.length) D.limpios++;
      else detalleD.push([data.idOperacion, data.fecha, o ? o.data.fecha : '—', marcas.join(', '), id]);
    }
    const repetidos = Object.entries(vecesIdOp).filter(([, n]) => n > 1);
    const opsEv = { todas: 0, migradas: 0, vivas: 0, sinRegistroTodas: 0, sinRegistroMigradas: 0, sinRegistroVivas: 0 };
    const detalleDSin = [];
    for (const o of infoOp) {
      if (!esEventual(o.data)) continue;
      opsEv.todas++; if (o.migrada) opsEv.migradas++; if (o.viva) opsEv.vivas++;
      if (vecesIdOp[String(o.data.idOperacion)]) continue;
      opsEv.sinRegistroTodas++; if (o.migrada) opsEv.sinRegistroMigradas++; if (o.viva) opsEv.sinRegistroVivas++;
      detalleDSin.push([o.data.idOperacion, o.data.fecha, o.migrada ? (o.viva ? 'viva' : 'sí') : 'descartada', o.id]);
    }
    md.push('### M10-D — Eventuales: registros contra operaciones', '',
      `Registros: los ${miles(eventuales.length)} de \`tarifasEventuales\`. Operación eventual: \`tarifaTipo.eventual === true\` en la operación. Son poblaciones distintas: se cruzan, no se restan.`, '',
      'Registros → operación (las marcas no son excluyentes):', '',
      ...tabla(['Condición', 'Registros'], [
        ['su `idOperacion` no existe', miles(D.noExiste)],
        ['es de una operación descartada por `fecha`', miles(D.descartada)],
        ['es de una operación no eventual', miles(D.noEventual)],
        ['es de una operación abierta', miles(D.abierta)],
        ['`fecha` distinta de la de su operación', miles(D.fechaDistinta)],
        ['ninguna de las anteriores', miles(D.limpios)],
      ], ['---', '---:']), '',
      `Diferencia de \`fecha\` (registro − operación): ${enLinea(D.difDias)}.`, '',
      `\`idOperacion\` repetidos entre los registros: **${miles(repetidos.length)}** valores, en ${miles(repetidos.reduce((s, [, n]) => s + n, 0))} registros.`, '',
      `Operaciones eventuales: todas ${miles(opsEv.todas)}, migradas ${miles(opsEv.migradas)}, vivas ${miles(opsEv.vivas)}. ` +
      `**Sin registro:** todas ${miles(opsEv.sinRegistroTodas)}, migradas ${miles(opsEv.sinRegistroMigradas)}, vivas ${miles(opsEv.sinRegistroVivas)}.`, '');
    detalle.push('### M10-D — Registros con alguna marca', '',
      ...(detalleD.length ? tabla(['idOperacion', 'fecha del registro', 'fecha de la operación', 'Marcas', 'Doc'], detalleD) : ['- Ninguno.']), '',
      '### M10-D — `idOperacion` repetidos entre los registros', '',
      ...(repetidos.length ? tabla(['idOperacion', 'Registros'], repetidos) : ['- Ninguno.']), '',
      '### M10-D — Operaciones eventuales sin registro', '',
      ...(detalleDSin.length ? tabla(['idOperacion', 'fecha', 'Migrada', 'Doc'], detalleDSin) : ['- Ninguna.']), '');
    json.m10d = { registros: eventuales.length, ...D, idOperacionRepetidos: repetidos.length, registrosConIdRepetido: repetidos.reduce((s, [, n]) => s + n, 0), operacionesEventuales: opsEv };

    // ================================================================ M10-E
    const catalogo = Object.create(null); // col|tipo -> { valor: n }
    for (const [col, docs] of [['resumenLiq', resumenLiq], ['proforma', proforma]]) {
      for (const { data } of docs) {
        const v = estadoCampo(data, 'periodo') === CON_VALOR ? JSON.stringify(data.periodo) : '(sin periodo)';
        contar((catalogo[`${col}|${data.tipo}`] ||= {}), v);
      }
    }
    const todosValores = Object.create(null);
    for (const c of Object.values(catalogo)) for (const k of Object.keys(c)) todosValores[k] = true;
    const catalogoCorto = distintas(todosValores) <= MAX_CATALOGO;
    const valorAMostrar = (v) => (catalogoCorto || v === '(sin periodo)' ? v : `forma "${formaTexto(JSON.parse(v))}"`);

    function inferir(data) {
      const dias = (Array.isArray(data.operaciones) ? data.operaciones : [])
        .map((idOp) => opPorIdOperacion[String(idOp)]).filter(Boolean)
        .map((o) => clasificarFecha(o.data.fecha).dia).filter(Boolean).sort();
      if (!dias.length) return { tramo: 'sin fechas de operación', primera: null, ultima: null };
      const meses = Object.create(null);
      for (const d of dias) meses[d.slice(0, 7)] = true;
      const primera = dias[0], ultima = dias[dias.length - 1];
      if (distintas(meses) > 1) return { tramo: 'más de un mes', primera, ultima };
      const dia = (d) => Number(d.slice(8, 10));
      if (dias.every((d) => dia(d) <= 15)) return { tramo: '1q (entera en la 1.ª quincena)', primera, ultima };
      if (dias.every((d) => dia(d) >= 16)) return { tramo: '2q (entera en la 2.ª quincena)', primera, ultima };
      return { tramo: 'mes (cruza las dos quincenas)', primera, ultima };
    }
    const tramoCorto = (t) => t.split(' ')[0];
    const sinP = { total: 0, porTramo: {}, porTipo: {}, primeraMin: null, ultimaMax: null, primeraPorAnioMes: {} };
    const conP = { total: 0, coincide: 0, noCoincide: 0, sinFechas: 0, matriz: {} };
    const detalleE = [];
    for (const { id, data } of resumenLiq) {
      const inf = inferir(data);
      if (estadoCampo(data, 'periodo') !== CON_VALOR) {
        sinP.total++;
        contar(sinP.porTramo, inf.tramo);
        contar((sinP.porTipo[String(data.tipo)] ||= {}), inf.tramo);
        if (inf.primera) {
          if (sinP.primeraMin === null || inf.primera < sinP.primeraMin) sinP.primeraMin = inf.primera;
          if (sinP.ultimaMax === null || inf.ultima > sinP.ultimaMax) sinP.ultimaMax = inf.ultima;
          contar(sinP.primeraPorAnioMes, inf.primera.slice(0, 7));
        }
        detalleE.push([data.numeroInterno || '(vacío)', data.tipo, data.fecha, inf.primera || '—', inf.ultima || '—', inf.tramo, '(sin periodo)', id]);
        continue;
      }
      conP.total++;
      const guardado = TRAMO_GUARDADO[data.periodo] || `otro: ${valorAMostrar(JSON.stringify(data.periodo))}`;
      contar((conP.matriz[guardado] ||= {}), inf.tramo);
      if (inf.tramo.startsWith('sin fechas')) conP.sinFechas++;
      else if (tramoCorto(inf.tramo) === guardado) conP.coincide++;
      else {
        conP.noCoincide++;
        detalleE.push([data.numeroInterno || '(vacío)', data.tipo, data.fecha, inf.primera, inf.ultima, inf.tramo, JSON.stringify(data.periodo), id]);
      }
    }
    const tramosInf = ['1q (entera en la 1.ª quincena)', '2q (entera en la 2.ª quincena)', 'mes (cruza las dos quincenas)', 'más de un mes', 'sin fechas de operación'];
    md.push('### M10-E — Período de las liquidaciones', '',
      `Catálogo de \`periodo\`, por colección y tipo${catalogoCorto ? '' : ' (más de ' + MAX_CATALOGO + ' valores distintos: se muestra la forma, no el valor)'}:`, '',
      ...tabla(['Colección · tipo', 'Valores de `periodo`'], Object.keys(catalogo).sort().map((k) => [k.replace('|', ' · '), ordenar(catalogo[k]).map(([v, n]) => `${valorAMostrar(v)} ${miles(n)}`).join(', ')])), '',
      'Inferencia del tramo por las `fecha` de las operaciones de la liquidación (por `resumenLiq.operaciones[]`). Las cinco clases son excluyentes: ' +
      '"1q" y "2q" exigen todas las operaciones en esa quincena de un mismo mes; "mes" es un mismo mes con operaciones en las dos.', '',
      `**Sin \`periodo\` (\`resumenLiq\`, ${miles(sinP.total)}):** primera fecha de operación desde ${sinP.primeraMin || '—'}, última hasta ${sinP.ultimaMax || '—'}.`, '',
      ...tabla(['Tramo inferido', 'Liquidaciones', ...TIPOS],
        tramosInf.map((t) => [t, miles(sinP.porTramo[t] || 0), ...TIPOS.map((tp) => miles(((sinP.porTipo[tp] || {})[t]) || 0))]), ['---', '---:', '---:', '---:', '---:']), '',
      `Año-mes de la primera operación de las que no tienen \`periodo\`: ${Object.keys(sinP.primeraPorAnioMes).sort().map((k) => `${k} ${miles(sinP.primeraPorAnioMes[k])}`).join(', ') || '—'}.`, '',
      `**Con \`periodo\` (\`resumenLiq\`, ${miles(conP.total)}): la inferencia da el tramo guardado en ${miles(conP.coincide)}**, no lo da en ${miles(conP.noCoincide)} y no se puede inferir en ${miles(conP.sinFechas)}. ` +
      'Es lo que dice si la inferencia sirve para las que no lo tienen.', '',
      ...tabla(['Guardado \\ Inferido', '1q', '2q', 'mes', 'más de un mes', 'sin fechas'],
        Object.keys(conP.matriz).sort().map((g) => [g, ...tramosInf.map((t) => miles(conP.matriz[g][t] || 0))]), ['---', '---:', '---:', '---:', '---:', '---:']), '');
    detalle.push('### M10-E — Liquidaciones sin `periodo` y las que la inferencia no acierta', '',
      ...(detalleE.length ? tabla(['numeroInterno', 'tipo', 'fecha', 'primera op', 'última op', 'Inferido', 'periodo', 'Doc'], detalleE) : ['- Ninguna.']), '');
    json.m10e = { catalogo, catalogoCorto, sinPeriodo: sinP, conPeriodo: conP };

    // ================================================================ M10-F
    const F = Object.create(null); // tipo -> estado -> { n, suma }
    let totalNoNumero = 0;
    for (const { data } of resumenLiq) {
      const t = data.valores && data.valores.total;
      const celdaF = ((F[String(data.tipo)] ||= Object.create(null))[String(data.estado)] ||= { n: 0, suma: 0 });
      celdaF.n++;
      if (typeof t === 'number' && Number.isFinite(t)) celdaF.suma += t; else totalNoNumero++;
    }
    const estadosF = Object.create(null);
    for (const t of Object.keys(F)) for (const e of Object.keys(F[t])) estadosF[e] = true;
    const listaEstados = Object.keys(estadosF).sort();
    const sumaTipo = (t) => Object.values(F[t]).reduce((s, x) => ({ n: s.n + x.n, suma: s.suma + x.suma }), { n: 0, suma: 0 });
    const sumaEstado = (e) => Object.keys(F).reduce((s, t) => { const x = F[t][e]; return x ? { n: s.n + x.n, suma: s.suma + x.suma } : s; }, { n: 0, suma: 0 });
    const granTotal = Object.keys(F).reduce((s, t) => { const x = sumaTipo(t); return { n: s.n + x.n, suma: s.suma + x.suma }; }, { n: 0, suma: 0 });
    const fmt = (x) => (x ? `${importe(x.suma)} (${miles(x.n)})` : '—');
    md.push('### M10-F — Suma de control de `resumenLiq` (HU3)', '',
      `Σ \`valores.total\` sobre los ${miles(resumenLiq.length)} documentos de \`resumenLiq\`, por tipo y por estado. Entre paréntesis, la cantidad de documentos. ` +
      `Documentos con \`valores.total\` que no es número: ${miles(totalNoNumero)} (no suman).`, '',
      ...tabla(['Tipo \\ Estado', ...listaEstados, 'Total'],
        [...Object.keys(F).sort().map((t) => [t, ...listaEstados.map((e) => fmt(F[t][e])), fmt(sumaTipo(t))]),
          ['**Total**', ...listaEstados.map((e) => fmt(sumaEstado(e))), fmt(granTotal)]],
        ['---', ...listaEstados.map(() => '---:'), '---:']), '');
    const jsonF = {};
    for (const t of Object.keys(F)) { jsonF[t] = {}; for (const e of Object.keys(F[t])) jsonF[t][e] = { documentos: F[t][e].n, suma: redondear(F[t][e].suma) }; }
    json.m10f = { porTipoYEstado: jsonF, total: { documentos: granTotal.n, suma: redondear(granTotal.suma) }, totalNoNumero };

    // ================================================================ M10-G
    const hosts = {};
    let urls = 0, legajosConUrl = 0;
    for (const { data } of legajos) {
      let alguna = false;
      for (const doc of Array.isArray(data.documentacion) ? data.documentacion : []) {
        for (const img of doc && Array.isArray(doc.imagenes) ? doc.imagenes : []) {
          urls++;
          alguna = true;
          const u = img && img.url;
          let host;
          if (typeof u !== 'string' || u.trim() === '') host = '(vacía o no texto)';
          else { try { host = new URL(u).host || '(sin host)'; } catch { host = '(no es una URL)'; } }
          contar(hosts, host);
        }
      }
      if (alguna) legajosConUrl++;
    }
    md.push('### M10-G — Archivos de los legajos', '',
      `\`legajos.documentacion[].imagenes[].url\`: ${miles(urls)} entradas en ${miles(legajosConUrl)} de ${miles(legajos.length)} legajos. Por host (sólo hosts, nunca URLs):`, '',
      ...tabla(['Host', 'URL'], ordenar(hosts).map(([h, n]) => [h, miles(n)]), ['---', '---:']));
    json.m10g = { urls, legajosConUrl, legajos: legajos.length, hosts };

    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
