/* H8 — D, las operaciones: puro. */

import { Asignacion } from 'src/app/interfaces/asignacion';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { RegistroOpEventual } from 'src/app/interfaces/registro-op-eventual';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { camposNumericosInvalidos, rechazoRecalculo } from 'src/app/shared/utils/cierre-op.util';
import { vigentesEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
import { ContratacionActual, estaProtegida, PreciosTarifa, tieneBaseManual } from './h5-proteccion.util';
import { cierraEnElModeloNuevo, LADOS } from './h5-valores.util';
import { BaseLeida, Control } from './h8-control.util';
import { OperacionLeida, operacionesDe } from './h8-lectura.util';

const esEventual = (op: OperacionLeida): boolean => op.datosTarifaEventual != null;
const refDe = (op: OperacionLeida, lado: 'cliente' | 'chofer') => (lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer);

/** El motor de la app sobre las tarifas y los choferes leídos. `calcularCierre` sólo usa estas consultas. */
function motorSobre(base: BaseLeida): ValoresTarifaService {
  const tarifas = base.porId('tarifas');
  const especiales = base.porId('tarifasEspeciales');
  const choferes = base.porId('choferes');
  const generales = base.docs('tarifas').filter(d => d.data['nivel'] === 'general')
    .map(d => ({ ...d.data, idTarifa: d.id }) as unknown as Tarifa);
  const tarifario: Pick<TarifarioService, 'getTarifaPorId' | 'getTarifaEspecialPorId' | 'getTarifaGeneralVigente'> = {
    getTarifaPorId: id => conId(tarifas, id),
    getTarifaEspecialPorId: id => conId(especiales, id),
    getTarifaGeneralVigente: fecha => vigentesEnFecha(generales, fecha)[0] as ReturnType<TarifarioService['getTarifaGeneralVigente']>,
  };
  const choferServ: Pick<ChoferService, 'getChoferPorId'> = { getChoferPorId: id => conId(choferes, id) };
  return new ValoresTarifaService(tarifario as TarifarioService, choferServ as ChoferService);
}

function conId<T>(docs: ReadonlyMap<string, object>, id: string): T | undefined {
  const data = docs.get(id);
  return data ? { ...data, id, idTarifa: id } as T : undefined;
}

export const CONTROLES_OPERACIONES: readonly Control[] = [{
  id: 'operaciones.forma', grupo: 'Operaciones', titulo: 'Ninguna en la forma vieja', verificaciones: ['V1'],
  colecciones: ['operaciones'],
  revisar(base, rev) {
    const nuevas = new Set(operacionesDe(base).map(d => d.id));
    for (const { id } of base.docs('operaciones')) {
      rev.revisados++;
      if (!nuevas.has(id)) rev.error(`operaciones/${id}: está en la forma vieja; los demás controles no la revisan.`);
    }
  },
}, {
  id: 'operaciones.estado', grupo: 'Operaciones', titulo: 'El estado es coherente', verificaciones: ['V1'],
  colecciones: ['operaciones'],
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      const mal = (que: string) => rev.error(`operaciones/${id}: ${que}.`);
      const { ciclo, liquidacion, proforma } = op.estado;
      if (!['abierta', 'cerrada', 'liquidada'].includes(ciclo)) mal(`su ciclo es '${String(ciclo)}'`);
      const completa = liquidacion.cliente && liquidacion.chofer;
      if ((ciclo === 'liquidada') !== completa) mal(completa ? `tiene los dos lados liquidados y está '${ciclo}'` : "está 'liquidada' y le falta liquidar un lado");
      if (ciclo !== 'abierta') return;
      if (liquidacion.cliente || liquidacion.chofer) mal('está abierta y tiene un lado liquidado');
      if (proforma.cliente || proforma.chofer) mal('está abierta y tiene un lado en proforma');
      if (op.informeOpCliente || op.informeOpChofer) mal('está abierta y apunta a un InformeOp');
      if (op.resumenProcesado) mal('está abierta y tiene resumenProcesado');
    });
  },
}, {
  id: 'operaciones.eventuales', grupo: 'Operaciones', titulo: 'Es eventual si y sólo si no tiene tarifas aplicadas', verificaciones: ['V14'],
  colecciones: ['operaciones'],
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      const faltan = LADOS.filter(lado => !refDe(op, lado));
      if (esEventual(op)) {
        if (faltan.length < 2) rev.error(`operaciones/${id}: es eventual y tiene una tarifa aplicada.`);
      } else if (faltan.length > 0) rev.error(`operaciones/${id}: no es eventual y no tiene tarifa aplicada del lado ${faltan.join(' ni del lado ')}.`);
    });
  },
}, {
  id: 'operaciones.valores', grupo: 'Operaciones', titulo: 'Tarifa base × multiplicador más los adicionales da el total de cada lado', verificaciones: ['V1'],
  colecciones: ['operaciones'],
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      if (!op.valoresNuevos) {
        // Una abierta puede no tener todavía con qué calcularlos: lo informa la validación del lote.
        if (op.estado.ciclo !== 'abierta') rev.error(`operaciones/${id}: no está abierta y no tiene valores.`);
        return;
      }
      for (const lado of LADOS) {
        const multiplicador = lado === 'cliente' ? op.multiplicadorCliente : op.multiplicadorChofer;
        if (!cierraEnElModeloNuevo(op.valoresNuevos, lado, multiplicador)) {
          rev.error(`operaciones/${id}: del lado ${lado}, tarifa base × multiplicador más los adicionales no da su total.`);
        }
      }
    });
  },
}, {
  id: 'operaciones.proteccion', grupo: 'Operaciones', titulo: 'Un recálculo no cambiaría la tarifa base', verificaciones: ['V1'],
  colecciones: ['operaciones', 'tarifas', 'tarifasEspeciales', 'choferes'],
  revisar(base, rev) {
    const precios = new PreciosTarifa([...base.docs('tarifas'), ...base.docs('tarifasEspeciales')]);
    const contratacion = new ContratacionActual(base.docs('choferes'));
    const tarifas = base.porId('tarifas');
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      for (const lado of LADOS) {
        const manual = tieneBaseManual(op, lado);
        // El editor de un InformeOp la deja cargar también en una eventual, donde el motor no la mira.
        if (esEventual(op) && manual) rev.aviso(`operaciones/${id}: es eventual y tiene tarifa base manual del lado ${lado}, que el motor no mira.`);
        const ref = refDe(op, lado);
        // Por km, la base es precio × km, y `PreciosTarifa` sólo conoce el precio. La migración no crea ninguna.
        if (!manual && ref && tarifas.get(ref.idTarifa)?.['modoTarifacion'] === 'km') continue;
        if (estaProtegida(op, lado, precios, contratacion)) continue;
        // El motor mira la contratación de hoy: cambiarla en la ficha del chofer cambia la columna que toma.
        if (lado === 'chofer' && !manual && contratacion.esDeProveedor(op) !== (op.proveedor !== null)) {
          rev.aviso(`operaciones/${id}: su chofer cambió de contratación después del alta, y un recálculo le cambiaría la tarifa base.`);
        } else rev.error(`operaciones/${id}: lado ${lado}: su tarifa base no está protegida, un recálculo la cambiaría.`);
      }
    });
  },
}, {
  id: 'operaciones.tableros', grupo: 'Operaciones', titulo: 'Cada una tiene un solo item activo, en el tablero de su fecha', verificaciones: ['V10'],
  colecciones: ['operaciones', 'asignaciones'],
  revisar(base, rev) {
    const activos = new Map<string, string[]>();
    rev.porCada<Asignacion>('asignaciones', base.docs('asignaciones'), (fecha, { items }) => {
      for (const { idItem, idOperacion, estado } of items) {
        if (!idOperacion || estado.estado !== 'activa') continue;
        activos.set(idOperacion, [...(activos.get(idOperacion) ?? []), fecha]);
        if (!base.porId('operaciones').has(idOperacion)) rev.error(`asignaciones/${fecha}: el item activo ${idItem} es de la operación ${idOperacion}, que no existe.`);
      }
    });
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      const suyos = activos.get(id) ?? [];
      if (suyos.length !== 1 || suyos[0] !== op.fecha) {
        rev.error(`operaciones/${id}: tiene ${suyos.length} item(s) activo(s) en los tableros (${suyos.join(', ')}); va uno, el ${op.fecha}.`);
      }
    });
  },
}, {
  id: 'operaciones.abiertas', grupo: 'Operaciones', titulo: 'Los valores de las abiertas son los de su tarifa', verificaciones: ['V4'],
  colecciones: ['operaciones', 'tarifas', 'tarifasEspeciales', 'choferes'],
  sinElementos: 'puede no haber operaciones abiertas',
  revisar(base, rev) {
    const motor = motorSobre(base);
    const abiertas = operacionesDe(base).filter(d => (d.data['estado'] as OperacionLeida['estado']).ciclo === 'abierta');
    rev.porCada<OperacionLeida>('operaciones', abiertas, (id, data) => {
      const op: Operacion = { ...data, idOperacion: id };
      // Los km o un multiplicador sin cargar son datos que se completan antes de cerrarla.
      if (camposNumericosInvalidos(op).length > 0) return;
      const rechazo = rechazoRecalculo(op, motor.calcularCierre(structuredClone(op)));
      if (rechazo?.motivo === 'valoresDesfasados') rev.error(`operaciones/${id}: ${rechazo.mensaje}`);
      else if (rechazo) rev.aviso(`operaciones/${id}: ${rechazo.mensaje}`);
    });
  },
}, {
  id: 'operaciones.numeracion', grupo: 'Operaciones', titulo: 'Los números de operación no se repiten', verificaciones: ['V1'],
  colecciones: ['operaciones', 'objetosEliminados'],
  revisar(base, rev) {
    const porNumero = new Map<number, string[]>();
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, { numeroOperacion: n }) => {
      if (!Number.isInteger(n) || n < 1) rev.error(`operaciones/${id}: su numeroOperacion no es válido (${String(n)}).`);
      else porNumero.set(n, [...(porNumero.get(n) ?? []), id]);
    });
    for (const [n, ids] of porNumero) if (ids.length > 1) rev.error(`Número ${n} repetido: operaciones/${ids.join(', operaciones/')}.`);
    // El de una dada de baja no es un hueco: vuelve con ella si se la restaura.
    const enPapelera = new Set(base.docs('objetosEliminados').filter(d => d.id.startsWith('operaciones__')).map(d => d.data['numeroOperacion']));
    let anterior = 0;
    for (const n of [...porNumero.keys()].sort((a, b) => a - b)) {
      const faltan: number[] = [];
      for (let k = anterior + 1; k < n; k++) if (!enPapelera.has(k)) faltan.push(k);
      if (faltan.length > 0) rev.aviso(`Faltan ${faltan.length} número(s) de operación: ${faltan.length === 1 ? faltan[0] : `entre ${faltan[0]} y ${faltan[faltan.length - 1]}`}.`);
      anterior = n;
    }
  },
}, {
  id: 'operaciones.registrosEventuales', grupo: 'Operaciones', titulo: 'Cada eventual no abierta tiene su registro, y cada registro su operación', verificaciones: ['V1'],
  colecciones: ['operaciones', 'registrosOpEventuales'],
  revisar(base, rev) {
    const corresponden = new Set(operacionesDe(base).filter(({ data }) => {
      const op = data as unknown as OperacionLeida;
      return esEventual(op) && op.estado.ciclo !== 'abierta';
    }).map(d => d.id));
    const suyos = new Map<string, string[]>();
    rev.porCada<RegistroOpEventual>('registrosOpEventuales', base.docs('registrosOpEventuales'), (id, registro) => {
      // El de una dada de baja queda anulado, y su operación puede estar restaurada o en la papelera.
      if (registro.estado === 'anulado') return;
      suyos.set(registro.idOperacion, [...(suyos.get(registro.idOperacion) ?? []), id]);
      if (!corresponden.has(registro.idOperacion)) rev.error(`registrosOpEventuales/${id}: su operación (${registro.idOperacion}) no existe, está abierta o no es eventual.`);
    });
    for (const id of corresponden) {
      rev.revisados++;
      const cuantos = suyos.get(id)?.length ?? 0;
      if (cuantos !== 1) rev.error(`operaciones/${id}: es eventual y tiene ${cuantos} registro(s) en registrosOpEventuales; va uno.`);
    }
  },
}];

/** Las operaciones como las reciben las funciones de la app: con su id puesto. */
export function operacionesConId(base: BaseLeida): readonly ConId<Operacion>[] {
  return base.una('operacionesConId', () => operacionesDe(base).map(d => ({ ...d.data, id: d.id, idOperacion: d.id }) as unknown as ConId<Operacion>));
}
