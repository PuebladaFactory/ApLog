'use strict';

/**
 * Mediciones de SOLO LECTURA sobre la copia de Vantruck.
 *
 *   node medir.js --proyecto vantruck-logistics --credencial <ruta absoluta a la clave> [--solo <id>]
 *
 * --solo <id> corre una sola medición. Falla antes de leer si el id no existe o si esa medición
 * declara `dependeDe` (lee los `datos` de otra). Para la compuerta de 1.1b del runbook:
 * `--solo inventario`, que no falla sobre una base con `Vantruck/datos` vacío.
 *
 * Guardas, todas ANTES de inicializar Firebase (firebase-admin se carga recién después):
 *   - --proyecto y --credencial son obligatorios; la ruta de la clave es absoluta y está
 *     FUERA del repo.
 *   - Aborta si el proyecto pedido o el de la credencial es `pf-logistics` (producción).
 *   - Aborta si el proyecto de la credencial no es el pedido.
 *   - Aborta si FIRESTORE_EMULATOR_HOST está definida (mediría el emulador, no la copia).
 *
 * Solo lectura: las mediciones reciben la fachada de lib/lectura.js, el único archivo que
 * ve el objeto Firestore, y no tienen acceso a ninguna API de escritura.
 *
 * Punto de extensión: agregar un módulo en mediciones/ y sumarlo a MEDICIONES. Cada módulo
 * exporta { id, titulo, dependeDe?, medir(ctx) } y devuelve { resumenMd, detalleMd, resumenJson, datos? };
 * `ctx.resultados[id]` tiene los `datos` de las mediciones anteriores. Una medición que los lee
 * lo declara en `dependeDe` (ids), y entonces no se puede correr con `--solo`.
 */

const fs = require('node:fs');
const path = require('node:path');

const PROYECTO_PROHIBIDO = 'pf-logistics';
const RAIZ_REPO = path.resolve(__dirname, '..', '..');
const DIR_SALIDA = path.join(__dirname, 'salida');

const MEDICIONES = [
  require('./mediciones/inventario'),
  require('./mediciones/formas'),
  require('./mediciones/dominios'),
  require('./mediciones/m2-1-fechas'),
  require('./mediciones/m2-2-tarifas'),
  require('./mediciones/m2-3-categorias'),
  require('./mediciones/m2-4-legajos'),
  require('./mediciones/m2-5-no-operativo'),
  require('./mediciones/m2-6-operacion-vehiculo'),
  require('./mediciones/m2-7-cuit'),
  require('./mediciones/m2-8-numeradores'),
  require('./mediciones/m3-1-campos-financieros'),
  require('./mediciones/m3-2-saldos'),
  require('./mediciones/m3-3-descuentos'),
  require('./mediciones/m3-4-periodo'),
  require('./mediciones/m3-5-operaciones-fecha'),
  require('./mediciones/m3-6-numeracion'),
  require('./mediciones/m3-7-facturas'),
  require('./mediciones/m3-8-informes-op'),
  require('./mediciones/m4-tarifas-y-total'),
  require('./mediciones/m5-idtarifa-operaciones'),
  require('./mediciones/m6-costuras'),
  require('./mediciones/m7-cruce-liq-infop'),
  require('./mediciones/m8-a15-dobles'),
  require('./mediciones/m9-anulacion'),
  require('./mediciones/m10-referencias'),
  require('./mediciones/m11-personalizadas'),
];

const USO = 'Uso: node medir.js --proyecto <projectId> --credencial <ruta absoluta a la clave> [--solo <id de medición>]';

function abortar(mensaje) {
  console.error(`ABORTADO: ${mensaje}`);
  process.exit(1);
}

function leerArgumentos(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--proyecto' || a === '--credencial' || a === '--solo') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) abortar(`falta el valor de ${a}. ${USO}`);
      args[a.slice(2)] = v;
      i++;
    } else {
      abortar(`argumento desconocido: ${a}. ${USO}`);
    }
  }
  if (!args.proyecto) abortar(`falta --proyecto. ${USO}`);
  if (!args.credencial) abortar(`falta --credencial. ${USO}`);
  return args;
}

