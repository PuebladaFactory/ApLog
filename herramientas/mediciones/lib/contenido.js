'use strict';

/**
 * Presencia ≠ valor (regla del bloque M3).
 *
 * - ausente: el campo no está en el documento;
 * - vacío: está y es "", 0, null, array vacío, o un map cuyos valores son todos vacíos
 *   (recursivo: un map con números en 0 y textos vacíos es vacío; un map sin claves también);
 * - con valor: cualquier otra cosa. Un `false` cuenta como valor.
 */

const { obtener } = require('./util');
const { clasificarFecha } = require('./fechas');

const AUSENTE = 'ausente';
const VACIO = 'vacío';
const CON_VALOR = 'con valor';
const ESTADOS = [AUSENTE, VACIO, CON_VALOR];

function esVacio(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (typeof v === 'number') return v === 0;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) return Object.values(v).every(esVacio);
  }
  return false;
}

/** Estado de un campo (ruta con puntos) en `data`. */
function estadoCampo(data, ruta) {
  const partes = ruta.split('.');
  const padre = partes.length > 1 ? obtener(data, partes.slice(0, -1).join('.')) : data;
  const ultima = partes[partes.length - 1];
  if (padre === null || typeof padre !== 'object' || !Object.prototype.hasOwnProperty.call(padre, ultima)) return AUSENTE;
  return esVacio(padre[ultima]) ? VACIO : CON_VALOR;
}

/** 'YYYY-MM' de una fecha del modelo viejo, o 'sin fecha válida'. */
function anioMes(v) {
  const { dia } = clasificarFecha(v);
  return dia ? dia.slice(0, 7) : 'sin fecha válida';
}

/** Forma de un texto: letras -> A, dígitos -> 9, resto tal cual; corridas iguales colapsadas a "A+"/"9+" si `colapsar`. */
function formaTexto(s, colapsar = false) {
  const f = String(s).replace(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g, 'A').replace(/[0-9]/g, '9');
  return colapsar ? f.replace(/A{2,}/g, 'A+').replace(/9{2,}/g, '9+') : f;
}

/** Número finito distinto de 0. */
const distintoDeCero = (v) => typeof v === 'number' && Number.isFinite(v) && v !== 0;

/** Suma redondeada a centavos, para mostrar. */
const redondear = (n) => Math.round(n * 100) / 100;

/** `n` como importe es-AR con dos decimales. */
const importe = (n) => redondear(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

module.exports = { AUSENTE, VACIO, CON_VALOR, ESTADOS, esVacio, estadoCampo, anioMes, formaTexto, distintoDeCero, redondear, importe };
