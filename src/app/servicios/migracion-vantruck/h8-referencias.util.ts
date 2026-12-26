/* H8 — C, todo id guardado lleva a un documento que existe: puro.
 *
 * Una entidad dada de baja que un histórico sigue nombrando es un aviso, no un error (`Revision.referencia`). */

import { Asignacion } from 'src/app/interfaces/asignacion';
import { Chofer } from 'src/app/interfaces/chofer';
import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { Legajo } from 'src/app/interfaces/legajo';
import { LiquidacionVenta } from 'src/app/interfaces/liquidacion-venta';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { Vehiculo } from 'src/app/interfaces/chofer';
import { AsignacionVenta } from 'src/app/interfaces/vendedor-nuevo';
import { BaseLeida, Control, PARA_UBICAR } from './h8-control.util';
import { operacionesDe, OperacionLeida } from './h8-lectura.util';
import { celdaDe, celdasDeTarifas } from './h5-verificacion.util';

const COLECCION_DE = { cliente: 'clientes', chofer: 'choferes', proveedor: 'proveedores' } as const;
const FLOTA = ['clientes', 'choferes', 'proveedores', 'vehiculos'] as const;

/** Las celdas de la colección donde el motor va a buscar esa referencia. */
function existeCelda(base: BaseLeida, ref: RefTarifaAplicada): boolean {
  const coleccion = ref.nivel === 'especial' ? 'tarifasEspeciales' : 'tarifas';
  return base.una(`celdas/${coleccion}`, () => celdasDeTarifas(base.docs(coleccion))).has(celdaDe(ref));
}

