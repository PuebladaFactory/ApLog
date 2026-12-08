/// <reference types="jasmine" />
// (La referencia: como no es un .spec.ts, el chequeo de tipos que no incluye
// specs lo compila sin los tipos de Jasmine.)
// Captura de la foto de no regresión de las cuentas (frente comprobantes
// externos, B6). NO es un spec: no termina en .spec.ts, así que `npm test` y
// `npm run test:ci` no lo corren. Lo corre sólo `npm run capturar:cuentas`
// (capturar-cuentas.js), que lo incluye con --include, toma lo que imprime y
// reescribe cuentas-no-regresion.esperado.json. Ver la skill modulo-finanzas,
// "Foto de no regresión de las cuentas". Lo que imprime tiene que ser lo mismo
// que compara cuentas-finanzas.util.spec.ts.
import {
  CHOFER_PRESTAMO, CHOFER_UNO, CLIENTE_A_FAVOR, CLIENTE_ANTICIPO, CLIENTE_IVA, CLIENTE_UNO, HOY_CUENTAS, INFORMES_CUENTAS,
  MOVIMIENTOS_CUENTAS, informesDe, movimientosDe,
} from './cuentas-finanzas.fixtures';
import { armarComprobantesCuenta, armarMayor, resumirCuentaEntidad } from './cuenta-entidad.util';
import { armarCuentas, estadoCuenta, marcaCriticas } from './cuentas-finanzas.util';
import { armarLibroAntiguedad, armarLibroCuenta, armarLibroCuentas } from './exportacion-finanzas.util';
import { armarAlertas } from './resumen-finanzas.util';

describe('CAPTURA — foto de no regresión de las cuentas', () => {
  it('imprime la foto', () => {
    const cuentas = armarCuentas(INFORMES_CUENTAS, MOVIMIENTOS_CUENTAS, HOY_CUENTAS, []);
    const porEntidad: Record<string, unknown> = {};
    for (const e of [CLIENTE_UNO, CLIENTE_ANTICIPO, CLIENTE_A_FAVOR, CHOFER_UNO, CHOFER_PRESTAMO, CLIENTE_IVA]) {
      const informes = informesDe(e);
      const movimientos = movimientosDe(e);
      // Sin los campos que la foto no tiene: `lado` del resumen e `idComprobante`
      // de las líneas del Mayor los compara aparte el spec.
      const { lado, ...resumen } = resumirCuentaEntidad(informes, movimientos, HOY_CUENTAS, e.tipo, []);
      const sinIdComprobante = (m: ReturnType<typeof armarMayor>) => ({
        ...m, lineas: m.lineas.map(({ idComprobante, ...l }) => l),
      });
      const comprobantes = armarComprobantesCuenta(informes, HOY_CUENTAS);
      const mayor = armarMayor(informes, movimientos, null, null, lado, []);
      const mayorRango = armarMayor(informes, movimientos, '2026-09-01', '2026-11-15', lado, []);
      const libro = armarLibroCuenta({
        tipo: e.tipo, lado, nombre: e.nombre, cuit: 30777777779, resumen: { lado, ...resumen }, comprobantes,
        comprobantesExternos: [], soloAbiertos: false, mayor: mayorRango, lineasMayor: [...mayorRango.lineas].reverse(),
        mayorDesde: '2026-09-01', mayorHasta: '2026-11-15', movimientos, hoy: HOY_CUENTAS,
      });
      porEntidad[`${e.tipo}_${e.id}`] = {
        resumen,
        comprobantes: comprobantes.map(({ liq, ...f }) => ({ id: liq.idInfLiq, ...f })),
        mayor: sinIdComprobante(mayor),
        mayorRango: sinIdComprobante(mayorRango),
        libro,
      };
    }
    const foto = {
      cuentas,
      estados: cuentas.map(c => [c.clave, estadoCuenta(c), marcaCriticas(c)]),
      libroCuentasCobrar: armarLibroCuentas(cuentas, 'cobrar', '', HOY_CUENTAS),
      libroCuentasPagar: armarLibroCuentas(cuentas, 'pagar', '', HOY_CUENTAS),
      libroAntiguedadCobrar: armarLibroAntiguedad(cuentas, 'cobrar', { texto: '', estado: 'todos' }, HOY_CUENTAS),
      libroAntiguedadPagar: armarLibroAntiguedad(cuentas, 'pagar', { texto: '', estado: 'todos' }, HOY_CUENTAS),
      alertas: armarAlertas(cuentas, INFORMES_CUENTAS, MOVIMIENTOS_CUENTAS, HOY_CUENTAS),
      porEntidad,
    };
    console.log('FOTO_CUENTAS_INICIO' + JSON.stringify(foto) + 'FOTO_CUENTAS_FIN');
    expect(cuentas.length).toBeGreaterThan(0);
  });
});
