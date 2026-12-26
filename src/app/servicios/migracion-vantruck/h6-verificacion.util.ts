/* Herramientas de la migración a Vantruck — H6, la verificación: puro.
 *
 * Lo releído contra lo armado, campo por campo, y además lo que tiene que valer sin mirar el armado:
 * los punteros en las dos direcciones, las contrapartes, la composición y los estados. */

import { InformeLiqNuevo, InformeLiqSnapshot } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { estadoFinancieroDe } from 'src/app/shared/utils/finanzas.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { OperacionMigrada } from './h5-tableros.util';
import { LADOS } from './h5-valores.util';
import { compararColeccion, MAX_PROBLEMAS } from './h5-verificacion.util';
import { informeOpAGuardar } from './h6-informes-op.util';
import { ArmadoLiquidaciones, FuentesLiquidaciones } from './h6-liquidaciones.util';
import { problemasDeCierre, problemasDeInformesOp, problemasDeTotales } from './h6-plata.util';
import { DocLegado } from './mapeo-ids.util';

type InformeOp = Omit<InformeOpNuevo, 'idInfOp'>;
type InformeLiq = Omit<InformeLiqNuevo, 'idInfLiq'>;

/** `operacionesAntes`: las leídas al preparar. En ellas sólo pueden cambiar los punteros. */
export function problemasDeLiquidaciones(
  armado: Pick<ArmadoLiquidaciones, 'informesOp' | 'liquidaciones' | 'snapshots' | 'punteros'>,
  operacionesAntes: readonly DocLegado[],
  releido: FuentesLiquidaciones,
): string[] {
  const problemas: string[] = [];
  const punteros = new Map(armado.punteros.map(p => [p.id, p.data]));
  compararColeccion('operaciones', operacionesAntes.map(({ id, data }) => ({ id, data: { ...data, ...punteros.get(id) } })), releido.operaciones, problemas);
  compararColeccion('informesOp', armado.informesOp.map(i => ({ id: i.id, data: informeOpAGuardar(i) })), releido.informesOp, problemas);
  compararColeccion('informesLiq', armado.liquidaciones, releido.informesLiq, problemas);
  compararColeccion('informesLiqSnapshots', armado.snapshots, releido.informesLiqSnapshots, problemas);

  const informes = new Map(releido.informesOp.map(d => [d.id, d.data as unknown as InformeOp]));
  const operaciones = releido.operaciones.map(d => ({ id: d.id, data: d.data as unknown as OperacionMigrada['data'] }));
  revisarPares(operaciones, informes, problemas);
  revisarLiquidaciones(releido, informes, problemas);
  problemas.push(...problemasDeInformesOp(operaciones, releido.informesOp));
  problemas.push(...problemasDeTotales(releido.resumenLiq, releido.proforma, releido.informesLiq));
  problemas.push(...problemasDeCierre(releido.informesLiq));

  if (problemas.length <= MAX_PROBLEMAS) return problemas;
  return [`${problemas.length} problemas en total; se listan los primeros ${MAX_PROBLEMAS}.`, ...problemas.slice(0, MAX_PROBLEMAS)];
}

/** De qué regla es el problema de un par. H6 las junta; H8 las reparte en sus controles. */
export type ReglaDePar = 'abierta' | 'puntero' | 'contraparte' | 'estado' | 'bloqueo' | 'tarifa';
export interface ProblemaDePar { regla: ReglaDePar; texto: string }

/** Una operación no abierta con sus dos InformeOp, y ellos entre sí. */
export function problemasDelPar(id: string, op: OperacionMigrada['data'], informes: ReadonlyMap<string, InformeOp>): ProblemaDePar[] {
  const problemas: ProblemaDePar[] = [];
  const mal = (regla: ReglaDePar, que: string) => problemas.push({ regla, texto: `operaciones/${id}: ${que}.` });
  const ids = { cliente: op.informeOpCliente, chofer: op.informeOpChofer };
  if (op.estado.ciclo === 'abierta') {
    if (ids.cliente || ids.chofer) mal('abierta', 'está abierta y apunta a un InformeOp');
    return problemas;
  }
  for (const lado of LADOS) {
    const inf = informes.get(ids[lado]);
    if (!inf) {
      mal('puntero', `su puntero del lado ${lado} no lleva a un InformeOp`);
      continue;
    }
    const tipo = lado === 'cliente' ? 'cliente' : op.proveedor ? 'proveedor' : 'chofer';
    if (inf.idOperacion !== id || inf.tipo !== tipo) mal('puntero', `su puntero del lado ${lado} lleva al InformeOp de otra operación o de otro lado`);

    const otro = informes.get(ids[lado === 'cliente' ? 'chofer' : 'cliente']);
    const contra = inf.contraParte;
    if (otro && (otro.contraParte.idInfOp !== ids[lado] || contra.monto !== otro.valores.total || !igualesPorContenido(contra.entidad, otro.entidad))) {
      mal('contraparte', `la contraparte del InformeOp del lado ${lado} no es la del otro`);
    }
    const estado = op.estado.liquidacion[lado] ? 'liquidado' : op.estado.proforma[lado] ? 'proforma' : 'activo';
    if (inf.estado !== estado) mal('estado', `su lado ${lado} está en '${estado}' y su InformeOp en '${inf.estado}'`);
    if (inf.bloqueadoPorContraparte !== (lado === 'cliente' && op.estado.proforma.chofer)) mal('bloqueo', `el bloqueo por contraparte del lado ${lado} no corresponde`);
    const tarifa = lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
    if (!igualesPorContenido(inf.datosOperacion.tarifaAplicada, tarifa)) mal('tarifa', `la tarifa aplicada del InformeOp del lado ${lado} no es la suya`);
  }
  return problemas;
}

