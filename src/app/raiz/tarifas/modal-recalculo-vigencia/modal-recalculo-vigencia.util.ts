/** Reglas puras del panel del recálculo por vigencia (frente vigencia de
 *  tarifas, bloque 4; ModalRecalculoVigenciaComponent): el mapeo del alcance a
 *  las tablas, los badges de los avisos y los textos. Sin Angular. */

import {
  AlcanceRecalculo, AvisoRecalculo, ContraparteEnLiquidacion, LadoRecalculo, MotivoExclusionRecalculo, OpRecalculable,
} from 'src/app/interfaces/recalculo-vigencia';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { fechaLegible } from 'src/app/shared/utils/fecha.util';
import { ETIQUETA_MOTIVO_RECALCULO } from 'src/app/shared/utils/recalculo-vigencia.util';

export const ETIQUETA_LADO_RECALCULO: Readonly<Record<LadoRecalculo, string>> = {
  cliente: 'Cliente',
  chofer: 'Chofer',
};

const ESTADO_INFORME: Readonly<Record<ContraparteEnLiquidacion['estado'], string>> = {
  borrador: 'borrador',
  emitido: 'emitido',
  facturado: 'facturado',
};

/** Un lado de una fila: de qué versión a cuál, y los montos. */
export interface LadoFilaRecalculo {
  lado: string;
  de: string;
  a: string;
  actual: number;
  nuevo: number;
  diferencia: number;
}

export interface BadgeRecalculo {
  aviso: AvisoRecalculo;
  texto: string;
}

export interface FilaRecalculo {
  id: string;
  numero: string | number;
  fecha: string;
  cliente: string;
  chofer: string;
  lados: LadoFilaRecalculo[];
  badges: BadgeRecalculo[];
}

/** El texto de un aviso, para el badge de la fila. 'contraparteEnLiquidacion'
 *  dice de qué informe: un borrador no tiene número todavía (numeroInterno se
 *  asigna al emitir), así que se nombra como borrador. */
export function textoAviso(aviso: AvisoRecalculo, contraparte: ContraparteEnLiquidacion | null): string {
  switch (aviso) {
    case 'otroLadoDesfasado':
      return 'el otro lado no coincide con su tarifa: no se toca';
    case 'comisionLiquidada':
      return 'la comisión del vendedor ya se liquidó: queda un ajuste para su próxima liquidación';
    case 'contraparteEnLiquidacion': {
      if (!contraparte) return 'se actualiza el total de referencia del informe de la contraparte';
      const estado = ESTADO_INFORME[contraparte.estado] ?? contraparte.estado;
      if (contraparte.numeroInterno) {
        return `se actualiza el total de referencia del informe ${contraparte.numeroInterno} (${estado})`;
      }
      return contraparte.estado === 'borrador'
        ? 'se actualiza el total de referencia de un borrador de liquidación'
        : `se actualiza el total de referencia de un informe ${estado}, sin número`;
    }
  }
}

export function badgesDe(item: OpRecalculable): BadgeRecalculo[] {
  return item.avisos.map(aviso => ({ aviso, texto: textoAviso(aviso, item.contraparteEnLiquidacion) }));
}

/** Nombre de una referencia con la fecha de su versión: "General desde 01/03/2026". */
function versionDe(ref: RefTarifaAplicada, vigenciaDe: (idTarifa: string) => string | null): string {
  const desde = vigenciaDe(ref.idTarifa);
  return desde ? `${ref.nombreTarifa} desde ${fechaLegible(desde.slice(0, 10))}` : ref.nombreTarifa;
}

/** Las filas de una tabla del panel. `vigenciaDe`: la vigenciaDesde de una
 *  versión del linaje por su id (null si no está). */
