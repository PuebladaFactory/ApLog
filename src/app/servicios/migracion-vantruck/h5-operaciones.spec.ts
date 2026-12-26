import { TestBed } from '@angular/core/testing';
import { ConId, ConIdType } from 'src/app/interfaces/conId';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { Operacion } from 'src/app/interfaces/operacion';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { EdicionInformeOpService } from 'src/app/servicios/informes-op/edicion-informe-op.service';
import { ResumenOpFactoryService } from 'src/app/servicios/reportes/resumenes-op/resumen-op-factory.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { ValoresOpChoferService } from 'src/app/servicios/valores-op/valores-op-chofer/valores-op-chofer.service';
import { ValoresOpClienteService } from 'src/app/servicios/valores-op/valores-op-cliente/valores-op-cliente.service';
import { vigentesEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
import { ESP_CLIENTE, idDe, PERS_V1 } from './h4-tarifas.fixtures';
import { prepararMapeo } from './h0-mapeo.service';
import { prepararEntidades } from './h1-entidades.service';
import { prepararTarifas } from './h4-tarifas.service';
import {
  base, choferViejo, clienteViejo, deChofer, deProveedor, estadoViejo, mapeoDe, nivel, opVieja, unidad, vehiculo,
} from './h5-operaciones.fixtures';
import { prepararOperaciones } from './h5-operaciones.service';
import { ESTADOS, InformeOperaciones, problemasDePlata } from './h5-operaciones.util';
import { medianocheArgentina } from './h5-tableros.util';
import { formaDelTotal, importeDeTexto, sinMultiplicar } from './h5-valores.util';
import { MAX_PROBLEMAS } from './h5-verificacion.util';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { problemasDelPlan } from './validacion-plan.util';

const OP = 'operaciones';
const general = (fecha: string) => `mig_tarifa_General_${fecha}`;

async function plan(cambiar: (b: Base) => void = () => {}, despuesDeH0: (b: Base) => void = () => {}) {
  const b = await base();
  cambiar(b);
  const mapeo = mapeoDe(b[OP]);
  despuesDeH0(b);
  return { b, p: await prepararOperaciones(lector(b), async () => mapeo) };
}

/** Aplica el plan y devuelve lo que quedó en la base, sin bloqueos y verificado. */
async function correr(cambiar: (b: Base) => void = () => {}) {
  const { b, p } = await plan(cambiar);
  expect(p.bloqueos).toEqual([]);
  expect(problemasDelPlan(p.escrituras)).toEqual([]);
  aplicar(b, p.escrituras);
  expect(await p.verificar()).toEqual([]);
  return { b, p, ops: b[OP] as unknown as Record<string, Operacion>, informe: p.informe as InformeOperaciones };
}

async function bloqueos(cambiar: (b: Base) => void, despuesDeH0?: (b: Base) => void): Promise<string> {
  return (await plan(cambiar, despuesDeH0)).p.bloqueos.join('\n');
}

/** Cambia campos de o1. */
const enO1 = (extra: Doc) => (b: Base) => { Object.assign(b[OP]['o1'], extra); };
const valoresDe = (b: Base, id: string, lado: string): Doc => (b[OP][id]['valores'] as Record<string, Doc>)[lado];

describe('H5 — la operación', () => {
  it('la forma exacta: sin rastros del modelo viejo', async () => {
    const { ops, p } = await correr();
    expect(p.avisos).toEqual([]);
    expect(ops['o1']).toEqual({
      numeroOperacion: 3, fecha: '2025-06-10', km: 40, documentacion: [], hojaRuta: 'HR 1', observaciones: 'obs',
      cliente: { id: 'c3', razonSocial: 'Cliente 1003 de entonces', cuit: 30111111118 },
      chofer: { id: 'ch1', nombre: 'Nombre', apellido: 'Apellido2001', cuit: 20111111112 },
      vehiculo: { id: 'mig_vehiculo_ch1_0', dominio: 'AAA111', categoria: { catOrden: 1, nombre: 'Utilitario' } },
      proveedor: null, acompaniante: false, acompanianteCant: 0, informeOpCliente: '', informeOpChofer: '',
      datosTarifaEventual: null,
      tarifaAplicadaCliente: {
        idTarifa: general('2025-06-01'), nivel: 'general', nombreTarifa: 'General', seccion: 0, nombreSeccion: null, categoria: 1, nombreCategoria: 'Utilitario',
      },
      tarifaAplicadaChofer: {
        idTarifa: general('2025-06-01'), nivel: 'general', nombreTarifa: 'General', seccion: 0, nombreSeccion: null, categoria: 1, nombreCategoria: 'Utilitario',
      },
      valoresNuevos: {
        cliente: { tarifaBase: 1100, kmAdicional: 50, acompValor: 0, adExtraValor: 25.5, aCobrar: 1175.5 },
        chofer: { tarifaBase: 900, kmAdicional: 30, acompValor: 0, adExtraValor: 0, aPagar: 930 },
      },
      multiplicadorCliente: 1, multiplicadorChofer: 1, adExtra: { concepto: 'peaje', valorCliente: 25.5, valorChofer: 0 },
      estado: { ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false } },
      resumenProcesado: true, listaParaCerrar: null,
    } as unknown as Operacion);
  });

  it('numera por fecha y, a igual fecha, por idOperacion como número: 13 dígitos antes que 16', async () => {
    const { b, ops } = await correr();
    const numeros = Object.entries(ops).sort((x, y) => x[1].numeroOperacion - y[1].numeroOperacion).map(([id]) => id);
    expect(numeros).toEqual(['o3', 'o2', 'o1', 'o4', 'o5', 'o6', 'o8', 'o7']);
    expect(ops['o2'].fecha).toBe('2025-03-10');
    expect(b['numeradores']).toEqual({ LQCL: { ultimoNumero: 7 }, OPER: { ultimoNumero: 8 } });
  });

  it('elimina la descartada abierta, y bloquea si no está abierta', async () => {
    const { ops, p } = await correr();
    expect(ops['o9']).toBeUndefined();
    expect([p.conteos['leidas'], p.conteos['eliminadas'], p.conteos['migradas']]).toEqual([9, 1, 8]);
    expect(await bloqueos(b => { b[OP]['o9']['estado'] = estadoViejo('cerrada'); })).toContain('no está abierta (cerrada): 1 operación(es) (o9)');
  });

  it('de proveedor: el snapshot con la razón social de hoy; de un recreado: su id del mapeo', async () => {
    const { ops } = await correr();
    expect(ops['o6'].proveedor).toEqual({ id: 'p1', razonSocial: 'Proveedor de hoy', cuit: 30222222229 });
    expect(ops['o6'].chofer.id).toBe('ch2');
    expect(ops['o8'].chofer.id).toBe('mig_chofer_2900');
    expect(ops['o8'].vehiculo.id).toBe('mig_vehiculo_mig_chofer_2900_0');
  });

  it('hojaRuta y observaciones null o ausentes, y adExtraValor ausente', async () => {
    const { ops } = await correr(b => {
      b[OP]['o1']['hojaRuta'] = null;
      delete b[OP]['o1']['observaciones'];
      delete b[OP]['o1']['documentacion'];
      delete b[OP]['o1']['adExtraConcepto'];
      for (const lado of ['cliente', 'chofer']) delete valoresDe(b, 'o1', lado)['adExtraValor'];
    });
    expect([ops['o1'].hojaRuta, ops['o1'].observaciones, ops['o1'].adExtra]).toEqual(['', '', null]);
    expect(ops['o1'].valoresNuevos?.cliente.adExtraValor).toBe(0);
    expect(ops['o1'].valoresNuevos?.chofer.adExtraValor).toBe(0);
  });

  it('acompañantes: con cada nombre del campo, con los dos y sin ninguno', async () => {
    const cantidad = async (extra: Doc) => {
      const { ops, p } = await correr(enO1(extra));
      return [ops['o1'].acompanianteCant, p.conteos['acompanianteCant_completados']];
    };
    // Las otras seis sin el campo son o2 a o7.
    expect(await cantidad({ acompaniante: true, acompanienteCant: 3 })).toEqual([3, 6]);
    expect(await cantidad({ acompaniante: true, acompanianteCant: 4 })).toEqual([4, 6]);
    expect(await cantidad({ acompaniante: true, acompanienteCant: 2, acompanianteCant: 2 })).toEqual([2, 6]);
    expect(await cantidad({ acompaniante: true })).toEqual([1, 7]);
    expect(await cantidad({ acompaniante: false })).toEqual([0, 7]);
    expect(await bloqueos(enO1({ acompanienteCant: 2, acompanianteCant: 3 }))).toContain('acompanienteCant y acompanianteCant difieren');
  });

  const inservibles: [string, Doc, string][] = [
    ['km', { km: '40' }, 'km no es un número finito'],
    ['multiplicador', { multiplicadorChofer: null }, 'multiplicadorChofer no es un número finito'],
    ['documentación con contenido', { documentacion: ['x'] }, 'trae documentacion'],
    ['cliente que no resuelve', { cliente: clienteViejo(1999) }, 'su cliente (1999) no resuelve'],
    ['proveedor que no resuelve', { chofer: choferViejo(2001, 3999) }, 'su proveedor (3999) no resuelve'],
    ['idProveedor ausente', { chofer: choferViejo(2001, 0, { idProveedor: undefined }) }, 'su proveedor (ausente) no resuelve'],
    ['categoría que la General no tiene', { chofer: choferViejo(2001, 0, { vehiculo: [unidad('AAA111', 9)] }) }, 'la General no tiene la categoría 9'],
    ['vehículo sin catOrden', { chofer: choferViejo(2001, 0, { vehiculo: [] }) }, 'su vehículo no tiene catOrden'],
    ['tarifaTipo vacío', { tarifaTipo: nivel() }, 'lado cliente: tarifaTipo sin ningún nivel'],
    ['eventual sin valor', { tarifaTipo: nivel('eventual'), tarifaEventual: null }, 'tarifaEventual.cliente.valor no es un número finito'],
  ];
  for (const [nombre, extra, esperado] of inservibles) {
    it(`bloquea: ${nombre}`, async () => {
      expect(await bloqueos(enO1(extra))).toContain(esperado);
    });
  }

  it('bloquea un valor no finito, y agrupa los iguales con su cantidad y cinco ids', async () => {
    const texto = await bloqueos(b => {
      for (const id of ['o1', 'o2', 'o3', 'o4', 'o5', 'o6']) valoresDe(b, id, 'chofer')['aPagar'] = NaN;
    });
    expect(texto).toBe('valores.chofer.aPagar no es un número finito: 6 operación(es) (por ejemplo o3, o2, o1, o4, o5).');
  });

  it('los campos desconocidos se avisan por campo, no por operación', async () => {
    const { p } = await correr(b => {
      for (const id of ['o1', 'o2']) b[OP][id]['nuevoCampo'] = 1;
      (b[OP]['o3']['chofer'] as Doc)['raro'] = 'x';
    });
    expect(p.avisos).toEqual([
      'Campo desconocido "chofer.raro", que no se copia: 1 operación(es) (o3).',
      'Campo desconocido "nuevoCampo", que no se copia: 2 operación(es) (o2, o1).',
    ]);
  });
});

