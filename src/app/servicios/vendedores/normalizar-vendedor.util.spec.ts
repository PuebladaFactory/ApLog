import { normalizarVendedor } from './normalizar-vendedor.util';

describe('normalizarVendedor', () => {
  it('formato viejo: mail → email, cuit a número, sin idVendedor ni asignaciones', () => {
    expect(normalizarVendedor({
      id: 'v1', idVendedor: 5001, asignaciones: [{ idCliente: 1 }], activo: false,
      datosPersonales: { nombre: 'Ana', apellido: 'Prueba', cuit: '20-11111111-2', celular: 1144445555, mail: 'a@ejemplo.test' },
    })).toEqual({
      datosPersonales: { nombre: 'Ana', apellido: 'Prueba', cuit: 20111111112, celular: '1144445555', email: 'a@ejemplo.test' },
      activo: false,
    });
  });

  it('formato nuevo: queda igual; lo que falta, por defecto', () => {
    const nuevo = {
      datosPersonales: { nombre: 'Ana', apellido: 'Prueba', cuit: 20111111112, celular: '11', email: 'a@ejemplo.test' },
      activo: true,
    };
    expect(normalizarVendedor(nuevo)).toEqual(nuevo);
    expect(normalizarVendedor({})).toEqual({
      datosPersonales: { nombre: '', apellido: '', cuit: 0, celular: '', email: '' }, activo: true,
    });
  });
});
