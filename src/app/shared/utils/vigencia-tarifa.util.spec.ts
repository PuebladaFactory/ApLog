import {
  VersionConVigencia, avisoEncadenaSobreProgramada, cabezaDelLinaje, esProgramada, intervalosDeVigencia, linajeDe,
  lineaVigenteHoy, minimaVigenciaNueva, motivoSinBajaProgramada, rechazoVigenciaNueva,
  versionDelLinajeEnFecha, vigenciaPrecargada, vigentesEnFecha,
} from './vigencia-tarifa.util';

function v(
  idTarifa: string,
  vigenciaDesde: string,
  activo: boolean,
  versionAnteriorId: string | null = null,
  fechaActualizacion?: string,
): VersionConVigencia {
  return { idTarifa, vigenciaDesde, activo, versionAnteriorId, fechaActualizacion };
}
const ids = (xs: { idTarifa: string }[]) => xs.map(x => x.idTarifa);

/** Escenario base de la auditoría (A3): V3 insertada sobre V2 con una fecha
 *  ANTERIOR a la de V2 (el retrodatado que la guarda vuelve inalcanzable). */
const V1 = v('V1', '2026-01-01', false, null, '2026-06-01');
const V2 = v('V2', '2026-06-01', false, 'V1', '2026-03-01');
const V3 = v('V3', '2026-03-01', true, 'V2');
const BASE = [V1, V2, V3];

