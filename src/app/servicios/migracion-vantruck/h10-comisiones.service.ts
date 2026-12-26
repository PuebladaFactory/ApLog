import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import { armarComisiones, FuentesComisiones, ID_NUMERADOR_VENTA, precondicionesComisiones } from './h10-comisiones.util';
import { problemasDeComisiones } from './h10-verificacion.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { COLECCION_MAPEO, MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';
import { leerMapeoVendedores } from './mapeo-vendedores.util';

const COLECCIONES = [
  'informesVenta', 'resumenVenta', 'operaciones', 'clientes', 'vendedores', 'numeradores', 'comisionesVenta', 'liquidacionesVenta',
] as const satisfies readonly (keyof FuentesComisiones)[];

/** Arma el plan de H10. Separado del servicio para que los specs lo prueben con un doble de lectura.
 *  `ahora`: el `actualizado` de las comisiones nuevas. */
export async function prepararComisiones(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  ahora: number,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes: FuentesComisiones = await leerTodas(leer, COLECCIONES, alAvanzar);
  const previos: string[] = [];
  let mapeo: MapeoIds | null = null;
  let vendedores: Map<string, string> | null = null;
  try {
    mapeo = await cargarMapeo();
    vendedores = leerMapeoVendedores(await leer(COLECCION_MAPEO));
  } catch (e) {
    previos.push(e instanceof Error ? e.message : String(e));
  }
  previos.push(...precondicionesComisiones(fuentes));
  if (!mapeo || !vendedores || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  alAvanzar?.('Armando las comisiones y sus liquidaciones…');
  const armado = armarComisiones(fuentes, mapeo, vendedores, ahora);
  const reemplazar = (coleccion: string, docs: readonly { id: string; data: object }[]): EscrituraBatch[] =>
    docs.map(d => ({ coleccion, id: d.id, data: d.data, modo: 'reemplazar' }));
  return {
    escrituras: [
      ...reemplazar(ComisionVentaFactoryService.COLECCION, armado.comisiones),
      ...reemplazar('liquidacionesVenta', armado.liquidaciones),
      ...reemplazar('numeradores', [{ id: ID_NUMERADOR_VENTA, data: { ultimoNumero: armado.liquidaciones.length } }]),
      ...armado.snapshots.map((s): EscrituraBatch =>
        ({ coleccion: 'operaciones', id: s.id, data: { 'cliente.comisiones': s.comisiones }, modo: 'actualizar' })),
    ],
    conteos: armado.conteos,
    avisos: armado.avisos,
    bloqueos: armado.bloqueos,
    informe: armado.informe,
    verificar: async () => problemasDeComisiones(armado, fuentes.operaciones, await leerTodas(leer, COLECCIONES)),
  };
}

/** H10 — las comisiones de venta y sus liquidaciones (paso 4.11). Reejecutable: lee las colecciones
 *  viejas, que no toca, y de las operaciones escribe sólo `cliente.comisiones`. */
@Injectable({ providedIn: 'root' })
export class HerramientaComisionesService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H10';
  readonly titulo = 'Comisiones de venta';
  readonly paso = '4.11';
  readonly dependeDe: readonly string[] = ['H5'];
  readonly reejecutable = true;
  readonly tamanioLote = 200;
  readonly ayuda: readonly string[] = [
    'Crea una comisión por cada informesVenta y una liquidación pagada por cada resumenVenta, con los importes que registró ' +
      'la app vieja (RD34). No recalcula: el Recálculo de comisiones no se ejecuta en la migración.',
    'Una comisión que está en un resumen lleva el porcentaje de ese resumen y queda liquidada. Las demás llevan el de la ' +
      'asignación de hoy y quedan pendientes.',
    'En las operaciones escribe sólo cliente.comisiones: lo registrado en las que tienen comisión; [] en las cerradas de un ' +
      'cliente con vendedor que nunca la tuvieron, para que el Recálculo no la invente, y las asignaciones de hoy en las abiertas. ' +
      'El informe descargable lista las que quedan en [].',
    'Esperado sobre la copia del 2026-12-21 (no son guardas: en el corte cambia): 93 comisiones y 2 liquidaciones.',
    'Necesita la correspondencia de los vendedores que deja H0 en _backup_mapeoIds/vendedores.',
    'Se puede repetir sobre su propia salida mientras nadie haya usado las comisiones desde la app: revertir un pago, anular una ' +
      'liquidación migrada o editar el importe de una operación con comisión se pierde al repetirla.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararComisiones(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      Date.now(),
      alAvanzar,
    );
  }
}
