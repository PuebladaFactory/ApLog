/* Herramientas de la migración a Vantruck — H5, la verificación: puro.
 *
 * Compara lo releído con lo armado, documento por documento, y además revisa sobre lo releído lo
 * que tiene que valer sin mirar el armado: numeración, referencias, tableros, eventuales y plata, en
 * suma y operación por operación. */

import { Asignacion } from 'src/app/interfaces/asignacion';
import { Operacion } from 'src/app/interfaces/operacion';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { fechaNegocioDe } from 'src/app/shared/utils/fecha.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { ArmadoOperaciones, ControlDeLado, FuentesOperaciones, ID_NUMERADOR, problemasDePlata, sumasNuevas } from './h5-operaciones.util';
import { ContratacionActual, PreciosTarifa, problemasDeProteccion } from './h5-proteccion.util';
import { cierraEnElModeloNuevo, totalDe } from './h5-valores.util';
import { idItemTablero, idRegistroEventual } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa, Mapa } from './valores-legados.util';

export const MAX_PROBLEMAS = 50;

type Releido = FuentesOperaciones;

const mapas = (v: unknown): Mapa[] => (Array.isArray(v) ? v.filter(esMapa) : []);

export function problemasDeOperaciones(
  armado: Pick<ArmadoOperaciones, 'operaciones' | 'tableros' | 'registros' | 'descartadas' | 'sumasAntes' | 'controles'>, releido: Releido,
): string[] {
  const problemas: string[] = [];
  compararColeccion('operaciones', armado.operaciones, releido.operaciones, problemas);
  compararColeccion('asignaciones', armado.tableros, releido.asignaciones, problemas);
  compararColeccion('registrosOpEventuales', armado.registros, releido.registrosOpEventuales, problemas);

  const enBase = new Set(releido.operaciones.map(d => d.id));
  for (const id of armado.descartadas) {
    if (enBase.has(id)) problemas.push(`operaciones/${id}: es una descartada y sigue en la base.`);
  }

  const operaciones = releido.operaciones.map(d => ({ id: d.id, op: d.data as unknown as Omit<Operacion, 'idOperacion'> }));
  // Un documento que no se escribió sigue en la forma vieja: ya quedó anotado, y no se puede revisar.
  const legibles = operaciones.filter(({ op }) => op.estado?.ciclo && op.cliente && op.chofer && op.vehiculo);
  revisarNumeracion(operaciones, releido.numeradores, problemas);
  revisarReferencias(legibles, releido, problemas);
  revisarTableros(operaciones, releido.asignaciones, problemas);

  const registros = new Map(releido.registrosOpEventuales.map(d => [d.id, d.data]));
  for (const { id, op } of legibles) {
    const corresponde = op.datosTarifaEventual !== null && op.estado.ciclo !== 'abierta';
    const registro = registros.get(idRegistroEventual(id));
    if (corresponde !== (registro?.['idOperacion'] === id)) {
      problemas.push(`operaciones/${id}: ${corresponde ? 'es eventual y no tiene su registro' : 'tiene un registro de eventual que no le corresponde'}.`);
    }
  }
  revisarPlata(legibles, armado.controles, problemas);
  const precios = new PreciosTarifa([...releido.tarifas, ...releido.tarifasEspeciales]);
  const contratacion = new ContratacionActual(releido.choferes);
  for (const { id, op } of legibles) {
    problemas.push(...problemasDeProteccion(op, precios, contratacion).map(p => `operaciones/${id}: ${p}.`));
  }
  problemas.push(...problemasDePlata(armado.sumasAntes, sumasNuevas(releido.operaciones)));

  if (problemas.length <= MAX_PROBLEMAS) return problemas;
  return [`${problemas.length} problemas en total; se listan los primeros ${MAX_PROBLEMAS}.`, ...problemas.slice(0, MAX_PROBLEMAS)];
}

/** Lo releído contra lo armado, y nada de más. */
export function compararColeccion(
  coleccion: string, armados: readonly { id: string; data: object }[], leidos: readonly DocLegado[], problemas: string[],
): void {
  const enBase = new Map(leidos.map(d => [d.id, d.data]));
  for (const { id, data } of armados) {
    const real = enBase.get(id);
    if (!real) problemas.push(`${coleccion}/${id}: no está en la base.`);
    else {
      const esperado = data as Mapa;
      const campos = [...new Set([...Object.keys(esperado), ...Object.keys(real)])].filter(k => !igualesPorContenido(esperado[k], real[k]));
      if (campos.length > 0) problemas.push(`${coleccion}/${id}: distinto de lo armado en ${campos.sort().join(', ')}.`);
    }
    enBase.delete(id);
  }
  for (const id of enBase.keys()) problemas.push(`${coleccion}/${id}: está en la base y no se armó.`);
}

type Leida = { id: string; op: Omit<Operacion, 'idOperacion'> };

