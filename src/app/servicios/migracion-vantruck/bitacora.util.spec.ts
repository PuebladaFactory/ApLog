import { bloqueosPorBitacora, EntradaBitacora, EstadoEjecucion, ultimaCorrida } from './bitacora.util';

function e(herramienta: string, inicio: string, estado: EstadoEjecucion): EntradaBitacora {
  return { herramienta, inicio, fin: null, estado, conteos: {}, email: 'dev@ejemplo.test', proyecto: 'vantruck-logistics' };
}

describe('bitácora de ejecuciones (H0)', () => {
  it('ultimaCorrida: la de inicio más reciente de esa herramienta', () => {
    const b = [e('H0', '2026-12-23T10:00:00.000Z', 'terminada'), e('H0', '2026-12-23T11:00:00.000Z', 'iniciada'), e('H1', '2026-12-24T00:00:00.000Z', 'terminada')];
    expect(ultimaCorrida('H0', b)!.estado).toBe('iniciada');
    expect(ultimaCorrida('H2', b)).toBeNull();
  });

  it('una dependencia que no corrió o no está terminada bloquea', () => {
    const h1 = { id: 'H1', dependeDe: ['H0'], reejecutable: false };
    expect(bloqueosPorBitacora(h1, [])[0]).toContain('H0, que no corrió');
    expect(bloqueosPorBitacora(h1, [e('H0', '2026-12-23T10:00:00.000Z', 'iniciada')])[0]).toContain("quedó 'iniciada'");
    expect(bloqueosPorBitacora(h1, [e('H0', '2026-12-23T10:00:00.000Z', 'fallida')])[0]).toContain("quedó 'fallida'");
    expect(bloqueosPorBitacora(h1, [e('H0', '2026-12-23T10:00:00.000Z', 'terminada')])).toEqual([]);
  });

  it('manda la última corrida de la dependencia, no cualquiera', () => {
    const h1 = { id: 'H1', dependeDe: ['H0'], reejecutable: true };
    const b = [e('H0', '2026-12-23T10:00:00.000Z', 'terminada'), e('H0', '2026-12-23T12:00:00.000Z', 'iniciada')];
    expect(bloqueosPorBitacora(h1, b).length).toBe(1);
  });

  it('una no reejecutable con su última corrida iniciada o terminada: restaurá el punto de control', () => {
    const h = { id: 'H5', dependeDe: [], reejecutable: false };
    for (const estado of ['iniciada', 'terminada'] as EstadoEjecucion[]) {
      expect(bloqueosPorBitacora(h, [e('H5', '2026-12-23T10:00:00.000Z', estado)])[0])
        .toContain('restaurá el punto de control anterior');
    }
    expect(bloqueosPorBitacora(h, [e('H5', '2026-12-23T10:00:00.000Z', 'fallida')])).toEqual([]);
    expect(bloqueosPorBitacora(h, [])).toEqual([]);
  });

  it('una reejecutable se permite aunque ya haya corrido', () => {
    const h0 = { id: 'H0', dependeDe: [], reejecutable: true };
    expect(bloqueosPorBitacora(h0, [e('H0', '2026-12-23T10:00:00.000Z', 'terminada')])).toEqual([]);
    expect(bloqueosPorBitacora(h0, [e('H0', '2026-12-23T10:00:00.000Z', 'iniciada')])).toEqual([]);
  });
});
