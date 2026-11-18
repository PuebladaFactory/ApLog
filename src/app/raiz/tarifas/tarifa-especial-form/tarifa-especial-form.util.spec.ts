import {
  decidirCambioDeGeneral, fechaEfectivaVigencia, hayValoresCargados, huellaSinVigencia,
} from './tarifa-especial-form.util';
import { vigentesEnFecha, VersionConVigencia } from 'src/app/shared/utils/vigencia-tarifa.util';

describe('tarifa-especial-form.util (frente vigencia de tarifas, decisión 19)', () => {

  describe('fechaEfectivaVigencia', () => {
    it('vacía cuenta como hoy', () => {
      expect(fechaEfectivaVigencia(null, '2026-11-18')).toBe('2026-11-18');
      expect(fechaEfectivaVigencia('', '2026-11-18')).toBe('2026-11-18');
      expect(fechaEfectivaVigencia(undefined, '2026-11-18')).toBe('2026-11-18');
    });

    it('con fecha, la fecha (recortada al día)', () => {
      expect(fechaEfectivaVigencia('2026-12-01', '2026-11-18')).toBe('2026-12-01');
      expect(fechaEfectivaVigencia('2026-12-01T00:00:00', '2026-11-18')).toBe('2026-12-01');
    });
  });

  describe('la General que gobierna el form, por fecha', () => {
    // La de demo al 18/11/2026: la del 01/11 rige y la del 20/11 está programada.
    const G1: VersionConVigencia = { idTarifa: 'G1', vigenciaDesde: '2026-11-01', activo: false, versionAnteriorId: null, fechaActualizacion: '2026-11-20' };
    const G2: VersionConVigencia = { idTarifa: 'G2', vigenciaDesde: '2026-11-20', activo: true, versionAnteriorId: 'G1' };
    const generalA = (vigencia: string | null) => vigentesEnFecha([G1, G2], fechaEfectivaVigencia(vigencia, '2026-11-18'))[0]?.idTarifa ?? null;

    it('fecha vacía (el admin): la vigente hoy, no la cabeza programada', () => {
      expect(generalA(null)).toBe('G1');
    });

    it('el 19/11 la del 01/11; el 20/11 la programada', () => {
      expect(generalA('2026-11-19')).toBe('G1');
      expect(generalA('2026-11-20')).toBe('G2');
    });

    it('antes de la primera versión: ninguna', () => {
      expect(generalA('2026-10-31')).toBeNull();
    });
  });

  describe('hayValoresCargados', () => {
    const original = { nombre: '', adicionalAcompaniante: 0, vigenciaDesde: null };
    const huella = huellaSinVigencia(original);

    it('alta sin tocar nada: no', () => {
      expect(hayValoresCargados(false, { ...original }, huella)).toBeFalse();
    });

    it('alta: cambiar sólo la fecha no cuenta', () => {
      expect(hayValoresCargados(false, { ...original, vigenciaDesde: '2026-12-01' }, huella)).toBeFalse();
    });

    it('alta con algo cargado: sí', () => {
      expect(hayValoresCargados(false, { ...original, nombre: 'Nueva' }, huella)).toBeTrue();
    });

    it('alta: marcar una categoría cambia la forma del valor y cuenta', () => {
      const conCategoria = { ...original, secciones: [{ categorias: [{ valor: 0 }] }] };
      const sinCategoria = { ...original, secciones: [{ categorias: [{}] }] };
      expect(hayValoresCargados(false, conCategoria, huellaSinVigencia(sinCategoria))).toBeTrue();
    });

    it('versión nueva: siempre, aunque no se haya tocado nada', () => {
      expect(hayValoresCargados(true, { ...original }, huella)).toBeTrue();
    });
  });

  describe('decidirCambioDeGeneral', () => {
    it('sin General a la fecha → sinGeneral, haya o no valores', () => {
      expect(decidirCambioDeGeneral('G1', null, false)).toBe('sinGeneral');
      expect(decidirCambioDeGeneral('G1', null, true)).toBe('sinGeneral');
    });

    it('la misma General → misma, haya o no valores', () => {
      expect(decidirCambioDeGeneral('G1', 'G1', false)).toBe('misma');
      expect(decidirCambioDeGeneral('G1', 'G1', true)).toBe('misma');
    });

    it('otra General: rearma sin valores, confirma con valores', () => {
      expect(decidirCambioDeGeneral('G1', 'G2', false)).toBe('rearmar');
      expect(decidirCambioDeGeneral('G1', 'G2', true)).toBe('confirmar');
    });
  });
});
