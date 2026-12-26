import { Injectable, inject } from '@angular/core';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LeerColeccion } from './h0-mapeo.service';
import { leerTodas } from './h1-entidades.service';
import { armarOperaciones, FuentesOperaciones, ID_NUMERADOR, precondicionesOperaciones } from './h5-operaciones.util';
import { problemasDeOperaciones } from './h5-verificacion.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { MapeoIdsService } from './mapeo-ids.service';
import { COLECCION_MAPEO_TARIFAS, leerMapeoTarifas, MapeoTarifas } from './mapeo-tarifas.util';

const COLECCIONES = [
  'operaciones', 'clientes', 'choferes', 'proveedores', 'vehiculos', 'tarifas', 'tarifasEspeciales', 'asignaciones',
  'registrosOpEventuales', 'numeradores',
] as const satisfies readonly (keyof FuentesOperaciones)[];

/** Arma el plan de H5. Separado del servicio para que los specs lo prueben con un doble de
 *  lectura. */
export async function prepararOperaciones(
  leer: LeerColeccion,
  cargarMapeo: () => Promise<MapeoIds>,
  alAvanzar?: (m: string) => void,
): Promise<PlanHerramienta> {
  const fuentes: FuentesOperaciones = await leerTodas(leer, COLECCIONES, alAvanzar);
  const mapeoTarifas = await leerTodas(leer, [COLECCION_MAPEO_TARIFAS], alAvanzar);

  const previos: string[] = [];
  const anotar = (e: unknown) => previos.push(e instanceof Error ? e.message : String(e));
  let mapeo: MapeoIds | null = null;
  let tarifas: MapeoTarifas | null = null;
  try {
    mapeo = await cargarMapeo();
  } catch (e) {
    anotar(e);
  }
  try {
    tarifas = leerMapeoTarifas(mapeoTarifas[COLECCION_MAPEO_TARIFAS], [...fuentes.tarifas, ...fuentes.tarifasEspeciales]);
  } catch (e) {
    anotar(e);
  }
  previos.push(...precondicionesOperaciones(fuentes, mapeo));
  if (!mapeo || !tarifas || previos.length > 0) {
    return { escrituras: [], conteos: {}, avisos: [], bloqueos: previos, verificar: async () => [] };
  }

  alAvanzar?.('Armando las operaciones…');
  const armado = armarOperaciones(fuentes, mapeo, tarifas);
  const reemplazar = (coleccion: string, docs: readonly { id: string; data: object }[]): EscrituraBatch[] =>
    docs.map(d => ({ coleccion, id: d.id, data: d.data, modo: 'reemplazar' }));
  const eliminar = (coleccion: string, ids: readonly string[]): EscrituraBatch[] =>
    ids.map(id => ({ coleccion, id, data: null, modo: 'eliminar' }));
  /** Lo que dejó una corrida anterior y ya no corresponde. */
  const sobrantes = (coleccion: 'asignaciones' | 'registrosOpEventuales', docs: readonly { id: string }[]) => {
    const ids = new Set(docs.map(d => d.id));
    return eliminar(coleccion, fuentes[coleccion].filter(d => !ids.has(d.id)).map(d => d.id));
  };
  const sobran = [
    ...sobrantes('asignaciones', armado.tableros),
    ...sobrantes('registrosOpEventuales', armado.registros),
  ];

  return {
    escrituras: [
      ...reemplazar('operaciones', armado.operaciones),
      ...eliminar('operaciones', armado.descartadas),
      ...reemplazar('asignaciones', armado.tableros),
      ...reemplazar('registrosOpEventuales', armado.registros),
      ...sobran,
      ...reemplazar('numeradores', [{ id: ID_NUMERADOR, data: { ultimoNumero: armado.operaciones.length } }]),
    ],
    conteos: { ...armado.conteos, eliminadosDeUnaCorridaAnterior: sobran.length },
    avisos: armado.avisos,
    bloqueos: armado.bloqueos,
    informe: armado.informe,
    verificar: async () => problemasDeOperaciones(armado, await leerTodas(leer, COLECCIONES)),
  };
}

/** H5 — las operaciones al modelo nuevo, con sus tableros, los registros de eventuales y el
 *  numerador (pasos 4.8 y 4.8b). NO reejecutable: reescribe los mismos documentos que lee. */
@Injectable({ providedIn: 'root' })
export class HerramientaOperacionesService implements HerramientaMigracion {
  private db = inject(DbFirestoreService);
  private mapeo = inject(MapeoIdsService);

  readonly id = 'H5';
  readonly titulo = 'Operaciones, tableros, eventuales y numerador';
  readonly paso = '4.8';
  readonly dependeDe: readonly string[] = ['H1', 'H4'];
  readonly reejecutable = false;
  /** Reemplazar una operación borra también las entradas de índice de la vieja, que trae los
   *  snapshots completos de cliente y chofer: 500 no entran en un commit. */
  readonly tamanioLote = 100;
  readonly ayuda: readonly string[] = [
    'Pasa cada operación al modelo nuevo sobre su mismo documento, y elimina las que H0 descartó por ' +
      'fecha. Las numera desde 1 por fecha.',
    'Lo cobrado y lo pagado no cambian nunca. Cambian las partes que los explican: la tarifa base que la app ' +
      'vieja guardó ya multiplicada se guarda dividida por su multiplicador, que es como la lee el modelo nuevo ' +
      '(RD28); y si las partes no daban el total, se corrigen las partes o el multiplicador (RD29).',
    'Una tarifa base que no es la de su tarifa queda protegida, esté el lado liquidado o no (RD30): se guarda como ' +
      'tarifa base manual y, en una eventual, como su valor. Así un recálculo no la cambia. Los km y el acompañante sí ' +
      'se vuelven a calcular. Si algún lado quedara sin proteger, bloquea.',
    'En la misma pasada arma un tablero de asignaciones por fecha, un registro por cada eventual que no ' +
      'esté abierta y el numerador OPER.',
    'Esperado sobre la copia del 2026-12-21 (no son guardas: en el corte cambia): 9.259 leídas, 37 ' +
      'eliminadas, 9.222 migradas y ningún bloqueo. De ésas, 8.206 liquidadas; 1.013 cerradas (586 con el cliente liquidado, ' +
      '228 con el chofer liquidado, 158 sin liquidar, 40 en proforma de chofer y 1 con el cliente liquidado y ' +
      'proforma de chofer), y 3 abiertas. 445 eventuales, contando las abiertas; 443 registros y 543 tableros.',
    'Las sumas de lo cobrado y lo pagado, antes y después, tienen que ser iguales. Si no, bloquea. Al verificar ' +
      'se controla además operación por operación.',
    'Los punteros a los InformeOp quedan vacíos hasta que H6 los cree. Las operaciones en proforma figuran ' +
      'así, sin un borrador detrás, también hasta H6.',
    'Los avisos y el informe descargable listan lo que conviene mirar: los vehículos dudosos, las tarifas ' +
      'base convertidas, los lados corregidos, los valores que venían como texto, los importes ' +
      'protegidos (los liquidados, resumidos por mes), las abiertas, las proformas y las que siguen vivas.',
    'No se puede repetir sobre su propia salida. Después de correrla, H0, H1 y H4 quedan bloqueadas.',
  ];

  async preparar(alAvanzar?: (m: string) => void): Promise<PlanHerramienta> {
    return prepararOperaciones(
      c => this.db.obtenerTodosConId<unknown>(c),
      () => {
        this.mapeo.olvidar();
        return this.mapeo.cargar();
      },
      alAvanzar,
    );
  }
}
