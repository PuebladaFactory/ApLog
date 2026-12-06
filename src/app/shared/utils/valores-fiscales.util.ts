import { ALICUOTAS_IVA, TipoImpuesto, ValoresFiscales } from 'src/app/interfaces/valores-fiscales';
import { FormatearValorPipe } from 'src/app/shared/pipes/formatear-valor.pipe';
import { importesIguales, redondear2 } from 'src/app/shared/utils/finanzas.util';

/** Utils PUROS del bloque fiscal (neto + impuestos = total), compartidos por
 *  el comprobante externo y Facturación (frente tipos de factura, B2). Salen
 *  de comprobante-externo.util y comprobante-externo-form.util sin cambios de
 *  comportamiento. Sin Angular ni Firestore. */

const formato = new FormatearValorPipe();
const pesos = (v: number) => formato.transform(v, '$');

// ---------------------------------------------------------------------------
// Invariante de totales
// ---------------------------------------------------------------------------

/** neto + Σ impuestos.importe, SIN redondear: el redondeo lo absorbe la
 *  tolerancia de la comparación, no la suma. */
export function sumaDeValores(v: Pick<ValoresFiscales, 'neto' | 'impuestos'>): number {
  return v.impuestos.reduce((acc, l) => acc + l.importe, v.neto);
}

/** El invariante de un bloque fiscal: neto + Σ impuestos = total, comparado
 *  con la tolerancia de finanzas.util (nunca con ===). El total es el del
 *  documento, no la suma: es la defensa contra un dígito mal tipeado o un
 *  impuesto olvidado que desvíe la cuenta corriente. null si cierra; si no,
 *  el mensaje para el usuario, con los importes en el formato del locale
 *  argentino (el mismo helper que `cuadreTotales`). */
export function rechazoTotales(v: ValoresFiscales): string | null {
  const suma = sumaDeValores(v);
  if (importesIguales(suma, v.total)) return null;
  return `Neto más impuestos da ${pesos(redondear2(suma))} y el total cargado es ` +
    `${pesos(redondear2(v.total))}: revisá los importes.`;
}

// ---------------------------------------------------------------------------
// Líneas de impuesto: qué pide cada tipo
// ---------------------------------------------------------------------------

/** Cómo se carga la alícuota de una línea:
 *  - 'select': IVA, del juego legal (ALICUOTAS_IVA). No se tipea.
 *  - 'ninguna': ITC y CO2, impuestos internos en monto fijo.
 *  - 'opcional': el resto; una percepción puede venir sin alícuota impresa
 *    (la de IVA de Pan American). */
export type ModoAlicuota = 'select' | 'opcional' | 'ninguna';

export function modoAlicuota(tipo: TipoImpuesto): ModoAlicuota {
  if (tipo === 'iva') return 'select';
  if (tipo === 'itc' || tipo === 'co2') return 'ninguna';
  return 'opcional';
}

/** El detalle es la jurisdicción: lo llevan los impuestos provinciales o
 *  municipales, y 'otro' (para decir cuál es). IVA, percepción de IVA, ITC y
 *  CO2 son nacionales. */
export function llevaDetalle(tipo: TipoImpuesto): boolean {
  return tipo === 'percepcionIibb' || tipo === 'sellos' || tipo === 'tasaMunicipal' || tipo === 'otro';
}

// ---------------------------------------------------------------------------
// El bloque fiscal: valores del formulario y cuadre en vivo
// ---------------------------------------------------------------------------

/** Una línea tal como la tiene el formulario (los inputs vacíos dan null). */
export interface LineaImpuestoForm {
  tipo: TipoImpuesto;
  detalle: string | null;
  alicuota: number | string | null;
  importe: number | null;
}

export interface ValoresForm {
  neto: number | null;
  impuestos: LineaImpuestoForm[];
  total: number | null;
}

/** Los valores para el factory. **El total es el TIPEADO, nunca la suma**:
 *  es toda la razón de ser del invariante. Si la app lo calculara, una línea
 *  mal tipeada produciría en silencio un total que no coincide con el papel;
 *  así, el usuario carga lo que dice la factura y la app confirma. Lo que el
 *  tipo de impuesto no lleva (detalle, alícuota) se descarta. */
