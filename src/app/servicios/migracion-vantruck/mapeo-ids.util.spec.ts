import { armarMapeo, COLECCIONES_VERSIONES_TARIFA, DocLegado, FuentesMapeo } from './mapeo-ids.util';

/* Datos sintéticos: ids legados del 1000 en adelante, ids de documento inventados. */

const REF = '2026-12-23';

function doc(id: string, data: Record<string, unknown>): DocLegado {
  return { id, data };
}

function op(id: string, idOperacion: number, extra: Record<string, unknown> = {}): DocLegado {
  return doc(id, {
    idOperacion,
    fecha: '2025-06-10',
    cliente: { idCliente: 1001 },
    chofer: { idChofer: 2001, idProveedor: 0, nombre: 'Nom', apellido: 'Ape', cuit: 20111111112 },
    ...extra,
  });
}

/** Una base mínima que resuelve entera: sin bloqueos ni avisos. */
function base(): FuentesMapeo {
  const versionesTarifa: Record<string, DocLegado[]> = {};
  for (const c of COLECCIONES_VERSIONES_TARIFA) versionesTarifa[c] = [];
  return {
    clientes: [doc('cli1', { idCliente: 1001 }), doc('cli2', { idCliente: 1002 })],
    choferes: [doc('ch1', { idChofer: 2001 }), doc('ch2', { idChofer: 2002 })],
    proveedores: [doc('pr1', { idProveedor: 3001 })],
    operaciones: [op('op1', 4001), op('op2', 4002, { chofer: { idChofer: 2002, idProveedor: 3001 } })],
    legajos: [doc('lg1', { idChofer: 2001 }), doc('lg2', { idChofer: 2002 })],
    vendedores: [doc('v1', { asignaciones: [{ idCliente: 1002 }] })],
    noOperativo: [doc('no1', { idChofer: 2001 })],
    resumenLiq: [doc('rl1', { tipo: 'cliente', entidad: { id: 1001 }, operaciones: [4001, 4002] })],
    proforma: [doc('pf1', { tipo: 'proveedor', entidad: { id: 3001 }, operaciones: [4002] })],
    tarifasEventuales: [doc('ev1', { idCliente: 1001, idChofer: 2001, idProveedor: 0, idOperacion: 4001 })],
    versionesTarifa,
  };
}

