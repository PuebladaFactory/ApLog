/**
 * Script de verificación contra el emulador de Firestore + Auth: la colección
 * 'comprobantesExternos' (frente comprobantes y pagos a proveedores externos,
 * B4a) contra firestore.rules, 4 acciones x 5 roles = 20 celdas. Molde:
 * test-proveedores-externos-rules.mjs (B3).
 *
 * Qué prueba y qué no: la rama 'finanzas' de permitido() ya la cubre
 * test-matriz-permisos-rules.mjs contra matriz-esperada.json, que está indexada
 * por MÓDULO. Lo que ese test no puede ver es que esta colección esté mapeada a
 * 'finanzas' en moduloDe(): sin esa entrada la colección queda denegada por
 * defecto para todos los roles, dev incluido. Esa entrada es lo único que ata la
 * colección a su módulo, y esto es lo que la prueba.
 *
 * Matriz esperada (ESPERADO, más abajo), la de 'finanzas', igual que
 * movimientosFin y proveedoresExternos:
 *   - dev, admin: las cuatro acciones.
 *   - demo: sólo leer.
 *   - manager, user: ninguna.
 *
 * Cada acción es la operación real de Firestore: leer = get, crear = set sobre
 * un id nuevo, editar = update sobre un doc sembrado, eliminar = delete sobre un
 * doc sembrado (uno por rol, para que un delete permitido no le saque el doc al
 * rol siguiente).
 *
 * Diferencia con el molde (test-asignaciones-rules.mjs): los docs que se leen,
 * editan y eliminan se siembran con el Admin SDK, no por el cliente. Dos
 * razones: 'user' no escribe en 'finanzas' (no hay un rol "como en la app" que
 * siembre sin ser también rol bajo prueba), y si la entrada de moduloDe()
 * faltara, una siembra por el cliente abortaría la corrida en vez de mostrar la
 * denegación celda por celda, que es justamente lo que hay que ver.
 *
 * Setup por rol: después de setear el Custom Claim se decodifica el ID token y
 * se afirma que trae el `role` pedido; si no, aborta. Para un rol con todo
 * denegado (manager, user) es la única evidencia de que un rechazo significa
 * "denegó la regla" y no "el rol no llegó al token".
 *
 * Aislamiento: cada corrida usa un id propio (timestamp + 8 hex de un UUID) en
 * todos sus documentos y usuarios, y antes de cada celda verifica con el Admin
 * SDK (que no pasa por las reglas) la precondición: `crear` apunta a un
 * documento que no existe (si existiera, Firestore lo evaluaría como update y la
 * celda mediría la rama 'editar'), y `leer`/`editar`/`eliminar` a uno que esta
 * corrida sembró. Si no se cumple, aborta. No limpia lo que dejaron otras
 * corridas: nunca lo toca.
 *
 * Toda la salida va a stdout; el script no escribe archivos.
 *
 * Cómo correrlo, desde la raíz del repo (levanta el emulador de cero y lo
 * apaga al terminar):
 *   firebase emulators:exec --only firestore,auth --project demo "node functions/test-comprobantes-externos-rules.mjs"
 * O, con el emulador ya levantado en otra terminal
 * (firebase emulators:start --only firestore,auth):
 *   node functions/test-comprobantes-externos-rules.mjs
 *
 * Setea el Custom Claim directo vía Admin SDK (sin pasar por syncRoleClaim):
 * alcanza porque permitido() lee request.auth.token.role, no /users/{uid}.
 */

import { randomUUID } from "node:crypto";

