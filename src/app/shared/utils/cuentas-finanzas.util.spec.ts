import { ladoDe } from './cuentas-finanzas.util';

describe('cuentas-finanzas.util — ladoDe', () => {

  it('el lado sale del sentido: ingreso → cobrar, egreso → pagar', () => {
    expect(ladoDe('ingreso')).toBe('cobrar');
    expect(ladoDe('egreso')).toBe('pagar');
  });
});
