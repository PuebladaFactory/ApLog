import { Timestamp } from '@angular/fire/firestore';
import { clasificarFecha, motivoDescarte } from './fecha-legada.util';

describe('clasificarFecha — port de herramientas/mediciones/lib/fechas.js', () => {
  const casos: [unknown, string, string | null][] = [
    ['2025-03-07', 'YYYY-MM-DD', '2025-03-07'],
    ['2025-02-30', 'otro', null],
    ['07/03/2025', 'DD/MM/YYYY', '2025-03-07'],
    ['7/3/2025', 'D/M/YYYY', '2025-03-07'],
    ['07/3/2025', 'D/M/YYYY', '2025-03-07'],
    ['31/02/2025', 'otro', null],
    ['12/13/2025', 'otro', null], // MM/DD leído como DD/MM: mes 13
    ['2025-03-07T10:00', 'ISO con hora', '2025-03-07'],
    ['2025-03-07T10:00:00.123', 'ISO con hora', '2025-03-07'],
    // Con zona, al huso de Argentina (UTC-3): 02:00 UTC es el día anterior.
    ['2025-03-07T02:00:00Z', 'ISO con hora', '2025-03-06'],
    ['2025-03-07T03:00:00.000Z', 'ISO con hora', '2025-03-07'],
    ['2025-03-07T01:00:00+01:00', 'ISO con hora', '2025-03-06'],
    ['2025-02-30T10:00', 'otro', null],
    ['', 'vacío', null],
    ['   ', 'vacío', null],
    [null, 'null', null],
    [undefined, 'no es texto: undefined', null],
    [20250307, 'no es texto: number', null],
    [{ a: 1 }, 'no es texto: map', null],
    [[1], 'no es texto: array', null],
    ['ayer', 'otro', null],
    ['2025/03/07', 'otro', null],
  ];
  for (const [valor, formato, dia] of casos) {
    it(`${JSON.stringify(valor) ?? 'undefined'} → ${formato}`, () => {
      expect(clasificarFecha(valor)).toEqual({ formato, dia });
    });
  }

  it('un Timestamp de Firestore se lleva al día de Argentina', () => {
    const ts = Timestamp.fromMillis(Date.UTC(2025, 2, 7, 2, 0, 0)); // 23:00 del 6 en Argentina
    expect(clasificarFecha(ts)).toEqual({ formato: 'no es texto: Timestamp', dia: '2025-03-06' });
  });
});

describe('motivoDescarte — el criterio de 4.8 con la fecha de referencia de H0', () => {
  const ref = '2026-12-23';
  it('no interpretable', () => {
    expect(motivoDescarte('', ref)).toBe('fechaNoInterpretable');
    expect(motivoDescarte(null, ref)).toBe('fechaNoInterpretable');
    expect(motivoDescarte('31/02/2025', ref)).toBe('fechaNoInterpretable');
  });
  it('anterior a 2025-01-01', () => {
    expect(motivoDescarte('2012-05-04', ref)).toBe('anteriorAlInicio');
    expect(motivoDescarte('31/12/2024', ref)).toBe('anteriorAlInicio');
  });
  it('posterior a la fecha de referencia, no a "hoy"', () => {
    expect(motivoDescarte('2027-01-02', ref)).toBe('posteriorALaReferencia');
    expect(motivoDescarte('2026-12-24', ref)).toBe('posteriorALaReferencia');
    expect(motivoDescarte('2026-12-24', '2026-12-24')).toBeNull();
  });
  it('los bordes se migran', () => {
    expect(motivoDescarte('2025-01-01', ref)).toBeNull();
    expect(motivoDescarte(ref, ref)).toBeNull();
    expect(motivoDescarte('15/06/2025', ref)).toBeNull();
  });
});
