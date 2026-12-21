'use strict';

/**
 * M3-3 — Barrido de descuentos.
 *
 * Todas las entradas de `descuentos[]` de `resumenLiq` y `proforma`. Las entradas no tienen
 * fecha propia (el bloque 1 las relevó con `concepto` y `valor`): el rango de fechas de un
 * concepto es el de la `fecha` de las liquidaciones donde aparece.
 *
 * Concepto normalizado: sin espacios de borde y en minúsculas.
 *
 * Privacidad: un concepto con 3 apariciones o más (en total) va al resumen con su texto,
 * salvo que parezca traer un nombre. "Parece traer un nombre" = alguna de sus palabras de 4
 * letras o más coincide con una palabra de un nombre, apellido o razón social de choferes,
 * clientes (y sus contactos), proveedores, vendedores o usuarios. La heurística retiene de
 * más a propósito; los retenidos van al detalle y el resumen dice cuántos son.
 */

const { DATOS, miles, contar, tabla } = require('../lib/util');
const { distintoDeCero, importe } = require('../lib/contenido');
const { clasificarFecha } = require('../lib/fechas');

const COLECCIONES = ['resumenLiq', 'proforma'];
const UMBRAL_PATRON = 3;
const CLAVES_NOMBRE = /^(nombre|apellido|razonSocial|name|displayName)$/;
// Palabras genéricas de razones sociales que no identifican a nadie.
const GENERICAS = ['logistica', 'logisticas', 'transporte', 'transportes', 'servicios', 'servicio', 'distribuidora', 'argentina',
  'comercial', 'group', 'grupo', 'express', 'cargas', 'industrial', 'industrias', 'sociedad', 'anonima', 'empresa'];

const sinAcentos = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const palabras = (s) => sinAcentos(String(s).toLowerCase()).split(/[^a-zñ]+/).filter((p) => p.length >= 4);
const normConcepto = (c) => String(c).trim().toLowerCase();

function juntarNombres(v, destino, nivel = 0) {
  if (!v || typeof v !== 'object' || nivel > 3) return;
  const entradas = Array.isArray(v) ? v.map((x) => [null, x]) : Object.entries(v);
  for (const [k, x] of entradas) {
    if (typeof x === 'string' && k && CLAVES_NOMBRE.test(k)) for (const p of palabras(x)) destino[p] = true;
    else if (x && typeof x === 'object') juntarNombres(x, destino, nivel + 1);
  }
}

