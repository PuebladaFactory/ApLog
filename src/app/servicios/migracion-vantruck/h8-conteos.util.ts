/* H8 — K, la tabla de conteos: puro. Es informativa: no da ok ni error. */

import { Lectura } from './h8-control.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa } from './valores-legados.util';

export interface ConteoH8 {
  coleccion: string;
  /** null: toda la colección. */
  estado: string | null;
  /** null: no se pudo leer. */
  cantidad: number | null;
}

export const COLECCIONES_CONTADAS: readonly string[] = [
  'clientes', 'choferes', 'proveedores', 'vehiculos', 'legajos', 'categoriasDocumentacion', 'tarifas', 'tarifasEspeciales',
  'operaciones', 'asignaciones', 'registrosOpEventuales', 'informesOp', 'informesLiq', 'informesLiqSnapshots', 'resumenesOp',
  'vendedores', 'comisionesVenta', 'liquidacionesVenta', 'movimientosFin', 'numeradores', 'papeleraEventos',
];

const estadoSimple = (d: DocLegado): string => String(d.data['estado']);
const ESTADO_DE: Readonly<Record<string, (d: DocLegado) => string>> = {
  operaciones: ({ data }) => (esMapa(data['estado']) ? String(data['estado']['ciclo'] ?? 'en la forma vieja') : 'sin estado'),
  informesOp: estadoSimple,
  informesLiq: estadoSimple,
};

export function conteosDe(lecturas: ReadonlyMap<string, Lectura>): ConteoH8[] {
  return COLECCIONES_CONTADAS.flatMap((coleccion): ConteoH8[] => {
    const lectura = lecturas.get(coleccion);
    if (!lectura || 'error' in lectura) return [{ coleccion, estado: null, cantidad: null }];
    const filas: ConteoH8[] = [{ coleccion, estado: null, cantidad: lectura.length }];
    const estadoDe = ESTADO_DE[coleccion];
    if (!estadoDe) return filas;
    const porEstado = new Map<string, number>();
    for (const d of lectura) porEstado.set(estadoDe(d), (porEstado.get(estadoDe(d)) ?? 0) + 1);
    return [...filas, ...[...porEstado].sort(([a], [b]) => a.localeCompare(b)).map(([estado, cantidad]) => ({ coleccion, estado, cantidad }))];
  });
}
