/* El cálculo del Recálculo de comisiones, sin lecturas ni escrituras. Lo usan
 * `RecalculoComisionesService` (simular y ejecutar) y la verificación de H10 (migración a
 * Vantruck), que comprueba con él que no quede ninguna comisión por inventar. */

import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { AsignacionVenta } from 'src/app/interfaces/vendedor-nuevo';
import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { ComisionCalculada, ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';

export type EstadoDiferenciaComision = 'nueva' | 'distinta' | 'anular';

export interface DiferenciaComision {
  id: string;
  estado: EstadoDiferenciaComision;
  numeroOperacion: number | null;
  /** Solo en 'distinta' / 'anular': "campo: guardado → recalculado". */
  campos: string[];
}

export interface ErrorComision {
  idOperacion: string;
  numeroOperacion: number | null;
  mensaje: string;
}

export interface ComisionesRecalculadas {
  esperadas: Map<string, ComisionVenta>;
  diferencias: DiferenciaComision[];
  iguales: number;
  errores: ErrorComision[];
  opsConVendedores: number;
  escriturasOps: EscrituraBatch[];
  escriturasComisiones: EscrituraBatch[];
}

/** `cerradas`: las que no están abiertas. `asignacionesDe`: las vigentes de un cliente, para
 *  completar las operaciones sin snapshot. */
export function recalcularComisiones(
  cerradas: readonly ConId<Operacion>[],
  guardadas: readonly ConId<ComisionVenta>[],
  asignacionesDe: (idCliente: string) => readonly AsignacionVenta[],
  factory: ComisionVentaFactoryService,
  ahora: number,
): ComisionesRecalculadas {
  const COLECCION = ComisionVentaFactoryService.COLECCION;
  const guardadasPorId = new Map<string, ConId<ComisionVenta>>();
  for (const g of guardadas) guardadasPorId.set(g.id, g);

  const esperadas = new Map<string, ComisionVenta>();
  const soloGuardadas = new Set<string>();
  const errores: ErrorComision[] = [];
  const escriturasOps: EscrituraBatch[] = [];
  let opsConVendedores = 0;

  for (const op of cerradas) {
    try {
      let snapshot: AsignacionVenta[] | undefined = op.cliente?.comisiones;
      let completar = false;
      if (snapshot === undefined) {
        const vigentes = asignacionesDe(op.cliente?.id ?? '');
        snapshot = vigentes.map(a => ({ idVendedor: a.idVendedor, porcentaje: a.porcentaje }));
        completar = snapshot.length > 0;
      }
      if (snapshot.length === 0) continue;

      const opConSnapshot: Operacion = { ...op, cliente: { ...op.cliente, comisiones: snapshot } };
      const calculadas: ComisionCalculada[] = factory.comisionesDeOperacion(opConSnapshot);

      const nuevasDeOp: [string, ComisionVenta][] = [];
      for (const c of calculadas) {
        const id = factory.idComision(op.idOperacion, c.idVendedor);
        const previa = guardadasPorId.get(id);
        const montoLiquidado = previa?.montoLiquidado ?? 0;
        nuevasDeOp.push([id, {
          ...factory.identidad(opConSnapshot, c),
          base: c.base,
          monto: c.monto,
          montoLiquidado,
          saldo: factory.redondear(c.monto - montoLiquidado),
          anulada: false,
          idsLiquidacion: previa?.idsLiquidacion ?? [],
          actualizado: ahora,
        } as ComisionVenta]);
      }

      // Solo si toda la op se pudo calcular: se registra y se completa.
      for (const [id, comision] of nuevasDeOp) esperadas.set(id, comision);
      opsConVendedores++;
      if (completar) {
        escriturasOps.push({
          coleccion: 'operaciones',
          id: op.idOperacion,
          modo: 'actualizar',
          data: { 'cliente.comisiones': snapshot },
        });
      }
    } catch (e: unknown) {
      errores.push({
        idOperacion: op.idOperacion,
        numeroOperacion: op.numeroOperacion ?? null,
        mensaje: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Guardadas que ya no corresponden: monto 0 + anulada (nunca se borran).
  for (const g of guardadas) {
    if (esperadas.has(g.id)) continue;
    const { id: _id, ...resto } = g;
    const montoLiquidado = g.montoLiquidado ?? 0;
    esperadas.set(g.id, {
      ...resto,
      monto: 0,
      montoLiquidado,
      saldo: factory.redondear(-montoLiquidado),
      anulada: true,
      actualizado: ahora,
    } as ComisionVenta);
    soloGuardadas.add(g.id);
  }

  // Comparación doc por doc.
  const diferencias: DiferenciaComision[] = [];
  const escriturasComisiones: EscrituraBatch[] = [];
  let iguales = 0;
  for (const [id, esperada] of esperadas) {
    const guardada = guardadasPorId.get(id);
    if (!guardada) {
      diferencias.push({ id, estado: 'nueva', numeroOperacion: esperada.numeroOperacion ?? null, campos: [] });
      escriturasComisiones.push({ coleccion: COLECCION, id, modo: 'reemplazar', data: esperada });
      continue;
    }
    const campos = compararComisiones(guardada, esperada);
    if (campos.length === 0) {
      iguales++;
      continue;
    }
    diferencias.push({
      id,
      estado: soloGuardadas.has(id) ? 'anular' : 'distinta',
      numeroOperacion: esperada.numeroOperacion ?? null,
      campos,
    });
    escriturasComisiones.push({ coleccion: COLECCION, id, modo: 'reemplazar', data: esperada });
  }

  return { esperadas, diferencias, iguales, errores, opsConVendedores, escriturasOps, escriturasComisiones };
}

/** Campos con diferencia (numéricos con tolerancia de redondeo). */
function compararComisiones(guardada: ComisionVenta, esperada: ComisionVenta): string[] {
  const campos: string[] = [];
  for (const k of ['base', 'monto', 'montoLiquidado', 'saldo', 'porcentaje', 'numeroOperacion', 'periodo'] as const) {
    const a = Number(guardada[k] ?? 0);
    const b = Number(esperada[k] ?? 0);
    if (Math.abs(a - b) > ComisionVentaFactoryService.TOLERANCIA) campos.push(`${k}: ${a} → ${b}`);
  }
  for (const k of ['anulada', 'fecha', 'idOperacion', 'idCliente', 'razonSocial', 'idVendedor'] as const) {
    const a = guardada[k] ?? null;
    const b = esperada[k] ?? null;
    if (a !== b) campos.push(`${k}: ${a} → ${b}`);
  }
  return campos;
}
