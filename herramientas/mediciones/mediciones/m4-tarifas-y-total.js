'use strict';

/**
 * M4 — Ids de tarifas, fórmula del total de las liquidaciones y anticipos.
 *
 * M4-1. Amplía M2-2 con los ids: por cada versión de las 7 vigentes y los 7 historiales,
 *   el id de documento y `idTarifa`, y si `idTarifa` tiene forma de marca de tiempo en
 *   milisegundos (entero entre 2015 y 2030). Si la tiene, el instante en hora de
 *   Argentina. Al resumen: cada colisión de fecha (misma entidad, mismo texto de `fecha`,
 *   historial + vigente sin repetir `idTarifa`, igual que la familia de M2-2) con sus
 *   `idTarifa`, el instante y el orden resultante; la entidad va como ordinal, su id sólo
 *   al detalle. Al detalle: el listado completo de linajes.
 *
 * M4-2. Sobre TODOS los documentos de `resumenLiq` y `proforma`:
 *   subtotales    = totalTarifaBase + totalkmMonto + totalAcompaniante + totalAdExtra
 *                   (dentro de `valores`; el que falte cuenta 0; totalContraParte no entra)
 *   sumaRenglones = Σ descuentos[].valor
 *   y verifica, con tolerancia 0,01, `descuentoTotal` contra ±sumaRenglones y `total`
 *   contra las cuatro combinaciones. Separado en documentos sin renglones y con renglones.
 *   Los que no cierran con ninguna fórmula: `numeroInterno` y la diferencia contra
 *   subtotales + sumaRenglones.
 *
 * M4-3. Sobre todos los renglones de `descuentos[]`: `prestamo`, `neumaticos` y
 *   `combustible` con sus erratas (`combustibe`, `combusible`), sin umbral de frecuencia.
 */

const { DATOS, miles, tabla, agrupar } = require('../lib/util');
const { clasificarFecha } = require('../lib/fechas');
const { importe } = require('../lib/contenido');

const TOL = 0.01;
// Commit 16b648d3 de main (2025-11-18, 20:23 AR): `valores.total -= totalDescuento` pasó a `+=`.
const CORTE_SIGNO = '2025-11-19';
const IDS_ENTIDAD = ['idCliente', 'idChofer', 'idProveedor'];
const FAMILIAS = [
  'GralChofer', 'GralCliente', 'GralProveedor', 'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente',
].map((f) => ({ familia: f, historial: `historialTarifas${f}`, vigente: `tarifas${f}` }));

// Marca de tiempo en ms plausible: 2015-01-01 a 2030-12-31.
const MS_MIN = Date.UTC(2015, 0, 1);
const MS_MAX = Date.UTC(2031, 0, 1);
const esMarcaMs = (v) => typeof v === 'number' && Number.isInteger(v) && v >= MS_MIN && v < MS_MAX;
/** ms de idTarifa: tal cual, o los 13 primeros dígitos si tiene 14 o 15 (ms con dígitos pegados al final). */
function msDe(v) {
  if (esMarcaMs(v)) return { ms: v, forma: 'ms' };
  if (typeof v === 'number' && Number.isInteger(v)) {
    const t = String(v);
    if (t.length >= 14 && t.length <= 15 && esMarcaMs(Number(t.slice(0, 13)))) return { ms: Number(t.slice(0, 13)), forma: 'ms + sufijo' };
  }
  return { ms: null, forma: 'otra' };
}

const p2 = (n) => String(n).padStart(2, '0');
function instanteAR(ms) {
  const f = new Date(ms - 3 * 3600 * 1000);
  return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())} ` +
    `${p2(f.getUTCHours())}:${p2(f.getUTCMinutes())}:${p2(f.getUTCSeconds())}`;
}
function diaUTC(ms) {
  const f = new Date(ms);
  return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())}`;
}