describe('H5 — estados (RD27)', () => {
  const SI = { cliente: true, chofer: true };
  const NO = { cliente: false, chofer: false };
  const CLIENTE = { cliente: true, chofer: false };
  const CHOFER = { cliente: false, chofer: true };
  const filas: [string[], Operacion['estado'], boolean][] = [
    [['facturada'], { ciclo: 'liquidada', liquidacion: SI, proforma: NO }, true],
    [['facChofer', 'facCliente'], { ciclo: 'liquidada', liquidacion: SI, proforma: NO }, true],
    [['facCliente'], { ciclo: 'cerrada', liquidacion: CLIENTE, proforma: NO }, true],
    [['facChofer'], { ciclo: 'cerrada', liquidacion: CHOFER, proforma: NO }, true],
    [['cerrada'], { ciclo: 'cerrada', liquidacion: NO, proforma: NO }, true],
    [['proformaCh'], { ciclo: 'cerrada', liquidacion: NO, proforma: CHOFER }, true],
    [['facCliente', 'proformaCh'], { ciclo: 'cerrada', liquidacion: CLIENTE, proforma: CHOFER }, true],
    [['abierta'], { ciclo: 'abierta', liquidacion: NO, proforma: NO }, false],
    [['proformaCl'], { ciclo: 'cerrada', liquidacion: NO, proforma: CLIENTE }, true],
    [['facChofer', 'proformaCl'], { ciclo: 'cerrada', liquidacion: CHOFER, proforma: CLIENTE }, true],
    [['proformaCh', 'proformaCl'], { ciclo: 'cerrada', liquidacion: NO, proforma: SI }, true],
  ];
  it('la tabla tiene once filas, y acá están todas', () => {
    expect(filas.map(([k]) => k.join(' + ')).sort()).toEqual(Object.keys(ESTADOS).sort());
  });
  for (const [claves, esperado, resumenProcesado] of filas) {
    it(claves.join(' + '), async () => {
      const { ops, p } = await correr(enO1({ estado: estadoViejo(...claves) }));
      expect(ops['o1'].estado).toEqual(esperado);
      expect(ops['o1'].resumenProcesado).toBe(resumenProcesado);
      expect(ops['o1'].listaParaCerrar).toBeNull();
      expect(p.conteos[`estado: ${claves.join(' + ')}`]).toBeGreaterThan(0);
    });
  }

  it('otra combinación, ninguna clave o un valor raro: bloqueo agrupado por combinación', async () => {
    expect(await bloqueos(enO1({ estado: estadoViejo('abierta', 'cerrada') }))).toBe('estado sin traducción (abierta + cerrada): 1 operación(es) (o1).');
    expect(await bloqueos(enO1({ estado: estadoViejo() }))).toContain('(ninguna clave en true)');
    expect(await bloqueos(enO1({ estado: { cerrada: 1 } }))).toContain('(cerrada=1)');
    expect(await bloqueos(enO1({ estado: { constructor: true } }))).toContain('(constructor)');
  });

  it('el informe: abiertas con su número, proformas y vivas por categoría', async () => {
    const { informe, p } = await correr();
    expect(informe.abiertas).toEqual([{ id: 'o7', numeroOperacion: 8, fecha: '2026-12-20', idOperacionViejo: '1700000000007' }]);
    expect(informe.proformas.map(x => [x.id, x.estadoViejo])).toEqual([['o5', 'proformaCh']]);
    expect(Object.entries(informe.vivasPorCategoria).map(([k, v]) => [k, v.map(x => x.id)])).toEqual([
      ['facCliente', ['o3']], ['facChofer', ['o4']], ['proformaCh', ['o5']], ['cerrada', ['o6']], ['abierta', ['o7']],
    ]);
    expect([p.conteos['ciclo_liquidada'], p.conteos['ciclo_cerrada'], p.conteos['ciclo_abierta']]).toEqual([3, 4, 1]);
  });
});

describe('H5 — vehículos', () => {
  const idDeO1 = async (cambiar: (b: Base) => void) => {
    const { ops, p, informe } = await correr(cambiar);
    return { id: ops['o1'].vehiculo.id, p, informe };
  };

  it('a) el del arreglo del chofer, aunque otro tenga la misma patente; sin mirar guiones ni mayúsculas', async () => {
    const { id, p } = await idDeO1(b => {
      b['vehiculos']['otro'] = vehiculo('AAA111', deChofer('ch1'));
      b['vehiculos']['mig_vehiculo_ch1_0']['dominio'] = 'aaa-111';
    });
    expect(id).toBe('mig_vehiculo_ch1_0');
    expect([p.conteos['vehiculo_delChofer'], p.conteos['vehiculo_delDuenio']]).toEqual([8, 0]);
  });

  it('un chofer cuyo id empieza igual no se confunde', async () => {
    const { id } = await idDeO1(b => { b['vehiculos'] = { ...b['vehiculos'], mig_vehiculo_ch1_x_0: vehiculo('AAA111', deChofer('ch1_x')) }; });
    expect(id).toBe('mig_vehiculo_ch1_0');
  });

  it('b) otro del mismo dueño: del proveedor de la operación, o del chofer si es directa', async () => {
    const { b, p } = await plan(x => {
      x['vehiculos'] = {
        propio: vehiculo('AAA111', deChofer('ch1')), mig_vehiculo_ch9_0: vehiculo('BBB222', deProveedor('p1')),
        ajeno: vehiculo('BBB222', deChofer('ch2')), c: vehiculo('CCC333', deChofer('mig_chofer_2900')),
      };
    });
    expect(p.bloqueos).toEqual([]);
    aplicar(b, p.escrituras);
    const ops = b[OP] as unknown as Record<string, Operacion>;
    expect([ops['o1'].vehiculo.id, ops['o6'].vehiculo.id]).toEqual(['propio', 'mig_vehiculo_ch9_0']);
    expect(p.conteos['vehiculo_delDuenio']).toBe(8);
    expect(p.avisos).toEqual([]);
  });

  it('c) de otro dueño: va, con aviso y en el informe', async () => {
    const { id, p, informe } = await idDeO1(b => {
      delete b['vehiculos']['mig_vehiculo_ch1_0'];
      b['vehiculos']['z'] = vehiculo('AAA111', deChofer('ch2'));
    });
    expect(id).toBe('z');
    expect(p.avisos.join()).toContain('no es de su chofer ni de su dueño: va z');
    expect(informe.vehiculosPorRevisar.find(x => x.id === 'o1')).toEqual({
      id: 'o1', numeroOperacion: 3, fecha: '2025-06-10', idVehiculo: 'z', nivel: 'deOtro', desempate: 'no', candidatos: ['z'],
      patente: 'AAA111', chofer: 'Apellido2001 Nombre',
    });
  });

  it('empate: lo deciden marca, modelo y catOrden; si siguen iguales, la primera posición con aviso', async () => {
    const dos = (extra: Doc) => (b: Base) => {
      delete b['vehiculos']['mig_vehiculo_ch1_0'];
      b['vehiculos']['mig_vehiculo_ch1_10'] = vehiculo('AAA111', deChofer('ch1'));
      b['vehiculos']['mig_vehiculo_ch1_2'] = vehiculo('AAA111', deChofer('ch1'), 1, extra);
    };
    const distintos = await idDeO1(dos({ modelo: 'Otro' }));
    expect(distintos.id).toBe('mig_vehiculo_ch1_10');
    expect(distintos.p.conteos['vehiculo_desempate_congelado']).toBeGreaterThan(0);
    expect(distintos.p.avisos).toEqual([]);
    const iguales = await idDeO1(dos({}));
    expect(iguales.id).toBe('mig_vehiculo_ch1_2');
    expect(iguales.p.avisos.join()).toContain('tiene 2 vehículos iguales: va el primero');
    expect(iguales.informe.vehiculosPorRevisar.find(x => x.id === 'o1')?.candidatos).toEqual(['mig_vehiculo_ch1_2', 'mig_vehiculo_ch1_10']);
  });

  it('sin candidato: un bloqueo por chofer y patente, con la cantidad', async () => {
    expect(await bloqueos(b => { delete b['vehiculos']['mig_vehiculo_ch1_0']; }))
      .toContain('la patente "AAA111" de Apellido2001 Nombre (ch1) no está en vehiculos: 6 operación(es)');
  });
});

