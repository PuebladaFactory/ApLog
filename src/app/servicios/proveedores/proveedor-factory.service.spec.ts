import { ConIdType } from 'src/app/interfaces/conId';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { Proveedor } from 'src/app/interfaces/proveedor';
import { casosPerfilesFacturacion } from 'src/app/shared/utils/perfil-facturacion.casos.spec-helper';
import { PerfilFacturacionForm } from 'src/app/shared/utils/perfil-facturacion.util';
import { ProveedorFactoryService, ProveedorFormData } from './proveedor-factory.service';

describe('ProveedorFactoryService', () => {

  const factory = new ProveedorFactoryService();

  const datos = (perfilesFacturacion: PerfilFacturacionForm[]): ProveedorFormData => ({
    razonSocial: 'Fletes del Sur S.R.L.', cuit: '30-71234567-1', condFiscal: 'Responsable Inscripto - Factura A',
    provinciaFiscal: 'Buenos Aires', municipioFiscal: 'La Plata', localidadFiscal: 'La Plata', domicilioFiscal: 'Calle 1',
    provinciaOperativa: 'Buenos Aires', municipioOperativa: 'La Plata', localidadOperativa: 'La Plata',
    domicilioOperativa: 'Calle 2', tarifasHabilitadas: [{ nivel: 'general' }], contactos: [], perfilesFacturacion,
  });

  const original = (perfiles: PerfilFacturacion[] | undefined): ConIdType<Proveedor> => ({
    ...factory.crearProveedor(datos([])),
    idProveedor: 'p1', id: 'p1', type: 'added',
    perfilesFacturacion: perfiles,
  });

  casosPerfilesFacturacion({
    crear: p => factory.crearProveedor(datos(p)),
    editar: (guardados, p) => factory.editarProveedor(original(guardados), datos(p)),
  });
});
