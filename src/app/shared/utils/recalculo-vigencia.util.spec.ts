import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { Tarifa } from 'src/app/interfaces/tarifa';
import {
  componerValores, ladoLibre, mensajeExclusionRecalculo, planDeLados, refReapuntada, textoLogRecalculo,
} from './recalculo-vigencia.util';
import { VersionConVigencia, versionDelLinajeEnFecha } from './vigencia-tarifa.util';
import { op } from './cierre-op.fixtures';

/** Linaje de prueba: V1 (desde 01/01) reemplazada por V2 (desde 01/03). */
const V1: VersionConVigencia = { idTarifa: 'V1', vigenciaDesde: '2026-01-01', activo: false, versionAnteriorId: null, fechaActualizacion: '2026-03-01' };
const V2: VersionConVigencia = { idTarifa: 'V2', vigenciaDesde: '2026-03-01', activo: true, versionAnteriorId: 'V1' };
const LINAJE = new Set(['V1', 'V2']);
const enFecha = (versiones: VersionConVigencia[]) => (fecha: string) => versionDelLinajeEnFecha(versiones, fecha);

function ref(idTarifa: string, nivel: RefTarifaAplicada['nivel'] = 'general', categoria = 1, nombreCategoria = 'Chico'): RefTarifaAplicada {
  return { idTarifa, nivel, nombreTarifa: 'T', seccion: 1, nombreSeccion: 'Única', categoria, nombreCategoria };
}

/** Operación del 10/03 (rige V2). */
function operacion(cambios: Partial<Operacion>): Operacion {
  return op({ fecha: '2026-03-10', ...cambios });
}

