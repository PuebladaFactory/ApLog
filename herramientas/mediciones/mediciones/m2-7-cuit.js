'use strict';

/**
 * M2-7 — CUIT.
 *
 * En choferes, clientes, proveedores y vendedores. La ruta del campo se tomó de la forma
 * relevada en el bloque 1: `cuit` en las tres primeras, `datosPersonales.cuit` en
 * vendedores. El tipo se informa tal como aparece, sin asumirlo.
 *
 * El valor se pasa a texto y se le sacan los caracteres que no son dígitos (como
 * `cuitDeTexto` de la app); el dígito verificador es el mismo cálculo que `cuitValido`
 * (`shared/utils/datos-empresa.util.ts`). "Vacío": ausente, null, 0 o texto sin dígitos.
 */

const { DATOS, miles, contar, tabla, agrupar, obtener } = require('../lib/util');
const { tipoDe } = require('../lib/forma');

const COLECCIONES = [
  { coleccion: 'choferes', campo: 'cuit', id: 'idChofer' },
  { coleccion: 'clientes', campo: 'cuit', id: 'idCliente' },
  { coleccion: 'proveedores', campo: 'cuit', id: 'idProveedor' },
  { coleccion: 'vendedores', campo: 'datosPersonales.cuit', id: 'idVendedor' },
];

function moduloOnceValido(s) {
  if (!/^\d{11}$/.test(s)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(s[i]), 0);
  const resto = 11 - (suma % 11);
  const verificador = resto === 11 ? 0 : resto === 10 ? 9 : resto;
  return verificador === Number(s[10]);
}

module.exports = {
  id: 'm2-7-cuit',
  titulo: 'M2-7 — CUIT',

  async medir({ lectura }) {
    const resultados = [];
    /** cuit -> colecciones donde aparece */
    const enColecciones = Object.create(null);

    for (const c of COLECCIONES) {
      const docs = await lectura.coleccionCompleta(DATOS + c.coleccion);
      const tipos = {};
      const valores = [];
      let vacios = 0;
      let conSeparadores = 0;
      for (const { id, data } of docs) {
        const v = obtener(data, c.campo);
        contar(tipos, v === undefined ? 'ausente' : tipoDe(v));
        const texto = v === undefined || v === null ? '' : String(v);
        const digitos = texto.replace(/\D/g, '');
        if (digitos === '' || /^0+$/.test(digitos)) { vacios++; continue; }
        if (digitos !== texto) conSeparadores++;
        valores.push({ id, idEntidad: data[c.id], texto, digitos, valido: moduloOnceValido(digitos) });
      }
      const grupos = agrupar(valores, (x) => x.digitos);
      const repetidos = Object.entries(grupos).filter(([, g]) => g.length > 1);
      for (const k of Object.keys(grupos)) {
        if (!enColecciones[k]) enColecciones[k] = [];
        if (!enColecciones[k].includes(c.coleccion)) enColecciones[k].push(c.coleccion);
      }
      resultados.push({
        ...c, documentos: docs.length, tipos, vacios, conSeparadores,
        distintos: Object.keys(grupos).length, repetidos,
        noOnceDigitos: valores.filter((x) => x.digitos.length !== 11),
        invalidos: valores.filter((x) => !x.valido),
      });
    }

    const entreColecciones = Object.entries(enColecciones).filter(([, cs]) => cs.length > 1);
    const combinaciones = {};
    for (const [, cs] of entreColecciones) contar(combinaciones, cs.join(' + '));

    const md = [
      'En `vendedores` el CUIT está en `datosPersonales.cuit`, no en `cuit` (forma del bloque 1).',
      '',
      ...tabla(
        ['Colección', 'Campo', 'Docs', 'Tipos', 'Vacíos o 0', 'Distintos', 'Repetidos (valores / docs)', 'Sin 11 dígitos', 'Fallan módulo 11', 'Con separadores'],
        resultados.map((r) => [
          r.coleccion, r.campo, r.documentos,
          Object.entries(r.tipos).map(([t, n]) => `${t} (${n})`).join(', '),
          r.vacios, r.distintos,
          `${r.repetidos.length} / ${r.repetidos.reduce((s, [, g]) => s + g.length, 0)}`,
          r.noOnceDigitos.length, r.invalidos.length, r.conSeparadores,
        ]),
        ['---', '---', '---:', '---', '---:', '---:', '---:', '---:', '---:', '---:'],
      ),
      '',
      `"Fallan módulo 11" incluye a los que no tienen 11 dígitos. CUIT presentes en más de una colección: **${miles(entreColecciones.length)}**` +
        (entreColecciones.length ? ` (${Object.entries(combinaciones).map(([k, n]) => `${k}: ${n}`).join('; ')})` : '') + '.',
    ];

    const detalle = [];
    for (const r of resultados) {
      detalle.push(`### ${r.coleccion}`, '');
      detalle.push('Repetidos:', '', ...(r.repetidos.length
        ? tabla(['CUIT', 'Entidades (id / doc)'], r.repetidos.map(([k, g]) => [k, g.map((x) => `${x.idEntidad} / ${x.id}`).join('; ')]))
        : ['- Ninguno.']), '');
      detalle.push('Fallan módulo 11:', '', ...(r.invalidos.length
        ? tabla(['Valor', 'Dígitos', 'id', 'Doc'], r.invalidos.map((x) => [x.texto, x.digitos, x.idEntidad, x.id]))
        : ['- Ninguno.']), '');
    }
    if (entreColecciones.length) {
      detalle.push('### En más de una colección', '', ...tabla(['CUIT', 'Colecciones'], entreColecciones.map(([k, cs]) => [k, cs.join(', ')])));
    }

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        colecciones: resultados.map((r) => ({
          coleccion: r.coleccion, campo: r.campo, documentos: r.documentos, tipos: r.tipos, vacios: r.vacios,
          distintos: r.distintos, valoresRepetidos: r.repetidos.length,
          documentosConRepetido: r.repetidos.reduce((s, [, g]) => s + g.length, 0),
          sinOnceDigitos: r.noOnceDigitos.length, fallanModulo11: r.invalidos.length, conSeparadores: r.conSeparadores,
        })),
        enMasDeUnaColeccion: entreColecciones.length,
        combinaciones,
      },
    };
  },
};
