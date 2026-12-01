import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo, TipoEntidadLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { EntidadMovimientoFin, MedioMovimientoFin, MovimientoFin, TipoMovimientoFin } from 'src/app/interfaces/movimiento-fin';
import { RegistrarMovimientoComponent } from 'src/app/raiz/finanzas-nueva/modales/registrar-movimiento/registrar-movimiento.component';
import { SaldoSinImputarComponent } from 'src/app/raiz/finanzas-nueva/modales/saldo-sin-imputar/saldo-sin-imputar.component';
import { presentarSaldo } from './cuenta-entidad.util';
import { armarCuentas, ladoDe } from './cuentas-finanzas.util';
import { aplicarImporte, errorTotalLiq, esEntidadLiq, saldoDe, sentidoDeEntidadLiq } from './finanzas.util';
import {
  DatosAjusteFin, DatosMovimientoFin, MotivoAjusteElegible, motivosAjustePara, normalizarDatosAjuste,
  tipoMovimientoPara, validarDatosAjuste, validarDatosMovimiento,
} from './movimiento-fin.util';
import { flujoDelMes } from './resumen-finanzas.util';

describe('finanzas.util — sentidoDeEntidadLiq', () => {

  it('cliente → ingreso; chofer y proveedor → egreso', () => {
    expect(sentidoDeEntidadLiq('cliente')).toBe('ingreso');
    expect(sentidoDeEntidadLiq('chofer')).toBe('egreso');
    expect(sentidoDeEntidadLiq('proveedor')).toBe('egreso');
  });
});

