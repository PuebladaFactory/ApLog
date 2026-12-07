import { Chofer } from 'src/app/interfaces/chofer';
import { ConIdType } from 'src/app/interfaces/conId';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { casosPerfilesFacturacion } from 'src/app/shared/utils/perfil-facturacion.casos.spec-helper';
import { PerfilFacturacionForm } from 'src/app/shared/utils/perfil-facturacion.util';
import { ChoferFactoryService, ChoferFormData } from './chofer-factory.service';

describe('ChoferFactoryService', () => {

  const factory = new ChoferFactoryService();

  const datos = (perfilesFacturacion: PerfilFacturacionForm[]): ChoferFormData => ({
    nombre: 'Juan', apellido: 'Pérez', cuit: '20-12345678-6', fechaNac: '1985-05-10', email: '',
    celularContacto: 2211234567, celularEmergencia: 0, contactoEmergencia: '',
    provincia: 'Buenos Aires', municipio: 'La Plata', localidad: 'La Plata', domicilio: 'Calle 1',
    condFiscal: 'Monotributista - Factura C', contratacion: { tipo: 'directo' },
    tarifasHabilitadas: [{ nivel: 'general' }], perfilesFacturacion,
  });

  const original = (perfiles: PerfilFacturacion[] | undefined): ConIdType<Chofer> => ({
    ...factory.crearChofer(datos([])),
    idChofer: 'ch1', id: 'ch1', type: 'added',
    perfilesFacturacion: perfiles,
  });

  casosPerfilesFacturacion({
    crear: p => factory.crearChofer(datos(p)),
    editar: (guardados, p) => factory.editarChofer(original(guardados), datos(p)),
  });

  it('chofer de proveedor (sin tarifa propia) también lleva sus perfiles', () => {
    const c = factory.crearChofer({
      ...datos([{ cuit: '20-12345678-6', razonSocial: 'Juan Pérez', condicionIva: 'monotributo' }]),
      contratacion: { tipo: 'proveedor', idProveedor: 'p1' }, tarifasHabilitadas: null,
    });
    expect(c.perfilesFacturacion).toEqual([{ cuit: 20123456786, razonSocial: 'Juan Pérez', condicionIva: 'monotributo' }]);
  });
});
