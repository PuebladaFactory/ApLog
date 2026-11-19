import { Injectable } from '@angular/core';
import { increment } from '@angular/fire/firestore';
import { ConId } from 'src/app/interfaces/conId';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { RefCliente, RefChofer, RefProveedor } from 'src/app/interfaces/operacion';
import { aplicarImporte, estadoFinancieroDe, normalizarValoresFinancieros, redondear2 } from 'src/app/shared/utils/finanzas.util';
import { diasDelMes } from 'src/app/shared/utils/fecha.util';
import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import {
  CompensacionLiq,
  DescuentoLiq,
  InformeLiqNuevo,
  PeriodoLiq,
  ValoresFinancierosLiq,
  ValoresLiq,
} from 'src/app/interfaces/informe-liq-nuevo';

export interface DatosCrearInformeLiq {
  tipo: 'cliente' | 'chofer' | 'proveedor';
  entidad: RefCliente | RefChofer | RefProveedor;
  periodo: PeriodoLiq;
  informesOp: ConId<InformeOpNuevo>[];
  descuentos: DescuentoLiq[];
  columnas: string[];
  observaciones: string;
  // FC1: ya armadas y validadas por el orquestador (armarCompensaciones).
  // En 'emitido' quedan aplicadas (valoresFinancieros.totalCompensado).
  compensaciones?: CompensacionLiq[];
  modo: 'borrador' | 'emitido';
  numeroInterno: string | null;     // obligatorio si modo === 'emitido', ignorado si 'borrador'
  fecha: string;                    // ISO YYYY-MM-DD — la resuelve el caller
}

/** Construcción pura de InformeLiqNuevo — sin Firestore, sin decidir ids ni
 *  números (el caller los obtiene antes). Mismo rol que
 *  InformeOpFactoryService para InformeOpNuevo. Las validaciones de negocio
 *  (misma entidad, estados, tope, ventana de período) son del orquestador
 *  (InformeLiqService, B1), no de acá. */
@Injectable({ providedIn: 'root' })
export class InformeLiqFactoryService {

  crear(idInfLiq: string, d: DatosCrearInformeLiq): InformeLiqNuevo {
    if (d.modo === 'emitido' && !d.numeroInterno) {
      throw new Error('InformeLiqFactory.crear: un informe emitido requiere numeroInterno.');
    }
    const compensaciones = (d.compensaciones ?? []).map(c => ({ ...c }));
    const valores = this.aplicarCompensaciones(this.calcularValores(d.informesOp, d.descuentos), compensaciones);
    const emitido = d.modo === 'emitido';
    const valoresFinancieros = this.valoresFinancierosIniciales(
      valores.total, emitido ? (valores.totalCompensaciones ?? 0) : 0,
    );

    return {
      idInfLiq,
      tipo: d.tipo,
      entidad: d.entidad,
      estado: d.modo,
      numeroInterno: emitido ? d.numeroInterno : null,
      fechaCreacion: d.fecha,
      fechaEmision: emitido ? d.fecha : null,
      periodo: { ...d.periodo },
      periodoClave: this.clavePeriodo(d.periodo),
      informesOp: d.informesOp.map(i => i.idInfOp),
      cantidadOperaciones: d.informesOp.length,
      valores,
      descuentos: d.descuentos.map(x => ({ ...x })),
      compensaciones,
      columnas: [...d.columnas],
      observaciones: d.observaciones,
      valoresFinancieros,
      estadoFinanciero: emitido ? estadoFinancieroDe(valoresFinancieros) : 'pendiente',
      facturaUrl: null,
      factura: null,
      reversion: null,
      anulacion: null,
    };
  }