describe('H5 — tarifa aplicada (RD24, RD26)', () => {
  const refs = (op: Operacion) => [op.tarifaAplicadaCliente, op.tarifaAplicadaChofer].map(r => r && [r.nivel, r.idTarifa]);

  it('Especial de un lado y General del otro', async () => {
    const { ops, p } = await correr();
    expect(refs(ops['o4'])).toEqual([['especial', `mig_tarifa_EspCliente_${idDe('2025-04-01')}`], ['general', general('2025-06-01')]]);
    expect(p.conteos['ref_cliente_especial_registrada']).toBe(1);
  });

  it('Especial sin la categoría del vehículo: la General de la fecha', async () => {
    const { ops, p } = await correr(b => { b[OP]['o4']['chofer'] = choferViejo(2001, 0, { vehiculo: [unidad('AAA111', 2)] }); });
    expect(refs(ops['o4'])[0]).toEqual(['general', general('2025-06-01')]);
    expect(ops['o4'].tarifaAplicadaCliente?.nombreCategoria).toBe('Chasis');
    expect(p.conteos['ref_cliente_general_sinCategoria']).toBe(1);
  });

  it('chofer de proveedor en una general: el lado proveedor de la General', async () => {
    const { ops } = await correr(b => { b[OP]['o6'] = { ...opVieja(1700000000006), chofer: b[OP]['o6']['chofer'], patenteChofer: 'BBB222' }; });
    expect(refs(ops['o6'])).toEqual([['general', general('2025-06-01')], ['general', general('2025-06-01')]]);
  });

  it('Personalizada: la misma referencia en los dos lados, con su sección y categoría', async () => {
    const { ops } = await correr();
    expect(ops['o5'].tarifaAplicadaCliente).toEqual(jasmine.objectContaining({
      nivel: 'personalizada', seccion: 1, nombreSeccion: 'Reparto', categoria: 2, nombreCategoria: 'Larga',
    }));
    expect(ops['o5'].tarifaAplicadaChofer).toEqual(ops['o5'].tarifaAplicadaCliente);
  });

  it('Personalizada cuya versión de la fecha no tiene la sección: la registrada, con aviso; si tampoco, bloqueo', async () => {
    const v1 = `mig_tarifa_PersCliente_${PERS_V1}`;
    const cambiar = (b: Base) => {
      (b[OP]['o5']['cliente'] as Doc)['idTarifa'] = PERS_V1;
      b[OP]['o5']['tarifaPersonalizada'] = { seccion: 3, categoria: 1 };
    };
    const { ops, p, informe } = await correr(b => {
      cambiar(b);
      (b['tarifas'][v1]['secciones'] as Doc[]).push({ orden: 3, nombre: 'Vieja', categorias: [{ orden: 1, nombre: 'Unica', aCobrar: 900, aPagar: 700 }] });
    });
    expect(ops['o5'].tarifaAplicadaCliente?.idTarifa).toBe(v1);
    expect(p.avisos.join()).toContain('va la registrada: 1 operación(es) (o5)');
    expect(informe.personalizadasConLaRegistrada.map(x => x.id)).toEqual(['o5']);
    expect(await bloqueos(cambiar)).toContain('ni la registrada tienen la sección 3, categoría 1');
  });

  it('Personalizada sin tarifas de su cliente: bloqueo', async () => {
    expect(await bloqueos(b => { (b[OP]['o5']['cliente'] as Doc)['idCliente'] = 1003; })).toContain('Personalizada, sin versión personalizada');
  });
});

describe('H5 — tableros y eventuales', () => {
  it('un tablero por fecha, con sus items en orden de número y el timestamp de la medianoche argentina', async () => {
    const { b } = await correr();
    expect(Object.keys(b['asignaciones']).sort()).toEqual(['2025-03-10', '2025-06-10', '2026-12-20']);
    const t = b['asignaciones']['2025-06-10'] as unknown as { asignado: boolean; timestamp: number; items: Doc[] };
    expect([t.asignado, new Date(t.timestamp).toISOString()]).toEqual([true, '2025-06-10T03:00:00.000Z']);
    expect(t.items.map(i => i['idOperacion'])).toEqual(['o1', 'o4', 'o5', 'o6', 'o8']);
    expect(t.items[0]).toEqual({
      idItem: 'mig_item_o1', idCliente: 'c3', sujeto: { tipo: 'directo', idChofer: 'ch1', idVehiculo: 'mig_vehiculo_ch1_0' },
      ref: { dominio: 'AAA111', categoria: { catOrden: 1, nombre: 'Utilitario' }, asignadoA: { tipo: 'chofer', idChofer: 'ch1', nombre: 'Nombre', apellido: 'Apellido2001' } },
      observacion: 'obs', hojaDeRuta: 'HR 1', idOperacion: 'o1', estado: { estado: 'activa' },
    });
    expect(t.items[3]['sujeto']).toEqual({ tipo: 'proveedor', idProveedor: 'p1', idChofer: 'ch2', idVehiculo: 'mig_vehiculo_ch2_0' });
    expect((t.items[3]['ref'] as Doc)['asignadoA']).toEqual({ tipo: 'proveedor', idProveedor: 'p1', razonSocial: 'Proveedor de hoy' });
    expect(medianocheArgentina('2025-01-01')).toBe(Date.parse('2025-01-01T00:00:00-03:00'));
  });

  it('eventual cerrada: sin referencias y con su registro; abierta: sin registro', async () => {
    const { b, ops, p } = await correr();
    expect(ops['o6'].datosTarifaEventual).toEqual({ cliente: { concepto: 'flete', valor: 5000 }, chofer: { concepto: 'viaje', valor: 4000 } });
    expect([ops['o6'].tarifaAplicadaCliente, ops['o6'].tarifaAplicadaChofer]).toEqual([null, null]);
    expect(b['registrosOpEventuales']).toEqual({
      mig_eventual_o6: {
        idOperacion: 'o6', fecha: '2025-06-10', idCliente: 'c3', idChofer: 'ch2', idProveedor: 'p1', estado: 'activo',
        cliente: { concepto: 'flete', valor: 5000 }, chofer: null, proveedor: { concepto: 'viaje', valor: 4000 },
      },
    });
    expect([p.conteos['eventuales'], p.conteos['registrosEventuales']]).toEqual([2, 1]);
  });

  it('eventual de chofer directo: el lado chofer va en chofer', async () => {
    const { b } = await correr(x => { x[OP]['o7']['estado'] = estadoViejo('cerrada'); });
    expect(b['registrosOpEventuales']['mig_eventual_o7']).toEqual(jasmine.objectContaining({
      idProveedor: null, chofer: { concepto: 'viaje', valor: 200 }, proveedor: null,
    }));
  });

  it('una no eventual con datos en tarifaEventual: aviso', async () => {
    const { p } = await correr(enO1({ tarifaEventual: { cliente: { concepto: '', valor: 5 }, chofer: {} } }));
    expect(p.avisos.join()).toContain('trae tarifaEventual con datos');
  });
});

describe('H5 — plata', () => {
  it('las sumas de antes y de después, en centavos, sin las descartadas', async () => {
    const { p } = await correr(b => {
      b[OP]['o9']['valores'] = { cliente: { aCobrar: 999 }, chofer: { aPagar: 999 } };
      valoresDe(b, 'o1', 'cliente')['aCobrar'] = 1175.6;
      valoresDe(b, 'o2', 'cliente')['aCobrar'] = 1175.7;
    });
    expect(p.conteos['suma_aCobrar_antes']).toBe(12254.3);
    expect(p.conteos['suma_aCobrar_despues']).toBe(12254.3);
    expect([p.conteos['suma_aPagar_antes'], p.conteos['suma_aPagar_despues']]).toEqual([9540, 9540]);
  });

  it('bloquea si lo armado no suma lo mismo que lo viejo', async () => {
    const b = await base();
    const mapeo = mapeoDe(b[OP]);
    // Un importe que cambia entre una lectura y la otra: la copia y la suma no ven lo mismo.
    let lecturas = 0;
    const leer = async (c: string) => {
      const docs = await lector(b)(c);
      const o1 = c === OP ? docs.find(d => d.id === 'o1') : undefined;
      if (o1) Object.defineProperty((o1.data['valores'] as Record<string, Doc>)['chofer'], 'aPagar', { enumerable: true, get: () => 930 + lecturas++ });
      return docs;
    };
    const p = await prepararOperaciones(leer, async () => mapeo);
    expect(p.bloqueos).toEqual([jasmine.stringContaining('Control de plata: la suma de aPagar')]);
  });

  it('una diferencia de un centavo es un problema', () => {
    expect(problemasDePlata({ aCobrar: 10, aPagar: 5 }, { aCobrar: 10, aPagar: 5 })).toEqual([]);
    expect(problemasDePlata({ aCobrar: 10, aPagar: 5 }, { aCobrar: 10.01, aPagar: 5 })).toEqual([jasmine.stringContaining('aCobrar era 10 y quedó 10.01')]);
    expect(problemasDePlata({ aCobrar: 10, aPagar: 5 }, { aCobrar: 10, aPagar: 4.99 }).length).toBe(1);
  });

  it('con qué cuenta cierra el total', () => {
    expect(formaDelTotal(100, 0.5, 10, 60.01)).toBe('conMultiplicador');
    expect(formaDelTotal(50, 0.5, 10, 60)).toBe('soloSinMultiplicar');
    expect(formaDelTotal(100, 1, 10, 110.02)).toBe('ninguna');
  });
});

