import { Injectable, inject } from '@angular/core';
import { environment } from 'src/environments/environment';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { escribirUltimaActividad } from 'src/app/servicios/usuario-sesion/inactividad.util';
import { EjecutorMigracion } from './ejecutor-migracion';

/** El ejecutor común de las herramientas de la migración, con sus dependencias reales.
 *  Una sola instancia: las simulaciones de la sesión viven acá. No inyecta
 *  `LogRegistroService` (RD13): la migración no escribe en `registroLog`. */
@Injectable({ providedIn: 'root' })
export class EjecutorMigracionService extends EjecutorMigracion {
  constructor() {
    const db = inject(DbFirestoreService);
    const sesion = inject(UsuarioSesionService);
    super({
      proyecto: environment.firebase.projectId,
      rol: () => sesion.getRol(),
      email: () => sesion.getUsuarioActual()?.email ?? '',
      commitBatch: escrituras => db.commitBatch(escrituras),
      leerColeccion: coleccion => db.obtenerTodosConId<unknown>(coleccion),
      // La marca de InactividadService, renovada en cada lote: sin clics durante una
      // ejecución larga, la sesión vencería a los 30 minutos con la escritura a medias.
      renovarSesion: () => escribirUltimaActividad(localStorage, Date.now()),
      ahora: () => new Date(),
    });
  }
}