export function filasRecalculo(items: OpRecalculable[], vigenciaDe: (idTarifa: string) => string | null): FilaRecalculo[] {
  return items.map(item => ({
    id: item.op.idOperacion,
    numero: item.op.numeroOperacion ?? item.op.idOperacion,
    fecha: fechaLegible(item.op.fecha),
    cliente: item.op.cliente?.razonSocial ?? '',
    chofer: item.op.chofer ? `${item.op.chofer.apellido} ${item.op.chofer.nombre}` : '',
    lados: item.lados.map(l => ({
      lado: ETIQUETA_LADO_RECALCULO[l.lado],
      de: versionDe(l.refActual, vigenciaDe),
      a: versionDe(l.refNueva, vigenciaDe),
      actual: l.totalActual,
      nuevo: l.totalNuevo,
      diferencia: l.totalNuevo - l.totalActual,
    })),
    badges: badgesDe(item),
  }));
}

/** "2 un lado a recalcular está en una proforma o liquidado · 1 …", en el orden de las etiquetas. */
export function resumenMotivosRecalculo(porMotivo: Partial<Record<MotivoExclusionRecalculo, number>>): string {
  return (Object.keys(ETIQUETA_MOTIVO_RECALCULO) as MotivoExclusionRecalculo[])
    .filter(m => (porMotivo[m] ?? 0) > 0)
    .map(m => `${porMotivo[m]} ${ETIQUETA_MOTIVO_RECALCULO[m]}`)
    .join(' · ');
}

/** La suma de las diferencias (nuevo − actual) por lado, para la confirmación. */
export function sumaDiferencias(items: OpRecalculable[]): Record<LadoRecalculo, number> {
  const suma: Record<LadoRecalculo, number> = { cliente: 0, chofer: 0 };
  items.forEach(item => item.lados.forEach(l => { suma[l.lado] += l.totalNuevo - l.totalActual; }));
  return suma;
}

/** El alcance sin las operaciones ya procesadas: lo que toma "Continuar"
 *  (bloque 4: el alcance se reusa, no se recalcula). Procesada = se intentó
 *  (recalculada, con falla u omitida); las sin procesar de una tanda detenida
 *  siguen pendientes. Las excluidas y los contadores no cambian. */
export function alcanceRestante(alcance: AlcanceRecalculo, procesadas: ReadonlySet<string>): AlcanceRecalculo {
  const pendiente = (r: OpRecalculable) => !procesadas.has(r.op.idOperacion);
  return { ...alcance, abiertas: alcance.abiertas.filter(pendiente), cerradas: alcance.cerradas.filter(pendiente) };
}

/** Título del panel (0.2: alinear desde una fecha, nunca "aplicar la versión X"). */
export function tituloRecalculo(nombreTarifa: string, desde: string): string {
  return `Alinear operaciones con ${nombreTarifa} desde ${fechaLegible(desde.slice(0, 10))}`;
}

/** Subtítulo: lo que hace el panel, y las versiones posteriores a `desde` si
 *  el linaje las tiene (una operación de esas fechas queda con la suya). */
export function subtituloRecalculo(desde: string, vigencias: string[]): string {
  const base = 'Cada operación queda con la versión de esta tarifa que rige en su fecha';
  const posteriores = vigencias.map(v => v.slice(0, 10)).filter(v => v > desde.slice(0, 10)).sort();
  if (posteriores.length === 0) return `${base}.`;
  return `${base}: incluye las versiones desde ${posteriores.map(v => fechaLegible(v)).join(', ')}.`;
}

/** La línea informativa de las eventuales con acompañante (sólo cuando el
 *  linaje es la General: calcularAlcance cuenta 0 si no). null si no hay. */
export function textoEventuales(cantidad: number): string | null {
  if (cantidad <= 0) return null;
  const sujeto = cantidad === 1 ? '1 operación eventual del rango tiene' : `${cantidad} operaciones eventuales del rango tienen`;
  return `${sujeto} acompañante. Las eventuales toman el valor del acompañante de la tarifa General vigente a su fecha, ` +
    'así que esta versión las afecta si en algún momento se recalculan (por ejemplo, al cerrarlas o al editar su informe). ' +
    'No quiere decir que hoy estén mal, y este panel no las toca.';
}
