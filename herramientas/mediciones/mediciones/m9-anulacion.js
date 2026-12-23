'use strict';

/**
 * M9 — Los campos de anulación de las liquidaciones viejas (R11).
 *
 * Las anuladas de A15 entran como `'revertido'` con su `reversion` armada desde datos reales:
 * `motivo` ← `anuladoMotivo`, `usuario` ← `anuladoPor`, `fecha` ← `fechaAnulacion`. El modelo
 * nuevo lee `reversion.fecha` como instante (el modal la formatea con hora, el historial del
 * comprobante le corta los 10 primeros caracteres). Esto mide qué forma tienen los tres campos.
 *
 * Al resumen: conteos, tipo, formato de la fecha y su forma (dígitos → 9: no lleva ningún
 * valor), si `anuladoPor` tiene forma de email (sí / no) y el largo del motivo. Al detalle: los
 * valores crudos.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { clasificarFecha } = require('../lib/fechas');

const COLECCIONES = ['resumenLiq', 'proforma'];
const CAMPOS = ['fechaAnulacion', 'anuladoPor', 'anuladoMotivo'];

const tipoDe = (v) => (v === null ? 'null' : v === undefined ? 'ausente' : typeof v === 'object' && typeof v.toMillis === 'function' ? 'Timestamp' : typeof v);
const formaFecha = (v) => (typeof v === 'string' ? v.replace(/\d/g, '9') : tipoDe(v));
const pareceEmail = (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);

module.exports = {
  id: 'm9-anulacion',
  titulo: 'M9 — Campos de anulación de las liquidaciones viejas',

  async medir({ lectura }) {
    const filas = [];
    const detalle = [];
    const resumenJson = {};
    for (const col of COLECCIONES) {
      const docs = await lectura.coleccionCompleta(DATOS + col);
      const porEstado = {};
      const conAlguno = [];
      for (const { id, data } of docs) {
        contar(porEstado, String(data.estado));
        if (data.estado === 'anulado' || CAMPOS.some((c) => data[c] !== undefined)) conAlguno.push({ id, data });
      }
      const tipos = {}, formatos = {}, formas = {}, email = {}, largos = [];
      for (const { id, data } of conAlguno) {
        for (const c of CAMPOS) contar(tipos, `${c}: ${tipoDe(data[c])}`);
        const f = data.fechaAnulacion;
        contar(formatos, f === undefined ? 'ausente' : clasificarFecha(f).formato);
        contar(formas, formaFecha(f));
        contar(email, data.anuladoPor === undefined ? 'ausente' : pareceEmail(data.anuladoPor) ? 'sí' : 'no');
        if (typeof data.anuladoMotivo === 'string') largos.push(data.anuladoMotivo.length);
        detalle.push(`| ${col} | ${id} | ${data.numeroInterno ?? ''} | ${data.estado} | ${String(f instanceof Object && f.toDate ? f.toDate().toISOString() : f)} | ${data.anuladoPor ?? ''} | ${String(data.anuladoMotivo ?? '').replace(/\|/g, '/')} |`);
      }
      filas.push([col, miles(docs.length), miles(porEstado.anulado ?? 0), miles(conAlguno.length)]);
      resumenJson[col] = { documentos: docs.length, porEstado, conCamposDeAnulacion: conAlguno.length, tipos, formatos, formas, anuladoPorEmail: email, largosMotivo: largos };
    }

    let resumenMd = tabla(['Colección', 'Documentos', 'Estado anulado', 'Con algún campo de anulación'], filas).join('\n') + '\n';
    for (const col of COLECCIONES) {
      const r = resumenJson[col];
      if (!r.conCamposDeAnulacion) continue;
      resumenMd += `\n**${col}**\n\n`;
      resumenMd += tabla(['Campo: tipo', 'Documentos'], Object.entries(r.tipos)).join('\n') + '\n\n';
      resumenMd += tabla(['Formato de `fechaAnulacion`', 'Documentos'], Object.entries(r.formatos)).join('\n') + '\n\n';
      resumenMd += tabla(['Forma de `fechaAnulacion` (dígitos → 9)', 'Documentos'], Object.entries(r.formas)).join('\n') + '\n\n';
      resumenMd += tabla(['`anuladoPor` con forma de email', 'Documentos'], Object.entries(r.anuladoPorEmail)).join('\n') + '\n\n';
      resumenMd += `Largo de \`anuladoMotivo\`: ${r.largosMotivo.join(', ') || '—'}.\n`;
    }
    const detalleMd = '| Colección | id | numeroInterno | estado | fechaAnulacion | anuladoPor | anuladoMotivo |\n|---|---|---|---|---|---|---|\n' + detalle.join('\n') + '\n';
    return { resumenMd: resumenMd.split('\n'), detalleMd: detalleMd.split('\n'), resumenJson };
  },
};