module.exports = {
  id: 'm3-3-descuentos',
  titulo: 'M3-3 — Barrido de descuentos',

  async medir({ lectura }) {
    // Vocabulario de nombres (no sale de la memoria)
    const nombres = Object.create(null);
    for (const ruta of [DATOS + 'choferes', DATOS + 'clientes', DATOS + 'proveedores', DATOS + 'vendedores', 'users']) {
      for (const { data } of await lectura.coleccionCompleta(ruta)) juntarNombres(data, nombres);
    }
    for (const g of GENERICAS) delete nombres[g];
    const pareceNombre = (c) => palabras(c).some((p) => nombres[p]);

    const renglones = [];
    const md = [];
    const json = { porColeccion: {} };
    for (const col of COLECCIONES) {
      const docs = await lectura.coleccionCompleta(DATOS + col);
      let liqsCon = 0, sinArray = 0, n = 0, nValor = 0;
      const claves = {}, tiposConcepto = {}, signo = {};
      for (const { id, data } of docs) {
        if (!Array.isArray(data.descuentos)) { sinArray++; continue; }
        if (data.descuentos.length) liqsCon++;
        const dia = clasificarFecha(data.fecha).dia;
        for (const d of data.descuentos) {
          n++;
          if (d && typeof d === 'object') for (const k of Object.keys(d)) contar(claves, k);
          const concepto = d && d.concepto;
          contar(tiposConcepto, concepto === null ? 'null' : typeof concepto);
          const valor = d ? d.valor : undefined;
          contar(signo, typeof valor !== 'number' ? `no number (${valor === null ? 'null' : typeof valor})` : valor > 0 ? 'positivo' : valor < 0 ? 'negativo' : '0');
          if (distintoDeCero(valor)) nValor++;
          renglones.push({ col, idDoc: id, tipo: String(data.tipo), dia, crudo: concepto, concepto: typeof concepto === 'string' ? normConcepto(concepto) : `(${concepto === null ? 'null' : typeof concepto})`, valor: typeof valor === 'number' ? valor : 0 });
        }
      }
      json.porColeccion[col] = { documentos: docs.length, liquidacionesConDescuentos: liqsCon, sinArray, renglones: n, renglonesValorDistintoDeCero: nValor, claves, tiposConcepto, signo };
      md.push(`- \`${col}\`: **${miles(n)}** renglones en **${miles(liqsCon)}** de ${miles(docs.length)} liquidaciones; con \`valor\` ≠ 0: **${miles(nValor)}**. ` +
        `Claves de las entradas: ${Object.entries(claves).map(([k, c]) => `${k} ${miles(c)}`).join(', ') || '—'}. ` +
        `Signo de \`valor\`: ${Object.entries(signo).map(([k, c]) => `${k} ${miles(c)}`).join(', ') || '—'}.` +
        (sinArray ? ` Sin \`descuentos\` array: ${miles(sinArray)}.` : ''));
    }
    md.push('');

    // Agrupado por concepto normalizado
    const agrupar = (lista) => {
      const g = Object.create(null);
      for (const r of lista) {
        const x = (g[r.concepto] ||= { n: 0, suma: 0, desde: null, hasta: null, liqs: [], formas: {} });
        x.n++; x.suma += r.valor;
        if (r.dia) { if (!x.desde || r.dia < x.desde) x.desde = r.dia; if (!x.hasta || r.dia > x.hasta) x.hasta = r.dia; }
        const clave = `${r.col}/${r.idDoc}`;
        if (x.liqs.indexOf(clave) < 0) x.liqs.push(clave);
        contar(x.formas, String(r.crudo));
      }
      return g;
    };
    const global = agrupar(renglones);
    const visible = (c) => global[c].n >= UMBRAL_PATRON && !pareceNombre(c);
    const motivoOculto = (c) => (global[c].n < UMBRAL_PATRON ? 'raro' : 'nombre');

    const seccion = (titulo, g) => {
      const conceptos = Object.keys(g).sort((a, b) => g[b].n - g[a].n || (a < b ? -1 : 1));
      const vis = conceptos.filter(visible);
      const raros = conceptos.filter((c) => !visible(c) && motivoOculto(c) === 'raro');
      const ret = conceptos.filter((c) => !visible(c) && motivoOculto(c) === 'nombre');
      const tot = (cs) => [cs.reduce((s, c) => s + g[c].n, 0), cs.reduce((s, c) => s + g[c].suma, 0)];
      const [nr, sr] = tot(raros), [nn, sn] = tot(ret);
      return [`#### ${titulo}`, '',
        ...(vis.length ? tabla(['Concepto (normalizado)', 'Veces', 'Liquidaciones', 'Σ valor', 'Desde', 'Hasta'],
          vis.map((c) => [c, miles(g[c].n), miles(g[c].liqs.length), importe(g[c].suma), g[c].desde, g[c].hasta]),
          ['---', '---:', '---:', '---:', '---', '---']) : ['- Ningún concepto visible.']), '',
        `- Conceptos de 1 o 2 apariciones (en total): **${miles(raros.length)}** conceptos, ${miles(nr)} renglones, Σ ${importe(sr)} — texto sólo en el detalle.`,
        `- Conceptos de 3 o más retenidos por posible nombre: **${miles(ret.length)}** conceptos, ${miles(nn)} renglones, Σ ${importe(sn)} — texto sólo en el detalle.`, ''];
    };

    const tipos = renglones.map((r) => r.tipo).filter((t, i, a) => a.indexOf(t) === i).sort();
    md.push(`Conceptos distintos (normalizados): **${miles(Object.keys(global).length)}**. Umbral de patrón: ${UMBRAL_PATRON} apariciones en total. El rango de fechas es el de la \`fecha\` de las liquidaciones.`, '',
      ...seccion('Todos los tipos', global));
    for (const t of tipos) md.push(...seccion(`\`tipo\` = ${t}`, agrupar(renglones.filter((r) => r.tipo === t))));

    const ocultos = Object.keys(global).filter((c) => !visible(c)).sort((a, b) => global[b].n - global[a].n);
    const detalle = [`### Conceptos que no van al resumen (${miles(ocultos.length)})`, '',
      ...tabla(['Concepto (normalizado)', 'Motivo', 'Veces', 'Σ valor', 'Desde', 'Hasta', 'Formas originales'],
        ocultos.map((c) => [c, motivoOculto(c), global[c].n, importe(global[c].suma), global[c].desde, global[c].hasta,
          Object.entries(global[c].formas).map(([f, k]) => `${JSON.stringify(f)}×${k}`).join(', ')]))];

    json.conceptosDistintos = Object.keys(global).length;
    json.visibles = Object.keys(global).filter(visible).map((c) => ({ concepto: c, veces: global[c].n, suma: global[c].suma, desde: global[c].desde, hasta: global[c].hasta }));
    json.ocultos = { raros: ocultos.filter((c) => motivoOculto(c) === 'raro').length, nombre: ocultos.filter((c) => motivoOculto(c) === 'nombre').length };

    return { resumenMd: md, detalleMd: detalle, resumenJson: json };
  },
};
