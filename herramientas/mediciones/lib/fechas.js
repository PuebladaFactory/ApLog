'use strict';

/**
 * Clasificación de valores de fecha del modelo viejo.
 *
 * Formatos: 'YYYY-MM-DD', 'DD/MM/YYYY', 'D/M/YYYY' (con algún componente de un dígito),
 * 'ISO con hora', 'vacío' (texto vacío o sólo espacios), 'null', 'no es texto: <tipo>' y
 * 'otro'. Un valor con forma reconocida pero fecha inexistente (31/02, mes 13: también
 * el MM/DD que se lee como DD/MM) cae en 'otro'.
 *
 * `dia` es la fecha de negocio 'YYYY-MM-DD' que representa el valor, o null. Un ISO con
 * zona (Z u offset) se lleva al huso de Argentina (UTC-3, sin horario de verano); sin
 * zona se toma la parte de la fecha tal cual.
 */

const { tipoDe } = require('./forma');

const FORMATOS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'D/M/YYYY', 'ISO con hora', 'vacío', 'null', 'otro'];
const OFFSET_AR_MS = -3 * 60 * 60 * 1000;

const p2 = (n) => String(n).padStart(2, '0');
const armarDia = (a, m, d) => `${a}-${p2(m)}-${p2(d)}`;

function diaValido(a, m, d) {
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

function diaArgentinoDe(ms) {
  const f = new Date(ms + OFFSET_AR_MS);
  return armarDia(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate());
}

/**
 * @param {unknown} v
 * @returns {{ formato: string, dia: string|null }}
 */
function clasificarFecha(v) {
  if (v === null) return { formato: 'null', dia: null };
  if (typeof v !== 'string') {
    const tipo = tipoDe(v);
    if (tipo === 'Timestamp') return { formato: 'no es texto: Timestamp', dia: diaArgentinoDe(v.toMillis()) };
    return { formato: `no es texto: ${tipo}`, dia: null };
  }
  const s = v;
  if (s.trim() === '') return { formato: 'vacío', dia: null };

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return diaValido(a, mes, d) ? { formato: 'YYYY-MM-DD', dia: s } : { formato: 'otro', dia: null };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!diaValido(a, mes, d)) return { formato: 'otro', dia: null };
    const estricto = m[1].length === 2 && m[2].length === 2;
    return { formato: estricto ? 'DD/MM/YYYY' : 'D/M/YYYY', dia: armarDia(a, mes, d) };
  }
  m = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (m) {
    const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!diaValido(a, mes, d)) return { formato: 'otro', dia: null };
    if (m[4]) {
      const ms = Date.parse(s);
      return Number.isNaN(ms) ? { formato: 'otro', dia: null } : { formato: 'ISO con hora', dia: diaArgentinoDe(ms) };
    }
    return { formato: 'ISO con hora', dia: armarDia(a, mes, d) };
  }
  return { formato: 'otro', dia: null };
}

module.exports = { clasificarFecha, FORMATOS };

/** Hoy, como fecha de negocio de Argentina. */
function hoyArgentina() {
  return diaArgentinoDe(Date.now());
}

module.exports.hoyArgentina = hoyArgentina;
module.exports.diaArgentinoDe = diaArgentinoDe;