describe('vigencia-tarifa.util (frente vigencia de tarifas, bloque 1a)', () => {

  describe('vigentesEnFecha — escenarios de la auditoría (A3)', () => {
    it('base: V2 queda con intervalo vacío y V1 y V3 se solapan entre la retroactiva y el inicio de V2', () => {
      expect(ids(vigentesEnFecha(BASE, '2025-12-31'))).toEqual([]);
      expect(ids(vigentesEnFecha(BASE, '2026-01-01'))).toEqual(['V1']);
      expect(ids(vigentesEnFecha(BASE, '2026-02-28'))).toEqual(['V1']);
      expect(ids(vigentesEnFecha(BASE, '2026-03-01'))).toEqual(['V3', 'V1']);
      expect(ids(vigentesEnFecha(BASE, '2026-05-31'))).toEqual(['V3', 'V1']);
      expect(ids(vigentesEnFecha(BASE, '2026-06-01'))).toEqual(['V3']);
      expect(ids(vigentesEnFecha(BASE, '2026-12-31'))).toEqual(['V3']);
    });

    it('retroactiva anterior a la raíz: en el solapamiento la primera es la versión vieja', () => {
      const v3 = v('V3', '2025-10-01', true, 'V2');
      const versiones = [V1, v('V2', '2026-06-01', false, 'V1', '2025-10-01'), v3];
      expect(ids(vigentesEnFecha(versiones, '2025-11-01'))).toEqual(['V3']);
      expect(ids(vigentesEnFecha(versiones, '2026-02-01'))).toEqual(['V1', 'V3']);
    });

    it('control: una versión posterior da intervalos contiguos sin solapamiento', () => {
      const versiones = [V1, v('V2', '2026-06-01', false, 'V1', '2026-09-01'), v('V3', '2026-09-01', true, 'V2')];
      expect(ids(vigentesEnFecha(versiones, '2026-05-31'))).toEqual(['V1']);
      expect(ids(vigentesEnFecha(versiones, '2026-06-01'))).toEqual(['V2']);
      expect(ids(vigentesEnFecha(versiones, '2026-08-31'))).toEqual(['V2']);
      expect(ids(vigentesEnFecha(versiones, '2026-09-01'))).toEqual(['V3']);
    });

    it('empate de vigenciaDesde: la reemplazada queda con intervalo vacío y rige la última', () => {
      const versiones = [v('A', '2026-03-01', false, null, '2026-03-01'), v('B', '2026-03-01', true, 'A')];
      expect(ids(vigentesEnFecha(versiones, '2026-03-01'))).toEqual(['B']);
    });
  });

  describe('linajeDe', () => {
    it('recorre hacia atrás hasta la raíz y hacia adelante por las sucesoras, desde cualquier versión', () => {
      const otra = v('X', '2026-01-01', true);
      expect(ids(linajeDe([...BASE, otra], 'V2')).sort()).toEqual(['V1', 'V2', 'V3']);
      expect(ids(linajeDe([...BASE, otra], 'V3')).sort()).toEqual(['V1', 'V2', 'V3']);
      expect(ids(linajeDe([...BASE, otra], 'X'))).toEqual(['X']);
    });

    it('raíz sin versionAnteriorId (documento viejo sin el campo)', () => {
      const raiz: VersionConVigencia = { idTarifa: 'R', vigenciaDesde: '2026-01-01', activo: false };
      expect(ids(linajeDe([raiz, v('S', '2026-02-01', true, 'R')], 'S')).sort()).toEqual(['R', 'S']);
    });

    it('versionAnteriorId huérfano: la versión es su propia raíz', () => {
      expect(ids(linajeDe([v('H', '2026-02-01', true, 'NO-EXISTE')], 'H'))).toEqual(['H']);
    });

    it('con una bifurcación incluye las dos ramas', () => {
      const versiones = [v('P', '2026-01-01', false), v('H1', '2026-02-01', true, 'P'), v('H2', '2026-03-01', true, 'P')];
      expect(ids(linajeDe(versiones, 'H1')).sort()).toEqual(['H1', 'H2', 'P']);
    });

    it('id que no está → []', () => {
      expect(linajeDe(BASE, 'NADA')).toEqual([]);
    });
  });

  describe('cabezaDelLinaje', () => {
    it('la activa sin sucesora', () => {
      expect(cabezaDelLinaje(BASE)?.idTarifa).toBe('V3');
    });

    it('linaje dado de baja → null', () => {
      expect(cabezaDelLinaje([V1, V2, v('V3', '2026-03-01', false, 'V2', '2026-11-01')])).toBeNull();
    });

    it('bifurcación con dos activas → null (linaje ambiguo)', () => {
      const versiones = [v('P', '2026-01-01', false), v('H1', '2026-02-01', true, 'P'), v('H2', '2026-03-01', true, 'P')];
      expect(cabezaDelLinaje(versiones)).toBeNull();
    });

    it('una cabeza programada sigue siendo la cabeza', () => {
      const versiones = [v('A', '2026-01-01', false, null, '2027-01-01'), v('B', '2027-01-01', true, 'A')];
      expect(cabezaDelLinaje(versiones)?.idTarifa).toBe('B');
    });
  });

  describe('versionDelLinajeEnFecha', () => {
    it('una', () => {
      const r = versionDelLinajeEnFecha(BASE, '2026-07-01');
      expect(r.tipo).toBe('una');
      expect(r.tipo === 'una' && r.version.idTarifa).toBe('V3');
    });

    it('ninguna: fecha anterior a la raíz', () => {
      expect(versionDelLinajeEnFecha(BASE, '2025-06-01').tipo).toBe('ninguna');
    });

    it('varias: el solapamiento que deja un retrodatado', () => {
      const r = versionDelLinajeEnFecha(BASE, '2026-04-01');
      expect(r.tipo).toBe('varias');
      expect(r.tipo === 'varias' && ids(r.versiones)).toEqual(['V3', 'V1']);
    });
  });

  describe('minimaVigenciaNueva y rechazoVigenciaNueva (guarda de la decisión 3)', () => {
    const cabeza = v('C', '2026-11-01', true);

    it('la mínima es el día siguiente a la vigencia de la cabeza (también en un cambio de mes y de año)', () => {
      expect(minimaVigenciaNueva(cabeza)).toBe('2026-11-02');
      expect(minimaVigenciaNueva(v('C', '2026-12-31', true))).toBe('2027-01-01');
    });

    it('igual a la de la cabeza → rechaza', () => {
      expect(rechazoVigenciaNueva(cabeza, '2026-11-01')).toContain('01/11/2026');
      expect(rechazoVigenciaNueva(cabeza, '2026-11-01')).toContain('02/11/2026');
    });

    it('anterior a la de la cabeza → rechaza', () => {
      expect(rechazoVigenciaNueva(cabeza, '2026-10-15')).not.toBeNull();
    });

    it('un día más → pasa; posterior → pasa', () => {
      expect(rechazoVigenciaNueva(cabeza, '2026-11-02')).toBeNull();
      expect(rechazoVigenciaNueva(cabeza, '2027-03-01')).toBeNull();
    });

    it('compara por día aunque la fecha traiga hora', () => {
      expect(rechazoVigenciaNueva(v('C', '2026-11-01T10:00:00', true), '2026-11-02')).toBeNull();
    });
  });

  describe('vigenciaPrecargada (0.6: max(hoy, mínima))', () => {
    const HOY = '2026-11-19';
    it('sin anterior (alta): hoy', () => {
      expect(vigenciaPrecargada(null, HOY)).toBe(HOY);
      expect(vigenciaPrecargada(undefined, HOY)).toBe(HOY);
    });
    it('anterior vieja: hoy (la mínima ya pasó)', () => {
      expect(vigenciaPrecargada(v('C', '2026-05-14', true), HOY)).toBe(HOY);
    });
    it('anterior que empezó hoy: mañana, nunca hoy (la guarda lo rechazaría)', () => {
      expect(vigenciaPrecargada(v('C', HOY, true), HOY)).toBe('2026-11-20');
    });
    it('anterior programada: el día siguiente a la suya', () => {
      expect(vigenciaPrecargada(v('C', '2026-12-01', true), HOY)).toBe('2026-12-02');
    });
    it('la precarga siempre pasa la guarda', () => {
      for (const vd of ['2026-01-01', '2026-11-18', HOY, '2026-11-20', '2027-03-01']) {
        expect(rechazoVigenciaNueva(v('C', vd, true), vigenciaPrecargada(v('C', vd, true), HOY))).withContext(vd).toBeNull();
      }
    });
  });

  describe('esProgramada', () => {
    it('vigenciaDesde posterior a hoy → programada; hoy o antes → no', () => {
      expect(esProgramada(v('A', '2026-11-19', true), '2026-11-18')).toBeTrue();
      expect(esProgramada(v('A', '2026-11-18', true), '2026-11-18')).toBeFalse();
      expect(esProgramada(v('A', '2026-10-01', true), '2026-11-18')).toBeFalse();
    });
  });

  describe('intervalosDeVigencia', () => {
    it('el fin sale de la sucesora; sin ella, de la baja; activa y sin sucesora, no tiene', () => {
      const baja = v('B', '2026-01-01', false, null, '2026-04-01T10:00:00.000Z');
      expect([...intervalosDeVigencia([...BASE, baja])]).toEqual([
        ['V1', { inicio: '2026-01-01', fin: '2026-06-01' }],
        ['V2', { inicio: '2026-06-01', fin: '2026-03-01' }],
        ['V3', { inicio: '2026-03-01', fin: null }],
        ['B', { inicio: '2026-01-01', fin: '2026-04-01' }],
      ]);
    });

    it('coincide con vigentesEnFecha en los bordes de cada versión', () => {
      const intervalos = intervalosDeVigencia(BASE);
      for (const fecha of ['2025-12-31', '2026-01-01', '2026-02-28', '2026-03-01', '2026-05-31', '2026-06-01', '2026-06-02']) {
        const rigen = BASE.filter(({ idTarifa }) => {
          const { inicio, fin } = intervalos.get(idTarifa)!;
          return inicio <= fecha && (fin === null || fecha < fin);
        });
        expect(ids(rigen).sort()).toEqual(ids(vigentesEnFecha(BASE, fecha)).sort());
      }
    });
  });

  describe('0.8 — por qué devolverle activo a la anterior no cancela una programada', () => {
    it('una anterior activa con sucesora sigue terminando en la vigenciaDesde de la sucesora', () => {
      const anterior = v('A', '2026-01-01', true);    // "reactivada" a mano
      const programada = v('B', '2027-01-01', false, 'A', '2026-11-18');
      const versiones = [anterior, programada];
      expect(ids(vigentesEnFecha(versiones, '2026-12-31'))).toEqual(['A']);
      expect(ids(vigentesEnFecha(versiones, '2027-01-01'))).toEqual([]);
    });
  });

  describe('lineaVigenteHoy y los textos de la marca (bloque 1b)', () => {
    const HOY = '2026-11-18';
    const A = v('A', '2026-01-01', false, null, '2026-12-01');
    const B = v('B', '2026-12-01', true, 'A');

    it('cabeza que ya rige: se muestra la cabeza, sin marca', () => {
      const c = v('C', '2026-11-18', true);
      expect(lineaVigenteHoy([c], c, HOY)).toEqual({ vigenteHoy: c, cabeza: c, marca: null });
    });

    it('cabeza programada con anterior rigiendo: se muestra la anterior, marca "Programada desde"', () => {
      const l = lineaVigenteHoy([A, B], B, HOY);
      expect(l.vigenteHoy.idTarifa).toBe('A');
      expect(l.cabeza.idTarifa).toBe('B');
      expect(l.marca).toEqual({ tipo: 'programada', desde: '2026-12-01', texto: 'Programada desde 01/12/2026' });
    });

    it('única versión futura: se muestra la cabeza, marca "Rige desde"', () => {
      const f = v('F', '2027-01-05', true);
      const l = lineaVigenteHoy([f], f, HOY);
      expect(l.vigenteHoy).toBe(f);
      expect(l.marca?.tipo).toBe('rigeDesde');
      expect(l.marca?.texto).toBe('Rige desde 05/01/2027');
    });

    it('una bifurcación no mezcla ramas: cada cabeza ve su propia cadena', () => {
      const P = v('P', '2026-01-01', false, null, '2026-02-01');
      const H1 = v('H1', '2026-02-01', true, 'P');
      const H2 = v('H2', '2026-12-01', true, 'P');
      expect(lineaVigenteHoy([P, H1, H2], H1, HOY).marca).toBeNull();
      expect(lineaVigenteHoy([P, H1, H2], H2, HOY).vigenteHoy.idTarifa).toBe('P');
    });

    it('el aviso del form sólo aparece con "Programada desde"', () => {
      expect(avisoEncadenaSobreProgramada(lineaVigenteHoy([A, B], B, HOY).marca)).toContain('01/12/2026');
      const f = v('F', '2027-01-05', true);
      expect(avisoEncadenaSobreProgramada(lineaVigenteHoy([f], f, HOY).marca)).toBeNull();
      expect(avisoEncadenaSobreProgramada(null)).toBeNull();
    });

    it('motivo de la baja: sólo con la cabeza programada', () => {
      expect(motivoSinBajaProgramada(B, HOY)).toBe('Tiene una versión programada desde el 01/12/2026: hay que esperar a que rija.');
      expect(motivoSinBajaProgramada(v('C', '2026-11-18', true), HOY)).toBeNull();
    });
  });
});
