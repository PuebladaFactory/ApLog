import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { MovimientoFin, SentidoFin } from 'src/app/interfaces/movimiento-fin';
import {
  armarComprobantesExternosCuenta, armarComprobantesCuenta, armarMayor, presentarSaldo, resumirCuentaEntidad,
} from './cuenta-entidad.util';
import {
  CHOFER_PRESTAMO, CHOFER_UNO, CLIENTE_A_FAVOR, CLIENTE_ANTICIPO, CLIENTE_IVA, CLIENTE_UNO, HOY_CUENTAS, INFORMES_CUENTAS,
  MOVIMIENTOS_CUENTAS, informesDe, movimientosDe,
} from './cuentas-finanzas.fixtures';
import {
  armarCuentas, documentoDeComprobante, estadoCuenta, ladoDe, ladoDeCuenta, marcaCriticas, sentidoDeLado,
  umbralesDeDocumento,
} from './cuentas-finanzas.util';
import { armarLibroAntiguedad, armarLibroCuenta, armarLibroCuentas } from './exportacion-finanzas.util';
import { armarAlertas } from './resumen-finanzas.util';
import ESPERADO from './cuentas-no-regresion.esperado.json';

describe('cuentas-finanzas.util — ladoDe', () => {

  it('el lado sale del sentido: ingreso → cobrar, egreso → pagar', () => {
    expect(ladoDe('ingreso')).toBe('cobrar');
    expect(ladoDe('egreso')).toBe('pagar');
    expect(sentidoDeLado('cobrar')).toBe('ingreso');
    expect(sentidoDeLado('pagar')).toBe('egreso');
  });
});

// ---------------------------------------------------------------------------
// No regresión (B6): clientes y choferes dan EXACTAMENTE lo mismo que antes.
// cuentas-no-regresion.esperado.json se capturó con el código anterior al
// bloque sobre los fixtures de cuentas-finanzas.fixtures.ts.
// ---------------------------------------------------------------------------

/** Igual a JSON: lo que se compara es lo que se ve (sin undefined). */
function plano<T>(x: T): unknown {
  return JSON.parse(JSON.stringify(x));
}

const ENTIDADES = [CLIENTE_UNO, CLIENTE_ANTICIPO, CLIENTE_A_FAVOR, CHOFER_UNO, CHOFER_PRESTAMO, CLIENTE_IVA];
const LADO_DE_SIEMPRE: Record<string, 'cobrar' | 'pagar'> = { cliente: 'cobrar', chofer: 'pagar' };