/** Los InformeOp a los que no apunta ninguna operación no abierta. */
export function informesHuerfanos(operaciones: readonly OperacionMigrada[], informes: ReadonlyMap<string, InformeOp>): string[] {
  const apuntados = new Set(operaciones.filter(({ data: op }) => op.estado.ciclo !== 'abierta')
    .flatMap(({ data: op }) => [op.informeOpCliente, op.informeOpChofer]));
  return [...informes.keys()].filter(id => !apuntados.has(id));
}

/** Cada operación no abierta con sus dos InformeOp, y ellos entre sí. */
function revisarPares(operaciones: readonly OperacionMigrada[], informes: ReadonlyMap<string, InformeOp>, problemas: string[]): void {
  for (const { id, data } of operaciones) problemas.push(...problemasDelPar(id, data, informes).map(p => p.texto));
  for (const id of informesHuerfanos(operaciones, informes)) problemas.push(`informesOp/${id}: ninguna operación apunta a él.`);
}

/** Un InformeOp liquidado o en proforma está en una sola liquidación, la suya; los demás, en ninguna.
 *  `en`: las que lo llevan. */
export function problemaDeComposicion(id: string, inf: Pick<InformeOp, 'estado' | 'idInfLiq'>, en: readonly string[]): string | null {
  const ocupado = inf.estado === 'liquidado' || inf.estado === 'proforma';
  if (ocupado ? en.length === 1 && en[0] === inf.idInfLiq : en.length === 0 && inf.idInfLiq === null) return null;
  return `informesOp/${id}: está en '${inf.estado}' con idInfLiq ${String(inf.idInfLiq)}, y lo llevan ${en.length} liquidación(es) (${en.join(', ')}).`;
}

/** Quién compone cada liquidación, y los revertidos con su snapshot. */
function revisarLiquidaciones(releido: FuentesLiquidaciones, informes: ReadonlyMap<string, InformeOp>, problemas: string[]): void {
  const snapshots = new Map(releido.informesLiqSnapshots.map(d => [d.id, d.data as unknown as InformeLiqSnapshot]));
  const suyas = new Map<string, string[]>();
  for (const { id, data } of releido.informesLiq) {
    const liq = data as unknown as InformeLiq;
    for (const inf of liq.informesOp) suyas.set(inf, [...(suyas.get(inf) ?? []), id]);
    const mal = (que: string) => problemas.push(`informesLiq/${id}: ${que}.`);
    if (liq.estado === 'emitido' && liq.estadoFinanciero !== estadoFinancieroDe(liq.valoresFinancieros)) mal('su estadoFinanciero no es el que sale de sus importes');
    if (liq.estado !== 'borrador' && !liq.numeroInterno) mal('no es un borrador y no tiene numeroInterno');
    const snapshot = snapshots.get(id);
    snapshots.delete(id);
    if (liq.estado === 'revertido') {
      if (!liq.reversion || liq.informesOp.length > 0) mal('está revertida y no tiene su reversión, o todavía lleva InformeOp');
      if (!snapshot) mal('está revertida y no tiene snapshot');
      else if (snapshot.informesOp.length !== liq.cantidadOperaciones || snapshot.fecha !== liq.reversion?.fecha) mal('su snapshot no tiene sus operaciones o su fecha');
    } else {
      if (snapshot) mal('no está revertida y tiene snapshot');
      if (liq.cantidadOperaciones !== liq.informesOp.length) mal('su cantidad de operaciones no es la de sus InformeOp');
    }
  }
  for (const id of snapshots.keys()) problemas.push(`informesLiqSnapshots/${id}: no tiene su liquidación.`);

  for (const [id, inf] of informes) {
    const en = suyas.get(id) ?? [];
    suyas.delete(id);
    const problema = problemaDeComposicion(id, inf, en);
    if (problema) problemas.push(problema);
  }
  for (const id of suyas.keys()) problemas.push(`informesLiq: ${suyas.get(id)?.join(', ')} lleva el InformeOp ${id}, que no existe.`);
}
