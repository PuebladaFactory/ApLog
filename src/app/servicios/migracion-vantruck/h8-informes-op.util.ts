/* H8 — E, cada operación contra sus dos InformeOp: puro.
 *
 * Los InformeOp anulados quedan fuera: son los de una operación cerrada que se dio de baja. Una operación
 * abierta que apunta a un InformeOp la informa `operaciones.estado`. */

import { LADOS, mismoImporte, totalDe } from './h5-valores.util';
import { informesHuerfanos, problemasDelPar, ReglaDePar } from './h6-verificacion.util';
import { BaseLeida, Control, Revision } from './h8-control.util';
import { informesVigentes, OperacionLeida, operacionesDe } from './h8-lectura.util';

const COLECCIONES = ['operaciones', 'informesOp'] as const;

const noAbiertas = (base: BaseLeida) => operacionesDe(base).filter(d => (d.data['estado'] as OperacionLeida['estado']).ciclo !== 'abierta');

function revisarReglas(base: BaseLeida, rev: Revision, reglas: readonly ReglaDePar[]): void {
  rev.porCada<OperacionLeida>('operaciones', noAbiertas(base), (id, op) => {
    for (const p of problemasDelPar(id, op, informesVigentes(base))) if (reglas.includes(p.regla)) rev.error(p.texto);
  });
}

export const CONTROLES_INFORMES_OP: readonly Control[] = [{
  id: 'informesOp.pares', grupo: 'Operación e InformeOp', titulo: 'Cada operación no abierta tiene sus dos InformeOp, que se apuntan entre sí', verificaciones: ['V1'],
  colecciones: COLECCIONES,
  revisar: (base, rev) => revisarReglas(base, rev, ['puntero', 'contraparte']),
}, {
  id: 'informesOp.estado', grupo: 'Operación e InformeOp', titulo: 'El estado, el bloqueo y la tarifa aplicada coinciden', verificaciones: ['V5'],
  colecciones: COLECCIONES,
  revisar: (base, rev) => revisarReglas(base, rev, ['estado', 'bloqueo', 'tarifa']),
}, {
  // El renglón de diferencia de RD32 está en la liquidación. El InformeOp sale de la operación, así que acá coinciden.
  id: 'informesOp.totales', grupo: 'Operación e InformeOp', titulo: 'El total de cada InformeOp es el aCobrar o el aPagar de su operación', verificaciones: ['V1'],
  colecciones: COLECCIONES,
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', noAbiertas(base), (id, op) => {
      // Sin valores la informa `operaciones.valores`; sin InformeOp, `informesOp.pares`.
      if (!op.valoresNuevos) return;
      for (const lado of LADOS) {
        const idInf = lado === 'cliente' ? op.informeOpCliente : op.informeOpChofer;
        const inf = informesVigentes(base).get(idInf);
        if (inf && !mismoImporte(totalDe(op.valoresNuevos, lado), inf.valores.total)) {
          rev.error(`informesOp/${idInf}: su total (${String(inf.valores.total)}) no es el ${lado === 'cliente' ? 'aCobrar' : 'aPagar'} de operaciones/${id} (${String(totalDe(op.valoresNuevos, lado))}).`);
        }
      }
    });
  },
}, {
  id: 'informesOp.huerfanos', grupo: 'Operación e InformeOp', titulo: 'Ningún InformeOp vigente quedó sin operación', verificaciones: ['V1'],
  colecciones: COLECCIONES,
  revisar(base, rev) {
    const vigentes = informesVigentes(base);
    rev.revisados += vigentes.size;
    const operaciones = noAbiertas(base).map(d => ({ id: d.id, data: d.data as unknown as OperacionLeida }));
    for (const id of informesHuerfanos(operaciones, vigentes)) rev.error(`informesOp/${id}: ninguna operación apunta a él.`);
  },
}];
