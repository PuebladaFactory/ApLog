import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';
import { TAMANIO_LOTE } from './ejecutor-migracion';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import { armarLegajos, FuentesLegajos, problemasDeLegajos } from './h2-legajos.util';
import { COLECCION_ARCHIVOS, precondicionesLegajos } from './h9-archivos.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';

async function leerFuentes(leer: LeerColeccion, alAvanzar?: (m: string) => void): Promise<FuentesLegajos> {
  const f = await leerTodas(
    leer, ['legajos', COLECCION_ARCHIVOS, 'categoriasDocumentacion', 'choferes'] as const, alAvanzar);
  return {
    legajos: f.legajos, archivos: f[COLECCION_ARCHIVOS], categorias: f.categoriasDocumentacion, choferes: f.choferes,
  };
}

/** Arma el plan de H2. Separado del servicio para que los specs lo prueben con un doble de
 *  lectura. `hoy` fija el estado de cada documentación. */
export async function prepararLegajos(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  hoy: string,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes = await leerFuentes(leer, alAvanzar);
  const previos = precondicionesLegajos(fuentes.legajos);
  let mapeo: MapeoIds | null = null;
  try {
    mapeo = await cargarMapeo();
  } catch (e) {
    previos.push(e instanceof Error ? e.message : String(e));
  }
  if (!mapeo || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  const armado = armarLegajos(fuentes, mapeo, hoy);
  const { conteos, avisos, bloqueos } = armado;
  const escrituras: EscrituraBatch[] = [
    ...armado.categorias.map(c => ({ coleccion: 'categoriasDocumentacion', id: c.id, data: c.data, modo: 'crear' as const })),
    ...armado.legajos.map(l => ({ coleccion: 'legajos', id: l.id, data: l.data, modo: 'reemplazar' as const })),
    ...armado.eliminados.map(id => ({ coleccion: 'legajos', id, data: null, modo: 'eliminar' as const })),
  ];
  if (escrituras.length > TAMANIO_LOTE) {
    avisos.unshift(`El plan tiene ${escrituras.length} escrituras y no entra en un lote de ${TAMANIO_LOTE}: deja de ser atómico.`);
  }
  return {
    escrituras,
    conteos,
    avisos,
    bloqueos,
    informe: { hoy, eliminados: armado.eliminados, legajos: armado.legajos },
    verificar: async () => problemasDeLegajos(armado, await leerFuentes(leer)),
  };
}

/** H2 — los legajos al modelo nuevo (paso 4.5). NO reejecutable: reescribe los mismos
 *  documentos que lee. */
@Injectable({ providedIn: 'root' })
export class HerramientaLegajosService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H2';
  readonly titulo = 'Legajos al modelo nuevo';
  readonly paso = '4.5';
  readonly dependeDe: readonly string[] = ['H1', 'H9'];
  readonly reejecutable = false;
  readonly ayuda: readonly string[] = [
    'Reescribe cada legajo en su mismo documento, con el chofer del modelo nuevo, la categoría de ' +
      'cada documentación, el estado recalculado a hoy y las URL de Storage que dejó H9. Los de los ' +
      'choferes recreados quedan no visibles.',
    'Crea las categorías de documentación que falten de las 13 conocidas: no se cargan a mano. ' +
      'Elimina los legajos que no resuelven a ningún chofer; su original queda en base-ensayos y en ' +
      'la producción vieja.',
    'Descarta, con aviso, las entradas de documentación sin título, sin imágenes y sin fecha ' +
      '(entradasVacias). Una sin título que tenga imágenes o fecha es un bloqueo.',
    'Esperado sobre la copia del 2026-12-21 (no son guardas): 124 legajos, 6 de ellos de recreados, y ' +
      '2 eliminados; 262 entradas en 58 legajos, 156 con vencimiento y 106 sin; 1 entrada vacía ' +
      'descartada; 523 imágenes, todas en Storage; y 13 categorías creadas.',
    'No se puede repetir: hay que volver al punto anterior y correr H0, H1, H9 y H2. Los archivos ' +
      'de Storage quedan, así que H9 no los vuelve a copiar.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararLegajos(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      hoyNegocio(),
      alAvanzar,
    );
  }
}
