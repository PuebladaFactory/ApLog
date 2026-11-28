import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import {
  CONTROLES_BLOQUEADOS_POR_IMPORTES, avisoAlicuotaIva, controlesBloqueados, cuadreTotales, defaultsDeEntidad, filtrarComprobantes,
  llevaDetalle, modoAlicuota, naturalezaPorPeriodicidad, numeroLegible, periodoDeFecha, periodoPropuesto,
  rangoInicialPeriodos, reglasIdentificacion, sentidoPropuesto, validarRangoPeriodos, valoresDelFormulario,
} from './comprobante-externo-form.util';

describe('comprobante-externo-form.util', () => {

  describe('valores por defecto', () => {

    it('el período por defecto es el mes de la fecha', () => {
      expect(periodoDeFecha('2026-12-02')).toBe('2026-12');
      expect(periodoDeFecha('')).toBe('');
      expect(periodoDeFecha('2026-02-30')).toBe('');
    });

    it('el período sigue a la fecha mientras sea el propuesto; si el usuario lo cambió, se respeta', () => {
      // Recién abierto: vacío o el mes de la fecha anterior → sigue a la fecha nueva.
      expect(periodoPropuesto('2026-12-02', '', '')).toBe('2026-12');
      expect(periodoPropuesto('2026-12-02', '2026-11-28', '2026-11')).toBe('2026-12');
      // Transporte de noviembre facturado en diciembre: el usuario puso noviembre a mano.
      expect(periodoPropuesto('2026-12-05', '2026-12-02', '2026-11')).toBe('2026-11');
      // Una fecha a medio tipear no borra el período.
      expect(periodoPropuesto('', '2026-12-02', '2026-12')).toBe('2026-12');
    });

    it('sentido por tipo (PE-14): la nota de crédito propone el opuesto al habitual; la de débito no cambia nada', () => {
      // Entrar a nota de crédito: ingreso (cargada como egreso duplicaría la deuda).
      expect(sentidoPropuesto('notaCredito', 'factura', 'egreso')).toBe('ingreso');
      // Salir de nota de crédito: vuelve al habitual (ir y volver no deja una factura como ingreso).
      expect(sentidoPropuesto('factura', 'notaCredito', 'ingreso')).toBe('egreso');
      expect(sentidoPropuesto('notaDebito', 'notaCredito', 'ingreso')).toBe('egreso');
      // La nota de débito y los demás tipos no lo tocan: respetan lo que haya.
      expect(sentidoPropuesto('notaDebito', 'factura', 'egreso')).toBe('egreso');
      expect(sentidoPropuesto('recibo', 'factura', 'ingreso')).toBe('ingreso');
      // Sin cambio de tipo, tampoco: lo que el usuario corrigió a mano en una NC queda.
      expect(sentidoPropuesto('notaCredito', 'notaCredito', 'egreso')).toBe('egreso');
    });

    it('la naturaleza por defecto sale de la periodicidad del proveedor', () => {
      expect(naturalezaPorPeriodicidad('mensual')).toBe('abono');
      expect(naturalezaPorPeriodicidad('eventual')).toBe('eventual');
    });

    it('al elegir el proveedor: razón social, CUIT formateado, su categoría si es elegible y la naturaleza', () => {
      const p = { razonSocial: 'Bizers S.R.L.', cuit: 30712345671, idCategoria: 'seg', periodicidad: 'mensual' as const };
      expect(defaultsDeEntidad(p, ['seg', 'com'])).toEqual({
        razonSocial: 'Bizers S.R.L.', cuit: '30-71234567-1', idCategoria: 'seg', naturaleza: 'abono',
      });
      // Categoría desactivada: no se propone (el usuario elige otra).
      expect(defaultsDeEntidad(p, ['com']).idCategoria).toBe('');
      expect(defaultsDeEntidad({ ...p, cuit: null }, ['seg']).cuit).toBe('');
    });
  });

  describe('qué pide cada tipo de comprobante', () => {

    it('factura y notas: letra, punto de venta y número obligatorios', () => {
      for (const tipo of ['factura', 'notaCredito', 'notaDebito'] as const) {
        expect(reglasIdentificacion(tipo)).withContext(tipo).toEqual({ letra: 'obligatoria', numeroObligatorio: true });
      }
    });

    it('sin comprobante: sin letra; recibo, boleta y otro: letra opcional; ninguno exige número', () => {
      expect(reglasIdentificacion('sinComprobante')).toEqual({ letra: 'prohibida', numeroObligatorio: false });
      for (const tipo of ['recibo', 'boleta', 'otro'] as const) {
        expect(reglasIdentificacion(tipo)).withContext(tipo).toEqual({ letra: 'opcional', numeroObligatorio: false });
      }
    });

    it('alícuota: IVA del select, ITC y CO2 sin alícuota, el resto opcional; detalle sólo con jurisdicción', () => {
      expect(modoAlicuota('iva')).toBe('select');
      expect(modoAlicuota('itc')).toBe('ninguna');
      expect(modoAlicuota('co2')).toBe('ninguna');
      expect(modoAlicuota('percepcionIva')).toBe('opcional');
      expect(modoAlicuota('sellos')).toBe('opcional');
      expect(llevaDetalle('percepcionIibb')).toBeTrue();
      expect(llevaDetalle('iva')).toBeFalse();
      expect(llevaDetalle('itc')).toBeFalse();
    });

    it('número legible: letra + punto de venta + número', () => {
      expect(numeroLegible({ letra: 'A', puntoVenta: '00003', numero: '00010167' })).toBe('A 00003-00010167');
      expect(numeroLegible({ letra: null, puntoVenta: '', numero: 'VEP 123456' })).toBe('VEP 123456');
      expect(numeroLegible({ letra: null, puntoVenta: '', numero: '' })).toBe('');
    });
  });

  describe('el total TIPEADO y el cuadre en vivo', () => {

    const ypf = {
      neto: 22628.85,
      impuestos: [
        { tipo: 'iva' as const, detalle: '', alicuota: 21, importe: 4752.05 },
        { tipo: 'percepcionIva' as const, detalle: '', alicuota: 3, importe: 678.87 },
        { tipo: 'percepcionIibb' as const, detalle: 'Capital Federal', alicuota: 3, importe: 678.87 },
      ],
      total: 28738.64,
    };

    it('la factura de YPF cierra (con tolerancia: en flotante no da exacta)', () => {
      const cuadre = cuadreTotales(valoresDelFormulario(ypf));
      expect(cuadre).toEqual({ suma: 28738.64, diferencia: 0, cierra: true, mensaje: null });
    });

    it('el total es el tipeado, no la suma: un importe mal tipeado se ve como diferencia', () => {
      // La percepción de IIBB tipeada 669,87 en vez de 678,87: faltan 9 pesos.
      const malTipeado = { ...ypf, impuestos: [ypf.impuestos[0], ypf.impuestos[1], { ...ypf.impuestos[2], importe: 669.87 }] };
      const valores = valoresDelFormulario(malTipeado);
      expect(valores.total).toBe(28738.64);
      const cuadre = cuadreTotales(valores);
      expect(cuadre.cierra).toBeFalse();
      expect(cuadre.suma).toBe(28729.64);
      expect(cuadre.diferencia).toBe(9);
      expect(cuadre.mensaje).toMatch(/^Faltan \$ 9,00:/);
    });

    it('cuando sobra, lo dice: un impuesto cargado dos veces', () => {
      const repetido = { ...ypf, impuestos: [...ypf.impuestos, ypf.impuestos[1]] };
      const cuadre = cuadreTotales(valoresDelFormulario(repetido));
      expect(cuadre.diferencia).toBe(-678.87);
      expect(cuadre.mensaje).toMatch(/^Sobran \$ 678,87:/);
    });

    it('medio centavo es tolerancia, como en el invariante de B4a', () => {
      expect(cuadreTotales({ neto: 100, impuestos: [], total: 100.004 }).cierra).toBeTrue();
      expect(cuadreTotales({ neto: 100, impuestos: [], total: 100.006 }).cierra).toBeFalse();
    });

    it('sin líneas (sin comprobante, boleta): neto igual a total', () => {
      expect(cuadreTotales(valoresDelFormulario({ neto: 50000, impuestos: [], total: 50000 })).cierra).toBeTrue();
    });

    it('descarta lo que el impuesto no lleva y deja null las alícuotas vacías', () => {
      const v = valoresDelFormulario({
        neto: 100,
        impuestos: [
          { tipo: 'itc', detalle: 'basura', alicuota: 5, importe: 10 },
          { tipo: 'percepcionIva', detalle: 'x', alicuota: '', importe: 3 },
          { tipo: 'percepcionIibb', detalle: ' Mendoza ', alicuota: '1', importe: 1 },
        ],
        total: 114,
      });
      expect(v.impuestos).toEqual([
        { tipo: 'itc', detalle: '', alicuota: null, importe: 10 },
        { tipo: 'percepcionIva', detalle: '', alicuota: null, importe: 3 },
        { tipo: 'percepcionIibb', detalle: 'Mendoza', alicuota: 1, importe: 1 },
      ]);
    });
  });

  describe('aviso de alícuota de IVA (no bloquea)', () => {

    const iva = (alicuota: number | null, importe: number) => ({ tipo: 'iva' as const, detalle: '', alicuota, importe });

    it('una línea de IVA al 21 % elegida como 10,5: avisa cuál implica la aritmética', () => {
      const aviso = avisoAlicuotaIva({ neto: 1000, impuestos: [iva(10.5, 210)], total: 1210 });
      expect(aviso).toMatch(/da 21 %, no 10,5 %/);
    });

    it('YPF elegida como 10,5 también avisa, aunque su IVA esté redondeado renglón por renglón', () => {
      // 22628,85 × 21 % = 4752,0585; la factura dice 4752,05 (fuera de la tolerancia de un importe).
      expect(avisoAlicuotaIva({ neto: 22628.85, impuestos: [iva(10.5, 4752.05)], total: 27380.90 })).toMatch(/da 21 %/);
    });

    it('Pan American (21 % exacto, sin alícuota impresa) elegida bien: no avisa', () => {
      expect(avisoAlicuotaIva({ neto: 237891.45, impuestos: [iva(21, 49957.20)], total: 287848.65 })).toBeNull();
    });

    it('las tres facturas reales con su alícuota: ninguna avisa', () => {
      expect(avisoAlicuotaIva({ neto: 22628.85, impuestos: [iva(21, 4752.05)], total: 0 })).toBeNull();
      expect(avisoAlicuotaIva({ neto: 468000, impuestos: [iva(5, 23400)], total: 0 })).toBeNull();
      expect(avisoAlicuotaIva({ neto: 237891.45, impuestos: [iva(21, 49957.20)], total: 0 })).toBeNull();
    });

    it('dos líneas de IVA: no avisa (la base de cada una no es el neto)', () => {
      // Neto 1000: 500 al 21 % (105) y 500 al 10,5 % (52,50). La primera sola da
      // 105 / 1000 = 10,5 %: sin la restricción, avisaría en falso.
      expect(avisoAlicuotaIva({ neto: 1000, impuestos: [iva(21, 105), iva(10.5, 52.5)], total: 1157.5 })).toBeNull();
    });

    it('base parcial (parte exenta): no calza ninguna alícuota y no avisa', () => {
      // 21 % sobre 700 de un neto de 1000: 147 / 1000 = 14,7 %, ninguna del juego legal.
      expect(avisoAlicuotaIva({ neto: 1000, impuestos: [iva(21, 147)], total: 1147 })).toBeNull();
      expect(avisoAlicuotaIva({ neto: 1000, impuestos: [iva(10.5, 147)], total: 1147 })).toBeNull();
    });

    it('sin neto o sin alícuota elegida, tampoco', () => {
      expect(avisoAlicuotaIva({ neto: 0, impuestos: [iva(21, 0)], total: 0 })).toBeNull();
      expect(avisoAlicuotaIva({ neto: 1000, impuestos: [iva(null, 210)], total: 1210 })).toBeNull();
    });
  });

  describe('edición con importes aplicados', () => {

    const vf = (totalPagado: number, totalAjustado: number) =>
      ({ valoresFinancieros: { total: 100, totalPagado, totalAjustado, saldo: 100 - totalPagado - totalAjustado } });

    it('con pagos o ajustes: bloquea importes, proveedor y sentido; sin ellos, nada', () => {
      expect(controlesBloqueados(vf(10, 0))).toEqual(CONTROLES_BLOQUEADOS_POR_IMPORTES);
      expect(controlesBloqueados(vf(0, 5))).toEqual(CONTROLES_BLOQUEADOS_POR_IMPORTES);
      expect([...CONTROLES_BLOQUEADOS_POR_IMPORTES].sort()).toEqual(['idEntidad', 'impuestos', 'neto', 'sentido', 'total']);
      expect(controlesBloqueados(vf(0, 0))).toEqual([]);
      expect(controlesBloqueados(null)).toEqual([]);
    });
  });

  describe('listado', () => {

    type F = Pick<ComprobanteExterno, 'idCategoria' | 'entidad' | 'estado'> & { id: string };
    const c = (id: string, idCategoria: string, idEntidad: string, estado: 'vigente' | 'anulado' = 'vigente'): F =>
      ({ id, idCategoria, estado, entidad: { id: idEntidad, nombreComercial: '', razonSocial: '', cuit: null } });
    const lista = [c('1', 'seg', 'pe1'), c('2', 'com', 'pe1'), c('3', 'seg', 'pe2', 'anulado')];
    const ids = (r: F[]) => r.map(x => x.id);

    it('filtra por categoría y proveedor; los anulados, sólo con "ver anulados"', () => {
      expect(ids(filtrarComprobantes(lista, { idCategoria: '', idEntidad: '', verAnulados: false }))).toEqual(['1', '2']);
      expect(ids(filtrarComprobantes(lista, { idCategoria: '', idEntidad: '', verAnulados: true }))).toEqual(['1', '2', '3']);
      expect(ids(filtrarComprobantes(lista, { idCategoria: 'seg', idEntidad: '', verAnulados: true }))).toEqual(['1', '3']);
      expect(ids(filtrarComprobantes(lista, { idCategoria: '', idEntidad: 'pe1', verAnulados: false }))).toEqual(['1', '2']);
    });

    it('rango inicial: de dos meses atrás al mes actual, cruzando el año', () => {
      expect(rangoInicialPeriodos('2026-11-28')).toEqual({ desde: '2026-09', hasta: '2026-11' });
      expect(rangoInicialPeriodos('2027-01-15')).toEqual({ desde: '2026-11', hasta: '2027-01' });
    });

    it('rango inválido: incompleto o al revés', () => {
      expect(validarRangoPeriodos('2026-09', '2026-11')).toBeNull();
      expect(validarRangoPeriodos('', '2026-11')).toMatch(/los dos meses/);
      expect(validarRangoPeriodos('2026-12', '2026-11')).toMatch(/posterior/);
    });
  });
});
