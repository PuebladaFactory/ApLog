import {
  BloqueFiscalFactura, DeclaracionFactura, FacturaConComprobante, FacturaLiq, FacturaSinComprobante, InformeLiqNuevo,
  ValidacionFactura,
} from 'src/app/interfaces/informe-liq-nuevo';
import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
import { cuitValido } from './datos-empresa.util';
import { fechaLegible } from './fecha.util';
import { redondear2 } from './finanzas.util';
import { rechazoTotales, sumaDeValores } from './valores-fiscales.util';

/** Contenido del QR de AFIP (RG 4291): JSON en base64 dentro del parámetro
 *  `p` de https://www.afip.gob.ar/fe/qr/?p=… — `cuit` es el EMISOR y
 *  `nroDocRec` el RECEPTOR. `codAut` es el CAE (o CAEA). */
export interface DatosQrAfip {
  ver?: number;
  fecha: string;              // YYYY-MM-DD
  cuit: number;
  ptoVta: number;
  tipoCmp: number;
  nroCmp: number;
  importe: number;
  moneda?: string;
  ctz?: number;
  tipoDocRec?: number;
  nroDocRec?: number;
  tipoCodAut?: string;
  codAut: number;
}

/** El JSON del parámetro `p` de la URL del QR. Sólo parsea: no mira el host
 *  (arca.gob.ar y afip.gob.ar conviven) ni qué campos trae. Tira Error con un
 *  mensaje legible si no hay URL, no hay `p` o no decodifica. */
function payloadDelQr(textoQr: string): Record<string, unknown> {
  let p: string | null;
  try {
    p = new URL(textoQr).searchParams.get('p');
  } catch {
    throw new Error('El QR no contiene una URL válida de AFIP.');
  }
  if (!p) throw new Error('El QR no tiene el parámetro de datos de AFIP (p).');

  let json: unknown;
  try {
    // Admite base64 estándar y base64url, con o sin relleno. Un '+' sin
    // escapar en la URL llega como espacio (URLSearchParams lo convierte) y
    // atob fallaría: el alfabeto base64 no tiene espacios, así que volverlo
    // '+' no puede romper un payload válido (TF-22).
    const b64 = p.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    const conRelleno = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    json = JSON.parse(atob(conRelleno));
  } catch {
    throw new Error('No se pudieron decodificar los datos del QR.');
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('No se pudieron decodificar los datos del QR.');
  }
  return json as Record<string, unknown>;
}

// Un string de puros espacios cuenta como faltante: Number(' ') es 0.
const vacio = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Decodifica el texto leído del QR (la URL de AFIP). Tira Error con un
 *  mensaje legible si no es un QR de AFIP válido o le faltan datos. Pura. */
