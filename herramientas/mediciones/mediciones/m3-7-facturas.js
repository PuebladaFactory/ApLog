'use strict';

/**
 * M3-7 — Facturas vinculadas y colecciones de factura.
 *
 * - `facturaVinculada` con valor en `resumenLiq` y `proforma`: valores distintos, formato y
 *   repetidos (el modelo nuevo exige unicidad).
 * - `facturaCliente`, `facturaChofer`, `facturaProveedor`: conteo; qué campos tienen que
 *   puedan apuntar a `resumenLiq` (sus claves de primer nivel contra `idInfLiq`,
 *   `numeroInterno`, `facturaVinculada`); como no hay ninguno de esos (forma del bloque 1),
 *   se mide el único vínculo posible: `operaciones[]` compartidas con `resumenLiq`. Además,
 *   el rango de `fecha` de cada colección contra el de `resumenLiq`, y si los campos
 *   `operaciones.facturaCliente` / `facturaChofer` resuelven contra el id de la factura.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { CON_VALOR, estadoCampo, formaTexto } = require('../lib/contenido');
const { clasificarFecha } = require('../lib/fechas');

const FACTURAS = [
  { col: 'facturaCliente', idCampo: 'idFacturaCliente', campoOp: 'facturaCliente' },
  { col: 'facturaChofer', idCampo: 'idFacturaChofer', campoOp: 'facturaChofer' },
  { col: 'facturaProveedor', idCampo: 'idFacturaProveedor', campoOp: null },
];
const CAMPOS_VINCULO = ['idInfLiq', 'numeroInterno', 'facturaVinculada', 'idResumenLiq', 'idLiquidacion'];

function rangoFechas(docs) {
  let min = null, max = null, sin = 0;
  for (const { data } of docs) {
    const d = clasificarFecha(data.fecha).dia;
    if (!d) { sin++; continue; }
    if (!min || d < min) min = d;
    if (!max || d > max) max = d;
  }
  return { min, max, sin };
}

module.exports = {
  id: 'm3-7-facturas',
  titulo: 'M3-7 — Facturas vinculadas y colecciones de factura',

  async medir({ lectura }) {
    const md = [];
    const detalle = [];
    const json = {};

    // facturaVinculada
    const vinculadas = [];
    for (const col of ['resumenLiq', 'proforma']) {
      for (const { id, data } of await lectura.coleccionCompleta(DATOS + col)) {
        if (estadoCampo(data, 'facturaVinculada') === CON_VALOR) vinculadas.push({ col, id, valor: data.facturaVinculada });
      }
    }
    const porValor = Object.create(null);
    const formas = {};
    for (const v of vinculadas) { (porValor[String(v.valor)] ||= []).push(v); contar(formas, `${typeof v.valor}: "${formaTexto(v.valor, true)}"`); }
    const repetidos = Object.entries(porValor).filter(([, l]) => l.length > 1);
    md.push('### `facturaVinculada` con valor', '',
      vinculadas.length === 0
        ? '- **Ninguna** en `resumenLiq` ni en `proforma`: no hay valores, formatos ni repetidos que medir, y no hay conflicto previo de unicidad.'
        : `- ${miles(vinculadas.length)} con valor, ${miles(Object.keys(porValor).length)} distintos, ${miles(repetidos.length)} repetidos. Formatos: ${Object.entries(formas).map(([k, n]) => `${k} ${miles(n)}`).join(', ')}.`, '');
    if (vinculadas.length) detalle.push('### `facturaVinculada` con valor', '', ...tabla(['Valor', 'Documentos'], Object.entries(porValor).map(([v, l]) => [v, l.map((x) => `${x.col}/${x.id}`).join(', ')])), '');
    json.facturaVinculada = { conValor: vinculadas.length, distintos: Object.keys(porValor).length, repetidos: repetidos.length, formas };

    // Colecciones de factura
    const liq = await lectura.coleccionCompleta(DATOS + 'resumenLiq');
    const opsEnLiq = Object.create(null);
    for (const { data } of liq) if (Array.isArray(data.operaciones)) for (const o of data.operaciones) opsEnLiq[String(o)] = true;
    const rLiq = rangoFechas(liq);
    const idInfLiq = Object.create(null);
    for (const { data } of liq) idInfLiq[String(data.idInfLiq)] = String(data.tipo);
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');

    const filas = [];
    json.colecciones = {};
    for (const f of FACTURAS) {
      const docs = await lectura.coleccionCompleta(DATOS + f.col);
      const claves = {};
      for (const { data } of docs) for (const k of Object.keys(data)) contar(claves, k);
      const vinculo = CAMPOS_VINCULO.filter((c) => claves[c]);
      const solape = { todas: 0, algunas: 0, ninguna: 0, sinOperaciones: 0 };
      for (const { data } of docs) {
        const lista = Array.isArray(data.operaciones) ? data.operaciones : [];
        if (!lista.length) { solape.sinOperaciones++; continue; }
        const k = lista.filter((o) => opsEnLiq[String(o)]).length;
        contar(solape, k === lista.length ? 'todas' : k === 0 ? 'ninguna' : 'algunas');
      }
      const r = rangoFechas(docs);
      let opsResuelven = null;
      if (f.campoOp) {
        const ids = Object.create(null);
        for (const { data } of docs) ids[String(data[f.idCampo])] = true;
        opsResuelven = { distintoDeCero: 0, resuelve: 0, aIdInfLiq: 0, aIdInfLiqTipo: {} };
        for (const { data } of ops) {
          const v = data[f.campoOp];
          if (typeof v === 'number' && v !== 0) { opsResuelven.distintoDeCero++; if (ids[String(v)]) opsResuelven.resuelve++; if (idInfLiq[String(v)]) { opsResuelven.aIdInfLiq++; contar(opsResuelven.aIdInfLiqTipo, idInfLiq[String(v)]); } }
        }
      }
      filas.push([`\`${f.col}\``, miles(docs.length), vinculo.length ? vinculo.join(', ') : 'ninguno', miles(solape.todas), miles(solape.algunas), miles(solape.ninguna), miles(solape.sinOperaciones),
        `${r.min ?? '—'} a ${r.max ?? '—'}${r.sin ? ` (${r.sin} sin fecha válida)` : ''}`,
        opsResuelven ? `${miles(opsResuelven.resuelve)} de ${miles(opsResuelven.distintoDeCero)}` : 'no aplica',
        opsResuelven ? `${miles(opsResuelven.aIdInfLiq)} (${Object.entries(opsResuelven.aIdInfLiqTipo).map(([t, n]) => `${t} ${miles(n)}`).join(', ') || '—'})` : 'no aplica']);
      json.colecciones[f.col] = { documentos: docs.length, camposDeVinculo: vinculo, solapeOperacionesConResumenLiq: solape, fechas: r, operacionesQueLaReferencian: opsResuelven };
    }
    md.push('### Colecciones de factura', '',
      ...tabla(['Colección', 'Docs', 'Campo que apunte a resumenLiq', 'Ops todas en resumenLiq', 'Algunas', 'Ninguna', 'Sin ops', 'Rango de `fecha`', '`operaciones.<campo>` ≠ 0 que resuelve al id de la factura', '…que resuelve a `resumenLiq.idInfLiq` (por `tipo`)'],
        filas, ['---', '---:', '---', '---:', '---:', '---:', '---:', '---', '---:', '---:']), '',
      `Rango de \`fecha\` de \`resumenLiq\`: ${rLiq.min ?? '—'} a ${rLiq.max ?? '—'}${rLiq.sin ? ` (${rLiq.sin} sin fecha válida)` : ''}.`, '',
      'Campos buscados como vínculo directo: ' + CAMPOS_VINCULO.map((c) => `\`${c}\``).join(', ') + '. "Ops en resumenLiq" cuenta las facturas cuyas `operaciones[]` aparecen en el `operaciones[]` de alguna liquidación de `resumenLiq`.');
    json.resumenLiqFechas = rLiq;
    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
