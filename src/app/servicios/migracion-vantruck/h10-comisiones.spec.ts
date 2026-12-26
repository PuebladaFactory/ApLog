import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { ComisionVenta } from 'src/app/interfaces/comision-venta';
import { LiquidacionVenta } from 'src/app/interfaces/liquidacion-venta';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { crearDobleDb } from 'src/app/servicios/informes-liq/doble-db.fixtures';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { ComisionVentaConsultaService } from 'src/app/servicios/vendedores/comision-venta-consulta.service';
import { LiquidacionVentaService } from 'src/app/servicios/vendedores/liquidacion-venta.service';
import { VendedorService } from 'src/app/servicios/vendedores/vendedor.service';
import { aCobrarDe, AHORA, escenario, Escenario } from './h10-comisiones.fixtures';
import { prepararComisiones } from './h10-comisiones.service';
import { InformeComisiones, OBSERVACION_PAGO } from './h10-comisiones.util';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { problemasDelPlan } from './validacion-plan.util';

type Cambio = (b: Base) => void;

const preparar = (e: Escenario, ahora = AHORA) => prepararComisiones(lector(e.b), async () => e.mapeo, ahora);

async function plan(cambiar: Cambio = () => {}) {
  const e = await escenario();
  cambiar(e.b);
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
    e, p, b: e.b, informe: p.informe as InformeComisiones,
    comision: (id: string) => e.b['comisionesVenta'][id] as unknown as ComisionVenta,
    liq: (id: string) => e.b['liquidacionesVenta'][`mig_liqventa_${id}`] as unknown as LiquidacionVenta,
    snapshot: (id: string) => (e.b['operaciones'][id]['cliente'] as Doc)['comisiones'],
  };
}

const bloqueos = async (cambiar: Cambio) => (await plan(cambiar)).p.bloqueos.join('\n');
const avisos = async (cambiar: Cambio) => (await correr(cambiar)).p.avisos.join('\n');
const en = (coleccion: string, id: string, cambios: Doc): Cambio => b => { Object.assign(b[coleccion][id], cambios); };