  /** Suma de los InformeOp + descuentos. Mismo criterio que
   *  LiquidacionBuilderService.calcularValores (camino viejo). */
  calcularValores(informesOp: ConId<InformeOpNuevo>[], descuentos: DescuentoLiq[]): ValoresLiq {
    let totalTarifaBase = 0;
    let totalAcompaniante = 0;
    let totalKmMonto = 0;
    let totalAdExtra = 0;
    let totalContraParte = 0;

    for (const inf of informesOp) {
      totalTarifaBase += inf.valores.tarifaBase ?? 0;
      totalAcompaniante += inf.valores.acompaniante ?? 0;
      totalKmMonto += inf.valores.kmMonto ?? 0;
      totalAdExtra += inf.valores.adExtra ?? 0;
      totalContraParte += inf.contraParte?.monto ?? 0;
    }

    return this.recalcularTotal(
      {
        totalTarifaBase, totalAcompaniante, totalKmMonto, totalAdExtra, descuentoTotal: 0, total: 0, totalContraParte,
        totalCompensaciones: 0, neto: 0,
      },
      descuentos,
    );
  }

  /** Recalcula descuentoTotal y total a partir de los 4 totales base — lo
   *  usan crear() y la edición de descuentos (B3). No toca los totales base
   *  ni totalContraParte. Mantiene totalCompensaciones (0 en docs anteriores
   *  a FC1) y recalcula neto = total − totalCompensaciones (puede quedar
   *  negativo: la guarda de neto ≥ 0 es del orquestador). */
  recalcularTotal(valores: ValoresLiq, descuentos: DescuentoLiq[]): ValoresLiq {
    const descuentoTotal = descuentos.reduce((acc, x) => acc + (x.valor ?? 0), 0);
    const total =
      valores.totalTarifaBase + valores.totalAcompaniante + valores.totalKmMonto +
      valores.totalAdExtra + descuentoTotal;
    const totalCompensaciones = valores.totalCompensaciones ?? 0;
    return { ...valores, descuentoTotal, total, totalCompensaciones, neto: redondear2(total - totalCompensaciones) };
  }

  /** FC1: fija totalCompensaciones (Σ importes) y neto sobre unos valores ya
   *  calculados. No valida neto ≥ 0 (es del orquestador). */
  aplicarCompensaciones(valores: ValoresLiq, compensaciones: CompensacionLiq[]): ValoresLiq {
    const totalCompensaciones = redondear2(compensaciones.reduce((acc, c) => acc + (c.importe ?? 0), 0));
    return { ...valores, totalCompensaciones, neto: redondear2(valores.total - totalCompensaciones) };
  }

  /** FC1: valores financieros de un informe EMITIDO con `totalCompensado`
   *  aplicado (desde cero), sin pisar cobrado/ajustado. Tira Error si el
   *  saldo quedaría negativo (neto < 0 o compensado + cobrado > total). */
  valoresFinancierosConCompensado(
    actual: ValoresFinancierosLiq | null | undefined,
    total: number,
    totalCompensado: number,
  ): ValoresFinancierosLiq {
    const base = normalizarValoresFinancieros({ ...(actual ?? {}), total, totalCompensado: 0 }, total);
    return aplicarImporte(base, 'totalCompensado', totalCompensado);
  }

  /** Valores financieros de un informe REVERTIDO. `totalCompensado` → 0: las
   *  compensaciones se liberaron en los movimientos (si quedara, la misma
   *  compensación contaría dos veces). `total` queda (hecho histórico).
   *  `totalCobrado` y `totalAjustado` ya son 0 (revertirEmitido lo exige).
   *  `saldo` sale de la invariante (= total): que no se deba nada lo dice el
   *  estado, y los lectores lo fuerzan a 0 fuera de emitido/facturado. */
  valoresFinancierosRevertido(actual: ValoresFinancierosLiq | null | undefined, total: number): ValoresFinancierosLiq {
    const base = normalizarValoresFinancieros(actual, total);
    return normalizarValoresFinancieros({ ...base, totalCompensado: 0 }, base.total);
  }

  /** Recalcula total/saldo SIN pisar lo imputado (compensado, cobrado,
   *  ajustado) — para cuando cambia el total de un informe existente
   *  (edición, B3). Normaliza docs anteriores al Frente Finanzas. */
  recalcularValoresFinancieros(actual: ValoresFinancierosLiq, nuevoTotal: number): ValoresFinancierosLiq {
    const base = normalizarValoresFinancieros(actual, nuevoTotal);
    return normalizarValoresFinancieros({ ...base, total: nuevoTotal }, nuevoTotal);
  }