export function decodificarQrAfip(textoQr: string): DatosQrAfip {
  const json: any = payloadDelQr(textoQr);

  const requeridos = ['fecha', 'cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'codAut'];
  const faltan = requeridos.filter(k => vacio(json?.[k]));
  if (faltan.length > 0) throw new Error(`Al QR le faltan datos: ${faltan.join(', ')}.`);

  // TF-22: un número que no es finito se rechaza con mensaje, no se propaga
  // como NaN (mismo criterio que cerrarOperacion con km y multiplicadores).
  const numericos = ['cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'codAut'];
  if (!vacio(json.nroDocRec)) numericos.push('nroDocRec');
  const noNumericos = numericos.filter(k => numeroDelQr(json[k]) === null);
  if (noNumericos.length > 0) throw new Error(`El QR trae datos que no son números: ${noNumericos.join(', ')}.`);

  return {
    ...json,
    cuit: numeroDelQr(json.cuit)!,
    ptoVta: numeroDelQr(json.ptoVta)!,
    tipoCmp: numeroDelQr(json.tipoCmp)!,
    nroCmp: numeroDelQr(json.nroCmp)!,
    importe: numeroDelQr(json.importe)!,
    nroDocRec: vacio(json.nroDocRec) ? undefined : numeroDelQr(json.nroDocRec)!,
    codAut: numeroDelQr(json.codAut)!,
  };
}

/** Lo que el QR sí trae, aunque no alcance para un comprobante (D9, B6): para
 *  precargar la carga manual cuando `decodificarQrAfip` rechaza. La factura A de
 *  YPF trae `{"ver":1,"importe":28738.64}`: el importe es correcto y no se
 *  descarta. Cada campo entra sólo si es válido; un texto que ni siquiera
 *  decodifica da `{}`. Nunca tira. Pura. */
export function datosParcialesDelQr(textoQr: string): Partial<DatosQrAfip> {
  let json: Record<string, unknown>;
  try {
    json = payloadDelQr(textoQr);
  } catch {
    return {};
  }
  const parcial: Partial<DatosQrAfip> = {};
  const numericos = ['cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'nroDocRec', 'codAut'] as const;
  for (const k of numericos) {
    const n = numeroDelQr(json[k]);
    if (n !== null) parcial[k] = n;
  }
  if (typeof json['fecha'] === 'string' && FECHA_ISO.test(json['fecha'])) parcial.fecha = json['fecha'];
  return parcial;
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Largo máximo del texto del QR en un mensaje de error. */
export const LARGO_DIAGNOSTICO_QR = 160;

/** El texto detectado en el QR, recortado para un mensaje de error: es lo que
 *  permite diagnosticar un emisor con un QR no conforme sin abrir la consola
 *  (reemplaza al `console.log` de FacturaQrService). Pura. */
export function textoQrParaDiagnostico(textoQr: string, largo = LARGO_DIAGNOSTICO_QR): string {
  const limpio = textoQr.trim();
  return limpio.length > largo ? `${limpio.slice(0, largo)}…` : limpio;
}

/** El resultado del paso del QR: el comprobante, o la falla con su mensaje. */
export type LecturaQr =
  | { ok: true; texto: string; qr: DatosQrAfip }
  | { ok: false; mensaje: string; textoDetectado: string | null };

/** El paso del QR del modal de vincular (B6), con el lector inyectado
 *  (`FacturaQrService.decodificarQRdesdePDF`). **Toda falla devuelve
 *  `ok: false`, y el modal ofrece la carga manual en todas:** el usuario tiene
 *  la factura en la mano, y sin esa salida sólo podría registrarla mintiendo
 *  con "sin comprobante", que le borra el IVA. Las cuatro ramas:
 *  - el PDF no se puede abrir (pdf.js tira);
 *  - el PDF no tiene ningún QR, o
 *  - tiene uno que no se puede leer (jsQR no lo decodifica: también devuelve
 *    null, así que estas dos son la misma rama);
 *  - el payload no valida (`decodificarQrAfip` tira): el mensaje lleva el texto
 *    detectado, recortado, y `textoDetectado` sirve para precargar. */
export async function lecturaDelQr(leer: () => Promise<string | null>): Promise<LecturaQr> {
  let texto: string | null;
  try {
    texto = await leer();
  } catch (e: any) {
    return { ok: false, mensaje: `No se pudo abrir el PDF: ${e?.message ?? e}`, textoDetectado: null };
  }
  if (!texto) {
    return { ok: false, mensaje: 'No se encontró en el PDF un código QR que se pueda leer.', textoDetectado: null };
  }
  try {
    return { ok: true, texto, qr: decodificarQrAfip(texto) };
  } catch (e: any) {
    return {
      ok: false,
      mensaje: `El QR no tiene los datos de un comprobante de AFIP: ${e?.message ?? e} ` +
        `Texto detectado: «${textoQrParaDiagnostico(texto)}».`,
      textoDetectado: texto,
    };
  }
}

/** Un número del JSON del QR: number finito, o string no vacío que convierte
 *  a un finito. Cualquier otra cosa (NaN, Infinity, booleanos, objetos) da
 *  null. */
function numeroDelQr(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Valida la factura contra el informe y la declaración del usuario (D8: se
 *  permite vincular con discrepancias, con confirmación; el resultado queda
 *  registrado). Tres ejes:
 *  - Importe (TF-4): el invariante base + Σ impuestos declarados = importe del
 *    comprobante, con la base del informe (valores.total: la liquidación no
 *    tiene neto, CF-3). Lo decide `rechazoTotales`, con la tolerancia única
 *    del proyecto (`importesIguales`). Con `impuestos: []` es la comparación
 *    de la base contra el importe.
 *  - CUIT: cliente → la factura la emite Vantruck, se compara el RECEPTOR
 *    (nroDocRec); chofer/proveedor → la emiten ellos, se compara el EMISOR
 *    (cuit). Contra el CUIT del perfil declarado si lo hay (un perfil de la
 *    entidad del informe, nunca una búsqueda global: TF-13); si no, contra
 *    `entidad.cuit`. Sin perfil y sin un `entidad.cuit` usable (0, ausente o
 *    null) da true: la ausencia de expectativa no es una discrepancia (TF-21).
 *  - Tipo (TF-2): el tipo declarado contra el `tipoCmp` del comprobante.
 *  Pura. */
export function validarFacturaContraInforme(
  qr: DatosQrAfip,
  liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores'>,
  declaracion: DeclaracionFactura,
): ValidacionFactura {
  const importeOk = rechazoTotales({
    neto: liq.valores.total,
    impuestos: declaracion.impuestos,
    total: qr.importe,
  }) === null;

  const cuitFactura = cuitDelComprobante(liq.tipo, qr);
  const esperado = cuitEsperado(liq, declaracion);
  const cuitOk = esperado === null || esperado === cuitFactura;

  return { importeOk, cuitOk, tipoOk: declaracion.tipoComprobante === qr.tipoCmp };
}

/** El CUIT del comprobante que identifica a la entidad del informe: el
 *  RECEPTOR (nroDocRec) si es de cliente, porque la factura la emite Vantruck;
 *  el EMISOR (cuit) si es de chofer o proveedor. '' si el QR no lo trae. Es el
 *  criterio de `cuitOk` y el de la preselección del perfil en el modal. */
export function cuitDelComprobante(tipo: InformeLiqNuevo['tipo'], qr: Pick<DatosQrAfip, 'cuit' | 'nroDocRec'>): string {
  return tipo === 'cliente' ? String(qr.nroDocRec ?? '') : String(qr.cuit);
}

/** Rótulos de los dos CUIT de un comprobante con el rol de cada lado según
 *  `tipo` (B7): "CUIT emisor (Vantruck)", "CUIT receptor (Viva la Mezcla SA)".
 *  Mismo criterio que cuitDelComprobante: en un informe de cliente la factura
 *  la emite la empresa y la recibe la entidad; en uno de chofer o proveedor,
 *  al revés. Un nombre vacío deja el rótulo con el rol genérico ("la
 *  empresa", "la entidad"). Pura. */
export function rotulosCuit(
  tipo: InformeLiqNuevo['tipo'], nombreEmpresa: string, nombreEntidad: string,
): { emisor: string; receptor: string } {
  const empresa = nombreEmpresa.trim() || 'la empresa';
  const entidad = nombreEntidad.trim() || 'la entidad';
  const [emisor, receptor] = tipo === 'cliente' ? [empresa, entidad] : [entidad, empresa];
  return { emisor: `CUIT emisor (${emisor})`, receptor: `CUIT receptor (${receptor})` };
}

/** Un CUIT de entidad con el que se puede comparar: null si es 0, ausente,
 *  null o no numérico ("no sé", TF-21). */
export function cuitConocido(cuit: unknown): string | null {
  if (cuit === undefined || cuit === null) return null;
  const n = Number(cuit);
  return Number.isFinite(n) && n !== 0 ? String(cuit) : null;
}

/** El CUIT contra el que se compara el comprobante: el del perfil declarado,
 *  o el de la entidad si es usable. null = no hay expectativa (TF-21). */
function cuitEsperado(
  liq: Pick<InformeLiqNuevo, 'entidad'>,
  declaracion: DeclaracionFactura,
): string | null {
  if (declaracion.perfil) return String(declaracion.perfil.cuit);
  return cuitConocido(liq.entidad?.cuit);
}

/** La declaración neutra: el tipo del propio comprobante, sin perfil y sin
 *  bloque fiscal. Con ella la validación es la de antes del frente, salvo la
 *  tolerancia única (TF-4) y TF-21. Desde B5b el modal arma la declaración del
 *  usuario (declaracion-factura.util); la neutra queda para el generador de
 *  circuito de demo hasta B8 (TF-17). */
export function declaracionNeutra(qr: Pick<DatosQrAfip, 'tipoCmp'>): DeclaracionFactura {
  return { tipoComprobante: qr.tipoCmp, perfil: null, impuestos: [] };
}

/** El total facturado (TF-6): base + Σ impuestos del bloque fiscal, a
 *  centavos. Es lo que la contraparte debe, y lo que `vincularFactura` escribe
 *  en `valoresFinancieros.total`; `valores.total` sigue siendo la base. */
export function totalFacturado(fiscal: BloqueFiscalFactura): number {
  return redondear2(sumaDeValores({ neto: fiscal.base, impuestos: fiscal.impuestos }));
}

/** Arma la factura normalizada que se persiste en InformeLiqNuevo.factura
 *  (miembro 'qr' de FacturaLiq). `base` es el valores.total del informe al
 *  vincular, congelado en `fiscal.base`; los impuestos y el perfil son los de
 *  la declaración (TF-15: la factura congela el perfil). El tipo y el CUIT son
 *  los del comprobante: la declaración que no coincide queda en `validacion`.
 *  Sin campos undefined (Firestore no los acepta). Pura. */
export function facturaDesdeQr(
  qr: DatosQrAfip,
  textoQr: string,
  declaracion: DeclaracionFactura,
  validacion: ValidacionFactura,
  base: number,
  vinculadaPor: string,
  fechaVinculacion: string,
): FacturaConComprobante {
  return facturaConComprobante('qr', qr, textoQr, declaracion, validacion, base, vinculadaPor, fechaVinculacion);
}

/** El miembro 'manual' (D9): la factura existe en papel, con CAE, tipo, número
 *  y CUIT, pero el QR no se pudo leer y se tipearon (`datosDeCargaManual`).
 *  Misma forma que 'qr', con `qrData: ''`. La validación es autodeclarada
 *  (TF-8): el comprobante lo escribe quien declara la expectativa. Pura. */
export function facturaManual(
  datos: DatosQrAfip,
  declaracion: DeclaracionFactura,
  validacion: ValidacionFactura,
  base: number,
  vinculadaPor: string,
  fechaVinculacion: string,
): FacturaConComprobante {
  return facturaConComprobante('manual', datos, '', declaracion, validacion, base, vinculadaPor, fechaVinculacion);
}

function facturaConComprobante(
  origen: FacturaConComprobante['origen'],
  qr: DatosQrAfip,
  qrData: string,
  declaracion: DeclaracionFactura,
  validacion: ValidacionFactura,
  base: number,
  vinculadaPor: string,
  fechaVinculacion: string,
): FacturaConComprobante {
  return {
    cuitEmisor: String(qr.cuit),
    cuitReceptor: qr.nroDocRec !== undefined ? String(qr.nroDocRec) : '',
    puntoVenta: qr.ptoVta,
    tipoComprobante: qr.tipoCmp,
    numero: qr.nroCmp,
    cae: String(qr.codAut),
    fecha: qr.fecha,
    importe: qr.importe,
    qrData,
    origen,
    fiscal: { base, impuestos: declaracion.impuestos.map(l => ({ ...l })) },
    perfil: declaracion.perfil ? { ...declaracion.perfil } : null,
    validacion: { importeOk: validacion.importeOk, cuitOk: validacion.cuitOk, tipoOk: validacion.tipoOk },
    vinculadaPor,
    fechaVinculacion,
  };
}

/** El miembro 'sinComprobante' (TF-9): la liquidación en negro. Sin identidad
 *  fiscal (ni tipo, ni punto de venta, ni número, ni CUIT, ni CAE).
 *  - `fecha` = `fechaEmision` del informe, congelada (TF-11). No es una
 *    ausencia: `observarFacturadosPorFechaFactura` consulta por rango sobre
 *    'factura.fecha', y un documento sin el campo quedaría afuera de esa
 *    consulta y de la evolución mensual, en silencio. Un informe sin
 *    `fechaEmision` no se factura: tira.
 *  - `importe` = la base; `fiscal.impuestos` = [] (el total facturado es la
 *    base, TF-6).
 *  - Los tres ejes dan verdadero: no hay contra qué contrastar, y la ausencia
 *    de expectativa no es una discrepancia (TF-21).
 *  Pura. */
export function facturaSinComprobante(
  liq: Pick<InformeLiqNuevo, 'fechaEmision' | 'valores' | 'numeroInterno'>,
  vinculadaPor: string,
  fechaVinculacion: string,
): FacturaSinComprobante {
  if (!liq.fechaEmision) {
    throw new Error(`La liquidación ${liq.numeroInterno ?? ''} no tiene fecha de emisión: no se puede facturar sin comprobante.`);
  }
  const base = liq.valores.total;
  return {
    origen: 'sinComprobante',
    fecha: liq.fechaEmision,
    importe: base,
    fiscal: { base, impuestos: [] },
    perfil: null,
    validacion: { importeOk: true, cuitOk: true, tipoOk: true },
    vinculadaPor,
    fechaVinculacion,
  };
}

/** Clave de unicidad del comprobante = doc id en facturasVinculadas. Sólo
 *  existe con comprobante: un 'sinComprobante' no tiene clave ni índice. */
export function claveComprobante(
  f: Pick<FacturaConComprobante, 'cuitEmisor' | 'puntoVenta' | 'tipoComprobante' | 'numero'>,
): string {
  return `${f.cuitEmisor}_${f.puntoVenta}_${f.tipoComprobante}_${f.numero}`;
}

/** La clave de una factura ya armada: la de `claveComprobante` para 'qr' y
 *  'manual' (las dos escriben el índice: sin él, la misma factura de papel se
 *  vincularía dos veces), null para 'sinComprobante'. Es el único criterio de
 *  vincular y desvincular. Pura. */
export function claveDeFactura(f: FacturaLiq): string | null {
  return f.origen === 'sinComprobante' ? null : claveComprobante(f);
}

// ---------------------------------------------------------------------------
// Carga manual (D9, B6)
// ---------------------------------------------------------------------------

/** Lo que el usuario tipea cuando el QR no se puede leer. Textos y números tal
 *  como salen del formulario; los normaliza `datosDeCargaManual`. */
export interface CargaManualComprobante {
  tipoComprobante: number | null;
  puntoVenta: number | null;
  numero: number | null;
  cuitEmisor: string;
  cuitReceptor: string;          // opcional: '' si no se carga
  cae: string;
  fecha: string;                 // 'YYYY-MM-DD'
  importe: number | null;
}

/** Un CUIT o un CAE tipeado, sin guiones, puntos ni espacios. */
function digitosTipeados(v: string | null | undefined): string {
  return String(v ?? '').replace(/[\s.-]/g, '');
}

const esEnteroPositivo = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** Qué le falta a un CUIT tipeado (ya normalizado a dígitos), o null si es
 *  válido: 11 dígitos y el dígito verificador por módulo 11 (`cuitValido`, el
 *  mismo de los perfiles y los datos de la empresa). A diferencia de los altas
 *  de entidad, acá se exige siempre: el dato se tipea fresco, entra en la clave
 *  de unicidad y se compara contra el perfil, así que un dígito mal da una
 *  clave fantasma y un `cuitOk` falso sobre un comprobante que coincide. */
function rechazoCuitTipeado(digitos: string, nombre: string): string | null {
  if (!/^\d{11}$/.test(digitos)) return `${nombre} (11 dígitos)`;
  if (!cuitValido(Number(digitos))) return `${nombre} (el dígito verificador no corresponde)`;
  return null;
}

/** Por qué la carga manual no alcanza para un comprobante, o null si alcanza.
 *  Obligatorios: tipo, punto de venta, número y CUIT emisor (la clave de
 *  unicidad), fecha e importe (la antigüedad y el invariante) y el CAE (todo
 *  comprobante válido tiene uno). El CUIT receptor es opcional; si se carga,
 *  vale lo mismo que para el emisor. Los CUIT se normalizan primero y se
 *  validan después. Pura. */
export function rechazoCargaManual(c: CargaManualComprobante): string | null {
  const problemas: string[] = [];
  if (!esEnteroPositivo(c.tipoComprobante)) problemas.push('el tipo de comprobante');
  if (!esEnteroPositivo(c.puntoVenta) || c.puntoVenta > 99999) problemas.push('el punto de venta (1 a 99999)');
  if (!esEnteroPositivo(c.numero) || c.numero > 99999999) problemas.push('el número (1 a 99999999)');
  const emisor = rechazoCuitTipeado(digitosTipeados(c.cuitEmisor), 'el CUIT emisor');
  if (emisor) problemas.push(emisor);
  const receptor = digitosTipeados(c.cuitReceptor);
  const rechazoReceptor = receptor === '' ? null : rechazoCuitTipeado(receptor, 'el CUIT receptor');
  if (rechazoReceptor) problemas.push(`${rechazoReceptor}, o vacío`);
  if (!/^\d{14}$/.test(digitosTipeados(c.cae))) problemas.push('el CAE (14 dígitos)');
  if (!FECHA_ISO.test(c.fecha ?? '')) problemas.push('la fecha');
  if (typeof c.importe !== 'number' || !Number.isFinite(c.importe) || c.importe <= 0) problemas.push('el importe');
  return problemas.length > 0 ? `Falta o no es válido: ${problemas.join(', ')}.` : null;
}

/** La carga manual con la forma de los datos del QR, para que la validación,
 *  la clave y la preselección sean las mismas que en el camino del QR. Los
 *  CUIT se normalizan a dígitos: la clave de una factura cargada a mano es la
 *  misma que daría su QR, así que el índice la reconoce por los dos caminos.
 *  Tira con el mensaje de `rechazoCargaManual`. Pura. */
export function datosDeCargaManual(c: CargaManualComprobante): DatosQrAfip {
  const rechazo = rechazoCargaManual(c);
  if (rechazo) throw new Error(rechazo);
  const receptor = digitosTipeados(c.cuitReceptor);
  return {
    fecha: c.fecha,
    cuit: Number(digitosTipeados(c.cuitEmisor)),
    ptoVta: c.puntoVenta!,
    tipoCmp: c.tipoComprobante!,
    nroCmp: c.numero!,
    importe: c.importe!,
    ...(receptor !== '' ? { nroDocRec: Number(receptor) } : {}),
    codAut: Number(digitosTipeados(c.cae)),
  };
}

/** La carga manual precargada (B6): lo que el QR sí trajo (`parcial`, de
 *  `datosParcialesDelQr`) y el lado propio del CUIT desde `DatosEmpresa.cuit`
 *  — en un informe de cliente Vantruck es el EMISOR; en uno de chofer o
 *  proveedor, el RECEPTOR. Si el QR trajo ese CUIT, manda el del QR. Pura. */
export function cargaManualInicial(
  tipo: InformeLiqNuevo['tipo'],
  cuitEmpresa: number | null | undefined,
  parcial: Partial<DatosQrAfip> = {},
): CargaManualComprobante {
  const empresa = cuitEmpresa ? String(cuitEmpresa) : '';
  const emisorQr = parcial.cuit !== undefined ? String(parcial.cuit) : '';
  const receptorQr = parcial.nroDocRec !== undefined ? String(parcial.nroDocRec) : '';
  return {
    tipoComprobante: parcial.tipoCmp ?? null,
    puntoVenta: parcial.ptoVta ?? null,
    numero: parcial.nroCmp ?? null,
    cuitEmisor: emisorQr || (tipo === 'cliente' ? empresa : ''),
    cuitReceptor: receptorQr || (tipo === 'cliente' ? '' : empresa),
    cae: parcial.codAut !== undefined ? String(parcial.codAut) : '',
    fecha: parcial.fecha ?? '',
    importe: parcial.importe ?? null,
  };
}

/** Misma clave, a partir de los datos del QR. */
export function claveComprobanteQr(qr: DatosQrAfip): string {
  return claveComprobante({
    cuitEmisor: String(qr.cuit), puntoVenta: qr.ptoVta, tipoComprobante: qr.tipoCmp, numero: qr.nroCmp,
  });
}

/** "Factura A", "Nota de Crédito B"… (constantes/tipos-comprobante). */
export function descripcionTipoComprobante(codigo: number): string {
  return TIPOS_COMPROBANTE.find(t => t.codigo === codigo)?.descripcion ?? `Comprobante tipo ${codigo}`;
}

/** Número legible del comprobante: "0003-00001234". */
export function numeroComprobante(f: Pick<FacturaConComprobante, 'puntoVenta' | 'numero'>): string {
  return `${String(f.puntoVenta).padStart(4, '0')}-${String(f.numero).padStart(8, '0')}`;
}

/** Fecha del comprobante 'YYYY-MM-DD' → 'DD/MM/AAAA' (vacía → ''). Delega
 *  en fechaLegible (FE5b): se opera sobre el string, sin pasar por Date. El
 *  nombre se conserva por sus llamadas. Pura. */
export function fechaComprobanteLegible(fecha: string): string {
  return fechaLegible(fecha, '');
}

/** Campos en los que la factura no coincide con el informe: 'importe',
 *  'CUIT', 'tipo', en ese orden (vacío si coincide todo). Sólo un `tipoOk`
 *  explícitamente false es discrepancia: las facturas vinculadas antes de
 *  TF-8 no traen el campo, y la ausencia de expectativa no es una
 *  discrepancia (TF-21). Pura. */
export function listarDiscrepancias(v: Omit<ValidacionFactura, 'tipoOk'> & { tipoOk?: boolean }): string[] {
  return [v.importeOk ? null : 'importe', v.cuitOk ? null : 'CUIT', v.tipoOk === false ? 'tipo' : null]
    .filter((x): x is string => x !== null);
}

/** Texto del comprobante para mostrar, distinto para cada miembro de la
 *  unión (TF-8): "Factura A 0003-00001234" (QR), "Factura A 0003-00001234
 *  (cargada a mano)" y "Sin comprobante". El origen tiene que verse, no sólo
 *  guardarse (B7): la validación de una factura manual es autodeclarada —el
 *  tipo, el CUIT y el importe los tipeó quien declaró la expectativa— y un sin
 *  comprobante no tiene nada que validar. Una factura anterior a TF-8, sin
 *  `origen`, sale como la del QR. Pura. */
export function etiquetaComprobante(f: FacturaLiq): string {
  if (f.origen === 'sinComprobante') return 'Sin comprobante';
  const texto = `${descripcionTipoComprobante(f.tipoComprobante)} ${numeroComprobante(f)}`;
  return f.origen === 'manual' ? `${texto} (cargada a mano)` : texto;
}

/** El texto del comprobante de un informe, o null si no tiene factura. Lo
 *  usan las filas de la cuenta y de los documentos imputables (B7). Pura. */
export function comprobanteDeInforme(liq: Pick<InformeLiqNuevo, 'factura'>): string | null {
  return liq.factura ? etiquetaComprobante(liq.factura) : null;
}

// ---------------------------------------------------------------------------
// Tratamiento del IVA por tipo de comprobante (TF-3)
// ---------------------------------------------------------------------------

/** Si el comprobante trae IVA. El 'noAplica' de la spec es el miembro sin
 *  comprobante, que no tiene código: lo resuelve el discriminante de
 *  FacturaLiq, no esta función. */
export type TratamientoIva = 'conIva' | 'sinIva';

/** Códigos del catálogo sin letra: 'sinIva' por decisión explícita.
 *  - 19, 20, 21 (operaciones con el exterior) y 22 (permiso de exportación
 *    simplificado): la exportación no lleva IVA.
 *  - 30 (comprobante de compra de bienes usados): régimen especial. Lo emite el
 *    comprador por la compra a un vendedor que no factura (consumidor final), así
 *    que no trae IVA que tomar; si en un caso hubiera IVA, la decisión es la misma
 *    que en el resto de esta lista: el formulario no ofrece bloque fiscal.
 *  Están fuera del juego realista del usuario; si apareciera uno, la vinculación
 *  con discrepancia sigue permitida (D8 nunca bloquea). */
export const CODIGOS_COMPROBANTE_SIN_LETRA: readonly number[] = [19, 20, 21, 22, 30];

/** La letra que trae la descripción del catálogo ("Factura A", "Nota de
 *  Crédito B", "Otros comprobantes C que…", "… MiPyMEs (FCE) A"): la primera
 *  A, B, C o M suelta. Una letra entre comillas no cuenta: en 51 a 54
 *  (`Factura "M" / A con leyenda…`) se lee la A. null si no tiene (o si el
 *  código no está en el catálogo). */
export function letraComprobante(codigo: number): 'A' | 'B' | 'C' | 'M' | null {
  const descripcion = TIPOS_COMPROBANTE.find(t => t.codigo === codigo)?.descripcion;
  const m = descripcion ? /(?:^|\s)([ABCM])(?=\s|$)/.exec(descripcion) : null;
  return m ? (m[1] as 'A' | 'B' | 'C' | 'M') : null;
}

/** Tratamiento del IVA de un código AFIP, derivado de la letra del catálogo:
 *  familias A, B y M → 'conIva'; familia C → 'sinIva'; los sin letra de
 *  CODIGOS_COMPROBANTE_SIN_LETRA → 'sinIva'. null = sin decisión (un código
 *  fuera del catálogo, o uno nuevo sin letra que no se clasificó): el spec
 *  que recorre TIPOS_COMPROBANTE falla si alguno del catálogo da null. Pura. */
export function tratamientoIva(codigo: number): TratamientoIva | null {
  if (CODIGOS_COMPROBANTE_SIN_LETRA.includes(codigo)) return 'sinIva';
  const letra = letraComprobante(codigo);
  if (letra === null) return null;
  return letra === 'C' ? 'sinIva' : 'conIva';
}

/** IVA discriminado en el papel (familias A y M): la condición para que
 *  tenga sentido el aviso de alícuota. La B trae IVA pero no lo discrimina.
 *  Pura. */
export function ivaDiscriminado(codigo: number): boolean {
  const letra = letraComprobante(codigo);
  return letra === 'A' || letra === 'M';
}
