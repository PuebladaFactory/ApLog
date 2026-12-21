'use strict';

/**
 * M3-8 — InformeOp viejos contra operaciones.
 *
 * Colecciones: `informesOpClientes`, `informesOpChoferes`, `informesOpProveedores`,
 * `infOpLiqClientes`, `infOpLiqChoferes`, `infOpLiqProveedores`. Todas tienen `idOperacion`
 * (number) según el bloque 1: el cruce es por ese campo.
 *
 * Lado cliente = informesOpClientes ∪ infOpLiqClientes; lado chofer = las de choferes y de
 * proveedores (proveedor es la variante del lado chofer).
 *
 * Para las operaciones con `estado.cerrada === true` (lo pedido) y, además, para cada
 * combinación de estado: cuántas tienen InformeOp del lado cliente, del lado chofer, de los
 * dos o de ninguno. Huérfanos: InformeOp cuyo `idOperacion` no existe en `operaciones`.
 * Duplicados: operaciones con más de un InformeOp del mismo lado.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');

const COLS = [
  { col: 'informesOpClientes', lado: 'cliente' }, { col: 'infOpLiqClientes', lado: 'cliente' },
  { col: 'informesOpChoferes', lado: 'chofer' }, { col: 'infOpLiqChoferes', lado: 'chofer' },
  { col: 'informesOpProveedores', lado: 'chofer' }, { col: 'infOpLiqProveedores', lado: 'chofer' },
];
const CLAVES_ESTADO = ['abierta', 'cerrada', 'facChofer', 'facCliente', 'facturada', 'proformaCh', 'proformaCl'];

const etiquetaEstado = (est) => (est && typeof est === 'object' ? CLAVES_ESTADO.filter((k) => est[k] === true).join(' + ') || '(ninguna en true)' : '(sin estado)');

module.exports = {
  id: 'm3-8-informes-op',
  titulo: 'M3-8 — InformeOp viejos contra operaciones',

  async medir({ lectura }) {
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const existe = Object.create(null);
    for (const { data } of ops) existe[String(data.idOperacion)] = true;

    const porOp = Object.create(null); // idOperacion -> { cliente: [col], chofer: [col] }
    const filasCol = [];
    const json = { colecciones: {} };
    for (const { col, lado } of COLS) {
      const docs = await lectura.coleccionCompleta(DATOS + col);
      let huerfanos = 0, sinId = 0;
      const tiposId = {};
      for (const { data } of docs) {
        const v = data.idOperacion;
        contar(tiposId, v === null ? 'null' : typeof v);
        if (v === undefined || v === null || v === '') { sinId++; continue; }
        const k = String(v);
        if (!existe[k]) huerfanos++;
        const x = (porOp[k] ||= { cliente: [], chofer: [] });
        x[lado].push(col);
      }
      filasCol.push([`\`${col}\``, lado, miles(docs.length), Object.entries(tiposId).map(([t, n]) => `${t} ${miles(n)}`).join(', '), miles(sinId), `**${miles(huerfanos)}**`]);
      json.colecciones[col] = { lado, documentos: docs.length, tiposIdOperacion: tiposId, sinIdOperacion: sinId, huerfanos };
    }

    // Duplicados por lado y presencia en las dos familias (informesOp* e infOpLiq*)
    const dup = { cliente: 0, chofer: 0 }, ambasFamilias = { cliente: 0, chofer: 0 };
    for (const k of Object.keys(porOp)) {
      for (const lado of ['cliente', 'chofer']) {
        const l = porOp[k][lado];
        if (l.length > 1) dup[lado]++;
        if (l.some((c) => c.startsWith('informesOp')) && l.some((c) => c.startsWith('infOpLiq'))) ambasFamilias[lado]++;
      }
    }

    // Cobertura por estado
    const cobertura = Object.create(null);
    const cerradas = { total: 0, ambos: 0, 'sólo cliente': 0, 'sólo chofer': 0, ninguno: 0 };
    for (const { data } of ops) {
      const x = porOp[String(data.idOperacion)];
      const c = !!(x && x.cliente.length), ch = !!(x && x.chofer.length);
      const cat = c && ch ? 'ambos' : c ? 'sólo cliente' : ch ? 'sólo chofer' : 'ninguno';
      const e = etiquetaEstado(data.estado);
      const fila = (cobertura[e] ||= { total: 0, ambos: 0, 'sólo cliente': 0, 'sólo chofer': 0, ninguno: 0 });
      fila.total++; fila[cat]++;
      if (data.estado && data.estado.cerrada === true) { cerradas.total++; cerradas[cat]++; }
    }
    const CATS = ['ambos', 'sólo cliente', 'sólo chofer', 'ninguno'];

    const md = [
      ...tabla(['Colección', 'Lado', 'Docs', 'Tipo de `idOperacion`', 'Sin `idOperacion`', 'Huérfanos (op inexistente)'], filasCol, ['---', '---', '---:', '---', '---:', '---:']), '',
      `Operaciones con más de un InformeOp del mismo lado: cliente ${miles(dup.cliente)}, chofer ${miles(dup.chofer)}. ` +
      `De ellas, con InformeOp en las dos familias (\`informesOp*\` e \`infOpLiq*\`): cliente ${miles(ambasFamilias.cliente)}, chofer ${miles(ambasFamilias.chofer)}.`, '',
      `### Operaciones con \`estado.cerrada === true\`: **${miles(cerradas.total)}**`, '',
      ...tabla(['Cobertura', 'Operaciones'], CATS.map((k) => [k, miles(cerradas[k])]), ['---', '---:']), '',
      '### Cobertura por estado (claves en true), sobre todas las operaciones', '',
      ...tabla(['Estado', 'Ops', ...CATS], Object.entries(cobertura).sort((a, b) => b[1].total - a[1].total).map(([e, f]) => [e, miles(f.total), ...CATS.map((k) => miles(f[k]))]),
        ['---', '---:', ...CATS.map(() => '---:')]), '',
    ];
    md.push(cerradas.total && cerradas.ambos === cerradas.total
      ? '**Cobertura completa de las cerradas por los dos lados.**'
      : `**Cobertura incompleta: ${miles(cerradas.total - cerradas.ambos)} de ${miles(cerradas.total)} cerradas no tienen InformeOp viejo de los dos lados.**`);
    Object.assign(json, { duplicados: dup, enAmbasFamilias: ambasFamilias, cerradas, coberturaPorEstado: cobertura });
    return { resumenMd: md, detalleMd: [], resumenJson: json };
  },
};
