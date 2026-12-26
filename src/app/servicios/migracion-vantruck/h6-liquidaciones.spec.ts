import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { InformeLiqNuevo, InformeLiqSnapshot } from 'src/app/interfaces/informe-liq-nuevo';
import { ResultadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { Operacion } from 'src/app/interfaces/operacion';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { crearDobleDb } from 'src/app/servicios/informes-liq/doble-db.fixtures';
import { InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { StorageArchivosService } from 'src/app/servicios/storage-archivos/storage-archivos.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { MAX_PROBLEMAS } from './h5-verificacion.util';
import { CONCEPTO_DIFERENCIA } from './h6-diferencias.util';
import { columnasConNombreNuevo, descuentosConSigno, periodoDe } from './h6-lectura.util';
import { AHORA, escenario, Escenario, liqVieja } from './h6-liquidaciones.fixtures';
import { InformeConDiferencias, prepararLiquidaciones } from './h6-liquidaciones.service';
import { problemasDeCierre, problemasDeInformesOp, problemasDeTotales } from './h6-plata.util';
import { USUARIO_MIGRACION } from './h6-revertidos.util';
import { aplicar, Doc, lector } from './h9-h2-legajos.fixtures';
import { problemasDelPlan } from './validacion-plan.util';

type Cambio = (e: Escenario) => void;

const preparar = (e: Escenario, ahora = AHORA) => prepararLiquidaciones(lector(e.b), async () => e.mapeo, ahora);

async function plan(cambiar: Cambio = () => {}) {
  const e = await escenario();
  cambiar(e);
  return { e, p: await preparar(e) };
}

/** Aplica el plan, sin bloqueos y verificado. */
async function correr(cambiar: Cambio = () => {}) {
  const { e, p } = await plan(cambiar);
  expect(p.bloqueos).toEqual([]);
  expect(problemasDelPlan(p.escrituras)).toEqual([]);
  aplicar(e.b, p.escrituras);
  expect(await p.verificar()).toEqual([]);
  return {
    e, p, informe: p.informe as InformeConDiferencias,
    inf: (id: string, lado: 'cliente' | 'chofer') => e.b['informesOp'][`mig_infop_${id}_${lado}`] as unknown as InformeOpNuevo,
    liq: (id: string) => e.b['informesLiq'][`mig_infliq_${id}`] as unknown as InformeLiqNuevo,
    snapshot: (id: string) => e.b['informesLiqSnapshots'][`mig_infliq_${id}`] as unknown as InformeLiqSnapshot,
  };
}

const bloqueos = async (cambiar: Cambio) => (await plan(cambiar)).p.bloqueos.join('\n');
const avisos = async (cambiar: Cambio) => (await correr(cambiar)).p.avisos.join('\n');
const enLiq = (id: string, cambios: Doc): Cambio => ({ b }) => { Object.assign(b['resumenLiq'][id], cambios); };
const valoresDe = (e: Escenario, id: string) => e.b['resumenLiq'][id]['valores'] as Record<string, number>;

describe('H6 — InformeOp y liquidaciones', () => {
  describe('InformeOp (4.9)', () => {
    it('un par por operación no abierta, con sus punteros; la abierta queda igual', async () => {
      const { e, p, inf } = await correr();
      expect(p.conteos).toEqual({
        informesOp: 20, informesOpActivos: 5, informesOpEnProforma: 2, informesOpLiquidados: 13, informesOpBloqueados: 2,
        liquidaciones: 7, emitidas: 6, borradores: 1, revertidas: 0, operacionesConPunteros: 10, referenciasInexistentes: 0,
        conDescuentosInvertidos: 1, conRenglonDeDiferencia: 0, conColumnaAcompRenombrada: 0, cobradas: 1, eliminadosDeUnaCorridaAnterior: 0,
      });
      expect(e.b['operaciones']['o7']['informeOpCliente']).toBe('');
      expect(e.b['operaciones']['o1']['informeOpChofer']).toBe('mig_infop_o1_chofer');
      const cliente = inf('o1', 'cliente');
      expect(cliente.contraParte).toEqual({ idInfOp: 'mig_infop_o1_chofer', monto: 930, entidad: inf('o1', 'chofer').entidad });
      expect(cliente.valores).toEqual({ tarifaBase: 1100, acompaniante: 0, kmMonto: 50, adExtra: 25.5, total: 1175.5, tarifaBaseManual: null });
      expect('idInfOp' in cliente || 'id' in cliente).toBeFalse();
    });

    it('de proveedor, eventual, con multiplicador, con base manual y con multiplicador 0', async () => {
      const { inf } = await correr();
      expect([inf('o10', 'chofer').tipo, inf('o10', 'chofer').entidad.id, inf('o10', 'chofer').datosOperacion.chofer.id]).toEqual(['proveedor', 'p1', 'ch2']);
      expect([inf('o10', 'cliente').valores.tarifaBase, inf('o10', 'cliente').valores.total]).toEqual([1650, 1725.5]);
      expect(inf('o6', 'cliente').datosOperacion.tarifaAplicada).toBeNull();
      expect(inf('o6', 'cliente').datosOperacion.datosEventual).toEqual({ concepto: 'flete', valor: 5000 });
      expect(inf('o11', 'cliente').valores.tarifaBaseManual).toBe(5000);
      expect(inf('o12', 'cliente').valores.total).toBe(0);
    });

    it('estado, liquidación y bloqueo de cada uno', async () => {
      const { inf } = await correr();
      const de = (id: string, lado: 'cliente' | 'chofer') => [inf(id, lado).estado, inf(id, lado).idInfLiq, inf(id, lado).bloqueadoPorContraparte];
      expect(de('o1', 'cliente')).toEqual(['liquidado', 'mig_infliq_cl2', false]);
      expect(de('o1', 'chofer')).toEqual(['liquidado', 'mig_infliq_ch2', false]);
      expect(de('o3', 'chofer')).toEqual(['activo', null, false]);
      expect(de('o5', 'chofer')).toEqual(['proforma', 'mig_infliq_pf1', false]);
      expect(de('o5', 'cliente')).toEqual(['activo', null, true]);
      expect(de('o11', 'cliente')).toEqual(['liquidado', 'mig_infliq_cl2', true]);
      expect(de('o6', 'cliente')).toEqual(['activo', null, false]);
    });

    it('un total que no es el de la operación, bloquea', async () => {
      expect(await bloqueos(({ b }) => {
        const valores = b['operaciones']['o6']['valoresNuevos'] as Record<string, Record<string, number>>;
        valores['cliente']['aCobrar'] += 0.02;
      })).toContain('El total de su InformeOp del lado cliente no es su aCobrar: 1 operación(es) (o6)');
    });
  });

  describe('liquidaciones (4.10)', () => {
    it('emitida: el documento entero', async () => {
      const { liq, inf } = await correr();
      expect(liq('cl1')).toEqual({
        tipo: 'cliente', entidad: inf('o2', 'cliente').entidad, estado: 'emitido', numeroInterno: 'LQCL-0001',
        fechaCreacion: '2025-07-02', fechaEmision: '2025-07-02', periodo: { anio: 2025, mes: 3, tramo: 'mes' }, periodoClave: '2025-03',
        // En orden de numeroOperacion, no en el que venían.
        informesOp: liq('cl1').informesOp, cantidadOperaciones: 2,
        valores: { totalTarifaBase: 2200, totalAcompaniante: 0, totalKmMonto: 100, totalAdExtra: 51, descuentoTotal: 0, total: 2351, totalContraParte: 1760 },
        descuentos: [], columnas: ['Fecha', 'A Cobrar'], observaciones: 'nota',
        valoresFinancieros: { total: 2351, totalCobrado: 0, totalAjustado: 0, saldo: 2351 }, estadoFinanciero: 'pendiente',
        facturaUrl: null, factura: null, reversion: null, anulacion: null,
      } as unknown as InformeLiqNuevo);
    });

    it('sus InformeOp van en orden de numeroOperacion', async () => {
      const { e, liq, inf } = await correr();
      const numeros = liq('cl2').informesOp.map(id => e.b['operaciones'][(e.b['informesOp'][id] as unknown as InformeOpNuevo).idOperacion]['numeroOperacion'] as number);
      expect(numeros.length).toBe(5);
      expect(numeros).toEqual([...numeros].sort((a, b) => a - b));
      expect(inf('o1', 'cliente').idInfLiq).toBe('mig_infliq_cl2');
    });

    it('borrador: sin número ni emisión, y pendiente', async () => {
      const { liq } = await correr();
      const l = liq('pf1');
      expect([l.estado, l.numeroInterno, l.fechaEmision, l.estadoFinanciero, l.periodo.tramo]).toEqual(['borrador', null, null, 'pendiente', '2q']);
    });

    it('descuentos: el que suma queda; el que resta se invierte, sin -0', async () => {
      const { liq } = await correr();
      expect(liq('ch2').descuentos).toEqual([{ concepto: 'gasoil', valor: -100 }]);
      expect(liq('ch3').descuentos).toEqual([{ concepto: 'gasoil', valor: -50 }, { concepto: 'nada', valor: 0 }]);
      expect(Object.is(liq('ch3').descuentos[1].valor, 0)).toBeTrue();
      expect(liq('ch3').valores.descuentoTotal).toBe(-50);
      const v = liq('ch3').valores;
      expect(v.totalTarifaBase + v.totalAcompaniante + v.totalKmMonto + v.totalAdExtra + v.descuentoTotal).toBe(v.total);
    });

    it('la fórmula se prueba con los subtotales viejos, después con los nuevos, y si no queda como estaba', () => {
      const d = [{ concepto: 'x', valor: 10 }];
      expect(descuentosConSigno(d, 90, 100, 0).formula).toBe('resta');
      expect(descuentosConSigno(d, 110, 100, 120)).toEqual({ descuentos: d, formula: 'suma' });
      expect(descuentosConSigno(d, 90, 500, 100).descuentos[0].valor).toBe(-10);
      expect(descuentosConSigno(d, 90, 500, 600)).toEqual({ descuentos: d, formula: 'ninguna' });
    });

    describe('el renglón de diferencia (RD32)', () => {
      it('la que no cierra conserva su total y lleva el renglón al final, a favor y en contra', async () => {
        const { p, liq, informe } = await correr(e => {
          valoresDe(e, 'cl1')['total'] += 1000;
          valoresDe(e, 'ch2')['total'] -= 700.5;
        });
        expect(liq('cl1').descuentos).toEqual([{ concepto: CONCEPTO_DIFERENCIA, valor: 1000 }]);
        expect([liq('cl1').valores.total, liq('cl1').valores.descuentoTotal, liq('cl1').valoresFinancieros.saldo]).toEqual([3351, 1000, 3351]);
        expect(liq('ch2').descuentos).toEqual([{ concepto: 'gasoil', valor: -100 }, { concepto: CONCEPTO_DIFERENCIA, valor: -700.5 }]);
        expect(liq('ch2').valores.descuentoTotal).toBe(-800.5);
        expect(p.conteos['conRenglonDeDiferencia']).toBe(2);
        expect(p.avisos.join('\n')).toContain('lleva un renglón más, con la diferencia (RD32): 2 liquidación(es)');
        // Los renglones que ya tenía, sin el nuevo.
        expect(informe.descuentosSinFormula).toEqual([{ liquidacion: 'LQCH-0002 (ch2)', descuentos: [-100] }]);
      });

      it('un borrador también; la que cierra, o difiere en menos de un centavo, no', async () => {
        const { liq } = await correr(e => {
          (e.b['proforma']['pf1']['valores'] as Record<string, number>)['total'] += 10;
          valoresDe(e, 'cl1')['total'] += 0.004;
        });
        expect(liq('pf1').descuentos).toEqual([{ concepto: CONCEPTO_DIFERENCIA, valor: 10 }]);
        expect(liq('cl1').descuentos).toEqual([]);
        expect(liq('cl2').descuentos).toEqual([]);
      });

      it('una revertida que no cierra no lo lleva', async () => {
        const { p, liq } = await correr(e => {
          e.b['resumenLiq']['vieja'] = { ...structuredClone(e.b['resumenLiq']['ch2']), numeroInterno: 'LQCH-0008', idInfLiq: 5, fecha: '2025-07-01' };
          valoresDe(e, 'vieja')['total'] += 50;
        });
        expect(liq('vieja').estado).toBe('revertido');
        expect(liq('vieja').descuentos).toEqual([{ concepto: 'gasoil', valor: -100 }]);
        expect(p.avisos.join('\n')).toContain('Está revertida y sus valores viejos no cierran');
      });

      it('el control de cierre: vigentes sí, revertidas no', () => {
        const doc = (estado: string, total: number, descuentoTotal = -10) => ({
          id: 'x', data: { estado, descuentos: [{ concepto: 'a', valor: -10 }], valores: { totalTarifaBase: 100, totalAcompaniante: 0, totalKmMonto: 0, totalAdExtra: 0, descuentoTotal, total } },
        });
        expect(problemasDeCierre([doc('emitido', 90.01)])).toEqual([]);
        expect(problemasDeCierre([doc('emitido', 90.02)]).join()).toContain('no dan su total');
        expect(problemasDeCierre([doc('borrador', 90, 0)]).join()).toContain('Su descuentoTotal no es');
        expect(problemasDeCierre([doc('revertido', 5)])).toEqual([]);
      });
    });

    describe('de dónde sale la diferencia', () => {
      const fila = (idOperacion: unknown, total: unknown): Doc => ({ idOperacion, fecha: '2025-03-04', valores: { total } });

      it('compara con la fila de su tipo: la que difiere, la que no tiene fila y la que no existe', async () => {
        const { informe, inf } = await correr(e => {
          const { b, legados } = e;
          (b['resumenLiq']['cl1']['operaciones'] as number[]).push(77);
          valoresDe(e, 'cl1')['total'] += 1500;
          // 'cl1' es de o3 y o2. La fila guarda el id como texto en una y como número en otra.
          b['infOpLiqClientes'] = { a: fila(String(legados['o3']), 2175.5), b: fila(77, 400), otra: fila(legados['o1'], 1) };
          b['infOpLiqChoferes'] = { a: fila(legados['o2'], 9) };
        });
        const [d] = informe.diferencias;
        expect(informe.diferencias.length).toBe(1);
        expect([d.liquidacion, d.diferencia, d.operacionesComparadas]).toEqual(['LQCL-0001 (cl1)', 1500, 3]);
        const migrado = inf('o3', 'cliente').valores.total;
        expect(d.operaciones.map(o => [o.id, o.importeAlLiquidar, o.importeMigrado, o.diferencia, o.nota])).toEqual([
          ['o3', 2175.5, migrado, 2175.5 - migrado, null],
          ['o2', null, inf('o2', 'cliente').valores.total, null, 'no tiene fila en infOpLiqClientes'],
          ['77', 400, null, 400, 'la operación no existe'],
        ]);
        expect([d.operaciones[2].numeroOperacion, d.operaciones[2].fecha]).toEqual([null, '2025-03-04']);
        expect([d.explicado, d.sinExplicar]).toEqual([2175.5 - migrado + 400, 1500 - (2175.5 - migrado + 400)]);
      });

      it('la que coincide no se lista, y se ve la base que puso H5', async () => {
        const { informe, inf } = await correr(e => {
          valoresDe(e, 'cl2')['total'] += 5;
          e.b['infOpLiqClientes'] = Object.fromEntries(['o1', 'o8', 'o10', 'o11', 'o12'].map(id => {
            const v = (e.b['operaciones'][id]['valoresNuevos'] as Record<string, Record<string, number>>)['cliente'];
            return [id, fila(e.legados[id], v['aCobrar'] + (id === 'o11' ? 5 : 0))];
          }));
        });
        const [d] = informe.diferencias;
        expect(d.operaciones.map(o => [o.id, o.diferencia, o.tarifaBaseManual])).toEqual([['o11', 5, inf('o11', 'cliente').valores.tarifaBaseManual ?? null]]);
        expect(d.operaciones[0].tarifaBaseManual).toBe(5000);
        expect(d.sinExplicar).toBe(0);
      });

      it('sin las colecciones viejas no bloquea: avisa. Si todas cierran, ni las lee', async () => {
        const sin = await correr(e => { valoresDe(e, 'cl1')['total'] += 5; });
        expect(sin.p.avisos.join('\n')).toContain('no están en esta base');
        expect([sin.informe.diferencias[0].explicado, sin.informe.diferencias[0].sinExplicar]).toEqual([0, 5]);
        const e = await escenario();
        const leidas: string[] = [];
        const leer = lector(e.b);
        await prepararLiquidaciones(c => { leidas.push(c); return leer(c); }, async () => e.mapeo, AHORA);
        expect(leidas.filter(c => c.startsWith('infOpLiq'))).toEqual([]);
      });
    });

    it('"Acomp" pasa a "Ad Acomp" en su lugar, sin duplicar', async () => {
      expect(columnasConNombreNuevo(['Km', 'Acomp', 'Extra'])).toEqual(['Km', 'Ad Acomp', 'Extra']);
      expect(columnasConNombreNuevo(['Acomp', 'Km', 'Ad Acomp'])).toEqual(['Ad Acomp', 'Km']);
      expect(columnasConNombreNuevo(['Ad Acomp', 'Km', 'Acomp'])).toEqual(['Ad Acomp', 'Km']);
      expect(columnasConNombreNuevo(['Km', 'Extra'])).toEqual(['Km', 'Extra']);
      const { p, liq } = await correr(enLiq('cl1', { columnas: ['Fecha', 'Acomp', 'A Cobrar'] }));
      expect(liq('cl1').columnas).toEqual(['Fecha', 'Ad Acomp', 'A Cobrar']);
      expect(p.conteos['conColumnaAcompRenombrada']).toBe(1);
      expect(p.avisos.join('\n')).not.toContain('Tiene la columna');
    });

    it('la que no cerraba con sus subtotales viejos cierra con los de los InformeOp', async () => {
      const { informe, liq } = await correr(e => { valoresDe(e, 'cl1')['totalTarifaBase'] -= 700; });
      expect(informe.diferencias).toEqual([]);
      expect(liq('cl1').descuentos).toEqual([]);
      expect(liq('cl1').valores.totalTarifaBase).toBe(2200);
    });

    it('referencia inexistente: se saca y se avisa', async () => {
      const { p, liq, informe } = await correr(({ b }) => { (b['resumenLiq']['cl1']['operaciones'] as number[]).push(1); });
      expect(liq('cl1').cantidadOperaciones).toBe(2);
      expect(informe.referenciasInexistentes).toEqual(['LQCL-0001 (cl1): 1']);
      expect(p.avisos.join('\n')).toContain('Tiene una referencia a una operación que no existe: se saca');
    });

    it('referencia a una abierta, a una descartada o repetida: bloquea', async () => {
      const con = (id: string): Cambio => ({ b, legados }) => { (b['resumenLiq']['cl1']['operaciones'] as number[]).push(legados[id]); };
      expect(await bloqueos(con('o7'))).toContain('Tiene una operación abierta');
      expect(await bloqueos(con('o9'))).toContain('Tiene una operación que H0 descartó');
      expect(await bloqueos(con('o2'))).toContain('Tiene una operación repetida');
      expect(await bloqueos(enLiq('cl1', { operaciones: [] }))).toContain('No le queda ninguna operación');
    });

    it('un total 0 emitido queda cobrado, y uno negativo se avisa', async () => {
      const { liq, p } = await correr(e => {
        valoresDe(e, 'cl1')['total'] = 0;
        valoresDe(e, 'pr1')['total'] = -5;
      });
      expect(liq('cl1').estadoFinanciero).toBe('cobrado');
      expect(p.avisos.join('\n')).toContain('Su total es negativo: 1 liquidación(es) (LQPR-0001 (pr1))');
    });

    it('columnas, cobradas, facturas y campos desconocidos, en avisos agrupados', async () => {
      const texto = await avisos(e => {
        enLiq('cl1', { columnas: ['Rara'], sorpresa: 1, facturaUrl: 'x' })(e);
        enLiq('ch2', { descuentos: [{ concepto: 'gasoil', valor: -100, otro: 1 }] })(e);
      });
      expect(texto).toContain('Tiene la columna "Rara"');
      expect(texto).toContain('Campo desconocido "sorpresa"');
      expect(texto).toContain('Campo desconocido "descuentos[].otro"');
      expect(texto).toContain('Tiene una factura vinculada en la app vieja');
      expect(texto).toContain('Tiene cobrado en true, que no se copia: 1 liquidación(es) (LQCL-0002 (cl2))');
    });

    it('un valor que no se puede leer, bloquea', async () => {
      expect(await bloqueos(enLiq('cl1', { valores: { total: '5' } }))).toContain('Sus valores no son todos números');
      expect(await bloqueos(enLiq('cl1', { estado: 'facturado' }))).toContain('Su estado no se reconoce en resumenLiq');
      expect(await bloqueos(enLiq('cl1', { fecha: 'x' }))).toContain('Su fecha no se puede interpretar');
      expect(await bloqueos(enLiq('cl1', { descuentos: [{ concepto: 'x' }] }))).toContain('Sus descuentos no son una lista');
    });
  });

  describe('período (RD18, I5)', () => {
    const p = (guardado: Doc, ...fechas: string[]) => {
      const r = periodoDe({ mes: guardado['mes'], anio: guardado['anio'], periodo: guardado['periodo'] }, fechas);
      return 'problema' in r ? r.problema : [r.periodo.anio, r.periodo.mes, r.periodo.tramo, r.aviso !== null];
    };

    it('los tres campos, con sus tramos', () => {
      expect(p({ mes: 'Junio', anio: 2025, periodo: '1° quincena' }, '2025-06-03')).toEqual([2025, 6, '1q', false]);
      expect(p({ mes: 'Junio', anio: 2025, periodo: '2° quincena' }, '2025-06-20')).toEqual([2025, 6, '2q', false]);
      expect(p({ mes: 'Setiembre', anio: 2025, periodo: 'mes' }, '2025-09-20')).toEqual([2025, 9, 'mes', false]);
      expect(p({ mes: 'Septiembre', anio: 2025 }, '2025-09-20')).toEqual([2025, 9, 'mes', false]);
    });

    it('"quincena": por los días de sus operaciones, y si cruza, mes', () => {
      const q = { mes: 'Junio', anio: 2025, periodo: 'quincena' };
      expect(p(q, '2025-06-01', '2025-06-15')).toEqual([2025, 6, '1q', false]);
      expect(p(q, '2025-06-16')).toEqual([2025, 6, '2q', false]);
      expect(p(q, '2025-06-15', '2025-06-16')).toEqual([2025, 6, 'mes', false]);
    });

    it('sin año, el de las operaciones; si el mes no coincide, gana el guardado y se avisa', () => {
      expect(p({ mes: 'Junio' }, '2025-06-01')).toEqual([2025, 6, 'mes', false]);
      expect(p({ mes: 'Junio' }, '2025-07-01')).toEqual([2025, 6, 'mes', true]);
      expect(p({ mes: 'Diciembre' }, '2025-12-31', '2026-01-02')).toEqual([2025, 12, 'mes', true]);
      expect(p({ mes: 'Junio' }, '2025-12-31', '2026-01-02')).toContain('más de un año');
    });

    it('sin nada, el mes de las operaciones; en más de un mes, problema', () => {
      expect(p({}, '2025-06-01', '2025-06-30')).toEqual([2025, 6, 'mes', false]);
      expect(p({}, '2025-06-01', '2025-07-01')).toContain('más de un mes');
      expect(p({ mes: 'Junoi' }, '2025-06-01')).toContain('mes no se reconoce');
      expect(p({ mes: 'Junio', periodo: 'semana' }, '2025-06-01')).toContain('periodo no se reconoce');
      expect(p({ mes: 'Junio', anio: '2025' }, '2025-06-01')).toContain('anio no se reconoce');
    });
  });

  describe('A15 y los revertidos', () => {
    /** Otra emisión de las operaciones de `id`, anterior por fecha. */
    const repetir = (id: string, extra: Doc = {}): Cambio => ({ b }) => {
      b['resumenLiq']['vieja'] = { ...structuredClone(b['resumenLiq'][id]), numeroInterno: 'LQCH-0008', idInfLiq: 5, fecha: '2025-07-01', ...extra };
    };

    it('el par emitido dos veces: la anterior va a revertido, con la reversión inventada y su snapshot', async () => {
      const { liq, inf, snapshot, p } = await correr(repetir('ch2'));
      const vieja = liq('vieja');
      expect(vieja.reversion).toEqual({
        motivo: 'Migración: liquidación emitida dos veces con el mismo conjunto de operaciones; se conserva la posterior, LQCH-0002.',
        usuario: USUARIO_MIGRACION, fecha: AHORA,
      });
      expect([vieja.estado, vieja.informesOp, vieja.cantidadOperaciones, vieja.estadoFinanciero]).toEqual(['revertido', [], 3, 'pendiente']);
      expect(vieja.valores).toEqual({ ...liq('ch2').valores, totalContraParte: 1 });
      expect(liq('ch2').estado).toBe('emitido');
      expect(inf('o1', 'chofer').idInfLiq).toBe('mig_infliq_ch2');
      expect(snapshot('vieja').fecha).toBe(AHORA);
      expect(snapshot('vieja').informesOp.map(i => [i.idInfLiq, i.estado])).toEqual(Array(3).fill(['mig_infliq_vieja', 'liquidado']));
      expect(snapshot('vieja').informesOp[0].idInfOp).toBeTruthy();
      expect([p.conteos['revertidas'], p.conteos['liquidaciones']]).toEqual([1, 8]);
    });

    it('con el mismo número en las dos, el motivo no lo repite', async () => {
      const { liq } = await correr(repetir('ch2', { numeroInterno: 'LQCH-0002' }));
      expect(liq('vieja').reversion?.motivo).toBe(
        'Migración: liquidación emitida dos veces con el mismo conjunto de operaciones; se conserva la otra, que lleva el mismo número.',
      );
    });

    it('con la misma fecha, decide el idInfLiq', async () => {
      const { liq } = await correr(repetir('ch2', { fecha: '2025-07-02', idInfLiq: 1800000000002 + 1 }));
      expect([liq('vieja').estado, liq('ch2').estado]).toEqual(['emitido', 'revertido']);
    });

    it('un subconjunto de otra: revertida, con un motivo que no dice que eran iguales', async () => {
      const { liq } = await correr(e => {
        e.b['resumenLiq']['vieja'] = liqVieja(e, 'chofer', 8, 'ch1', ['o1'], { fecha: '2025-07-01' });
      });
      expect(liq('vieja').reversion?.motivo).toBe('Migración: todas sus operaciones están también en otra liquidación posterior, que se conserva: LQCH-0002.');
    });

    it('la anterior anulada lleva su reversión real; gana la no anulada aunque sea anterior', async () => {
      const anulada = { estado: 'anulado', anuladoMotivo: 'mal cargada', anuladoPor: 'u@x', fechaAnulacion: '2025-07-03', fecha: '2025-07-09' };
      const { liq, snapshot } = await correr(repetir('ch2', anulada));
      expect(liq('vieja').reversion).toEqual({ motivo: 'mal cargada', usuario: 'u@x', fecha: '2025-07-03T03:00:00.000Z' });
      expect(snapshot('vieja').fecha).toBe('2025-07-03T03:00:00.000Z');
      expect(liq('ch2').estado).toBe('emitido');
      expect(await bloqueos(repetir('ch2', { ...anulada, anuladoMotivo: '' }))).toContain('Está anulada y le falta');
    });

    it('una anulada sin par, sobre operaciones sin liquidar', async () => {
      const { liq, inf } = await correr(e => {
        e.b['resumenLiq']['sola'] = liqVieja(e, 'cliente', 7, 'c2', ['o4'], { estado: 'anulado', anuladoMotivo: 'm', anuladoPor: 'u', fechaAnulacion: '2025-07-03' });
      });
      expect(liq('sola').estado).toBe('revertido');
      expect(inf('o4', 'cliente').estado).toBe('activo');
    });

    it('un par con operaciones propias, tres liquidaciones o un borrador en el medio: bloquea', async () => {
      expect(await bloqueos(e => {
        e.b['resumenLiq']['vieja'] = liqVieja(e, 'chofer', 8, 'ch1', ['o1', 'o3'], { fecha: '2025-07-01', mes: 'Junio', anio: 2025 });
      })).toContain('le quedan otras propias');
      expect(await bloqueos(e => {
        repetir('ch2')(e);
        e.b['resumenLiq']['otra'] = { ...structuredClone(e.b['resumenLiq']['vieja']), numeroInterno: 'LQCH-0007', idInfLiq: 4 };
      })).toContain('Está en más de dos liquidaciones del mismo lado');
      expect(await bloqueos(e => {
        e.b['resumenLiq']['vieja'] = liqVieja(e, 'chofer', 8, 'ch1', ['o5'], { fecha: '2025-07-01' });
      })).toContain('Está en un borrador y también en otra');
    });
  });

  describe('numeración', () => {
    it('sin número, lleva el 0 de su serie y se avisa (RD33); un borrador sigue en null', async () => {
      const { p, liq } = await correr(e => { for (const id of ['cl1', 'ch1', 'pr1']) enLiq(id, { numeroInterno: '' })(e); });
      expect(['cl1', 'ch1', 'pr1', 'pf1'].map(id => liq(id).numeroInterno)).toEqual(['LQCL-0000', 'LQCH-0000', 'LQPR-0000', null]);
      expect(p.avisos).toContain('resumenLiq/cl1 no tiene numeroInterno: lleva LQCL-0000 (2025-07-02, Entidad c3, 2351.00).');
    });

    it('una anulada sin número también lo lleva', async () => {
      const { liq } = await correr(e => {
        e.b['resumenLiq']['sola'] = liqVieja(e, 'cliente', 7, 'c2', ['o4'], {
          estado: 'anulado', anuladoMotivo: 'm', anuladoPor: 'u', fechaAnulacion: '2025-07-03', numeroInterno: '',
        });
      });
      expect([liq('sola').estado, liq('sola').numeroInterno]).toEqual(['revertido', 'LQCL-0000']);
    });

    it('dos sin número en la misma serie, o el 0000 ya usado, bloquea', async () => {
      const sinNumero = (id: string, numeroInterno = '') => enLiq(id, { numeroInterno });
      expect(await bloqueos(e => { sinNumero('ch1')(e); sinNumero('ch3')(e); })).toContain('Hay 2 liquidaciones de chofer sin numeroInterno');
      expect(await bloqueos(e => { sinNumero('ch1')(e); sinNumero('ch3', 'LQCH-0000')(e); }))
        .toContain('resumenLiq/ch1 no tiene numeroInterno, y LQCH-0000 ya lo usa LQCH-0000 (ch3)');
    });

    it('repetido, se avisa con lo suyo y con el que falta', async () => {
      const texto = await avisos(e => {
        enLiq('ch1', { numeroInterno: 'LQCH-0009' })(e);
        enLiq('ch3', { numeroInterno: 'LQCH-0009' })(e);
      });
      expect(texto).toContain('El número LQCH-0009 está 2 veces: 2025-07-02, Entidad ch1, ');
      expect(texto).toContain('Falta la LQCH-0008.');
    });

    it('un numerador atrasado o ausente bloquea; el prefijo de otro tipo se avisa', async () => {
      expect(await bloqueos(({ b }) => { b['numeradores']['LQCH'] = { ultimoNumero: 2 }; })).toContain('numeradores/LQCH: ultimoNumero es 2 y la serie llega a 3');
      expect(await bloqueos(({ b }) => { delete b['numeradores']['LQPR']; })).toContain('numeradores/LQPR: ultimoNumero es undefined');
      expect(await avisos(enLiq('pr1', { numeroInterno: 'LQCL-0003' }))).toContain('no tiene la forma de su serie');
    });
  });

  describe('bloqueos previos', () => {
    const casos: [string, Cambio, string][] = [
      ['una operación vieja', ({ b }) => { b['operaciones']['x'] = { estado: { abierta: true } }; }, 'forma vieja'],
      ['un InformeOp ajeno', ({ b }) => { b['informesOp'] = { x: {} }; }, 'informesOp: hay documentos que no son de la migración'],
      ['una liquidación ajena', ({ b }) => { b['informesLiq'] = { x: {} }; }, 'informesLiq: hay documentos'],
      ['un snapshot ajeno', ({ b }) => { b['informesLiqSnapshots'] = { x: {} }; }, 'informesLiqSnapshots: hay documentos'],
      ['un movimiento', ({ b }) => { b['movimientosFin'] = { x: {} }; }, 'movimientosFin: tiene documentos'],
      ['una factura vinculada', ({ b }) => { b['facturasVinculadas'] = { x: {} }; }, 'facturasVinculadas: tiene documentos'],
      ['un puntero ajeno', ({ b }) => { b['operaciones']['o1']['informeOpCliente'] = 'x'; }, 'punteros a un InformeOp'],
      ['una abierta con puntero', ({ b }) => { b['operaciones']['o7']['informeOpCliente'] = 'mig_infop_o7_cliente'; }, 'punteros a un InformeOp'],
      ['el mismo id en las dos', ({ b }) => { b['proforma']['cl1'] = b['proforma']['pf1']; }, 'El mismo id existe en resumenLiq y en proforma'],
    ];
    for (const [nombre, cambiar, esperado] of casos) {
      it(`${nombre}: no arma nada`, async () => {
        const { p } = await plan(cambiar);
        expect(p.bloqueos.join('\n')).toContain(esperado);
        expect(p.escrituras).toEqual([]);
      });
    }

    it('el mapeo inválido', async () => {
      const e = await escenario();
      const p = await prepararLiquidaciones(lector(e.b), async () => { throw new Error('sin mapeo'); }, AHORA);
      expect(p.bloqueos).toEqual(['sin mapeo']);
    });
  });

  describe('cruce con las operaciones', () => {
    const conEstado = (id: string, parte: 'liquidacion' | 'proforma', lado: string, valor: boolean): Cambio => ({ b }) => {
      (b['operaciones'][id]['estado'] as Record<string, Record<string, boolean>>)[parte][lado] = valor;
    };

    it('un lado liquidado o en proforma sin lo suyo, y al revés, bloquea', async () => {
      expect(await bloqueos(conEstado('o6', 'liquidacion', 'cliente', true))).toContain('Su lado cliente está liquidado y no tiene liquidación vigente: 1 operación(es) (o6)');
      expect(await bloqueos(conEstado('o1', 'liquidacion', 'chofer', false))).toContain('Su lado chofer no está liquidado y tiene liquidación vigente: 1 operación(es) (o1)');
      expect(await bloqueos(conEstado('o6', 'proforma', 'chofer', true))).toContain('Su lado chofer está en proforma y no tiene borrador');
      expect(await bloqueos(conEstado('o5', 'proforma', 'chofer', false))).toContain('Su lado chofer no está en proforma y tiene borrador');
    });

    it('el tipo y la entidad tienen que ser los de sus operaciones', async () => {
      expect(await bloqueos(enLiq('pr1', { tipo: 'chofer', entidad: { id: 2002 } }))).toContain('Su tipo (chofer o proveedor) no es el de todas');
      expect(await bloqueos(enLiq('cl1', { entidad: { id: 1001 } }))).toContain('Su entidad no es la de todas');
      expect(await bloqueos(enLiq('cl1', { entidad: { id: 77 } }))).toContain('Su entidad no está en el mapeo');
      expect(await bloqueos(({ b }) => { delete b['clientes']['c3']; })).toContain('Su entidad no existe en la base');
    });
  });

  describe('control de plata', () => {
    it('el total de cada liquidación y la suma por tipo', async () => {
      const { e } = await correr();
      const liqs = Object.entries(e.b['informesLiq']).map(([id, data]) => ({ id, data: structuredClone(data) }));
      const viejas = Object.entries(e.b['resumenLiq']).map(([id, data]) => ({ id, data }));
      const proformas = Object.entries(e.b['proforma']).map(([id, data]) => ({ id, data }));
      expect(problemasDeTotales(viejas, proformas, liqs)).toEqual([]);
      const mover = (id: string, cuanto: number) => { (liqs.find(l => l.id === `mig_infliq_${id}`)!.data['valores'] as Record<string, number>)['total'] += cuanto; };
      mover('cl1', 10);
      expect(problemasDeTotales(viejas, proformas, liqs).length).toBe(2);
      // Se compensan: la suma da bien y el control uno por uno las encuentra.
      mover('cl2', -10);
      expect(problemasDeTotales(viejas, proformas, liqs)).toEqual(['Su total no es el de resumenLiq: 2 liquidación(es) (cl1, cl2).']);
    });

    it('los InformeOp contra las operaciones y sus contrapartes', async () => {
      const { e } = await correr();
      const ops = Object.entries(e.b['operaciones']).map(([id, data]) => ({ id, data }));
      const infs = Object.entries(e.b['informesOp']).map(([id, data]) => ({ id, data: structuredClone(data) }));
      expect(problemasDeInformesOp(ops, infs)).toEqual([]);
      expect(problemasDeInformesOp(ops, infs.slice(1)).join('\n')).toContain('Suma del lado');
      const contra = infs[1].data['contraParte'] as Record<string, number>;
      contra['monto'] += 1;
      expect(problemasDeInformesOp(ops, infs).join('\n')).toContain('los montos de sus contrapartes');
    });
  });

  describe('repetir H6', () => {
    it('sobre su propia salida da lo mismo, también el instante de una reversión inventada', async () => {
      const { e } = await correr(({ b }) => {
        b['resumenLiq']['vieja'] = { ...structuredClone(b['resumenLiq']['ch2']), numeroInterno: 'LQCH-0008', idInfLiq: 5, fecha: '2025-07-01' };
        (b['resumenLiq']['cl1']['valores'] as Record<string, number>)['total'] += 1000;
      });
      expect(e.b['informesLiq']['mig_infliq_cl1']['descuentos']).toEqual([{ concepto: CONCEPTO_DIFERENCIA, valor: 1000 }]);
      const antes = structuredClone(e.b);
      const otra = await preparar(e, '2026-12-30T10:00:00.000Z');
      expect(otra.bloqueos).toEqual([]);
      aplicar(e.b, otra.escrituras);
      expect(e.b).toEqual(antes);
      expect(await otra.verificar()).toEqual([]);
    });

    it('lo que ya no corresponde se elimina', async () => {
      const { e } = await correr();
      e.b['informesOp']['mig_infop_z_cliente'] = {};
      e.b['informesLiqSnapshots'] = { mig_infliq_z: {} };
      const otra = await preparar(e);
      expect(otra.conteos['eliminadosDeUnaCorridaAnterior']).toBe(2);
      aplicar(e.b, otra.escrituras);
      expect(await otra.verificar()).toEqual([]);
    });

    it("una que pasó a 'facturado' se avisa; una que pasó a otro estado bloquea", async () => {
      const { e } = await correr();
      e.b['informesLiq']['mig_infliq_cl1']['estado'] = 'facturado';
      const facturada = await preparar(e);
      expect(facturada.bloqueos).toEqual([]);
      expect(facturada.avisos.join('\n')).toContain('hay que correr H6b: 1 liquidación(es) (mig_infliq_cl1)');
      e.b['informesLiq']['mig_infliq_pf1']['estado'] = 'emitido';
      expect((await preparar(e)).bloqueos.join('\n')).toContain("su estado pasó a 'emitido' (H6 escribe 'borrador')");
    });
  });

  describe('verificación', () => {
    /** Verifica después de alterar lo escrito. */
    async function tras(alterar: Cambio): Promise<string> {
      const { e, p } = await correr();
      alterar(e);
      return (await p.verificar()).join('\n');
    }
    const totalEn = (e: Escenario, id: string, cuanto: number) => {
      (e.b['informesLiq'][`mig_infliq_${id}`]['valores'] as Record<string, number>)['total'] += cuanto;
    };

    it('un puntero roto, y cualquier otro cambio en una operación', async () => {
      const roto = await tras(({ b }) => { b['operaciones']['o1']['informeOpCliente'] = 'mig_infop_o2_cliente'; });
      expect(roto).toContain('su puntero del lado cliente lleva al InformeOp de otra operación');
      expect(roto).toContain('informesOp/mig_infop_o1_cliente: ninguna operación apunta a él');
      expect(await tras(({ b }) => { b['operaciones']['o1']['km'] = 1; })).toBe('operaciones/o1: distinto de lo armado en km.');
    });

    it('una que no es borrador y quedó sin número', async () => {
      expect(await tras(({ b }) => { b['informesLiq']['mig_infliq_cl1']['numeroInterno'] = null; })).toContain('no es un borrador y no tiene numeroInterno');
    });

    it('un total alterado, y dos que se compensan', async () => {
      expect(await tras(e => totalEn(e, 'cl1', 1))).toContain('Suma de total, resumenLiq de cliente');
      const compensados = await tras(e => { totalEn(e, 'cl1', 1); totalEn(e, 'cl2', -1); });
      expect(compensados).not.toContain('Suma de total');
      expect(compensados).toContain('Su total no es el de resumenLiq: 2 liquidación(es)');
    });

    it('faltantes, sobrantes, composición, snapshots y tope de problemas', async () => {
      expect(await tras(({ b }) => { delete b['informesOp']['mig_infop_o1_cliente']; })).toContain('mig_infop_o1_cliente, que no existe');
      expect(await tras(({ b }) => { b['informesLiq']['mig_infliq_z'] = { informesOp: [], valores: {}, valoresFinancieros: {} }; })).toContain('está en la base y no se armó');
      expect(await tras(({ b }) => { (b['informesLiq']['mig_infliq_cl1']['informesOp'] as string[]).pop(); })).toContain('lo llevan 0 liquidación(es)');
      expect(await tras(({ b }) => { b['informesLiq']['mig_infliq_cl1']['estadoFinanciero'] = 'cobrado'; })).toContain('su estadoFinanciero no es');
      expect(await tras(({ b }) => { b['informesLiqSnapshots'] = { mig_infliq_cl1: {} }; })).toContain('no está revertida y tiene snapshot');
      const todo = await tras(({ b }) => { b['informesOp'] = {}; });
      expect(todo.split('\n').length).toBe(MAX_PROBLEMAS + 1);
    });
  });

  describe('con los servicios de la app sobre lo migrado', () => {
    async function app(cambiar: Cambio = () => {}) {
      const { e } = await correr(cambiar);
      const doble = crearDobleDb();
      for (const coleccion of ['operaciones', 'informesOp', 'informesLiq']) {
        for (const [id, data] of Object.entries(e.b[coleccion])) doble.base[`${coleccion}/${id}`] = structuredClone(data);
      }
      TestBed.configureTestingModule({
        providers: [
          { provide: Firestore, useValue: {} },
          { provide: DbFirestoreService, useValue: doble.servicio },
          { provide: UsuarioSesionService, useValue: { esRol: () => false, getUsuarioActual: () => ({ uid: 'u1', email: 'u@demo' }) } },
          { provide: ProveedorService, useValue: {} },
          { provide: StorageArchivosService, useValue: {} },
          {
            provide: NumeradorService, useValue: {
              leerProximoNumeroInterno: async () => ({
                numeroInterno: 'LQCH-0010', escritura: { coleccion: 'numeradores', id: 'LQCH', data: { ultimoNumero: 10 }, modo: 'reemplazar' },
              }),
            },
          },
        ],
      });
      return { base: doble.base, servicio: TestBed.inject(InformeLiqService) };
    }

    it('emitir el borrador no encuentra inconsistencias', async () => {
      const { base, servicio } = await app();
      expect(await servicio.emitirBorrador('mig_infliq_pf1')).toEqual(jasmine.objectContaining({ exito: true }));
      expect(base['informesLiq/mig_infliq_pf1']['numeroInterno']).toBe('LQCH-0010');
      expect(base['informesOp/mig_infop_o11_chofer']['estado']).toBe('liquidado');
      expect(base['informesOp/mig_infop_o11_cliente']['bloqueadoPorContraparte']).toBeFalse();
      expect(base['operaciones/o11']['estado']['ciclo']).toBe('liquidada');
      expect(base['operaciones/o5']['estado']['ciclo']).toBe('cerrada');
    });

    /** Editar sólo la observación del InformeOp de o2 del lado cliente, que está en cl1. */
    async function editarObservacion({ base, servicio }: Awaited<ReturnType<typeof app>>) {
      const leer = <T>(coleccion: string, id: string) => structuredClone(base[`${coleccion}/${id}`]) as T;
      const [id, idContra] = ['mig_infop_o2_cliente', 'mig_infop_o2_chofer'];
      const operacion = { ...leer<Operacion>('operaciones', 'o2'), id: 'o2', idOperacion: 'o2' };
      const contra = leer<InformeOpNuevo>('informesOp', idContra);
      const resultado: ResultadoEdicionInformeOp = {
        operacionVieja: operacion, operacion: structuredClone(operacion),
        informeEditado: { ...leer<InformeOpNuevo>('informesOp', id), id, idInfOp: id, observacionInforme: 'nota nueva' },
        contraparte: {
          idInfOp: idContra, sync: 'soloMonto', informe: { contraParte: { monto: contra.contraParte.monto } },
          idInfLiq: contra.idInfLiq, montoPrevio: contra.contraParte.monto,
        },
      };
      expect(await servicio.editarInformeOp(resultado)).toEqual(jasmine.objectContaining({ exito: true }));
      expect(base[`informesOp/${id}`]['observacionInforme']).toBe('nota nueva');
      return base['informesLiq/mig_infliq_cl1'] as unknown as InformeLiqNuevo;
    }
    const conDiferencia: Cambio = e => { valoresDe(e, 'cl1')['total'] += 1000; };

    it('editar la observación de un InformeOp de una que no cerraba no mueve su total', async () => {
      const liq = await editarObservacion(await app(conDiferencia));
      expect([liq.valores.total, liq.valoresFinancieros.saldo]).toEqual([3351, 3351]);
    });

    it('sin el renglón, esa misma edición lo movería: es lo que evita RD32', async () => {
      const a = await app(conDiferencia);
      const l = a.base['informesLiq/mig_infliq_cl1'] as unknown as InformeLiqNuevo;
      l.descuentos = [];
      l.valores.descuentoTotal = 0;
      expect((await editarObservacion(a)).valores.total).toBe(2351);
    });

    it('revertir un emitido no encuentra inconsistencias', async () => {
      const { base, servicio } = await app();
      expect(await servicio.revertirEmitido('mig_infliq_ch2', 'prueba')).toEqual(jasmine.objectContaining({ exito: true }));
      expect(base['informesLiq/mig_infliq_ch2']['estado']).toBe('revertido');
      expect(base['informesLiqSnapshots/mig_infliq_ch2']['informesOp'].length).toBe(3);
      expect(base['informesOp/mig_infop_o1_chofer']['idInfLiq']).toBeNull();
      expect(base['operaciones/o1']['estado']['ciclo']).toBe('cerrada');
    });
  });
});
