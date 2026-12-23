'use strict';

/**
 * Criterios sobre operaciones del modelo viejo, compartidos entre mediciones.
 *
 * - `descartadaPorFecha`: el criterio de descarte del paso 4.8 del runbook y de M3-5 (37
 *   operaciones en la copia del 2026-12-21): `fecha` no interpretable, anterior a
 *   2025-01-01 o posterior a hoy (Argentina, el día de la corrida).
 * - `ladosLiquidados`, `esViva`, `esAbierta`: la traducción de estado de 4.8, la misma que
 *   usa M7. Viva = no descartada y no liquidada de los dos lados.
 *
 * M3-5 y M7 tienen su propia copia en línea de estas reglas, anterior a este módulo. Es la
 * misma regla; si cambia, cambia en los tres lugares.
 */

const { clasificarFecha } = require('./fechas');

const DESDE_OPERACIONES = '2025-01-01';

/** @param {unknown} fecha  @param {string} hoy 'YYYY-MM-DD' */
function descartadaPorFecha(fecha, hoy) {
  const { dia } = clasificarFecha(fecha);
  return !dia || dia < DESDE_OPERACIONES || dia > hoy;
}

/** @returns {{ cliente: boolean, chofer: boolean }} */
function ladosLiquidados(estado) {
  const e = estado && typeof estado === 'object' ? estado : {};
  return {
    cliente: e.facCliente === true || e.facturada === true,
    chofer: e.facChofer === true || e.facturada === true,
  };
}

/** No descartada por fecha y no liquidada de los dos lados (M7). */
function esViva(data, hoy) {
  if (descartadaPorFecha(data.fecha, hoy)) return false;
  const l = ladosLiquidados(data.estado);
  return !(l.cliente && l.chofer);
}

/** Abierta según 4.8 (M7): sin cerrar, sin liquidar de ningún lado y sin proforma. */
function esAbierta(estado) {
  const e = estado && typeof estado === 'object' ? estado : {};
  const l = ladosLiquidados(e);
  return e.cerrada !== true && !l.cliente && !l.chofer && e.proformaCh !== true && e.proformaCl !== true;
}

module.exports = { DESDE_OPERACIONES, descartadaPorFecha, ladosLiquidados, esViva, esAbierta };
