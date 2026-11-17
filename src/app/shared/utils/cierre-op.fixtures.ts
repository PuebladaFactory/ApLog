import { Operacion } from 'src/app/interfaces/operacion';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';

/** Datos de prueba de las reglas del cierre, compartidos por los specs de
 *  cierre-op.util, OperacionService (validarCierre) y CierreLoteService.
 *  Sólo para tests: no lo importa código de la app. */

export const REF = {
  idTarifa: 't1', nivel: 'general' as const, nombreTarifa: 'General',
  seccion: 1, nombreSeccion: 'Única', categoria: 1, nombreCategoria: 'Chico',
};

/** Operación abierta de prueba, no eventual, con tarifa General. */
export function op(cambios: Partial<Operacion> = {}): Operacion {
  return {
    idOperacion: 'op1',
    numeroOperacion: 101,
    fecha: '2026-11-10',
    km: 0,
    documentacion: [],
    hojaRuta: '',
    observaciones: '',
    cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [] },
    chofer: { id: 'ch1', nombre: 'Juan', apellido: 'Pérez', cuit: 2 },
    vehiculo: { id: 'v1', dominio: 'AB123CD', categoria: { catOrden: 1, nombre: 'Chico' } },
    proveedor: null,
    acompaniante: false,
    acompanianteCant: 0,
    informeOpCliente: '',
    informeOpChofer: '',
    datosTarifaEventual: null,
    tarifaAplicadaCliente: REF,
    tarifaAplicadaChofer: REF,
    valoresNuevos: null,
    multiplicadorCliente: 1,
    multiplicadorChofer: 1,
    adExtra: null,
    estado: {
      ciclo: 'abierta',
      liquidacion: { cliente: false, chofer: false },
      proforma: { cliente: false, chofer: false },
    },
    ...cambios,
  };
}

/** Motor real (ValoresTarifaService) con el tarifario y los choferes en
 *  memoria simulados: una General con adicional por km y acompañante. */
export function motor(aCobrar = 1000.1): ValoresTarifaService {
  const tarifa = {
    idTarifa: 't1', nivel: 'general', nombre: 'General', modoTarifacion: 'distancia',
    kmDistancia: { primerSector: 50, sectoresSiguientes: 10 },
    acompanianteACobrar: 100, acompanianteAPagar: 80,
    secciones: [{
      orden: 1, nombre: 'Única',
      categorias: [{
        orden: 1, nombre: 'Chico', aCobrar, aPagar: 800.3,
        adicionalKmACobrar: { primerSector: 50, sectoresSiguientes: 20.7 },
        adicionalKmAPagar: { primerSector: 40, sectoresSiguientes: 15.3 },
      }],
    }],
  };
  const tarifario = {
    getTarifaPorId: (id: string) => (id === 't1' ? tarifa : undefined),
    getTarifaEspecialPorId: () => undefined,
    getTarifaGeneralVigente: () => tarifa,
  } as unknown as TarifarioService;
  const choferes = {
    getChoferPorId: () => ({ contratacion: { tipo: 'directo' } }),
  } as unknown as ChoferService;
  return new ValoresTarifaService(tarifario, choferes);
}
