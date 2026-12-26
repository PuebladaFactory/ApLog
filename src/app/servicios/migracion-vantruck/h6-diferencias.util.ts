/* Herramientas de la migración a Vantruck — H6, las liquidaciones que no cierran con sus operaciones: puro.
 *
 * La vigente que no cierra lleva un renglón más con la diferencia (RD32). De dónde sale se busca comparando
 * cada operación con su fila de `infOpLiq*`, el importe con el que se liquidó. Eso es sólo para el informe:
 * no cambia nada de lo que se escribe. */

import { DescuentoLiq, TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { clasificarFecha } from './fecha-legada.util';
import { enCentavos, TOLERANCIA } from './h5-valores.util';
import { cierra, LiquidacionVieja } from './h6-lectura.util';
import { claveReferencia, DocLegado } from './mapeo-ids.util';
import { esMapa, Mapa } from './valores-legados.util';

export const CONCEPTO_DIFERENCIA = 'Diferencia con el detalle del sistema anterior';

/** El renglón que hace cerrar la liquidación, o null si ya cierra. */
export function renglonDeDiferencia(subtotales: number, descuentos: number, total: number): DescuentoLiq | null {
  if (cierra(subtotales, descuentos, total)) return null;
  return { concepto: CONCEPTO_DIFERENCIA, valor: enCentavos(total - subtotales - descuentos) };
}

/** Dónde guardó la app vieja cada renglón liquidado. La fila no dice de qué liquidación es: se la
 *  encuentra por el tipo de la liquidación y el `idOperacion` (M7). */
export const COLECCION_DE_FILAS = {
  cliente: 'infOpLiqClientes', chofer: 'infOpLiqChoferes', proveedor: 'infOpLiqProveedores',
} as const satisfies Record<TipoEntidadLiq, string>;
export const COLECCIONES_DE_FILAS = Object.values(COLECCION_DE_FILAS);
export type FilasLiquidadas = Record<typeof COLECCIONES_DE_FILAS[number], DocLegado[]>;

export interface LiquidacionConDiferencia {
  liq: LiquidacionVieja;
  /** Los de sus operaciones. */
  informes: readonly InformeOpNuevo[];
  diferencia: number;
}

export interface OperacionConDiferencia {
  /** null si la operación no existe. */
  numeroOperacion: number | null;
  /** El de su documento; si la operación no existe, el legado. */
  id: string;
  fecha: string | null;
  /** null si no tiene fila, o si la fila no tiene un importe legible. */
  importeAlLiquidar: number | null;
  importeMigrado: number | null;
  diferencia: number | null;
  /** H5 le puso la base a mano a ese lado: por RD29 (corrigió sus partes) o por RD30 (la protegió).
   *  null no asegura que no lo haya corregido: en una eventual va en otro campo. */
  tarifaBaseManual: number | null;
  nota: string | null;
}

export interface DetalleDeDiferencia {
  liquidacion: string;
  total: number;
  diferencia: number;
  operacionesComparadas: number;
  /** Sólo las que difieren, las que no tienen fila y las que no existen. */
  operaciones: OperacionConDiferencia[];
  explicado: number;
  sinExplicar: number;
}

function filaDe(filas: readonly DocLegado[]): Map<string, Mapa> {
  const porOperacion = new Map<string, Mapa>();
  for (const { data } of filas) {
    const clave = claveReferencia(data['idOperacion']);
    if (clave) porOperacion.set(clave, data);
  }
  return porOperacion;
}

function importeDe(fila: Mapa | undefined): number | null {
  const valores = fila?.['valores'];
  const total = esMapa(valores) ? valores['total'] : undefined;
  return typeof total === 'number' && Number.isFinite(total) ? total : null;
}

export function explicarDiferencias(conDiferencia: readonly LiquidacionConDiferencia[], filas: FilasLiquidadas): DetalleDeDiferencia[] {
  const porTipo = {
    cliente: filaDe(filas.infOpLiqClientes), chofer: filaDe(filas.infOpLiqChoferes), proveedor: filaDe(filas.infOpLiqProveedores),
  };
  return conDiferencia.map(({ liq, informes, diferencia }) => {
    const migrados = new Map(informes.map(i => [i.idOperacion, i]));
    const operaciones: OperacionConDiferencia[] = [];
    for (const { legado, op } of liq.referencias) {
      const fila = porTipo[liq.tipo].get(legado);
      const importeAlLiquidar = importeDe(fila);
      const informe = op && migrados.get(op.id);
      const importeMigrado = informe ? informe.valores.total : null;
      const suya = importeAlLiquidar === null ? null : enCentavos(importeAlLiquidar - (importeMigrado ?? 0));
      if (op && suya !== null && Math.abs(suya) <= TOLERANCIA) continue;
      const notas = [
        ...(op ? [] : ['la operación no existe']),
        ...(fila ? [] : [`no tiene fila en ${COLECCION_DE_FILAS[liq.tipo]}`]),
        ...(fila && importeAlLiquidar === null ? ['su fila no tiene un importe legible'] : []),
      ];
      operaciones.push({
        numeroOperacion: op ? op.data.numeroOperacion : null,
        id: op ? op.id : legado,
        fecha: op ? op.data.fecha : clasificarFecha(fila?.['fecha']).dia,
        importeAlLiquidar, importeMigrado, diferencia: suya,
        tarifaBaseManual: informe?.valores.tarifaBaseManual ?? null,
        nota: notas.join('; ') || null,
      });
    }
    const explicado = enCentavos(operaciones.reduce((acc, o) => acc + (o.diferencia ?? 0), 0));
    return {
      liquidacion: liq.donde, total: liq.valores.total, diferencia, operacionesComparadas: liq.referencias.length, operaciones,
      explicado, sinExplicar: enCentavos(diferencia - explicado),
    };
  });
}