import { initializeApp as initAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";

import { initializeApp as initClientApp } from "firebase/app";
import {
  getAuth as getClientAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  getIdToken,
} from "firebase/auth";
import {
  getFirestore as getClientFirestore,
  connectFirestoreEmulator,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";

const PROJECT_ID = "demoapplog";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.GCLOUD_PROJECT = PROJECT_ID;

const ROLES = ["dev", "admin", "manager", "user", "demo"];
const ACCIONES = ["leer", "crear", "editar", "eliminar"];
const TODAS = { leer: true, crear: true, editar: true, eliminar: true };
const NINGUNA = { leer: false, crear: false, editar: false, eliminar: false };

// La rama 'finanzas' de permitido(), escrita como matriz (ver el encabezado).
const ESPERADO = {
  dev: TODAS,
  admin: TODAS,
  user: NINGUNA,
  manager: NINGUNA,
  demo: { ...NINGUNA, leer: true },
};
const CELDAS = ROLES.length * ACCIONES.length;

const ruta = (id) => `Vantruck/datos/comprobantesExternos/${id}`;
// Id de esta corrida: todo documento y todo usuario que el script toca lleva
// este sufijo, así que ninguno puede venir de otra corrida (ver el encabezado).
const sufijo = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const ids = (rol) => ({
  leer: `leer-${sufijo}`,
  crear: `nuevo-${rol}-${sufijo}`,
  editar: `editar-${sufijo}`,
  eliminar: `eliminar-${rol}-${sufijo}`,
});

// Garantía de aislamiento, verificada antes de cada celda con el Admin SDK:
// `crear` apunta a un doc que NO existe; `leer`/`editar`/`eliminar` a uno que
// existe porque esta corrida lo sembró. Si no se cumple, aborta.
async function precondicion(adminDb, accion, path) {
  const existe = (await adminDb.doc(path).get()).exists;
  const debeExistir = accion !== "crear";
  if (existe !== debeExistir) {
    throw new Error(`Precondición rota para '${accion}' sobre ${path}: ` +
      `${debeExistir ? "debía existir (sembrado por esta corrida) y no existe" : "no debía existir y existe"}.`);
  }
}

const CLASES = { setup: "Setup por rol (role en el ID token)", celdas: "Celdas de 'comprobantesExternos'" };
const conteo = Object.fromEntries(Object.keys(CLASES).map((c) => [c, { pass: 0, fail: 0 }]));
let claseActual = "celdas";
function reportar(nombre, ok, detalle) {
  conteo[claseActual][ok ? "pass" : "fail"]++;
  if (ok) console.log(`✅ PASS — ${nombre}${detalle ? " — " + detalle : ""}`);
  else console.log(`❌ FAIL — ${nombre}${detalle ? " — " + detalle : ""}`);
}

// Payload del ID token decodificado a mano (base64url del JWT): lo que se
// afirma es lo que viaja en el token.
function claimsDelToken(idToken) {
  const payload = idToken.split(".")[1];
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

function afirmarRolEnToken(rolPedido, idToken) {
  const llego = claimsDelToken(idToken).role;
  const ok = llego === rolPedido;
  claseActual = "setup";
  reportar(`setup: el ID token trae role='${rolPedido}'`, ok, `llegó role=${JSON.stringify(llego)}`);
  claseActual = "celdas";
  if (!ok) {
    throw new Error(`Setup inválido: se pidió role='${rolPedido}' y el ID token trae role=${JSON.stringify(llego)}. ` +
      "Se aborta antes de afirmar celdas con un token que no tiene el rol.");
  }
}

async function afirmar(nombre, esperado, fn) {
  let permitido;
  let code;
  try { await fn(); permitido = true; }
  catch (err) { permitido = false; code = err.code; }
  const ok = esperado ? permitido : !permitido && code === "permission-denied";
  reportar(`${nombre} → ${esperado ? "permitido" : "denegado"}`, ok,
    permitido ? (esperado ? "" : "se permitió y no debía") : `code=${code}`);
}

async function crearUsuario(adminAuth, role) {
  const email = `comprobantes-externos-${role}-${sufijo}@example.com`;
  const password = "Test1234!";
  const u = await adminAuth.createUser({ email, password });
  await adminAuth.setCustomUserClaims(u.uid, { role });
  return { email, password };
}

// ID token crudo (JWT), con refresh forzado para que traiga el Custom Claim.
async function loguearComo(clientAuth, { email, password }) {
  await signInWithEmailAndPassword(clientAuth, email, password);
  return getIdToken(clientAuth.currentUser, true);
}

async function main() {
  const adminApp = initAdminApp({ projectId: PROJECT_ID });
  const adminAuth = getAdminAuth(adminApp);
  const adminDb = getAdminFirestore(adminApp);

  const clientApp = initClientApp({ apiKey: "fake-api-key", projectId: PROJECT_ID });
  const clientAuth = getClientAuth(clientApp);
  connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getClientFirestore(clientApp);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);

  const credenciales = {};
  for (const rol of ROLES) credenciales[rol] = await crearUsuario(adminAuth, rol);

  // Siembra con el Admin SDK (no pasa por las reglas; ver el encabezado): lo
  // que cada rol lee, edita y elimina.
  console.log("\n=== Siembra (Admin SDK) ===");
  const semilla = {
    tipoComprobante: "factura", letra: "A", puntoVenta: "00003", numero: "00010167", sentido: "egreso",
    entidad: { id: "x", nombreComercial: "Semilla", razonSocial: "Semilla S.A.", cuit: 30712345671 },
    fecha: "2026-12-02", periodo: "2026-11", vencimiento: null, idCategoria: "x", categoria: "X",
    naturaleza: "abono", idVehiculo: "", vehiculo: "",
    valores: { neto: 100, impuestos: [{ tipo: "iva", detalle: "", alicuota: 21, importe: 21 }], total: 121 },
    valoresFinancieros: { total: 121, totalPagado: 0, totalAjustado: 0, saldo: 121 },
    estadoFinanciero: "pendiente", observaciones: "", estado: "vigente", anulacion: null, usuario: "semilla@example.com",
  };
  await adminDb.doc(ruta(`leer-${sufijo}`)).set(semilla);
  await adminDb.doc(ruta(`editar-${sufijo}`)).set(semilla);
  for (const rol of ROLES) {
    await adminDb.doc(ruta(`eliminar-${rol}-${sufijo}`)).set(semilla);
  }

  let celdas = 0;
  for (const rol of ROLES) {
    console.log(`\n=== Rol '${rol}' ===`);
    afirmarRolEnToken(rol, await loguearComo(clientAuth, credenciales[rol]));
    for (const accion of ACCIONES) {
      celdas++;
      const path = ruta(ids(rol)[accion]);
      const ref = doc(db, path);
      const operacion = {
        leer: () => getDoc(ref),
        crear: () => setDoc(ref, { ...semilla, observaciones: `Creado por ${rol}` }),
        editar: () => updateDoc(ref, { observaciones: `Editado por ${rol}` }),
        eliminar: () => deleteDoc(ref),
      }[accion];
      await precondicion(adminDb, accion, path);
      await afirmar(`${rol} ${accion} comprobantesExternos`, ESPERADO[rol][accion], operacion);
    }
  }

  console.log("\n=== Resumen por clase ===");
  let fallas = 0;
  for (const [clase, titulo] of Object.entries(CLASES)) {
    const { pass, fail } = conteo[clase];
    fallas += fail;
    console.log(`${titulo}: ${pass} PASS / ${fail} FAIL`);
  }
  console.log(`(celdas recorridas: ${celdas} de ${CELDAS})\n`);
  process.exit(fallas > 0 || celdas !== CELDAS ? 1 : 0);
}

main().catch((err) => {
  console.error("Error inesperado en el script de verificación:", err);
  process.exit(1);
});