/** Los importes viejos de un lado, con el total que se diga. */
const lado = (tarifaBase: number, total: number, kmAdicional = 0, adExtraValor = 0): Doc =>
  ({ tarifaBase, kmAdicional, acompValor: 0, adExtraValor, aCobrar: total, aPagar: total });
const valores = (cliente: Doc, chofer: Doc): Doc => {
  const { aPagar: _p, ...c } = cliente;
  const { aCobrar: _c, ...h } = chofer;
  return { valores: { cliente: c, chofer: h } };
};

const eventualDe = (cliente: unknown, chofer: unknown): Doc =>
  ({ tarifaEventual: { cliente: { concepto: 'flete', valor: cliente }, chofer: { concepto: 'viaje', valor: chofer } } });

/** Los lectores del modelo nuevo, sobre cada operación migrada, dan los totales viejos. */
async function idaYVuelta(cambiar: (b: Base) => void) {
  const viejas = await base();
  cambiar(viejas);
  const corrida = await correr(cambiar);
  const [cliente, chofer, resumen] = [new ValoresOpClienteService(), new ValoresOpChoferService(), new ResumenOpFactoryService()];
  expect(Object.keys(corrida.ops).length).toBe(8);
  for (const [id, op] of Object.entries(corrida.ops)) {
    const aCobrar = valoresDe(viejas, id, 'cliente')['aCobrar'] as number;
    const aPagar = valoresDe(viejas, id, 'chofer')['aPagar'] as number;
    expect(cliente.calcularValoresCliente(op).total).withContext(`${id} cliente`).toBeCloseTo(aCobrar, 2);
    expect(chofer.calcularValoresChofer(op).total).withContext(`${id} chofer`).toBeCloseTo(aPagar, 2);
    const aporte = resumen.aporteDeOperacion(op);
    for (const [l, total] of [[aporte.cliente, aCobrar], [aporte.chofer, aPagar]] as const) {
      expect(l.total).withContext(id).toBe(total);
      expect(l.tarifaBase + l.kmAdicional + l.acompValor + l.adExtraValor).withContext(id).toBeCloseTo(total, 2);
    }
  }
  return corrida;
}

/** El motor de la app sobre las tarifas y los choferes de la base. */
function motor(b: Base): ValoresTarifaService {
  const conId = <T>(c: string) => Object.entries(b[c]).map(([id, d]) => ({ ...d, id, idTarifa: id, type: 'added' }) as unknown as ConIdType<T>);
  const [t, e] = [conId<Tarifa>('tarifas'), conId<TarifaEspecial>('tarifasEspeciales')];
  return new ValoresTarifaService({
    getTarifaPorId: (id: string) => t.find(x => x.idTarifa === id),
    getTarifaEspecialPorId: (id: string) => e.find(x => x.idTarifa === id),
    getTarifaGeneralVigente: (f: string) => vigentesEnFecha(t.filter(x => x.nivel === 'general'), f)[0],
  } as unknown as TarifarioService, { getChoferPorId: (id: string) => b['choferes'][id] } as unknown as ChoferService);
}

describe('H5 — la tarifa base se guarda sin multiplicar (RD28)', () => {
  const base1 = (ops: Record<string, Operacion>) => ops['o1'].valoresNuevos?.cliente.tarifaBase;
  const conCliente = (multiplicadorCliente: number, cliente: Doc) =>
    correr(enO1({ multiplicadorCliente, ...valores(cliente, lado(900, 900)) }));

  it('divide la que venía multiplicada: 1,5 y 0,5; con 1 no cambia', async () => {
    expect(base1((await conCliente(1.5, lado(1500, 1550, 50))).ops)).toBe(1000);
    expect(base1((await conCliente(0.5, lado(500, 550, 50))).ops)).toBe(1000);
    const uno = await conCliente(1, lado(500, 550, 50));
    expect(base1(uno.ops)).toBe(500);
    expect(uno.p.conteos['base_cliente_convertidas']).toBe(0);
  });

  it('multiplicador 0 con todo en 0: no cambia', async () => {
    const { ops, p } = await conCliente(0, lado(0, 0));
    expect([base1(ops), ops['o1'].multiplicadorCliente]).toEqual([0, 0]);
    expect(p.avisos).toEqual([]);
  });

  it('redondea a centavos sólo si vuelve a dar la vieja; si no, guarda el cociente', () => {
    expect(sinMultiplicar(100, 0.7)).toBe(142.86);
    // 66,67 × 1,5 = 100,005: medio centavo justo.
    expect(sinMultiplicar(100, 1.5)).toBe(100 / 1.5);
    expect(sinMultiplicar(100, 1.9)).toBe(52.63);
    expect(sinMultiplicar(100.01, 1.9)).toBe(100.01 / 1.9);
  });

  it('una con el cociente inexacto conserva su total', async () => {
    const { ops } = await conCliente(1.5, lado(100, 150, 50));
    expect(base1(ops)).toBe(100 / 1.5);
    expect(ops['o1'].valoresNuevos?.cliente.aCobrar).toBe(150);
  });

  it('una con la base ya cruda no se divide', async () => {
    const { ops, p } = await conCliente(1.5, lado(1100, 1700, 50));
    expect(base1(ops)).toBe(1100);
    expect(p.conteos['base_cliente_convertidas']).toBe(0);
    expect(p.avisos).toEqual([]);
  });

  it('cada lado con su multiplicador y su forma; lo demás queda idéntico, y va al informe', async () => {
    const { ops, p, informe } = await correr(b => {
      Object.assign(b[OP]['o1'], { multiplicadorCliente: 1.5, multiplicadorChofer: 0.5 }, valores(lado(1500, 1550, 50), lado(400, 420, 20)));
      Object.assign(b[OP]['o3'], { multiplicadorCliente: 2, multiplicadorChofer: 1.5 }, valores(lado(1000, 2000), lado(1275, 1275)));
    });
    expect(ops['o1'].valoresNuevos).toEqual({
      cliente: { tarifaBase: 1000, kmAdicional: 50, acompValor: 0, adExtraValor: 0, aCobrar: 1550 },
      chofer: { tarifaBase: 800, kmAdicional: 20, acompValor: 0, adExtraValor: 0, aPagar: 420 },
    });
    expect([ops['o3'].valoresNuevos?.cliente.tarifaBase, ops['o3'].valoresNuevos?.chofer.tarifaBase]).toEqual([1000, 850]);
    const c = p.conteos;
    expect([c['base_cliente_convertidas'], c['base_cliente_convertidas_vivas']]).toEqual([1, 0]);
    expect([c['base_chofer_convertidas'], c['base_chofer_convertidas_vivas']]).toEqual([2, 1]);
    expect([c['total_chofer_soloSinMultiplicar'], c['total_chofer_soloSinMultiplicar_vivas']]).toEqual([2, 1]);
    expect(informe.basesConvertidas.map(x => [x.id, x.lado, x.viva, x.baseVieja, x.multiplicador, x.baseNueva])).toEqual([
      ['o3', 'chofer', true, 1275, 1.5, 850], ['o1', 'cliente', false, 1500, 1.5, 1000], ['o1', 'chofer', false, 400, 0.5, 800],
    ]);
    expect(informe.corregidas).toEqual([]);
    expect(p.avisos).toEqual([
      jasmine.stringContaining('Lado cliente: 1 (0 vivas) traían'), jasmine.stringContaining('Lado cliente: la tarifa base no es la de su tarifa en 2 (0 libres'),
      jasmine.stringContaining('Lado chofer: 2 (1 vivas) traían'), jasmine.stringContaining('Lado chofer: la tarifa base no es la de su tarifa en 1 (0 libres'),
    ]);
  });

  it('una eventual: la base queda en el valor eventual, que ya venía sin multiplicar', async () => {
    const { ops } = await correr(b => {
      Object.assign(b[OP]['o6'], { multiplicadorCliente: 1.5, multiplicadorChofer: 0.5 }, valores(lado(7500, 7500), lado(2000, 2000)));
    });
    const { datosTarifaEventual, valoresNuevos } = ops['o6'];
    expect([datosTarifaEventual?.cliente.valor, datosTarifaEventual?.chofer.valor]).toEqual([5000, 4000]);
    expect([valoresNuevos?.cliente.tarifaBase, valoresNuevos?.chofer.tarifaBase]).toEqual([5000, 4000]);
  });

  it('bloquea si con la base convertida no da el total viejo', async () => {
    // Traía un centavo de diferencia, y el redondeo de la base suma otro poco.
    expect(await bloqueos(enO1({ multiplicadorCliente: 0.7, ...valores(lado(100, 99.99), lado(900, 900)) })))
      .toBe('lado cliente: las partes nuevas no dan su total viejo: 1 operación(es) (o1).');
  });

  it('ida y vuelta: los lectores del modelo nuevo dan los totales viejos', async () => {
    const { informe } = await idaYVuelta(b => {
      Object.assign(b[OP]['o1'], { multiplicadorCliente: 1.5, multiplicadorChofer: 0.7 }, valores(lado(100, 150, 50), lado(100, 120, 20)));
      Object.assign(b[OP]['o3'], { multiplicadorCliente: 0, multiplicadorChofer: 1.5 }, valores(lado(0, 0), lado(1500, 1500)));
      Object.assign(b[OP]['o5'], { multiplicadorCliente: 2, multiplicadorChofer: 2 }, valores(lado(1800, 1800), lado(1400, 1400)));
      Object.assign(b[OP]['o6'], { multiplicadorCliente: 1.5, multiplicadorChofer: 0.5 }, valores(lado(7500, 7600, 100), lado(2000, 2000)));
      Object.assign(b[OP]['o7'], { multiplicadorCliente: 1.5, multiplicadorChofer: 1.5 }, valores(lado(300, 450), lado(200, 300)));
    });
    expect(informe.corregidas).toEqual([]);
  });
});