  /** Body a persistir: excluye idInfLiq (id del documento) y `id` (metadata
   *  ConId), mismo criterio que OperacionFactoryService.opToFirestore. */
  toFirestore(informe: InformeLiqNuevo | ConId<InformeLiqNuevo>): Omit<InformeLiqNuevo, 'idInfLiq'> {
    const { idInfLiq, id, ...resto } = informe as any;
    return resto;
  }

  /** Ventana de fechas (ISO YYYY-MM-DD, inclusiva) que define un período:
   *  mes → 1 al último día; 1q → 1 al 15; 2q → 16 al último día. La usan
   *  InformeLiqService (validación) y la UI de liquidación (preselección, B2). */
  ventanaPeriodo(periodo: PeriodoLiq): { desde: string; hasta: string } {
    const mm = String(periodo.mes).padStart(2, '0');
    const ultimoDia = diasDelMes(periodo.anio, periodo.mes);
    const diaDesde = periodo.tramo === '2q' ? 16 : 1;
    const diaHasta = periodo.tramo === '1q' ? 15 : ultimoDia;
    return {
      desde: `${periodo.anio}-${mm}-${String(diaDesde).padStart(2, '0')}`,
      hasta: `${periodo.anio}-${mm}-${String(diaHasta).padStart(2, '0')}`,
    };
  }

  /** Clave ordenable del período ('YYYY-MM') para consultas por rango
   *  (índice informesLiq: estado + periodoClave). */
  clavePeriodo(periodo: PeriodoLiq): string {
    return `${periodo.anio}-${String(periodo.mes).padStart(2, '0')}`;
  }

  /** Clave numérica para ORDENAR períodos: año, mes y tramo (1q < 2q < mes)
   *  en un solo número. Pura; la usan los listados. */
  ordenPeriodo(periodo: PeriodoLiq): number {
    const tramo = periodo.tramo === '1q' ? 0 : periodo.tramo === '2q' ? 1 : 2;
    return periodo.anio * 1000 + periodo.mes * 10 + tramo;
  }

  /** Texto legible del período para logs y títulos: "09/2026 · 1° quincena". */
  textoPeriodo(periodo: PeriodoLiq): string {
    const tramo = periodo.tramo === 'mes' ? 'mes completo'
      : periodo.tramo === '1q' ? '1° quincena' : '2° quincena';
    return `${String(periodo.mes).padStart(2, '0')}/${periodo.anio} · ${tramo}`;
  }

  /** Escritura del delta de `valores.totalContraParte` de un InformeLiq
   *  (frente vigencia de tarifas, bloque 2 (d)): cuando la edición de un
   *  InformeOp cambia el contraParte.monto de la contraparte que está dentro
   *  de este InformeLiq. `increment`, sin leer el InformeLiq: muchas
   *  ediciones (o una corrida del recálculo) pueden caer sobre el mismo
   *  informe, y leerlo en cada transacción las serializaría contra cualquier
   *  gesto de Liquidación sobre él. totalContraParte no entra en el total
   *  (recalcularTotal no lo toca), así que se corrige en cualquier estado
   *  del InformeLiq (decisión 9). Solo construye: el caller lo suma a su batch. */
  escrituraDeltaContraParte(idInfLiq: string, delta: number): EscrituraBatch {
    return {
      coleccion: 'informesLiq',
      id: idInfLiq,
      data: { 'valores.totalContraParte': increment(delta) },
      modo: 'actualizar',
    };
  }

  /** `totalCompensado`: solo en un alta emitida con compensaciones (FC1). */
  private valoresFinancierosIniciales(total: number, totalCompensado: number = 0): ValoresFinancierosLiq {
    return normalizarValoresFinancieros({ total, totalCompensado, totalCobrado: 0, totalAjustado: 0 }, total);
  }
}
