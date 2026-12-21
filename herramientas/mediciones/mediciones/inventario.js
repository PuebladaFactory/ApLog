'use strict';

/**
 * A1 — Inventario de colecciones.
 *
 * Lista las colecciones reales (no las supuestas), las cuenta con agregación (sin traer
 * documentos) y busca subcolecciones en el primer documento de cada una.
 *
 * Deja en `datos` la lista de colecciones medidas, que usan las mediciones siguientes.
 */

const { enParalelo, celda, miles } = require('../lib/util');

const TOTAL_ESPERADO = 96697;
const RAIZ_ESPERADA = ['Vantruck', 'users'];
const DOC_DATOS = 'datos';
const DATOS_ESPERADAS = [
  'choferes', 'clientes', 'copiaFacturaOpChofer', 'copiaFacturaOpCliente',
  'copiaFacturaOpProveedor', 'facOpLiqChofer', 'facOpLiqCliente', 'facOpLiqProveedor',
  'facturaChofer', 'facturaCliente', 'facturaOpChofer', 'facturaOpCliente',
  'facturaOpProveedor', 'facturaProveedor', 'historialTarifasEspChofer',
  'historialTarifasEspCliente', 'historialTarifasEspProveedor', 'historialTarifasGralChofer',
  'historialTarifasGralCliente', 'historialTarifasGralProveedor', 'historialTarifasPersCliente',
  'infOpLiqChoferes', 'infOpLiqClientes', 'infOpLiqProveedores', 'informesOpChoferes',
  'informesOpClientes', 'informesOpProveedores', 'informesVenta', 'legajos', 'logs',
  'noOperativo', 'numeradores', 'operaciones', 'papelera', 'proforma', 'proveedores',
  'resumenFinanzas', 'resumenLiq', 'resumenLiqChoferes', 'resumenLiqClientes',
  'resumenLiqProveedores', 'resumenOpMensual', 'resumenVenta', 'tableroDiario',
  'tarifasEspChofer', 'tarifasEspCliente', 'tarifasEspProveedor', 'tarifasEventuales',
  'tarifasGralChofer', 'tarifasGralCliente', 'tarifasGralProveedor', 'tarifasPersCliente',
  'vendedores',
];
const CONCURRENCIA = 8;

/**
 * @typedef {Object} ColeccionMedida
 * @property {string} ruta     ruta completa (`Vantruck/datos/choferes`)
 * @property {string} nombre
 * @property {'raiz'|'datos'|'otroDocVantruck'} ambito
 * @property {boolean} esperada
 * @property {number} conteo
 * @property {string[]} subcolecciones  las del primer documento
 */