describe('H5 — manda el importe que figura (RD29)', () => {
  /** o1 con estos importes; multiplicador 1 salvo que se diga otro. */
  const o1 = async (cliente: Doc, chofer: Doc = lado(900, 900), extra: Doc = {}) => {
    const r = await idaYVuelta(enO1({ ...valores(cliente, chofer), ...extra }));
    const op = r.ops['o1'];
    const deCliente = r.informe.corregidas.filter(x => x.id === 'o1' && x.lado === 'cliente');
    return { ...r, op, cliente: op.valoresNuevos?.cliente, chofer: op.valoresNuevos?.chofer, reglas: deCliente.flatMap(x => x.reglas) };
  };
  const EN_CERO = { tarifaBase: 0, kmAdicional: 0, acompValor: 0, adExtraValor: 0 };

  it('1) total 0 con partes: 87.000 + 14.000 de km', async () => {
    const { op, cliente, reglas, p } = await o1(lado(87000, 0, 14000));
    expect(cliente).toEqual({ ...EN_CERO, aCobrar: 0 });
    expect([op.multiplicadorCliente, reglas]).toEqual([0, ['totalCero']]);
    expect([p.conteos['rd29_cliente_totalCero'], p.conteos['rd29_cliente_totalCero_vivas']]).toEqual([1, 0]);
    expect(p.avisos).toEqual([jasmine.stringContaining('Lado cliente: 1 (0 vivas) tenían el total en 0')]);
  });

  it('1) total 0 con 90.000 × 0,5; y con multiplicador 0 y km sueltos', async () => {
    const medio = await o1(lado(90000, 0), undefined, { multiplicadorCliente: 0.5 });
    expect([medio.op.multiplicadorCliente, medio.cliente, medio.reglas]).toEqual([0, { ...EN_CERO, aCobrar: 0 }, ['totalCero']]);
    const cero = await o1(lado(90000, 0, 14000), undefined, { multiplicadorCliente: 0 });
    expect([cero.op.multiplicadorCliente, cero.cliente, cero.reglas]).toEqual([0, { ...EN_CERO, aCobrar: 0 }, ['totalCero']]);
  });

  it('1) total 0 con las partes en 0: lo decide el precio de su tarifa', async () => {
    const conPrecio = await o1(lado(0, 0));
    expect([conPrecio.op.multiplicadorCliente, conPrecio.reglas]).toEqual([0, ['totalCero']]);
    // La General de su fecha, con la categoría en 0: el viaje valía 0.
    const { ops, informe } = await correr(b => {
      Object.assign(b[OP]['o1'], valores(lado(0, 0), lado(900, 900)));
      const categorias = (b['tarifas'][general('2025-06-01')]['secciones'] as Doc[])[0]['categorias'] as Doc[];
      Object.assign(categorias.find(c => c['orden'] === 1) ?? {}, { aCobrar: 0 });
    });
    expect(ops['o1'].multiplicadorCliente).toBe(1);
    expect(informe.corregidas).toEqual([]);
  });

  it('1) el precio es el de la columna del lado: chofer, proveedor, especial y eventual', async () => {
    const enCero = (id: string, l: 'Cliente' | 'Chofer', tocar: (b: Base) => void) => correr(b => {
      const v = valoresDe(b, id, l.toLowerCase());
      Object.assign(v, lado(0, 0));
      delete v[l === 'Cliente' ? 'aPagar' : 'aCobrar'];
      tocar(b);
    }).then(({ ops }) => ops[id][`multiplicador${l}`]);
    const precio = (coleccion: string, id: string, campo: string) => (b: Base) => {
      (((b[coleccion][id]['secciones'] as Doc[])[0]['categorias'] as Doc[]).find(c => c['orden'] === 1) as Doc)[campo] = 0;
    };
    const nada = () => {};
    const vigente = general('2025-06-01');
    expect(await enCero('o1', 'Chofer', nada)).toBe(0);
    expect(await enCero('o1', 'Chofer', precio('tarifas', vigente, 'aPagar'))).toBe(1);
    expect(await enCero('o1', 'Chofer', precio('tarifas', vigente, 'aPagarProveedor'))).toBe(0);
    const deProveedor = (b: Base) => { b[OP]['o1'] = { ...b[OP]['o1'], chofer: b[OP]['o6']['chofer'], patenteChofer: 'BBB222' }; };
    expect(await enCero('o1', 'Chofer', b => { deProveedor(b); precio('tarifas', vigente, 'aPagarProveedor')(b); })).toBe(1);
    expect(await enCero('o1', 'Chofer', b => { deProveedor(b); precio('tarifas', vigente, 'aPagar')(b); })).toBe(0);
    const especial = `mig_tarifa_EspCliente_${ESP_CLIENTE}`;
    expect(await enCero('o4', 'Cliente', nada)).toBe(0);
    expect(await enCero('o4', 'Cliente', precio('tarifasEspeciales', especial, 'valor'))).toBe(1);
    expect(await enCero('o6', 'Cliente', nada)).toBe(0);
    expect(await enCero('o6', 'Cliente', b => { ((b[OP]['o6']['tarifaEventual'] as Doc)['cliente'] as Doc)['valor'] = 0; })).toBe(1);
  });

  it('con multiplicador 0 se conserva el adicional que se había cargado, como hace la app', async () => {
    const { op, cliente } = await o1(lado(0, 0, 0, 500));
    expect([op.multiplicadorCliente, cliente?.adExtraValor]).toEqual([0, 0]);
    expect(op.adExtra).toEqual({ concepto: 'peaje', valorCliente: 500, valorChofer: 0 });
  });

  it('1 y 2) la especial de los dos lados', async () => {
    const { ops, informe } = await idaYVuelta(b => Object.assign(b[OP]['o4'], {
      estado: estadoViejo('facCliente'), multiplicadorCliente: 0, multiplicadorChofer: 0.5, ...valores(lado(340000, 340000), lado(0, 0)),
    }));
    expect([ops['o4'].multiplicadorCliente, ops['o4'].multiplicadorChofer]).toEqual([1, 0]);
    expect(ops['o4'].valoresNuevos?.cliente).toEqual({ ...EN_CERO, tarifaBase: 340000, aCobrar: 340000 });
    expect(ops['o4'].tarifaBaseManualCliente).toBe(340000);
    expect(informe.corregidas).toEqual([
      {
        id: 'o4', numeroOperacion: 4, fecha: '2025-06-10', lado: 'cliente', viva: true, reglas: ['multiplicadorCero'], total: 340000,
        antes: { multiplicador: 0, ...EN_CERO, tarifaBase: 340000 },
        despues: { multiplicador: 1, ...EN_CERO, tarifaBase: 340000, tarifaBaseManual: 340000 },
      },
      {
        id: 'o4', numeroOperacion: 4, fecha: '2025-06-10', lado: 'chofer', viva: true, reglas: ['totalCero'], total: 0,
        antes: { multiplicador: 0.5, ...EN_CERO }, despues: { multiplicador: 0, ...EN_CERO, tarifaBaseManual: null },
      },
    ]);
  });

  it('2) multiplicador 0 y con 1 tampoco cierra: sigue por la base manual', async () => {
    const { op, cliente, reglas, p } = await o1(lado(500, 1000, 100), undefined, { multiplicadorCliente: 0 });
    expect([op.multiplicadorCliente, cliente?.tarifaBase, op.tarifaBaseManualCliente]).toEqual([1, 900, 900]);
    expect(reglas).toEqual(['multiplicadorCero', 'baseManual']);
    expect([p.conteos['rd29_cliente_multiplicadorCero'], p.conteos['rd29_cliente_baseManual']]).toEqual([1, 1]);
    // Cerraba sólo porque el multiplicador anulaba la base, con el total en los km.
    const enKm = await o1(lado(0, 100, 100), undefined, { multiplicadorCliente: 0 });
    expect([enKm.op.multiplicadorCliente, enKm.reglas]).toEqual([1, ['multiplicadorCero']]);
  });

  describe('3) Personalizada por km', () => {
    const conPrecio = (aCobrar: number, aPagar: number) => (b: Base) => {
      const secciones = Object.entries(b['tarifas']).filter(([id]) => id.includes('PersCliente')).flatMap(([, t]) => t['secciones'] as Doc[]);
      for (const c of secciones.flatMap(x => x['categorias'] as Doc[])) if (c['orden'] === 2) Object.assign(c, { aCobrar, aPagar });
    };
    const todoEnElTotal = (b: Base) => Object.assign(b[OP]['o5'], valores(lado(0, 152000, 0, 2000), lado(0, 98000)));

    it('con precio 0, los dos lados: el importe va a los km', async () => {
      const { ops, p } = await idaYVuelta(b => { conPrecio(0, 0)(b); todoEnElTotal(b); });
      expect(ops['o5'].valoresNuevos).toEqual({
        cliente: { ...EN_CERO, kmAdicional: 150000, adExtraValor: 2000, aCobrar: 152000 },
        chofer: { ...EN_CERO, kmAdicional: 98000, aPagar: 98000 },
      });
      expect('tarifaBaseManualCliente' in ops['o5'] || 'tarifaBaseManualChofer' in ops['o5']).toBeFalse();
      expect([p.conteos['rd29_cliente_kmPersonalizada'], p.conteos['rd29_chofer_kmPersonalizada_vivas']]).toEqual([1, 1]);
    });

    it('con un precio distinto de 0 va por la base manual', async () => {
      const { ops } = await idaYVuelta(todoEnElTotal);
      expect(ops['o5'].valoresNuevos?.cliente).toEqual({ ...EN_CERO, tarifaBase: 150000, adExtraValor: 2000, aCobrar: 152000 });
      expect([ops['o5'].tarifaBaseManualCliente, ops['o5'].tarifaBaseManualChofer]).toEqual([150000, 98000]);
    });

    it('si los km dieran negativos, bloquea', async () => {
      expect(await bloqueos(b => { conPrecio(0, 0)(b); Object.assign(b[OP]['o5'], valores(lado(0, 100, 0, 500), lado(0, 98000))); }))
        .toContain('lado cliente: los adicionales superan el total: los km darían negativos: 1 operación(es) (o5).');
    });
  });

  it('4) base manual: los casos de la copia', async () => {
    const caso = async (multiplicadorCliente: number, cliente: Doc) => {
      const r = await o1(cliente, undefined, { multiplicadorCliente });
      expect(r.reglas).toEqual(['baseManual']);
      expect(r.op.multiplicadorCliente).toBe(multiplicadorCliente);
      expect(r.op.tarifaBaseManualCliente).toBe(r.cliente?.tarifaBase);
      expect('tarifaBaseManualChofer' in r.op).toBeFalse();
      return r.cliente;
    };
    expect(await caso(0.5, lado(0, 33000))).toEqual({ ...EN_CERO, tarifaBase: 66000, aCobrar: 33000 });
    expect(await caso(1, lado(66000, 48500, 14000))).toEqual({ ...EN_CERO, tarifaBase: 34500, kmAdicional: 14000, aCobrar: 48500 });
    expect(await caso(1, lado(2142, 2142000))).toEqual({ ...EN_CERO, tarifaBase: 2142000, aCobrar: 2142000 });
    expect(await caso(1, lado(310000, 310000, 0, 50000))).toEqual({ ...EN_CERO, tarifaBase: 260000, adExtraValor: 50000, aCobrar: 310000 });
  });

  it('4) una base que daría negativa bloquea', async () => {
    expect(await bloqueos(enO1(valores(lado(66000, 10000, 14000), lado(900, 900)))))
      .toBe('lado cliente: los adicionales superan el total: la tarifa base daría negativa: 1 operación(es) (o1).');
  });

  describe('recalcular con el motor real no cambia el total', () => {
    const recalcular = ({ b, op }: { b: Base; op: Operacion }) => motor(b).calcularCierre(structuredClone(op)).op.valoresNuevos;

    it('con tarifa base manual, y con multiplicador 0', async () => {
      const manual = await o1(lado(2142, 2142000), lado(87000, 0, 14000));
      expect(recalcular(manual)).toEqual(manual.op.valoresNuevos);
      const mitad = await o1(lado(0, 33000), lado(0, 0), { multiplicadorCliente: 0.5 });
      expect(recalcular(mitad)).toEqual(mitad.op.valoresNuevos);
    });

    it('en una eventual editada, el valor pasa a ser el importe final', async () => {
      const { b, ops, p, informe } = await idaYVuelta(x => Object.assign(x[OP]['o6'], valores(lado(5000, 7000), lado(4000, 4000))));
      expect(ops['o6'].datosTarifaEventual?.cliente).toEqual({ concepto: 'flete', valor: 7000 });
      expect('tarifaBaseManualCliente' in ops['o6']).toBeFalse();
      expect(recalcular({ b, op: ops['o6'] })).toEqual(ops['o6'].valoresNuevos ?? null);
      expect(p.conteos['rd29_cliente_baseManual_vivas']).toBe(1);
      expect(informe.corregidas[0].despues.tarifaBaseManual).toBeNull();
    });

    it('en una eventual, RD29 mira el valor que se había cargado', async () => {
      const { ops } = await idaYVuelta(x => {
        Object.assign(x[OP]['o6'], valores(lado(0, 0), lado(4000, 4000)));
        Object.assign(x[OP]['o7'], eventualDe(0, 200), valores(lado(0, 0), lado(200, 200)));
      });
      expect([ops['o6'].multiplicadorCliente, ops['o6'].datosTarifaEventual?.cliente.valor]).toEqual([0, 5000]);
      expect([ops['o7'].multiplicadorCliente, ops['o7'].datosTarifaEventual?.cliente.valor]).toEqual([1, 0]);
    });
  });
});