describe('recalculo-vigencia.util (frente vigencia de tarifas, bloque 3)', () => {

  describe('planDeLados', () => {
    it('0.4 — una Especial que toca un solo lado: sólo ese lado', () => {
      const o = operacion({ tarifaAplicadaCliente: ref('V1', 'especial'), tarifaAplicadaChofer: ref('G', 'general') });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toEqual({ lados: ['cliente'], idNuevo: 'V2' });
    });

    it('0.4 — una General con el otro lado en otro linaje: sólo el lado de la General', () => {
      const o = operacion({ tarifaAplicadaCliente: ref('OTRA', 'especial'), tarifaAplicadaChofer: ref('V1', 'general') });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toEqual({ lados: ['chofer'], idNuevo: 'V2' });
    });

    it('una Personalizada (define los dos lados con la misma referencia): los dos', () => {
      const r = ref('V1', 'personalizada');
      const o = operacion({ tarifaAplicadaCliente: r, tarifaAplicadaChofer: r });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toEqual({ lados: ['cliente', 'chofer'], idNuevo: 'V2' });
    });

    it('lado a recalcular no libre (proforma o liquidado) → ladoNoLibre', () => {
      const base = { tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('G') };
      const enProforma = operacion({ ...base, estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: true, chofer: false } } });
      const liquidado = operacion({ ...base, estado: { ciclo: 'cerrada', liquidacion: { cliente: true, chofer: false }, proforma: { cliente: false, chofer: false } } });
      expect(planDeLados(enProforma, LINAJE, enFecha([V1, V2]))).toEqual({ excluida: 'ladoNoLibre' });
      expect(planDeLados(liquidado, LINAJE, enFecha([V1, V2]))).toEqual({ excluida: 'ladoNoLibre' });
    });

    it('el otro lado no libre no excluye: sólo cuentan los lados que se recalculan', () => {
      const o = operacion({
        tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('G'),
        estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: true }, proforma: { cliente: false, chofer: true } },
      });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toEqual({ lados: ['cliente'], idNuevo: 'V2' });
    });

    it('linaje ambiguo (dos versiones rigen en op.fecha) → linajeAmbiguo', () => {
      // V3 retrodatada sobre V2 (anterior a la guarda): V1 y V3 se solapan en marzo.
      const v2 = { ...V2, activo: false, fechaActualizacion: '2026-02-01' };
      const V3: VersionConVigencia = { idTarifa: 'V3', vigenciaDesde: '2026-02-01', activo: true, versionAnteriorId: 'V2' };
      const versiones = [{ ...V1, fechaActualizacion: '2026-06-01' }, { ...v2, vigenciaDesde: '2026-06-01' }, V3];
      const o = operacion({ tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('G') });
      expect(planDeLados(o, new Set(['V1', 'V2', 'V3']), enFecha(versiones))).toEqual({ excluida: 'linajeAmbiguo' });
    });

    it('sin versión en op.fecha → sinVersionEnFecha', () => {
      const o = op({ fecha: '2025-12-01', tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('G') });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toEqual({ excluida: 'sinVersionEnFecha' });
    });

    it('ya alineada (las referencias apuntan a la versión de op.fecha) → null, aunque el lado no esté libre', () => {
      const o = operacion({
        tarifaAplicadaCliente: ref('V2'), tarifaAplicadaChofer: ref('V2'),
        estado: { ciclo: 'cerrada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } },
      });
      expect(planDeLados(o, LINAJE, enFecha([V1, V2]))).toBeNull();
      // Una operación de enero sigue en V1: también alineada.
      expect(planDeLados(op({ fecha: '2026-01-10', tarifaAplicadaCliente: ref('V1'), tarifaAplicadaChofer: ref('G') }), LINAJE, enFecha([V1, V2]))).toBeNull();
    });

    it('sin ningún lado en el linaje, o eventual → null', () => {
      expect(planDeLados(operacion({ tarifaAplicadaCliente: ref('A'), tarifaAplicadaChofer: ref('B') }), LINAJE, enFecha([V1, V2]))).toBeNull();
      const eventual = operacion({ tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, datosTarifaEventual: {} as any });
      expect(planDeLados(eventual, LINAJE, enFecha([V1, V2]))).toBeNull();
    });
  });

  describe('refReapuntada', () => {
    function version(categorias: { orden: number; nombre: string }[], nombreSeccion: string | null = 'Única'): Tarifa {
      return { idTarifa: 'V2', nombre: 'General 2026', secciones: [{ orden: 1, nombre: nombreSeccion, categorias }] } as unknown as Tarifa;
    }

    it('misma sección y categoría: re-apunta el id y toma las etiquetas de la versión nueva', () => {
      expect(refReapuntada(ref('V1'), version([{ orden: 1, nombre: 'Chico' }]))).toEqual({
        idTarifa: 'V2', nivel: 'general', nombreTarifa: 'General 2026', seccion: 1, nombreSeccion: 'Única', categoria: 1, nombreCategoria: 'Chico',
      });
    });

    it('categoría reordenada (el mismo orden cae en otra categoría) → null: rechaza, no busca por nombre', () => {
      // 'Chico' pasó al orden 2 y en el 1 quedó 'Grande'. Con sólo el orden se
      // recalcularía con el valor de 'Grande'; tampoco se re-resuelve a orden 2.
      const reordenada = version([{ orden: 1, nombre: 'Grande' }, { orden: 2, nombre: 'Chico' }]);
      expect(refReapuntada(ref('V1'), reordenada)).toBeNull();
    });

    it('categoría ausente, o sección renombrada → null', () => {
      expect(refReapuntada(ref('V1'), version([{ orden: 7, nombre: 'Chico' }]))).toBeNull();
      expect(refReapuntada(ref('V1'), version([{ orden: 1, nombre: 'Chico' }], 'Otra'))).toBeNull();
    });

    it('sección sin nombre en la referencia (documentos viejos): sólo exige el orden de la sección', () => {
      const vieja = { ...ref('V1'), nombreSeccion: null };
      expect(refReapuntada(vieja, version([{ orden: 1, nombre: 'Chico' }], null))?.idTarifa).toBe('V2');
    });
  });

  describe('ladoLibre', () => {
    it('libre sólo con proforma y liquidación del lado en falso', () => {
      const o = op({ estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: true }, proforma: { cliente: false, chofer: false } } });
      expect(ladoLibre(o, 'cliente')).toBeTrue();
      expect(ladoLibre(o, 'chofer')).toBeFalse();
    });
  });

  describe('componerValores', () => {
    const guardado: Valores = {
      cliente: { acompValor: 1, kmAdicional: 2, tarifaBase: 3, aCobrar: 6, adExtraValor: 0 },
      chofer: { acompValor: 10, kmAdicional: 20, tarifaBase: 30, aPagar: 60, adExtraValor: 0 },
    };
    const recalculado: Valores = {
      cliente: { acompValor: 100, kmAdicional: 200, tarifaBase: 300, aCobrar: 600, adExtraValor: 0 },
      chofer: { acompValor: 1000, kmAdicional: 2000, tarifaBase: 3000, aPagar: 6000, adExtraValor: 0 },
    };

    it('el lado que no se recalcula conserva lo guardado (0.5)', () => {
      expect(componerValores(guardado, recalculado, ['cliente'])).toEqual({ cliente: recalculado.cliente, chofer: guardado.chofer });
      expect(componerValores(guardado, recalculado, ['chofer'])).toEqual({ cliente: guardado.cliente, chofer: recalculado.chofer });
      expect(componerValores(guardado, recalculado, ['cliente', 'chofer'])).toEqual(recalculado);
    });

    it('no comparte objetos con las entradas', () => {
      const r = componerValores(guardado, recalculado, ['cliente']);
      expect(r.chofer).not.toBe(guardado.chofer);
      expect(r.cliente).not.toBe(recalculado.cliente);
    });
  });

  describe('textos', () => {
    it('textoLogRecalculo: "Recálculo por vigencia: <tarifa> desde dd/mm/aaaa"', () => {
      expect(textoLogRecalculo('General', '2026-03-01')).toBe('Recálculo por vigencia: General desde 01/03/2026');
    });

    it('mensajeExclusionRecalculo: el motivo y el detalle', () => {
      expect(mensajeExclusionRecalculo(101, 'noCalculable', 'la categoría Chico cambió en la versión nueva'))
        .toBe('La operación 101 no se recalcula: no se pudieron calcular los valores con la versión nueva (la categoría Chico cambió en la versión nueva).');
    });
  });
});
