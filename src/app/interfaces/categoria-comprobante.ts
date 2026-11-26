/** Categoría de un comprobante de proveedor externo — catálogo editable de
 *  Finanzas, colección `categoriasComprobante` (frente comprobantes y pagos a
 *  proveedores externos, PE-1 y PE-8). Molde: CategoriaDocumentacion
 *  (interfaces/legajo.ts).
 *
 *  - `idCategoria`: id del documento, estable; es lo que referencian el
 *    proveedor externo y el comprobante. NO se persiste en el body.
 *  - `nombre`: lo que el proveedor externo y el comprobante congelan como
 *    snapshot en su campo `categoria`, para que renombrar una categoría no
 *    reescriba la historia.
 *  - `activa`: baja lógica. Una categoría que ya se usó no se borra.
 *  - `orden`: orden en los combos.
 *  Un solo nivel: sin familias ni jerarquía (PE-8). */
export interface CategoriaComprobante {
  idCategoria: string;
  nombre: string;
  activa: boolean;
  orden: number;
}
