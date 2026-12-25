import { VendedorNuevo } from 'src/app/interfaces/vendedor-nuevo';

/** Documento de `vendedores` en cualquiera de los dos formatos → modelo nuevo (sin id):
 *  `mail` → `email`, `cuit` a número, y sin `idVendedor` ni `asignaciones`. La comparten
 *  `VendedorService`, que normaliza al leer, y H1 (migración a Vantruck), que lo escribe. */
export function normalizarVendedor(raw: any): VendedorNuevo {
  const dp = raw?.datosPersonales ?? {};
  return {
    datosPersonales: {
      nombre: dp.nombre ?? '',
      apellido: dp.apellido ?? '',
      cuit: Number(String(dp.cuit ?? '').replace(/\D/g, '')) || 0,
      celular: String(dp.celular ?? ''),
      email: dp.email ?? dp.mail ?? '',
    },
    activo: raw?.activo ?? true,
  };
}
