import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import {
  CONTROLES_BLOQUEADOS_POR_IMPORTES, controlesBloqueados, defaultsDeEntidad, filtrarComprobantes,
  naturalezaPorPeriodicidad, numeroLegible, periodoDeFecha, periodoPropuesto,
  rangoInicialPeriodos, reglasIdentificacion, sentidoPropuesto, validarRangoPeriodos,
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

    it('número legible: letra + punto de venta + número', () => {
      expect(numeroLegible({ letra: 'A', puntoVenta: '00003', numero: '00010167' })).toBe('A 00003-00010167');
      expect(numeroLegible({ letra: null, puntoVenta: '', numero: 'VEP 123456' })).toBe('VEP 123456');
      expect(numeroLegible({ letra: null, puntoVenta: '', numero: '' })).toBe('');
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