module.exports = {
  id: 'inventario',
  titulo: 'A1 — Inventario de colecciones',

  async medir({ lectura }) {
    const hallazgos = [];

    // Raíz
    const raiz = (await lectura.coleccionesRaiz()).sort();
    /** @type {ColeccionMedida[]} */
    const colecciones = raiz.map((nombre) => ({
      ruta: nombre, nombre, ambito: 'raiz', esperada: RAIZ_ESPERADA.includes(nombre),
      conteo: 0, subcolecciones: [],
    }));
    for (const c of colecciones) {
      if (!c.esperada) hallazgos.push(`Colección en la raíz no esperada: \`${c.ruta}\``);
    }
    for (const nombre of RAIZ_ESPERADA) {
      if (!raiz.includes(nombre)) hallazgos.push(`Falta en la raíz la colección esperada \`${nombre}\``);
    }

    // Documentos bajo Vantruck (incluye los "fantasma", como `datos`) y sus subcolecciones
    const docsVantruck = raiz.includes('Vantruck') ? (await lectura.idsDeDocumentos('Vantruck')).sort() : [];
    for (const idDoc of docsVantruck) {
      if (idDoc !== DOC_DATOS) hallazgos.push(`Documento no esperado bajo \`Vantruck\`: un documento distinto de \`datos\` (ver detalle)`);
      const subs = (await lectura.subcolecciones(`Vantruck/${idDoc}`)).sort();
      for (const nombre of subs) {
        const esDatos = idDoc === DOC_DATOS;
        const esperada = esDatos && DATOS_ESPERADAS.includes(nombre);
        colecciones.push({
          ruta: `Vantruck/${idDoc}/${nombre}`, nombre,
          ambito: esDatos ? 'datos' : 'otroDocVantruck', esperada, conteo: 0, subcolecciones: [],
        });
        if (esDatos && !esperada) hallazgos.push(`Colección de negocio no esperada: \`Vantruck/datos/${nombre}\``);
      }
    }
    const nombresDatos = colecciones.filter((c) => c.ambito === 'datos').map((c) => c.nombre);
    const faltantes = DATOS_ESPERADAS.filter((n) => !nombresDatos.includes(n));
    for (const n of faltantes) hallazgos.push(`Falta la colección esperada \`Vantruck/datos/${n}\``);

    // Conteos (agregación) y sondeo de subcolecciones en el primer documento
    await enParalelo(colecciones, CONCURRENCIA, async (c) => {
      c.conteo = await lectura.contar(c.ruta);
      const primero = c.conteo > 0 ? await lectura.primerDocumento(c.ruta) : null;
      if (primero !== null) c.subcolecciones = (await lectura.subcolecciones(`${c.ruta}/${primero}`)).sort();
    });

    // `Vantruck` aparece como colección de la raíz: sus subcolecciones son las de sus
    // documentos (ya listadas arriba), no un hallazgo.
    const conSubcolecciones = colecciones.filter((c) => c.ruta !== 'Vantruck' && c.subcolecciones.length);
    const nombresSub = [];
    for (const c of conSubcolecciones) {
      for (const s of c.subcolecciones) if (!nombresSub.includes(s)) nombresSub.push(s);
      hallazgos.push(`Subcolecciones en \`${c.ruta}\` (primer documento): ${c.subcolecciones.map((s) => `\`${s}\``).join(', ')}`);
    }
    nombresSub.sort();
    /** Conteo por grupo: TODAS las colecciones con ese nombre, a cualquier profundidad. */
    const conteoGrupos = {};
    for (const n of nombresSub) conteoGrupos[n] = await lectura.contarGrupo(n);

    const totalDocumentos = colecciones.reduce((s, c) => s + c.conteo, 0);
    const vacias = colecciones.filter((c) => c.conteo === 0);

    // ---- Resumen
    const md = [
      `- Colecciones en la raíz: ${raiz.length} (${raiz.map((n) => `\`${n}\``).join(', ')})`,
      `- Colecciones bajo \`Vantruck/datos\`: ${nombresDatos.length} (esperadas: ${DATOS_ESPERADAS.length})`,
      `- Documentos bajo \`Vantruck\`: ${docsVantruck.length}`,
      `- Total de documentos contados: ${miles(totalDocumentos)} (esperado ${miles(TOTAL_ESPERADO)}: ` +
        `${totalDocumentos === TOTAL_ESPERADO ? 'coincide' : `**no coincide**, diferencia ${miles(totalDocumentos - TOTAL_ESPERADO)}`})`,
      `- Colecciones vacías: ${vacias.length}`,
      '',
      '### Hallazgos',
      '',
      ...(hallazgos.length ? hallazgos.map((h) => `- ${h}`) : ['- Ninguno.']),
      '',
    ];
    if (nombresSub.length) {
      md.push(
        '### Subcolecciones detectadas',
        '',
        'Conteo por grupo de colección (`collectionGroup`): incluye toda colección con ese nombre, ' +
          'en cualquier documento y profundidad. **No está sumado al total de arriba.** ' +
          'El sondeo mira sólo el primer documento de cada colección: puede haber más.',
        '',
        '| Subcolección | Documentos (grupo) |',
        '|---|---:|',
        ...nombresSub.map((n) => `| ${celda(n)} | ${miles(conteoGrupos[n])} |`),
        '',
      );
    }
    md.push(
      '### Conteo por colección',
      '',
      '| Colección | Documentos | Esperada | Subcolecciones (1.er doc) |',
      '|---|---:|:---:|---|',
      ...colecciones.map((c) =>
        `| ${celda(c.ruta)} | ${miles(c.conteo)} | ${c.esperada ? 'sí' : '**no**'} | ` +
          `${c.subcolecciones.length ? celda(c.subcolecciones.join(', ')) : '—'} |`),
    );

    // ---- Detalle (ids de documentos bajo Vantruck, que podrían ser datos)
    const detalle = [];
    const otrosDocs = docsVantruck.filter((d) => d !== DOC_DATOS);
    if (otrosDocs.length) {
      detalle.push('Documentos bajo `Vantruck` distintos de `datos`:', '', ...otrosDocs.map((d) => `- \`${d}\``));
    }

    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: {
        totalDocumentos,
        totalEsperado: TOTAL_ESPERADO,
        coincide: totalDocumentos === TOTAL_ESPERADO,
        coleccionesRaiz: raiz,
        documentosBajoVantruck: docsVantruck.length,
        faltantes,
        hallazgos,
        colecciones: colecciones.map((c) => ({
          ruta: c.ruta, ambito: c.ambito, esperada: c.esperada, conteo: c.conteo,
          subcolecciones: c.subcolecciones,
        })),
        subcoleccionesPorGrupo: conteoGrupos,
      },
      datos: { colecciones, totalDocumentos, totalEsperado: TOTAL_ESPERADO },
    };
  },
};
