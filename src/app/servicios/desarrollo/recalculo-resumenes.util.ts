/* La comparación del Recálculo de resúmenes, sin lecturas ni escrituras. La usan
 * `RecalculoResumenesService` (simular y ejecutar) y H8, el verificador de la migración a Vantruck,
 * que comprueba con ella que recalcular no cambiaría nada. */

import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { ResumenOpNuevo } from 'src/app/interfaces/resumen-op-nuevo';

export type EstadoDiferencia = 'nuevo' | 'distinto' | 'sobra';

export interface DiferenciaResumen {
  id: string;
  estado: EstadoDiferencia;
  /** Solo en 'distinto': "campo: guardado → recalculado". */
  campos: string[];
}

const TOLERANCIA = 0.005;

/** Las que suman en los resúmenes. */
export function sinAbiertas(ops: readonly ConId<Operacion>[]): ConId<Operacion>[] {
  return ops.filter(op => op.estado?.ciclo !== 'abierta');
}

export function compararResumenes(
  recalculados: ReadonlyMap<string, ResumenOpNuevo>, guardados: readonly ConId<ResumenOpNuevo>[],
): { iguales: number; diferencias: DiferenciaResumen[] } {
  const guardadosPorId = new Map(guardados.map(g => [g.id, g]));
  const diferencias: DiferenciaResumen[] = [];
  let iguales = 0;
  for (const [id, recalculado] of recalculados) {
    const guardado = guardadosPorId.get(id);
    if (!guardado) {
      diferencias.push({ id, estado: 'nuevo', campos: [] });
      continue;
    }
    const campos = compararMetricas(guardado, recalculado);
    if (campos.length === 0) iguales++;
    else diferencias.push({ id, estado: 'distinto', campos });
  }
  for (const g of guardados) {
    if (!recalculados.has(g.id)) diferencias.push({ id: g.id, estado: 'sobra', campos: [] });
  }
  return { iguales, diferencias };
}

/** Un resumen que no suma nada: el que deja la baja de su única operación. */
export function esResumenEnCero(resumen: ResumenOpNuevo): boolean {
  return Object.values(metricasPlanas(resumen)).every(n => Math.abs(n) <= TOLERANCIA);
}

/** Campos métricos con diferencia mayor a la tolerancia (redondeo). */
function compararMetricas(guardado: ResumenOpNuevo, recalculado: ResumenOpNuevo): string[] {
  const a = metricasPlanas(guardado);
  const b = metricasPlanas(recalculado);
  const campos: string[] = [];
  for (const k of Object.keys(b)) {
    if (Math.abs(a[k] - b[k]) > TOLERANCIA) campos.push(`${k}: ${a[k]} → ${b[k]}`);
  }
  return campos;
}

function metricasPlanas(resumen: ResumenOpNuevo): Record<string, number> {
  const r = resumen as Partial<ResumenOpNuevo>;
  const out: Record<string, number> = {};
  for (const k of ['cantidadOps', 'kmRecorridos', 'acompanianteOps', 'acompanianteCantidadTotal', 'ganancia'] as const) {
    out[k] = Number(r[k] ?? 0);
  }
  for (const lado of ['cliente', 'chofer'] as const) {
    for (const k of ['tarifaBase', 'kmAdicional', 'acompValor', 'adExtraValor', 'total'] as const) {
      out[`${lado}.${k}`] = Number(r[lado]?.[k] ?? 0);
    }
    for (const n of ['general', 'especial', 'personalizada', 'eventual'] as const) {
      out[`${lado}.niveles.${n}`] = Number(r[lado]?.niveles?.[n] ?? 0);
    }
  }
  return out;
}
