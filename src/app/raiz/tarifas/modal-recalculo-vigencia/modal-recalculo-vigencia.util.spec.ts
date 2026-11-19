import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { AlcanceRecalculo, OpRecalculable } from 'src/app/interfaces/recalculo-vigencia';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';
import {
  alcanceRestante, badgesDe, filasRecalculo, resumenMotivosRecalculo, subtituloRecalculo, sumaDiferencias,
  textoAviso, textoEventuales, tituloRecalculo,
} from './modal-recalculo-vigencia.util';

const ref = (idTarifa: string, nombreTarifa = 'TASA-GBA'): RefTarifaAplicada =>
  ({ idTarifa, nivel: 'personalizada', nombreTarifa, seccion: 0, nombreSeccion: null, categoria: 0, nombreCategoria: 'Mini' });

function item(id: string, cambios: Partial<OpRecalculable> = {}): OpRecalculable {
  return {
    op: { ...op({ idOperacion: id, numeroOperacion: 3000 + Number(id.replace(/\D/g, '') || 0) }), id } as ConId<Operacion>,
    lados: [
      { lado: 'cliente', refActual: ref('V1'), refNueva: ref('V2'), totalActual: 1000, totalNuevo: 1100 },
      { lado: 'chofer', refActual: ref('V1'), refNueva: ref('V2'), totalActual: 800, totalNuevo: 850 },
    ],
    avisos: [],
    contraparteEnLiquidacion: null,
    ...cambios,
  };
}

const VIGENCIAS: Record<string, string> = { V1: '2026-05-14', V2: '2026-11-19' };
const vigenciaDe = (id: string) => VIGENCIAS[id] ?? null;

describe('modal-recalculo-vigencia.util (frente vigencia de tarifas, bloque 4)', () => {

  describe('filasRecalculo', () => {
    it('una fila por operación, con cada lado de versión a versión y los montos', () => {
      const [fila] = filasRecalculo([item('op1')], vigenciaDe);
      expect(fila.id).toBe('op1');
      expect(fila.fecha).toBe('10/11/2026');
      expect(fila.cliente).toBe('Cliente');
      expect(fila.chofer).toBe('Pérez Juan');
      expect(fila.lados).toEqual([
        { lado: 'Cliente', de: 'TASA-GBA desde 14/05/2026', a: 'TASA-GBA desde 19/11/2026', actual: 1000, nuevo: 1100, diferencia: 100 },
        { lado: 'Chofer', de: 'TASA-GBA desde 14/05/2026', a: 'TASA-GBA desde 19/11/2026', actual: 800, nuevo: 850, diferencia: 50 },
      ]);
    });

    it('una versión que no está en el linaje se nombra sin fecha', () => {
      const [fila] = filasRecalculo([item('op1', { lados: [{ lado: 'cliente', refActual: ref('X'), refNueva: ref('V2'), totalActual: 1, totalNuevo: 1 }] })], vigenciaDe);
      expect(fila.lados[0].de).toBe('TASA-GBA');
    });
  });

  describe('badges de los avisos', () => {
    it('otroLadoDesfasado y comisionLiquidada', () => {
      expect(badgesDe(item('op1', { avisos: ['otroLadoDesfasado', 'comisionLiquidada'] })).map(b => b.texto)).toEqual([
        'el otro lado no coincide con su tarifa: no se toca',
        'la comisión del vendedor ya se liquidó: queda un ajuste para su próxima liquidación',
      ]);
    });

    it('contraparteEnLiquidacion en un borrador (numeroInterno null): se lee bien sin número', () => {
      const texto = textoAviso('contraparteEnLiquidacion', { idInfLiq: 'l1', numeroInterno: null, estado: 'borrador' });
      expect(texto).toBe('se actualiza el total de referencia de un borrador de liquidación');
      expect(texto).not.toContain('null');
    });

    it('contraparteEnLiquidacion emitido o facturado: con número y estado', () => {
      expect(textoAviso('contraparteEnLiquidacion', { idInfLiq: 'l1', numeroInterno: '0001-00000012', estado: 'facturado' }))
        .toBe('se actualiza el total de referencia del informe 0001-00000012 (facturado)');
      expect(textoAviso('contraparteEnLiquidacion', { idInfLiq: 'l1', numeroInterno: null, estado: 'emitido' }))
        .toBe('se actualiza el total de referencia de un informe emitido, sin número');
    });
  });

  it('resumenMotivosRecalculo: en el orden de las etiquetas, sólo los que hay', () => {
    expect(resumenMotivosRecalculo({ inconsistente: 1, ladoNoLibre: 2 })).toBe(
      '2 un lado a recalcular está en una proforma o liquidado · 1 el estado de la operación no coincide con el de sus InformeOp',
    );
    expect(resumenMotivosRecalculo({})).toBe('');
  });

  it('sumaDiferencias: por lado', () => {
    expect(sumaDiferencias([item('op1'), item('op2')])).toEqual({ cliente: 200, chofer: 100 });
  });

  it('alcanceRestante: saca las procesadas y deja las demás (y las excluidas) como estaban', () => {
    const alcance = {
      abiertas: [item('a1'), item('a2')], cerradas: [item('c1')], excluidas: [], excluidasPorMotivo: {},
      idsLinaje: [], nombreTarifa: '', desde: '', eventualesConAcompaniante: 0, leidas: 3,
    } as AlcanceRecalculo;
    const r = alcanceRestante(alcance, new Set(['a1', 'c1']));
    expect(r.abiertas.map(x => x.op.idOperacion)).toEqual(['a2']);
    expect(r.cerradas).toEqual([]);
    expect(r.leidas).toBe(3);
  });

  it('título y subtítulo: alinear desde una fecha; las versiones posteriores se nombran', () => {
    expect(tituloRecalculo('TASA-GBA', '2026-11-19')).toBe('Alinear operaciones con TASA-GBA desde 19/11/2026');
    expect(subtituloRecalculo('2026-11-19', ['2026-05-14', '2026-11-19']))
      .toBe('Cada operación queda con la versión de esta tarifa que rige en su fecha.');
    expect(subtituloRecalculo('2026-05-14', ['2026-05-14', '2026-11-19', '2026-12-01']))
      .toBe('Cada operación queda con la versión de esta tarifa que rige en su fecha: incluye las versiones desde 19/11/2026, 01/12/2026.');
  });

  it('textoEventuales: null sin eventuales; dice que las afecta si se recalculan, no que estén mal ni que el panel las toque', () => {
    expect(textoEventuales(0)).toBeNull();
    const t = textoEventuales(3)!;
    expect(t).toContain('3 operaciones eventuales del rango tienen acompañante');
    expect(t).toContain('si en algún momento se recalculan');
    expect(t).toContain('No quiere decir que hoy estén mal, y este panel no las toca.');
    expect(textoEventuales(1)).toContain('1 operación eventual del rango tiene acompañante');
  });
});
