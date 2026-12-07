import { Cliente } from 'src/app/interfaces/cliente';
import { ConIdType } from 'src/app/interfaces/conId';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { casosPerfilesFacturacion } from 'src/app/shared/utils/perfil-facturacion.casos.spec-helper';
import { PerfilFacturacionForm } from 'src/app/shared/utils/perfil-facturacion.util';
import { ClienteFactoryService, ClienteFormData } from './cliente-factory.service';

describe('ClienteFactoryService', () => {

  const factory = new ClienteFactoryService();

  const datos = (perfilesFacturacion: PerfilFacturacionForm[]): ClienteFormData => ({
    razonSocial: 'Logística Norte S.A.', cuit: '30-71234567-1', condFiscal: 'Responsable Inscripto - Factura A',
    provinciaFiscal: 'Buenos Aires', municipioFiscal: 'La Plata', localidadFiscal: 'La Plata', domicilioFiscal: 'Calle 1',
    provinciaOperativa: 'Buenos Aires', municipioOperativa: 'La Plata', localidadOperativa: 'La Plata',
    domicilioOperativa: 'Calle 2', tarifasHabilitadas: [{ nivel: 'general' }], contactos: [], perfilesFacturacion,
  });

  const original = (perfiles: PerfilFacturacion[] | undefined): ConIdType<Cliente> => ({
    ...factory.crearCliente(datos([])),
    idCliente: 'c1', id: 'c1', type: 'added',
    perfilesFacturacion: perfiles,
  });

  casosPerfilesFacturacion({
    crear: p => factory.crearCliente(datos(p)),
    editar: (guardados, p) => factory.editarCliente(original(guardados), datos(p)),
  });
});