function claveEntidad(data) {
  const ids = IDS_ENTIDAD.filter((c) => typeof data[c] === 'number' && data[c] !== 0);
  return ids.length === 0 ? 'general' : ids.map((c) => `${c}=${data[c]}`).join(',');
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const cerca = (a, b) => Math.abs(a - b) <= TOL;

async function medirIds(lectura) {
  const json = { versiones: 0, idTarifaMs: 0, idTarifaNoMs: 0, idTarifaFaltante: 0, diaUtcCoincideConFecha: 0,
    diaUtcNoCoincide: 0, idTarifaMsConSufijo: 0, colisiones: [], porFamilia: [], semantica: {} };
  const md = [];
  const detalle = [];
  let ordinal = 0;

  for (const f of FAMILIAS) {
    const hist = (await lectura.coleccionCompleta(DATOS + f.historial)).map((d) => ({ ...d, origen: 'historial' }));
    const vig = (await lectura.coleccionCompleta(DATOS + f.vigente)).map((d) => ({ ...d, origen: 'vigente' }));
    const idsHist = hist.map((d) => d.data.idTarifa);
    const union = [...hist, ...vig.filter((d) => !idsHist.includes(d.data.idTarifa))];

    const vs = union.map(({ id, data, origen }) => {
      const { ms, forma } = msDe(data.idTarifa);
      return { id, origen, clave: claveEntidad(data), fecha: data.fecha, dia: clasificarFecha(data.fecha).dia,
        idTarifa: data.idTarifa, forma, ms, instante: ms !== null ? instanteAR(ms) : null, diaUtc: ms !== null ? diaUTC(ms) : null };
    });
    // Todas las versiones de ambas colecciones (también las vigentes ya en el historial) cuentan para la forma de idTarifa.
    for (const { data } of [...hist, ...vig]) {
      json.versiones++;
      if (data.idTarifa === undefined || data.idTarifa === null) json.idTarifaFaltante++;
      else if (esMarcaMs(data.idTarifa)) json.idTarifaMs++;
      else if (msDe(data.idTarifa).ms !== null) json.idTarifaMsConSufijo++;
      else json.idTarifaNoMs++;
    }
    let coincide = 0, noCoincide = 0;
    for (const v of vs) if (v.diaUtc && typeof v.fecha === 'string') (v.diaUtc === v.fecha ? coincide++ : noCoincide++);
    json.diaUtcCoincideConFecha += coincide;
    json.diaUtcNoCoincide += noCoincide;

    const linajes = agrupar(vs, (v) => v.clave);
    // Semántica de `fecha`: por versión, contra el día UTC de su propia creación y el de la creación de la siguiente.
    const sem = (json.semantica[f.familia] = {});
    for (const lista of Object.values(linajes)) {
      const porMs = lista.filter((v) => v.ms !== null).sort((a, b) => a.ms - b.ms);
      porMs.forEach((v, i) => {
        const sig = porMs[i + 1];
        const propia = v.diaUtc === v.fecha;
        const deLaSiguiente = sig ? sig.diaUtc === v.fecha : null;
        const k = `${v.origen}${sig ? '' : ' (última)'}: ` +
          (sig ? (propia && deLaSiguiente ? 'ambas (mismo día)' : propia ? 'su creación' : deLaSiguiente ? 'creación de la siguiente' : 'ninguna')
            : (propia ? 'su creación' : 'no es su creación'));
        sem[k] = (sem[k] || 0) + 1;
      });
    }
    let colisionesFam = 0;
    detalle.push(`### Familia ${f.familia}`, '');
    for (const clave of Object.keys(linajes).sort()) {
      const orden = linajes[clave].slice().sort((a, b) =>
        String(a.dia ?? '~').localeCompare(String(b.dia ?? '~')) || num(a.idTarifa) - num(b.idTarifa));
      ordinal++;
      const etiqueta = `${f.familia} #${ordinal}`;
      detalle.push(`- **${etiqueta}** (${clave}):`);
      for (const v of orden) {
        detalle.push(`  - ${v.dia ?? `¿${JSON.stringify(v.fecha)}?`} · doc \`${v.id}\` · idTarifa ${v.idTarifa}` +
          `${v.instante ? ` (${v.instante} AR${v.forma === 'ms + sufijo' ? ', 13 primeros dígitos' : ''})` : ''} · ${v.origen}`);
      }
      const porFecha = agrupar(orden, (v) => JSON.stringify(v.fecha));
      for (const g of Object.values(porFecha)) {
        if (g.length < 2) continue;
        colisionesFam++;
        const todosMs = g.every((v) => v.ms !== null);
        const ordenado = todosMs ? g.slice().sort((a, b) => a.ms - b.ms) : g;
        const distintos = todosMs && ordenado.every((v, i) => i === 0 || v.ms !== ordenado[i - 1].ms);
        const dias = todosMs ? ordenado.map((v) => v.instante.slice(0, 10)) : [];
        const diasAR = dias.filter((d, i, a) => a.indexOf(d) === i);
        json.colisiones.push({
          familia: f.familia, entidad: etiqueta, fecha: g[0].fecha, ordenablePorIdTarifa: distintos,
          diasArgentinaDistintos: diasAR.length,
          versiones: ordenado.map((v) => ({ idTarifa: v.idTarifa, instanteAR: v.instante, origen: v.origen })),
        });
      }
    }
    detalle.push('');
    json.porFamilia.push({ familia: f.familia, versionesFamilia: vs.length, colisiones: colisionesFam });
  }

  md.push(`Versiones leídas (14 colecciones): **${miles(json.versiones)}**. \`idTarifa\` con forma de marca de tiempo en ms ` +
    `(entero entre 2015 y 2030): **${miles(json.idTarifaMs)}**; con 14 o 15 dígitos cuyos 13 primeros son una marca en ms: **${miles(json.idTarifaMsConSufijo)}**; otra forma: **${miles(json.idTarifaNoMs)}**; ` +
    `ausente o null: **${miles(json.idTarifaFaltante)}**.`, '');
  md.push(`Sobre la familia (historial + vigente sin repetir \`idTarifa\`): el día UTC del instante de \`idTarifa\` coincide ` +
    `con el texto de \`fecha\` en **${miles(json.diaUtcCoincideConFecha)}** versiones y difiere en **${miles(json.diaUtcNoCoincide)}**. ` +
    'Si coincide siempre, `fecha` se escribió en el mismo momento que `idTarifa` (con `toISOString`, día UTC).', '');
  md.push('Semántica de `fecha`, por versión (linaje ordenado por el instante de `idTarifa`): ¿el texto de `fecha` es el día UTC ' +
    'de la creación de esa versión, o el de la creación de la versión siguiente (el reemplazo)?', '');
  for (const [fam, sem] of Object.entries(json.semantica)) {
    md.push(`- ${fam}: ` + (Object.keys(sem).sort().map((k) => `${k} ${sem[k]}`).join('; ') || '—'));
  }
  md.push('');
  md.push(`Colisiones de fecha (misma entidad, mismo texto de \`fecha\`): **${json.colisiones.length}**. La entidad va como ` +
    'ordinal; su id está en el detalle. Orden: por instante de `idTarifa`, en hora de Argentina.', '');
  if (json.colisiones.length) {
    md.push(...tabla(['Familia', 'Entidad', '`fecha`', 'Orden resultante (idTarifa → instante AR, origen)', '¿Ordena?', 'Días AR distintos'],
      json.colisiones.map((c) => [c.familia, c.entidad, c.fecha,
        c.versiones.map((v) => `${v.idTarifa} → ${v.instanteAR ?? 'no es ms'} (${v.origen})`).join(' ; '),
        c.ordenablePorIdTarifa ? 'sí' : '**no**', c.diasArgentinaDistintos]),
      ['---', '---', '---', '---', '---', '---:']));
  }
  return { md, detalle, json };
}

async function medirTotal(lectura) {
  const md = [];
  const detalle = [];
  const json = {};
  const noCierran = [];
  const formulas = {
    'subtotales + descuentoTotal': (s, d, r) => s + d,
    'subtotales − descuentoTotal': (s, d, r) => s - d,
    'subtotales + sumaRenglones': (s, d, r) => s + r,
    'subtotales − sumaRenglones': (s, d, r) => s - r,
  };
  const nuevoGrupo = () => ({ documentos: 0, sinValores: 0, descTotalIgualSuma: 0, descTotalIgualMenosSuma: 0,
    descTotalNinguna: 0, porFormula: Object.fromEntries(Object.keys(formulas).map((k) => [k, 0])), ninguna: 0,
    combinaciones: {} });

  for (const col of ['resumenLiq', 'proforma']) {
    const docs = await lectura.coleccionCompleta(DATOS + col);
    const grupos = { sinRenglones: nuevoGrupo(), conRenglones: nuevoGrupo() };
    for (const { id, data } of docs) {
      const desc = Array.isArray(data.descuentos) ? data.descuentos : [];
      const g = desc.length ? grupos.conRenglones : grupos.sinRenglones;
      g.documentos++;
      const v = data.valores;
      if (!v || typeof v !== 'object') { g.sinValores++; continue; }
      const sub = num(v.totalTarifaBase) + num(v.totalkmMonto) + num(v.totalAcompaniante) + num(v.totalAdExtra);
      const suma = desc.reduce((s, d) => s + num(d && d.valor), 0);
      const dt = num(v.descuentoTotal);
      const total = num(v.total);
      const igual = cerca(dt, suma), menos = cerca(dt, -suma);
      if (igual) g.descTotalIgualSuma++;
      if (menos) g.descTotalIgualMenosSuma++;
      if (!igual && !menos) g.descTotalNinguna++;
      const cierran = Object.keys(formulas).filter((k) => cerca(total, formulas[k](sub, dt, suma)));
      for (const k of cierran) g.porFormula[k]++;
      const combo = cierran.length ? cierran.join(' & ') : '(ninguna)';
      g.combinaciones[combo] = (g.combinaciones[combo] || 0) + 1;
      if (desc.length) {
        const lado = cierran.some((k) => k.includes('−')) ? 'resta' : cierran.length ? 'suma' : 'ninguna';
        const dia = clasificarFecha(data.fecha).dia;
        const tramo = !dia ? '(fecha no interpretable)' : dia < CORTE_SIGNO ? `antes de ${CORTE_SIGNO}` : `desde ${CORTE_SIGNO}`;
        const signos = desc.every((d) => num(d && d.valor) > 0) ? 'todos positivos'
          : desc.every((d) => num(d && d.valor) < 0) ? 'todos negativos' : 'mixtos';
        const mes = dia ? dia.slice(0, 7) : '(sin fecha)';
        for (const [eje, k] of [['porTramo', tramo], ['porSigno', signos], ['porMes', mes]]) {
          (g[eje] ||= {});
          (g[eje][k] ||= { resta: 0, suma: 0, ninguna: 0 })[lado]++;
        }
        (g.porTramoYSigno ||= {});
        (g.porTramoYSigno[`${tramo} · ${signos}`] ||= { resta: 0, suma: 0, ninguna: 0 })[lado]++;
      }
      if (!cierran.length) {
        g.ninguna++;
        noCierran.push({ col, id, numeroInterno: data.numeroInterno, tipo: data.tipo, fecha: data.fecha, renglones: desc.length,
          total, subtotales: sub, descuentoTotal: dt, sumaRenglones: suma, diferencia: total - (sub + suma) });
      }
    }
    json[col] = { documentos: docs.length, ...grupos };

    md.push(`#### \`${col}\` (${miles(docs.length)} documentos)`, '');
    for (const [nombre, g] of [['sin renglones de descuento', grupos.sinRenglones], ['con renglones de descuento', grupos.conRenglones]]) {
      md.push(`**${nombre}: ${miles(g.documentos)}**` + (g.sinValores ? ` (sin \`valores\`: ${g.sinValores})` : ''), '');
      md.push(`- \`descuentoTotal\` = sumaRenglones: **${miles(g.descTotalIgualSuma)}**; = −sumaRenglones: **${miles(g.descTotalIgualMenosSuma)}**; ` +
        `ninguna: **${miles(g.descTotalNinguna)}**. (Con sumaRenglones = 0 las dos coinciden.)`);
      md.push(...tabla(['Fórmula de `total`', 'Documentos que cierran'],
        Object.entries(g.porFormula).map(([k, n]) => [k, miles(n)]), ['---', '---:']));
      md.push('', '- Combinaciones exactas que cierran (un documento cuenta en una sola fila):');
      for (const [k, n] of Object.entries(g.combinaciones).sort((a, b) => b[1] - a[1])) md.push(`  - ${k}: ${miles(n)}`);
      md.push(`- No cierran con ninguna: **${miles(g.ninguna)}**`, '');
      for (const [eje, titulo] of [['porTramo', `Por \`fecha\` de la liquidación, contra ${CORTE_SIGNO} (commit que pasó de \`-=\` a \`+=\`)`],
        ['porSigno', 'Por signo de los renglones'], ['porTramoYSigno', 'Por tramo y signo'], ['porMes', 'Por año-mes de `fecha`']]) {
        if (!g[eje]) continue;
        md.push(`${titulo}:`, '', ...tabla(['Grupo', 'Cierra restando', 'Cierra sumando', 'Ninguna'],
          Object.keys(g[eje]).sort().map((k) => [k, g[eje][k].resta, g[eje][k].suma, g[eje][k].ninguna]),
          ['---', '---:', '---:', '---:']), '');
      }
    }
  }

  json.noCierran = noCierran.length;
  md.push(`#### Documentos que no cierran con ninguna fórmula: ${miles(noCierran.length)}`, '');
  if (noCierran.length) {
    md.push('Diferencia = `total` − (subtotales + sumaRenglones).', '');
    const filas = noCierran.map((x) => [x.col, x.numeroInterno, x.tipo, x.renglones, importe(x.diferencia)]);
    if (noCierran.length <= 40) md.push(...tabla(['Colección', 'numeroInterno', 'tipo', 'Renglones', 'Diferencia'], filas,
      ['---', '---', '---', '---:', '---:']));
    else md.push('- Son más de 40: la lista está en el detalle.');
    const difs = noCierran.map((x) => Math.abs(x.diferencia)).sort((a, b) => a - b);
    md.push('', `- |diferencia|: mínima ${importe(difs[0])}, mediana ${importe(difs[Math.floor(difs.length / 2)])}, máxima ${importe(difs[difs.length - 1])}.`, '');
    detalle.push(...tabla(['Colección', 'Doc', 'numeroInterno', 'tipo', 'fecha', 'Renglones', 'total', 'subtotales', 'descuentoTotal', 'sumaRenglones', 'Diferencia'],
      noCierran.map((x) => [x.col, x.id, x.numeroInterno, x.tipo, x.fecha, x.renglones, importe(x.total), importe(x.subtotales),
        importe(x.descuentoTotal), importe(x.sumaRenglones), importe(x.diferencia)])));
  }
  return { md, detalle, json };
}

async function medirAnticipos(lectura) {
  const patrones = {
    prestamo: /prestamo|préstamo/,
    neumaticos: /neumatico|neumático/,
    combustible: /combustible|combustibe|combusible/,
  };
  const acum = Object.fromEntries(Object.keys(patrones).map((k) => [k, { n: 0, suma: 0, efecto: 0, antes: 0, formas: {} }]));
  const ambos = { n: 0, suma: 0, efecto: 0, antes: 0 };
  let total = 0;
  for (const col of ['resumenLiq', 'proforma']) {
    for (const { data } of await lectura.coleccionCompleta(DATOS + col)) {
      if (!Array.isArray(data.descuentos)) continue;
      const dia = clasificarFecha(data.fecha).dia;
      const antes = !!dia && dia < CORTE_SIGNO;
      for (const d of data.descuentos) {
        total++;
        const c = String(d && d.concepto).trim().toLowerCase();
        const valor = num(d && d.valor);
        const efecto = antes ? -valor : valor;
        for (const [k, re] of Object.entries(patrones)) {
          if (re.test(c)) {
            acum[k].n++; acum[k].suma += valor; acum[k].efecto += efecto; if (antes) acum[k].antes++;
            const raiz = (c.match(re) || [''])[0];
            acum[k].formas[raiz] = (acum[k].formas[raiz] || 0) + 1;
          }
        }
        if (patrones.prestamo.test(c) || patrones.neumaticos.test(c)) { ambos.n++; ambos.suma += valor; ambos.efecto += efecto; if (antes) ambos.antes++; }
      }
    }
  }
  const md = [`Renglones de \`descuentos[]\` leídos: **${miles(total)}** (concepto en minúsculas, sin umbral de frecuencia).`, '',
    `Σ valor: el dato crudo. Efecto sobre el total: con el signo invertido en las liquidaciones de \`fecha\` anterior a ${CORTE_SIGNO}, que restaban el renglón (ver M4-2). Negativo = bajó lo que se le pagó.`, '',
    ...tabla(['Patrón', 'Renglones', 'De antes del corte', 'Σ valor', 'Efecto sobre el total', 'Raíces encontradas'], [
      ['prestamo', miles(acum.prestamo.n), miles(acum.prestamo.antes), importe(acum.prestamo.suma), importe(acum.prestamo.efecto), Object.entries(acum.prestamo.formas).map(([f, n]) => `${f}×${n}`).join(', ')],
      ['neumaticos', miles(acum.neumaticos.n), miles(acum.neumaticos.antes), importe(acum.neumaticos.suma), importe(acum.neumaticos.efecto), Object.entries(acum.neumaticos.formas).map(([f, n]) => `${f}×${n}`).join(', ')],
      ['prestamo + neumaticos', miles(ambos.n), miles(ambos.antes), importe(ambos.suma), importe(ambos.efecto), ''],
      ['combustible (con erratas)', miles(acum.combustible.n), miles(acum.combustible.antes), importe(acum.combustible.suma), importe(acum.combustible.efecto), Object.entries(acum.combustible.formas).map(([f, n]) => `${f}×${n}`).join(', ')],
    ], ['---', '---:', '---:', '---:', '---:', '---']), ''];
  return { md, json: { renglones: total, ...acum, prestamoMasNeumaticos: ambos } };
}

module.exports = {
  id: 'm4-tarifas-y-total',
  titulo: 'M4 — Ids de tarifas, fórmula del total y anticipos',

  async medir({ lectura }) {
    const ids = await medirIds(lectura);
    const tot = await medirTotal(lectura);
    const ant = await medirAnticipos(lectura);
    return {
      resumenMd: ['### M4-1 — `idTarifa` y colisiones de fecha', '', ...ids.md, '',
        '### M4-2 — La fórmula del total', '', ...tot.md, '',
        '### M4-3 — Anticipos y combustible', '', ...ant.md],
      detalleMd: ['### M4-1 — Linajes con ids', '', ...ids.detalle, '',
        '### M4-2 — Documentos que no cierran', '', ...tot.detalle],
      resumenJson: { ids: ids.json, total: tot.json, anticipos: ant.json },
      datos: { colisiones: ids.json.colisiones },
    };
  },
};