function revisarNumeracion(operaciones: readonly Leida[], numeradores: readonly DocLegado[], problemas: string[]): void {
  const total = operaciones.length;
  const numeros = new Set(operaciones.map(({ op }) => op.numeroOperacion));
  let faltan = 0;
  for (let n = 1; n <= total; n++) if (!numeros.has(n)) faltan++;
  if (faltan > 0) problemas.push(`operaciones: la numeración de 1 a ${total} tiene ${faltan} hueco(s) o repetido(s).`);
  const ultimo = numeradores.find(d => d.id === ID_NUMERADOR)?.data['ultimoNumero'];
  if (ultimo !== total) problemas.push(`numeradores/${ID_NUMERADOR}: ultimoNumero es ${String(ultimo)} y hay ${total} operaciones.`);
}

/** Cada operación por separado: dos errores que se compensan pasan el control por suma. */
function revisarPlata(operaciones: readonly Leida[], controles: readonly ControlDeLado[], problemas: string[]): void {
  const porId = new Map(operaciones.map(({ id, op }) => [id, op]));
  for (const { id, lado, totalViejo } of controles) {
    const op = porId.get(id);
    if (!op) continue;
    if (!op.valoresNuevos?.[lado]) {
      problemas.push(`operaciones/${id}: no tiene los valores del lado ${lado}.`);
      continue;
    }
    const total = totalDe(op.valoresNuevos, lado);
    if (total !== totalViejo) {
      problemas.push(`operaciones/${id}: su ${lado === 'cliente' ? 'aCobrar' : 'aPagar'} era ${String(totalViejo)} y quedó ${String(total)}.`);
    }
    const multiplicador = lado === 'cliente' ? op.multiplicadorCliente : op.multiplicadorChofer;
    if (!cierraEnElModeloNuevo(op.valoresNuevos, lado, multiplicador)) {
      problemas.push(`operaciones/${id}: del lado ${lado}, tarifa base × multiplicador más los adicionales no da su total.`);
    }
  }
}

/** "tarifa/sección/categoría" de cada versión. */
export function celdasDeTarifas(versiones: readonly DocLegado[]): Set<string> {
  return new Set(versiones.flatMap(t =>
    mapas(t.data['secciones']).flatMap(s => mapas(s['categorias']).map(c => `${t.id}/${s['orden']}/${c['orden']}`))));
}

export const celdaDe = (r: RefTarifaAplicada): string => `${r.idTarifa}/${r.seccion}/${r.categoria}`;

function revisarReferencias(operaciones: readonly Leida[], releido: Releido, problemas: string[]): void {
  const ids = (docs: readonly DocLegado[]) => new Set(docs.map(d => d.id));
  const enBase = {
    cliente: ids(releido.clientes), chofer: ids(releido.choferes), proveedor: ids(releido.proveedores), vehiculo: ids(releido.vehiculos),
  };
  const celdas = celdasDeTarifas([...releido.tarifas, ...releido.tarifasEspeciales]);
  const existe = (r: RefTarifaAplicada) => celdas.has(celdaDe(r));

  for (const { id, op } of operaciones) {
    for (const tipo of ['cliente', 'chofer', 'proveedor', 'vehiculo'] as const) {
      const ref = op[tipo];
      if (ref && !enBase[tipo].has(ref.id)) problemas.push(`operaciones/${id}: su ${tipo} (${ref.id}) no existe.`);
    }
    for (const campo of ['tarifaAplicadaCliente', 'tarifaAplicadaChofer'] as const) {
      const ref = op[campo];
      if (op.datosTarifaEventual) {
        if (ref) problemas.push(`operaciones/${id}: es eventual y tiene ${campo}.`);
      } else if (!ref) problemas.push(`operaciones/${id}: no es eventual y no tiene ${campo}.`);
      else if (!existe(ref)) problemas.push(`operaciones/${id}: ${campo} apunta a una versión, sección o categoría que no existe.`);
    }
  }
}

function revisarTableros(operaciones: readonly Leida[], tableros: readonly DocLegado[], problemas: string[]): void {
  const fechas = new Set(operaciones.map(({ op }) => op.fecha));
  if (fechas.size !== tableros.length) problemas.push(`asignaciones: hay ${tableros.length} tableros y ${fechas.size} fechas con operaciones.`);
  const itemsPorOperacion = new Map<string, string[]>();
  for (const { id, data } of tableros) {
    const tablero = data as unknown as Asignacion;
    if (tablero.fecha !== id || typeof tablero.timestamp !== 'number' || fechaNegocioDe(new Date(tablero.timestamp)) !== id) {
      problemas.push(`asignaciones/${id}: su fecha o su timestamp no son de ese día.`);
    }
    for (const item of tablero.items ?? []) {
      const idOp = item.idOperacion ?? '';
      if (item.idItem !== idItemTablero(idOp || 'sin-operacion')) problemas.push(`asignaciones/${id}: el item ${item.idItem} no es el de su operación.`);
      itemsPorOperacion.set(idOp, [...(itemsPorOperacion.get(idOp) ?? []), id]);
    }
  }
  for (const { id, op } of operaciones) {
    const suyos = itemsPorOperacion.get(id) ?? [];
    if (suyos.length !== 1 || suyos[0] !== op.fecha) problemas.push(`operaciones/${id}: tiene ${suyos.length} item(s) en los tableros (${suyos.join(', ')}); va uno, el ${op.fecha}.`);
    itemsPorOperacion.delete(id);
  }
  for (const id of itemsPorOperacion.keys()) problemas.push(`asignaciones: hay un item de la operación ${id}, que no existe.`);
}