export function valoresDelFormulario(v: ValoresForm): ValoresFiscales {
  return {
    neto: Number(v.neto) || 0,
    impuestos: (v.impuestos ?? []).map(l => ({
      tipo: l.tipo,
      detalle: llevaDetalle(l.tipo) ? (l.detalle ?? '').trim() : '',
      alicuota: modoAlicuota(l.tipo) === 'ninguna' || l.alicuota === null || l.alicuota === '' || l.alicuota === undefined
        ? null
        : Number(l.alicuota),
      importe: Number(l.importe) || 0,
    })),
    total: Number(v.total) || 0,
  };
}

export interface CuadreTotales {
  /** neto + Σ impuestos, a centavos. */
  suma: number;
  /** total tipeado − suma, a centavos: > 0 falta cargar, < 0 sobra. */
  diferencia: number;
  /** Con la tolerancia del invariante (importesIguales), no con ===. */
  cierra: boolean;
  /** Para el usuario, null si cierra: dice cuánto falta o cuánto sobra, para
   *  que encuentre el renglón equivocado. */
  mensaje: string | null;
}

/** El cuadre que la pantalla muestra en vivo al lado del total. Misma
 *  comparación que `rechazoTotales` (el que valida al guardar). */
export function cuadreTotales(v: ValoresFiscales): CuadreTotales {
  const sumaExacta = sumaDeValores(v);
  const suma = redondear2(sumaExacta);
  if (importesIguales(sumaExacta, v.total)) return { suma, diferencia: 0, cierra: true, mensaje: null };
  const diferencia = redondear2(v.total - sumaExacta);
  const mensaje = diferencia > 0
    ? `Faltan ${pesos(diferencia)}: neto más impuestos da ${pesos(suma)} y el total de la factura es ` +
      `${pesos(v.total)}. Falta cargar un importe, o hay uno de menos.`
    : `Sobran ${pesos(-diferencia)}: neto más impuestos da ${pesos(suma)} y supera el total de la factura ` +
      `(${pesos(v.total)}). Hay un importe de más, o repetido.`;
  return { suma, diferencia, cierra: false, mensaje };
}

/** Aviso (NO bloqueo) cuando la alícuota de IVA elegida no es la que implica
 *  la aritmética. Pan American no imprime la alícuota: el usuario la deduce, y
 *  si elige otra el invariante pasa igual (suma el importe). Quedaría un
 *  desglose de IVA equivocado con totales correctos, y ese desglose es lo que
 *  usa el contador.
 *
 *  Acotado para no dar falsos positivos:
 *  - sólo con EXACTAMENTE una línea de IVA (con varias, la base de cada una no
 *    es el neto: no hay nada que deducir) y neto > 0;
 *  - compara el cociente importe / neto contra cada alícuota del juego legal
 *    con `importesIguales` (medio punto: el juego legal está separado por 2,5
 *    puntos como mínimo, así que a lo sumo una calza). Se compara el
 *    cociente y no el importe porque los proveedores calculan el IVA renglón
 *    por renglón: el de YPF queda a 0,0085 de neto × 21 %, fuera de la
 *    tolerancia de un importe, y no se reconocería;
 *  - si no calza ninguna (parte exenta, base distinta del neto), no avisa;
 *  - si no hay alícuota elegida, tampoco (lo marca el validador del select).
 *  null si no hay nada que avisar. */
export function avisoAlicuotaIva(v: ValoresFiscales): string | null {
  const ivas = v.impuestos.filter(l => l.tipo === 'iva');
  if (ivas.length !== 1 || !(v.neto > 0)) return null;
  const [iva] = ivas;
  if (iva.alicuota === null) return null;
  const cociente = iva.importe / v.neto;
  const implicada = ALICUOTAS_IVA.find(a => importesIguales(cociente, a / 100));
  if (implicada === undefined || implicada === iva.alicuota) return null;
  const pct = (a: number) => `${String(a).replace('.', ',')} %`;
  return `El IVA de ${pesos(iva.importe)} sobre un neto de ${pesos(v.neto)} da ${pct(implicada)}, ` +
    `no ${pct(iva.alicuota)}: revisá la alícuota. El total cierra igual, pero el desglose de IVA queda mal ` +
    `(es el que usa el contador).`;
}
