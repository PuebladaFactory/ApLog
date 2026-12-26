/* Herramientas de la migración a Vantruck — H6, los revertidos de A15: puro.
 *
 * Una operación puede estar en dos liquidaciones del mismo lado. Gana la no anulada y, entre
 * emitidas, la posterior. La que pierde entra 'revertido', con lo que escribe `revertirEmitido`,
 * salvo `informesOp`, que va vacío a propósito (runbook, "Los 6 revertidos de A15"). */

import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqSnapshot, ReversionLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { clasificarFecha } from './fecha-legada.util';
import { Agrupador } from './h5-operaciones.util';
import { medianocheArgentina } from './h5-tableros.util';
import { LiquidacionVieja } from './h6-lectura.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa } from './valores-legados.util';

/** Marca de sistema, nunca el mail de una persona: nadie tomó esa decisión en la app. */
export const USUARIO_MIGRACION = 'sistema:migracion-vantruck';

const claveLado = (lado: string, idOperacion: string): string => `${lado}/${idOperacion}`;

function esPosterior(a: LiquidacionVieja, b: LiquidacionVieja): boolean {
  return a.fecha === b.fecha ? a.idInfLiq > b.idInfLiq : a.fecha > b.fecha;
}

/** Las emitidas que pierden, por id, con las que se quedan con sus operaciones. */
export function perdedorasDeA15(
  liquidaciones: readonly LiquidacionVieja[], deLiquidacion: Agrupador, deOperacion: Agrupador,
): Map<string, LiquidacionVieja[]> {
  const porLado = new Map<string, LiquidacionVieja[]>();
  for (const liq of liquidaciones) {
    for (const op of liq.operaciones) {
      const clave = claveLado(liq.lado, op.id);
      porLado.set(clave, [...(porLado.get(clave) ?? []), liq]);
    }
  }

  const perdedoras = new Map<string, { liq: LiquidacionVieja; ganadoras: Set<LiquidacionVieja> }>();
  for (const [clave, suyas] of porLado) {
    const idOperacion = clave.slice(clave.indexOf('/') + 1);
    if (suyas.length > 2) deOperacion.agregar('Está en más de dos liquidaciones del mismo lado', idOperacion);
    if (suyas.length !== 2 || suyas.some(l => l.estado === 'anulado')) continue;
    if (suyas.some(l => l.estado === 'borrador')) {
      deOperacion.agregar('Está en un borrador y también en otra liquidación del mismo lado', idOperacion);
      continue;
    }
    const [a, b] = suyas;
    const [gana, pierde] = esPosterior(a, b) ? [a, b] : [b, a];
    const anotada = perdedoras.get(pierde.id) ?? { liq: pierde, ganadoras: new Set<LiquidacionVieja>() };
    anotada.ganadoras.add(gana);
    perdedoras.set(pierde.id, anotada);
  }

  for (const { liq } of perdedoras.values()) {
    if (liq.operaciones.some(op => (porLado.get(claveLado(liq.lado, op.id)) ?? []).length < 2)) {
      deLiquidacion.agregar('Pierde operaciones contra una posterior y le quedan otras propias: no puede ir a revertido', liq.donde);
    }
  }
  return new Map([...perdedoras].map(([id, { ganadoras }]) => [id, [...ganadoras]]));
}

/** La reversión de una anulada, con los datos reales de su anulación. null si le falta alguno. */
export function reversionDeAnulada({ data }: LiquidacionVieja): ReversionLiq | null {
  const { anuladoMotivo: motivo, anuladoPor: usuario } = data;
  const dia = clasificarFecha(data['fechaAnulacion']).dia;
  if (typeof motivo !== 'string' || !motivo || typeof usuario !== 'string' || !usuario || !dia) return null;
  return { motivo, usuario, fecha: new Date(medianocheArgentina(dia)).toISOString() };
}

/** El instante de la reversión que ya escribió una corrida anterior: repetir H6 tiene que dar lo mismo. */
function instanteAnterior(id: string, enBase: readonly DocLegado[]): string | null {
  const reversion = enBase.find(d => d.id === id)?.data['reversion'];
  return esMapa(reversion) && reversion['usuario'] === USUARIO_MIGRACION && typeof reversion['fecha'] === 'string' ? reversion['fecha'] : null;
}

export function reversionInventada(
  liq: LiquidacionVieja, ganadoras: readonly LiquidacionVieja[], enBase: readonly DocLegado[], ahora: string,
): ReversionLiq {
  const nombre = (l: LiquidacionVieja) => l.numeroInterno ?? l.donde;
  // Dos de los pares se emitieron con el mismo número: nombrarlo no diría cuál se conserva.
  const mismoNumero = ganadoras.length === 1 && liq.numeroInterno !== null && ganadoras[0].numeroInterno === liq.numeroInterno;
  const mismoConjunto = ganadoras.length === 1 && ganadoras[0].operaciones.length === liq.operaciones.length;
  const motivo = mismoConjunto
    ? `Migración: liquidación emitida dos veces con el mismo conjunto de operaciones; ` +
      (mismoNumero ? 'se conserva la otra, que lleva el mismo número.' : `se conserva la posterior, ${nombre(ganadoras[0])}.`)
    : `Migración: todas sus operaciones están también en otra liquidación posterior, que se conserva` +
      (mismoNumero ? ' y lleva el mismo número.' : `: ${ganadoras.map(nombre).join(', ')}.`);
  return { motivo, usuario: USUARIO_MIGRACION, fecha: instanteAnterior(liq.id, enBase) ?? ahora };
}

/** Copias como las que toma `revertirEmitido`: liquidadas, y con el id de ESTA liquidación. */
export function snapshotDe(idInfLiq: string, fecha: string, informes: readonly ConId<InformeOpNuevo>[]): InformeLiqSnapshot {
  return {
    fecha,
    informesOp: informes.map(({ id, ...copia }): InformeOpNuevo => ({ ...copia, estado: 'liquidado', idInfLiq, bloqueadoPorContraparte: false })),
  };
}
