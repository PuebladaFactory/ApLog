import { TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { EntidadMovimientoFin } from 'src/app/interfaces/movimiento-fin';
import { presentarSaldo } from './cuenta-entidad.util';
import { ladoDe } from './cuentas-finanzas.util';
import { sentidoDeEntidadLiq } from './finanzas.util';
import {
  DatosMovimientoFin, MotivoAjusteElegible, motivosAjustePara, tipoMovimientoPara, validarDatosMovimiento,
} from './movimiento-fin.util';

describe('finanzas.util — sentidoDeEntidadLiq', () => {

  it('cliente → ingreso; chofer y proveedor → egreso', () => {
    expect(sentidoDeEntidadLiq('cliente')).toBe('ingreso');
    expect(sentidoDeEntidadLiq('chofer')).toBe('egreso');
    expect(sentidoDeEntidadLiq('proveedor')).toBe('egreso');
  });
});

/** Lo que daba cada tipo de entidad ANTES de que el sentido saliera del tipo
 *  (frente comprobantes externos, B1): el bloque no cambia comportamiento. */
interface EsperadoPorEntidad {
  lado: 'cobrar' | 'pagar';
  movimiento: 'cobro' | 'pago';
  saldoPositivo: { texto: string; clase: string };
  saldoNegativo: string;
  motivos: MotivoAjusteElegible[];
  errorTipoCruzado: string;
}

const ESPERADO: Record<TipoEntidadLiq, EsperadoPorEntidad> = {
  cliente: {
    lado: 'cobrar',
    movimiento: 'cobro',
    saldoPositivo: { texto: 'nos debe', clase: 'saldo-deuda-cobrar' },
    saldoNegativo: 'a favor del cliente',
    motivos: ['incobrable', 'bonificacion', 'redondeo', 'otro'],
    errorTipoCruzado: 'A un cliente se le registra un cobro, no un pago.',
  },
  chofer: {
    lado: 'pagar',
    movimiento: 'pago',
    saldoPositivo: { texto: 'le debemos', clase: 'saldo-deuda-pagar' },
    saldoNegativo: 'a favor nuestro',
    motivos: ['bonificacion', 'redondeo', 'otro'],
    errorTipoCruzado: 'A un chofer o proveedor se le registra un pago, no un cobro.',
  },
  proveedor: {
    lado: 'pagar',
    movimiento: 'pago',
    saldoPositivo: { texto: 'le debemos', clase: 'saldo-deuda-pagar' },
    saldoNegativo: 'a favor nuestro',
    motivos: ['bonificacion', 'redondeo', 'otro'],
    errorTipoCruzado: 'A un chofer o proveedor se le registra un pago, no un cobro.',
  },
};

/** Movimiento del tipo opuesto al que corresponde a la entidad. */
function movimientoCruzado(tipo: TipoEntidadLiq): DatosMovimientoFin {
  const entidad: EntidadMovimientoFin = { tipo, id: 'x', razonSocial: 'X', cuit: 0 };
  return {
    tipo: ESPERADO[tipo].movimiento === 'cobro' ? 'pago' : 'cobro',
    entidad, fecha: '2026-11-01', concepto: 'normal', medios: [], imputaciones: [], observaciones: '',
  };
}

describe('Finanzas — no regresión del sentido por tipo de entidad', () => {

  const tipos: TipoEntidadLiq[] = ['cliente', 'chofer', 'proveedor'];
  tipos.forEach(tipo => {
    it(`${tipo}: lado, movimiento, saldo, motivos de ajuste y error iguales que antes`, () => {
      const esperado = ESPERADO[tipo];
      const sentido = sentidoDeEntidadLiq(tipo);

      expect(ladoDe(sentido)).toBe(esperado.lado);
      expect(tipoMovimientoPara(sentido)).toBe(esperado.movimiento);

      const positivo = presentarSaldo(150, sentido);
      expect(positivo.texto).toBe(esperado.saldoPositivo.texto);
      expect(positivo.clase).toBe(esperado.saldoPositivo.clase);
      const negativo = presentarSaldo(-150, sentido);
      expect(negativo.texto).toBe(esperado.saldoNegativo);
      expect(negativo.clase).toBe('saldo-favor');
      expect(presentarSaldo(0, sentido).texto).toBe('saldado');

      expect(motivosAjustePara(sentido)).toEqual(esperado.motivos);
      expect(validarDatosMovimiento(movimientoCruzado(tipo), '2026-11-24')).toBe(esperado.errorTipoCruzado);
    });
  });
});
