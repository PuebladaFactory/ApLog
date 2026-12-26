/* Base sintética de los specs de H8: la cadena entera sobre una sola base. H4, H5, H6 y H10 corren de
 * verdad; lo que escriben H0, H1, H2 y el Recálculo de resúmenes se arma acá. Ningún dato real. */

import { Operacion } from 'src/app/interfaces/operacion';
import { ResumenOpFactoryService } from 'src/app/servicios/reportes/resumenes-op/resumen-op-factory.service';
import { COLECCION_BITACORA } from './bitacora.util';
import { Lectura } from './h8-control.util';
import { COLECCIONES_H8 } from './h8-verificador.util';
import { AHORA as AHORA_LIQ, escenario as escenarioLiquidaciones } from './h6-liquidaciones.fixtures';
import { prepararLiquidaciones } from './h6-liquidaciones.service';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { agregarVentas, AHORA as AHORA_COM } from './h10-comisiones.fixtures';
import { prepararComisiones } from './h10-comisiones.service';
import { ID_META, idTrozo, armarTrozos, MapeoIds, MetaMapeo } from './mapeo-ids-persistencia.util';
import { EntradaMapeo, TipoMapeo, TIPOS_MAPEO } from './mapeo-ids.util';

export const HERRAMIENTAS = ['H0', 'H1', 'H9', 'H2', 'H4', 'H5', 'H6', 'H10'].map(id => ({ id, titulo: `Herramienta ${id}` }));

function guardarMapeo(b: Base, mapeo: MapeoIds): void {
  const entradas = Object.fromEntries(TIPOS_MAPEO.map(t => [t, mapeo.entradas(t)])) as Record<TipoMapeo, EntradaMapeo[]>;
  const trozos = armarTrozos(entradas, 'c1');
  const meta: MetaMapeo = {
    idCorrida: 'c1', fechaReferencia: '2026-12-25', instante: AHORA_LIQ, trozos: trozos.length, conteos: {},
    entradasPorTipo: Object.fromEntries(TIPOS_MAPEO.map(t => [t, entradas[t].length])) as Record<TipoMapeo, number>,
  };
  Object.assign(b['_backup_mapeoIds'], { [ID_META]: meta, ...Object.fromEntries(trozos.map(t => [idTrozo(t.orden), t])) });
}

export function recalcularResumenes(b: Base): void {
  const cerradas = Object.entries(b['operaciones']).map(([id, d]) => ({ ...d, idOperacion: id }) as unknown as Operacion)
    .filter(op => op.estado.ciclo !== 'abierta');
  b['resumenesOp'] = Object.fromEntries(new ResumenOpFactoryService().agregados(cerradas, 0).resumenes) as unknown as Record<string, Doc>;
}

export async function baseMigrada(): Promise<Base> {
  const { b, mapeo, legados } = await escenarioLiquidaciones();
  // La abierta, con los valores que le da su tarifa: así tiene que llegar al destino (V4).
  b['operaciones']['o7']['valoresNuevos'] = {
    cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 300, aCobrar: 325.5, adExtraValor: 25.5 },
    chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 200, aPagar: 200, adExtraValor: 0 },
  };
  const liquidaciones = await prepararLiquidaciones(lector(b), async () => mapeo, AHORA_LIQ);
  if (liquidaciones.bloqueos.length > 0) throw new Error(liquidaciones.bloqueos.join('\n'));
  aplicar(b, liquidaciones.escrituras);

  agregarVentas(b, legados);
  const comisiones = await prepararComisiones(lector(b), async () => mapeo, AHORA_COM);
  if (comisiones.bloqueos.length > 0) throw new Error(comisiones.bloqueos.join('\n'));
  aplicar(b, comisiones.escrituras);

  for (const c of [...Object.values(b['clientes']), ...Object.values(b['proveedores'])]) c['tarifasHabilitadas'] = [{ nivel: 'general' }];
  for (const [id, c] of Object.entries(b['choferes'])) c['tarifasHabilitadas'] = id === 'ch2' ? null : [{ nivel: 'general' }];
  b['categoriasDocumentacion'] = { cat1: { nombre: 'Licencia', activa: true, orden: 1 } };
  b['legajos'] = { l1: { idChofer: 'ch1', visible: true, documentacion: [{ idCategoria: 'cat1', titulo: 'Licencia', fechaVto: null, estado: 'sinVto', imagenes: [] }] } };
  b[COLECCION_BITACORA] = Object.fromEntries(HERRAMIENTAS.map(({ id }) =>
    [id, { herramienta: id, inicio: AHORA_LIQ, fin: AHORA_LIQ, estado: 'terminada', conteos: {}, email: '', proyecto: 'vantruck-logistics' }]));
  b['informesLiqSnapshots'] ??= {};
  guardarMapeo(b, mapeo);
  recalcularResumenes(b);
  return b;
}

export function lecturasDe(b: Base): Map<string, Lectura> {
  return new Map(COLECCIONES_H8.map((c): [string, Lectura] => [c, Object.entries(b[c] ?? {}).map(([id, data]) => ({ id, data }))]));
}