describe('H5 — eventuales con el valor como texto', () => {
  it('lee los que no son ambiguos', () => {
    const casos: [string, number | null][] = [
      ['140.000,00', 140000], ['190.000,00', 190000], ['242000', 242000], ['1.500', 1500], ['1.234.567,5', 1234567.5], ['0', 0], ['10,25', 10.25],
      ['140000.50', null], ['1.50', null], ['', null], [' ', null], ['abc', null], ['$ 100', null], ['1.500.00', null], ['0.500', null],
      ['1,500', null], ['1,', null], ['-5', null], ['1500.000', null], ['1e5', null],
    ];
    for (const [texto, valor] of casos) expect(importeDeTexto(texto)).withContext(`"${texto}"`).toBe(valor);
  });

  const conTexto = (cliente: unknown, chofer: unknown, bases: [number, number] = [190000, 140000]) => (b: Base) => {
    b[OP]['o6']['estado'] = estadoViejo('facturada');
    Object.assign(b[OP]['o6'], eventualDe(cliente, chofer), valores(lado(bases[0], bases[0]), lado(bases[1], bases[1])));
  };

  it('convierte y avisa; si es lo liquidado, queda ése', async () => {
    const { b, ops, p, informe } = await idaYVuelta(conTexto('190.000,00', '140.000,00'));
    expect(ops['o6'].datosTarifaEventual).toEqual({ cliente: { concepto: 'flete', valor: 190000 }, chofer: { concepto: 'viaje', valor: 140000 } });
    expect(b['registrosOpEventuales']['mig_eventual_o6']['cliente']).toEqual({ concepto: 'flete', valor: 190000 });
    expect([p.conteos['eventual_cliente_textoConvertido'], p.conteos['eventual_chofer_textoConvertido']]).toEqual([1, 1]);
    expect(informe.textosConvertidos.map(x => [x.id, x.lado, x.texto, x.valor])).toEqual([
      ['o6', 'chofer', '140.000,00', 140000], ['o6', 'cliente', '190.000,00', 190000],
    ]);
    expect(informe.protegidasLiquidadas).toEqual([]);
    expect(p.avisos.join()).toContain('tarifaEventual.cliente.valor venía como texto y se convirtió a número: 1 operación(es) (o6)');
  });

  it('las dos de la copia: el valor y su registro pasan a ser lo liquidado (RD30)', async () => {
    const caso = async (cliente: unknown, chofer: unknown, bases: [number, number]) => {
      const { b, ops } = await idaYVuelta(conTexto(cliente, chofer, bases));
      const registro = b['registrosOpEventuales']['mig_eventual_o6'];
      const esperado = { cliente: { concepto: 'flete', valor: bases[0] }, chofer: { concepto: 'viaje', valor: bases[1] } };
      expect(ops['o6'].datosTarifaEventual).toEqual(esperado);
      expect([registro['cliente'], registro['proveedor'], registro['chofer']]).toEqual([esperado.cliente, esperado.chofer, null]);
      expect('tarifaBaseManualCliente' in ops['o6'] || 'tarifaBaseManualChofer' in ops['o6']).toBeFalse();
    };
    await caso('190.000,00', '140.000,00', [190000, 280000]);
    await caso(155000, '242000', [170000, 251000]);
  });

  it('un texto ambiguo bloquea, y en valores cualquier texto', async () => {
    expect(await bloqueos(conTexto('140000.50', 1))).toContain('tarifaEventual.cliente.valor es un texto que no se puede leer sin ambigüedad');
    expect(await bloqueos(conTexto(1, ''))).toContain('tarifaEventual.chofer.valor es un texto que no se puede leer sin ambigüedad');
    expect(await bloqueos(b => { valoresDe(b, 'o1', 'cliente')['aCobrar'] = '1175'; })).toContain('valores.cliente.aCobrar no es un número finito');
  });
});

