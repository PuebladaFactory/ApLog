import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';
import { TAMANIO_LOTE } from './ejecutor-migracion';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import { armarTarifas, precondicionesTarifas } from './h4-tarifas.util';
import { problemasDeTarifas } from './h4-verificacion.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { COLECCIONES_VERSIONES_TARIFA, DocLegado } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';
import { COLECCION_MAPEO_TARIFAS, ID_META_TARIFAS } from './mapeo-tarifas.util';

const ENTIDADES = ['clientes', 'choferes', 'proveedores', 'operaciones'] as const;
const DESTINOS = ['tarifas', 'tarifasEspeciales', COLECCION_MAPEO_TARIFAS] as const;

/** Arma el plan de H4. Separado del servicio para que los specs lo prueben con un doble de
 *  lectura. */
export async function prepararTarifas(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  hoy: string,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const versiones = await leerTodas(leer, COLECCIONES_VERSIONES_TARIFA, alAvanzar);
  const entidades = await leerTodas(leer, ENTIDADES, alAvanzar);
  const previas = await leerTodas(leer, DESTINOS, alAvanzar);
  const fuentes = { versiones, ...entidades, tarifas: previas.tarifas, tarifasEspeciales: previas.tarifasEspeciales };

  const bloqueosPrevios = precondicionesTarifas(fuentes);
  let mapeo: MapeoIds | null = null;
  try {
    mapeo = await cargarMapeo();
  } catch (e) {
    bloqueosPrevios.push(e instanceof Error ? e.message : String(e));
  }
  if (!mapeo || bloqueosPrevios.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: bloqueosPrevios, verificar: async () => [] };
  }

  alAvanzar?.('Armando las tarifas…');
  const armado = armarTarifas(fuentes, mapeo, hoy);
  const documentos: Record<typeof DESTINOS[number], { id: string; data: object }[]> = {
    tarifas: armado.tarifas,
    tarifasEspeciales: armado.especiales,
    [COLECCION_MAPEO_TARIFAS]: [
      ...armado.mapeo.map(e => ({ id: e.idTarifa, data: e })),
      { id: ID_META_TARIFAS, data: { entradas: armado.mapeo.length } },
    ],
  };
  const escrituras: EscrituraBatch[] = [];
  let eliminados = 0;
  for (const coleccion of DESTINOS) {
    const ids = new Set(documentos[coleccion].map(d => d.id));
    escrituras.push(...documentos[coleccion].map(d => ({ coleccion, id: d.id, data: d.data, modo: 'reemplazar' as const })));
    // Lo que dejó una corrida anterior y ya no corresponde.
    const sobran = previas[coleccion].filter((d: DocLegado) => !ids.has(d.id));
    eliminados += sobran.length;
    escrituras.push(...sobran.map(d => ({ coleccion, id: d.id, data: null, modo: 'eliminar' as const })));
  }
  const avisos = [...armado.avisos];
  if (escrituras.length > TAMANIO_LOTE) {
    avisos.unshift(`El plan tiene ${escrituras.length} escrituras y no entra en un lote de ${TAMANIO_LOTE}: deja de ser atómico.`);
  }
  return {
    escrituras,
    conteos: { ...armado.conteos, eliminadosDeUnaCorridaAnterior: eliminados },
    avisos,
    bloqueos: armado.bloqueos,
    informe: { hoy, ...armado.informe, tarifas: armado.tarifas, tarifasEspeciales: armado.especiales },
    verificar: async () => {
      const r = await leerTodas(leer, DESTINOS);
      return problemasDeTarifas(armado, versiones, {
        tarifas: r.tarifas, tarifasEspeciales: r.tarifasEspeciales, mapeo: r[COLECCION_MAPEO_TARIFAS],
      }, hoy);
    },
  };
}

/** H4 — las tarifas al modelo nuevo (paso 4.7, RD23). Reejecutable: no reescribe lo que lee. */
@Injectable({ providedIn: 'root' })
export class HerramientaTarifasService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H4';
  readonly titulo = 'Tarifas';
  readonly paso = '4.7';
  readonly dependeDe: readonly string[] = ['H1'];
  readonly reejecutable = true;
  readonly ayuda: readonly string[] = [
    'Carga las tarifas desde las 14 colecciones viejas (7 vigentes y 7 historiales): la General, que ' +
      'junta cliente, chofer y proveedor en un solo linaje; las Especiales, y las Personalizadas. ' +
      'Deja en _backup_mapeoTarifas en qué versión nueva quedó cada tarifa vieja, para H5.',
    'Esperado sobre la copia del 2026-12-21 (no son guardas: en el corte cambia): 16 versiones de ' +
      'la General; 37 Especiales (21 de cliente, 13 de chofer y 5 de proveedor, menos 2 descartadas); 25 ' +
      'Personalizadas (26 menos 1), y 5 descartadas en total por haberse reemplazado el mismo día.',
    'Una Especial es un parche de la General: las categorías que la app vieja completó con 0 no se cargan ' +
      '(RD26). Las que están enteras en 0, o en 0 con adicional por km, sí. El informe lista, por Especial ' +
      'vigente, las que quedan y las quitadas (especialesVigentes), y las entidades a las que la app nueva no ' +
      'les va a dejar cargar algunas operaciones (entidadesConEspecialParcial).',
    'Los avisos dicen, por entidad, si tiene una Especial o una Personalizada vigente que no se le va a ' +
      'aplicar por su nivel habilitado, o si tiene el nivel habilitado y ninguna tarifa vigente.',
    'Se puede repetir mientras no se haya corrido H5: los ids son siempre los mismos, y lo que sobre de ' +
      'una corrida anterior se elimina. No convive con tarifas cargadas desde la app.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararTarifas(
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
