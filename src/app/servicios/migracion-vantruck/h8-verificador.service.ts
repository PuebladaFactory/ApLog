import { Injectable, inject } from '@angular/core';
import { environment } from 'src/environments/environment';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { escribirUltimaActividad } from 'src/app/servicios/usuario-sesion/inactividad.util';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { rechazoAcceso } from './guarda-acceso.util';
import { BaseLeida, HerramientaRegistrada, Lectura } from './h8-control.util';
import { COLECCIONES_H8, CONTROLES, correrControles, InformeVerificacion } from './h8-verificador.util';
import { DocLegado } from './mapeo-ids.util';

/** H8, el verificador del modelo nuevo (runbook, 4.14, V1). Sólo lee: ni datos, ni bitácora, ni registro
 *  de actividad. No es una `HerramientaMigracion`, que arma un plan de escrituras: acá no hay ninguno. */
@Injectable({ providedIn: 'root' })
export class VerificadorMigracionService {
  private readonly db: Pick<DbFirestoreService, 'obtenerTodosConId'> = inject(DbFirestoreService);
  private readonly sesion = inject(UsuarioSesionService);

  get proyecto(): string {
    return environment.firebase.projectId;
  }

  /** `herramientas`: las registradas en la pantalla, para revisar la última corrida de cada una. */
  async verificar(herramientas: readonly HerramientaRegistrada[], alAvanzar: (mensaje: string) => void = () => {}): Promise<InformeVerificacion> {
    const rechazo = rechazoAcceso(this.proyecto, this.sesion.getRol(), 'simular');
    if (rechazo) throw new Error(rechazo);

    const inicio = Date.now();
    const lecturas = new Map<string, Lectura>();
    for (const [i, coleccion] of COLECCIONES_H8.entries()) {
      this.renovarSesion();
      alAvanzar(`Leyendo ${coleccion} (${i + 1} de ${COLECCIONES_H8.length})…`);
      lecturas.set(coleccion, await this.leer(coleccion));
    }

    const base = new BaseLeida(lecturas, herramientas);
    const { controles, conteos } = await correrControles(CONTROLES, lecturas, base, async (control, orden) => {
      this.renovarSesion();
      alAvanzar(`Control ${orden} de ${CONTROLES.length}: ${control.titulo}…`);
      // Cede el hilo para que la pantalla se actualice entre un control y otro.
      await new Promise(resolver => setTimeout(resolver));
    });
    return {
      proyecto: this.proyecto,
      instante: new Date(inicio).toISOString(),
      duracionMs: Date.now() - inicio,
      conError: controles.filter(c => c.estado === 'error').length,
      conAviso: controles.filter(c => c.estado === 'aviso').length,
      controles, conteos,
    };
  }

  /** Una colección que no se puede leer no corta a las demás: dan error los controles que la usan. */
  private async leer(coleccion: string): Promise<Lectura> {
    try {
      return await this.db.obtenerTodosConId<DocLegado['data']>(coleccion);
    } catch (e: unknown) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Sin clics durante la corrida, la sesión vencería por inactividad. */
  private renovarSesion(): void {
    escribirUltimaActividad(localStorage, Date.now());
  }
}
