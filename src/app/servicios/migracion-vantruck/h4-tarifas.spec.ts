import { ConIdType } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { NivelTarifa, Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';
import { vigentesEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
import {
  base, cargarMapeo, CHOFER_V1, CHOFER_V2, CHOFER_V3, CLIENTE_V1, CLIENTE_V2, ESP_CHOFER, ESP_CLIENTE, HOY, idDe, km,
  PERS_V1, PERS_V2, personalizada, PROVEEDOR_V1, version,
} from './h4-tarifas.fixtures';
import { prepararTarifas } from './h4-tarifas.service';
import { EspecialDoc, InformeTarifas, instanteDeIdTarifa, TarifaDoc } from './h4-tarifas.util';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { EntradaMapeoTarifa } from './mapeo-tarifas.util';
import { problemasDelPlan } from './validacion-plan.util';

const preparar = (b: Base) => prepararTarifas(lector(b), cargarMapeo, HOY);

async function plan(cambiar: (b: Base) => void = () => {}) {
  const b = base();
  cambiar(b);
  return { b, p: await preparar(b) };
}

/** Aplica el plan y devuelve lo que quedó en la base, sin bloqueos y verificado. */
async function correr(cambiar: (b: Base) => void = () => {}) {
  const { b, p } = await plan(cambiar);
  expect(p.bloqueos).toEqual([]);
  expect(problemasDelPlan(p.escrituras)).toEqual([]);
  aplicar(b, p.escrituras);
  expect(await p.verificar()).toEqual([]);
  return {
    b, p,
    tarifas: b['tarifas'] as unknown as Record<string, TarifaDoc>,
    especiales: b['tarifasEspeciales'] as unknown as Record<string, EspecialDoc>,
    mapeo: b['_backup_mapeoTarifas'] as unknown as Record<string, EntradaMapeoTarifa>,
    informe: p.informe as InformeTarifas,
  };
}

const general = (fecha: string) => `mig_tarifa_General_${fecha}`;

async function bloqueos(cambiar: (b: Base) => void): Promise<string> {
  return (await plan(cambiar)).p.bloqueos.join('\n');
}

describe('H4 — General fundida', () => {
  it('una versión por fecha en que cambió algún lado, con cada lado al cierre de ese día', async () => {
    const { tarifas, informe } = await correr();
    expect(informe.general).toEqual([
      { id: general('2025-01-10'), fecha: '2025-01-10', cambian: ['cliente', 'chofer'], sale: { cliente: `${CLIENTE_V1}`, chofer: `${CHOFER_V1}`, proveedor: `${PROVEEDOR_V1}` } },
      { id: general('2025-02-01'), fecha: '2025-02-01', cambian: ['proveedor'], sale: { cliente: `${CLIENTE_V1}`, chofer: `${CHOFER_V1}`, proveedor: `${PROVEEDOR_V1}` } },
      { id: general('2025-03-10'), fecha: '2025-03-10', cambian: ['cliente', 'chofer'], sale: { cliente: `${CLIENTE_V2}`, chofer: `${CHOFER_V2}`, proveedor: `${PROVEEDOR_V1}` } },
      { id: general('2025-06-01'), fecha: '2025-06-01', cambian: ['chofer'], sale: { cliente: `${CLIENTE_V2}`, chofer: `${CHOFER_V3}`, proveedor: `${PROVEEDOR_V1}` } },
    ]);
    expect(tarifas[general('2025-06-01')]).toEqual({
      nivel: 'general', idEntidadDueño: null, nombre: 'General', modoTarifacion: 'categoria',
      kmDistancia: { primerSector: 50, sectoresSiguientes: 10 },
      secciones: [{
        orden: 0, nombre: null, categorias: [
          {
            orden: 1, nombre: 'Utilitario', aCobrar: 1100, aPagar: 900, aPagarProveedor: 950,
            adicionalKmACobrar: { primerSector: 110, sectoresSiguientes: 11 },
            adicionalKmAPagar: { primerSector: 90, sectoresSiguientes: 9 },
            adicionalKmAPagarProveedor: { primerSector: 95, sectoresSiguientes: 9 },
          },
          {
            orden: 2, nombre: 'Chasis', aCobrar: 2200, aPagar: 1800, aPagarProveedor: 1900,
            adicionalKmACobrar: { primerSector: 220, sectoresSiguientes: 22 },
            adicionalKmAPagar: { primerSector: 180, sectoresSiguientes: 18 },
            adicionalKmAPagarProveedor: { primerSector: 190, sectoresSiguientes: 19 },
          },
        ],
      }],
      acompanianteACobrar: 110, acompanianteAPagar: 90, acompanianteAPagarProveedor: 90,
      usaValoresProveedor: true, activo: true, vigenciaDesde: '2025-06-01',
      versionAnteriorId: general('2025-03-10'), fechaActualizacion: '2025-06-01', actualizadoPor: 'Migración',
    });
  });

  it('las reemplazadas quedan inactivas, con el inicio de la siguiente', async () => {
    const { tarifas } = await correr();
    const v = tarifas[general('2025-01-10')];
    expect([v.activo, v.versionAnteriorId, v.fechaActualizacion]).toEqual([false, null, '2025-02-01']);
  });

  it('un lado sin versión todavía usa su primera, con aviso', async () => {
    const { p, tarifas } = await correr();
    expect(tarifas[general('2025-01-10')].secciones[0].categorias[0].aPagarProveedor).toBe(950);
    expect(p.avisos.filter(a => a.includes('todavía no tenía versión')).length).toBe(1);
  });

  it('un idTarifa viejo queda en todas las versiones que lo contienen', async () => {
    const { mapeo } = await correr();
    expect(mapeo[CLIENTE_V2].idsNuevos).toEqual([general('2025-03-10'), general('2025-06-01')]);
    expect(mapeo[CLIENTE_V2].hasta).toBeNull();
    expect(mapeo[CHOFER_V2].idsNuevos).toEqual([general('2025-03-10')]);
    expect([mapeo[CHOFER_V2].desde, mapeo[CHOFER_V2].hasta]).toEqual(['2025-03-10', '2025-06-01']);
  });

  it('KmDistancia distinta entre lados: bloqueo en la vigente, aviso en una histórica', async () => {
    const distancia = (b: Base, c: string, id: string) => { (b[c][id]['adicionales'] as Doc)['KmDistancia'] = km(60, 10); };
    expect(await bloqueos(b => distancia(b, 'tarifasGralChofer', 'c'))).toContain('KmDistancia difiere');
    const { p, tarifas } = await correr(b => distancia(b, 'historialTarifasGralChofer', 'b'));
    expect(p.avisos.join()).toContain('General del 2025-03-10: KmDistancia difiere entre los lados (cliente 50/10, chofer 60/10, proveedor 50/10)');
    expect(tarifas[general('2025-03-10')].kmDistancia).toEqual({ primerSector: 50, sectoresSiguientes: 10 });
  });

  it('bloquea si los lados no tienen las mismas categorías, o si falta un vigente', async () => {
    expect(await bloqueos(b => { (b['tarifasGralProveedor']['a']['cargasGenerales'] as Doc[]).pop(); })).toContain('no tienen las mismas categorías');
    expect(await bloqueos(b => { b['tarifasGralChofer'] = {}; })).toContain('GralChofer: no tiene un documento vigente');
  });
});

describe('H4 — vigencia y linajes', () => {
  it('dos versiones el mismo día: queda la última por instante y la otra apunta a ella', async () => {
    const manana = idDe('2025-05-10', '08:00:00');
    const { p, tarifas, mapeo, informe } = await correr(b => { b['historialTarifasPersCliente']['x'] = personalizada(manana, 1, 1); });
    expect(tarifas[`mig_tarifa_PersCliente_${manana}`]).toBeUndefined();
    expect(tarifas[`mig_tarifa_PersCliente_${PERS_V2}`].versionAnteriorId).toBe(`mig_tarifa_PersCliente_${PERS_V1}`);
    expect(mapeo[manana]).toEqual(jasmine.objectContaining({ descartada: true, reemplazadaPor: `${PERS_V2}`, idsNuevos: [] }));
    expect(informe.descartadas).toEqual([{ familia: 'PersCliente', idTarifa: `${manana}`, fecha: '2025-05-10', reemplazadaPor: `${PERS_V2}` }]);
    expect(p.conteos['descartadasMismoDia']).toBe(1);
  });

  it('la descartada no se valida: un orden repetido en ella no bloquea', async () => {
    await correr(b => {
      const x = personalizada(idDe('2025-05-10', '08:00:00'), 1, 1);
      ((x['secciones'] as Doc[])[0]['categorias'] as Doc[])[1]['orden'] = 1;
      b['historialTarifasPersCliente']['x'] = x;
    });
  });

  it('el día es el de Argentina, y valen los idTarifa de 14 y 15 dígitos', () => {
    expect(instanteDeIdTarifa(String(idDe('2025-05-10', '23:30:00')))?.dia).toBe('2025-05-10');
    expect(instanteDeIdTarifa(`${idDe('2025-05-10')}12`)?.dia).toBe('2025-05-10');
    expect(instanteDeIdTarifa('123')).toBeNull();
  });

  it('bloquea un idTarifa fuera de rango, uno repetido y un vigente que no es el último', async () => {
    expect(await bloqueos(b => { b['tarifasPersCliente']['b']['idTarifa'] = 5; })).toContain('no da un instante');
    expect(await bloqueos(b => { b['tarifasPersCliente']['b']['idTarifa'] = idDe('2026-12-26'); })).toContain('no da un instante');
    expect(await bloqueos(b => { b['historialTarifasPersCliente']['x'] = personalizada(PERS_V1, 1, 1); })).toContain('es el mismo que el de');
    expect(await bloqueos(b => { b['historialTarifasPersCliente']['x'] = personalizada(idDe('2026-01-01'), 1, 1); })).toContain('tiene que ser uno solo y el último');
  });

  it('un linaje sin vigente queda dado de baja al día siguiente de su última operación', async () => {
    const chofer = idDe('2025-02-05');
    const conOperaciones = (operaciones: Record<string, Doc>) => correr(b => {
      b['historialTarifasEspChofer'] = { h: version(chofer, [[1, 'x', 700]], { idChofer: 2001 }) };
      b['operaciones'] = operaciones;
    });
    const sin = await conOperaciones({});
    expect(sin.especiales[`mig_tarifa_EspChofer_${chofer}`]).toEqual(jasmine.objectContaining({ activo: false, fechaActualizacion: '2025-02-06' }));
    expect(sin.mapeo[chofer].hasta).toBe('2025-02-06');
    expect(sin.informe.dadosDeBaja.length).toBe(1);

    // o2 está descartada en el mapeo: no cuenta.
    const con = await conOperaciones({
      o1: { fecha: '2025-08-20', chofer: { idTarifa: chofer } }, o2: { fecha: '2027-01-01', chofer: { idTarifa: chofer } },
    });
    expect(con.especiales[`mig_tarifa_EspChofer_${chofer}`].fechaActualizacion).toBe('2025-08-21');
  });
});

describe('H4 — Especiales', () => {
  it('conserva el orden, el valor, el km y el acompañante propios, con el nombre de la General', async () => {
    const { especiales } = await correr();
    expect(especiales[`mig_tarifa_EspCliente_${ESP_CLIENTE}`]).toEqual({
      nivel: 'especial', entidadTipo: 'cliente', idEntidadDueño: 'c2', alcance: { tipo: 'entidad' }, nombre: 'Especial Cliente Dos',
      modoTarifacion: 'categoria', kmDistancia: { primerSector: 100, sectoresSiguientes: 25 },
      secciones: [{ orden: 0, nombre: null, categorias: [{ orden: 1, nombre: 'Utilitario', valor: 1050, adicionalKm: { primerSector: 55, sectoresSiguientes: 5 } }] }],
      adicionalAcompaniante: 70, activo: true, vigenciaDesde: '2025-04-01', versionAnteriorId: null,
      fechaActualizacion: '2025-04-01', actualizadoPor: 'Migración',
    });
  });

  it('el alcance separa linajes, sólo en chofer y proveedor', async () => {
    const [propia, conCliente] = [idDe('2025-02-05'), idDe('2025-02-06')];
    const { p, especiales, mapeo } = await correr(b => {
      b['tarifasEspChofer'] = {
        a: version(propia, [[1, 'x', 700]], { idChofer: 2001 }),
        b: version(conCliente, [[1, 'x', 750]], { idChofer: 2001, idCliente: 1003 }),
      };
    });
    const [a, b] = [propia, conCliente].map(id => especiales[`mig_tarifa_EspChofer_${id}`]);
    expect(a.alcance).toEqual({ tipo: 'entidad' });
    expect(b.alcance).toEqual({ tipo: 'entidadCliente', idCliente: 'c3' });
    expect([a.activo, b.activo, b.versionAnteriorId]).toEqual([true, true, null]);
    expect([a.nombre, b.nombre]).toEqual(['Especial Uno Chofer', 'Especial Uno Chofer - Cliente Tres']);
    expect(mapeo[conCliente].alcance).toBe('c3');
    expect(p.avisos.join()).toContain('2 Especiales vigentes con distinto alcance');
  });

  it('una categoría que no está en la General bloquea', async () => {
    expect(await bloqueos(b => { b['tarifasEspCliente']['a'] = version(ESP_CLIENTE, [[9, 'x', 1]], { idCliente: 1002 }); })).toContain('la categoría 9 no existe en la General');
  });
});

describe('H4 — Especiales: las categorías de relleno (RD26)', () => {
  const ESP = `mig_tarifa_EspCliente_${ESP_CLIENTE}`;
  const especial = (...cargas: Parameters<typeof version>[1]) => (b: Base) => {
    b['tarifasEspCliente']['a'] = version(ESP_CLIENTE, cargas, { idCliente: 1002 });
  };
  const ordenes = (e: EspecialDoc) => e.secciones[0].categorias.map(c => c.orden);

  it('con otra con valor, la de 0 no se carga; también en una histórica, y si era null', async () => {
    const historica = idDe('2025-03-20');
    const { p, especiales, informe } = await correr(b => {
      especial([1, 'x', 1050], [2, 'x', 0])(b);
      b['historialTarifasEspCliente'] = { h: version(historica, [[1, 'x', null], [2, 'x', 900]], { idCliente: 1002 }) };
    });
    expect(ordenes(especiales[ESP])).toEqual([1]);
    expect(ordenes(especiales[`mig_tarifa_EspCliente_${historica}`])).toEqual([2]);
    expect(informe.especialesVigentes).toEqual([{ id: ESP, nombre: 'Especial Cliente Dos', quedan: ['Utilitario'], quitadas: ['Chasis'] }]);
    expect(informe.especialesVigentesEnCero).toEqual([]);
    expect([p.conteos['relleno_categoriasQuitadas'], p.conteos['relleno_versionesAfectadas'], p.conteos['relleno_vigentesAfectadas'],
      p.conteos['especial_versionesEnterasEnCero']]).toEqual([2, 2, 1, 0]);
  });

  it('entera en 0: es una decisión, se conserva', async () => {
    const { p, especiales, informe } = await correr(especial([1, 'x', 0], [2, 'x', 0]));
    expect(ordenes(especiales[ESP])).toEqual([1, 2]);
    expect(informe.especialesVigentesEnCero.map(e => e.categorias)).toEqual([['Utilitario', 'Chasis']]);
    expect([p.conteos['relleno_categoriasQuitadas'], p.conteos['especial_versionesEnterasEnCero']]).toEqual([0, 1]);
  });

  it('completa: no cambia, y su entidad no figura como parcial', async () => {
    const { p, especiales, informe } = await correr(especial([1, 'x', 1050], [2, 'x', 2050]));
    expect(ordenes(especiales[ESP])).toEqual([1, 2]);
    expect(p.conteos['relleno_versionesAfectadas']).toBe(0);
    expect(informe.entidadesConEspecialParcial).toEqual([]);
  });

  it('en 0 con adicional por km: se conserva, con aviso', async () => {
    for (const [primero, siguientes] of [[30, 0], [0, 3]]) {
      const { p, especiales, informe } = await correr(especial([1, 'x', 1050], [2, 'x', 0, primero, siguientes]));
      expect(ordenes(especiales[ESP])).toEqual([1, 2]);
      expect(p.avisos.join()).toContain('Chasis en 0 con adicional por km cargado');
      expect(informe.especialesVigentesEnCero.map(e => e.categorias)).toEqual([['Chasis']]);
    }
  });

  it('reejecutada sobre una corrida sin la regla: los mismos ids, y reemplaza el documento', async () => {
    const { b, p } = await correr(especial([1, 'x', 1050], [2, 'x', 0]));
    // Lo que dejaba H4 antes de RD26.
    ((b['tarifasEspeciales'][ESP]['secciones'] as Doc[])[0]['categorias'] as Doc[])
      .push({ orden: 2, nombre: 'Chasis', valor: 0, adicionalKm: km(0, 0) });
    const antes = Object.keys(b['tarifasEspeciales']);
    const problemas = (await p.verificar()).join('\n');
    expect(problemas).toContain('categoría 2 de relleno, cargada');
    expect(problemas).toContain('mezcla categorías en 0 sin adicional (Chasis)');

    const otra = await preparar(b);
    expect(otra.bloqueos).toEqual([]);
    expect(otra.escrituras.filter(e => e.modo === 'eliminar')).toEqual([]);
    aplicar(b, otra.escrituras);
    expect(await otra.verificar()).toEqual([]);
    expect(Object.keys(b['tarifasEspeciales'])).toEqual(antes);
    expect(ordenes(b['tarifasEspeciales'][ESP] as unknown as EspecialDoc)).toEqual([1]);
  });

  it('lista las entidades con sólo el nivel especial que no cubren todo, con el motivo', async () => {
    const sueltas = [idDe('2025-02-05'), idDe('2025-02-06')];
    const { informe } = await correr(b => {
      especial([1, 'x', 1050], [2, 'x', 0])(b);
      b['choferes']['ch1']['tarifasHabilitadas'] = [{ nivel: 'especial' }];
      b['proveedores']['p1']['tarifasHabilitadas'] = [{ nivel: 'especial' }, { nivel: 'general' }];
      b['choferes']['ch1']['activo'] = false;
      b['tarifasEspChofer'] = { a: version(sueltas[0], [[1, 'x', 700], [2, 'x', 800]], { idChofer: 2001, idCliente: 1003 }) };
      b['tarifasEspProveedor'] = { a: version(sueltas[1], [[1, 'x', 700], [2, 'x', 0]], { idProveedor: 3001 }) };
    });
    expect(informe.entidadesConEspecialParcial).toEqual([
      { tipo: 'cliente', id: 'c2', nombre: 'Cliente Dos', activa: true, motivos: ['sin Chasis'] },
      { tipo: 'chofer', id: 'ch1', nombre: 'Uno Chofer', activa: false, motivos: ['sólo vale con Cliente Tres'] },
    ]);
  });

  it('cuenta, por lado, las operaciones que usaban una categoría quitada', async () => {
    const tipo = (nivel: string): Doc => ({ [nivel]: true });
    const operacion = (catOrden: number, estado: Doc, extra: Doc = {}): Doc => ({
      fecha: '2025-05-01', tarifaTipo: tipo('especial'), patenteChofer: 'AA', estado,
      cliente: { idCliente: 1002, idTarifa: ESP_CLIENTE, tarifaTipo: tipo('especial') },
      chofer: { idChofer: 2001, idProveedor: 0, tarifaTipo: tipo('general'), vehiculo: [{ dominio: 'AA', categoria: { catOrden } }] },
      valores: { cliente: { tarifaBase: 0 }, chofer: { tarifaBase: 5 } }, ...extra,
    });
    const { p, informe } = await correr(b => {
      especial([1, 'x', 1050], [2, 'x', 0])(b);
      b['tarifasEspProveedor'] = { a: version(idDe('2025-02-06'), [[1, 'x', 700], [2, 'x', 0]], { idProveedor: 3001 }) };
      b['operaciones'] = {
        abierta: operacion(2, { abierta: true }),
        liquidada: operacion(2, { facturada: true }),
        // El otro lado liquidado no cuenta como liquidado de éste.
        sinLiquidar: operacion(2, { facChofer: true }, { valores: { cliente: { tarifaBase: 9 } } }),
        otraCategoria: operacion(1, { abierta: true }),
        general: operacion(2, { abierta: true }, { tarifaTipo: tipo('general') }),
        sinVehiculo: operacion(2, { abierta: true }, { patenteChofer: 'ZZ' }),
        deProveedor: operacion(2, { facChofer: true }, {
          cliente: { idCliente: 1003, tarifaTipo: tipo('general') },
          chofer: { idChofer: 2002, idProveedor: 3001, tarifaTipo: tipo('especial'), vehiculo: [{ dominio: 'AA', categoria: { catOrden: 2 } }] },
          valores: { chofer: { tarifaBase: 0 } },
        }),
        o2: operacion(2, { abierta: true }), // descartada en el mapeo
      };
    });
    expect(informe.impactoRelleno).toEqual({
      cliente: { operaciones: 3, abiertas: 1, sinLiquidar: 2, conTarifaBase: 1 },
      chofer: { operaciones: 1, abiertas: 0, sinLiquidar: 0, conTarifaBase: 0 },
    });
    expect(p.conteos['relleno_ladosSinEvaluar']).toBe(1);
    expect(p.avisos.join()).toContain('lado cliente, 3 (1 abiertas, 2 sin liquidar, 1 con tarifa base distinta de 0); lado chofer, 1 (');
  });
});

describe('H4 — KmDistancia', () => {
  const VIEJA = idDe('2025-02-05');
  /** Dos Especiales de chofer: la histórica y la vigente, con esas distancias. */
  const especiales = (historica: Doc, vigente: Doc, adicional: [number, number] = [0, 0]) => (b: Base) => {
    b['historialTarifasEspChofer'] = { h: version(VIEJA, [[1, 'x', 700]], { idChofer: 2001 }, 0, historica) };
    b['tarifasEspChofer'] = { v: version(ESP_CHOFER, [[1, 'x', 750, ...adicional], [2, 'x', 800]], { idChofer: 2001 }, 0, vigente) };
  };

  it('0/0 se carga tal cual, con aviso, también en la vigente', async () => {
    const { p, especiales: docs } = await correr(especiales(km(0, 0), km(0, 0)));
    expect(docs[`mig_tarifa_EspChofer_${ESP_CHOFER}`].kmDistancia).toEqual({ primerSector: 0, sectoresSiguientes: 0 });
    expect(p.avisos.filter(a => a.includes('KmDistancia 0/0. No cobra')).length).toBe(2);
    expect(p.avisos.join()).not.toContain('tiene adicionalKm cargado');
  });

  it('0/0 con un adicional en una categoría: otro aviso, y el valor se conserva', async () => {
    const { p, especiales: docs } = await correr(especiales(km(50, 10), km(0, 0), [0, 5]));
    expect(p.avisos.filter(a => a.includes('tiene adicionalKm cargado en la categoría 1 y no se cobra')).length).toBe(1);
    expect(docs[`mig_tarifa_EspChofer_${ESP_CHOFER}`].secciones[0].categorias[0].adicionalKm).toEqual({ primerSector: 0, sectoresSiguientes: 5 });
  });

  for (const [p, s] of [[50, 0], [-1, 0], [0, -1], [50, -10], [0, 10]]) {
    it(`${p}/${s}: bloquea en la vigente y avisa en una histórica`, async () => {
      expect(await bloqueos(especiales(km(50, 10), km(p, s)))).toContain('KmDistancia inválida');
      const historica = await correr(especiales(km(p, s), km(50, 10)));
      expect(historica.p.avisos.join()).toContain('KmDistancia inválida');
    });
  }

  it('en la Personalizada 0/0 sigue bloqueando: la app vieja sí cobraba', async () => {
    expect(await bloqueos(b => {
      b['tarifasPersCliente']['b'] = personalizada(PERS_V2, 600, 450, { adKmboolean: true, adicionales: { KmDistancia: km(0, 0) } });
    })).toContain('KmDistancia inválida');
  });
});

describe('H4 — Personalizadas', () => {
  it('el adicional por km va sólo con adKmboolean, y el acompañante sale de la General', async () => {
    const { tarifas } = await correr();
    const [v1, v2] = [PERS_V1, PERS_V2].map(id => tarifas[`mig_tarifa_PersCliente_${id}`]);
    expect(v1).toEqual(jasmine.objectContaining({
      nivel: 'personalizada', idEntidadDueño: 'c1', nombre: 'Personalizada Cliente Uno', modoTarifacion: 'categoria', kmDistancia: null,
      activo: false, fechaActualizacion: '2025-05-10', usaValoresProveedor: false,
      secciones: [{ orden: 1, nombre: 'Reparto', categorias: [{ orden: 1, nombre: 'Corta', aCobrar: 500, aPagar: 400 }, { orden: 2, nombre: 'Larga', aCobrar: 900, aPagar: 700 }] }],
    }));
    // El último día de v1 (09/05) regían la segunda de cliente y la segunda de chofer.
    expect([v1.acompanianteACobrar, v1.acompanianteAPagar]).toEqual([110, 85]);
    expect([v2.acompanianteACobrar, v2.acompanianteAPagar]).toEqual([110, 90]);
    expect(v2.kmDistancia).toEqual({ primerSector: 80, sectoresSiguientes: 20 });
    expect(v2.secciones[0].categorias[0].adicionalKmACobrar).toEqual({ primerSector: 30, sectoresSiguientes: 3 });
    expect('acompanianteAPagarProveedor' in v2).toBeFalse();
  });

  it('avisa si el acompañante de la General cambió en el medio, y si hay km cargado que no se cobraba', async () => {
    const { p } = await correr(b => { b['historialTarifasPersCliente']['a']['adicionales'] = { KmDistancia: km(80, 20) }; });
    expect(p.avisos.join()).toContain('el acompañante de la General de cliente cambió mientras regía (100, 110)');
    expect(p.avisos.join()).toContain('La app vieja no cobraba el adicional');
  });

  it('un orden repetido bloquea', async () => {
    expect(await bloqueos(b => {
      ((b['historialTarifasPersCliente']['a']['secciones'] as Doc[])[0]['categorias'] as Doc[])[1]['orden'] = 1;
    })).toContain('el orden 1 está repetido');
  });

  it('un precio null queda en 0 con aviso en una histórica y bloquea en la vigente', async () => {
    const { p, tarifas } = await correr(b => { b['historialTarifasPersCliente']['a'] = personalizada(PERS_V1, null, 400); });
    expect(tarifas[`mig_tarifa_PersCliente_${PERS_V1}`].secciones[0].categorias[0].aCobrar).toBe(0);
    expect(p.avisos.join()).toContain('es null en una versión histórica');
    expect(await bloqueos(b => { b['tarifasPersCliente']['b'] = personalizada(PERS_V2, null, 1); })).toContain('aCobrar: no es un número (null)');
  });
});

describe('H4 — pre-condiciones, reejecución y avisos', () => {
  it('bloquea con tarifas de la app, operaciones migradas o sin H1', async () => {
    expect(await bloqueos(b => { b['tarifas'] = { cargada: {} }; })).toContain('no son de la migración');
    expect(await bloqueos(b => { b['operaciones'] = { o1: { valoresNuevos: null } }; })).toContain('ya migrada');
    expect(await bloqueos(b => { delete b['clientes']['c1']['tarifasHabilitadas']; })).toContain('Falta H1');
    const { p } = await plan(b => { b['tarifasEspeciales'] = { cargada: {} }; });
    expect(p.escrituras).toEqual([]);
  });

  it('repetida, da lo mismo; y elimina lo que ya no corresponde', async () => {
    const { b, p } = await correr();
    const otra = await preparar(b);
    expect(otra.escrituras).toEqual(p.escrituras);

    delete b['tarifasEspCliente']['a'];
    const tercera = await preparar(b);
    expect(tercera.escrituras.filter(e => e.modo === 'eliminar').map(e => `${e.coleccion}/${e.id}`)).toEqual([
      `tarifasEspeciales/mig_tarifa_EspCliente_${ESP_CLIENTE}`, `_backup_mapeoTarifas/${ESP_CLIENTE}`,
    ]);
    aplicar(b, tercera.escrituras);
    expect(await tercera.verificar()).toEqual([]);
  });

  it('avisa la entidad cuya tarifa vigente no coincide con su nivel habilitado, y al revés', async () => {
    const { p } = await correr(b => {
      b['clientes']['c1']['tarifasHabilitadas'] = [{ nivel: 'eventual' }];
      b['clientes']['c3']['tarifasHabilitadas'] = [{ nivel: 'especial' }];
      b['tarifasEspChofer'] = { a: version(idDe('2025-02-05'), [[1, 'x', 700]], { idChofer: 2002 }) };
    });
    const avisos = p.avisos.join('\n');
    expect(avisos).toContain('cliente Cliente Uno: tiene una tarifa personalizada vigente y su nivel habilitado es eventual');
    expect(avisos).toContain('cliente Cliente Tres: tiene habilitado el nivel especial y ninguna');
    expect(avisos).toContain('chofer Dos Chofer: tiene una tarifa especial vigente y su nivel habilitado es el que hereda');
    expect(p.conteos['entidadesConNivelPorRevisar']).toBe(3);
  });

  it('la verificación encuentra un precio cambiado, un documento de más y un linaje roto', async () => {
    const roto = async (romper: (b: Base) => void) => {
      const { b, p } = await correr();
      romper(b);
      return (await p.verificar()).join('\n');
    };
    const vigente = general('2025-06-01');
    expect(await roto(b => { ((b['tarifas'][vigente]['secciones'] as Doc[])[0]['categorias'] as Doc[])[0]['aPagar'] = 1; }))
      .toContain('aPagar de la categoría 1 era 900 y quedó 1');
    expect(await roto(b => { b['tarifas']['otra'] = structuredClone(b['tarifas'][vigente]); })).toContain('hay 2 Generales activas');
    expect(await roto(b => { b['tarifas'][vigente]['versionAnteriorId'] = null; })).toContain('no es');
    expect(await roto(b => { b['tarifas'][general('2025-03-10')]['versionAnteriorId'] = general('2025-01-10'); })).toContain('se bifurca');
    expect(await roto(b => { delete b['_backup_mapeoTarifas']['meta']; })).toContain('Ejecutá H4');
  });
});

describe('H4 — de punta a punta con el motor real', () => {
  /** ValoresTarifaService sobre lo que dejó H4. */
  async function motor(cambiar?: (b: Base) => void) {
    const { tarifas, especiales } = await correr(cambiar);
    const conId = <T>(docs: Record<string, object>) => Object.entries(docs).map(([id, d]) => ({ ...d, id, idTarifa: id, type: 'added' }) as unknown as ConIdType<T>);
    const [t, e] = [conId<Tarifa>(tarifas), conId<TarifaEspecial>(especiales)];
    const tarifario = {
      getTarifaPorId: (id: string) => t.find(x => x.idTarifa === id),
      getTarifaEspecialPorId: (id: string) => e.find(x => x.idTarifa === id),
      getTarifasEspecialesVigentes: (id: string, f: string) => vigentesEnFecha(e, f).filter(x => x.idEntidadDueño === id),
      getTarifaGeneralVigente: (f: string) => vigentesEnFecha(t.filter(x => x.nivel === 'general'), f)[0],
    } as unknown as TarifarioService;
    const choferes = { getChoferPorId: (id: string) => ({ contratacion: { tipo: id === 'ch2' ? 'proveedor' : 'directo' } }) } as unknown as ChoferService;
    return new ValoresTarifaService(tarifario, choferes);
  }
  const ref = (idTarifa: string, nivel: NivelTarifa, seccion: number, categoria: number) => ({
    idTarifa, nivel, nombreTarifa: '', seccion, nombreSeccion: null, categoria, nombreCategoria: '',
  }) as NonNullable<Operacion['tarifaAplicadaCliente']>;
  const calcular = async (cambios: Partial<Operacion>, cambiar?: (b: Base) => void) => (await motor(cambiar)).calcularAlta(op({ acompaniante: true, acompanianteCant: 2, ...cambios })).op.valoresNuevos;
  const chofer = (id: string) => ({ id, nombre: '', apellido: '', cuit: 0 });

  it('General: 75 km, dos acompañantes y chofer de proveedor', async () => {
    const r = ref(general('2025-06-01'), 'general', 0, 1);
    const v = await calcular({ km: 75, chofer: chofer('ch2'), tarifaAplicadaCliente: r, tarifaAplicadaChofer: r });
    // 50 km base, un primer tramo hasta 60 y dos siguientes: 110 + 2×11; 95 + 2×9.
    expect(v?.cliente.aCobrar).toBe(1100 + 132 + 220);
    expect(v?.chofer.aPagar).toBe(950 + 113 + 180);
  });

  it('Especial de cliente con el chofer en la General', async () => {
    const v = await calcular({
      km: 130, tarifaAplicadaCliente: ref(`mig_tarifa_EspCliente_${ESP_CLIENTE}`, 'especial', 0, 1),
      tarifaAplicadaChofer: ref(general('2025-06-01'), 'general', 0, 1),
    });
    expect(v?.cliente.aCobrar).toBe(1050 + (55 + 5) + 140);
    expect(v?.chofer.aPagar).toBe(900 + (90 + 7 * 9) + 180);
  });

  it('Especial de chofer con KmDistancia 0/0: el adicional por km da 0, no NaN', async () => {
    const v = await calcular({
      km: 130, tarifaAplicadaCliente: ref(general('2025-06-01'), 'general', 0, 1),
      tarifaAplicadaChofer: ref(`mig_tarifa_EspChofer_${ESP_CHOFER}`, 'especial', 0, 1),
    }, b => { b['tarifasEspChofer'] = { v: version(ESP_CHOFER, [[1, 'x', 750, 30, 3]], { idChofer: 2001 }, 0, km(0, 0)) }; });
    expect(v?.chofer.kmAdicional).toBe(0);
    expect(v?.chofer.aPagar).toBe(750);
  });

  it('sólo con el nivel especial, un vehículo de una categoría quitada queda sin candidatos', async () => {
    const m = await motor(b => { b['tarifasEspCliente']['a'] = version(ESP_CLIENTE, [[1, 'x', 1050], [2, 'x', 0]], { idCliente: 1002 }); });
    const listar = (catOrden: number, nombre: string, niveles: NivelTarifa[] = ['especial']) =>
      m.listarCandidatosLado('cliente', 'c2', niveles.map(nivel => ({ nivel })), { catOrden, nombre }, 'c2', HOY);
    expect(listar(1, 'Utilitario').candidatos.map(c => c.idTarifa)).toEqual([`mig_tarifa_EspCliente_${ESP_CLIENTE}`]);
    const sin = listar(2, 'Chasis');
    expect(sin.candidatos).toEqual([]);
    expect(sin.motivoSinCandidatos).toContain('que cubra la categoría');
    // La salida del usuario: habilitar la General.
    expect(listar(2, 'Chasis', ['especial', 'general']).candidatos.map(c => c.nivel)).toEqual(['general']);
  });

  it('Personalizada: con adicional por km sólo en la versión que lo usaba', async () => {
    const con = ref(`mig_tarifa_PersCliente_${PERS_V2}`, 'personalizada', 1, 2);
    const sin = ref(`mig_tarifa_PersCliente_${PERS_V1}`, 'personalizada', 1, 1);
    const v2 = await calcular({ km: 110, tarifaAplicadaCliente: con, tarifaAplicadaChofer: con });
    expect([v2?.cliente.aCobrar, v2?.chofer.aPagar]).toEqual([900 + 66 + 220, 700 + 44 + 180]);
    const v1 = await calcular({ km: 110, tarifaAplicadaCliente: sin, tarifaAplicadaChofer: sin });
    expect([v1?.cliente.aCobrar, v1?.chofer.aPagar]).toEqual([500 + 220, 400 + 170]);
  });
});