export const CONTROLES_REFERENCIAS: readonly Control[] = [{
  id: 'referencias.operaciones', grupo: 'Referencias', titulo: 'Operaciones: cliente, chofer, vehículo, proveedor, tarifas y vendedores', verificaciones: ['V1', 'V3'],
  colecciones: ['operaciones', ...FLOTA, 'tarifas', 'tarifasEspeciales', 'vendedores', ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      const donde = `operaciones/${id}`;
      rev.referencia(base, donde, 'su cliente', 'clientes', op.cliente.id);
      rev.referencia(base, donde, 'su chofer', 'choferes', op.chofer.id);
      rev.referencia(base, donde, 'su vehículo', 'vehiculos', op.vehiculo.id);
      if (op.proveedor) rev.referencia(base, donde, 'su proveedor', 'proveedores', op.proveedor.id);
      for (const campo of ['tarifaAplicadaCliente', 'tarifaAplicadaChofer'] as const) {
        const ref = op[campo];
        if (ref && !existeCelda(base, ref)) rev.error(`${donde}: ${campo} apunta a una versión, sección o categoría que no existe (${celdaDe(ref)}).`);
      }
      for (const c of op.cliente.comisiones ?? []) rev.referencia(base, donde, 'un vendedor de cliente.comisiones', 'vendedores', c.idVendedor);
    });
  },
}, {
  id: 'referencias.informesOp', grupo: 'Referencias', titulo: 'InformeOp: operación, entidad, chofer, vehículo y contraparte', verificaciones: ['V1'],
  colecciones: ['informesOp', 'operaciones', ...FLOTA, ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<InformeOpNuevo>('informesOp', base.docs('informesOp'), (id, inf) => {
      const donde = `informesOp/${id}`;
      rev.referencia(base, donde, 'su operación', 'operaciones', inf.idOperacion);
      rev.referencia(base, donde, `su ${inf.tipo}`, COLECCION_DE[inf.tipo], inf.entidad.id);
      rev.referencia(base, donde, 'su chofer', 'choferes', inf.datosOperacion.chofer.id);
      rev.referencia(base, donde, 'su vehículo', 'vehiculos', inf.datosOperacion.vehiculo.id);
      rev.referencia(base, donde, 'su contraparte', 'informesOp', inf.contraParte.idInfOp);
    });
  },
}, {
  id: 'referencias.informesLiq', grupo: 'Referencias', titulo: 'Liquidaciones: su entidad', verificaciones: ['V1'],
  colecciones: ['informesLiq', 'clientes', 'choferes', 'proveedores', ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<InformeLiqNuevo>('informesLiq', base.docs('informesLiq'), (id, liq) =>
      rev.referencia(base, `informesLiq/${id}`, `su ${liq.tipo}`, COLECCION_DE[liq.tipo], liq.entidad.id));
  },
}, {
  id: 'referencias.flota', grupo: 'Referencias', titulo: 'Vehículos con su dueño, choferes con su proveedor y legajos con su chofer y sus categorías', verificaciones: ['V1'],
  colecciones: ['vehiculos', 'choferes', 'proveedores', 'legajos', 'categoriasDocumentacion', ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<Vehiculo>('vehiculos', base.docs('vehiculos'), (id, { asignadoA }) => {
      if (asignadoA.tipo === 'chofer') rev.referencia(base, `vehiculos/${id}`, 'su dueño', 'choferes', asignadoA.idChofer);
      else rev.referencia(base, `vehiculos/${id}`, 'su dueño', 'proveedores', asignadoA.idProveedor);
    });
    rev.porCada<Chofer>('choferes', base.docs('choferes'), (id, { contratacion }) => {
      if (contratacion.tipo === 'proveedor') rev.referencia(base, `choferes/${id}`, 'su proveedor', 'proveedores', contratacion.idProveedor);
    });
    rev.porCada<Legajo>('legajos', base.docs('legajos'), (id, legajo) => {
      rev.referencia(base, `legajos/${id}`, 'su chofer', 'choferes', legajo.idChofer);
      for (const d of legajo.documentacion) rev.referencia(base, `legajos/${id}`, `la categoría de "${d.titulo}"`, 'categoriasDocumentacion', d.idCategoria);
    });
  },
}, {
  id: 'referencias.tarifas', grupo: 'Referencias', titulo: 'Tarifas: su dueño y su versión anterior', verificaciones: ['V1'],
  colecciones: ['tarifas', 'tarifasEspeciales', 'clientes', 'choferes', 'proveedores', ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<Tarifa>('tarifas', base.docs('tarifas'), (id, t) => {
      if (t.nivel === 'personalizada') rev.referencia(base, `tarifas/${id}`, 'su cliente', 'clientes', t.idEntidadDueño);
      if (t.versionAnteriorId) rev.referencia(base, `tarifas/${id}`, 'su versión anterior', 'tarifas', t.versionAnteriorId);
    });
    rev.porCada<TarifaEspecial>('tarifasEspeciales', base.docs('tarifasEspeciales'), (id, t) => {
      const donde = `tarifasEspeciales/${id}`;
      rev.referencia(base, donde, `su ${t.entidadTipo}`, COLECCION_DE[t.entidadTipo], t.idEntidadDueño);
      if (t.alcance?.tipo === 'entidadCliente') rev.referencia(base, donde, 'el cliente de su alcance', 'clientes', t.alcance.idCliente);
      if (t.versionAnteriorId) rev.referencia(base, donde, 'su versión anterior', 'tarifasEspeciales', t.versionAnteriorId);
    });
  },
}, {
  id: 'referencias.ventas', grupo: 'Referencias', titulo: 'Asignaciones, comisiones y liquidaciones de venta: vendedor, cliente y operación', verificaciones: ['V1'],
  colecciones: ['clientes', 'comisionesVenta', 'liquidacionesVenta', 'vendedores', 'operaciones', ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<{ comisionesVenta?: AsignacionVenta[] }>('clientes', base.docs('clientes'), (id, { comisionesVenta }) => {
      for (const a of comisionesVenta ?? []) rev.referencia(base, `clientes/${id}`, 'un vendedor de comisionesVenta', 'vendedores', a.idVendedor);
    });
    rev.porCada<ComisionVenta>('comisionesVenta', base.docs('comisionesVenta'), (id, c) => {
      const donde = `comisionesVenta/${id}`;
      rev.referencia(base, donde, 'su vendedor', 'vendedores', c.idVendedor);
      rev.referencia(base, donde, 'su cliente', 'clientes', c.idCliente);
      rev.referencia(base, donde, 'su operación', 'operaciones', c.idOperacion);
    });
    rev.porCada<LiquidacionVenta>('liquidacionesVenta', base.docs('liquidacionesVenta'), (id, liq) => {
      const donde = `liquidacionesVenta/${id}`;
      rev.referencia(base, donde, 'su vendedor', 'vendedores', liq.idVendedor);
      for (const linea of liq.lineas) {
        rev.referencia(base, donde, 'el cliente de una línea', 'clientes', linea.idCliente);
        rev.referencia(base, donde, 'la operación de una línea', 'operaciones', linea.idOperacion);
      }
    });
  },
}, {
  id: 'referencias.tableros', grupo: 'Referencias', titulo: 'Tableros: cliente, chofer, proveedor y vehículo de cada item', verificaciones: ['V1'],
  colecciones: ['asignaciones', ...FLOTA, ...PARA_UBICAR],
  revisar(base, rev) {
    rev.porCada<Asignacion>('asignaciones', base.docs('asignaciones'), (fecha, { items }) => {
      for (const { idItem, idCliente, sujeto } of items) {
        const donde = `asignaciones/${fecha}, item ${idItem}`;
        rev.referencia(base, donde, 'su cliente', 'clientes', idCliente);
        if (sujeto.tipo === 'proveedor') rev.referencia(base, donde, 'su proveedor', 'proveedores', sujeto.idProveedor);
        // El chofer de un proveedor y el vehículo pueden quedar sin elegir en un borrador.
        if (sujeto.tipo === 'directo' || sujeto.idChofer !== null) rev.referencia(base, donde, 'su chofer', 'choferes', sujeto.idChofer);
        if (sujeto.idVehiculo !== null) rev.referencia(base, donde, 'su vehículo', 'vehiculos', sujeto.idVehiculo);
      }
    });
  },
}];
