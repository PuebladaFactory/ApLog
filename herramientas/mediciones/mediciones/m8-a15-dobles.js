'use strict';

/**
 * M8 — A15: las operaciones que están en dos liquidaciones del mismo tipo.
 *
 * El modelo viejo no guarda el valor de cada operación dentro de la liquidación: `resumenLiq`
 * tiene `operaciones[]` (ids) y los subtotales (`valores.totalTarifaBase`, `totalAcompaniante`,
 * `totalkmMonto`, `totalAdExtra`). El valor por operación está en la fila de `infOpLiq*`, que es
 * UNA por (tipo, idOperacion) (M7: 0 filas repetidas), así que las dos liquidaciones comparten
 * la misma fila. "El valor del renglón en cada una de las dos" no existe como dato.
 *
 * Lo que sí se mide, por cada liquidación de cada par:
 *  - si su subtotal INCLUYE la operación: Σ de las filas de sus operaciones contra su subtotal.
 *    Coincide → incluida; coincide restando el valor de la operación → excluida; si no,
 *    no determinable.
 *  - el valor de la fila (`infOpLiq*.valores.total`) y el de la operación
 *    (`valores.cliente.aCobrar` / `valores.chofer.aPagar`).
 * Y por par de liquidaciones: cuántas operaciones comparten y si los totales coinciden.
 *
 * "Posterior" = mayor `fecha`, y a igual fecha mayor `idInfLiq`.
 */

const { DATOS, miles, contar, tabla, porcentaje } = require('../lib/util');

