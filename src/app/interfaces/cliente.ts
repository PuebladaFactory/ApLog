import { Direccion } from "./chofer";
import { PerfilFacturacion } from "./perfil-facturacion";
import { RefTarifaHabilitada } from "./tarifa-habilitada";
import { AsignacionVenta } from "./vendedor-nuevo";

export interface Cliente {
    idCliente: string;
    razonSocial: string;
    cuit: number;
    direccionFiscal: Direccion;
    direccionOperativa: Direccion;
    condFiscal: string;
    contactos: Contacto[];
    tarifasHabilitadas: RefTarifaHabilitada[];
    // LEGACY (modelo viejo de Vendedores): ids de vendedor. Sin uso en el
    // camino nuevo; se retira con la migración de Vantruck.
    vendedor: string[];
    // Frente Vendedores: vendedores asignados con su % de comisión (la
    // asignación vive acá). Opcional: los docs actuales no lo tienen. Lo
    // escribe VendedorService; se copia al snapshot de la op al alta.
    comisionesVenta?: AsignacionVenta[];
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
