'use strict';

/**
 * M6 — Mapa de costuras del modelo y volumen por período.
 *
 * A. Proxy del instante de creación de cada documento, en este orden: el id numérico legado
 *    propio de la colección (marca de tiempo en ms; 14 a 16 dígitos → los 13 primeros), el id
 *    del documento si es numérico, y un campo de fecha. Vale sólo si cae entre 2023-01-01 y
 *    2027-12-31 en hora de Argentina (UTC−3 fijo); si no, el documento va a "sin fecha de
 *    creación" y no se agrupa por mes.
 * B. Por colección, campo de primer nivel y un nivel más dentro de los maps (los arrays no se
 *    abren), y mes de creación: presencia de la clave y valor no vacío, por separado. "No
 *    vacío" = distinto de undefined, null, '', 0, [] y {}. Al detalle.
 * C. Costuras: primer y último mes con clave > 50 % y con valor no vacío > 50 %, contando sólo
 *    los meses con 10 documentos o más. Consolidado por mes. Se excluyen los campos sin
 *    transición (siempre > 50 % o nunca, en los meses elegibles).
 * D. D1: documentos por mes de creación y por mes de fecha de negocio. D2: documentos desde
 *    cada fecha candidata, más renglones de descuento y liquidaciones que cierran restando.
 * E. Arrastre de cada fecha candidata: operaciones anteriores vivas, operaciones anteriores
 *    en una liquidación posterior y versiones de tarifa anteriores usadas por una operación
 *    posterior.
 *
 * Las entidades (choferes, clientes, proveedores, vendedores, legajos) entran en C y no en D2
 * ni E: migran enteras.
 *
 * Correcciones (R7):
 *  - La spec daba la forma de los ids legados por "verificada en M4 y M5". Lo verificado ahí era
 *    `idTarifa`. `idOperacion` tiene 16 dígitos en 5.506 operaciones (`Date.now()` más un
 *    contador de 3 dígitos, de la carga múltiple y la del tablero diario de `main`): de ahí la
 *    regla de 14 a 16 dígitos de `msDeId`.
 *  - El "vivas" de E cuenta `estado.facturada !== true`. Incluye las `facChofer + facCliente`
 *    (liquidadas de los dos lados) y las operaciones que la migración descarta por `fecha`. La
 *    cifra con la traducción de estado del runbook está en M7.
 */

const { DATOS, miles, tabla, contar, porcentaje } = require('../lib/util');
const { clasificarFecha } = require('../lib/fechas');

const CANDIDATAS = ['2025-11-19', '2026-01-01', '2026-04-01', '2026-06-01', '2026-10-01'];
const MIN_MES = 10;
const TOL = 0.01;
const MS_MIN = Date.UTC(2023, 0, 1, 3); // 2023-01-01 00:00 AR
const MS_MAX = Date.UTC(2028, 0, 1, 3); // 2028-01-01 00:00 AR (excluido)
const ENTIDADES = ['choferes', 'clientes', 'proveedores', 'vendedores', 'legajos'];
const FAM = ['GralChofer', 'GralCliente', 'GralProveedor', 'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente'];

// colección → [id legado, campo de fecha de negocio (o null), campo de fecha de respaldo para el proxy]
const COLECCIONES = [
  ['operaciones', 'idOperacion', 'fecha'],
  ['resumenLiq', 'idInfLiq', 'fecha'],
  ['proforma', 'idInfLiq', 'fecha'],
  ['infOpLiqClientes', 'idInfOp', 'fecha'],
  ['infOpLiqChoferes', 'idInfOp', 'fecha'],
  ['infOpLiqProveedores', 'idInfOp', 'fecha'],
  ['choferes', 'idChofer', null],
  ['clientes', 'idCliente', null],
  ['proveedores', 'idProveedor', null],
  ['vendedores', 'idVendedor', null],
  ['legajos', 'idLegajo', null],
  ...FAM.flatMap((f) => [[`tarifas${f}`, 'idTarifa', null], [`historialTarifas${f}`, 'idTarifa', null]]),
  ['tarifasEventuales', 'idTarifa', 'fecha'],
  ['noOperativo', 'idNoDisponibilidad', 'desde'],
].map(([nombre, idLegado, fechaNegocio]) => ({ nombre, idLegado, fechaNegocio }));

