/* H8 — I, los resúmenes y las comisiones de venta: puro. */

import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { ConId } from 'src/app/interfaces/conId';
import { LiquidacionVenta } from 'src/app/interfaces/liquidacion-venta';
import { ResumenOpNuevo } from 'src/app/interfaces/resumen-op-nuevo';
import { compararResumenes, esResumenEnCero, sinAbiertas } from 'src/app/servicios/desarrollo/recalculo-resumenes.util';
import { ResumenOpFactoryService } from 'src/app/servicios/reportes/resumenes-op/resumen-op-factory.service';
import { importesIguales } from 'src/app/shared/utils/finanzas.util';
import { problemasDelRecalculo } from './h10-verificacion.util';
import { Control } from './h8-control.util';
import { operacionesDe } from './h8-lectura.util';
import { operacionesConId } from './h8-operaciones.util';

const RESUMENES = ResumenOpFactoryService.COLECCION;

export const CONTROLES_REPORTES: readonly Control[] = [{
  id: 'reportes.recalculo', grupo: 'Reportes', titulo: 'Recalcular los resúmenes no cambiaría ninguno', verificaciones: ['V6'],
  colecciones: ['operaciones', RESUMENES],
  revisar(base, rev) {
    const { resumenes, errores } = new ResumenOpFactoryService().agregados(sinAbiertas(operacionesConId(base)), 0);
    for (const e of errores) rev.error(`operaciones/${e.idOperacion}: no se puede sumar a los resúmenes (${e.mensaje}).`);
    const guardados = base.docs(RESUMENES).map(d => ({ ...d.data, id: d.id }) as unknown as ConId<ResumenOpNuevo>);
    const porId = new Map(guardados.map(g => [g.id, g]));
    const { diferencias } = compararResumenes(resumenes, guardados);
    rev.revisados += new Set([...resumenes.keys(), ...porId.keys()]).size;
    for (const { id, estado, campos } of diferencias) {
      const guardado = porId.get(id);
      if (estado === 'nuevo') rev.error(`${RESUMENES}/${id}: no existe, y hay operaciones que le suman.`);
      else if (estado === 'distinto') rev.error(`${RESUMENES}/${id}: da distinto al recalcularlo (${campos.join('; ')}).`);
      // La baja de una cerrada resta lo suyo y deja el resumen en cero: no lo borra.
      else if (guardado && !esResumenEnCero(guardado)) rev.error(`${RESUMENES}/${id}: tiene importes, y ninguna operación le suma.`);
    }
  },
}];

export const CONTROLES_COMISIONES: readonly Control[] = [{
  id: 'comisiones.recalculo', grupo: 'Comisiones de venta', titulo: 'El Recálculo de comisiones no agregaría ni anularía ninguna', verificaciones: ['V6'],
  colecciones: ['operaciones', 'comisionesVenta', 'clientes'],
  revisar(base, rev) {
    const [operaciones, comisionesVenta] = [[...operacionesDe(base)], [...base.docs('comisionesVenta')]];
    rev.revisados += operaciones.length + comisionesVenta.length;
    const propios = new Set(problemasDelRecalculo({ operaciones, comisionesVenta, clientes: [] }));
    for (const p of propios) rev.error(p);
    // Con las asignaciones de hoy, el Recálculo completa las operaciones que no tienen `cliente.comisiones`. H10
    // no deja ninguna en esa situación; asignarle un vendedor en la app a un cliente que no tenía, sí.
    for (const p of problemasDelRecalculo({ operaciones, comisionesVenta, clientes: [...base.docs('clientes')] })) if (!propios.has(p)) rev.aviso(p);
  },
}, {
  // No es `revisarSaldos` de H10, que supone una sola liquidación por comisión y ninguna anulada: una anulada
  // conserva sus líneas y devuelve su importe, y un ajuste liquida la misma comisión por segunda vez.
  id: 'comisiones.saldos', grupo: 'Comisiones de venta', titulo: 'El saldo de cada comisión y las líneas que la liquidan coinciden', verificaciones: ['V6'],
  colecciones: ['comisionesVenta', 'liquidacionesVenta'],
  revisar(base, rev) {
    const comisiones = base.porId('comisionesVenta');
    const porComision = new Map<string, { ids: Set<string>; importe: number }>();
    rev.porCada<LiquidacionVenta>('liquidacionesVenta', base.docs('liquidacionesVenta'), (id, liq) => {
      const suma = liq.lineas.reduce((acc, l) => acc + l.importe, 0);
      // Un centavo por línea: las que migró H10 llevan el total registrado, que se sumaba sin redondear cada una.
      if (!(Math.abs(liq.total - suma) <= 0.01 * liq.lineas.length + 1e-6)) rev.error(`liquidacionesVenta/${id}: su total es ${String(liq.total)} y sus líneas suman ${suma}.`);
      if (liq.estado === 'anulada') return;
      for (const { idComision, importe } of liq.lineas) {
        if (!comisiones.has(idComision)) rev.error(`liquidacionesVenta/${id}: lleva la comisión ${idComision}, que no existe.`);
        const suyas = porComision.get(idComision) ?? { ids: new Set<string>(), importe: 0 };
        porComision.set(idComision, { ids: suyas.ids.add(id), importe: suyas.importe + importe });
      }
    });
    rev.porCada<ComisionVenta>('comisionesVenta', base.docs('comisionesVenta'), (id, c) => {
      const mal = (que: string) => rev.error(`comisionesVenta/${id}: ${que}.`);
      if (!importesIguales(c.saldo, c.monto - c.montoLiquidado)) mal(`su saldo es ${String(c.saldo)} y monto − montoLiquidado da ${c.monto - c.montoLiquidado}`);
      const { ids, importe } = porComision.get(id) ?? { ids: new Set<string>(), importe: 0 };
      if (!importesIguales(c.montoLiquidado, importe)) mal(`su montoLiquidado es ${String(c.montoLiquidado)} y las líneas que la liquidan suman ${importe}`);
      const dice = new Set(c.idsLiquidacion ?? []);
      if (dice.size !== ids.size || [...dice].some(i => !ids.has(i))) {
        mal(`dice estar en ${[...dice].join(', ') || 'ninguna liquidación'} y la llevan ${[...ids].join(', ') || 'ninguna'}`);
      }
    });
  },
}];
