import { CondicionIvaContraparte } from './configuracion-empresa';

/** Una razón social con la que una entidad factura. La identidad es el CUIT
 *  (TF-12): es lo que valida contra el comprobante, y el QR de AFIP no trae la
 *  razón social.
 *
 *  Frente tipos de factura (docs/disenos/tipos-de-factura-y-validacion.md,
 *  TF-12 a TF-16). Vive como array `perfilesFacturacion` dentro de Cliente,
 *  Chofer y Proveedor. Sin `predeterminado` (la preselección es por
 *  coincidencia de CUIT con el comprobante), sin `activo` (borrar un perfil no
 *  deja nada huérfano: la factura lo congela) y sin id propio (el CUIT es la
 *  identidad). Reglas: `validarPerfilesFacturacion`
 *  (shared/utils/perfil-facturacion.util.ts). */
export interface PerfilFacturacion {
  cuit: number;
  razonSocial: string;
  condicionIva: CondicionIvaContraparte;
}

/** Congelado en la factura al vincular (TF-15). */
export type RefPerfilFacturacion = PerfilFacturacion;
