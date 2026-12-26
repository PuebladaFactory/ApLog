import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { prepararMapeo } from './h0-mapeo.service';
import { COLECCIONES_VERSIONES_TARIFA } from './mapeo-ids.util';
import { COLECCION_MAPEO, ID_META, leerMapeo } from './mapeo-ids-persistencia.util';
import { ID_MAPEO_VENDEDORES, leerMapeoVendedores } from './mapeo-vendedores.util';
import { problemasDelPlan } from './validacion-plan.util';

/* La base del modelo viejo, sintética y en memoria. */
function baseVieja(nOps: number): Map<string, Map<string, unknown>> {
  const b = new Map<string, Map<string, unknown>>();
  const col = (c: string) => {
    if (!b.has(c)) b.set(c, new Map());
    return b.get(c)!;
  };
  for (const c of COLECCIONES_VERSIONES_TARIFA) col(c);
  for (const c of ['legajos', 'vendedores', 'noOperativo', 'resumenLiq', 'proforma', 'tarifasEventuales']) col(c);
  col('clientes').set('cli1', { idCliente: 1001 });
  col('choferes').set('ch1', { idChofer: 2001 });
  col('proveedores').set('pr1', { idProveedor: 3001 });
  for (let i = 0; i < nOps; i++) {
    col('operaciones').set(`op${i}`, {
      idOperacion: 1700000000000000 + i,
      fecha: i === 0 ? '2012-01-01' : '2025-06-10',
      cliente: { idCliente: 1001 },
      chofer: { idChofer: i === 1 ? 2900 : 2001, idProveedor: 0, nombre: 'N', apellido: 'A', cuit: 1 },
    });
  }
  return b;
}

function lector(b: Map<string, Map<string, unknown>>) {
  return async (c: string) => [...(b.get(c) ?? new Map()).entries()].map(([id, data]) => ({ id, data }));
}

function aplicar(b: Map<string, Map<string, unknown>>, escrituras: EscrituraBatch[]) {
  for (const e of escrituras) {
    if (!b.has(e.coleccion)) b.set(e.coleccion, new Map());
    if (e.modo === 'eliminar') b.get(e.coleccion)!.delete(e.id);
    else b.get(e.coleccion)!.set(e.id, structuredClone(e.data));
  }
}

describe('prepararMapeo — el plan de H0', () => {
  it('escribe meta y trozos en _backup_mapeoIds, sin problemas de plan, y la verificación da bien', async () => {
    const b = baseVieja(20);
    const plan = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z');
    expect(plan.bloqueos).toEqual([]);
    expect(problemasDelPlan(plan.escrituras)).toEqual([]);
    expect(plan.escrituras.every(e => e.coleccion === COLECCION_MAPEO)).toBeTrue();
    expect(plan.escrituras[0].id).toBe(ID_META);
    expect(plan.conteos['operacionesDescartadas']).toBe(1);
    expect(plan.conteos['choferesRecreados']).toBe(1);

    aplicar(b, plan.escrituras);
    expect(await plan.verificar()).toEqual([]);
    const mapeo = leerMapeo(await lector(b)(COLECCION_MAPEO));
    expect(mapeo.resolver('chofer', 2900)).toEqual(jasmine.objectContaining({ estado: 'resuelto', id: 'mig_chofer_2900' }));
    expect(mapeo.fechaReferencia).toBe('2026-12-23');
  });

  it('al reejecutar no quedan trozos de la corrida anterior', async () => {
    const b = baseVieja(20);
    // Una corrida anterior "más grande", con trozos que la nueva no reescribe.
    b.get(COLECCION_MAPEO) ?? b.set(COLECCION_MAPEO, new Map());
    for (const id of ['trozo_007', 'trozo_008', 'otroDoc']) b.get(COLECCION_MAPEO)!.set(id, { idCorrida: 'H0_vieja' });
    const plan = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z');
    const borrados = plan.escrituras.filter(e => e.modo === 'eliminar').map(e => e.id).sort();
    expect(borrados).toEqual(['otroDoc', 'trozo_007', 'trozo_008']);
    expect(problemasDelPlan(plan.escrituras)).toEqual([]);
    aplicar(b, plan.escrituras);
    expect(await plan.verificar()).toEqual([]);
    expect([...b.get(COLECCION_MAPEO)!.keys()].every(id => id === ID_META || id === ID_MAPEO_VENDEDORES || /^trozo_00[0-3]$/.test(id))).toBeTrue();
  });

  it('guarda los vendedores, que H1 deja sin su id legado; sin id o repetido, bloquea', async () => {
    const b = baseVieja(20);
    b.get('vendedores')!.set('v1', { idVendedor: 5001 }).set('v2', { idVendedor: 5002 });
    const plan = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z');
    expect(plan.bloqueos).toEqual([]);
    expect(plan.conteos['vendedores']).toBe(2);
    aplicar(b, plan.escrituras);
    expect(await plan.verificar()).toEqual([]);
    expect([...leerMapeoVendedores(await lector(b)(COLECCION_MAPEO))]).toEqual([['5001', 'v1'], ['5002', 'v2']]);

    aplicar(b, plan.escrituras.map(e => (e.id === ID_MAPEO_VENDEDORES ? { ...e, data: { entradas: {} } } : e)));
    expect(await plan.verificar()).toEqual([jasmine.stringContaining('vendedores releídos')]);

    b.get('vendedores')!.set('v3', { idVendedor: 5002 }).set('v4', {});
    const malo = (await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z')).bloqueos.join('\n');
    expect(malo).toContain('vendedores/v3: su idVendedor (5002) está repetido');
    expect(malo).toContain('vendedores/v4: su idVendedor (ausente) no es válido');
  });

  it('la verificación detecta un trozo que no quedó escrito', async () => {
    const b = baseVieja(20);
    const plan = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z');
    aplicar(b, plan.escrituras.filter(e => e.id !== 'trozo_001'));
    const problemas = await plan.verificar();
    expect(problemas.length).toBe(1);
    expect(problemas[0]).toContain('trozo_001');
  });

  it('una reejecución sobre su propio resultado prepara el mismo plan (mismos conteos)', async () => {
    const b = baseVieja(20);
    const p1 = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T12:00:00.000Z');
    aplicar(b, p1.escrituras);
    const p2 = await prepararMapeo(lector(b), '2026-12-23', '2026-12-23T13:00:00.000Z');
    expect(p2.conteos).toEqual(p1.conteos);
    expect(p2.escrituras.filter(e => e.modo === 'eliminar')).toEqual([]);
  });
});
