'use strict';

/**
 * M2-8 — Numeradores.
 *
 * Los documentos de `numeradores` (id y `ultimoNumero`) contra el máximo de los ids
 * secuenciales de cada colección. Un numerador se asocia a una colección si su id contiene
 * el nombre de la entidad; la asociación se muestra para que una persona la confirme.
 */

const { DATOS, miles, tabla } = require('../lib/util');

const MAXIMOS = [
  { coleccion: 'operaciones', campo: 'idOperacion', palabra: 'operacion' },
  { coleccion: 'choferes', campo: 'idChofer', palabra: 'chofer' },
  { coleccion: 'clientes', campo: 'idCliente', palabra: 'cliente' },
  { coleccion: 'proveedores', campo: 'idProveedor', palabra: 'proveedor' },
  { coleccion: 'legajos', campo: 'idLegajo', palabra: 'legajo' },
];

module.exports = {
  id: 'm2-8-numeradores',
  titulo: 'M2-8 — Numeradores',

  async medir({ lectura }) {
    const numeradores = (await lectura.coleccionCompleta(DATOS + 'numeradores'))
      .map((d) => ({ id: d.id, ultimoNumero: d.data.ultimoNumero }));

    const maximos = [];
    for (const m of MAXIMOS) {
      const docs = await lectura.coleccionCompleta(DATOS + m.coleccion);
      const nums = docs.map((d) => d.data[m.campo]).filter((v) => typeof v === 'number' && Number.isFinite(v));
      const max = nums.length ? nums.reduce((a, b) => (b > a ? b : a), -Infinity) : null;
      const numerador = numeradores.find((n) => n.id.toLowerCase().includes(m.palabra));
      maximos.push({
        ...m, documentos: docs.length, noNumericos: docs.length - nums.length, max,
        numerador: numerador ? numerador.id : null,
        ultimoNumero: numerador ? numerador.ultimoNumero : null,
        atrasado: numerador && typeof numerador.ultimoNumero === 'number' && max !== null ? numerador.ultimoNumero < max : null,
      });
    }

    const md = [
      'Numeradores:',
      '',
      ...tabla(['id del documento', 'ultimoNumero'], numeradores.map((n) => [n.id, n.ultimoNumero]), ['---', '---:']),
      '',
      'Máximos contra numerador (asociado por nombre; confirmar a ojo):',
      '',
      ...tabla(
        ['Colección', 'Campo', 'Docs', 'No numéricos', 'Máximo', 'Numerador', 'ultimoNumero', '¿Atrasado?'],
        maximos.map((m) => [
          m.coleccion, m.campo, miles(m.documentos), m.noNumericos, m.max ?? '—',
          m.numerador ?? '— (ninguno asociado)', m.ultimoNumero ?? '—',
          m.atrasado === null ? '—' : m.atrasado ? '**sí**' : 'no',
        ]),
        ['---', '---', '---:', '---:', '---:', '---', '---:', '---'],
      ),
    ];
    const sinColeccion = numeradores.filter((n) => !maximos.some((m) => m.numerador === n.id));
    if (sinColeccion.length) {
      md.push('', `Numeradores sin colección asociada en esta medición: ${sinColeccion.map((n) => `\`${n.id}\``).join(', ')}.`);
    }

    return {
      resumenMd: md,
      detalleMd: [],
      resumenJson: { numeradores, maximos },
    };
  },
};
