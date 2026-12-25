import { Injectable, inject } from '@angular/core';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { COLECCION_MAPEO_TARIFAS, leerMapeoTarifas, MapeoTarifas } from './mapeo-tarifas.util';

/** El mapeo de tarifas que escribió H4, para H5. Se carga una vez y se valida completo contra las
 *  tarifas de la base: si algo no cierra, `cargar()` lanza. La referencia de cada lado la da
 *  `resolverReferencia` (RD24). */
@Injectable({ providedIn: 'root' })
export class MapeoTarifasService {
  private db = inject(DbFirestoreService);
  private cargado: Promise<MapeoTarifas> | null = null;

  cargar(): Promise<MapeoTarifas> {
    if (!this.cargado) {
      this.cargado = this.leer().catch(e => {
        this.cargado = null;
        throw e;
      });
    }
    return this.cargado;
  }

  /** Olvida el mapeo cargado (después de reejecutar H4). */
  olvidar(): void {
    this.cargado = null;
  }

  private async leer(): Promise<MapeoTarifas> {
    const [mapeo, tarifas, especiales] = await Promise.all([
      this.db.obtenerTodosConId<unknown>(COLECCION_MAPEO_TARIFAS),
      this.db.obtenerTodosConId<unknown>('tarifas'),
      this.db.obtenerTodosConId<unknown>('tarifasEspeciales'),
    ]);
    return leerMapeoTarifas(mapeo, [...tarifas, ...especiales]);
  }
}
