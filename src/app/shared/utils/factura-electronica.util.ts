import {
  BloqueFiscalFactura, DeclaracionFactura, FacturaConComprobante, FacturaLiq, InformeLiqNuevo, ValidacionFactura,
} from 'src/app/interfaces/informe-liq-nuevo';
import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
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

/** Decodifica el texto leído del QR (la URL de AFIP). Tira Error con un
 *  mensaje legible si no es un QR de AFIP válido o le faltan datos. Pura. */
export function decodificarQrAfip(textoQr: string): DatosQrAfip {
  let p: string | null;
  try {
    p = new URL(textoQr).searchParams.get('p');
  } catch {
    throw new Error('El QR no contiene una URL válida de AFIP.');
  }
  if (!p) throw new Error('El QR no tiene el parámetro de datos de AFIP (p).');

  let json: any;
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

  // Un string de puros espacios cuenta como faltante: Number(' ') es 0.
  const vacio = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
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
  return {
    cuitEmisor: String(qr.cuit),
    cuitReceptor: qr.nroDocRec !== undefined ? String(qr.nroDocRec) : '',
    puntoVenta: qr.ptoVta,
    tipoComprobante: qr.tipoCmp,
    numero: qr.nroCmp,
    cae: String(qr.codAut),
    fecha: qr.fecha,
    importe: qr.importe,
    qrData: textoQr,
    origen: 'qr',
    fiscal: { base, impuestos: declaracion.impuestos.map(l => ({ ...l })) },
    perfil: declaracion.perfil ? { ...declaracion.perfil } : null,
    validacion: { importeOk: validacion.importeOk, cuitOk: validacion.cuitOk, tipoOk: validacion.tipoOk },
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

/** Texto del comprobante para mostrar: "Factura A 0003-00001234", o
 *  "Sin comprobante" para ese miembro de la unión (TF-8). Pura. */
export function etiquetaComprobante(f: FacturaLiq): string {
  if (f.origen === 'sinComprobante') return 'Sin comprobante';
  return `${descripcionTipoComprobante(f.tipoComprobante)} ${numeroComprobante(f)}`;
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
