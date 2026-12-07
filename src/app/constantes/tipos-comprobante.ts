/** Tipos de comprobante de AFIP / ARCA (código del QR, `tipoCmp`).
 *
 *  Cada entrada está verificada contra la tabla oficial "Tipos de Comprobantes"
 *  de ARCA (fe/documentos/TABLACOMPROBANTES.xls, enlazada desde fe/ayuda/tablas.asp)
 *  y, para 51 a 54, contra la página de constatación de comprobantes
 *  (servicioscf.afip.gob.ar/publico/comprobantes/cae.aspx). El catálogo es un
 *  subconjunto de esa tabla: un código ausente devuelve `null` en
 *  `tratamientoIva` ("sin decisión"), no ofrece bloque fiscal y no bloquea la
 *  vinculación (D8). **No agregar un código sin verificarlo en la tabla oficial:**
 *  una etiqueta equivocada se le muestra al usuario como si fuera cierta.
 *
 *  La letra la lee `letraComprobante` (shared/utils/factura-electronica.util) de
 *  la descripción: una letra suelta A, B, C o M. Una descripción sin letra suelta
 *  tiene que estar en `CODIGOS_COMPROBANTE_SIN_LETRA` (su spec lo exige). */
export const TIPOS_COMPROBANTE = [
  { codigo: 1, descripcion: 'Factura A' },
  { codigo: 2, descripcion: 'Nota de Débito A' },
  { codigo: 3, descripcion: 'Nota de Crédito A' },
  { codigo: 4, descripcion: 'Recibo A' },
  { codigo: 5, descripcion: 'Nota de Venta al Contado A' },
  { codigo: 6, descripcion: 'Factura B' },
  { codigo: 7, descripcion: 'Nota de Débito B' },
  { codigo: 8, descripcion: 'Nota de Crédito B' },
  { codigo: 9, descripcion: 'Recibo B' },
  { codigo: 10, descripcion: 'Nota de Venta al Contado B' },
  { codigo: 11, descripcion: 'Factura C' },
  { codigo: 12, descripcion: 'Nota de Débito C' },
  { codigo: 13, descripcion: 'Nota de Crédito C' },
  { codigo: 15, descripcion: 'Recibo C' },
  { codigo: 19, descripcion: 'Factura de exportación' },
  { codigo: 20, descripcion: 'Nota de Débito por operaciones con el exterior' },
  { codigo: 21, descripcion: 'Nota de Crédito por operaciones con el exterior' },
  { codigo: 22, descripcion: 'Factura - Permiso de exportación simplificado (Dto. 855/97)' },
  { codigo: 30, descripcion: 'Comprobante de compra de bienes usados' },
  { codigo: 34, descripcion: 'Comprobantes A del Anexo I, apartado A, inc. f), R.G. 1415' },
  { codigo: 35, descripcion: 'Comprobantes B del Anexo I, apartado A, inc. f), R.G. 1415' },
  { codigo: 36, descripcion: 'Comprobantes C del Anexo I, apartado A, inc. f), R.G. 1415' },
  { codigo: 39, descripcion: 'Otros comprobantes A que cumplan con la R.G. 1415' },
  { codigo: 40, descripcion: 'Otros comprobantes B que cumplan con la R.G. 1415' },
  { codigo: 41, descripcion: 'Otros comprobantes C que cumplan con la R.G. 1415' },
  // 51 a 55: la clase M. Desde la R.G. 5764/2025 la tabla los llama "A con leyenda
  // 'Operación sujeta a retención'" (mismos códigos); la constatación de AFIP
  // conserva las dos formas, y es la que se usa acá porque un comprobante viejo
  // dice "M". La letra que lee `letraComprobante` es la A (la M va entre comillas):
  // el tratamiento es el mismo, con IVA y discriminado.
  { codigo: 51, descripcion: 'Factura "M" / A con leyenda "Operación sujeta a retención"' },
  { codigo: 52, descripcion: 'Nota de Débito "M" / A con leyenda "Operación sujeta a retención"' },
  { codigo: 53, descripcion: 'Nota de Crédito "M" / A con leyenda "Operación sujeta a retención"' },
  { codigo: 54, descripcion: 'Recibo "M" / A con leyenda "Operación sujeta a retención"' },
  { codigo: 55, descripcion: 'Notas de Venta al Contado A con leyenda "Operación sujeta a retención"' },
  { codigo: 201, descripcion: 'Factura de Crédito electrónica MiPyMEs (FCE) A' },
  { codigo: 202, descripcion: 'Nota de Débito electrónica MiPyMEs (FCE) A' },
  { codigo: 203, descripcion: 'Nota de Crédito electrónica MiPyMEs (FCE) A' },
  { codigo: 206, descripcion: 'Factura de Crédito electrónica MiPyMEs (FCE) B' },
  { codigo: 207, descripcion: 'Nota de Débito electrónica MiPyMEs (FCE) B' },
  { codigo: 208, descripcion: 'Nota de Crédito electrónica MiPyMEs (FCE) B' },
  { codigo: 211, descripcion: 'Factura de Crédito electrónica MiPyMEs (FCE) C' },
  { codigo: 212, descripcion: 'Nota de Débito electrónica MiPyMEs (FCE) C' },
  { codigo: 213, descripcion: 'Nota de Crédito electrónica MiPyMEs (FCE) C' },
];
