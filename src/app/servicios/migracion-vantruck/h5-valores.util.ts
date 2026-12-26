/* Herramientas de la migración a Vantruck — H5, los importes de cada lado: puro.
 *
 * El total (`aCobrar`, `aPagar`) no se toca nunca. Lo que cambia son las partes que lo explican, y
 * sólo por dos motivos:
 * - la tarifa base que venía multiplicada se guarda sin multiplicar (RD28);
 * - si las partes no dan el total, se corrigen las partes o el multiplicador (RD29).
 * No interviene ningún motor: el precio de la tarifa sólo decide qué regla corresponde. */

import { Valores } from 'src/app/interfaces/operacion';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';

export type Lado = 'cliente' | 'chofer';
export const LADOS: readonly Lado[] = ['cliente', 'chofer'];
export type FormaTotal = 'conMultiplicador' | 'soloSinMultiplicar' | 'ninguna';

export function enCentavos(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Un centavo. */
export const TOLERANCIA = 0.01 + 1e-9;

/** Con un centavo de tolerancia. Si uno no es un número, no. */
export const mismoImporte = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCIA;

/** Con qué cuenta cierra el total. El modelo nuevo guarda la tarifa base sin multiplicar; el viejo la
 *  guardaba ya multiplicada al cerrar, y sin multiplicar en una abierta o editada. */
export function formaDelTotal(base: number, multiplicador: number, resto: number, total: number): FormaTotal {
  if (Math.abs(base * multiplicador + resto - total) <= TOLERANCIA) return 'conMultiplicador';
  return Math.abs(base + resto - total) <= TOLERANCIA ? 'soloSinMultiplicar' : 'ninguna';
}

/** Medio centavo justo no entra: ahí el redondeo ya no reproduce el importe. */
const MEDIO_CENTAVO = 0.005 - 1e-9;

/** La base sin multiplicar: a centavos, si así vuelve a dar el importe (RD28). */
export function sinMultiplicar(importe: number, multiplicador: number): number {
  const cociente = importe / multiplicador;
  // `|| 0`: un -0 es 0.
  const redondeado = enCentavos(cociente) || 0;
  return Math.abs(redondeado * multiplicador - importe) < MEDIO_CENTAVO ? redondeado : cociente;
}

/** Los cuatro importes que explican el total de un lado. */
export interface Partes {
  tarifaBase: number;
  kmAdicional: number;
  acompValor: number;
  adExtraValor: number;
}

const restoDe = (p: Partes): number => p.kmAdicional + p.acompValor + p.adExtraValor;

export const totalDe = (v: Valores, lado: Lado): number => (lado === 'cliente' ? v.cliente.aCobrar : v.chofer.aPagar);

/** Si el lado cierra con la cuenta de los lectores del modelo nuevo. */
export function cierraEnElModeloNuevo(v: Valores, lado: Lado, multiplicador: number): boolean {
  const { tarifaBase, kmAdicional, acompValor, adExtraValor = 0 } = v[lado];
  return formaDelTotal(tarifaBase, multiplicador, kmAdicional + acompValor + adExtraValor, totalDe(v, lado)) === 'conMultiplicador';
}

/** Las cuatro correcciones de RD29, en su orden. */
export const REGLAS = ['totalCero', 'multiplicadorCero', 'kmPersonalizada', 'baseManual'] as const;
export type Regla = typeof REGLAS[number];

export interface LadoViejo {
  total: number;
  multiplicador: number;
  partes: Partes;
  nivel: RefTarifaAplicada['nivel'] | 'eventual';
  /** El de la categoría de su referencia, en la columna del lado; en una eventual, el valor que se cargó. */
  precio: number;
}

export interface LadoNuevo {
  /** Con qué cuenta cerraban los valores viejos. */
  forma: FormaTotal;
  /** La base venía multiplicada y se dividió (RD28). */
  convertida: boolean;
  /** Las de RD29 que se aplicaron: ninguna, una, o 'multiplicadorCero' y 'baseManual'. */
  reglas: Regla[];
  multiplicador: number;
  partes: Partes;
  problema: string | null;
}

/** Deja el lado en la forma del modelo nuevo, sin tocar su total. */
export function corregirLado({ total, multiplicador, partes: viejas, nivel, precio }: LadoViejo): LadoNuevo {
  const nuevo: LadoNuevo = {
    forma: formaDelTotal(viejas.tarifaBase, multiplicador, restoDe(viejas), total),
    convertida: false, reglas: [], multiplicador, partes: { ...viejas }, problema: null,
  };
  /** El importe se puso a mano: la base es lo que falta para dar el total. */
  const baseAMano = () => {
    nuevo.reglas.push('baseManual');
    nuevo.partes.tarifaBase = sinMultiplicar(total - restoDe(viejas), nuevo.multiplicador);
    if (nuevo.partes.tarifaBase < 0) nuevo.problema = 'los adicionales superan el total: la tarifa base daría negativa';
  };

  if (total === 0 && (nuevo.forma !== 'conMultiplicador' || (multiplicador !== 0 && precio !== 0))) {
    // La forma que escribe ValoresTarifaService con multiplicador 0.
    nuevo.reglas.push('totalCero');
    nuevo.multiplicador = 0;
    nuevo.partes = { tarifaBase: 0, kmAdicional: 0, acompValor: 0, adExtraValor: 0 };
  } else if (total !== 0 && multiplicador === 0) {
    nuevo.reglas.push('multiplicadorCero');
    nuevo.multiplicador = 1;
    if (formaDelTotal(viejas.tarifaBase, 1, restoDe(viejas), total) !== 'conMultiplicador') baseAMano();
  } else if (nuevo.forma === 'soloSinMultiplicar') {
    nuevo.convertida = true;
    nuevo.partes.tarifaBase = sinMultiplicar(viejas.tarifaBase, multiplicador);
  } else if (nuevo.forma === 'ninguna') {
    if (nivel === 'personalizada' && viejas.tarifaBase === 0 && viejas.kmAdicional === 0 && precio === 0) {
      // Al cerrarla, la app vieja sumó los km al total y no los guardó.
      nuevo.reglas.push('kmPersonalizada');
      nuevo.partes.kmAdicional = enCentavos(total - viejas.acompValor - viejas.adExtraValor);
      if (nuevo.partes.kmAdicional < 0) nuevo.problema = 'los adicionales superan el total: los km darían negativos';
    } else baseAMano();
  }

  if (!nuevo.problema && formaDelTotal(nuevo.partes.tarifaBase, nuevo.multiplicador, restoDe(nuevo.partes), total) !== 'conMultiplicador') {
    nuevo.problema = 'las partes nuevas no dan su total viejo';
  }
  return nuevo;
}

/** Un importe escrito como texto en formato argentino, o null si es ambiguo. Con coma, uno o dos
 *  decimales: "1,500" podría ser mil quinientos. */
export function importeDeTexto(texto: string): number | null {
  if (!/^(\d+|[1-9]\d{0,2}(\.\d{3})+)(,\d{1,2})?$/.test(texto)) return null;
  return Number(texto.replace(/\./g, '').replace(',', '.'));
}