describe('finanzas.util — esEntidadLiq (B5a)', () => {

  it('las tres entidades del informe sí; el proveedor externo no tiene InformeLiq', () => {
    expect(esEntidadLiq('cliente')).toBeTrue();
    expect(esEntidadLiq('chofer')).toBeTrue();
    expect(esEntidadLiq('proveedor')).toBeTrue();
    expect(esEntidadLiq('proveedorExterno')).toBeFalse();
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

// ---------------------------------------------------------------------------
// B5a — el ensanche de TipoContraparteFin no cambia nada para las tres
// entidades viejas. Un test por sitio que el compilador frenó y cambió de
// código; los que sólo se angostaron de tipo (CuentaEntidadComponent,
// RegistrarAjusteComponent, armarLibroCuenta) siguen llamando a las funciones
// de arriba con el mismo tipo de entidad.
// ---------------------------------------------------------------------------

const TIPOS_LIQ: TipoEntidadLiq[] = ['cliente', 'chofer', 'proveedor'];

function entidadDe(tipo: EntidadMovimientoFin['tipo'], id = 'e1'): EntidadMovimientoFin {
  return { tipo, id, razonSocial: `Entidad ${id}`, cuit: 20111111112 };
}

const TRANSFERENCIA: MedioMovimientoFin = {
  tipo: 'transferencia', importe: 100, referencia: '', banco: null, fechaCobro: null, retencion: null,
};

function movimiento(tipo: TipoMovimientoFin, entidad: EntidadMovimientoFin, extra: Partial<MovimientoFin> = {}): ConId<MovimientoFin> {
  return {
    id: 'm1', idMovimiento: 'm1', tipo, numero: 'RC-000001', fecha: '2026-11-10', fechaRegistro: '2026-11-10T12:00:00.000Z',
    entidad, concepto: 'normal', motivoAjuste: tipo === 'ajuste' ? 'bonificacion' : null,
    medios: tipo === 'ajuste' ? [] : [TRANSFERENCIA], total: 100, imputaciones: [],
    totalImputado: 100, sinImputar: 0, observaciones: '', estado: 'vigente', anulacion: null, usuario: 'u@x', ...extra,
  };
}

function informeFacturado(tipo: TipoEntidadLiq, id: string): InformeLiqNuevo {
  return {
    tipo, entidad: { id, razonSocial: `Entidad ${id}`, cuit: 20111111112 }, estado: 'facturado',
    valores: { total: 1000 }, valoresFinancieros: { total: 1000, totalCobrado: 0, totalAjustado: 0, saldo: 1000 },
    fechaCreacion: '2026-11-01', fechaEmision: '2026-11-01',
  } as InformeLiqNuevo;
}

describe('Finanzas — no regresión del ensanche (B5a)', () => {

  TIPOS_LIQ.forEach(tipo => {
    const esperado = ESPERADO[tipo];

    it(`${tipo}: el tipo de movimiento que arma RegistrarMovimientoComponent (sale del lado, no de la contraparte)`, () => {
      const c = new RegistrarMovimientoComponent(
        null as never, null as never, null as never, null as never, null as never, null as never, null as never, null as never,
      );
      c.lado = esperado.lado;
      c.entidad = entidadDe(tipo);
      const datos = c['armarDatos']();
      expect(datos?.tipo).toBe(esperado.movimiento);
      // Lo que daba antes: el que deducía la contraparte.
      expect(datos?.tipo).toBe(tipoMovimientoPara(sentidoDeEntidadLiq(tipo)));
    });

    it(`${tipo}: el lado de SaldoSinImputarComponent (sale del tipo del movimiento)`, () => {
      const c = new SaldoSinImputarComponent(null as never, null as never);
      c.movimiento = movimiento(esperado.movimiento, entidadDe(tipo), { concepto: 'anticipo', sinImputar: 100, totalImputado: 0 });
      expect(c.esLadoCobrar).toBe(esperado.lado === 'cobrar');
      expect(c.esLadoCobrar).toBe(ladoDe(sentidoDeEntidadLiq(tipo)) === 'cobrar');
    });

    it(`${tipo}: el lado de la cuenta en armarCuentas, por un informe y por un saldo a favor`, () => {
      const porInforme = armarCuentas([informeFacturado(tipo, 'i1')], [], '2026-11-20', []);
      expect(porInforme.map(c => c.lado)).toEqual([esperado.lado]);
      const porMovimiento = armarCuentas(
        [], [movimiento(esperado.movimiento, entidadDe(tipo, 'e2'), { sinImputar: 40, totalImputado: 60 })], '2026-11-20', [],
      );
      expect(porMovimiento.map(c => [c.tipo, c.lado, c.saldoAFavor])).toEqual([[tipo, esperado.lado, 40]]);
    });

    it(`${tipo}: un ajuste en flujoDelMes cae del mismo lado que antes`, () => {
      const f = flujoDelMes([movimiento('ajuste', entidadDe(tipo))], '2026-11');
      expect([f.ajustesCobrar, f.ajustesPagar]).toEqual(esperado.lado === 'cobrar' ? [100, 0] : [0, 100]);
    });

    it(`${tipo}: los motivos de validarDatosAjuste (incobrable sólo del lado que cobra)`, () => {
      const datos = (motivo: MotivoAjusteElegible): DatosAjusteFin => normalizarDatosAjuste({
        // El lado de la cuenta (ladoDeCuenta): para las tres entidades, el de siempre.
        entidad: { tipo, id: 'e1', razonSocial: 'X', cuit: 0 }, lado: esperado.lado, fecha: '2026-11-10', motivo,
        imputaciones: [{ idDocumento: 'i1', importe: 10 }], observaciones: 'obs',
      });
      for (const motivo of ['incobrable', 'bonificacion', 'redondeo', 'otro'] as const) {
        const error = validarDatosAjuste(datos(motivo), '2026-11-20');
        expect(error === null).toBe(esperado.motivos.includes(motivo));
      }
    });
  });

  it('un pago a un cliente SIN imputaciones (anticipo) se sigue rechazando', () => {
    // Es la validación que la "regla nueva" —el tipo de movimiento contra el
    // sentido de los documentos— habría aflojado: sin documentos no hay con
    // qué comparar, así que sólo la regla por contraparte la sostiene.
    const anticipo: DatosMovimientoFin = {
      tipo: 'pago', entidad: entidadDe('cliente'), fecha: '2026-11-10', concepto: 'anticipo',
      medios: [TRANSFERENCIA], imputaciones: [], observaciones: '',
    };
    expect(validarDatosMovimiento(anticipo, '2026-11-20')).toBe('A un cliente se le registra un cobro, no un pago.');
    // Y un préstamo, que también se registra sin imputar.
    expect(validarDatosMovimiento({ ...anticipo, concepto: 'prestamo' }, '2026-11-20'))
      .toBe('A un cliente se le registra un cobro, no un pago.');
    // Simétrico: un cobro anticipado a un chofer.
    expect(validarDatosMovimiento({ ...anticipo, tipo: 'cobro', entidad: entidadDe('chofer') }, '2026-11-20'))
      .toBe('A un chofer o proveedor se le registra un pago, no un cobro.');
  });

  it('proveedor externo: validarDatosMovimiento no exige nada antes de leer (el sentido lo pone el comprobante)', () => {
    const base: DatosMovimientoFin = {
      tipo: 'pago', entidad: entidadDe('proveedorExterno'), fecha: '2026-11-10', concepto: 'anticipo',
      medios: [TRANSFERENCIA], imputaciones: [], observaciones: '',
    };
    expect(validarDatosMovimiento(base, '2026-11-20')).toBeNull();
    expect(validarDatosMovimiento({ ...base, tipo: 'cobro' }, '2026-11-20')).toBeNull();
  });

  it('proveedor externo: armarCuentas lo incluye desde B6 (el filtro temporal de B5a se retiró), sin tocar las demás cuentas', () => {
    const cuentas = armarCuentas([], [
      movimiento('pago', entidadDe('chofer', 'c1'), { sinImputar: 40, totalImputado: 60 }),
      movimiento('pago', entidadDe('proveedorExterno', 'x1'), { sinImputar: 70, totalImputado: 30 }),
    ], '2026-11-20', []);
    // Sin comprobantes, el lado lo desempata el sentido del movimiento con saldo (un pago: a pagar).
    expect(cuentas.map(c => [c.clave, c.lado, c.saldoAFavor])).toEqual([['chofer_c1', 'pagar', 40], ['proveedorExterno_x1', 'pagar', 70]]);
  });

  it('proveedor externo: el tipo de movimiento sale del lado del modal, no de la contraparte', () => {
    // Un cobro a un proveedor externo (le devuelve plata a la empresa por una
    // nota de crédito): con el sentido deducido de la contraparte saldría pago.
    const c = new RegistrarMovimientoComponent(
      null as never, null as never, null as never, null as never, null as never, null as never, null as never, null as never,
    );
    c.entidad = entidadDe('proveedorExterno');
    c.lado = 'cobrar';
    expect(c['armarDatos']()?.tipo).toBe('cobro');
    c.lado = 'pagar';
    expect(c['armarDatos']()?.tipo).toBe('pago');
  });

  it('proveedor externo: el lado de SaldoSinImputarComponent sale del tipo del movimiento', () => {
    const c = new SaldoSinImputarComponent(null as never, null as never);
    c.movimiento = movimiento('cobro', entidadDe('proveedorExterno'), { concepto: 'anticipo', sinImputar: 100, totalImputado: 0 });
    expect(c.esLadoCobrar).toBeTrue();
    c.movimiento = movimiento('pago', entidadDe('proveedorExterno'), { concepto: 'anticipo', sinImputar: 100, totalImputado: 0 });
    expect(c.esLadoCobrar).toBeFalse();
  });

  it('proveedor externo: flujoDelMes no clasifica un ajuste suyo; cobros y pagos sí, por su tipo', () => {
    const externo = entidadDe('proveedorExterno');
    const f = flujoDelMes([movimiento('ajuste', externo), movimiento('pago', externo)], '2026-11');
    expect([f.ajustesCobrar, f.ajustesPagar]).toEqual([0, 0]);
    expect(f.pagado).toBe(100);
  });
});

describe('finanzas.util — errorTotalLiq (CF-8)', () => {

  it('un total positivo y un total en cero son válidos', () => {
    expect(errorTotalLiq(1000)).toBeNull();
    expect(errorTotalLiq(0)).toBeNull();
  });

  it('un total negativo se rechaza, con el importe en el mensaje', () => {
    const msj = errorTotalLiq(-1234.56);
    expect(msj).toContain('-1234.56');
    expect(msj).toContain('ajustes');
  });

  it('respeta la tolerancia de medio centavo: -0,004 pasa, -0,01 no', () => {
    expect(errorTotalLiq(-0.004)).toBeNull();
    expect(errorTotalLiq(-0.01)).not.toBeNull();
  });
});

/** Invariante del saldo de un InformeLiq: saldo = total − totalCobrado −
 *  totalAjustado (CF-6). Está escrito DOS veces en finanzas.util.ts:
 *  `saldoDe` y la fórmula propia de `aplicarImporte`, que no llama a
 *  `saldoDe`. Por eso hay un caso para cada una, los dos con cobrado y
 *  ajustado distintos de cero: hasta acá ninguna copia estaba cubierta con
 *  ajustes (una mutación del signo de totalAjustado pasaba en verde).
 *  Consolidar las dos fórmulas es trabajo propio, registrado como deuda. */
describe('finanzas.util — invariante del saldo (saldoDe y aplicarImporte)', () => {

  it('saldoDe resta cobrado y ajustado del total', () => {
    expect(saldoDe({ total: 1000, totalCobrado: 300, totalAjustado: 200 })).toBe(500);
  });

  it('saldoDe: subir totalAjustado baja el saldo', () => {
    const menos = saldoDe({ total: 1000, totalCobrado: 300, totalAjustado: 200 });
    const mas = saldoDe({ total: 1000, totalCobrado: 300, totalAjustado: 250 });
    expect(mas).toBe(450);
    expect(mas).toBeLessThan(menos);
  });

  it("aplicarImporte a 'totalAjustado' acumula ahí y recalcula el saldo con los tres términos", () => {
    const base = { total: 1000, totalCobrado: 300, totalAjustado: 200, saldo: 500 };
    expect(aplicarImporte(base, 'totalAjustado', 150)).toEqual({
      total: 1000, totalCobrado: 300, totalAjustado: 350, saldo: 350,
    });
  });

  it("aplicarImporte a 'totalCobrado' acumula ahí y recalcula el saldo con los tres términos", () => {
    const base = { total: 1000, totalCobrado: 300, totalAjustado: 200, saldo: 500 };
    expect(aplicarImporte(base, 'totalCobrado', 150)).toEqual({
      total: 1000, totalCobrado: 450, totalAjustado: 200, saldo: 350,
    });
  });
});
