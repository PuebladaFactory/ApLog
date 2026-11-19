import { Injectable, inject } from '@angular/core';
import { combineLatest, firstValueFrom, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ConId } from 'src/app/interfaces/conId';
import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import {
  armarTableroComisiones,
  esCero,
  redondear2,
  TableroComisiones,
} from 'src/app/shared/utils/tablero-comisiones.util';

/** Consultas de solo lectura sobre `comisionesVenta` (Frente Vendedores).
 *  Tres queries, todas con índice simple:
 *   - comisiones de un mes: periodo == P;
 *   - pendientes: saldo != 0 (conjunto chico; residuos de redondeo fuera);
 *   - las de varias operaciones: idOperacion in (de a 30; alcance del
 *     recálculo por vigencia). */
@Injectable({ providedIn: 'root' })
export class ComisionVentaConsultaService {

  private db = inject(DbFirestoreService);

  /** Las comisiones de varias operaciones (una consulta `idOperacion in` por
   *  cada 30 ids, DbFirestoreService.consultarPorIn). Lo usa el alcance del
   *  recálculo por vigencia para el aviso 'comisionLiquidada'
   *  (RecalculoVigenciaService.calcularAlcance). */
  async obtenerPorOperaciones(idsOperacion: string[]): Promise<ConId<ComisionVenta>[]> {
    if (idsOperacion.length === 0) return [];
    return this.db.consultarPorIn<ComisionVenta>(ComisionVentaFactoryService.COLECCION, 'idOperacion', idsOperacion);
  }

  /** Mes elegido en el Tablero de comisiones ('YYYY-MM'), recordado durante
   *  la sesión (al salir y volver a la pestaña). null = mes actual. */
  mesTablero: string | null = null;

  observarDelMes(periodo: number): Observable<ConId<ComisionVenta>[]> {
    return this.db.observarPorCampo<ComisionVenta>(ComisionVentaFactoryService.COLECCION, 'periodo', periodo);
  }

  observarPendientes(): Observable<ConId<ComisionVenta>[]> {
    return this.db.observarDistintoDe<ComisionVenta>(ComisionVentaFactoryService.COLECCION, 'saldo', 0)
      .pipe(map(lista => lista.filter(c => !esCero(c.saldo))));
  }

  /** Tablero del mes en vivo (se actualiza solo al cerrar, editar, liquidar…). */
  observarTablero(periodo: number): Observable<TableroComisiones> {
    return combineLatest([this.observarDelMes(periodo), this.observarPendientes()]).pipe(
      map(([delMes, pendientes]) => armarTableroComisiones(delMes, pendientes, periodo)),
    );
  }

  /** Saldo pendiente total de un vendedor (todos los meses). One-shot. */
  async saldoPendienteDe(idVendedor: string): Promise<number> {
    const pendientes = await firstValueFrom(this.observarPendientes());
    return redondear2(
      pendientes.filter(c => c.idVendedor === idVendedor).reduce((acc, c) => acc + (c.saldo ?? 0), 0),
    );
  }
}
