import { Direccion } from "./chofer";
import { PerfilFacturacion } from "./perfil-facturacion";
import { RefTarifaHabilitada } from "./tarifa-habilitada";

export interface Proveedor {
    idProveedor: string;
    razonSocial: string;
    cuit: number;
    condFiscal: string;
    direccionFiscal: Direccion;
    direccionOperativa: Direccion;
    contactos: Contacto[];
    tarifasHabilitadas: RefTarifaHabilitada[];
    // Frente tipos de factura (TF-12): razones sociales con las que factura,
    // cada una con su CUIT y su condición de IVA. Opcional: los docs actuales
    // no lo tienen; los factories escriben siempre un array ([] sin perfiles).
    perfilesFacturacion?: PerfilFacturacion[];
    activo: boolean;
    visible?: boolean;
}

export interface Contacto {
    puesto: string;
    apellido: string;
    nombre: string;
    telefono: number;
    email: string;
}
