'use strict';

/**
 * M11 — Las Personalizadas: qué precio usaron las operaciones posteriores al reemplazo
 * (runbook, 4.7, "A verificar antes de cargar la Personalizada").
 *
 * En M5-1, 766 operaciones referencian por `cliente.idTarifa` una Personalizada que en la `fecha`
 * de la operación ya estaba reemplazada. Para cada una se compara el precio usado contra el de
 * dos versiones del mismo cliente: la REGISTRADA (la de `cliente.idTarifa`) y la DE POR FECHA (la
 * que rige en `op.fecha`).
 *
 * Intervalos como en M5: desde el día argentino del instante de `idTarifa` hasta el de la
 * siguiente del mismo cliente, sin incluir ese día. "Posterior al reemplazo" = `fecha` de un día
 * posterior al del fin; las del mismo día del fin van aparte, igual que en M5.
 *
 * Lo que hace la app vieja (rama `main`) y condiciona la comparación:
 *  - `tarifaPersonalizada.seccion` y `.categoria` se llenan con `.orden`, y el cierre los busca por
 *    `.orden`. La sección 0 lo verifica en los datos.
 *  - `tarifaPersonalizada.aCobrar` y `.aPagar` se copian al elegir la categoría (alta o edición).
 *  - `valores.*.tarifaBase` se vuelve a calcular al cerrar, con la tarifa vigente ESE día, y
 *    multiplicada por `multiplicadorCliente` / `multiplicadorChofer`. Por eso se acepta el precio
 *    solo o por el multiplicador, y con multiplicador 0 no es comparable.
 *  - Una Personalizada se puede editar en el lugar, sin versión nueva: el precio anterior a esa
 *    edición no queda en ningún documento y sale como "con ninguna".
 *
 * Lee sólo `tarifasPersCliente`, `historialTarifasPersCliente`, `tarifasGralCliente`,
 * `historialTarifasGralCliente` y `operaciones`: vale también sobre una base donde ya corrieron
 * H0, H1, H9 y H2, y deja de valer cuando se migran las operaciones (4.8).
 *
 * Nombres, ids y precios, sólo en el detalle. No usa Set ni Map: el grep de sólo lectura del
 * README tiene que seguir limpio.
 */

const { DATOS, miles, porcentaje, tabla, contar } = require('../lib/util');
const { clasificarFecha, hoyArgentina } = require('../lib/fechas');
const { importe } = require('../lib/contenido');
const { esViva, ladosLiquidados } = require('../lib/operaciones');
const { msDe, msDeId, instanteAR, diaAR } = require('../lib/instantes');

const ESPERADAS = { personalizada: 766, general: 126 };
const TOLERANCIA = 0.01 + 1e-6; // un centavo, más el error de coma flotante
/** Con menos coincidencias que esto en el control, la comparación no vale. */
const MINIMO_CONTROL = 0.9;
/** Con menos operaciones que esto con categoría, la comparación de la General no es confiable. */
const MINIMO_CATEGORIA = 0.95;

const POSICIONES = ['dentro', 'antes del inicio', 'el mismo día del fin', 'después del fin', 'fecha no interpretable'];
const SOLO_REG = 'sólo con la registrada';
const SOLO_FECHA = 'sólo con la de por fecha';
const LAS_DOS = 'con las dos (el precio no cambió)';
const NINGUNA = 'con ninguna';
const NO_COMPARABLE = 'no comparable';
const CRUCES = [SOLO_REG, SOLO_FECHA, LAS_DOS, NINGUNA, NO_COMPARABLE];