describe('Cuentas — no regresión para clientes y choferes (B6)', () => {

  const cuentas = armarCuentas(INFORMES_CUENTAS, MOVIMIENTOS_CUENTAS, HOY_CUENTAS, []);

  it('armarCuentas: las mismas cuentas, campo por campo (lado, totales, antigüedad, vencido, críticas)', () => {
    expect(plano(cuentas)).toEqual(ESPERADO.cuentas);
  });

  it('un cliente con sólo un anticipo, o con más a favor que deuda, sigue del lado que cobra', () => {
    const lado = (clave: string) => cuentas.find(c => c.clave === clave)?.lado;
    expect(lado('cliente_c2')).toBe('cobrar');
    expect(cuentas.find(c => c.clave === 'cliente_c2')!.neto).toBeLessThan(0);
    expect(lado('cliente_c3')).toBe('cobrar');
    expect(cuentas.find(c => c.clave === 'cliente_c3')!.neto).toBeLessThan(0);
    expect(lado('chofer_h2')).toBe('pagar');
  });

  it('Antigüedad: estado y marca de críticas, y los libros de Cuentas y Antigüedad', () => {
    expect(plano(cuentas.map(c => [c.clave, estadoCuenta(c), marcaCriticas(c)]))).toEqual(ESPERADO.estados);
    expect(plano(armarLibroCuentas(cuentas, 'cobrar', '', HOY_CUENTAS))).toEqual(ESPERADO.libroCuentasCobrar);
    expect(plano(armarLibroCuentas(cuentas, 'pagar', '', HOY_CUENTAS))).toEqual(ESPERADO.libroCuentasPagar);
    expect(plano(armarLibroAntiguedad(cuentas, 'cobrar', { texto: '', estado: 'todos' }, HOY_CUENTAS)))
      .toEqual(ESPERADO.libroAntiguedadCobrar);
    expect(plano(armarLibroAntiguedad(cuentas, 'pagar', { texto: '', estado: 'todos' }, HOY_CUENTAS)))
      .toEqual(ESPERADO.libroAntiguedadPagar);
  });

  it('las alertas del Resumen (incluida la de clientes con saldo a favor y deuda a la vez)', () => {
    expect(plano(armarAlertas(cuentas, INFORMES_CUENTAS, MOVIMIENTOS_CUENTAS, HOY_CUENTAS))).toEqual(ESPERADO.alertas);
  });

  ENTIDADES.forEach(e => {
    const clave = `${e.tipo}_${e.id}`;
    const esperado = (ESPERADO.porEntidad as Record<string, any>)[clave];
    const informes = informesDe(e);
    const movimientos = movimientosDe(e);
    const resumen = resumirCuentaEntidad(informes, movimientos, HOY_CUENTAS, e.tipo, []);
    const lado = resumen.lado;
    const sinIdComprobante = (m: ReturnType<typeof armarMayor>) => ({
      ...m, lineas: m.lineas.map(({ idComprobante, ...l }) => l),
    });

    it(`${clave}: resumen de la cuenta, con su lado de siempre`, () => {
      const { lado: l, ...resto } = resumen;
      expect(l).toBe(LADO_DE_SIEMPRE[e.tipo]);
      expect(plano(resto)).toEqual(esperado.resumen);
    });

    it(`${clave}: filas de Comprobantes`, () => {
      const filas = armarComprobantesCuenta(informes, HOY_CUENTAS).map(({ liq, ...f }) => ({ id: liq.idInfLiq, ...f }));
      expect(plano(filas)).toEqual(esperado.comprobantes);
    });

    it(`${clave}: cada línea del Mayor cae en la misma columna que antes, con y sin rango`, () => {
      const mayor = armarMayor(informes, movimientos, null, null, lado, []);
      const rango = armarMayor(informes, movimientos, '2026-09-01', '2026-11-15', lado, []);
      expect(mayor.lineas.every(l => l.idComprobante === null)).toBeTrue();
      // Columna por columna, explícito: debe y haber de cada línea.
      expect(mayor.lineas.map(l => [l.referencia, l.debe, l.haber]))
        .toEqual(esperado.mayor.lineas.map((l: any) => [l.referencia, l.debe, l.haber]));
      expect(plano(sinIdComprobante(mayor))).toEqual(esperado.mayor);
      expect(plano(sinIdComprobante(rango))).toEqual(esperado.mayorRango);
    });

    it(`${clave}: el libro exportado de la cuenta`, () => {
      const rango = armarMayor(informes, movimientos, '2026-09-01', '2026-11-15', lado, []);
      const libro = armarLibroCuenta({
        tipo: e.tipo, lado, nombre: e.nombre, cuit: 30777777779, resumen,
        comprobantes: armarComprobantesCuenta(informes, HOY_CUENTAS), comprobantesExternos: [], soloAbiertos: false,
        mayor: rango, lineasMayor: [...rango.lineas].reverse(), mayorDesde: '2026-09-01', mayorHasta: '2026-11-15',
        movimientos, hoy: HOY_CUENTAS,
      });
      expect(plano(libro)).toEqual(esperado.libro);
    });
  });
});