describe('H5 — un importe que no es el de su tarifa queda protegido (RD30)', () => {
  /** El precio de la categoría de o1, en una versión de la General. */
  const precio = (campos: Doc, version = '2025-06-01') => (b: Base) => {
    const categorias = (b['tarifas'][general(version)]['secciones'] as Doc[])[0]['categorias'] as Doc[];
    Object.assign(categorias.find(c => c['orden'] === 1) as Doc, campos);
  };

  it('180.174,29 con precio 170.000: libre, en proforma y liquidado', async () => {
    for (const [clave, situacion] of [['cerrada', 'libre'], ['proformaCh', 'proforma'], ['facturada', 'liquidado']]) {
      const { ops, p, informe } = await idaYVuelta(b => {
        precio({ aPagar: 170000 })(b);
        Object.assign(b[OP]['o1'], { estado: estadoViejo(clave) }, valores(lado(1100, 1100), lado(180174.29, 180174.29)));
      });
      expect(ops['o1'].tarifaBaseManualChofer).withContext(clave).toBe(180174.29);
      expect('tarifaBaseManualCliente' in ops['o1']).toBeFalse();
      expect(p.conteos[`protegida_chofer_noEventual_${situacion}`]).withContext(clave).toBeGreaterThan(0);
      const suya = informe.protegidas.find(x => x.id === 'o1');
      if (situacion === 'liquidado') expect(suya).toBeUndefined();
      else expect(suya).toEqual(jasmine.objectContaining({ lado: 'chofer', situacion, tarifaBase: 180174.29, precio: 170000, diferencia: -10174.29 }));
    }
  });

  it('con el precio exacto no lleva el campo, tampoco si la base la completó RD29', async () => {
    const { ops, p, informe } = await idaYVuelta(b => Object.assign(b[OP]['o1'], valores(lado(1.1, 1100), lado(900, 900))));
    for (const op of Object.values(ops)) expect('tarifaBaseManualCliente' in op || 'tarifaBaseManualChofer' in op).toBeFalse();
    expect(p.conteos['rd29_cliente_baseManual']).toBe(1);
    expect([informe.protegidas, informe.protegidasLiquidadas]).toEqual([[], []]);
  });

  it('la eventual de 277.000 con valor 211.617,12, y su registro', async () => {
    const { b, ops, p, informe } = await idaYVuelta(x => Object.assign(x[OP]['o6'], eventualDe(211617.12, 4000), valores(lado(277000, 277000), lado(4000, 4000))));
    expect(ops['o6'].datosTarifaEventual).toEqual({ cliente: { concepto: 'flete', valor: 277000 }, chofer: { concepto: 'viaje', valor: 4000 } });
    expect('tarifaBaseManualCliente' in ops['o6']).toBeFalse();
    expect(b['registrosOpEventuales']['mig_eventual_o6']['cliente']).toEqual({ concepto: 'flete', valor: 277000 });
    expect(p.conteos['protegida_cliente_eventual_libre']).toBe(1);
    expect(informe.protegidas.map(x => [x.id, x.nivel, x.precio, x.diferencia, x.origen])).toEqual([['o6', 'eventual', 211617.12, -65382.88, null]]);
  });

  it('multiplicador 0,7 con base 161.700 y precio 231.000: sigue en 113.190', async () => {
    const { ops, informe } = await idaYVuelta(b => {
      precio({ aPagar: 231000 })(b);
      Object.assign(b[OP]['o1'], { multiplicadorChofer: 0.7, estado: estadoViejo('facCliente') }, valores(lado(1100, 1100), lado(161700, 113190)));
    });
    expect(ops['o1'].valoresNuevos?.chofer).toEqual({ tarifaBase: 161700, kmAdicional: 0, acompValor: 0, adExtraValor: 0, aPagar: 113190 });
    expect([ops['o1'].multiplicadorChofer, ops['o1'].tarifaBaseManualChofer]).toEqual([0.7, 161700]);
    expect(informe.protegidas.find(x => x.id === 'o1')?.diferencia).toBe(48510);
  });

  it('cuenta de qué versión es la base, y resume las liquidadas por mes, lado y nivel', async () => {
    const { p, informe } = await correr(b => {
      // o3, del 10/03, libre del lado chofer: 900 es el precio de la General de junio.
      Object.assign(b[OP]['o3'], { multiplicadorChofer: 2 }, valores(lado(1100, 1100), lado(900, 1800)));
      // o8, de junio, liquidada: 850 es el de la de marzo.
      Object.assign(b[OP]['o8'], valores(lado(1100, 1100), lado(850, 850)));
      Object.assign(b[OP]['o1'], valores(lado(1100, 1100), lado(777, 777)));
    });
    expect(informe.protegidas.map(x => [x.id, x.lado, x.precio, x.diferencia, x.origen])).toEqual([['o3', 'chofer', 850, -100, 'posterior']]);
    expect(['posterior_libre', 'anterior_liquidado', 'ninguna_liquidado', 'posterior_liquidado'].map(x => p.conteos[`protegida_chofer_origen_${x}`])).toEqual([1, 1, 1, 0]);
    expect(informe.protegidasLiquidadas).toEqual([{ mes: '2025-06', lado: 'chofer', nivel: 'general', cantidad: 2, diferencia: 173 }]);
    expect([p.conteos['protegida_chofer_sube'], p.conteos['protegida_chofer_baja']]).toEqual([173, 100]);
    const avisos = p.avisos.join();
    expect(avisos).toContain('Lado chofer: la tarifa base no es la de su tarifa en 3 (1 libres, 0 en proforma y 2 liquidados) no eventuales');
    expect(avisos).toContain('Quedan protegidas');
    expect(avisos).toContain('100 a favor de la empresa y 173 en contra');
    expect(avisos).toContain('1 tienen el precio de una versión posterior, 1 el de una anterior');
  });

  it('un chofer que cambió de contratación: el motor mira la de hoy, y queda protegida', async () => {
    const { b, ops, informe } = await idaYVuelta(x => {
      x['choferes']['ch1']['contratacion'] = { tipo: 'proveedor', idProveedor: 'p1' };
      Object.assign(x[OP]['o1'], { estado: estadoViejo('cerrada') }, valores(lado(1100, 1100), lado(900, 900)));
    });
    expect([ops['o1'].proveedor, ops['o1'].tarifaBaseManualChofer]).toEqual([null, 900]);
    expect(informe.protegidas.find(x => x.id === 'o1' && x.lado === 'chofer')).toEqual(jasmine.objectContaining({ precio: 950, origen: 'contratacion' }));
    const sola = { ...structuredClone(ops['o1']), tarifaBaseManualChofer: null };
    expect(motor(b).calcularCierre(sola).op.valoresNuevos?.chofer.aPagar).toBe(950);
  });

  describe('editar la observación de un InformeOp, con los servicios reales', () => {
    /** Los dos totales, de la operación y de los InformeOp, después de editar `op` sin tocar sus valores. */
    function editar(b: Base, op: Operacion): number[] {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [{ provide: ValoresTarifaService, useValue: motor(b) }] });
      const operacionVieja = { ...op, idOperacion: 'x', id: 'x' } as ConId<Operacion>;
      const informe = (id: string) =>
        ({ id, idInfOp: id, estado: 'activo', idInfLiq: null, datosOperacion: {}, contraParte: { monto: 0 } }) as unknown as ConId<InformeOpNuevo>;
      const r = TestBed.inject(EdicionInformeOpService).calcular({
        operacionVieja, operacionEditada: { ...structuredClone(operacionVieja), observaciones: 'otra' },
        ladoEditado: 'cliente', informeEditado: informe('a'), contraparte: informe('b'), ladosConservados: [],
      });
      if ('error' in r) throw new Error(r.error);
      expect(r.operacion.observaciones).toBe('otra');
      const contraparte = r.contraparte?.informe as InformeOpNuevo;
      const v = r.operacion.valoresNuevos;
      return [v?.cliente.aCobrar ?? NaN, v?.chofer.aPagar ?? NaN, r.informeEditado.valores.total, contraparte.valores.total];
    }

    for (const [nombre, id, sinProteger] of [
      ['general', 'o1', { tarifaBaseManualCliente: null, tarifaBaseManualChofer: null }],
      ['eventual', 'o6', { datosTarifaEventual: { cliente: { concepto: '', valor: 5000 }, chofer: { concepto: '', valor: 4000 } } }],
    ] as [string, string, Partial<Operacion>][]) {
      it(`${nombre}: los totales no cambian, y sin la protección sí`, async () => {
        const { b, ops } = await idaYVuelta(x => Object.assign(x[OP][id], valores(lado(123456.78, 123456.78), lado(98765.43, 98765.43))));
        expect(editar(b, ops[id])).toEqual([123456.78, 98765.43, 123456.78, 98765.43]);
        const [aCobrar, aPagar] = editar(b, { ...ops[id], ...sinProteger });
        expect([aCobrar, aPagar]).toEqual(id === 'o1' ? [1100, 900] : [5000, 4000]);
      });
    }
  });
});

