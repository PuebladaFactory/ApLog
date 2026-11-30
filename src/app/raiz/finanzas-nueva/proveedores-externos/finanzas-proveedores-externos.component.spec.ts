import { ConIdType } from 'src/app/interfaces/conId';
import { ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import { FinanzasProveedoresExternosComponent } from './finanzas-proveedores-externos.component';

describe('FinanzasProveedoresExternosComponent — acceso a la cuenta (B6)', () => {

  const componente = new FinanzasProveedoresExternosComponent(null as never, null as never, null as never, null as never);
  const proveedor = { idProveedorExterno: 'x1', nombreComercial: 'YPF', razonSocial: 'YPF S.A.' } as ConIdType<ProveedorExterno>;

  for (const key of ['nombreComercial', 'razonSocial']) {
    it(`${key} enlaza a la cuenta del proveedor externo, con su id, y vuelve a esta pestaña`, () => {
      const columna = componente.columnas.find(c => c.key === key)!;
      expect(columna.enlace).toBeDefined();
      expect(columna.enlace!(proveedor)).toEqual({
        ruta: ['/finanzas/cuenta', 'proveedorExterno', 'x1'],
        queryParams: { origen: 'proveedores-externos' },
      });
    });
  }

  it('nombre comercial y razón social son las únicas dos columnas enlazadas', () => {
    expect(componente.columnas.filter(c => c.enlace).map(c => c.key)).toEqual(['nombreComercial', 'razonSocial']);
  });
});
