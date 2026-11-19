/** Reglas puras del recálculo por vigencia (docs/disenos/vigencia-de-tarifas-y-recalculo.md,
 *  "Contratos → Plan por lado"). Funciones puras, sin Angular: las usan el coordinador por
 *  operación (OperacionService.recalcularPorVigencia), el alcance de la herramienta y la
 *  edición de un InformeOp (componerValores, EdicionInformeOpService.calcular). */

import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { AlcanceRecalculo, LadoRecalculo, MotivoExclusionRecalculo, OpRecalculable } from 'src/app/interfaces/recalculo-vigencia';
import { VersionEnFecha } from './vigencia-tarifa.util';
import { fechaLegible } from './fecha.util';

const LADOS: LadoRecalculo[] = ['cliente', 'chofer'];

function refDe(op: Operacion, lado: LadoRecalculo): RefTarifaAplicada | null {
  return lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
}

/** Lado libre según la regla: estado.proforma.<lado> y estado.liquidacion.<lado> en falso. */
export function ladoLibre(op: Operacion, lado: LadoRecalculo): boolean {
  return !op.estado?.proforma?.[lado] && !op.estado?.liquidacion?.[lado];
}

/** Los lados de `op` que se recalculan contra el linaje y la versión nueva, o el motivo de
 *  exclusión. Sólo mira la operación y el linaje: el estado de los InformeOp lo mira el
 *  coordinador. null si ningún lado está en el linaje (o la operación es eventual) o si los
 *  que están ya apuntan a la versión que rige en op.fecha.
 *  Orden: primero qué versión rige en op.fecha (sin una sola, no hay contra qué alinear);
 *  después qué lados difieren; recién ahí si están libres. Un lado no libre que ya está
 *  alineado no excluye nada. */
export function planDeLados(
  op: Operacion,
  idsLinaje: Set<string>,
  versionEnFecha: (fecha: string) => VersionEnFecha<{ idTarifa: string }>,
): { lados: LadoRecalculo[]; idNuevo: string } | { excluida: MotivoExclusionRecalculo } | null {
  if (op.datosTarifaEventual !== null) return null;
  const enLinaje = LADOS.filter(lado => {
    const ref = refDe(op, lado);
    return !!ref && idsLinaje.has(ref.idTarifa);
  });
  if (enLinaje.length === 0) return null;

  const version = versionEnFecha(op.fecha);
  if (version.tipo === 'ninguna') return { excluida: 'sinVersionEnFecha' };
  if (version.tipo === 'varias') return { excluida: 'linajeAmbiguo' };
  const idNuevo = version.version.idTarifa;

  const lados = enLinaje.filter(lado => refDe(op, lado)!.idTarifa !== idNuevo);
  if (lados.length === 0) return null;
  if (lados.some(lado => !ladoLibre(op, lado))) return { excluida: 'ladoNoLibre' };
  return { lados, idNuevo };
}

/** La referencia re-apuntada: la misma sección y categoría (por orden y con el mismo nombre),
 *  con el idTarifa y las etiquetas de la versión nueva. null si la versión nueva no la tiene
 *  o si el nombre no coincide (→ 'noCalculable').
 *  Por qué el nombre: RefTarifaAplicada identifica sección y categoría por `orden`, y una
 *  versión que reordene o reemplace categorías haría caer el mismo orden en otra categoría,
 *  sin error. Rechaza, nunca adivina: no busca la categoría por nombre en otro orden ni
 *  vuelve a resolver la jerarquía (sería elegir otra tarifa que la que eligió el usuario). */
export function refReapuntada(ref: RefTarifaAplicada, version: Tarifa | TarifaEspecial): RefTarifaAplicada | null {
  const seccion = version.secciones?.find(s => s.orden === ref.seccion);
  if (!seccion) return null;
  const nombreSeccionRef = ref.nombreSeccion ?? null;
  if (nombreSeccionRef !== null && seccion.nombre !== nombreSeccionRef) return null;
  const categoria = (seccion.categorias as { orden: number; nombre: string }[] | undefined)?.find(c => c.orden === ref.categoria);
  if (!categoria || categoria.nombre !== ref.nombreCategoria) return null;
  return {
    ...ref,
    idTarifa: version.idTarifa,
    nombreTarifa: version.nombre,
    nombreSeccion: seccion.nombre ?? null,
    nombreCategoria: categoria.nombre,
  };
}