describe('armarMapeo — H0, el mapeo de ids legados (RD10)', () => {
  it('una base que resuelve entera: entradas por tipo, sin bloqueos ni avisos', () => {
    const r = armarMapeo(base(), REF);
    expect(r.bloqueos).toEqual([]);
    expect(r.avisos).toEqual([]);
    expect(r.entradas.cliente.map(e => [e.legado, e.id])).toEqual([['1001', 'cli1'], ['1002', 'cli2']]);
    expect(r.entradas.operacion.map(e => e.id)).toEqual(['op1', 'op2']);
    expect(r.conteos['choferes']).toBe(2);
    expect(r.conteos['choferesRecreados']).toBe(0);
    expect(r.fechaReferencia).toBe(REF);
  });

  describe('a) campo legado', () => {
    it('id legado repetido dentro de un tipo: bloqueo y ninguna entrada para ese id', () => {
      const f = base();
      f.choferes.push(doc('ch3', { idChofer: 2001 }));
      const r = armarMapeo(f, REF);
      expect(r.bloqueos.some(b => b.includes('idChofer 2001 repetido') && b.includes('ch1') && b.includes('ch3'))).toBeTrue();
      expect(r.entradas.chofer.find(e => e.legado === '2001')).toBeUndefined();
      // No es un chofer "faltante": no se recrea, y quien lo referencia dice que es ambiguo.
      expect(r.choferesRecreados).toEqual([]);
      expect(r.bloqueos.some(b => b.startsWith('operaciones/op1') && b.includes('ambiguo'))).toBeTrue();
      expect(r.legajosNoMigrados).toEqual([]);
    });

    it('idOperacion repetido: bloqueo, y la liquidación que lo referencia dice que es ambigua', () => {
      const f = base();
      f.operaciones.push(op('op1bis', 4001));
      const r = armarMapeo(f, REF);
      expect(r.bloqueos.some(b => b.includes('idOperacion 4001 repetido'))).toBeTrue();
      expect(r.bloqueos.some(b => b.startsWith('resumenLiq/rl1') && b.includes('ambigua'))).toBeTrue();
    });

    it('documento sin campo legado válido: bloqueo (ausente, 0, texto o decimal)', () => {
      const f = base();
      f.clientes.push(doc('cliA', {}), doc('cliB', { idCliente: 0 }), doc('cliC', { idCliente: '1009' }), doc('cliD', { idCliente: 1.5 }));
      const r = armarMapeo(f, REF);
      for (const id of ['cliA', 'cliB', 'cliC', 'cliD']) {
        expect(r.bloqueos.some(b => b.startsWith(`clientes/${id}:`) && b.includes('sin campo legado'))).withContext(id).toBeTrue();
      }
    });

    it('el mismo número en tipos distintos no es repetido', () => {
      const f = base();
      f.proveedores.push(doc('pr9', { idProveedor: 2001 }));
      expect(armarMapeo(f, REF).bloqueos).toEqual([]);
    });
  });

  describe('b) operaciones descartadas por fecha', () => {
    it('cada motivo, marcadas y dentro del mapeo', () => {
      const f = base();
      f.operaciones.push(
        op('opA', 4101, { fecha: '' }),
        op('opB', 4102, { fecha: '2012-03-01' }),
        op('opC', 4103, { fecha: '2027-01-05' }),
        op('opD', 4104, { fecha: '23/12/2026' }), // igual a la referencia: se migra
      );
      const r = armarMapeo(f, REF);
      const marca = (id: string) => r.entradas.operacion.find(e => e.id === id)!.descartada;
      expect(marca('opA')).toBe('fechaNoInterpretable');
      expect(marca('opB')).toBe('anteriorAlInicio');
      expect(marca('opC')).toBe('posteriorALaReferencia');
      expect(marca('opD')).toBeUndefined();
      expect(r.conteos['operaciones']).toBe(6);
      expect(r.conteos['operacionesDescartadas']).toBe(3);
      expect(r.conteos['descartadasFechaNoInterpretable']).toBe(1);
      expect(r.conteos['descartadasAnterioresAlInicio']).toBe(1);
      expect(r.conteos['descartadasPosterioresALaReferencia']).toBe(1);
    });

    it('la referencia manda, no la fecha de hoy', () => {
      const f = base();
      f.operaciones.push(op('opC', 4103, { fecha: '2027-01-05' }));
      expect(armarMapeo(f, '2027-01-05').entradas.operacion.find(e => e.id === 'opC')!.descartada).toBeUndefined();
    });

    it('las referencias de una descartada no se revisan', () => {
      const f = base();
      f.operaciones.push(op('opX', 4199, { fecha: '2012-01-01', cliente: { idCliente: 9999 } }));
      expect(armarMapeo(f, REF).bloqueos).toEqual([]);
    });
  });

  describe('c) choferes a recrear (RD16)', () => {
    it('un idChofer que no está en choferes se recrea con id derivado, desde su operación más reciente', () => {
      const f = base();
      f.operaciones.push(
        op('viejo', 5001, { fecha: '2025-02-01', chofer: { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: 1 } }),
        op('nuevo', 5002, { fecha: '2025-08-01', chofer: { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: 1 } }),
      );
      const r = armarMapeo(f, REF);
      expect(r.choferesRecreados).toEqual([{ legado: '2900', id: 'mig_chofer_2900', idOperacionFuente: 'nuevo', operaciones: 2 }]);
      const e = r.entradas.chofer.find(x => x.legado === '2900')!;
      expect(e).toEqual({ legado: '2900', id: 'mig_chofer_2900', recreado: { idOperacionFuente: 'nuevo' } });
      expect(r.conteos['choferes']).toBe(2);
      expect(r.conteos['choferesRecreados']).toBe(1);
      expect(r.bloqueos).toEqual([]);
    });

    it('dos operaciones de la misma fecha: gana la de idOperacion mayor, en cualquier orden', () => {
      const chofer = { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: '20-1-2' };
      const mayor = op('mayor', 1700000000001999, { fecha: '2025-08-01', chofer });
      const menor = op('menor', 1700000000001000, { fecha: '2025-08-01', chofer });
      for (const orden of [[mayor, menor], [menor, mayor]]) {
        const f = base();
        f.operaciones.push(...orden);
        expect(armarMapeo(f, REF).choferesRecreados[0].idOperacionFuente).toBe('mayor');
      }
    });

    it('la fuente es una operación no descartada, aunque una descartada sea más reciente', () => {
      const chofer = { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: 1 };
      const f = base();
      f.operaciones.push(op('ok', 5001, { fecha: '2025-05-01', chofer }), op('futura', 5002, { fecha: '2027-05-01', chofer }));
      expect(armarMapeo(f, REF).choferesRecreados[0].idOperacionFuente).toBe('ok');
    });

    it('bloqueo si la operación fuente no trae nombre, apellido y cuit', () => {
      const f = base();
      f.operaciones.push(op('sinDatos', 5001, { chofer: { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: ' ', cuit: 0 } }));
      const r = armarMapeo(f, REF);
      expect(r.bloqueos.some(b => b.includes('Chofer a recrear 2900') && b.includes('apellido, cuit'))).toBeTrue();
    });

    it('un chofer referenciado sólo por operaciones descartadas no se recrea', () => {
      const f = base();
      f.operaciones.push(op('vieja', 5001, { fecha: '2012-01-01', chofer: { idChofer: 2900, nombre: 'A', apellido: 'B', cuit: 1 } }));
      expect(armarMapeo(f, REF).choferesRecreados).toEqual([]);
    });
  });

  describe('d) legajos huérfanos', () => {
    it('el de un recreado se engancha; el de un chofer que no existe en ningún lado no se migra (aviso)', () => {
      const f = base();
      f.operaciones.push(op('o', 5001, { chofer: { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: 1 } }));
      f.legajos.push(doc('lgRec', { idChofer: 2900 }), doc('lgNada', { idChofer: 2999 }));
      const r = armarMapeo(f, REF);
      expect(r.legajosEnganchados).toEqual([{ idLegajo: 'lgRec', idChoferLegado: '2900' }]);
      expect(r.legajosNoMigrados).toEqual([{ idLegajo: 'lgNada', idChoferLegado: '2999' }]);
      expect(r.avisos.some(a => a.startsWith('legajos/lgNada'))).toBeTrue();
      expect(r.bloqueos).toEqual([]);
    });
  });

  describe('e) referencias', () => {
    const bloquea = (mutar: (f: FuentesMapeo) => void, texto: string) => {
      const f = base();
      mutar(f);
      const r = armarMapeo(f, REF);
      expect(r.bloqueos.some(b => b.includes(texto))).withContext(JSON.stringify(r.bloqueos)).toBeTrue();
    };

    it('operación: cliente que no existe', () =>
      bloquea(f => f.operaciones.push(op('o', 5001, { cliente: { idCliente: 1999 } })), 'operaciones/o: idCliente 1999 no resuelve'));
    it('operación: proveedor del chofer que no existe', () =>
      bloquea(f => f.operaciones.push(op('o', 5001, { chofer: { idChofer: 2001, idProveedor: 3999 } })), 'idProveedor 3999 no resuelve'));
    it('operación: sin cliente', () =>
      bloquea(f => f.operaciones.push(op('o', 5001, { cliente: {} })), 'operaciones/o: idCliente ausente'));
    it('un 0 en idProveedor no es una referencia', () => {
      const f = base();
      f.operaciones.push(op('o', 5001, { chofer: { idChofer: 2001, idProveedor: 0 } }));
      expect(armarMapeo(f, REF).bloqueos).toEqual([]);
    });

    it('resumenLiq: entidad de cada tipo que no existe', () => {
      bloquea(f => f.resumenLiq.push(doc('r', { tipo: 'chofer', entidad: { id: 2999 }, operaciones: [] })), 'resumenLiq/r (entidad): idChofer 2999');
      bloquea(f => f.resumenLiq.push(doc('r', { tipo: 'proveedor', entidad: { id: 3999 }, operaciones: [] })), 'resumenLiq/r (entidad): idProveedor 3999');
    });
    it('resumenLiq: tipo desconocido', () =>
      bloquea(f => f.resumenLiq.push(doc('r', { tipo: 'otro', entidad: { id: 1 }, operaciones: [] })), 'tipo "otro"'));
    it('proforma: entidad que no existe y operación que no existe', () => {
      bloquea(f => f.proforma.push(doc('p', { tipo: 'cliente', entidad: { id: 1999 }, operaciones: [] })), 'proforma/p (entidad)');
      bloquea(f => f.proforma.push(doc('p', { tipo: 'cliente', entidad: { id: 1001 }, operaciones: [4999] })), 'proforma/p: la operación 4999 no existe');
    });
    it('una liquidación que referencia una operación descartada', () =>
      bloquea(f => {
        f.operaciones.push(op('vieja', 4555, { fecha: '2012-01-01' }));
        f.resumenLiq.push(doc('r', { tipo: 'cliente', entidad: { id: 1001 }, operaciones: [4555] }));
      }, 'que 4.8 descarta por fecha'));

    it('eventual: cliente, chofer o proveedor que no existe', () => {
      bloquea(f => f.tarifasEventuales.push(doc('e', { idCliente: 1999, idChofer: 2001, idOperacion: 4001 })), 'tarifasEventuales/e: idCliente 1999');
      bloquea(f => f.tarifasEventuales.push(doc('e', { idCliente: 1001, idChofer: 2999, idOperacion: 4001 })), 'tarifasEventuales/e: idChofer 2999');
      bloquea(f => f.tarifasEventuales.push(doc('e', { idCliente: 1001, idChofer: 2001, idProveedor: 3999, idOperacion: 4001 })), 'idProveedor 3999');
    });

    it('versión de tarifa: dueña y alcance que no existen; el alcance 0 no es referencia', () => {
      bloquea(f => f.versionesTarifa['tarifasEspChofer'].push(doc('t', { idChofer: 2999, idCliente: 0 })), 'tarifasEspChofer/t (dueña)');
      bloquea(f => f.versionesTarifa['historialTarifasEspProveedor'].push(doc('t', { idProveedor: 3001, idCliente: 1999 })), 'historialTarifasEspProveedor/t (alcance)');
      bloquea(f => f.versionesTarifa['tarifasPersCliente'].push(doc('t', { idCliente: 1999 })), 'tarifasPersCliente/t (dueña)');
      const f = base();
      f.versionesTarifa['tarifasEspChofer'].push(doc('t', { idChofer: 2001, idCliente: 0 }));
      f.versionesTarifa['tarifasGralCliente'].push(doc('g', { idCliente: 0 }));
      expect(armarMapeo(f, REF).bloqueos).toEqual([]);
    });

    it('vendedor con asignación a un cliente que no existe', () =>
      bloquea(f => f.vendedores.push(doc('v', { asignaciones: [{ idCliente: 1001 }, { idCliente: 1999 }] })), 'vendedores/v (asignaciones[1])'));
    it('noOperativo de un chofer que no existe', () =>
      bloquea(f => f.noOperativo.push(doc('n', { idChofer: 2999 })), 'noOperativo/n: idChofer 2999'));

    it('un recreado resuelve las referencias de liquidaciones, eventuales y noOperativo', () => {
      const f = base();
      const chofer = { idChofer: 2900, idProveedor: 0, nombre: 'A', apellido: 'B', cuit: 1 };
      f.operaciones.push(op('o', 5001, { chofer }));
      f.resumenLiq.push(doc('r', { tipo: 'chofer', entidad: { id: 2900 }, operaciones: [5001] }));
      f.tarifasEventuales.push(doc('e', { idCliente: 1001, idChofer: 2900, idOperacion: 5001 }));
      f.noOperativo.push(doc('n', { idChofer: 2900 }));
      expect(armarMapeo(f, REF).bloqueos).toEqual([]);
    });

    describe('los tres avisos, que no bloquean', () => {
      it('eventual cuyo idOperacion no existe (RD19)', () => {
        const f = base();
        f.tarifasEventuales.push(doc('e', { idCliente: 1001, idChofer: 2001, idOperacion: 4999 }));
        const r = armarMapeo(f, REF);
        expect(r.bloqueos).toEqual([]);
        expect(r.avisos.some(a => a.startsWith('tarifasEventuales/e') && a.includes('RD19'))).toBeTrue();
        expect(r.conteos['eventualesSinOperacion']).toBe(1);
      });
      it('resumenLiq.operaciones[] que no existe (rareza conocida)', () => {
        const f = base();
        f.resumenLiq.push(doc('r', { tipo: 'cliente', entidad: { id: 1001 }, operaciones: [4001, 4999] }));
        const r = armarMapeo(f, REF);
        expect(r.bloqueos).toEqual([]);
        expect(r.avisos.some(a => a.startsWith('resumenLiq/r') && a.includes('4999'))).toBeTrue();
        expect(r.conteos['referenciasLiqSinOperacion']).toBe(1);
      });
      it('el legajo que no se migra (d)', () => {
        const f = base();
        f.legajos.push(doc('lg', { idChofer: 2999 }));
        const r = armarMapeo(f, REF);
        expect(r.bloqueos).toEqual([]);
        expect(r.conteos['legajosNoMigrados']).toBe(1);
      });
    });
  });
});
