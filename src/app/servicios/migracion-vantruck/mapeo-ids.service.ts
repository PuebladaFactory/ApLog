import { Injectable, inject } from '@angular/core';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { COLECCION_MAPEO, leerMapeo, MapeoIds } from './mapeo-ids-persistencia.util';

/** El mapeo de ids legados que escribió H0, para las herramientas que siguen (H1…).
 *  Se carga una vez y se valida completo contra sus metadatos: si falta un trozo o las
 *  cuentas no cierran, `cargar()` lanza y no hay mapeo a medias. Resuelve por tipo con
 *  `MapeoIds.resolver`, que devuelve un resultado explícito (nunca undefined ni ''). */
@Injectable({ providedIn: 'root' })
export class MapeoIdsService {
  private db = inject(DbFirestoreService);
  private cargado: Promise<MapeoIds> | null = null;

  cargar(): Promise<MapeoIds> {
    if (!this.cargado) {
      this.cargado = this.db.obtenerTodosConId<unknown>(COLECCION_MAPEO)
        .then(docs => leerMapeo(docs))
        .catch(e => {
          this.cargado = null;
          throw e;
        });
    }
    return this.cargado;
  }

  /** Olvida el mapeo cargado (después de reejecutar H0). */
  olvidar(): void {
    this.cargado = null;
  }
}
