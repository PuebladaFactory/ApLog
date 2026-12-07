import {
  FacturaConComprobante, FacturaLiq, InformeLiqNuevo, ValidacionFactura,
} from 'src/app/interfaces/informe-liq-nuevo';
import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
import { fechaLegible } from './fecha.util';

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

/** Vive en interfaces/informe-liq-nuevo (TF-8); se re-exporta por sus
 *  importadores de siempre. */
export type { ValidacionFactura };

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
    // Admite base64 estándar y base64url, con o sin relleno.
    const b64 = p.replace(/-/g, '+').replace(/_/g, '/');
    const conRelleno = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    json = JSON.parse(atob(conRelleno));
  } catch {
    throw new Error('No se pudieron decodificar los datos del QR.');
  }

  const requeridos = ['fecha', 'cuit', 'ptoVta', 'tipoCmp', 'nroCmp', 'importe', 'codAut'];
  const faltan = requeridos.filter(k => json?.[k] === undefined || json?.[k] === null || json?.[k] === '');
  if (faltan.length > 0) throw new Error(`Al QR le faltan datos: ${faltan.join(', ')}.`);

  return {
    ...json,
    cuit: Number(json.cuit),
    ptoVta: Number(json.ptoVta),
    tipoCmp: Number(json.tipoCmp),
    nroCmp: Number(json.nroCmp),
    importe: Number(json.importe),
    nroDocRec: json.nroDocRec !== undefined && json.nroDocRec !== null ? Number(json.nroDocRec) : undefined,
    codAut: Number(json.codAut),
  };
}

/** Valida la factura contra el informe (D8: se permite vincular con
 *  discrepancias, con confirmación; el resultado queda registrado).
 *  - Importe: igual a valores.total (tolerancia 1 centavo). Es la única
 *    base: la liquidación no tiene neto (CF-3). B5 lo pasa al invariante
 *    base + impuestos = importe (TF-4).
 *  - CUIT: cliente → la factura la emite Vantruck, se compara el RECEPTOR
 *    (nroDocRec) con la entidad; chofer/proveedor → la emiten ellos, se
 *    compara el EMISOR (cuit).
 *  - Tipo: siempre true. Todavía no hay expectativa declarada contra la que
 *    comparar, y la ausencia de expectativa no es una discrepancia (TF-21).
 *    Pura. */
export function validarFacturaContraInforme(
  qr: DatosQrAfip,
  liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores'>,
): ValidacionFactura {
  const importeOk = Math.abs(qr.importe - liq.valores.total) < 0.01;
  const cuitEntidad = liq.entidad?.cuit !== undefined && liq.entidad?.cuit !== null ? String(liq.entidad.cuit) : '';
  const cuitFactura = liq.tipo === 'cliente' ? String(qr.nroDocRec ?? '') : String(qr.cuit);
  return { importeOk, cuitOk: cuitEntidad !== '' && cuitEntidad === cuitFactura, tipoOk: true };
}

/** Arma la factura normalizada que se persiste en InformeLiqNuevo.factura
 *  (miembro 'qr' de FacturaLiq). `base` es el valores.total del informe al
 *  vincular, congelado en `fiscal.base`. Sin impuestos declarados (los
 *  declara el modal en B5) y sin perfil: con `impuestos: []` el invariante de
 *  TF-4 es la misma comparación de hoy. Sin campos undefined (Firestore no los
 *  acepta). Pura. */
export function facturaDesdeQr(
  qr: DatosQrAfip,
  textoQr: string,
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
    fiscal: { base, impuestos: [] },
    perfil: null,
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
