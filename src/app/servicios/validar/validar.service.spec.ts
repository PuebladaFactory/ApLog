import { FormControl } from '@angular/forms';
import { ValidarService } from './validar.service';

// CUIT real y válido: 33-69345023-9 (el de AFIP/ARCA). Su dígito verificador por
// módulo 11 es 9. La variante 33-69345023-8 tiene formato válido y dígito
// verificador INVÁLIDO: es el caso que `cuitFormato` deja pasar.
const CUIT_VALIDO = '33-69345023-9';
const CUIT_DIGITO_INVALIDO = '33-69345023-8';

function control(valor: string, tocado: boolean): FormControl {
  const c = new FormControl(valor);
  if (tocado) c.markAsDirty();
  return c;
}

describe('ValidarService.cuitDigitoVerificador', () => {
  it('control PRISTINE con dígito verificador inválido → null: la entidad legada que nadie tocó se puede guardar', () => {
    expect(ValidarService.cuitDigitoVerificador(control(CUIT_DIGITO_INVALIDO, false)))
      .withContext('un control sin tocar no debe quedar inválido por el dígito verificador')
      .toBeNull();
  });

  it('control DIRTY con dígito verificador inválido → { cuitDigito: true }', () => {
    expect(ValidarService.cuitDigitoVerificador(control(CUIT_DIGITO_INVALIDO, true)))
      .toEqual({ cuitDigito: true });
  });

  it('control DIRTY con un CUIT válido → null', () => {
    expect(ValidarService.cuitDigitoVerificador(control(CUIT_VALIDO, true))).toBeNull();
  });

  it('control DIRTY con menos de 11 dígitos → null: eso lo informa cuitFormato', () => {
    const c = control('33-6934502', true);
    expect(ValidarService.cuitDigitoVerificador(c)).toBeNull();
    expect(ValidarService.cuitFormato(c)).withContext('el formato sí lo marca').toEqual({ cuitInvalido: true });
  });
});
