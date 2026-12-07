import { Injectable } from '@angular/core';
import { Cliente, Contacto } from 'src/app/interfaces/cliente';
import { Direccion } from 'src/app/interfaces/chofer';
import { ConIdType } from 'src/app/interfaces/conId';
import { RefTarifaHabilitada, validarTarifasHabilitadas } from 'src/app/interfaces/tarifa-habilitada';
import { PerfilFacturacionForm, perfilesFacturacionDe } from 'src/app/shared/utils/perfil-facturacion.util';

export interface ClienteFormData {
  razonSocial: string;
  cuit: string;
  condFiscal: string;
  provinciaFiscal: string;
  municipioFiscal: string;
  localidadFiscal: string;
  domicilioFiscal: string;
  provinciaOperativa: string;
  municipioOperativa: string;
  localidadOperativa: string;
  domicilioOperativa: string;
  tarifasHabilitadas: RefTarifaHabilitada[];
  contactos: Contacto[];
  perfilesFacturacion: PerfilFacturacionForm[];
}

@Injectable({ providedIn: 'root' })
export class ClienteFactoryService {

  crearCliente(data: ClienteFormData): Cliente {
    const tarifasHabilitadas = data.tarifasHabilitadas;
    validarTarifasHabilitadas(tarifasHabilitadas);
    const perfilesFacturacion = perfilesFacturacionDe(data.perfilesFacturacion);
    return {
      idCliente: '',
      razonSocial: data.razonSocial,
      cuit: Number(data.cuit.replace(/-/g, '')),
      condFiscal: data.condFiscal,
      direccionFiscal: this.buildDireccion(
        data.provinciaFiscal, data.municipioFiscal,
        data.localidadFiscal, data.domicilioFiscal
      ),
      direccionOperativa: this.buildDireccion(
        data.provinciaOperativa, data.municipioOperativa,
        data.localidadOperativa, data.domicilioOperativa
      ),
      contactos: data.contactos,
      tarifasHabilitadas,
      perfilesFacturacion,
      // TODO: asignar vendedores cuando se refactorice ese módulo
      vendedor: [],
      activo: true,
      visible: true,
    };
  }

  editarCliente(original: ConIdType<Cliente>, data: ClienteFormData): Cliente {
    const tarifasHabilitadas = data.tarifasHabilitadas;
    validarTarifasHabilitadas(tarifasHabilitadas);
    const perfilesFacturacion = perfilesFacturacionDe(data.perfilesFacturacion);
    return {
      ...original,
      razonSocial: data.razonSocial,
      cuit: Number(data.cuit.replace(/-/g, '')),
      condFiscal: data.condFiscal,
      direccionFiscal: this.buildDireccion(
        data.provinciaFiscal, data.municipioFiscal,
        data.localidadFiscal, data.domicilioFiscal
      ),
      direccionOperativa: this.buildDireccion(
        data.provinciaOperativa, data.municipioOperativa,
        data.localidadOperativa, data.domicilioOperativa
      ),
      contactos: data.contactos,
      tarifasHabilitadas,
      perfilesFacturacion,
    };
  }

  private buildDireccion(
    provincia: string,
    municipio: string,
    localidad: string,
    domicilio: string,
  ): Direccion {
    return { provincia, municipio, localidad, domicilio };
  }
}
