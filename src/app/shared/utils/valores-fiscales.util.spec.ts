import { avisoAlicuotaIva, cuadreTotales, llevaDetalle, modoAlicuota, valoresDelFormulario } from './valores-fiscales.util';

/* Casos movidos sin cambios desde comprobante-externo-form.util.spec.ts
 * (frente tipos de factura, B2), junto con sus funciones. */

describe('valores-fiscales.util', () => {

  describe('líneas de impuesto: qué pide cada tipo', () => {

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
});
