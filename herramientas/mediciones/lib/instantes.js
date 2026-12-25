'use strict';

/**
 * Instantes a partir de los ids numéricos del modelo viejo, en hora de Argentina (UTC−3 fijo).
 *
 * - `msDe`: el de `idTarifa` (M5). 13 dígitos tal cual; con más, los 13 primeros.
 * - `msDeId`: el de `idOperacion` y los demás ids legados (M6). 13 dígitos, o los 13 primeros
 *   de 14 a 16 (`main` concatena `Date.now()` con un contador de 3 dígitos en la carga múltiple
 *   y la del tablero diario), y sólo si cae entre 2023 y 2027.
 */

const MS_MIN = Date.UTC(2023, 0, 1, 3); // 2023-01-01 00:00 AR
const MS_MAX = Date.UTC(2028, 0, 1, 3); // 2028-01-01 00:00 AR (excluido)

const p2 = (n) => String(n).padStart(2, '0');

function msDe(v) {
  const t = String(v);
  const ms = t.length > 13 ? Number(t.slice(0, 13)) : v;
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}

function msDeId(v) {
  const t = typeof v === 'number' && Number.isInteger(v) ? String(v) : typeof v === 'string' && /^\d+$/.test(v) ? v : null;
  if (!t) return null;
  const n = Number(t.length >= 14 && t.length <= 16 ? t.slice(0, 13) : t);
  return n >= MS_MIN && n < MS_MAX ? n : null;
}

/** 'YYYY-MM-DD HH:MM:SS' en Argentina. */
function instanteAR(ms) {
  const f = new Date(ms - 3 * 3600 * 1000);
  return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())} ${p2(f.getUTCHours())}:${p2(f.getUTCMinutes())}:${p2(f.getUTCSeconds())}`;
}

/** 'YYYY-MM-DD' en Argentina. */
const diaAR = (ms) => instanteAR(ms).slice(0, 10);

module.exports = { MS_MIN, MS_MAX, msDe, msDeId, instanteAR, diaAR };