describe('H5 — pre-condiciones: no se arma nada', () => {
  const casos: [string, (b: Base) => void, string][] = [
    ['sin el mapeo de tarifas', b => { b['_backup_mapeoTarifas'] = {}; }, 'Ejecutá H4'],
    ['una operación ya migrada', b => { b[OP]['o1']['estado'] = { ciclo: 'cerrada' }; }, '1 ya en la forma nueva (o1)'],
    ['sin idOperacion numérico', b => { b[OP]['o1']['idOperacion'] = '17'; }, '1 sin idOperacion numérico (o1)'],
    ['una que el mapeo no tiene', b => { b[OP]['nueva'] = opVieja(1); }, '1 no están en el mapeo con su idOperacion (nueva)'],
    ['una que falta', b => { delete b[OP]['o1']; }, 'faltan 1 que están en el mapeo (o1)'],
    ['vehiculos vacía', b => { b['vehiculos'] = {}; }, 'vehiculos está vacía'],
    ['sin General activa', b => { b['tarifas'][general('2025-06-01')]['activo'] = false; }, 'hay 0 Generales activas'],
    ['un tablero de la app', b => { b['asignaciones']['2026-01-01'] = { items: [{ idItem: 'uuid' }] }; }, 'asignaciones: 1 tablero(s) que no son de la migración'],
    ['un registro de la app', b => { b['registrosOpEventuales']['x'] = {}; }, 'registrosOpEventuales: 1 registro(s)'],
  ];
  for (const [nombre, cambiar, esperado] of casos) {
    it(nombre, async () => {
      const { p } = await plan(() => {}, cambiar);
      expect(p.bloqueos.join('\n')).toContain(esperado);
      expect(p.escrituras).toEqual([]);
    });
  }

  it('sin el mapeo de ids', async () => {
    const p = await prepararOperaciones(lector(await base()), async () => { throw new Error('Ejecutá H0.'); });
    expect(p.bloqueos).toEqual(['Ejecutá H0.']);
  });

  it('un OPER con otro número bloquea; con el mismo, no', async () => {
    expect(await bloqueos(b => { b['numeradores']['OPER'] = { ultimoNumero: 3 }; })).toContain('ultimoNumero 3 y H5 escribiría 8');
    await correr(b => { b['numeradores']['OPER'] = { ultimoNumero: 8 }; });
  });

  it('repetirla con las operaciones reimportadas: elimina lo que ya no corresponde', async () => {
    const { b, p } = await correr(x => {
      x['asignaciones']['2020-01-01'] = { items: [{ idItem: 'mig_item_vieja' }] };
      x['registrosOpEventuales']['mig_eventual_vieja'] = {};
    });
    expect(p.conteos['eliminadosDeUnaCorridaAnterior']).toBe(2);
    expect(b['asignaciones']['2020-01-01']).toBeUndefined();
    expect(b['registrosOpEventuales']['mig_eventual_vieja']).toBeUndefined();
  });
});

describe('H5 — verificación', () => {
  async function conCambio(cambiar: (b: Base) => void): Promise<string> {
    const { b, p } = await plan();
    aplicar(b, p.escrituras);
    cambiar(b);
    return (await p.verificar()).join('\n');
  }

  it('un documento alterado, uno que falta y uno de más', async () => {
    const alterado = await conCambio(b => { ((b[OP]['o1']['valoresNuevos'] as Doc)['cliente'] as Doc)['aCobrar'] = 1; });
    expect(alterado).toContain('operaciones/o1: distinto de lo armado en valoresNuevos.');
    expect(alterado).toContain('Control de plata: la suma de aCobrar');
    const falta = await conCambio(b => { delete b[OP]['o1']; });
    expect(falta).toContain('operaciones/o1: no está en la base.');
    expect(falta).toContain('hueco(s)');
    expect(falta).toContain('hay un item de la operación o1, que no existe');
    expect(await conCambio(b => { b[OP]['mas'] = b[OP]['o1']; })).toContain('operaciones/mas: está en la base y no se armó.');
  });

  const casos: [string, (b: Base) => void, string][] = [
    ['una descartada que sigue', b => { b[OP]['o9'] = { estado: { abierta: true } }; }, 'o9: es una descartada y sigue en la base'],
    ['OPER', b => { b['numeradores']['OPER'] = { ultimoNumero: 1 }; }, 'ultimoNumero es 1 y hay 8'],
    ['una entidad que no existe', b => { delete b['vehiculos']['mig_vehiculo_ch1_0']; }, 'su vehiculo (mig_vehiculo_ch1_0) no existe'],
    ['una referencia nula', b => { b[OP]['o1']['tarifaAplicadaChofer'] = null; }, 'no es eventual y no tiene tarifaAplicadaChofer'],
    ['una categoría que no existe', b => { (b[OP]['o1']['tarifaAplicadaCliente'] as Doc)['categoria'] = 9; }, 'tarifaAplicadaCliente apunta a una versión, sección o categoría que no existe'],
    ['un tablero de menos', b => { delete b['asignaciones']['2025-03-10']; }, 'hay 2 tableros y 3 fechas'],
    ['un timestamp de otro día', b => { b['asignaciones']['2025-03-10']['timestamp'] = Date.parse('2025-03-10'); }, 'asignaciones/2025-03-10: su fecha o su timestamp'],
    ['un registro de menos', b => { b['registrosOpEventuales'] = {}; }, 'o6: es eventual y no tiene su registro'],
    ['un registro de más', b => { b['registrosOpEventuales']['mig_eventual_o1'] = { idOperacion: 'o1' }; }, 'o1: tiene un registro de eventual que no le corresponde'],
  ];
  for (const [nombre, cambiar, esperado] of casos) {
    it(nombre, async () => { expect(await conCambio(cambiar)).toContain(esperado); });
  }

  it('dos totales alterados que se compensan en la suma', async () => {
    const texto = await conCambio(b => {
      const cobrar = (id: string) => ((b[OP][id]['valoresNuevos'] as Doc)['cliente'] as Doc);
      cobrar('o1')['aCobrar'] = 1185.5;
      cobrar('o2')['aCobrar'] = 1165.5;
    });
    expect(texto).not.toContain('Control de plata');
    expect(texto).toContain('operaciones/o1: su aCobrar era 1175.5 y quedó 1185.5.');
    expect(texto).toContain('operaciones/o2: su aCobrar era 1175.5 y quedó 1165.5.');
  });

  it('una tarifa base que no da su total', async () => {
    const texto = await conCambio(b => { ((b[OP]['o1']['valoresNuevos'] as Doc)['chofer'] as Doc)['tarifaBase'] = 450; });
    expect(texto).toContain('operaciones/o1: del lado chofer, tarifa base × multiplicador más los adicionales no da su total.');
    expect(texto).not.toContain('su aPagar');
  });

  it('un lado sin proteger, y una eventual con base manual', async () => {
    const { b, p } = await plan(x => Object.assign(x[OP]['o1'], valores(lado(1100, 1100), lado(777, 777))));
    aplicar(b, p.escrituras);
    expect(await p.verificar()).toEqual([]);
    delete b[OP]['o1']['tarifaBaseManualChofer'];
    b[OP]['o6']['tarifaBaseManualCliente'] = 5000;
    const texto = (await p.verificar()).join('\n');
    expect(texto).toContain('operaciones/o1: lado chofer: su tarifa base no está protegida, un recálculo la cambiaría.');
    expect(texto).toContain('operaciones/o6: lado cliente: es eventual y tiene tarifa base manual, que el motor no mira.');
  });

  it('sin escribir nada: lista hasta 50 problemas, con el total', async () => {
    const { p } = await plan(b => { for (let i = 0; i < 60; i++) b[OP][`x${i}`] = opVieja(5000 + i); });
    const problemas = await p.verificar();
    expect(problemas.length).toBe(MAX_PROBLEMAS + 1);
    expect(problemas[0]).toMatch(/^\d{3,} problemas en total/);
  });
});

describe('las otras herramientas después de H5', () => {
  it('H0, H1 y H4 se bloquean y dicen por qué', async () => {
    const { b } = await correr();
    const mapeo = async () => mapeoDe({});
    const h0 = await prepararMapeo(lector(b), '2026-12-25', '2026-12-25T12:00:00.000Z');
    expect(h0.bloqueos).toEqual([jasmine.stringContaining('H5 ya corrió. H0 lee el modelo viejo')]);
    const h1 = await prepararEntidades(lector(b), mapeo);
    expect(h1.escrituras).toEqual([]);
    expect(h1.bloqueos[0]).toContain('H5 ya corrió. H1 lee el modelo viejo');
    const h4 = await prepararTarifas(lector(b), mapeo, '2026-12-25');
    expect(h4.escrituras).toEqual([]);
    expect(h4.bloqueos.join()).toContain('operaciones: 8 ya migrada(s)');
  });
});