const p2 = (n) => String(n).padStart(2, '0');
function diaAR(ms) {
  const f = new Date(ms - 3 * 3600 * 1000);
  return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())}`;
}
/** ms de un id numérico (o texto numérico): tal cual, o los 13 primeros dígitos si tiene 14 a 16 (main concatena
 * Date.now() con un contador de 3 dígitos en la carga múltiple y la del tablero diario). */
function msDeId(v) {
  const t = typeof v === 'number' && Number.isInteger(v) ? String(v) : typeof v === 'string' && /^\d+$/.test(v) ? v : null;
  if (!t) return null;
  const n = Number(t.length >= 14 && t.length <= 16 ? t.slice(0, 13) : t);
  return n >= MS_MIN && n < MS_MAX ? n : null;
}
function msDeFecha(v) {
  const { dia } = clasificarFecha(v);
  if (!dia) return null;
  const ms = Date.parse(`${dia}T12:00:00Z`);
  return ms >= MS_MIN && ms < MS_MAX ? ms : null;
}

const noVacio = (v) => !(v === undefined || v === null || v === '' || v === 0 ||
  (Array.isArray(v) && v.length === 0) ||
  (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).length === 0));
const esMapa = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const claveSegura = (k) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : '<clave>');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
function cierraRestando(data) {
  const desc = Array.isArray(data.descuentos) ? data.descuentos : [];
  const v = data.valores;
  if (!desc.length || !v || typeof v !== 'object') return false;
  const sub = num(v.totalTarifaBase) + num(v.totalkmMonto) + num(v.totalAcompaniante) + num(v.totalAdExtra);
  const suma = desc.reduce((s, d) => s + num(d && d.valor), 0);
  return Math.abs(num(v.total) - (sub - suma)) <= TOL && Math.abs(num(v.total) - (sub + suma)) > TOL;
}

function medirColeccion(col, docs) {
  const proxyUsado = {};
  const porMesCreacion = {};
  const porMesNegocio = {};
  const campos = Object.create(null); // campo → { mes → { clave, valor } }
  const docsDe = [];
  let sinProxy = 0;
  const idRechazado = {};
  for (const { id, data } of docs) {
    let ms = msDeId(data[col.idLegado]);
    let proxy = col.idLegado;
    if (ms === null) {
      const v = data[col.idLegado];
      const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : null;
      let forma = v === undefined ? 'ausente' : !t ? typeof v : !/^\d+$/.test(t) ? 'no numérico' : `${t.length} dígitos`;
      if (t && /^\d+$/.test(t)) {
        const n = Number(t.length >= 14 ? t.slice(0, 13) : t);
        forma += n < MS_MIN ? (n < 1e12 ? ' (no es una marca en ms)' : ', antes de 2023') : n >= MS_MAX ? ', después de 2027' : '';
      }
      contar(idRechazado, forma);
      ms = msDeId(id); proxy = 'id del documento';
    }
    if (ms === null && col.fechaNegocio) { ms = msDeFecha(data[col.fechaNegocio]); proxy = `campo ${col.fechaNegocio}`; }
    const diaNeg = col.fechaNegocio ? clasificarFecha(data[col.fechaNegocio]).dia : null;
    if (diaNeg) contar(porMesNegocio, diaNeg.slice(0, 7));
    else if (col.fechaNegocio) contar(porMesNegocio, '(sin fecha válida)');
    const diaCre = ms !== null ? diaAR(ms) : null;
    docsDe.push({ id, data, diaCre, diaNeg });
    if (ms === null) { sinProxy++; continue; }
    contar(proxyUsado, proxy);
    const mes = diaCre.slice(0, 7);
    contar(porMesCreacion, mes);
    const anotar = (ruta, valor) => {
      const c = ((campos[ruta] ||= {})[mes] ||= { clave: 0, valor: 0 });
      c.clave++;
      if (noVacio(valor)) c.valor++;
    };
    for (const [k, v] of Object.entries(data)) {
      const k1 = claveSegura(k);
      anotar(k1, v);
      if (esMapa(v)) {
        const vistos = Object.create(null);
        for (const [k2, v2] of Object.entries(v)) {
          const ruta = `${k1}.${claveSegura(k2)}`;
          if (vistos[ruta]) continue; // varias claves colapsadas en <clave> cuentan una vez
          vistos[ruta] = true;
          anotar(ruta, v2);
        }
      }
    }
  }
  return { col, total: docs.length, sinProxy, idRechazado, proxyUsado, porMesCreacion, porMesNegocio, campos, docsDe };
}

/** Costuras de una colección medida. */
function costuras(m) {
  const meses = Object.keys(m.porMesCreacion).sort();
  const elegibles = meses.filter((x) => m.porMesCreacion[x] >= MIN_MES);
  const res = [];
  if (!elegibles.length) return { meses, elegibles, res };
  for (const campo of Object.keys(m.campos).sort()) {
    const serie = (eje) => elegibles.map((x) => ((m.campos[campo][x] || { clave: 0, valor: 0 })[eje] / m.porMesCreacion[x]) > 0.5);
    const analizar = (s) => {
      const primero = s.indexOf(true);
      if (primero < 0) return null;
      const ultimo = s.lastIndexOf(true);
      const huecos = s.slice(primero, ultimo + 1).filter((b) => !b).length;
      return { primero: elegibles[primero], ultimo: elegibles[ultimo], aparece: primero > 0 ? elegibles[primero] : null,
        desaparece: ultimo < s.length - 1 ? elegibles[ultimo + 1] : null, huecos };
    };
    const k = analizar(serie('clave'));
    const v = analizar(serie('valor'));
    const sinTransicion = (a) => !a || (!a.aparece && !a.desaparece && !a.huecos);
    if (sinTransicion(k) && sinTransicion(v)) continue;
    res.push({ campo, clave: k, valor: v });
  }
  return { meses, elegibles, res };
}

module.exports = {
  id: 'm6-costuras',
  titulo: 'M6 — Mapa de costuras del modelo y volumen por período',

  async medir({ lectura }) {
    const medidas = [];
    for (const col of COLECCIONES) medidas.push(medirColeccion(col, await lectura.coleccionCompleta(DATOS + col.nombre)));
    const de = (n) => medidas.find((m) => m.col.nombre === n);
    const md = [];
    const det = [];
    const json = { colecciones: {}, consolidado: {}, d2: {}, e: {} };

    md.push('Alcance: las colecciones que migran, sin `logs`. Los nombres de la General son `tarifasGralChofer`, ' +
      '`tarifasGralCliente` y `tarifasGralProveedor` (inventario). **Las entidades (choferes, clientes, proveedores, ' +
      'vendedores, legajos) migran enteras:** están en A–C para el mapa de costuras y fuera de D2 y E; sus números no ' +
      'son documentos que ahorre un corte.', '');

    // ── A
    md.push('### A — Instante de creación', '',
      'Proxy en orden: id legado de la colección, id del documento numérico, campo de fecha. Válido entre 2023-01-01 y ' +
        '2027-12-31 en hora de Argentina (UTC−3).', '');
    md.push(...tabla(['Colección', 'Documentos', 'Proxy usado (documentos)', 'Id legado rechazado (forma)', 'Sin proxy válido', 'Primer mes', 'Último mes'],
      medidas.map((m) => {
        const ms = Object.keys(m.porMesCreacion).sort();
        return [m.col.nombre, miles(m.total), Object.entries(m.proxyUsado).map(([k, n]) => `${k} ${miles(n)}`).join(', ') || '—',
          Object.entries(m.idRechazado).map(([k, n]) => `${k}: ${miles(n)}`).join('; ') || '—', miles(m.sinProxy), ms[0] || '—', ms[ms.length - 1] || '—'];
      }), ['---', '---:', '---', '---', '---:', '---', '---']), '');

    // ── B (detalle) y C
    md.push('### C — Costuras', '',
      `Sólo cuentan los meses de creación con ${MIN_MES} documentos o más ("elegibles"). "Aparece" = primer mes elegible con ` +
        '> 50 %, si no es el primero de la colección; "desaparece" = el mes elegible siguiente al último con > 50 %, si no ' +
        'es el último. Clave y valor no vacío van por separado. Los arrays no se abren; los maps, un nivel. Huecos: meses ' +
        'elegibles ≤ 50 % entre el primero y el último con > 50 % (el campo es intermitente).', '');
    const consolidado = Object.create(null);
    const anotarMes = (mes, tipo, texto) => ((consolidado[mes] ||= { entra: [], sale: [], valorEntra: [], valorSale: [], intermitente: [] })[tipo].push(texto));
    const sinMeses = [];
    for (const m of medidas) {
      const c = costuras(m);
      json.colecciones[m.col.nombre] = { total: m.total, sinProxy: m.sinProxy, proxy: m.proxyUsado, mesesElegibles: c.elegibles.length,
        meses: c.meses.length, porMesCreacion: m.porMesCreacion, porMesNegocio: m.porMesNegocio, costuras: c.res };
      if (!c.elegibles.length) { sinMeses.push(`${m.col.nombre} (${miles(m.total)})`); }
      for (const r of c.res) {
        const n = `${m.col.nombre}.${r.campo}`;
        if (r.clave) {
          if (r.clave.aparece) anotarMes(r.clave.aparece, 'entra', n);
          if (r.clave.desaparece) anotarMes(r.clave.desaparece, 'sale', n);
          if (r.clave.huecos) anotarMes(r.clave.primero, 'intermitente', `${n} (clave, ${r.clave.huecos} meses de hueco hasta ${r.clave.ultimo})`);
        }
        if (r.valor) {
          const igualK = r.clave && r.valor.aparece === r.clave.aparece && r.valor.desaparece === r.clave.desaparece;
          if (!igualK) {
            if (r.valor.aparece) anotarMes(r.valor.aparece, 'valorEntra', n);
            if (r.valor.desaparece) anotarMes(r.valor.desaparece, 'valorSale', n);
          }
          if (r.valor.huecos && !(r.clave && r.clave.huecos)) anotarMes(r.valor.primero, 'intermitente', `${n} (valor, ${r.valor.huecos} meses de hueco hasta ${r.valor.ultimo})`);
        } else if (r.clave) {
          // clave con transición pero el valor nunca pasa el 50 %
        }
      }
      // B: tabla completa al detalle
      const meses = Object.keys(m.porMesCreacion).sort();
      det.push(`### B — ${m.col.nombre}`, '', `Celdas: clave % / valor no vacío %. Fila "docs": documentos del mes (* = menos de ${MIN_MES}).`, '');
      const filas = [['docs', ...meses.map((x) => `${m.porMesCreacion[x]}${m.porMesCreacion[x] < MIN_MES ? '*' : ''}`)]];
      for (const campo of Object.keys(m.campos).sort()) {
        filas.push([campo, ...meses.map((x) => {
          const c = m.campos[campo][x];
          const n = m.porMesCreacion[x];
          return c ? `${Math.round((c.clave / n) * 100)}/${Math.round((c.valor / n) * 100)}` : '·';
        })]);
      }
      det.push(...tabla(['Campo', ...meses], filas), '');
    }
    json.consolidado = consolidado;
    if (sinMeses.length) md.push(`Sin ningún mes elegible (no aportan costuras): ${sinMeses.join(', ')}.`, '');
    md.push('#### Consolidado por mes', '');
    const lineaLista = (xs) => xs.map((x) => `\`${x}\``).join(', ');
    for (const mes of Object.keys(consolidado).sort()) {
      const c = consolidado[mes];
      md.push(`- **${mes}** — clave entra ${c.entra.length}, clave sale ${c.sale.length}, valor entra ${c.valorEntra.length}, valor sale ${c.valorSale.length}` +
        (c.intermitente.length ? `, intermitentes desde acá ${c.intermitente.length}` : ''));
      if (c.entra.length) md.push(`  - clave entra: ${lineaLista(c.entra)}`);
      if (c.sale.length) md.push(`  - clave sale: ${lineaLista(c.sale)}`);
      if (c.valorEntra.length) md.push(`  - valor no vacío entra: ${lineaLista(c.valorEntra)}`);
      if (c.valorSale.length) md.push(`  - valor no vacío sale: ${lineaLista(c.valorSale)}`);
      if (c.intermitente.length) md.push(`  - intermitente: ${lineaLista(c.intermitente)}`);
    }
    md.push('');

    // ── D1
    md.push('### D1 — Volumen por mes', '',
      'Creación (proxy de A) y fecha de negocio, para las colecciones con fecha de negocio. El resto, por creación, en el detalle.', '');
    for (const n of ['operaciones', 'resumenLiq', 'infOpLiqClientes', 'infOpLiqChoferes', 'infOpLiqProveedores']) {
      const m = de(n);
      const meses = [...Object.keys(m.porMesCreacion), ...Object.keys(m.porMesNegocio)].filter((x, i, a) => a.indexOf(x) === i).sort();
      md.push(`**${n}**`, '', ...tabla(['Mes', 'Creados', `Por \`${m.col.fechaNegocio}\``],
        meses.map((x) => [x, miles(m.porMesCreacion[x] || 0), miles(m.porMesNegocio[x] || 0)]), ['---', '---:', '---:']), '');
    }
    // Desfasaje de carga en operaciones: creación − fecha, en días
    {
      const buckets = {};
      const orden = ['antes de la fecha (> 1 día)', 'mismo día o ±1', '2 a 7 días después', '8 a 30 días después', '31 a 90 días después', 'más de 90 días después'];
      for (const d of de('operaciones').docsDe) {
        if (!d.diaCre || !d.diaNeg) continue;
        const dias = Math.round((Date.parse(d.diaCre) - Date.parse(d.diaNeg)) / 86400000);
        const b = dias < -1 ? orden[0] : dias <= 1 ? orden[1] : dias <= 7 ? orden[2] : dias <= 30 ? orden[3] : dias <= 90 ? orden[4] : orden[5];
        contar(buckets, b);
      }
      md.push('**Desfasaje de carga en `operaciones`** (día de creación − `fecha`):', '',
        ...tabla(['Desfasaje', 'Operaciones'], orden.map((k) => [k, miles(buckets[k] || 0)]), ['---', '---:']), '');
      json.desfasajeOperaciones = buckets;
    }
    for (const m of medidas) {
      if (['operaciones', 'resumenLiq', 'infOpLiqClientes', 'infOpLiqChoferes', 'infOpLiqProveedores'].includes(m.col.nombre)) continue;
      const meses = [...Object.keys(m.porMesCreacion), ...Object.keys(m.porMesNegocio)].filter((x, i, a) => a.indexOf(x) === i).sort();
      det.push(`### D1 — ${m.col.nombre}`, '', ...tabla(['Mes', 'Creados', m.col.fechaNegocio ? `Por \`${m.col.fechaNegocio}\`` : '—'],
        meses.map((x) => [x, m.porMesCreacion[x] || 0, m.col.fechaNegocio ? m.porMesNegocio[x] || 0 : '—'])), '');
    }

    // ── D2
    const enD2 = medidas.filter((m) => !ENTIDADES.includes(m.col.nombre));
    const filasD2 = enD2.map((m) => {
      const criterio = m.col.fechaNegocio ? `\`${m.col.fechaNegocio}\`` : 'creación';
      const celdas = CANDIDATAS.map((c) => {
        const n = m.docsDe.filter((d) => { const dia = m.col.fechaNegocio ? d.diaNeg : d.diaCre; return dia && dia >= c; }).length;
        (json.d2[m.col.nombre] ||= {})[c] = n;
        return `${miles(n)} (${porcentaje(n, m.total)})`;
      });
      return [m.col.nombre, criterio, miles(m.total), ...celdas];
    });
    const liq = de('resumenLiq').docsDe;
    filasD2.push(['renglones de descuento (`resumenLiq`)', '`fecha`', miles(liq.reduce((s, d) => s + (Array.isArray(d.data.descuentos) ? d.data.descuentos.length : 0), 0)),
      ...CANDIDATAS.map((c) => miles(liq.filter((d) => d.diaNeg && d.diaNeg >= c).reduce((s, d) => s + (Array.isArray(d.data.descuentos) ? d.data.descuentos.length : 0), 0)))]);
    filasD2.push(['liquidaciones que cierran restando (`resumenLiq`)', '`fecha`', miles(liq.filter((d) => cierraRestando(d.data)).length),
      ...CANDIDATAS.map((c) => miles(liq.filter((d) => d.diaNeg && d.diaNeg >= c && cierraRestando(d.data)).length))]);
    md.push('### D2 — Documentos desde cada fecha candidata (inclusive)', '',
      'Por fecha de negocio donde la colección la tiene; si no, por creación. Porcentaje sobre el total de la colección. ' +
        'Un documento sin fecha válida (o sin proxy) no cuenta en ninguna columna.', '',
      ...tabla(['Colección', 'Criterio', 'Total', ...CANDIDATAS], filasD2, ['---', '---', '---:', ...CANDIDATAS.map(() => '---:')]), '');

    // ── E
    const ops = de('operaciones').docsDe;
    const opPorId = Object.create(null);
    for (const d of ops) opPorId[String(d.data.idOperacion)] = d;
    const opDeInfOp = Object.create(null);
    for (const n of ['infOpLiqClientes', 'infOpLiqChoferes', 'infOpLiqProveedores']) {
      for (const d of de(n).docsDe) opDeInfOp[String(d.data.idInfOp)] = String(d.data.idOperacion);
    }
    // Resolución de resumenLiq.operaciones[]
    const resol = { directo: 0, viaInfOp: 0, ninguno: 0 };
    const liqsDeOp = Object.create(null); // idOperacion → [día de la liquidación]
    for (const d of [...liq, ...de('proforma').docsDe]) {
      for (const ref of Array.isArray(d.data.operaciones) ? d.data.operaciones : []) {
        let idOp = null;
        if (opPorId[String(ref)]) { idOp = String(ref); resol.directo++; }
        else if (opDeInfOp[String(ref)] && opPorId[opDeInfOp[String(ref)]]) { idOp = opDeInfOp[String(ref)]; resol.viaInfOp++; }
        else resol.ninguno++;
        if (idOp) (liqsDeOp[idOp] ||= []).push(d.diaNeg);
      }
    }
    // Versiones de tarifa: inicio = día AR del instante de idTarifa
    const inicioVersion = Object.create(null);
    for (const f of FAM) for (const n of [`tarifas${f}`, `historialTarifas${f}`]) {
      for (const d of de(n).docsDe) if (d.diaCre) inicioVersion[String(d.data.idTarifa)] = d.diaCre;
    }
    const filasE = CANDIDATAS.map((c) => {
      const anteriores = ops.filter((d) => d.diaNeg && d.diaNeg < c);
      const noFacturada = anteriores.filter((d) => !(d.data.estado && d.data.estado.facturada === true));
      const sinLiq = anteriores.filter((d) => !liqsDeOp[String(d.data.idOperacion)]);
      const vivas = anteriores.filter((d) => !(d.data.estado && d.data.estado.facturada === true) || !liqsDeOp[String(d.data.idOperacion)]);
      const enLiqPosterior = anteriores.filter((d) => (liqsDeOp[String(d.data.idOperacion)] || []).some((x) => x && x >= c));
      const versiones = Object.create(null);
      let refs = 0;
      for (const d of ops) {
        if (!d.diaNeg || d.diaNeg < c) continue;
        for (const lado of ['chofer', 'cliente']) {
          const id = d.data[lado] && d.data[lado].idTarifa;
          const ini = id ? inicioVersion[String(id)] : null;
          if (ini && ini < c) { versiones[String(id)] = true; refs++; }
        }
      }
      json.e[c] = { anteriores: anteriores.length, noFacturada: noFacturada.length, sinLiq: sinLiq.length, vivas: vivas.length,
        enLiqPosterior: enLiqPosterior.length, versionesAnteriores: Object.keys(versiones).length, referencias: refs };
      return [c, miles(anteriores.length), miles(noFacturada.length), miles(sinLiq.length), miles(vivas.length),
        miles(enLiqPosterior.length), `${miles(Object.keys(versiones).length)} (${miles(refs)} refs.)`];
    });
    md.push('### E — Arrastre de cada fecha candidata', '',
      `\`resumenLiq.operaciones[]\` + \`proforma.operaciones[]\`: ${miles(resol.directo)} referencias resuelven directo contra ` +
        `\`operaciones.idOperacion\`, ${miles(resol.viaInfOp)} sólo vía \`infOpLiq*.idInfOp\` → \`idOperacion\`, ${miles(resol.ninguno)} no resuelven.`, '',
      'Operación "anterior" = `fecha` anterior a la candidata. Viva = `estado.facturada` no es `true`, **o** ninguna liquidación ' +
        'la referencia (el modelo viejo no tiene estado de eliminada: las borradas no están en la colección). Liquidación posterior ' +
        '= `fecha` de la liquidación ≥ candidata. Versión anterior = inicio (día AR del instante de `idTarifa`) anterior a la ' +
        'candidata, referenciada por `chofer.idTarifa` o `cliente.idTarifa` de una operación con `fecha` ≥ candidata.', '',
      ...tabla(['Candidata', 'Ops anteriores', 'No facturada', 'Sin liquidación', 'Vivas (unión)', 'En una liquidación posterior', 'Versiones de tarifa anteriores usadas después'],
        filasE, ['---', '---:', '---:', '---:', '---:', '---:', '---:']), '');
    json.resolucionOperacionesLiq = resol;

    return { resumenMd: md, detalleMd: det, resumenJson: json };
  },
};
