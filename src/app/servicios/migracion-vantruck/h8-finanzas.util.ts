/* H8 — J, los movimientos de Finanzas: puro. Los controles de la apertura de saldos (H7) van acá, cuando exista. */

import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { MovimientoFin } from 'src/app/interfaces/movimiento-fin';
import { Control, PUEDEN_ESTAR_VACIAS } from './h8-control.util';

export const CONTROLES_FINANZAS: readonly Control[] = [{
  // Un ajuste sobre una liquidación en otro estado no se puede quitar por ningún camino de la app.
  id: 'finanzas.ajustes', grupo: 'Finanzas', titulo: 'Los ajustes vigentes están sobre liquidaciones facturadas', verificaciones: ['V8'],
  colecciones: ['movimientosFin', 'informesLiq'],
  sinElementos: PUEDEN_ESTAR_VACIAS['movimientosFin'],
  revisar(base, rev) {
    const ajustes = base.docs('movimientosFin').filter(d => d.data['tipo'] === 'ajuste' && d.data['estado'] === 'vigente');
    rev.porCada<MovimientoFin>('movimientosFin', ajustes, (id, { numero, imputaciones }) => {
      for (const { documento } of imputaciones) {
        if (documento.tipo !== 'informeLiq') continue;
        const estado = base.porId('informesLiq').get(documento.id)?.['estado'] as InformeLiqNuevo['estado'] | undefined;
        if (estado !== 'facturado') rev.error(`movimientosFin/${id} (${numero}): ajusta informesLiq/${documento.id}, que ${estado ? `está '${estado}'` : 'no existe'}.`);
      }
    });
  },
}];