/** Si los InformeOp de los lados a recalcular de una CERRADA no están como
 *  dicen las banderas de la operación (que planDeLados ya exigió libres):
 *  'activo' y sin idInfLiq. Devuelve el detalle de la inconsistencia, o null.
 *  bloqueadoPorContraparte no se mira (0.4). Lo usan el coordinador, sobre
 *  lo releído, y el alcance, sobre la lectura agrupada. */
export function inconsistenciaInformesRecalculo(
  lados: LadoRecalculo[],
  informes: Record<LadoRecalculo, InformeOpNuevo | null>,
): string | null {
  for (const lado of lados) {
    const inf = informes[lado];
    if (!inf) return `el InformeOp del lado ${lado} está ausente`;
    if (inf.estado !== 'activo') return `el InformeOp del lado ${lado} está en '${inf.estado}'`;
    if (inf.idInfLiq) return `el InformeOp del lado ${lado} está dentro de una liquidación`;
  }
  return null;
}

/** valoresNuevos con los `lados` tomados de `recalculado` y el resto de
 *  `guardado` (0.5: el lado que no se recalcula conserva lo guardado). Copias
 *  superficiales por lado: no comparte objetos con ninguna de las dos. */
export function componerValores(guardado: Valores, recalculado: Valores, lados: LadoRecalculo[]): Valores {
  return {
    cliente: { ...(lados.includes('cliente') ? recalculado.cliente : guardado.cliente) },
    chofer: { ...(lados.includes('chofer') ? recalculado.chofer : guardado.chofer) },
  };
}

/** Por qué no se recalcula, en palabras del panel y de los rechazos del coordinador. */
export const ETIQUETA_MOTIVO_RECALCULO: Readonly<Record<MotivoExclusionRecalculo, string>> = {
  ladoNoLibre: 'un lado a recalcular está en una proforma o liquidado',
  inconsistente: 'el estado de la operación no coincide con el de sus InformeOp',
  noCalculable: 'no se pudieron calcular los valores con la versión nueva',
  sinVersionEnFecha: 'la tarifa no tiene una versión que rija en la fecha de la operación',
  linajeAmbiguo: 'más de una versión de la tarifa rige en la fecha de la operación',
};

/** Texto de una exclusión o de un rechazo del coordinador. `etiqueta`: la de
 *  la operación (etiquetaOp); `detalle`: lo concreto, si lo hay. */
export function mensajeExclusionRecalculo(etiqueta: string | number, motivo: MotivoExclusionRecalculo, detalle?: string): string {
  return `La operación ${etiqueta} no se recalcula: ${ETIQUETA_MOTIVO_RECALCULO[motivo]}${detalle ? ` (${detalle})` : ''}.`;
}

/** El orden en que se recalcula el alcance: abiertas primero (sólo tocan su
 *  documento), después cerradas, cada grupo como lo ordenó calcularAlcance
 *  (por fecha). Las tandas son los primeros TAMANIO_TANDA de esta cola. Lo
 *  usan RecalculoVigenciaService.ejecutarTanda y el panel (cuántas entran en
 *  la tanda y qué se confirma). */
export function colaRecalculo(alcance: Pick<AlcanceRecalculo, 'abiertas' | 'cerradas'>): OpRecalculable[] {
  return [...alcance.abiertas, ...alcance.cerradas];
}

/** Texto fijo del log de una operación recalculada (punto 5). */
export function textoLogRecalculo(nombreTarifa: string, desde: string): string {
  return `Recálculo por vigencia: ${nombreTarifa} desde ${fechaLegible(desde.slice(0, 10))}`;
}