describe('Cuentas — el comprobante en las filas de Comprobantes (B7 del frente tipos de factura)', () => {

  const comprobante = (e: typeof CLIENTE_UNO, id: string) =>
    armarComprobantesCuenta(informesDe(e), HOY_CUENTAS).find(f => f.liq.idInfLiq === id)!.comprobante;

  it('tipo y número del QR, la marca de la carga manual, "Sin comprobante", y null sin factura', () => {
    expect(comprobante(CLIENTE_IVA, 'L9')).toBe('Factura A 0003-00000009');
    expect(comprobante(CLIENTE_A_FAVOR, 'L8')).toBe('Factura A 0003-00000008 (cargada a mano)');
    expect(comprobante(CLIENTE_IVA, 'L10')).toBe('Sin comprobante');
    expect(comprobante(CHOFER_UNO, 'K1')).toBe('Factura C 0003-00000001');
    expect(comprobante(CLIENTE_UNO, 'L4')).toBeNull();   // emitido
  });

  it('con IVA, la fila lleva el total facturado (TF-6), no valores.total', () => {
    const f = armarComprobantesCuenta(informesDe(CLIENTE_IVA), HOY_CUENTAS).find(x => x.liq.idInfLiq === 'L9')!;
    expect(f.liq.valores.total).toBe(1000);
    expect([f.total, f.cobrado, f.saldo]).toEqual([1210, 210, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Proveedor externo (B6)
// ---------------------------------------------------------------------------

let siguiente = 0;
function comprobante(
  sentido: SentidoFin, total: number, fecha: string, cambios: Partial<ComprobanteExterno> = {}, idEntidad = 'x1',
): ComprobanteExterno {
  siguiente++;
  const tipoComprobante = sentido === 'ingreso' ? 'notaCredito' : 'factura';
  return {
    idComprobante: `C${siguiente}`, tipoComprobante, letra: 'A', puntoVenta: '1420', numero: String(siguiente).padStart(8, '0'),
    sentido, entidad: { id: idEntidad, nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979 },
    fecha, periodo: fecha.slice(0, 7), vencimiento: null, idCategoria: 'cat', categoria: 'Combustible',
    naturaleza: 'eventual', idVehiculo: '', vehiculo: '',
    valores: { neto: total, impuestos: [], total },
    valoresFinancieros: { total, totalPagado: 0, totalAjustado: 0, saldo: total },
    estadoFinanciero: 'pendiente', observaciones: '', estado: 'vigente', anulacion: null, usuario: 'u@x',
    ...cambios,
  } as ComprobanteExterno;
}

/** Días antes de HOY_CUENTAS (2026-11-28). */
function haceDias(n: number): string {
  const d = new Date(Date.UTC(2026, 10, 28 - n));
  return d.toISOString().slice(0, 10);
}

function pagoExterno(sinImputar: number, tipo: 'cobro' | 'pago' = 'pago'): MovimientoFin {
  return {
    idMovimiento: 'mx', tipo, numero: 'OPG-1', fecha: haceDias(5), fechaRegistro: '', concepto: 'anticipo', motivoAjuste: null,
    entidad: { tipo: 'proveedorExterno', id: 'x1', razonSocial: 'YPF S.A.', cuit: 30546689979 },
    medios: [], total: sinImputar, imputaciones: [], totalImputado: 0, sinImputar,
    observaciones: '', estado: 'vigente', anulacion: null, usuario: 'u@x',
  };
}

describe('Cuentas — un proveedor externo con dos comprobantes egreso (B6)', () => {

  // Pagar: atención +15, crítico +30. Uno a 20 días (vencido, no crítico) y otro a 40 (vencido y crítico).
  const comprobantes = [comprobante('egreso', 1000, haceDias(20)), comprobante('egreso', 500, haceDias(40))];
  const [cuenta] = armarCuentas([], [], HOY_CUENTAS, comprobantes);

  it('aparece en Cuentas del lado "pagar", con su nombre comercial y su saldo', () => {
    expect(cuenta.clave).toBe('proveedorExterno_x1');
    expect(cuenta.lado).toBe('pagar');
    expect(cuenta.nombre).toBe('YPF');
    expect(cuenta.saldoFacturado).toBe(1500);
    expect(cuenta.cantidadFacturados).toBe(2);
    expect(cuenta.neto).toBe(1500);
  });

  it('la antigüedad los ubica con los umbrales de pagar', () => {
    expect(cuenta.tramos).toEqual({ '0-30': 1000, '31-60': 500, '61-90': 0, '90+': 0 });
    expect(cuenta.saldoVencido).toBe(1500);
    expect(cuenta.cantidadCriticas).toBe(1);
    expect(cuenta.diasMasAntiguo).toBe(40);
    expect(marcaCriticas(cuenta)).toBe('1 fact. +30');
  });

  it('el Mayor los muestra en el debe, y el saldo final es el de la cuenta', () => {
    const conId = comprobantes.map(c => ({ ...c }));
    const mayor = armarMayor([], [], null, null, 'pagar', conId);
    expect(mayor.lineas.map(l => [l.tipo, l.debe, l.haber])).toEqual([['comprobante', 500, 0], ['comprobante', 1000, 0]]);
    expect(mayor.saldoFinal).toBe(1500);
    expect(mayor.lineas.map(l => l.idComprobante)).toEqual([conId[1].idComprobante, conId[0].idComprobante]);
  });

  it('el resumen de su cuenta da lo mismo, del lado pagar, y su saldo "le debemos"', () => {
    const r = resumirCuentaEntidad([], [], HOY_CUENTAS, 'proveedorExterno', comprobantes);
    expect(r.lado).toBe('pagar');
    expect(r.saldoFacturado).toBe(1500);
    expect(r.saldoTotal).toBe(1500);
    expect(presentarSaldo(r.saldoTotal, sentidoDeLado(r.lado), 'proveedorExterno').texto).toBe('le debemos');
  });
});

describe('Cuentas — la cuenta mixta: una factura egreso y una nota de crédito ingreso (B6)', () => {

  // Las dos a 40 días: la factura pasa los umbrales de pagar (15 / 30); la nota
  // de crédito, con los de cobrar (60 / 90), no está vencida.
  const factura = comprobante('egreso', 1000, haceDias(40));
  const credito = comprobante('ingreso', 300, haceDias(40));

  it('el neto de los documentos decide el lado: le debemos 700, del lado "pagar"', () => {
    const [c] = armarCuentas([], [], HOY_CUENTAS, [factura, credito]);
    expect(c.lado).toBe('pagar');
    expect(c.saldoFacturado).toBe(700);
    expect(c.tramos['31-60']).toBe(700);
    expect(presentarSaldo(c.neto, sentidoDeLado(c.lado), 'proveedorExterno').texto).toBe('le debemos');
  });

  it('los umbrales de cada documento siguen a su propio sentido: la nota de crédito no está vencida', () => {
    const [c] = armarCuentas([], [], HOY_CUENTAS, [factura, credito]);
    expect(umbralesDeDocumento('egreso')).toEqual({ atencion: 15, critico: 30 });
    expect(umbralesDeDocumento('ingreso')).toEqual({ atencion: 60, critico: 90 });
    // Con los umbrales del lado de la cuenta, la nota de crédito restaría y daría 700.
    expect(c.saldoVencido).toBe(1000);
  });

  it('más antigua, promedio y críticas sólo con los documentos del lado de la cuenta', () => {
    const credito90 = comprobante('ingreso', 300, haceDias(95));
    const [c] = armarCuentas([], [], HOY_CUENTAS, [factura, credito90]);
    expect(c.diasMasAntiguo).toBe(40);
    expect(c.diasPromedio).toBe(40);
    expect(c.cantidadCriticas).toBe(1);
    expect(marcaCriticas(c)).toBe('1 fact. +30');
    expect(estadoCuenta(c)).toBe('critico');
  });

  it('si la nota de crédito supera a la factura, la cuenta pasa al lado que cobra: nos debe', () => {
    const grande = comprobante('ingreso', 1500, haceDias(10));
    const [c] = armarCuentas([], [], HOY_CUENTAS, [factura, grande]);
    expect(c.lado).toBe('cobrar');
    expect(c.saldoFacturado).toBe(500);
    expect(presentarSaldo(c.neto, sentidoDeLado(c.lado), 'proveedorExterno').texto).toBe('nos debe');
    expect(presentarSaldo(-50, sentidoDeLado(c.lado), 'proveedorExterno').texto).toBe('a favor del proveedor');
  });

  it('el Mayor se orienta al lado: en una cuenta a pagar la factura va al debe y la nota de crédito al haber', () => {
    const mayor = armarMayor([], [], null, null, 'pagar', [factura, credito]);
    expect(mayor.lineas.map(l => [l.referencia, l.debe, l.haber])).toEqual([
      [`A 1420-${factura.numero}`, 1000, 0], [`A 1420-${credito.numero}`, 0, 300],
    ]);
    expect(mayor.saldoFinal).toBe(700);
    const enCobrar = armarMayor([], [], null, null, 'cobrar', [factura, credito]);
    expect(enCobrar.lineas.map(l => [l.debe, l.haber])).toEqual([[0, 1000], [300, 0]]);
  });

  it('los movimientos también se orientan: en una cuenta a pagar, un pago al haber y un cobro al debe', () => {
    const mov = (tipo: 'cobro' | 'pago', id: string) => ({ ...pagoExterno(100, tipo), numero: id, idMovimiento: id });
    const mayor = armarMayor([], [mov('pago', 'P'), mov('cobro', 'C')], null, null, 'pagar', []);
    expect(mayor.lineas.map(l => [l.referencia, l.debe, l.haber])).toEqual([['C', 100, 0], ['P', 0, 100]]);
  });

  it('el libro de la cuenta netea la nota de crédito en el total de Comprobantes', () => {
    const resumen = resumirCuentaEntidad([], [], HOY_CUENTAS, 'proveedorExterno', [factura, credito]);
    const mayor = armarMayor([], [], null, null, resumen.lado, [factura, credito]);
    const libro = armarLibroCuenta({
      tipo: 'proveedorExterno', lado: resumen.lado, nombre: 'YPF', cuit: 30546689979, resumen,
      comprobantes: [], comprobantesExternos: armarComprobantesExternosCuenta([factura, credito], HOY_CUENTAS),
      soloAbiertos: false, mayor, lineasMayor: mayor.lineas, mayorDesde: '', mayorHasta: '', movimientos: [], hoy: HOY_CUENTAS,
    });
    const hoja = libro.hojas.find(h => h.nombre === 'Comprobantes')!;
    expect(hoja.tablas[0].filaTotal?.[8]).toBe(700);
    expect(hoja.notas).toContain('En el total, las notas de crédito restan.');
    const resumenHoja = libro.hojas.find(h => h.nombre === 'Resumen')!;
    expect(resumenHoja.tablas[0].filas.map(f => f[0])).toEqual(['Comprobantes abiertos (2)', 'Anticipos / saldo a favor']);
    expect(resumenHoja.subtitulos[1]).toContain('le debemos');
  });
});

describe('Cuentas — qué comprobantes entran (B6)', () => {

  it('un comprobante anulado no entra a la cuenta', () => {
    const anulado = comprobante('egreso', 1000, haceDias(10), { estado: 'anulado' });
    expect(documentoDeComprobante(anulado)).toBeNull();
    expect(armarCuentas([], [], HOY_CUENTAS, [anulado])).toEqual([]);
    expect(resumirCuentaEntidad([], [], HOY_CUENTAS, 'proveedorExterno', [anulado]).saldoFacturado).toBe(0);
    expect(armarMayor([], [], null, null, 'pagar', [anulado]).lineas).toEqual([]);
  });

  it('un comprobante con saldo cero (pagado) no entra a la cuenta', () => {
    const pagado = comprobante('egreso', 1000, haceDias(10), {
      valoresFinancieros: { total: 1000, totalPagado: 1000, totalAjustado: 0, saldo: 0 }, estadoFinanciero: 'pagado',
    });
    expect(documentoDeComprobante(pagado)).toBeNull();
    expect(armarCuentas([], [], HOY_CUENTAS, [pagado])).toEqual([]);
    expect(resumirCuentaEntidad([], [], HOY_CUENTAS, 'proveedorExterno', [pagado]).cantidadFacturados).toBe(0);
  });

  it('en la sección Comprobantes, el anulado se lista como registro: sin saldo y no abierto', () => {
    const anulado = comprobante('egreso', 1000, haceDias(10), { estado: 'anulado' });
    const vigente = comprobante('egreso', 400, haceDias(3));
    const filas = armarComprobantesExternosCuenta([anulado, vigente], HOY_CUENTAS);
    expect(filas.map(f => [f.numero, f.saldo, f.abierto, f.anulado, f.dias])).toEqual([
      [`A 1420-${vigente.numero}`, 400, true, false, 3],
      [`A 1420-${anulado.numero}`, 0, false, true, null],
    ]);
  });
});

describe('Cuentas — el lado cuando los documentos no deciden (B6)', () => {

  const factura = comprobante('egreso', 500, haceDias(10));
  const credito = comprobante('ingreso', 500, haceDias(10));
  const docs = [factura, credito].map(documentoDeComprobante).filter(d => d !== null);

  it('documentos que suman cero y sin movimientos: el lado habitual del proveedor externo, pagar', () => {
    expect(ladoDeCuenta('proveedorExterno', docs, [])).toBe('pagar');
    expect(ladoDeCuenta('proveedorExterno', [], [])).toBe('pagar');
  });

  it('desempata el sentido de los movimientos con saldo', () => {
    expect(ladoDeCuenta('proveedorExterno', docs, [pagoExterno(100, 'cobro')])).toBe('cobrar');
    expect(ladoDeCuenta('proveedorExterno', docs, [pagoExterno(100, 'pago')])).toBe('pagar');
  });

  it('el saldo a favor no decide el lado si hay documentos', () => {
    const [c] = armarCuentas([], [pagoExterno(5000, 'pago')], HOY_CUENTAS, [comprobante('egreso', 100, haceDias(1))]);
    expect(c.lado).toBe('pagar');
    expect(c.neto).toBe(-4900);
    expect(presentarSaldo(c.neto, sentidoDeLado(c.lado), 'proveedorExterno').texto).toBe('a favor nuestro');
  });
});
