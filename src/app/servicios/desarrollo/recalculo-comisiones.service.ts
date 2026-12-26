import { Injectable, inject } from '@angular/core';
import { environment } from 'src/environments/environment';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { periodoDeFecha } from 'src/app/shared/utils/periodo.util';
import { DiferenciaComision, ErrorComision, recalcularComisiones } from './recalculo-comisiones.util';

export type { DiferenciaComision, ErrorComision, EstadoDiferenciaComision } from './recalculo-comisiones.util';

export interface TotalVendedorRecalculo {
  idVendedor: string;
  comisiones: number;   // no anuladas
  monto: number;
  saldo: number;
}

export interface SimulacionRecalculoComisiones {
  desde: string;          // 'YYYY-MM'
  hasta: string;          // 'YYYY-MM'
  proyecto: string;
  opsLeidas: number;
  opsAbiertas: number;    // excluidas
  opsCerradas: number;
  opsConVendedores: number;   // cerradas con al menos un vendedor (snapshot o completado)
  opsACompletar: number;      // sin snapshot: se completa con la asignación vigente del cliente
  errores: ErrorComision[];
  porVendedor: TotalVendedorRecalculo[];
  docsEsperados: number;
  docsGuardados: number;
  iguales: number;
  diferencias: DiferenciaComision[];
}

export interface ResultadoRecalculoComisiones {
  comisionesEscritas: number;
  opsCompletadas: number;
}

/** Herramienta de desarrollo: recalcula `comisionesVenta` de un rango de
 *  meses DESDE LAS OPERACIONES cerradas/liquidadas, con la misma factory que
 *  el camino en vivo (ComisionVentaFactoryService), y compara contra lo
 *  guardado. Completa el snapshot `cliente.comisiones` de las ops que no lo
 *  tienen (anteriores al frente Vendedores) con la asignación vigente del
 *  cliente. Conserva `montoLiquidado` / `idsLiquidacion`; nunca borra
 *  comisiones (las que sobran quedan anuladas con monto 0).
 *
 *  Seguridad: rol dev + confirmación escrita del id de proyecto para
 *  ejecutar. Diseño: claude/diseno-vendedores.md §8.9. */
@Injectable({ providedIn: 'root' })
export class RecalculoComisionesService {

  private db = inject(DbFirestoreService);
  private factory = inject(ComisionVentaFactoryService);
  private clienteService = inject(ClienteService);
  private usuarioSesion = inject(UsuarioSesionService);

  static readonly PROYECTO_DEMO = 'demoapplog';

  get proyecto(): string {
    return environment.firebase.projectId;
  }

  esEntornoDemo(): boolean {
    return this.proyecto === RecalculoComisionesService.PROYECTO_DEMO;
  }

  /** Simular y verificar: no escribe nada. */
  async simular(desde: string, hasta: string, alAvanzar?: (msg: string) => void): Promise<SimulacionRecalculoComisiones> {
    this.verificarAcceso();
    return (await this.preparar(desde, hasta, alAvanzar)).simulacion;
  }

  /** Ejecutar: recalcula de nuevo (foto fresca) y escribe solo lo distinto. */
  async ejecutar(
    desde: string,
    hasta: string,
    confirmacion: string,
    alAvanzar?: (msg: string) => void,
  ): Promise<ResultadoRecalculoComisiones> {
    this.verificarAcceso();
    if ((confirmacion ?? '').trim() !== this.proyecto) {
      throw new Error(`Confirmación incorrecta: escribí el id del proyecto (${this.proyecto}).`);
    }

    const { simulacion, escriturasOps, escriturasComisiones } = await this.preparar(desde, hasta, alAvanzar);
    if (simulacion.errores.length > 0) {
      throw new Error(
        `Hay ${simulacion.errores.length} operaciones con error: corregilas y volvé a simular.`,
      );
    }

    const escrituras = [...escriturasOps, ...escriturasComisiones];
    if (escrituras.length > 0) {
      alAvanzar?.(`Escribiendo ${escrituras.length} cambios…`);
      await this.db.commitBatch(escrituras);
    }
    return { comisionesEscritas: escriturasComisiones.length, opsCompletadas: escriturasOps.length };
  }

