import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import {
  armarMapeo, COLECCIONES_VERSIONES_TARIFA, DocLegado, FuentesMapeo, ResultadoMapeo, TIPOS_MAPEO, TipoMapeo,
} from './mapeo-ids.util';
import { armarMapeoVendedores, ID_MAPEO_VENDEDORES } from './mapeo-vendedores.util';
import { bloqueoPorOperacionesMigradas } from './operaciones-migradas.util';
import {
  armarTrozos, COLECCION_MAPEO, ID_META, idTrozo, leerMapeo, MetaMapeo,
} from './mapeo-ids-persistencia.util';

/** Lectura de una colección completa con su id: lo único que H0 necesita de la base. */
export type LeerColeccion = (coleccion: string) => Promise<{ id: string; data: unknown }[]>;

/**
 * Arma el plan de H0 desde lo leído: el mapeo, sus trozos, el meta y el borrado de los
 * trozos de una corrida anterior que la nueva no reescribe. Separado del servicio para que
 * los specs lo prueben con un doble de lectura.
 */
export async function prepararMapeo(
  leer: LeerColeccion,
  fechaReferencia: string,
  instante: string,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta & { resultado: ResultadoMapeo }> {
  const docs = async (c: string): Promise<DocLegado[]> => {
    alAvanzar?.(`Leyendo ${c}…`);
    return (await leer(c)).map(d => ({ id: d.id, data: (d.data ?? {}) as Record<string, unknown> }));
  };
  const versionesTarifa: Record<string, DocLegado[]> = {};
  for (const c of COLECCIONES_VERSIONES_TARIFA) versionesTarifa[c] = await docs(c);
  const fuentes: FuentesMapeo = {
    clientes: await docs('clientes'),
    choferes: await docs('choferes'),
    proveedores: await docs('proveedores'),
    operaciones: await docs('operaciones'),
    legajos: await docs('legajos'),
    vendedores: await docs('vendedores'),
    noOperativo: await docs('noOperativo'),
    resumenLiq: await docs('resumenLiq'),
    proforma: await docs('proforma'),
    tarifasEventuales: await docs('tarifasEventuales'),
    versionesTarifa,
  };

  alAvanzar?.('Armando el mapeo…');
  const resultado = armarMapeo(fuentes, fechaReferencia);
  const vendedores = armarMapeoVendedores(fuentes.vendedores);
  resultado.conteos['vendedores'] = Object.keys(vendedores.entradas).length;
  resultado.bloqueos.push(...vendedores.bloqueos);
  // Sobre operaciones ya migradas todas las referencias fallan: un solo bloqueo dice por qué.
  const deH5 = bloqueoPorOperacionesMigradas('H0', fuentes.operaciones);
  if (deH5) resultado.bloqueos = [deH5];

  const idCorrida = `H0_${instante.replace(/[:.]/g, '-')}`;
  const trozos = armarTrozos(resultado.entradas, idCorrida);
  const entradasPorTipo = Object.fromEntries(
    TIPOS_MAPEO.map(t => [t, resultado.entradas[t].length]),
  ) as Record<TipoMapeo, number>;
  const meta: MetaMapeo = {
    idCorrida,
    fechaReferencia,
    instante,
    trozos: trozos.length,
    entradasPorTipo,
    conteos: resultado.conteos,
  };

  const escrituras: EscrituraBatch[] = [
    { coleccion: COLECCION_MAPEO, id: ID_META, data: meta, modo: 'reemplazar' },
    { coleccion: COLECCION_MAPEO, id: ID_MAPEO_VENDEDORES, data: { entradas: vendedores.entradas }, modo: 'reemplazar' },
    ...trozos.map(t => ({ coleccion: COLECCION_MAPEO, id: idTrozo(t.orden), data: t, modo: 'reemplazar' as const })),
  ];
  // Al reejecutar no puede quedar nada de la corrida anterior: lo que no se reescribe, se borra.
  const reescritos = new Set(escrituras.map(e => e.id));
  const existentes = await leer(COLECCION_MAPEO);
  for (const d of existentes) {
    if (!reescritos.has(d.id)) escrituras.push({ coleccion: COLECCION_MAPEO, id: d.id, data: null, modo: 'eliminar' });
  }

  const verificar = async (): Promise<string[]> => {
    try {
      const docs = await leer(COLECCION_MAPEO);
      const mapeo = leerMapeo(docs);
      const problemas: string[] = [];
      if (!igualesPorContenido(docs.find(d => d.id === ID_MAPEO_VENDEDORES)?.data, { entradas: vendedores.entradas })) {
        problemas.push('Los vendedores releídos no coinciden con los calculados.');
      }
      if (mapeo.meta.idCorrida !== idCorrida) problemas.push(`El meta releído es de otra corrida (${mapeo.meta.idCorrida}).`);
      for (const t of TIPOS_MAPEO) {
        const esperado = JSON.stringify(resultado.entradas[t]);
        const leido = JSON.stringify(mapeo.entradas(t));
        if (esperado !== leido) problemas.push(`Las entradas de ${t} releídas no coinciden con las calculadas.`);
      }
      return problemas;
    } catch (e) {
      return [e instanceof Error ? e.message : String(e)];
    }
  };

  return {
    escrituras,
    conteos: { ...resultado.conteos, trozos: trozos.length },
    avisos: resultado.avisos,
    bloqueos: resultado.bloqueos,
    informe: {
      fechaReferencia,
      conteos: resultado.conteos,
      choferesRecreados: resultado.choferesRecreados,
      legajosEnganchados: resultado.legajosEnganchados,
      legajosNoMigrados: resultado.legajosNoMigrados,
      operacionesDescartadas: resultado.entradas.operacion
        .filter(e => e.descartada)
        .map(e => ({ legado: e.legado, id: e.id, motivo: e.descartada })),
      avisos: resultado.avisos,
      bloqueos: resultado.bloqueos,
    },
    verificar,
    resultado,
  };
}

/** H0 — el mapeo de ids legados (RD10). Reejecutable: sobre la base importada se puede
 *  correr las veces que haga falta; cada corrida reemplaza entero el mapeo anterior. */
@Injectable({ providedIn: 'root' })
export class HerramientaMapeoService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);

  readonly id = 'H0';
  readonly titulo = 'Mapeo de ids legados';
  readonly paso = 'todos (antes de 4.3)';
  readonly dependeDe: readonly string[] = [];
  readonly reejecutable = true;
  readonly ayuda: readonly string[] = [
    'Lee las colecciones del modelo viejo y arma la tabla id legado → id de documento de ' +
      'clientes, choferes, proveedores, vendedores y operaciones (RD10). La guarda en _backup_mapeoIds: ' +
      'viaja en el punto de control y la leen todas las herramientas que siguen.',
    'Marca las operaciones que 4.8 descarta por fecha, con la fecha de referencia de esta ' +
      'corrida (hoy). Lista los choferes que se recrean como inactivos (RD16) y los legajos ' +
      'huérfanos. Revisa que cada referencia resuelva: lo que no, bloquea.',
    'Conteos esperados sobre la copia del 2026-12-21 (no son guardas: en el corte cambian): ' +
      '65 clientes; 118 choferes más 6 recreados; 29 proveedores; 3 vendedores; 9.259 operaciones con 37 ' +
      'descartadas; 6 legajos enganchados a un recreado y 2 que no se migran; 12 eventuales sin ' +
      'operación; 2 referencias de resumenLiq sin operación.',
    'Correrlo después de 4.3 no sirve: las entidades migradas ya no tienen su id legado. Después de H5 ' +
      'bloquea: pisaría el mapeo que necesita H6.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararMapeo(
      c => this.db.obtenerTodosConId<unknown>(c),
      hoyNegocio(),
      new Date().toISOString(),
      alAvanzar,
    );
  }
}
