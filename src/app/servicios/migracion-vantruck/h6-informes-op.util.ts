/* Herramientas de la migración a Vantruck — H6, el par de InformeOp de cada operación (4.9): puro.
 *
 * Reconstruir no es recalcular: los valores salen de la operación migrada, por las mismas funciones
 * que usa el cierre de la app. La única cuenta es tarifa base × multiplicador. */

import { ConId } from 'src/app/interfaces/conId';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { Operacion } from 'src/app/interfaces/operacion';
import { InformeOpFactoryService } from 'src/app/servicios/informes-op/informe-op-factory.service';
import { ValoresOpChoferService } from 'src/app/servicios/valores-op/valores-op-chofer/valores-op-chofer.service';
import { ValoresOpClienteService } from 'src/app/servicios/valores-op/valores-op-cliente/valores-op-cliente.service';
import { OperacionMigrada } from './h5-tableros.util';
import { Lado } from './h5-valores.util';
import { idInformeOp } from './ids-derivados.util';

export type ParInformesOp = Record<Lado, ConId<InformeOpNuevo>>;

const factory = new InformeOpFactoryService();
const valoresCliente = new ValoresOpClienteService();
const valoresChofer = new ValoresOpChoferService();

/** El par como lo deja `InformeOpService.crearPar`, con ids derivados y la tarifa base manual. Los
 *  dos en 'activo': la liquidación los ocupa después. */
export function armarPar({ id, data }: OperacionMigrada): ParInformesOp {
  const op: ConId<Operacion> = { ...data, id, idOperacion: id };
  const tipoOtro = op.proveedor ? 'proveedor' : 'chofer';
  const delCliente = { ...valoresCliente.calcularValoresCliente(op), tarifaBaseManual: op.tarifaBaseManualCliente ?? null };
  const delOtro = { ...valoresChofer.calcularValoresChofer(op), tarifaBaseManual: op.tarifaBaseManualChofer ?? null };
  const [idCliente, idOtro] = [idInformeOp(id, 'cliente'), idInformeOp(id, 'chofer')];

  const cliente = factory.crear(idCliente, op, 'cliente', delCliente, {
    idInfOp: idOtro, monto: delOtro.total, entidad: factory.resolverEntidad(op, tipoOtro),
  });
  const chofer = factory.crear(idOtro, op, tipoOtro, delOtro, {
    idInfOp: idCliente, monto: delCliente.total, entidad: op.cliente,
  });
  return { cliente: { ...cliente, id: idCliente }, chofer: { ...chofer, id: idOtro } };
}

/** Lo que se guarda: sin el id, que es el del documento. */
export function informeOpAGuardar({ id, idInfOp, ...body }: ConId<InformeOpNuevo>): Omit<InformeOpNuevo, 'idInfOp'> {
  return body;
}
