import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import { informeOpAGuardar } from './h6-informes-op.util';
import { COLECCIONES_DE_FILAS, DetalleDeDiferencia, explicarDiferencias } from './h6-diferencias.util';
import { armarLiquidaciones, FuentesLiquidaciones, InformeLiquidaciones, precondicionesLiquidaciones } from './h6-liquidaciones.util';
import { problemasDeLiquidaciones } from './h6-verificacion.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';

const COLECCIONES = [
  'operaciones', 'resumenLiq', 'proforma', 'clientes', 'choferes', 'proveedores', 'numeradores', 'informesOp', 'informesLiq',
  'informesLiqSnapshots', 'facturasVinculadas', 'movimientosFin',
] as const satisfies readonly (keyof FuentesLiquidaciones)[];

export interface InformeConDiferencias extends InformeLiquidaciones {
  /** De dónde sale la diferencia de cada una de las que llevan el renglón. */
  diferencias: DetalleDeDiferencia[];
}

/** Arma el plan de H6. Separado del servicio para que los specs lo prueben con un doble de lectura.
 *  `ahora`: el instante de las reversiones que inventa la migración. */
export async function prepararLiquidaciones(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  ahora: string,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes: FuentesLiquidaciones = await leerTodas(leer, COLECCIONES, alAvanzar);
  const previos: string[] = [];
  let mapeo: MapeoIds | null = null;
  try {
    mapeo = await cargarMapeo();
  } catch (e) {
    previos.push(e instanceof Error ? e.message : String(e));
  }
  previos.push(...precondicionesLiquidaciones(fuentes));
  if (!mapeo || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  alAvanzar?.('Armando los InformeOp y las liquidaciones…');
  const armado = armarLiquidaciones(fuentes, mapeo, ahora);
  // Sólo si hacen falta: son del modelo viejo, y no están entre las colecciones que viajan al destino (RD1).
  let diferencias: InformeConDiferencias['diferencias'] = [];
  const avisos = [...armado.avisos];
  if (armado.conDiferencia.length > 0) {
    const filas = await leerTodas(leer, COLECCIONES_DE_FILAS, alAvanzar);
    diferencias = explicarDiferencias(armado.conDiferencia, filas);
    if (COLECCIONES_DE_FILAS.every(c => filas[c].length === 0)) {
      avisos.push(`${COLECCIONES_DE_FILAS.join(', ')} no están en esta base: las diferencias del informe quedan sin explicar. No cambia lo que se escribe.`);
    }
  }
  const informe: InformeConDiferencias = { ...armado.informe, diferencias };
  const reemplazar = (coleccion: string, docs: readonly { id: string; data: object }[]): EscrituraBatch[] =>
    docs.map(d => ({ coleccion, id: d.id, data: d.data, modo: 'reemplazar' }));
  /** Lo que dejó una corrida anterior y ya no corresponde. */
  const sobrantes = (coleccion: 'informesOp' | 'informesLiq' | 'informesLiqSnapshots', docs: readonly { id: string }[]): EscrituraBatch[] => {
    const ids = new Set(docs.map(d => d.id));
    return fuentes[coleccion].filter(d => !ids.has(d.id)).map(d => ({ coleccion, id: d.id, data: null, modo: 'eliminar' }));
  };
  const sobran = [
    ...sobrantes('informesOp', armado.informesOp),
    ...sobrantes('informesLiq', armado.liquidaciones),
    ...sobrantes('informesLiqSnapshots', armado.snapshots),
  ];

  return {
    escrituras: [
      ...reemplazar('informesOp', armado.informesOp.map(i => ({ id: i.id, data: informeOpAGuardar(i) }))),
      ...reemplazar('informesLiq', armado.liquidaciones),
      ...reemplazar('informesLiqSnapshots', armado.snapshots),
      ...sobran,
      ...armado.punteros.map((p): EscrituraBatch => ({ coleccion: 'operaciones', id: p.id, data: p.data, modo: 'actualizar' })),
    ],
    conteos: { ...armado.conteos, eliminadosDeUnaCorridaAnterior: sobran.length },
    avisos,
    bloqueos: armado.bloqueos,
    informe,
    verificar: async () => problemasDeLiquidaciones(armado, fuentes.operaciones, await leerTodas(leer, COLECCIONES)),
  };
}

/** H6 — los InformeOp y las liquidaciones (pasos 4.9 y 4.10). Reejecutable: lee las colecciones viejas,
 *  que no toca, y de las operaciones escribe sólo los dos punteros. */
@Injectable({ providedIn: 'root' })
export class HerramientaLiquidacionesService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H6';
  readonly titulo = 'InformeOp y liquidaciones';
  readonly paso = '4.9';
  readonly dependeDe: readonly string[] = ['H5'];
  readonly reejecutable = true;
  readonly tamanioLote = 200;
  readonly ayuda: readonly string[] = [
    'Crea los dos InformeOp de cada operación cerrada o liquidada, una liquidación nueva por cada resumenLiq y cada ' +
      'proforma, y completa en cada operación los punteros a sus InformeOp.',
    'El total de cada liquidación se copia tal cual. Los subtotales salen de los InformeOp. La que no cierra lleva un ' +
      'renglón más, "Diferencia con el detalle del sistema anterior" (RD32), y queda en el informe con las operaciones que la explican.',
    "No lee el Excel del usuario: todo lo emitido entra como 'emitido' (RD31). Las facturadas las marca después H6b.",
    "Una anulada entra como 'revertido', y también la anterior de dos liquidaciones con las mismas operaciones. Su " +
      'detalle queda guardado aparte.',
    'Esperado sobre la copia del 2026-12-21 (no son guardas: en el corte cambia): 18.438 InformeOp; 2.163 liquidaciones ' +
      '(2.152 emitidas, 5 borradores y 6 revertidas); 6 snapshots, y 9.219 operaciones con sus punteros. La suma del total de las ' +
      '2.158 de resumenLiq es 3.254.212.400,31.',
    'Bloquea si algún lado liquidado de una operación no tiene su liquidación, o al revés, si un importe cambia y si una liquidación vigente no cierra.',
    'Se puede repetir sobre su propia salida mientras nadie haya usado las liquidaciones desde la app. Si H6b ya corrió, ' +
      "H6 las vuelve a 'emitido' y hay que repetir H6b.",
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararLiquidaciones(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      new Date().toISOString(),
      alAvanzar,
    );
  }
}
