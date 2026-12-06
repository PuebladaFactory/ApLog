/** El bloque fiscal. Lista abierta de impuestos, no campos fijos (PE-7, §5.1):
 *  Pan American trae siete conceptos además del neto, dos de ellos (ITC, CO2)
 *  impuestos internos del combustible, y una factura puede tener varias líneas
 *  de IVA a distintas alícuotas. `total` lo tipea el usuario: el invariante
 *  contra neto + impuestos es la defensa contra un dígito mal tipeado. */
export interface ValoresFiscales {
  neto: number;
  impuestos: LineaImpuesto[];
  total: number;
}

/** Una línea del bloque fiscal. `detalle`: la jurisdicción ("Capital
 *  Federal", "Mendoza"), '' si no hay. `alicuota`: en %, null cuando el
 *  impuesto no es un porcentaje (ITC, CO2, sellos en monto fijo). Las
 *  percepciones van acá (las agrega el proveedor en la factura); las
 *  retenciones, no: las practica quien paga y van en el movimiento. Qué
 *  impuesto es recuperable NO está acá: lo define el contador (§9.4). */
export interface LineaImpuesto {
  tipo: TipoImpuesto;
  detalle: string;
  alicuota: number | null;
  importe: number;
}

export type TipoImpuesto =
  | 'iva' | 'percepcionIva' | 'percepcionIibb' | 'itc' | 'co2' | 'sellos' | 'tasaMunicipal' | 'otro';

export const ETIQUETA_TIPO_IMPUESTO: Readonly<Record<TipoImpuesto, string>> = {
  iva: 'IVA',
  percepcionIva: 'Percepción IVA',
  percepcionIibb: 'Percepción IIBB',
  itc: 'ITC',
  co2: 'Impuesto al CO2',
  sellos: 'Sellos',
  tasaMunicipal: 'Tasa municipal',
  otro: 'Otro',
};

/** El juego real de alícuotas de IVA (§5.1, punto 2). */
export const ALICUOTAS_IVA: readonly number[] = [0, 2.5, 5, 10.5, 21, 27];