  // ── Privados ────────────────────────────────────────────────────

  private async preparar(
    desde: string,
    hasta: string,
    alAvanzar?: (msg: string) => void,
  ): Promise<{
    simulacion: SimulacionRecalculoComisiones;
    escriturasOps: EscrituraBatch[];
    escriturasComisiones: EscrituraBatch[];
  }> {
    const rango = this.validarRango(desde, hasta);
    const COLECCION = ComisionVentaFactoryService.COLECCION;

    alAvanzar?.('Leyendo operaciones…');
    const leidas = await this.db.consultarPorRango<Operacion>(
      'operaciones', 'fecha', `${desde}-01`, `${hasta}-31`,
    );
    const ops = leidas.map(o => ({ ...o, idOperacion: o.id })) as ConId<Operacion>[];
    const cerradas = ops.filter(op => op.estado?.ciclo !== 'abierta');

    alAvanzar?.('Leyendo comisiones guardadas…');
    const guardadas = await this.db.consultarPorRango<ComisionVenta>(
      COLECCION, 'periodo', rango.periodoDesde, rango.periodoHasta,
    );

    alAvanzar?.(`Recalculando ${cerradas.length} operaciones…`);
    const { esperadas, diferencias, iguales, errores, opsConVendedores, escriturasOps, escriturasComisiones } = recalcularComisiones(
      cerradas, guardadas, id => this.clienteService.getClientePorId(id)?.comisionesVenta ?? [], this.factory, Date.now(),
    );

    // Totales por vendedor (sobre lo esperado).
    const totales = new Map<string, TotalVendedorRecalculo>();
    for (const c of esperadas.values()) {
      const t = totales.get(c.idVendedor) ?? { idVendedor: c.idVendedor, comisiones: 0, monto: 0, saldo: 0 };
      if (!c.anulada) t.comisiones++;
      t.monto = this.factory.redondear(t.monto + (c.monto ?? 0));
      t.saldo = this.factory.redondear(t.saldo + (c.saldo ?? 0));
      totales.set(c.idVendedor, t);
    }

    const simulacion: SimulacionRecalculoComisiones = {
      desde,
      hasta,
      proyecto: this.proyecto,
      opsLeidas: ops.length,
      opsAbiertas: ops.length - cerradas.length,
      opsCerradas: cerradas.length,
      opsConVendedores,
      opsACompletar: escriturasOps.length,
      errores,
      porVendedor: [...totales.values()],
      docsEsperados: esperadas.size,
      docsGuardados: guardadas.length,
      iguales,
      diferencias,
    };

    return { simulacion, escriturasOps, escriturasComisiones };
  }

  private validarRango(desde: string, hasta: string): { periodoDesde: number; periodoHasta: number } {
    const formato = /^\d{4}-\d{2}$/;
    if (!formato.test(desde ?? '') || !formato.test(hasta ?? '')) {
      throw new Error('Rango inválido: elegí mes desde y mes hasta (YYYY-MM).');
    }
    const periodoDesde = periodoDeFecha(`${desde}-01`).periodo;
    const periodoHasta = periodoDeFecha(`${hasta}-01`).periodo;
    if (periodoDesde > periodoHasta) {
      throw new Error('Rango inválido: "desde" es posterior a "hasta".');
    }
    return { periodoDesde, periodoHasta };
  }

  private verificarAcceso(): void {
    // Affordance de rol SIN contraparte en permisos (spec 2.12, clase 3): escribe
    // colecciones donde 'admin' también tiene permiso, y es dev-only a propósito
    // por ser una operación masiva sobre datos históricos. Las reglas no
    // distinguen masivo de individual: gatearla por permiso la abriría a admin.
    if (!this.usuarioSesion.esRol('dev')) {
      throw new Error('Recálculo bloqueado: requiere rol dev.');
    }
  }
}
