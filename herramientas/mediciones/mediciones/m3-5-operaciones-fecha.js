'use strict';

/**
 * M3-5 — Las operaciones con fecha problemática.
 *
 * Dos grupos: `fecha` no interpretable (sin día según `clasificarFecha`, el mismo criterio
 * de M2-1) y `fecha` válida fuera de [2025-01-01, hoy] (hoy en Argentina, el día de la
 * corrida). Para cada operación: su `estado` completo; si es descartable (ninguno de
 * `facChofer`, `facCliente`, `facturada`, `proformaCh`, `proformaCl` en true); y, como
 * verificación independiente, si su `idOperacion` está en `operaciones[]` de alguna
 * liquidación de `resumenLiq` o `proforma`. Descartable tiene que coincidir con "no
 * referenciada"; lo que no coincide es el hallazgo.
 *
 * Extra informativo (no entra en la verificación): si aparece en `operaciones[]` de
 * `facturaCliente`, `facturaChofer` o `facturaProveedor`.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { clasificarFecha, hoyArgentina } = require('../lib/fechas');

const DESDE = '2025-01-01';
const CLAVES_ESTADO = ['abierta', 'cerrada', 'facChofer', 'facCliente', 'facturada', 'proformaCh', 'proformaCl'];
const BLOQUEANTES = ['facChofer', 'facCliente', 'facturada', 'proformaCh', 'proformaCl'];

function indicePorOperacion(docs, etiqueta, indice) {
  for (const { id, data } of docs) {
    if (!Array.isArray(data.operaciones)) continue;
    for (const idOp of data.operaciones) (indice[String(idOp)] ||= []).push(`${etiqueta}/${id}`);
  }
}

function etiquetaEstado(est) {
  if (!est || typeof est !== 'object') return '(sin estado)';
  const verdaderas = CLAVES_ESTADO.filter((k) => est[k] === true);
  const ausentes = CLAVES_ESTADO.filter((k) => !Object.prototype.hasOwnProperty.call(est, k));
  const raras = CLAVES_ESTADO.filter((k) => Object.prototype.hasOwnProperty.call(est, k) && typeof est[k] !== 'boolean');
  return (verdaderas.join(' + ') || '(ninguna en true)') + (ausentes.length ? ` [sin ${ausentes.join(', ')}]` : '') + (raras.length ? ` [no boolean: ${raras.join(', ')}]` : '');
}

module.exports = {
  id: 'm3-5-operaciones-fecha',
  titulo: 'M3-5 — Operaciones con fecha problemática',

  async medir({ lectura }) {
    const hoy = hoyArgentina();
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const enLiq = Object.create(null);
    indicePorOperacion(await lectura.coleccionCompleta(DATOS + 'resumenLiq'), 'resumenLiq', enLiq);
    indicePorOperacion(await lectura.coleccionCompleta(DATOS + 'proforma'), 'proforma', enLiq);
    const enFac = Object.create(null);
    for (const c of ['facturaCliente', 'facturaChofer', 'facturaProveedor']) indicePorOperacion(await lectura.coleccionCompleta(DATOS + c), c, enFac);

    const grupos = { 'no interpretable': [], [`anterior a ${DESDE}`]: [], [`posterior a hoy (${hoy})`]: [] };
    for (const { id, data } of ops) {
      const { formato, dia } = clasificarFecha(data.fecha);
      let g = null;
      if (!dia) g = 'no interpretable';
      else if (dia < DESDE) g = `anterior a ${DESDE}`;
      else if (dia > hoy) g = `posterior a hoy (${hoy})`;
      if (!g) continue;
      const est = data.estado;
      const descartable = !(est && typeof est === 'object' && BLOQUEANTES.some((k) => est[k] === true));
      const liqs = enLiq[String(data.idOperacion)] || [];
      grupos[g].push({ id, idOperacion: data.idOperacion, fecha: data.fecha, formato, dia, estado: etiquetaEstado(est), descartable,
        liqs, facs: enFac[String(data.idOperacion)] || [] });
    }

    const md = [`Hoy: ${hoy}. Rango válido: ${DESDE} a hoy.`, ''];
    const detalle = [];
    const json = { hoy, grupos: {} };
    let noCoinciden = 0;
    for (const [nombre, lista] of Object.entries(grupos)) {
      const porEstado = {}, porAnio = {}, formatos = {};
      const matriz = { 'descartable y no referenciada': 0, 'descartable PERO referenciada': 0, 'no descartable y referenciada': 0, 'no descartable PERO no referenciada': 0 };
      let conFac = 0;
      for (const o of lista) {
        contar(porEstado, `${o.estado} — ${o.descartable ? 'descartable' : 'no descartable'}`);
        if (o.dia) contar(porAnio, o.dia.slice(0, 4)); else contar(formatos, o.formato);
        const ref = o.liqs.length > 0;
        contar(matriz, o.descartable ? (ref ? 'descartable PERO referenciada' : 'descartable y no referenciada') : (ref ? 'no descartable y referenciada' : 'no descartable PERO no referenciada'));
        if (o.facs.length) conFac++;
      }
      const mal = matriz['descartable PERO referenciada'] + matriz['no descartable PERO no referenciada'];
      noCoinciden += mal;
      md.push(`### Fecha ${nombre}: **${miles(lista.length)}** operaciones`, '');
      if (!lista.length) { md.push('- Ninguna.', ''); continue; }
      md.push(Object.keys(porAnio).length ? `Por año: ${Object.entries(porAnio).sort().map(([a, n]) => `${a} ${miles(n)}`).join(', ')}.` : `Formato: ${Object.entries(formatos).map(([f, n]) => `${f} ${miles(n)}`).join(', ')}.`, '',
        ...tabla(['Estado (claves en true)', 'Operaciones'], Object.entries(porEstado).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
        `Descartables: **${miles(lista.filter((o) => o.descartable).length)}** de ${miles(lista.length)}.`, '',
        ...tabla(['Descartable × en `operaciones[]` de resumenLiq/proforma', 'Operaciones'], Object.entries(matriz).map(([k, n]) => [k, miles(n)]), ['---', '---:']), '',
        mal === 0 ? '**Las dos verificaciones coinciden.**' : `**No coinciden en ${miles(mal)} operaciones** (hallazgo; ver detalle).`,
        `Extra: en \`operaciones[]\` de alguna \`factura*\`: ${miles(conFac)}.`, '');
      detalle.push(`### Fecha ${nombre} (${miles(lista.length)})`, '',
        ...tabla(['idOperacion', 'fecha cruda', 'Estado', 'Descartable', 'Liquidaciones que la listan', 'factura* que la listan', 'Doc'],
          lista.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).map((o) => [o.idOperacion, JSON.stringify(o.fecha), o.estado, o.descartable ? 'sí' : 'no', o.liqs.join(', ') || '—', o.facs.join(', ') || '—', o.id])), '');
      json.grupos[nombre] = { operaciones: lista.length, porAnio, formatos, porEstado, matriz, enFactura: conFac };
    }
    md.push(noCoinciden === 0 ? '**En los tres grupos, "descartable" coincide exactamente con "no referenciada por ninguna liquidación".**'
      : `**Hallazgo: ${miles(noCoinciden)} operaciones donde "descartable" y "referenciada" no coinciden.**`);
    json.noCoinciden = noCoinciden;
    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
