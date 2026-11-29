import { Direccion } from './chofer';
import { CondicionIvaContraparte } from './configuracion-empresa';

/** Proveedor externo — la contraparte de Finanzas que no es cliente, chofer
 *  ni proveedor de choferes: una aseguradora, un contador, una estación de
 *  servicio. Colección `proveedoresExternos` (frente comprobantes y pagos a
 *  proveedores externos, PE-1, §6.1 de
 *  docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md).
 *
 *  - `nombreComercial` / `razonSocial` separados a propósito: el usuario lo
 *    conoce como "Destefano" y la factura dice "Bizers S.R.L.".
 *  - `idCategoria` es la referencia estable a categoriasComprobante;
 *    `categoria` es el snapshot de su `nombre`, congelado al guardar (PE-8,
 *    PE-9): renombrar la categoría después no reescribe lo guardado.
 *  - `cuit` opcional: hay proveedores a los que se les paga sin factura y
 *    se cargan igual "para tener el registro". Dígito verificador y
 *    unicidad se validan sólo si hay valor.
 *  - `direccion` reusa `Direccion` (la de Cliente, Chofer y Proveedor) y es
 *    opcional entera: para esta entidad es dato de referencia. Puede quedar
 *    parcial (los campos sin cargar, ''); sin ningún dato, null.
 *  - `condicionIva` es `CondicionIvaContraparte` (la de la empresa más
 *    `no_categorizado`), con las etiquetas de `ETIQUETA_CONDICION_IVA`.
 *  - `periodicidad` es descriptiva (PE-10): no dispara nada.
 *  - Los textos opcionales (`telefono`, `email`, `contacto`,
 *    `observaciones`) son `string` con '' si vacíos: la convención de las
 *    entidades (Cliente, Chofer, Proveedor, Vendedor, DatosEmpresa).
 *  - Contacto en campos sueltos, NO `contactos: Contacto[]` de Cliente y
 *    Proveedor (divergencia justificada): `Contacto.telefono` es number y
 *    pierde el +54 y los ceros iniciales. Acá `telefono` es string.
 *  - Baja lógica con `activo` (sin papelera ni cascada).
 *  - `idProveedorExterno` es el id del documento: NO se persiste en el body.
 *
 *  Es una contraparte de Finanzas ('proveedorExterno' en TipoContraparteFin,
 *  desde B5a) y tiene cuenta desde B6, armada con sus comprobantes; ninguna
 *  pantalla ofrece todavía registrarle un pago o un ajuste (B5b). */
export interface ProveedorExterno {
  idProveedorExterno: string;
  nombreComercial: string;
  razonSocial: string;
  cuit: number | null;
  condicionIva: CondicionIvaContraparte;
  idCategoria: string;
  categoria: string;
  periodicidad: PeriodicidadProveedorExterno;
  direccion: Direccion | null;
  telefono: string;
  email: string;
  contacto: string;
  observaciones: string;
  activo: boolean;
}

export type PeriodicidadProveedorExterno = 'mensual' | 'eventual';

export const ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO: Readonly<Record<PeriodicidadProveedorExterno, string>> = {
  mensual: 'Mensual',
  eventual: 'Eventual',
};
