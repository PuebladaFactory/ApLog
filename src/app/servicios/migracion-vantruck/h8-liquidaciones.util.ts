/* H8 — F, las liquidaciones: puro.
 *
 * Una revertida queda con los valores que tenía, y sus InformeOp ya están libres o en otra liquidación: ni
 * la composición ni las sumas valen para ella. La que revierte la app conserva los ids en `informesOp`; la
 * que migró H6 no los tiene. Las dos formas son válidas.
 *
 * Los controles de H6b (las facturas vinculadas) van acá, cuando exista. */

import { InformeLiqNuevo, InformeLiqSnapshot, ValoresLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { totalFacturado } from 'src/app/shared/utils/factura-electronica.util';
import { estadoFinancieroDe, importesIguales, saldoDe } from 'src/app/shared/utils/finanzas.util';
import { mismoImporte } from './h5-valores.util';
import { fallasDeCierre } from './h6-plata.util';
import { problemaDeComposicion } from './h6-verificacion.util';
import { BaseLeida, Control } from './h8-control.util';
import { InformeOpLeido } from './h8-lectura.util';

type LiqLeida = Omit<InformeLiqNuevo, 'idInfLiq'>;

const vigentes = (base: BaseLeida) => base.docs('informesLiq').filter(d => d.data['estado'] !== 'revertido');

/** Los InformeOp de una liquidación. null si le falta alguno: eso lo informa la composición. */
function informesDe(base: BaseLeida, liq: LiqLeida): InformeOpLeido[] | null {
  const informes = base.porId('informesOp');
  const suyos = liq.informesOp.map(id => informes.get(id) as unknown as InformeOpLeido | undefined);
  return suyos.every((i): i is InformeOpLeido => i !== undefined) ? suyos : null;
}

/** Cada total de la liquidación y lo que suma de sus InformeOp. */
const SUMAS: readonly [keyof ValoresLiq, (i: InformeOpLeido) => number | undefined][] = [
  ['totalTarifaBase', i => i.valores.tarifaBase], ['totalAcompaniante', i => i.valores.acompaniante],
  ['totalKmMonto', i => i.valores.kmMonto], ['totalAdExtra', i => i.valores.adExtra],
];

export const CONTROLES_LIQUIDACIONES: readonly Control[] = [{
  id: 'liquidaciones.composicion', grupo: 'Liquidaciones', titulo: 'Cada InformeOp liquidado o en proforma está en una sola liquidación, la suya', verificaciones: ['V1'],
  colecciones: ['informesLiq', 'informesOp'],
  revisar(base, rev) {
    const suyas = new Map<string, string[]>();
    rev.porCada<LiqLeida>('informesLiq', vigentes(base), (id, liq) => {
      for (const inf of liq.informesOp) {
        suyas.set(inf, [...(suyas.get(inf) ?? []), id]);
        if (!base.porId('informesOp').has(inf)) rev.error(`informesLiq/${id}: lleva el InformeOp ${inf}, que no existe.`);
      }
      if (liq.cantidadOperaciones !== liq.informesOp.length) rev.error(`informesLiq/${id}: dice tener ${liq.cantidadOperaciones} operaciones y lleva ${liq.informesOp.length} InformeOp.`);
    });
    rev.porCada<InformeOpLeido>('informesOp', base.docs('informesOp'), (id, inf) => {
      const problema = problemaDeComposicion(id, inf, suyas.get(id) ?? []);
      if (problema) rev.error(problema);
    });
  },
}, {
  id: 'liquidaciones.valores', grupo: 'Liquidaciones', titulo: 'Los totales son la suma de sus InformeOp y de sus descuentos', verificaciones: ['V1'],
  colecciones: ['informesLiq', 'informesOp'],
  revisar(base, rev) {
    rev.porCada<LiqLeida>('informesLiq', vigentes(base), (id, liq) => {
      for (const falla of fallasDeCierre(liq)) rev.error(`informesLiq/${id}: ${falla}.`);
      const informes = informesDe(base, liq);
      if (!informes) return;
      for (const [campo, importe] of SUMAS) {
        const suma = informes.reduce((acc, i) => acc + (importe(i) ?? 0), 0);
        if (!mismoImporte(liq.valores[campo], suma)) rev.error(`informesLiq/${id}: su ${campo} es ${String(liq.valores[campo])} y sus InformeOp suman ${suma}.`);
      }
    });
  },
}, {
  id: 'liquidaciones.contraparte', grupo: 'Liquidaciones', titulo: 'El total de la contraparte es la suma de los montos de sus InformeOp', verificaciones: ['V1'],
  colecciones: ['informesLiq', 'informesOp'],
  revisar(base, rev) {
    rev.porCada<LiqLeida>('informesLiq', vigentes(base), (id, liq) => {
      const suma = informesDe(base, liq)?.reduce((acc, i) => acc + i.contraParte.monto, 0);
      if (suma !== undefined && !mismoImporte(liq.valores.totalContraParte, suma)) {
        rev.error(`informesLiq/${id}: su totalContraParte es ${String(liq.valores.totalContraParte)} y sus InformeOp suman ${suma}.`);
      }
    });
  },
}, {
  id: 'liquidaciones.financiero', grupo: 'Liquidaciones', titulo: 'El total financiero, el saldo y el estado financiero son los que corresponden', verificaciones: ['V7'],
  colecciones: ['informesLiq'],
  revisar(base, rev) {
    rev.porCada<LiqLeida>('informesLiq', base.docs('informesLiq'), (id, liq) => {
      const mal = (que: string) => rev.error(`informesLiq/${id}: ${que}.`);
      const vf = liq.valoresFinancieros;
      // Al vincular, el total pasa a ser el de la factura: la base más los impuestos (InformeLiqService.vincular).
      if (liq.estado === 'facturado' && !liq.factura) mal('está facturada y no tiene factura');
      else {
        const total = liq.estado === 'facturado' && liq.factura ? totalFacturado(liq.factura.fiscal) : liq.valores.total;
        if (!mismoImporte(vf.total, total)) mal(`su total financiero es ${String(vf.total)} y le corresponde ${String(total)}`);
      }
      if (!importesIguales(vf.saldo, saldoDe(vf))) mal(`su saldo es ${String(vf.saldo)} y total − cobrado − ajustado da ${String(saldoDe(vf))}`);
      // En un borrador es siempre 'pendiente': se deriva desde la emisión.
      const estado = liq.estado === 'borrador' ? 'pendiente' : estadoFinancieroDe(vf, liq.estadoFinanciero);
      if (liq.estadoFinanciero !== estado) mal(`su estadoFinanciero es '${String(liq.estadoFinanciero)}' y le corresponde '${estado}'`);
    });
  },
}, {
  id: 'liquidaciones.revertidas', grupo: 'Liquidaciones', titulo: 'Las revertidas tienen su reversión y su snapshot, y las demás no', verificaciones: ['V1'],
  colecciones: ['informesLiq', 'informesLiqSnapshots'],
  revisar(base, rev) {
    const snapshots = base.porId('informesLiqSnapshots');
    rev.porCada<LiqLeida>('informesLiq', base.docs('informesLiq'), (id, liq) => {
      const mal = (que: string) => rev.error(`informesLiq/${id}: ${que}.`);
      const snapshot = snapshots.get(id) as unknown as InformeLiqSnapshot | undefined;
      if (liq.estado !== 'revertido') {
        if (snapshot) mal('no está revertida y tiene snapshot');
        if (liq.reversion) mal('no está revertida y tiene reversión');
        return;
      }
      if (!liq.reversion) mal('está revertida y no tiene su reversión');
      if (!snapshot) mal('está revertida y no tiene su snapshot');
      else if (snapshot.informesOp.length !== liq.cantidadOperaciones || snapshot.fecha !== liq.reversion?.fecha) mal('su snapshot no tiene sus operaciones o su fecha');
    });
    const liquidaciones = base.porId('informesLiq');
    for (const id of snapshots.keys()) if (!liquidaciones.has(id)) rev.error(`informesLiqSnapshots/${id}: no tiene su liquidación.`);
  },
}, {
  id: 'liquidaciones.numero', grupo: 'Liquidaciones', titulo: 'Las emitidas y facturadas tienen número y fecha de emisión; los borradores, no', verificaciones: ['V1'],
  colecciones: ['informesLiq'],
  revisar(base, rev) {
    rev.porCada<LiqLeida>('informesLiq', base.docs('informesLiq'), (id, liq) => {
      const mal = (que: string) => rev.error(`informesLiq/${id}: ${que}.`);
      if (liq.estado === 'borrador') {
        if (liq.numeroInterno) mal(`es un borrador y tiene el número ${liq.numeroInterno}`);
      } else {
        if (!liq.numeroInterno) mal(`está '${liq.estado}' y no tiene número`);
        if (!liq.fechaEmision) mal(`está '${liq.estado}' y no tiene fecha de emisión`);
      }
    });
  },
}, {
  // Los de la app vieja quedaron como estaban (A15). El 0000 es el de las emitidas sin número (RD33).
  id: 'liquidaciones.numerosRepetidos', grupo: 'Liquidaciones', titulo: 'Números de liquidación repetidos', verificaciones: ['V1'],
  colecciones: ['informesLiq'],
  revisar(base, rev) {
    const porNumero = new Map<string, string[]>();
    rev.porCada<LiqLeida>('informesLiq', base.docs('informesLiq'), (id, { numeroInterno, estado }) => {
      if (numeroInterno && !/-0+$/.test(numeroInterno)) porNumero.set(numeroInterno, [...(porNumero.get(numeroInterno) ?? []), `${id} (${estado})`]);
    });
    for (const [numero, suyas] of porNumero) if (suyas.length > 1) rev.aviso(`${numero}: lo llevan ${suyas.length} liquidaciones, ${suyas.join(' y ')}.`);
  },
}];
