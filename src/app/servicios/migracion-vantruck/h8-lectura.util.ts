/* H8 — lo que leen varios grupos de controles: puro. */

import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { BaseLeida } from './h8-control.util';
import { OperacionMigrada } from './h5-tableros.util';
import { DocLegado } from './mapeo-ids.util';
import { operacionesMigradas } from './operaciones-migradas.util';

export type OperacionLeida = OperacionMigrada['data'];
export type InformeOpLeido = Omit<InformeOpNuevo, 'idInfOp'>;

/** Las que están en la forma nueva. Una en la vieja la nombra `operaciones.forma`, y los demás no la miran. */
export function operacionesDe(base: BaseLeida): readonly DocLegado[] {
  return base.una('operaciones', () => operacionesMigradas(base.docs('operaciones')));
}

/** Los no anulados: los de una operación dada de baja quedan en la base, anulados, y ya no cuentan. */
export function informesVigentes(base: BaseLeida): ReadonlyMap<string, InformeOpLeido> {
  return base.una('informesVigentes', () => new Map(base.docs('informesOp')
    .filter(d => d.data['estado'] !== 'anulado').map(d => [d.id, d.data as unknown as InformeOpLeido])));
}