const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const conValor = (v) => esNumero(v) && v !== 0;
const mapa = (v) => (v && typeof v === 'object' ? v : {});
const lista = (v) => (Array.isArray(v) ? v : []);
const normDominio = (s) => String(s ?? '').trim().toUpperCase().replace(/[\s.\-]/g, '');
const normNombre = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const enLinea = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${miles(n)}`).join('; ') || '—';
const plata = (v) => (esNumero(v) ? importe(v) : String(v ?? '—'));

/** A, B… Z, AA, AB… */
function etiqueta(i) {
  let n = i, s = '';
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
}

/** JSON con las claves ordenadas, para comparar mapas sin depender del orden de inserción. */
function estable(v) {
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${estable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

/** Versiones agrupadas por linaje, ordenadas por instante y con su intervalo. */
async function leerLinajes(lectura, familia, claveDe) {
  const linajes = Object.create(null);
  for (const [col, origen] of [[`tarifas${familia}`, 'vigente'], [`historialTarifas${familia}`, 'historial']]) {
    for (const { data } of await lectura.coleccionCompleta(DATOS + col)) {
      (linajes[claveDe(data)] ||= []).push({ idTarifa: data.idTarifa, ms: msDe(data.idTarifa), origen, data });
    }
  }
  const porId = Object.create(null);
  const orden = Object.values(linajes);
  for (const versiones of orden) {
    versiones.sort((a, b) => a.ms - b.ms);
    versiones.forEach((v, i) => {
      v.n = i;
      v.linaje = versiones;
      v.desde = diaAR(v.ms);
      v.hasta = versiones[i + 1] ? diaAR(versiones[i + 1].ms) : null;
      porId[String(v.idTarifa)] = v;
    });
  }
  orden.sort((a, b) => a[0].ms - b[0].ms);
  return { linajes: orden, porId };
}

const vigenteEn = (linaje, dia) => linaje.find((v) => v.desde <= dia && (v.hasta === null || dia < v.hasta)) || null;

function posicion(version, dia) {
  if (!dia) return 'fecha no interpretable';
  if (dia < version.desde) return 'antes del inicio';
  if (version.hasta && dia > version.hasta) return 'después del fin';
  return version.hasta && dia === version.hasta ? 'el mismo día del fin' : 'dentro';
}

/** Las operaciones cuyo `cliente.idTarifa` es una versión de `porId`. */
function referencias(ops, porId) {
  const res = [];
  for (const { id, data } of ops) {
    const ref = mapa(data.cliente).idTarifa;
    const reg = conValor(ref) ? porId[String(ref)] : undefined;
    if (!reg) continue;
    const dia = clasificarFecha(data.fecha).dia;
    const msCarga = msDeId(data.idOperacion);
    const diaCarga = msCarga === null ? null : diaAR(msCarga);
    res.push({ id, data, reg, dia, msCarga, diaCarga, pos: posicion(reg, dia),
      fecha: dia ? vigenteEn(reg.linaje, dia) : null,
      carga: diaCarga ? vigenteEn(reg.linaje, diaCarga) : null });
  }
  return res;
}

// ── Precio esperado ─────────────────────────────────────────────────────────────────

/** El único elemento con ese `orden`, o el motivo por el que no hay uno. */
function porOrden(elementos, orden, que) {
  const xs = lista(elementos).filter((x) => mapa(x).orden === orden);
  if (xs.length === 1) return { valor: xs[0] };
  return { motivo: xs.length ? `${que} con el orden repetido` : `sin la ${que}` };
}

function categoriaPersonalizada(version, op) {
  const tp = mapa(op.data.tarifaPersonalizada);
  const s = porOrden(version.data.secciones, Number(tp.seccion), 'sección');
  return s.motivo ? s : porOrden(s.valor.categorias, Number(tp.categoria), 'categoría');
}

/** `catOrden` del vehículo de la operación (el congelado en `chofer.vehiculo[]`), o el motivo. */
function catOrdenDe(op) {
  const patente = normDominio(op.data.patenteChofer);
  if (!patente) return { motivo: 'operación sin patente' };
  const ordenes = lista(mapa(op.data.chofer).vehiculo)
    .filter((v) => normDominio(mapa(v).dominio) === patente).map((v) => mapa(v.categoria).catOrden)
    .filter((o, i, xs) => xs.indexOf(o) === i);
  if (ordenes.length === 1 && esNumero(ordenes[0])) return { valor: ordenes[0] };
  return { motivo: ordenes.length > 1 ? 'vehículos con categorías distintas' : 'sin vehículo o sin categoría' };
}

function categoriaGeneral(version, op) {
  const cat = catOrdenDe(op);
  return cat.motivo ? cat : porOrden(version.data.cargasGenerales, cat.valor, 'categoría');
}

function tipoDeOp(data) {
  const t = mapa(data.tarifaTipo);
  return ['general', 'especial', 'personalizada', 'eventual'].filter((k) => t[k] === true).join('+') || '(ninguno)';
}

/** Motivo por el que el precio de la operación no sale de la familia que se mide, o null. */
function noAplicaPersonalizada(op) {
  const tipo = tipoDeOp(op.data);
  if (tipo !== 'personalizada') return `tarifaTipo de la operación ${tipo}`;
  const tp = mapa(op.data.tarifaPersonalizada);
  return conValor(Number(tp.seccion)) && conValor(Number(tp.categoria)) ? null : 'operación sin sección o categoría';
}

function noAplicaGeneral(op) {
  const tipo = tipoDeOp(op.data);
  if (tipo === 'general') return null;
  if (tipo === 'especial') return mapa(mapa(op.data.cliente).tarifaTipo).especial === true ? 'usa la Especial del cliente' : null;
  return `tarifaTipo de la operación ${tipo}`;
}

const base = (lado) => (d) => mapa(mapa(d.valores)[lado]).tarifaBase;
const PERSONALIZADA = {
  noAplica: noAplicaPersonalizada,
  categoria: categoriaPersonalizada,
  magnitudes: [
    { id: 'aCobrar', titulo: '`tarifaPersonalizada.aCobrar`', precio: 'aCobrar', usado: (d) => mapa(d.tarifaPersonalizada).aCobrar },
    { id: 'aPagar', titulo: '`tarifaPersonalizada.aPagar`', precio: 'aPagar', usado: (d) => mapa(d.tarifaPersonalizada).aPagar },
    { id: 'baseCliente', titulo: '`valores.cliente.tarifaBase`', precio: 'aCobrar', usado: base('cliente'), mult: 'multiplicadorCliente' },
    { id: 'baseChofer', titulo: '`valores.chofer.tarifaBase`', precio: 'aPagar', usado: base('chofer'), mult: 'multiplicadorChofer' },
  ],
};
const GENERAL = {
  noAplica: noAplicaGeneral,
  categoria: categoriaGeneral,
  magnitudes: [
    { id: 'baseCliente', titulo: '`valores.cliente.tarifaBase`', precio: 'valor', usado: base('cliente'), mult: 'multiplicadorCliente' },
  ],
};

// ── Comparación ─────────────────────────────────────────────────────────────────────

function coincide(usado, precio, mult) {
  if (Math.abs(usado - precio) <= TOLERANCIA) return true;
  return esNumero(mult) && Math.abs(usado - precio * mult) <= TOLERANCIA;
}

function precioDe(familia, version, op, m) {
  const c = familia.categoria(version, op);
  if (c.motivo) return c;
  return esNumero(c.valor[m.precio]) ? { valor: c.valor[m.precio] } : { motivo: 'precio no numérico' };
}

function comparar(familia, op, m) {
  const no = (motivo) => ({ cruce: NO_COMPARABLE, motivo, otras: [] });
  const motivo = familia.noAplica(op);
  if (motivo) return no(motivo);
  if (!op.fecha) return no('ninguna versión rige en la fecha');
  const usado = m.usado(op.data);
  const mult = m.mult ? op.data[m.mult] : undefined;
  if (!esNumero(usado)) return no('operación sin precio usado');
  if (mult === 0) return no('multiplicador 0');
  const reg = precioDe(familia, op.reg, op, m);
  const fecha = precioDe(familia, op.fecha, op, m);
  if (reg.motivo || fecha.motivo) {
    if (op.reg === op.fecha || reg.motivo === fecha.motivo) return no(`${reg.motivo} (en las dos)`);
    return no([reg.motivo && `registrada ${reg.motivo}`, fecha.motivo && `de por fecha ${fecha.motivo}`].filter(Boolean).join(', '));
  }
  const conReg = coincide(usado, reg.valor, mult);
  const conFecha = coincide(usado, fecha.valor, mult);
  const cruce = conReg ? (conFecha ? LAS_DOS : SOLO_REG) : conFecha ? SOLO_FECHA : NINGUNA;
  const otras = cruce !== NINGUNA ? [] : op.reg.linaje.filter((v) => {
    if (v === op.reg || v === op.fecha) return false;
    const p = precioDe(familia, v, op, m);
    return !p.motivo && coincide(usado, p.valor, mult);
  });
  return { cruce, motivo: null, otras, usado, precioReg: reg.valor, precioFecha: fecha.valor };
}

/** Conteos de una población, por magnitud. */
function cruzar(familia, ops) {
  return familia.magnitudes.map((m) => {
    const r = { id: m.id, titulo: m.titulo, total: ops.length, cruces: {}, motivos: {}, conMultiplicador: 0,
      ninguna: { conOtra: 0, anterior: 0, entre: 0, posterior: 0, laDelDiaDeCarga: 0, sinOtra: 0 } };
    for (const c of CRUCES) r.cruces[c] = 0;
    for (const op of ops) {
      const x = comparar(familia, op, m);
      r.cruces[x.cruce]++;
      if (x.motivo) contar(r.motivos, x.motivo);
      if (m.mult && !x.motivo && op.data[m.mult] !== 1) r.conMultiplicador++;
      if (x.cruce !== NINGUNA) continue;
      const min = Math.min(op.reg.n, op.fecha.n), max = Math.max(op.reg.n, op.fecha.n);
      r.ninguna[x.otras.length ? 'conOtra' : 'sinOtra']++;
      if (x.otras.some((v) => v.n < min)) r.ninguna.anterior++;
      if (x.otras.some((v) => v.n > min && v.n < max)) r.ninguna.entre++;
      if (x.otras.some((v) => v.n > max)) r.ninguna.posterior++;
      if (op.carga && x.otras.includes(op.carga)) r.ninguna.laDelDiaDeCarga++;
    }
    r.comparables = r.total - r.cruces[NO_COMPARABLE];
    r.conRegistrada = r.cruces[SOLO_REG] + r.cruces[LAS_DOS];
    return r;
  });
}

function mdCruce(rs) {
  const fila = (nombre, de) => [nombre, ...rs.map((r) => miles(de(r)))];
  const md = tabla(['El precio usado coincide', ...rs.map((r) => r.titulo)], [
    ...CRUCES.map((c) => fila(c, (r) => r.cruces[c])),
    fila('total', (r) => r.total),
    fila('de "con ninguna": coincide otra versión del mismo linaje', (r) => r.ninguna.conOtra),
    fila('— anterior a las dos', (r) => r.ninguna.anterior),
    fila('— entre las dos', (r) => r.ninguna.entre),
    fila('— posterior a las dos', (r) => r.ninguna.posterior),
    fila('— la que regía el día de la carga', (r) => r.ninguna.laDelDiaDeCarga),
    fila('de "con ninguna": ninguna versión coincide', (r) => r.ninguna.sinOtra),
  ], ['---', ...rs.map(() => '---:')]);
  md.push('', 'Una operación puede coincidir con más de una de las otras versiones: esas filas no suman.', '');
  for (const r of rs) {
    md.push(`- ${r.titulo}, motivos de no comparable: ${enLinea(r.motivos)}.` +
      (r.id.startsWith('base') ? ` Comparables con multiplicador distinto de 1: ${miles(r.conMultiplicador)}.` : ''));
  }
  md.push('');
  return md;
}

/** Cuándo se cargaron, respecto del intervalo de la versión registrada. */
function porCarga(ops) {
  const r = {};
  for (const op of ops) {
    contar(r, !op.diaCarga ? 'sin instante de carga' : op.carga === op.reg ? 'la registrada regía el día de la carga'
      : op.carga === op.fecha ? 'el día de la carga ya regía la de por fecha' : 'el día de la carga regía otra');
  }
  return r;
}

function vivas(ops, hoy) {
  const v = ops.filter((o) => esViva(o.data, hoy));
  return { total: ops.length, vivas: v.length,
    clienteLibre: v.filter((o) => !ladosLiquidados(o.data.estado).cliente && mapa(o.data.estado).proformaCl !== true).length };
}

// ── Sección 0: orden o índice ───────────────────────────────────────────────────────

function verificarOrden(linajes, ops) {
  const v = { secciones: 0, seccionesOrdenEsPosicion: 0, categorias: 0, categoriasOrdenEsPosicion: 0, ordenesRepetidos: 0 };
  for (const version of linajes.flat()) {
    const secciones = lista(version.data.secciones);
    const anotar = (xs, clave) => xs.forEach((x, i) => {
      v[clave]++;
      if (mapa(x).orden === i + 1) v[`${clave}OrdenEsPosicion`]++;
      if (xs.findIndex((y) => mapa(y).orden === mapa(x).orden) !== i) v.ordenesRepetidos++;
    });
    anotar(secciones, 'secciones');
    for (const s of secciones) anotar(lista(mapa(s).categorias), 'categorias');
  }
  const lecturas = {
    orden: (xs, n) => lista(xs).find((x) => mapa(x).orden === n),
    'índice desde 0': (xs, n) => lista(xs)[n],
    'posición desde 1': (xs, n) => lista(xs)[n - 1],
  };
  const conDatos = ops.filter((o) => !noAplicaPersonalizada(o));
  const r = Object.entries(lecturas).map(([nombre, leer]) => {
    const x = { nombre, resuelve: 0, nombreCoincide: 0 };
    for (const o of conDatos) {
      const tp = o.data.tarifaPersonalizada;
      const cat = leer(mapa(leer(o.reg.data.secciones, Number(tp.seccion))).categorias, Number(tp.categoria));
      if (!cat) continue;
      x.resuelve++;
      if (normNombre(cat.nombre) === normNombre(tp.nombre)) x.nombreCoincide++;
    }
    return x;
  });
  return { versiones: v, operaciones: conDatos.length, lecturas: r };
}

// ── A3 y A4 ─────────────────────────────────────────────────────────────────────────

/** Pares de versiones de un cliente con operaciones intercaladas por el instante de carga. */
function usosSimultaneos(ops) {
  const cargas = ops.filter((o) => o.msCarga !== null).sort((a, b) => a.msCarga - b.msCarga);
  const porVersion = Object.create(null);
  for (const o of cargas) (porVersion[o.reg.n] ||= []).push(o);
  const ns = Object.keys(porVersion).map(Number).sort((a, b) => a - b);
  const pares = [];
  ns.forEach((i, k) => ns.slice(k + 1).forEach((j) => {
    const inicio = porVersion[j][0].msCarga;
    const fin = porVersion[i][porVersion[i].length - 1].msCarga;
    if (inicio > fin) return;
    const enPeriodo = cargas.filter((o) => (o.reg.n === i || o.reg.n === j) && o.msCarga >= inicio && o.msCarga <= fin);
    const dias = Object.create(null);
    for (const o of enPeriodo) (dias[o.diaCarga] ||= {})[o.reg.n] = true;
    pares.push({ i, j, desde: diaAR(inicio), hasta: diaAR(fin),
      deI: enPeriodo.filter((o) => o.reg.n === i).length, deJ: enPeriodo.filter((o) => o.reg.n === j).length,
      cambios: enPeriodo.filter((o, x) => x > 0 && enPeriodo[x - 1].reg !== o.reg).length,
      diasConLasDos: Object.values(dias).filter((d) => d[i] && d[j]).length });
  }));
  return { sinInstante: ops.length - cargas.length, pares };
}

/** Compara la estructura (orden y nombre) y los precios de dos versiones consecutivas. */
function compararVersiones(a, b) {
  const r = { agregadas: 0, quitadas: 0, renombradas: 0, soloEscritura: 0, secAgregadas: 0, secQuitadas: 0, secRenombradas: 0,
    conservadas: 0, categoriasAntes: 0, categoriasDespues: 0, preciosCambiados: 0, detalle: [] };
  const sa = lista(a.data.secciones), sb = lista(b.data.secciones);
  const cuenta = (ss) => ss.reduce((n, s) => n + lista(mapa(s).categorias).length, 0);
  r.categoriasAntes = cuenta(sa);
  r.categoriasDespues = cuenta(sb);
  const buscar = (xs, orden) => xs.find((x) => mapa(x).orden === orden);
  const texto = (v) => String(v ?? '');
  /** 'igual', 'soloEscritura' (mayúsculas o espacios) o 'renombrada'. */
  const nombre = (x, y) => (texto(x) === texto(y) ? 'igual' : normNombre(x) === normNombre(y) ? 'soloEscritura' : 'renombrada');
  for (const s of sa) {
    const t = buscar(sb, s.orden);
    if (!t) {
      r.secQuitadas++;
      r.quitadas += lista(s.categorias).length;
      r.detalle.push(`sección ${s.orden} "${texto(s.descripcion)}" quitada`);
      continue;
    }
    const comparada = nombre(s.descripcion, t.descripcion);
    if (comparada === 'renombrada') r.secRenombradas++;
    if (comparada === 'soloEscritura') r.soloEscritura++;
    if (comparada !== 'igual') r.detalle.push(`sección ${s.orden}: "${texto(s.descripcion)}" → "${texto(t.descripcion)}"`);
    for (const c of lista(s.categorias)) {
      const d = buscar(lista(t.categorias), c.orden);
      if (!d) { r.quitadas++; r.detalle.push(`${s.orden}.${c.orden} "${c.nombre}" quitada`); continue; }
      const n = nombre(c.nombre, d.nombre);
      if (n === 'renombrada') r.renombradas++; else r.conservadas++;
      if (n === 'soloEscritura') r.soloEscritura++;
      if (n !== 'igual') r.detalle.push(`${s.orden}.${c.orden}: "${c.nombre}" → "${d.nombre}"`);
      if (c.aCobrar !== d.aCobrar || c.aPagar !== d.aPagar) r.preciosCambiados++;
    }
    for (const d of lista(t.categorias)) {
      if (!buscar(lista(s.categorias), d.orden)) { r.agregadas++; r.detalle.push(`${s.orden}.${d.orden} "${d.nombre}" agregada`); }
    }
  }
  for (const t of sb) {
    if (buscar(sa, t.orden)) continue;
    r.secAgregadas++;
    r.agregadas += lista(t.categorias).length;
    r.detalle.push(`sección ${t.orden} "${texto(t.descripcion)}" agregada`);
  }
  const km = (v) => estable([v.data.adKmboolean === true, mapa(v.data.adicionales),
    lista(v.data.secciones).map((s) => lista(s.categorias).map((c) => [mapa(c.adicionalKmACobrar), mapa(c.adicionalKmAPagar)]))]);
  r.cambioKm = km(a) !== km(b);
  const estructura = r.agregadas + r.quitadas + r.renombradas + r.secAgregadas + r.secQuitadas + r.secRenombradas;
  r.resultado = estructura ? 'cambió la estructura'
    : r.preciosCambiados ? 'sólo los precios' : r.cambioKm ? 'sólo el adicional de km' : 'sin cambios';
  return r;
}

// ── Medición ────────────────────────────────────────────────────────────────────────

module.exports = {
  id: 'm11-personalizadas',
  titulo: 'M11 — Las Personalizadas: qué precio usaron las operaciones posteriores al reemplazo',

  async medir({ lectura }) {
    const hoy = hoyArgentina();
    const pers = await leerLinajes(lectura, 'PersCliente', (d) => String(d.idCliente));
    const gral = await leerLinajes(lectura, 'GralCliente', () => 'general');
    const ops = await lectura.coleccionCompleta(DATOS + 'operaciones');
    const refsPers = referencias(ops, pers.porId);
    const refsGral = referencias(ops, gral.porId);
    const en = (refs, pos) => refs.filter((o) => o.pos === pos);
    const md = [];
    const det = [];
    const json = {};

    // ── Poblaciones
    const a1 = en(refsPers, 'después del fin');
    const a2 = en(refsPers, 'dentro');
    const a5 = en(refsGral, 'después del fin');
    const contraste = (n, esperado) => (n === esperado ? 'coincide con M5-1' : `NO COINCIDE con M5-1, que dio ${miles(esperado)}`);
    md.push(`**Posteriores al reemplazo: ${miles(a1.length)} de Personalizada (${contraste(a1.length, ESPERADAS.personalizada)}) y ` +
      `${miles(a5.length)} de la General de cliente (${contraste(a5.length, ESPERADAS.general)}).**`, '');
    md.push(`Sobre las ${miles(ops.length)} operaciones, sin descartar ninguna. Las que referencian por \`cliente.idTarifa\` una versión de cada familia, ` +
      'según la `fecha` de la operación contra el intervalo de esa versión:', '');
    md.push(...tabla(['`fecha` de la operación', 'Personalizada', 'General de cliente'], [
      ...POSICIONES.map((p) => [p, miles(en(refsPers, p).length), miles(en(refsGral, p).length)]),
      ['total', miles(refsPers.length), miles(refsGral.length)],
    ], ['---', '---:', '---:']), '');
    json.poblaciones = {};
    for (const p of POSICIONES) json.poblaciones[p] = { personalizada: en(refsPers, p).length, general: en(refsGral, p).length };

    // ── 0
    const o = verificarOrden(pers.linajes, refsPers);
    const [porOrdenR, desde0, desde1] = o.lecturas;
    const posicional = o.versiones.secciones === o.versiones.seccionesOrdenEsPosicion &&
      o.versiones.categorias === o.versiones.categoriasOrdenEsPosicion;
    md.push('### 0 — `seccion` y `categoria`: ¿orden o índice?', '',
      `Sobre las ${miles(o.operaciones)} operaciones personalizadas con sección y categoría, contra la versión registrada. "El nombre coincide": ` +
        'el de la categoría encontrada es `tarifaPersonalizada.nombre`, sin mirar mayúsculas ni espacios.', '',
      ...tabla(['Lectura', 'Encuentra una categoría', 'El nombre coincide'],
        o.lecturas.map((x) => [x.nombre, miles(x.resuelve), miles(x.nombreCoincide)]), ['---', '---:', '---:']), '',
      `En las versiones, \`orden\` es la posición desde 1 en ${miles(o.versiones.seccionesOrdenEsPosicion)} de ${miles(o.versiones.secciones)} secciones y ` +
        `${miles(o.versiones.categoriasOrdenEsPosicion)} de ${miles(o.versiones.categorias)} categorías. Órdenes repetidos: ${miles(o.versiones.ordenesRepetidos)}.`, '',
      porOrdenR.nombreCoincide > desde0.nombreCoincide && porOrdenR.nombreCoincide >= desde1.nombreCoincide
        ? `**Son el \`orden\`${posicional ? ', que en todas las versiones es también la posición desde 1' : ''}.** No son el índice desde 0.`
        : '**Los datos NO confirman que sean el `orden`, y las tablas que siguen lo suponen.**', '');
    json.orden = o;

    // ── A1 y A2
    const rA1 = cruzar(PERSONALIZADA, a1);
    const rA2 = cruzar(PERSONALIZADA, a2);
    const cargaA1 = porCarga(a1);
    md.push('### A1 — Las posteriores al reemplazo', '',
      `Población: las ${miles(a1.length)} de Personalizada con \`fecha\` posterior al día del reemplazo. Tolerancia: un centavo. En \`tarifaBase\` se acepta el precio ` +
        'solo o por el multiplicador, porque la app vieja lo multiplica al cerrar.', '',
      ...mdCruce(rA1), `Según el día de carga (el instante de \`idOperacion\`): ${enLinea(cargaA1)}.`, '');
    const tasa = (r) => (r.comparables ? r.conRegistrada / r.comparables : 0);
    const controlOk = tasa(rA2[0]) >= MINIMO_CONTROL;
    md.push('### A2 — Control: las que caen dentro del intervalo', '',
      `Población: las ${miles(a2.length)} con \`fecha\` dentro del intervalo. Ahí la registrada y la de por fecha son la misma versión, así que sólo puede dar "con las dos", ` +
        '"con ninguna" o "no comparable".', '',
      ...mdCruce(rA2),
      `Coinciden con la registrada, sobre las comparables: ${rA2.map((r) => `${r.titulo} ${porcentaje(r.conRegistrada, r.comparables)}`).join('; ')}.`, '',
      controlOk ? `**El control da: \`aCobrar\` coincide en el ${porcentaje(rA2[0].conRegistrada, rA2[0].comparables)} de las comparables (mínimo fijado, 90 %).** ` +
          'Una magnitud por debajo de ese mínimo no se puede leer en A1.'
        : '**El control NO da: `aCobrar` coincide en menos del 90 % de las comparables. El resultado de A1 no vale.**', '');
    const otrasPos = {};
    for (const p of ['antes del inicio', 'el mismo día del fin']) otrasPos[p] = cruzar(PERSONALIZADA, en(refsPers, p));
    md.push('Fuera de A1 y A2, `tarifaPersonalizada.aCobrar`: ' + Object.entries(otrasPos).map(([p, rs]) =>
      `${p} (${miles(rs[0].total)}) — ${enLinea(rs[0].cruces)}`).join('. ') + '.', '');
    Object.assign(json, { a1: rA1, a1PorCarga: cargaA1, a2: rA2, a2ControlOk: controlOk, fueraDeA1A2: otrasPos });

    // ── A3 y A4
    md.push('### A3 — Por cliente', '',
      `Población: las ${miles(refsPers.length)} operaciones que referencian una Personalizada. Las versiones van numeradas por instante. "Primera" y "última" son por \`fecha\` del viaje. ` +
        '"Editada" = la versión tiene `fechaActualizacion`: se modificó en el lugar, sin versión nueva, y su precio anterior no quedó guardado.', '');
    const filasA3 = [], filasUso = [], filasA4 = [];
    json.a3 = [];
    json.a4 = [];
    det.push('### Etiquetas de cliente', '', ...tabla(['Cliente', 'idCliente'], pers.linajes.map((l, i) => [etiqueta(i), l[0].data.idCliente])), '');
    const detVersiones = [], detA4 = [];
    pers.linajes.forEach((linaje, i) => {
      const cli = etiqueta(i);
      const delCliente = refsPers.filter((x) => x.reg.linaje === linaje);
      const cliente = { cliente: cli, versiones: [], simultaneos: usosSimultaneos(delCliente) };
      for (const v of linaje) {
        const suyas = delCliente.filter((x) => x.reg === v);
        const dias = suyas.map((x) => x.dia).filter(Boolean).sort();
        const secciones = lista(v.data.secciones);
        const f = { version: v.n + 1, desde: v.desde, hasta: v.hasta, primera: dias[0] || null, ultima: dias[dias.length - 1] || null,
          posiciones: {}, secciones: secciones.length, categorias: secciones.map((s) => lista(mapa(s).categorias).length),
          editada: !!v.data.fechaActualizacion };
        for (const p of POSICIONES) f.posiciones[p] = en(suyas, p).length;
        cliente.versiones.push(f);
        filasA3.push([`Cliente ${cli}`, `${f.version} de ${linaje.length}`, f.desde, f.hasta || 'vigente', f.primera, f.ultima,
          ...POSICIONES.map((p) => miles(f.posiciones[p])), `${f.secciones} (${f.categorias.join(' + ') || '0'})`, f.editada ? 'sí' : 'no']);
        for (const s of secciones) for (const c of lista(mapa(s).categorias)) {
          detVersiones.push([cli, f.version, v.idTarifa, instanteAR(v.ms), v.origen, s.orden, s.descripcion, c.orden, c.nombre, plata(c.aCobrar), plata(c.aPagar)]);
        }
      }
      for (const p of cliente.simultaneos.pares) {
        filasUso.push([`Cliente ${cli}`, `${p.i + 1} y ${p.j + 1}`, p.desde, p.hasta, miles(p.deI), miles(p.deJ), miles(p.cambios), miles(p.diasConLasDos)]);
      }
      linaje.slice(1).forEach((v, k) => {
        const { detalle, ...r } = compararVersiones(linaje[k], v);
        json.a4.push({ cliente: cli, de: k + 1, a: k + 2, ...r });
        filasA4.push([`Cliente ${cli}`, `${k + 1} → ${k + 2}`, r.resultado, `${r.secAgregadas} / ${r.secQuitadas} / ${r.secRenombradas}`,
          `${r.agregadas} / ${r.quitadas} / ${r.renombradas}`, `${r.conservadas} de ${r.categoriasAntes}`, r.categoriasDespues, r.preciosCambiados,
          r.cambioKm ? 'sí' : 'no', r.soloEscritura]);
        for (const d of detalle) detA4.push([cli, `${k + 1} → ${k + 2}`, d]);
      });
      json.a3.push(cliente);
    });
    md.push(...tabla(['Cliente', 'Versión', 'Inicio', 'Fin', 'Primera', 'Última', 'Dentro', 'Antes', 'Mismo día del fin', 'Después', 'Sin fecha', 'Secciones (categorías)', 'Editada'],
      filasA3, ['---', '---', '---', '---', '---', '---', '---:', '---:', '---:', '---:', '---:', '---', '---']), '');
    const sinInstante = json.a3.reduce((n, c) => n + c.simultaneos.sinInstante, 0);
    md.push('**Dos versiones en uso a la vez, por la fecha de carga.** Hay superposición si alguna operación con la versión más nueva se cargó antes que la última con la más vieja. ' +
      '"Cambios" = veces que, en orden de carga, se pasa de una a la otra dentro del período: 1 o 2 es una operación suelta; muchos, uso simultáneo sostenido. ' +
      `Sin instante de carga y fuera de este cuadro: ${miles(sinInstante)}.`, '');
    md.push(...(filasUso.length ? tabla(['Cliente', 'Versiones', 'Desde (carga)', 'Hasta (carga)', 'Ops. de la vieja', 'Ops. de la nueva', 'Cambios', 'Días con las dos'],
      filasUso, ['---', '---', '---', '---', '---:', '---:', '---:', '---:']) : ['Ningún cliente tiene versiones intercaladas.']), '');
    const resumenA4 = {};
    for (const x of json.a4) contar(resumenA4, x.resultado);
    md.push('### A4 — Entre versiones consecutivas', '',
      `Población: ${miles(json.a4.length)} pares de versiones consecutivas de ${miles(pers.linajes.length)} clientes. Identidad por orden y nombre; un nombre que sólo difiere en mayúsculas ` +
        `o espacios cuenta como el mismo y va en la última columna. Resultado: ${enLinea(resumenA4)}.`, '',
      ...(filasA4.length ? tabla(['Cliente', 'Versiones', 'Qué cambió', 'Secciones agregadas / quitadas / renombradas', 'Categorías agregadas / quitadas / renombradas',
        'Categorías que se conservan', 'Categorías después', 'Con otro precio', 'Cambió el adicional de km', 'Sólo escritura'],
      filasA4, ['---', '---', '---', '---', '---', '---', '---:', '---:', '---', '---:']) : ['Sin pares.']), '');

    // ── A5
    const clientesA5 = Object.create(null);
    const mesesA5 = {};
    for (const x of a5) {
      contar(clientesA5, String(mapa(x.data.cliente).idCliente));
      contar(mesesA5, x.dia.slice(0, 7));
    }
    const topA5 = Object.entries(clientesA5).sort((a, b) => b[1] - a[1]);
    const dentroGral = en(refsGral, 'dentro');
    const aplicables = [...a5, ...dentroGral].filter((x) => !noAplicaGeneral(x));
    const conCategoria = aplicables.filter((x) => !catOrdenDe(x).motivo).length;
    const rA5 = cruzar(GENERAL, a5);
    const rControl5 = cruzar(GENERAL, dentroGral);
    const confiable = conCategoria >= aplicables.length * MINIMO_CATEGORIA && tasa(rControl5[0]) >= MINIMO_CONTROL;
    const cargaA5 = porCarga(a5);
    md.push('### A5 — Las de la General de cliente posteriores al reemplazo', '',
      `Población: las ${miles(a5.length)} con \`fecha\` posterior al día del reemplazo. Son de **${miles(topA5.length)} clientes distintos**. ` +
        `Por cliente, de mayor a menor: ${topA5.map(([, n], i) => `G${i + 1} ${miles(n)}`).join(', ') || '—'}.`, '',
      `Por mes de \`fecha\`: ${Object.keys(mesesA5).sort().map((k) => `${k} ${miles(mesesA5[k])}`).join(', ') || '—'}.`, '',
      `Según el día de carga: ${enLinea(cargaA5)}.`, '',
      `La categoría (vehículo con dominio igual a \`patenteChofer\` → \`catOrden\` → \`cargasGenerales[].orden\`) se obtiene en ${miles(conCategoria)} de las ${miles(aplicables.length)} ` +
        `operaciones que usan la General, de estas más las que caen dentro del intervalo. Control sobre las ${miles(dentroGral.length)} de adentro: ` +
        `\`tarifaBase\` coincide con la registrada en ${porcentaje(rControl5[0].conRegistrada, rControl5[0].comparables)} de las ${miles(rControl5[0].comparables)} comparables.`, '');
    if (confiable) md.push(...mdCruce(rA5));
    else {
      md.push('**La comparación de precio no es confiable** (hace falta la categoría en el 95 % y el control en el 90 %): acá va sólo la distribución, y el cruce queda en el detalle.', '');
      det.push('### A5 — Cruce de precio, NO confiable', '', ...mdCruce(rA5));
    }
    det.push('### A5 — Clientes', '', ...tabla(['Cliente', 'idCliente', 'Operaciones'], topA5.map(([id, n], i) => [`G${i + 1}`, id, n])), '');
    json.a5 = { clientes: topA5.length, porCliente: topA5.map(([, n]) => n), porMes: mesesA5, porCarga: cargaA5, aplicables: aplicables.length, conCategoria,
      confiable, cruce: confiable ? rA5 : null, control: rControl5 };

    // ── A6
    json.a6 = { personalizada: vivas(a1, hoy), general: vivas(a5, hoy) };
    md.push('### A6 — Cuántas son vivas', '', 'Viva = no liquidada de los dos lados y no descartada por `fecha` (el criterio de M5). "Lado cliente libre" = viva, sin liquidar al cliente y sin proforma de cliente.', '',
      ...tabla(['Población', 'Operaciones', 'Vivas', 'Con el lado cliente libre'], [
        ['Personalizada, posteriores al reemplazo', ...Object.values(json.a6.personalizada).map(miles)],
        ['General de cliente, posteriores al reemplazo', ...Object.values(json.a6.general).map(miles)],
      ], ['---', '---:', '---:', '---:']), '');

    // ── Detalle
    det.push('### A3 — Versiones con sus categorías', '', ...tabla(['Cliente', 'Versión', 'idTarifa', 'Instante', 'Origen', 'Sección', 'Descripción', 'Categoría', 'Nombre', 'aCobrar', 'aPagar'], detVersiones), '');
    det.push('### A4 — Cambios de estructura', '', ...(detA4.length ? tabla(['Cliente', 'Versiones', 'Cambio'], detA4) : ['- Ninguno.']), '');
    const filaOp = (familia) => (x) => {
      const tp = mapa(x.data.tarifaPersonalizada);
      const celdas = familia.magnitudes.map((m) => {
        const c = comparar(familia, x, m);
        return c.motivo ? `${NO_COMPARABLE}: ${c.motivo}`
          : `${plata(c.usado)} (reg. ${plata(c.precioReg)}, fecha ${plata(c.precioFecha)}): ${c.cruce}` + (c.otras.length ? `; coincide v${c.otras.map((v) => v.n + 1).join(', v')}` : '');
      });
      return [x.id, x.data.idOperacion, x.data.fecha, x.diaCarga, mapa(x.data.cliente).idCliente, `v${x.reg.n + 1} (${x.reg.idTarifa})`,
        x.fecha ? `v${x.fecha.n + 1} (${x.fecha.idTarifa})` : '—', familia === PERSONALIZADA ? `${tp.seccion}.${tp.categoria} ${tp.nombre ?? ''}` : catOrdenDe(x).valor, ...celdas];
    };
    const encabezado = (familia) => ['Doc', 'idOperacion', 'fecha', 'Día de carga', 'idCliente', 'Registrada', 'De por fecha', 'Categoría', ...familia.magnitudes.map((m) => m.titulo)];
    det.push('### A1 — Operación por operación', '', ...tabla(encabezado(PERSONALIZADA), a1.map(filaOp(PERSONALIZADA))), '');
    det.push('### A2 — Las que no coinciden con la registrada (`aCobrar`)', '', ...tabla(encabezado(PERSONALIZADA),
      a2.filter((x) => comparar(PERSONALIZADA, x, PERSONALIZADA.magnitudes[0]).cruce === NINGUNA).map(filaOp(PERSONALIZADA))), '');
    det.push('### A5 — Operación por operación', '', ...tabla(encabezado(GENERAL), a5.map(filaOp(GENERAL))), '');

    return { resumenMd: md, detalleMd: det, resumenJson: json };
  },
};