/** Guardas previas a cualquier contacto con Firebase. Devuelve la credencial ya leída. */
function verificarGuardas(args) {
  if (args.proyecto === PROYECTO_PROHIBIDO) {
    abortar(`el proyecto ${PROYECTO_PROHIBIDO} es producción: no se mide, ni para leer.`);
  }
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    abortar(`FIRESTORE_EMULATOR_HOST está definida (${process.env.FIRESTORE_EMULATOR_HOST}): se mediría el emulador, no la copia.`);
  }
  if (!path.isAbsolute(args.credencial)) abortar('la ruta de --credencial tiene que ser absoluta.');
  const credencial = path.resolve(args.credencial);
  const relativa = path.relative(RAIZ_REPO, credencial);
  if (!relativa.startsWith('..') && !path.isAbsolute(relativa)) {
    abortar('la clave está dentro del repo. Tiene que vivir fuera y pasarse por ruta.');
  }

  let clave;
  try {
    clave = JSON.parse(fs.readFileSync(credencial, 'utf8'));
  } catch (e) {
    abortar(`no se pudo leer la clave (${e.message}).`);
  }
  if (clave.type !== 'service_account') abortar('la clave no es de una service account.');
  const proyectoClave = clave.project_id;
  if (!proyectoClave) abortar('la clave no tiene project_id.');
  if (proyectoClave === PROYECTO_PROHIBIDO) {
    abortar(`la clave es de ${PROYECTO_PROHIBIDO} (producción): no se mide, ni para leer.`);
  }
  if (proyectoClave !== args.proyecto) {
    abortar(`la clave es del proyecto "${proyectoClave}" y se pidió "${args.proyecto}".`);
  }
  return clave;
}

/** Las mediciones a correr: todas, o la de `--solo` si no depende de otra. Antes de Firebase. */
function elegirMediciones(solo) {
  if (solo === undefined) return MEDICIONES;
  const m = MEDICIONES.find((x) => x.id === solo);
  if (!m) abortar(`--solo: no hay ninguna medición con id "${solo}". Ids: ${MEDICIONES.map((x) => x.id).join(', ')}.`);
  if (m.dependeDe && m.dependeDe.length) {
    abortar(`--solo: "${solo}" depende de resultados de ${m.dependeDe.map((d) => `"${d}"`).join(', ')} y no se corre sola. ` +
      'Corré la tanda completa (sin --solo).');
  }
  return [m];
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  const aCorrer = elegirMediciones(args.solo);
  const clave = verificarGuardas(args);

  // Recién acá se carga firebase-admin: ninguna guarda depende de él.
  const { initializeApp, cert, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const { crearLectura } = require('./lib/lectura');
  const { crearInforme } = require('./lib/informe');

  const app = initializeApp({ credential: cert(clave), projectId: clave.project_id }, 'mediciones');
  const lectura = crearLectura(getFirestore(app));

  const inicio = new Date();
  const t0 = Date.now();
  const informe = crearInforme({ proyecto: clave.project_id, inicio, solo: args.solo || null });
  const resultados = {};

  console.log(`Midiendo ${clave.project_id} (solo lectura)${args.solo ? `, sólo ${args.solo}` : ''}…`);
  try {
    for (const m of aCorrer) {
      const tm = Date.now();
      process.stdout.write(`  ${m.titulo}… `);
      const r = await m.medir({ lectura, resultados });
      const duracionMs = Date.now() - tm;
      console.log(`${(duracionMs / 1000).toFixed(1)} s`);
      resultados[m.id] = r.datos;
      informe.agregarSeccion({ id: m.id, titulo: m.titulo, resumenMd: r.resumenMd, detalleMd: r.detalleMd, resumenJson: r.resumenJson, duracionMs });
      if (m.id === 'inventario') {
        informe.meta.totalDocumentos = r.datos.totalDocumentos;
        informe.meta.totalEsperado = r.datos.totalEsperado;
      }
    }
  } finally {
    await deleteApp(app);
  }

  informe.meta.duracionMs = Date.now() - t0;
  informe.meta.lecturas = { ...lectura.contadores };
  const rutas = informe.escribir(DIR_SALIDA);

  const inv = resultados.inventario;
  console.log('');
  if (inv) {
    console.log(`Total de documentos: ${inv.totalDocumentos} (esperado ${inv.totalEsperado}: ${inv.totalDocumentos === inv.totalEsperado ? 'coincide' : 'NO coincide'})`);
    console.log(`Colecciones medidas: ${inv.colecciones.length}`);
    const enDatos = inv.colecciones.filter((c) => c.ambito === 'datos');
    console.log(`Bajo Vantruck/datos: ${enDatos.length} colecciones, ${enDatos.reduce((s, c) => s + c.conteo, 0)} documentos`);
  }
  console.log(`Lecturas: ${JSON.stringify(lectura.contadores)}`);
  console.log(`Duración total: ${(informe.meta.duracionMs / 1000).toFixed(1)} s`);
  console.log('Salida:');
  for (const r of Object.values(rutas)) console.log(`  ${r}`);
}

main().catch((e) => {
  console.error('ERROR:', e && e.stack ? e.stack : e);
  process.exit(1);
});
