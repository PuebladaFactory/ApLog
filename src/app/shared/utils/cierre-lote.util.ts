import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { AvisoCierre, OpCerrable, SeleccionLote } from 'src/app/interfaces/cierre-lote';
import { MotivoRechazoCierre } from './cierre-op.util';

/** Reglas puras de la selección del cierre en lote en tablero-op y de la
 *  revisión (frente cierre en lote, bloque 6; diseño:
 *  docs/disenos/cierre-en-lote.md). Molde de la selección:
 *  LiquidacionNuevaComponent (Set de ids, toggle, getter que intersecta). */

function esAbierta(op: Operacion): boolean {
  return op.estado?.ciclo === 'abierta';
}

/** Lo que se preselecciona al entrar al modo selección: las abiertas
 *  MARCADAS de lo visible, en el orden de la pantalla, hasta el tope. Una
 *  sin marcar entra sólo tildada de a una. `recortadas`: marcadas que
 *  quedaron afuera por el tope. */
export function preseleccionMarcadas(
  visibles: readonly ConId<Operacion>[], max: number,
): { seleccion: Set<string>; recortadas: number } {
  const marcadas = visibles.filter(op => esAbierta(op) && op.listaParaCerrar != null);
  return {
    seleccion: new Set(marcadas.slice(0, max).map(op => op.idOperacion)),
    recortadas: Math.max(0, marcadas.length - max),
  };
}

export type ResultadoAlternar = 'agregada' | 'quitada' | 'tope' | 'noCerrable';

/** Tilda o destilda una operación. Muta `seleccion`. El tope se aplica al
 *  tildar, sobre la selección entera (también lo oculto por el filtro): así
 *  lo que llegue al lote nunca lo supera, aunque después se saque un filtro.
 *  Destildar siempre se puede. */
export function alternarSeleccion(
  seleccion: Set<string>, op: ConId<Operacion>, max: number,
): ResultadoAlternar {
  if (seleccion.has(op.idOperacion)) {
    seleccion.delete(op.idOperacion);
    return 'quitada';
  }
  if (!esAbierta(op)) return 'noCerrable';
  if (seleccion.size >= max) return 'tope';
  seleccion.add(op.idOperacion);
  return 'agregada';
}

/** Sobre qué vale la acción: la intersección de la selección con lo
 *  visible, sólo abiertas, en el orden de la pantalla (como el molde: lo que
 *  el filtro esconde no se cierra). */
export function seleccionVisible(
  seleccion: ReadonlySet<string>, visibles: readonly ConId<Operacion>[],
): ConId<Operacion>[] {
  return visibles.filter(op => seleccion.has(op.idOperacion) && esAbierta(op));
}

/** Ante una emisión del listener del mismo rango: saca de la selección los
 *  ids que ya no están abiertos en el período (se cerraron, se dieron de baja
 *  o cambiaron de fecha). No vuelve a preseleccionar: no pisa los destildes.
 *  Un cambio de rango no poda: limpia (la selección anterior no se refiere a
 *  nada del rango nuevo). */
export function podarSeleccion(
  seleccion: ReadonlySet<string>, periodo: readonly ConId<Operacion>[],
): Set<string> {
  const abiertas = new Set(periodo.filter(esAbierta).map(op => op.idOperacion));
  return new Set([...seleccion].filter(id => abiertas.has(id)));
}

/** La salida de la revisión, para la ejecución (bloque 7): las tildadas de
 *  los grupos 1 y 2, separadas por el grupo por el que entraron. Las sin
 *  marcar entran sólo si el usuario confirmó su grupo. */
export function armarSeleccionLote(
  cerrablesMarcadas: readonly OpCerrable[],
  cerrablesSinMarcar: readonly OpCerrable[],
  tildadas: ReadonlySet<string>,
  incluirSinMarcar: boolean,
): SeleccionLote {
  return {
    marcadas: cerrablesMarcadas.filter(c => tildadas.has(c.op.idOperacion)).map(c => c.op),
    sinMarcar: incluirSinMarcar
      ? cerrablesSinMarcar.filter(c => tildadas.has(c.op.idOperacion)).map(c => c.op)
      : [],
  };
}

/** Cuántas cerrables tienen cada aviso (sólo los presentes), en el orden de
 *  ETIQUETA_AVISO: el resumen de la cabecera del grupo. */
export function contarAvisos(cerrables: readonly OpCerrable[]): { aviso: AvisoCierre; cantidad: number }[] {
  return (Object.keys(ETIQUETA_AVISO) as AvisoCierre[])
    .map(aviso => ({ aviso, cantidad: cerrables.filter(c => c.avisos.includes(aviso)).length }))
    .filter(x => x.cantidad > 0);
}

/** Texto corto de cada aviso, para el badge de la fila y el resumen. */
export const ETIQUETA_AVISO: Record<AvisoCierre, string> = {
  sinKm: '0 km',
  sinDocumentacion: 'sin documentación',
  sinAdicional: 'sin adicional',
  multiplicadorCero: 'multiplicador en 0',
  eventualValorCero: 'eventual con valor 0',
  acompanianteSinCantidad: 'acompañante sin cantidad',
  acompEventualSinGeneral: 'acompañante sin General vigente',
  totalCero: 'total en 0',
};

/** Texto corto de cada motivo de rechazo, para el resumen del grupo "No se
 *  pueden cerrar". El detalle de cada operación es su `mensaje`. */
export const ETIQUETA_MOTIVO: Record<MotivoRechazoCierre, string> = {
  noAbierta: 'no está abierta',
  enLiquidacion: 'en liquidación',
  resumenProcesado: 'ya procesada en resúmenes',
  numeroInvalido: 'con un número inválido',
  sinValores: 'sin valores',
  valoresNoFinitos: 'con valores no numéricos',
  valoresDesfasados: 'con valores desfasados de su tarifa',
  informeOpExistente: 'ya tiene informe',
  armadoFallido: 'con error al armar el cierre',
};

/** "3 sin valores · 1 ya tiene informe", en el orden de ETIQUETA_MOTIVO. */
export function resumenMotivos(porMotivo: Partial<Record<MotivoRechazoCierre, number>>): string {
  return (Object.keys(ETIQUETA_MOTIVO) as MotivoRechazoCierre[])
    .filter(m => (porMotivo[m] ?? 0) > 0)
    .map(m => `${porMotivo[m]} ${ETIQUETA_MOTIVO[m]}`)
    .join(' · ');
}