const COL_DE_TIPO = { cliente: 'infOpLiqClientes', chofer: 'infOpLiqChoferes', proveedor: 'infOpLiqProveedores' };
const TOL = 1;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pesos = (n) => '$ ' + (Math.round(n * 100) / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const millones = (n) => (n / 1e6).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' M';
const subtotal = (v) => (v ? num(v.totalTarifaBase) + num(v.totalAcompaniante) + num(v.totalkmMonto) + num(v.totalKmMonto) + num(v.totalAdExtra) : 0);
const fechaTxt = (f) => (typeof f === 'string' ? f.slice(0, 10) : f && typeof f.toDate === 'function' ? f.toDate().toISOString().slice(0, 10) : String(f));

module.exports = {
  id: 'm8-a15-dobles',
  titulo: 'M8 — A15: operaciones en dos liquidaciones del mismo tipo',

  async medir({ lectura }) {
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const opPorId = Object.create(null);
    for (const { data } of ops) opPorId[String(data.idOperacion)] = data;

    const fila = Object.create(null); // tipo -> idOp -> valores.total
    for (const [tipo, col] of Object.entries(COL_DE_TIPO)) {
      const m = (fila[tipo] = Object.create(null));
      for (const { data } of await lectura.coleccionCompleta(DATOS + col)) m[String(data.idOperacion)] = data.valores ? data.valores.total : undefined;
    }

    const liqs = await lectura.coleccionCompleta(DATOS + 'resumenLiq');
    const emitidoPorTipo = {}, emitidoPorEntidad = Object.create(null);
    const porTipoOp = Object.create(null); // tipo -> idOp -> [liq]
    for (const { id, data } of liqs) {
      const t = data.tipo;
      const entId = data.entidad && data.entidad.id !== undefined ? String(data.entidad.id) : '(sin id)';
      if (data.estado === 'emitido') {
        contar(emitidoPorTipo, t, num(data.valores && data.valores.total));
        contar(emitidoPorEntidad, t + '|' + entId, num(data.valores && data.valores.total));
      }
      if (!Array.isArray(data.operaciones)) continue;
      const vistos = Object.create(null);
      for (const v of data.operaciones) {
        const k = String(v);
        if (vistos[k]) continue;
        vistos[k] = true;
        ((porTipoOp[t] ||= Object.create(null))[k] ||= []).push({ id, data, entId });
      }
    }

    // Inclusión de una operación en el subtotal de una liquidación
    const cacheSuma = Object.create(null);
    function sumaFilas(l) {
      if (cacheSuma[l.id]) return cacheSuma[l.id];
      let s = 0, faltan = 0;
      for (const v of l.data.operaciones) {
        const x = fila[l.data.tipo] && fila[l.data.tipo][String(v)];
        if (typeof x === 'number') s += x; else faltan++;
      }
      return (cacheSuma[l.id] = { s, faltan });
    }
    function inclusion(l, valor) {
      const sub = subtotal(l.data.valores);
      const { s, faltan } = sumaFilas(l);
      if (faltan) return 'no determinable (filas faltantes)';
      if (typeof valor !== 'number') return 'no determinable (sin fila)';
      if (Math.abs(sub - s) <= TOL) return 'incluida';
      if (Math.abs(sub - (s - valor)) <= TOL) return 'excluida';
      return 'no determinable';
    }

    const casos = [];
    for (const t of Object.keys(porTipoOp)) for (const [k, l] of Object.entries(porTipoOp[t])) {
      if (l.length < 2) continue;
      const orden = [...l].sort((a, b) => (fechaTxt(a.data.fecha) < fechaTxt(b.data.fecha) ? -1 : fechaTxt(a.data.fecha) > fechaTxt(b.data.fecha) ? 1 : Number(a.data.idInfLiq) - Number(b.data.idInfLiq)));
      const op = opPorId[k];
      const vFila = fila[t] && fila[t][k];
      const vOp = op && op.valores ? (t === 'cliente' ? (op.valores.cliente || {}).aCobrar : (op.valores.chofer || {}).aPagar) : undefined;
      casos.push({ tipo: t, idOp: k, ant: orden[0], pos: orden[orden.length - 1], n: l.length, vFila, vOp,
        incAnt: inclusion(orden[0], vFila), incPos: inclusion(orden[orden.length - 1], vFila) });
    }

    // Agregados
    const porLado = {}, incl = {}, vFilaVsOp = {}, anuladas = {}, entidadMisma = { si: 0, no: 0 };
    const porEntidad = Object.create(null);
    const pares = Object.create(null);
    for (const c of casos) {
      const lado = c.tipo === 'cliente' ? 'cliente' : 'chofer';
      const L = (porLado[c.tipo] ||= { ops: 0, valor: 0, valorEnLasDos: 0 });
      L.ops++; L.valor += num(c.vFila);
      if (c.incAnt === 'incluida' && c.incPos === 'incluida') L.valorEnLasDos += num(c.vFila);
      contar(incl, `anterior ${c.incAnt} · posterior ${c.incPos}`);
      contar(vFilaVsOp, typeof c.vFila !== 'number' || typeof c.vOp !== 'number' ? 'sin uno de los dos' : Math.abs(c.vFila - c.vOp) <= TOL ? 'iguales' : 'distintos');
      const est = `anterior ${c.ant.data.estado} · posterior ${c.pos.data.estado}`;
      contar(anuladas, est);
      if (c.ant.entId === c.pos.entId) entidadMisma.si++; else entidadMisma.no++;
      const ke = c.tipo + '|' + c.pos.entId;
      const E = (porEntidad[ke] ||= { tipo: c.tipo, entId: c.pos.entId, nombre: (c.pos.data.entidad || {}).razonSocial, ops: 0, valor: 0 });
      E.ops++; E.valor += num(c.vFila);
      const kp = c.ant.id + '|' + c.pos.id;
      (pares[kp] ||= { ant: c.ant, pos: c.pos, ops: 0 }).ops++;
      void lado;
    }
    const filasPares = Object.values(pares).map((p) => {
      const a = new Set(p.ant.data.operaciones.map(String)), b = p.pos.data.operaciones.map(String);
      const comunes = b.filter((x) => a.has(x)).length;
      const mismoConjunto = comunes === a.size && comunes === b.length;
      const totA = num(p.ant.data.valores && p.ant.data.valores.total), totB = num(p.pos.data.valores && p.pos.data.valores.total);
      return { p, comunes, nA: a.size, nB: b.length, mismoConjunto, totalesIguales: Math.abs(totA - totB) <= TOL, totA, totB };
    });
    const resumenPares = { pares: filasPares.length, mismoConjunto: filasPares.filter((x) => x.mismoConjunto).length,
      totalesIguales: filasPares.filter((x) => x.totalesIguales).length };

    const entOrden = Object.values(porEntidad).sort((a, b) => b.valor - a.valor);
    const md = [
      '**El valor por liquidación no existe en el modelo viejo:** `resumenLiq` guarda `operaciones[]` y subtotales; el valor de cada operación está en su fila de `infOpLiq*`, una sola por (tipo, operación), compartida por las dos liquidaciones. Se mide en cambio si el subtotal de cada una **incluye** la operación (Σ de las filas de sus operaciones contra su subtotal, tolerancia $ 1).', '',
      `Casos: **${miles(casos.length)}** operaciones, en **${miles(resumenPares.pares)}** pares de liquidaciones. Misma entidad en las dos: ${miles(entidadMisma.si)}; distinta: ${miles(entidadMisma.no)}.`, '',
      ...tabla(['Tipo', 'Operaciones', 'Valor de la fila (suma)', 'De eso, incluido en las dos', 'Total emitido del tipo (medido)', '% del emitido'],
        Object.entries(porLado).map(([t, L]) => [t, miles(L.ops), pesos(L.valor), pesos(L.valorEnLasDos), millones(num(emitidoPorTipo[t])), porcentaje(L.valorEnLasDos, num(emitidoPorTipo[t]))]),
        ['---', '---:', '---:', '---:', '---:', '---:']), '',
      `Totales emitidos medidos (\`estado: 'emitido'\`, toda la historia): ${Object.entries(emitidoPorTipo).map(([t, v]) => `${t} ${millones(v)}`).join(', ')}. ` +
      `Los 402,70 M chofer y 957,97 M cliente del bloque 3 son otra base: Σ \`valoresFinancieros.total\` de las liquidaciones que tienen ese campo (M3-2), no el emitido de la historia. ` +
      `Sobre esa base: chofer ${porcentaje(num((porLado.chofer || {}).valorEnLasDos), 402696090.54)}, cliente ${porcentaje(num((porLado.cliente || {}).valorEnLasDos), 957968131.21)} (sólo tiene sentido si los pares están dentro de ella: ver la tabla de pares).`, '',
      '### ¿El subtotal de cada liquidación incluye la operación?', '',
      ...tabla(['Anterior · posterior', 'Operaciones'], Object.entries(incl).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
      '### Valor de la fila contra el valor de la operación', '',
      ...tabla(['', 'Operaciones'], Object.entries(vFilaVsOp).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
      '### Los pares de liquidaciones', '',
      `De ${miles(resumenPares.pares)} pares: con **el mismo conjunto de operaciones** ${miles(resumenPares.mismoConjunto)}; con **el mismo total** ${miles(resumenPares.totalesIguales)}.`, '',
      ...tabla(['Estados (anterior · posterior)', 'Operaciones'], Object.entries(anuladas).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
      ...tabla(['Tipo', 'Entidad (id)', 'Ops del caso', 'Ops ant. / post.', 'Fecha anterior', 'Fecha posterior', 'Estados', 'Mismo conjunto', 'Mismo total', 'Total de cada una', 'Con `valoresFinancieros` (ant. / post.)'],
        filasPares.map((x) => [x.p.pos.data.tipo, x.p.pos.entId, miles(x.p.ops), `${miles(x.nA)} / ${miles(x.nB)}`, fechaTxt(x.p.ant.data.fecha), fechaTxt(x.p.pos.data.fecha),
          `${x.p.ant.data.estado} · ${x.p.pos.data.estado}`, x.mismoConjunto ? 'sí' : 'no', x.totalesIguales ? 'sí' : 'no', pesos(x.totB),
          `${x.p.ant.data.valoresFinancieros && typeof x.p.ant.data.valoresFinancieros.total === 'number' ? 'sí' : 'no'} / ${x.p.pos.data.valoresFinancieros && typeof x.p.pos.data.valoresFinancieros.total === 'number' ? 'sí' : 'no'}`]),
        ['---', '---', '---:', '---:', '---', '---', '---', '---', '---', '---:', '---']), '',
      '### Por entidad (id legado; el nombre va al detalle)', '',
      ...tabla(['Tipo', 'Entidad (id)', 'Operaciones', 'Valor de la fila', 'Emitido de la entidad', '%'],
        entOrden.map((e) => [e.tipo, e.entId, miles(e.ops), pesos(e.valor), pesos(num(emitidoPorEntidad[e.tipo + '|' + e.entId])), porcentaje(e.valor, num(emitidoPorEntidad[e.tipo + '|' + e.entId]))]),
        ['---', '---', '---:', '---:', '---:', '---:']),
    ];

    const det = [
      '### Las operaciones (la lista para Vantruck)', '',
      ...tabla(['Tipo', 'idOperacion', 'Entidad', 'Anterior (nº · estado · fecha)', 'Posterior (nº · estado · fecha)', 'Valor fila', 'Valor op', 'Incluida en anterior', 'Incluida en posterior'],
        casos.map((c) => [c.tipo, c.idOp, `${(c.pos.data.entidad || {}).razonSocial || '—'} (${c.pos.entId})`,
          `${c.ant.data.numeroInterno || '(vacío)'} · ${c.ant.data.estado} · ${fechaTxt(c.ant.data.fecha)}`,
          `${c.pos.data.numeroInterno || '(vacío)'} · ${c.pos.data.estado} · ${fechaTxt(c.pos.data.fecha)}`,
          typeof c.vFila === 'number' ? pesos(c.vFila) : '—', typeof c.vOp === 'number' ? pesos(c.vOp) : '—', c.incAnt, c.incPos])), '',
      '### Los pares de liquidaciones', '',
      ...tabla(['Anterior', 'Posterior', 'Ops del caso', 'Ops anterior', 'Ops posterior', 'Comunes', 'Total anterior', 'Total posterior'],
        filasPares.map((x) => [x.p.ant.data.numeroInterno || '(vacío)', x.p.pos.data.numeroInterno || '(vacío)', miles(x.p.ops), miles(x.nA), miles(x.nB), miles(x.comunes), pesos(x.totA), pesos(x.totB)])), '',
      '### Por entidad, con nombre', '',
      ...tabla(['Tipo', 'Entidad', 'Operaciones', 'Valor de la fila', 'Emitido de la entidad'],
        entOrden.map((e) => [e.tipo, `${e.nombre || '—'} (${e.entId})`, miles(e.ops), pesos(e.valor), pesos(num(emitidoPorEntidad[e.tipo + '|' + e.entId]))])), '',
    ];

    return {
      resumenMd: md, detalleMd: det,
      resumenJson: { casos: casos.length, porLado, inclusion: incl, filaVsOp: vFilaVsOp, estados: anuladas, entidadMisma, pares: resumenPares, emitidoPorTipo,
        porEntidad: entOrden.map((e) => ({ tipo: e.tipo, entId: e.entId, ops: e.ops, valor: e.valor, emitido: num(emitidoPorEntidad[e.tipo + '|' + e.entId]) })) },
    };
  },
};
