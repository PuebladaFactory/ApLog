import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { TAMANIO_LOTE } from './ejecutor-migracion';
import {
  armarEntidades, COLECCIONES_ENTIDADES, COLECCIONES_FUENTE_ENTIDADES, FuentesEntidades,
  precondicionesEntidades, problemasDeLoEscrito,
} from './h1-entidades.util';
import { LeerColeccion } from './h0-mapeo.service';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';

/** Lee `colecciones` una por una y las devuelve por nombre. */
export async function leerTodas<C extends string>(
  leer: LeerColeccion,
  colecciones: readonly C[],
  alAvanzar?: (m: string) => void,
): Promise<Record<C, DocLegado[]>> {
  const salida = {} as Record<C, DocLegado[]>;
  for (const c of colecciones) {
    alAvanzar?.(`Leyendo ${c}…`);
    salida[c] = (await leer(c)).map(d => ({ id: d.id, data: (d.data ?? {}) as Record<string, unknown> }));
  }
  return salida;
}

/** Arma el plan de H1 desde lo leído. Separado del servicio para que los specs lo prueben con
 *  un doble de lectura. Si falla una pre-condición, el plan sale vacío y con los bloqueos. */
export async function prepararEntidades(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes: FuentesEntidades = await leerTodas(leer, COLECCIONES_FUENTE_ENTIDADES, alAvanzar);

  const previos: string[] = [];
  let mapeo: MapeoIds | null = null;
  try {
    alAvanzar?.('Leyendo el mapeo de ids…');
    mapeo = await cargarMapeo();
  } catch (e) {
    previos.push(e instanceof Error ? e.message : String(e));
  }
  previos.push(...precondicionesEntidades(fuentes, mapeo));
  if (!mapeo || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  alAvanzar?.('Armando las entidades…');
  const { documentos, conteos, avisos, bloqueos, informe } = armarEntidades(fuentes, mapeo);
  const escrituras: EscrituraBatch[] = COLECCIONES_ENTIDADES.flatMap(coleccion =>
    documentos[coleccion].map(d => ({ coleccion, id: d.id, data: d.data, modo: 'reemplazar' as const })));
  if (escrituras.length > TAMANIO_LOTE) {
    avisos.unshift(`El plan tiene ${escrituras.length} escrituras y no entra en un lote de ${TAMANIO_LOTE}: deja de ser atómico.`);
  }

  return {
    escrituras,
    conteos,
    avisos,
    bloqueos,
    informe,
    verificar: async () => problemasDeLoEscrito(documentos, await leerTodas(leer, COLECCIONES_ENTIDADES)),
  };
}

/** H1 — entidades y vehículos al modelo nuevo (paso 4.3). NO reejecutable: reescribe los
 *  mismos documentos que lee. */
@Injectable({ providedIn: 'root' })
export class HerramientaEntidadesService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H1';
  readonly titulo = 'Entidades y vehículos';
  readonly paso = '4.3';
  readonly dependeDe: readonly string[] = ['H0'];
  readonly reejecutable = false;
  readonly ayuda: readonly string[] = [
    'Pasa al modelo nuevo clientes, choferes, proveedores y vendedores, cada uno en su mismo ' +
      'documento y de una sola vez, con sus tarifas habilitadas y con las asignaciones de los ' +
      'vendedores en Cliente.comisionesVenta. Crea vehiculos con un documento por elemento de ' +
      'vehiculo[] (RD17) y recrea como inactivos los choferes borrados que marcó H0 (RD16).',
    'Esperado sobre la copia del 2026-12-21 (no son guardas: en el corte cambia): 65 clientes; ' +
      '118 choferes más 6 recreados; 29 proveedores; 3 vendedores; 148 vehículos (los de chofer ' +
      'más los de proveedor) más los de los recreados; 7 nombres de categoría.',
    'Los conteos por nivel de choferes incluyen a los recreados. El informe descargable lista ' +
      'cada entidad que no quedó en general, como referencia: cada una migra con un solo nivel (RD21).',
    'No se puede repetir: para volver a correrla hay que vaciar la base, importar base-ensayos ' +
      'y correr H0 de nuevo.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararEntidades(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        // El servicio guarda el mapeo en memoria, y H0 se puede haber reejecutado en esta sesión.
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      alAvanzar,
    );
  }
}