describe('H10 — comisiones de venta', () => {
  it('conteos, y nada más que las colecciones que dice', async () => {
    const { p, b, informe } = await correr();
    expect(p.conteos).toEqual({
      comisiones: 5, comisionesLiquidadas: 3, comisionesPendientes: 2,
      // 94,04 (o1, 8 %) + 58,78 (o1, 5 %) + 117,55 (o2) + 117,55 (o3) + 45,02 (o4).
      montoComisiones: 432.94, montoLiquidado: 256.61, saldoPendiente: 176.33, comisionesConOtraBase: 0,
      liquidaciones: 2, totalLiquidaciones: 256.61,
      operacionesConSuComision: 4, operacionesSinComision: 2, operacionesAbiertasConVendedor: 1, operacionesSinTocar: 1,
      'Uno Nombre: comisiones': 4, 'Uno Nombre: monto': 374.16, 'Uno Nombre: liquidado': 256.61, 'Uno Nombre: pendiente': 117.55,
      'Dos Nombre: comisiones': 1, 'Dos Nombre: monto': 58.78, 'Dos Nombre: liquidado': 0, 'Dos Nombre: pendiente': 58.78,
    });
    expect([...new Set(p.escrituras.map(x => x.coleccion))].sort()).toEqual(['comisionesVenta', 'liquidacionesVenta', 'numeradores', 'operaciones']);
    expect(p.escrituras.filter(x => x.coleccion === 'operaciones').every(x => x.modo === 'actualizar' && Object.keys(x.data).join() === 'cliente.comisiones')).toBeTrue();
    expect(b['numeradores']['LVEN']).toEqual({ ultimoNumero: 2 });
    expect(informe.porVendedor.map(v => [v.nombre, v.comisiones, v.liquidadas, v.pendientes])).toEqual([['Uno Nombre', 4, 3, 1], ['Dos Nombre', 1, 0, 1]]);
  });

  describe('comisiones', () => {
    it('en un resumen: el documento entero, con el porcentaje del resumen y no el de hoy', async () => {
      const { comision, b, p } = await correr();
      expect(comision('o1_v1')).toEqual({
        idOperacion: 'o1', numeroOperacion: b['operaciones']['o1']['numeroOperacion'] as number, fecha: '2025-06-10',
        anio: 2025, mes: 6, periodo: 202506, idCliente: 'c3', razonSocial: (b['operaciones']['o1']['cliente'] as Doc)['razonSocial'] as string,
        idVendedor: 'v1', porcentaje: 8, base: 1175.5, monto: 94.04, montoLiquidado: 94.04, saldo: 0, anulada: false,
        idsLiquidacion: ['mig_liqventa_r1'], actualizado: AHORA,
      });
      expect(p.avisos.join()).toContain('El porcentaje de su resumen no es el de hoy: queda el del resumen: 1 informesVenta');
    });

    it('fuera de un resumen: el porcentaje de hoy y todo pendiente; dos vendedores en una operación', async () => {
      const { comision, snapshot } = await correr();
      const c = comision('o1_v2');
      expect([c.porcentaje, c.monto, c.montoLiquidado, c.saldo, c.idsLiquidacion]).toEqual([5, 58.78, 0, 58.78, []]);
      expect(snapshot('o1')).toEqual([{ idVendedor: 'v1', porcentaje: 8 }, { idVendedor: 'v2', porcentaje: 5 }]);
    });

    it('la base registrada distinta del aCobrar: queda la registrada, con aviso, y la verificación da bien', async () => {
      const { p, comision, informe } = await correr(en('informesVenta', 'i4', { valoresOp: { totalCliente: 1000, totalChofer: 1 } }));
      expect([comision('o3_v1').base, comision('o3_v1').monto]).toEqual([1000, 100]);
      expect(p.avisos.join('\n')).toMatch(/Su importe registrado no es el aCobrar de la operación: queda el registrado: 1 .*1000 y 1175\.5/);
      expect(p.conteos['comisionesConOtraBase']).toBe(1);
      expect(informe.conOtraBase).toEqual([jasmine.objectContaining({ idComision: 'o3_v1', registrada: 1000, aCobrar: 1175.5 })]);
    });

    it('pago contra el resumen, y la fecha contra la operación: avisan', async () => {
      expect(await avisos(en('informesVenta', 'i4', { pago: true }))).toContain('Figura como pago y no está en ningún resumen');
      expect(await avisos(en('informesVenta', 'i1', { pago: false }))).toContain('No figura como pago y está en un resumen');
      expect(await avisos(en('informesVenta', 'i4', { fecha: '2025-03-11' }))).toContain('Su fecha no es la de su operación');
    });

    const casos: [string, Cambio, string][] = [
      ['operación que no resuelve', en('informesVenta', 'i4', { idOperacion: 1 }), 'Su operacion no resuelve'],
      ['operación descartada', en('informesVenta', 'i4', { idOperacion: 1700000000099 }), 'Su operacion es una de las que H0 descartó'],
      ['operación abierta', en('informesVenta', 'i4', { idOperacion: 1700000000007 }), 'Su operación está abierta'],
      ['vendedor que no resuelve', en('informesVenta', 'i4', { idVendedor: 5009 }), 'Su vendedor no resuelve'],
      ['cliente que no resuelve', en('informesVenta', 'i4', { idCliente: 1 }), 'Su cliente no resuelve'],
      ['cliente que no es el de la operación', en('informesVenta', 'i4', { idCliente: 1001 }), 'Su cliente no es el de su operación'],
      ['dos de la misma operación y vendedor', b => { b['informesVenta']['i9'] = { ...b['informesVenta']['i4'], idInfVenta: 909 }; }, 'Hay otro informesVenta de la misma operación y vendedor'],
      ['idInfVenta repetido', en('informesVenta', 'i4', { idInfVenta: 902 }), 'Su idInfVenta está repetido'],
      ['importe que no es un número', en('informesVenta', 'i4', { valoresOp: {} }), 'valoresOp.totalCliente no es un número'],
      ['pago que no es un booleano', en('informesVenta', 'i4', { pago: 'si' }), 'Su pago no es un booleano'],
      ['en dos resúmenes', en('resumenVenta', 'r2', { idsInfVenta: [903, 901] }), 'Está más de una vez en los resúmenes: 1 informesVenta (idInfVenta 901)'],
      ['pendiente sin porcentaje hoy', en('clientes', 'c3', { comisionesVenta: [{ idVendedor: 'v2', porcentaje: 5 }] }), 'su vendedor no tiene hoy un porcentaje válido'],
      ['en un resumen sin su cliente', en('resumenVenta', 'r2', { asignacionesExt: [] }), 'Su resumen no tiene un porcentaje válido de su cliente'],
      ['en un resumen con su cliente dos veces', b => {
        const a = b['resumenVenta']['r2']['asignacionesExt'] as Doc[];
        a.push({ ...a[0], porcentaje: 9 });
      }, 'Su resumen tiene más de una asignación de su cliente'],
    ];
    for (const [nombre, cambio, esperado] of casos) {
      it(`bloquea: ${nombre}`, async () => expect(await bloqueos(cambio)).toContain(esperado));
    }
  });

  describe('liquidaciones', () => {
    it('el documento entero, con sus líneas en el orden de emitir', async () => {
      const { liq, b } = await correr();
      const l = liq('r1');
      expect(l).toEqual({
        numero: 'LVEN-0002', idVendedor: 'v1', vendedor: { apellido: 'Uno', nombre: 'Nombre', cuit: 20111111112 },
        anio: 2025, mes: 6, periodo: 202506, fechaEmision: '2025-07-03', lineas: l.lineas, total: b['resumenVenta']['r1']['total'] as number,
        estado: 'pagada', pago: { fecha: '2025-07-03', observacion: OBSERVACION_PAGO }, anulacion: null,
      });
      expect(l.lineas.map(x => x.idComision)).toEqual(['o1_v1', 'o4_v1']);
      expect(l.lineas[0]).toEqual({
        idComision: 'o1_v1', idOperacion: 'o1', numeroOperacion: b['operaciones']['o1']['numeroOperacion'] as number, fecha: '2025-06-10',
        idCliente: 'c3', razonSocial: (b['operaciones']['o1']['cliente'] as Doc)['razonSocial'] as string,
        base: 1175.5, porcentaje: 8, monto: 94.04, previo: 0, importe: 94.04, ajuste: false,
      });
    });

    it('el número va por período y después por idResumen', async () => {
      const { liq } = await correr();
      expect([liq('r2').numero, liq('r1').numero]).toEqual(['LVEN-0001', 'LVEN-0002']);
      const mismo = await correr(en('resumenVenta', 'r2', { periodo: { mes: 6, anio: 2025 } }));
      expect([mismo.liq('r1').numero, mismo.liq('r2').numero]).toEqual(['LVEN-0001', 'LVEN-0002']);
    });

    it('un total que no es la suma: hasta un centavo por línea pasa y se copia; más, bloquea', async () => {
      const mas = (x: number): Cambio => b => { b['resumenVenta']['r2']['total'] = 117.55 + x; };
      expect((await correr(mas(0.01))).liq('r2').total).toBeCloseTo(117.56, 6);
      expect(await bloqueos(mas(0.02))).toContain('no es la suma de sus comisiones (117.55)');
    });

    it('operaciones[] que no coinciden, y una operación posterior al período: avisan', async () => {
      expect(await avisos(en('resumenVenta', 'r2', { operaciones: [] }))).toContain('Sus operaciones[] no son las de sus informesVenta');
      expect(await avisos(en('resumenVenta', 'r1', { periodo: { mes: 5, anio: 2025 } }))).toContain('Tiene operaciones posteriores a su período');
      expect((await correr()).p.avisos.length).toBe(1);
    });

    const casos: [string, Doc, string][] = [
      ['un informe que no existe', { idsInfVenta: [903, 999] }, 'Tiene un informesVenta que no existe'],
      ['un informe de otro vendedor', { idsInfVenta: [903, 902] }, 'Tiene un informesVenta de otro vendedor'],
      ['mes 0', { periodo: { mes: 0, anio: 2025 } }, 'Su periodo no se reconoce'],
      ['fecha ilegible', { fecha: 'ayer' }, 'Su fecha no se puede interpretar'],
      ['vendedor que no resuelve', { idVendedor: 5009 }, 'Su vendedor no resuelve'],
      ['total que no es un número', { total: '1' }, 'Su total no es un número'],
      ['sin informes', { idsInfVenta: [] }, 'Sus idsInfVenta no son una lista con elementos'],
    ];
    for (const [nombre, cambios, esperado] of casos) {
      it(`bloquea: ${nombre}`, async () => expect(await bloqueos(en('resumenVenta', 'r2', cambios))).toContain(esperado));
    }
  });

  describe('el snapshot de las operaciones', () => {
    it('lo registrado, [] en las que nunca tuvieron, las de hoy en la abierta y nada en las demás', async () => {
      const { snapshot, informe, b } = await correr();
      expect(snapshot('o3')).toEqual([{ idVendedor: 'v1', porcentaje: 10 }]);
      expect([snapshot('o6'), snapshot('o8')]).toEqual([[], []]);
      expect(snapshot('o7')).toEqual([{ idVendedor: 'v1', porcentaje: 10 }, { idVendedor: 'v2', porcentaje: 5 }]);
      expect('comisiones' in (b['operaciones']['o5']['cliente'] as Doc)).toBeFalse();
      expect(informe.operacionesSinComision.map(o => o.id).sort()).toEqual(['o6', 'o8']);
      expect(informe.operacionesSinComision.find(o => o.id === 'o6')?.aCobrar).toBe(aCobrarDe(b, 'o6'));
    });

    it('un snapshot ajeno en una que no se tocaría, bloquea', async () => {
      expect(await bloqueos(b => { (b['operaciones']['o5']['cliente'] as Doc)['comisiones'] = [{ idVendedor: 'v1', porcentaje: 3 }]; }))
        .toContain('operaciones: 1 ya tienen cliente.comisiones y H10 no les daría ninguna (o5)');
    });
  });

  describe('bloqueos previos', () => {
    const casos: [string, Cambio, string][] = [
      ['operaciones en la forma vieja', b => { b['operaciones']['o1']['estado'] = { cerrada: true }; }, 'hay documentos en la forma vieja'],
      ['sin informesVenta', b => { b['informesVenta'] = {}; }, 'informesVenta no está en esta base'],
      ['sin resumenVenta', b => { b['resumenVenta'] = {}; }, 'resumenVenta no está en esta base'],
      ['una comisión ajena', b => { b['comisionesVenta']['o6_v1'] = {}; }, 'comisionesVenta: hay documentos que H10 no escribiría (1: o6_v1)'],
      ['una liquidación ajena', b => { b['liquidacionesVenta']['gen1'] = {}; }, 'liquidacionesVenta: hay documentos que no son de la migración'],
      ['el numerador en otro número', b => { b['numeradores']['LVEN'] = { ultimoNumero: 3 }; }, 'numeradores/LVEN ya existe con ultimoNumero 3'],
      ['sin el mapeo de vendedores', b => { b['_backup_mapeoIds'] = {}; }, 'falta _backup_mapeoIds/vendedores'],
      ['dos ids al mismo vendedor', b => { b['_backup_mapeoIds']['vendedores'] = { entradas: { '5001': 'v1', '5002': 'v1' } }; }, 'lleva dos ids al mismo vendedor'],
      ['un vendedor del mapeo que no existe', b => { b['_backup_mapeoIds']['vendedores'] = { entradas: { '5001': 'v1', '5002': 'v2', '5003': 'v3' } }; }, 'vendedores/v3, que no existe'],
    ];
    for (const [nombre, cambio, esperado] of casos) {
      it(`${nombre}: no escribe`, async () => {
        const { p } = await plan(cambio);
        expect(p.bloqueos.join('\n')).toContain(esperado);
      });
    }

    it('un mapeo inválido', async () => {
      const e = await escenario();
      const p = await prepararComisiones(lector(e.b), async () => { throw new Error('Mapeo de ids: roto'); }, AHORA);
      expect([p.bloqueos, p.escrituras]).toEqual([['Mapeo de ids: roto'], []]);
    });
  });

  it('repetir H10 da lo mismo, y conserva actualizado', async () => {
    const { e, b, p } = await correr();
    const antes = structuredClone(b);
    const otra = await preparar(e, AHORA + 1000);
    expect([otra.bloqueos, otra.conteos]).toEqual([[], p.conteos]);
    aplicar(b, otra.escrituras);
    expect(b).toEqual(antes);
    expect(await otra.verificar()).toEqual([]);
  });

  describe('verificación', () => {
    const trasRomper = async (romper: Cambio) => {
      const { p, b } = await correr();
      romper(b);
      return (await p.verificar()).join('\n');
    };
    const casos: [string, Cambio, string][] = [
      ['una operación con otro cambio', en('operaciones', 'o5', { km: 1 }), 'operaciones/o5: distinto de lo armado en km'],
      ['un saldo que no cierra', en('comisionesVenta', 'o1_v1', { saldo: 1 }), 'comisionesVenta/o1_v1: su saldo no es monto − montoLiquidado'],
      ['una línea sin comisión', b => { delete b['comisionesVenta']['o2_v1']; }, 'lleva la comisión o2_v1, que no existe'],
      ['una comisión sin su línea', en('liquidacionesVenta', 'mig_liqventa_r2', { lineas: [] }), 'dice estar en mig_liqventa_r2 y la llevan ninguna'],
      ['el numerador', en('numeradores', 'LVEN', { ultimoNumero: 1 }), 'ultimoNumero es 1 y hay 2 liquidaciones'],
      ['una operación sin su [], que el Recálculo completaría', b => { delete (b['operaciones']['o6']['cliente'] as Doc)['comisiones']; }, "Recálculo de comisiones: o6_v1 daría 'nueva'"],
      ['una comisión que el Recálculo anularía', b => { (b['operaciones']['o3']['cliente'] as Doc)['comisiones'] = []; }, "Recálculo de comisiones: o3_v1 daría 'anular'"],
      ['otro porcentaje', b => { (b['operaciones']['o3']['cliente'] as Doc)['comisiones'] = [{ idVendedor: 'v1', porcentaje: 9 }]; }, "Recálculo de comisiones: o3_v1 daría 'distinta'"],
    ];
    for (const [nombre, romper, esperado] of casos) {
      it(`detecta ${nombre}`, async () => expect(await trasRomper(romper)).toContain(esperado));
    }
  });

  it('con LiquidacionVentaService real: revertir el pago y anular devuelve el saldo a sus comisiones', async () => {
    const { b } = await correr();
    const doble = crearDobleDb();
    for (const coleccion of ['comisionesVenta', 'liquidacionesVenta', 'numeradores']) {
      for (const [id, d] of Object.entries(b[coleccion])) doble.base[`${coleccion}/${id}`] = structuredClone(d);
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: Firestore, useValue: {} },
        { provide: DbFirestoreService, useValue: doble.servicio },
        { provide: UsuarioSesionService, useValue: { esRol: () => false, getUsuarioActual: () => ({ uid: 'u1', email: 'u@demo' }) } },
        { provide: ComisionVentaConsultaService, useValue: {} },
        { provide: VendedorService, useValue: {} },
      ],
    });
    const servicio = TestBed.inject(LiquidacionVentaService);
    const ok = jasmine.objectContaining({ exito: true });
    expect((await servicio.anular('mig_liqventa_r1', 'prueba')).mensaje).toContain('primero revertí el pago');
    expect(await servicio.revertirPago('mig_liqventa_r1', 'prueba')).toEqual(ok);
    expect(await servicio.anular('mig_liqventa_r1', 'prueba')).toEqual(ok);
    expect(doble.base['liquidacionesVenta/mig_liqventa_r1']['estado']).toBe('anulada');
    for (const id of ['o1_v1', 'o4_v1']) {
      const c = doble.base[`comisionesVenta/${id}`];
      expect([c['montoLiquidado'], c['saldo']]).withContext(id).toEqual([0, c['monto']]);
    }
    expect(doble.base['comisionesVenta/o2_v1']['saldo']).toBe(0);
  });
});
