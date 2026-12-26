/* Herramientas de la migración a Vantruck — H5, los tableros (4.8b) y los registros de eventuales
 * (RD19), armados desde las operaciones ya migradas: puro. */

import { Asignacion, AsignacionItem } from 'src/app/interfaces/asignacion';
import { Operacion } from 'src/app/interfaces/operacion';
import { RegistroOpEventual } from 'src/app/interfaces/registro-op-eventual';
import { partesFecha } from 'src/app/shared/utils/fecha.util';
import { idItemTablero, idRegistroEventual } from './ids-derivados.util';

export interface OperacionMigrada {
  id: string;
  data: Omit<Operacion, 'idOperacion'>;
}

export interface TableroMigrado {
  id: string;
  data: Omit<Asignacion, 'idAsignacion'>;
}

export interface RegistroMigrado {
  id: string;
  data: Omit<RegistroOpEventual, 'idTarifa'>;
}

/** Argentina es UTC-3, sin horario de verano. */
const HORA_UTC_DE_MEDIANOCHE = 3;

export function medianocheArgentina(fecha: string): number {
  const { anio, mes, dia } = partesFecha(fecha);
  return Date.UTC(anio, mes - 1, dia, HORA_UTC_DE_MEDIANOCHE);
}

function itemDe({ id, data }: OperacionMigrada): AsignacionItem {
  const { chofer, proveedor, vehiculo } = data;
  return {
    idItem: idItemTablero(id),
    idCliente: data.cliente.id,
    sujeto: proveedor
      ? { tipo: 'proveedor', idProveedor: proveedor.id, idChofer: chofer.id, idVehiculo: vehiculo.id }
      : { tipo: 'directo', idChofer: chofer.id, idVehiculo: vehiculo.id },
    ref: {
      dominio: vehiculo.dominio,
      categoria: { ...vehiculo.categoria },
      asignadoA: proveedor
        ? { tipo: 'proveedor', idProveedor: proveedor.id, razonSocial: proveedor.razonSocial }
        : { tipo: 'chofer', idChofer: chofer.id, nombre: chofer.nombre, apellido: chofer.apellido },
    },
    observacion: data.observaciones,
    hojaDeRuta: data.hojaRuta,
    idOperacion: id,
    estado: { estado: 'activa' },
  };
}

/** `operaciones` en orden de numeroOperacion: los items salen en ese orden. */
export function armarTableros(operaciones: readonly OperacionMigrada[]): TableroMigrado[] {
  const porFecha = new Map<string, AsignacionItem[]>();
  for (const op of operaciones) {
    const items = porFecha.get(op.data.fecha) ?? [];
    items.push(itemDe(op));
    porFecha.set(op.data.fecha, items);
  }
  return [...porFecha].map(([fecha, items]) => ({
    id: fecha, data: { fecha, asignado: true, timestamp: medianocheArgentina(fecha), items },
  }));
}

/** La forma de `ValoresTarifaService.armarRegistroEventual`, con la fecha de la operación (I6). */
export function armarRegistros(operaciones: readonly OperacionMigrada[]): RegistroMigrado[] {
  return operaciones.flatMap(({ id, data }): RegistroMigrado[] => {
    const eventual = data.datosTarifaEventual;
    if (!eventual || data.estado.ciclo === 'abierta') return [];
    return [{
      id: idRegistroEventual(id),
      data: {
        idOperacion: id, fecha: data.fecha,
        idCliente: data.cliente.id, idChofer: data.chofer.id, idProveedor: data.proveedor?.id ?? null,
        cliente: { ...eventual.cliente },
        chofer: data.proveedor ? null : { ...eventual.chofer },
        proveedor: data.proveedor ? { ...eventual.chofer } : null,
        estado: 'activo',
      },
    }];
  });
}
