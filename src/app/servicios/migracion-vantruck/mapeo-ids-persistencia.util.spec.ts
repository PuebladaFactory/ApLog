import { EntradaMapeo, TipoMapeo } from './mapeo-ids.util';
import { armarTrozos, ID_META, idTrozo, leerMapeo, MetaMapeo, TrozoMapeo } from './mapeo-ids-persistencia.util';

function entradas(nOps: number): Record<TipoMapeo, EntradaMapeo[]> {
  const operacion: EntradaMapeo[] = [];
  for (let i = 0; i < nOps; i++) {
    const e: EntradaMapeo = { legado: String(1700000000000000 + i), id: `docOp${i}` };
    if (i % 7 === 0) e.descartada = 'anteriorAlInicio';
    operacion.push(e);
  }
  return {
    cliente: [{ legado: '1001', id: 'cli1' }],
    chofer: [{ legado: '2001', id: 'ch1' }, { legado: '2900', id: 'mig_chofer_2900', recreado: { idOperacionFuente: 'docOp3' } }],
    proveedor: [],
    operacion,
  };
}

function docs(e: Record<TipoMapeo, EntradaMapeo[]>, maxBytes?: number, idCorrida = 'H0_x') {
  const trozos = armarTrozos(e, idCorrida, maxBytes);
  const meta: MetaMapeo = {
    idCorrida, fechaReferencia: '2026-12-23', instante: '2026-12-23T12:00:00.000Z', trozos: trozos.length,
    entradasPorTipo: { cliente: e.cliente.length, chofer: e.chofer.length, proveedor: e.proveedor.length, operacion: e.operacion.length },
    conteos: {},
  };
  return {
    trozos,
    lista: [{ id: ID_META, data: meta as unknown }, ...trozos.map(t => ({ id: idTrozo(t.orden), data: t as unknown }))],
  };
}

describe('el mapeo en trozos (H0): ida y vuelta', () => {
  it('ida y vuelta exacta, con marcas de descarte y de recreado', () => {
    const e = entradas(50);
    const mapeo = leerMapeo(docs(e).lista);
    for (const t of ['cliente', 'chofer', 'proveedor', 'operacion'] as TipoMapeo[]) {
      expect(mapeo.entradas(t)).toEqual(e[t]);
    }
    expect(mapeo.fechaReferencia).toBe('2026-12-23');
  });

  it('parte en varios trozos de un solo tipo, cada uno bajo el tope', () => {
    const e = entradas(2000);
    const { trozos, lista } = docs(e, 4096);
    expect(trozos.length).toBeGreaterThan(5);
    for (const t of trozos) expect(new TextEncoder().encode(t.contenido).length).toBeLessThanOrEqual(4096);
    expect(new Set(trozos.map(t => t.tipo)).size).toBe(3); // proveedor vacío no genera trozo
    expect(leerMapeo(lista).entradas('operacion')).toEqual(e.operacion);
  });

  it('9.259 operaciones con ids de 20 caracteres entran en dos trozos bajo el tope por defecto', () => {
    const e = entradas(9259);
    e.operacion = e.operacion.map((x, i) => ({ ...x, id: `op${String(i).padStart(18, '0')}` }));
    const { trozos } = docs(e);
    expect(trozos.filter(t => t.tipo === 'operacion').length).toBeLessThanOrEqual(2);
    for (const t of trozos) expect(new TextEncoder().encode(t.contenido).length).toBeLessThanOrEqual(400 * 1024);
  });

  it('resolver: resuelto, no encontrado e id inválido, nunca undefined ni vacío', () => {
    const mapeo = leerMapeo(docs(entradas(3)).lista);
    expect(mapeo.resolver('chofer', 2001)).toEqual({ estado: 'resuelto', id: 'ch1', entrada: { legado: '2001', id: 'ch1' } });
    expect(mapeo.resolver('chofer', '2001')).toEqual(jasmine.objectContaining({ estado: 'resuelto', id: 'ch1' }));
    expect(mapeo.resolver('chofer', 2999)).toEqual({ estado: 'noEncontrado', legado: '2999' });
    expect(mapeo.resolver('chofer', 0)).toEqual({ estado: 'idInvalido', valor: 0 });
    expect(mapeo.resolver('chofer', undefined)).toEqual({ estado: 'idInvalido', valor: undefined });
    const op = mapeo.resolver('operacion', 1700000000000000);
    expect(op.estado === 'resuelto' && op.entrada.descartada).toBe('anteriorAlInicio');
    // el mismo número no resuelve en otro tipo
    expect(mapeo.resolver('cliente', 2001).estado).toBe('noEncontrado');
  });

  describe('lo valida contra los metadatos y no entrega un mapeo a medias', () => {
    it('sin meta', () => {
      const { lista } = docs(entradas(3));
      expect(() => leerMapeo(lista.slice(1))).toThrowError(/falta .*meta/);
    });

    it('falta un trozo', () => {
      const { lista } = docs(entradas(500), 2048);
      expect(() => leerMapeo(lista.filter(d => d.id !== idTrozo(1)))).toThrowError(/falta el trozo trozo_001/);
    });

    it('un trozo de otra corrida (restos de una corrida anterior con el mismo id)', () => {
      const { lista } = docs(entradas(500), 2048);
      const otro = docs(entradas(500), 2048, 'H0_viejo').lista.find(d => d.id === idTrozo(1))!;
      const mezcla = lista.map(d => (d.id === idTrozo(1) ? otro : d));
      expect(() => leerMapeo(mezcla)).toThrowError(/otra corrida/);
    });

    it('trozos sobrantes más allá de los del meta', () => {
      const { lista } = docs(entradas(3));
      const sobra: TrozoMapeo = { idCorrida: 'H0_x', orden: 9, tipo: 'cliente', contenido: '[]' };
      expect(() => leerMapeo([...lista, { id: idTrozo(9), data: sobra }])).toThrowError(/fuera de la corrida/);
    });

    it('JSON roto o entradas que no cierran con el meta', () => {
      const { lista } = docs(entradas(3));
      const roto = lista.map(d => (d.id === idTrozo(0) ? { id: d.id, data: { ...(d.data as TrozoMapeo), contenido: '[{' } } : d));
      expect(() => leerMapeo(roto)).toThrowError(/no es JSON/);
      const meta = { ...(lista[0].data as MetaMapeo), entradasPorTipo: { cliente: 2, chofer: 2, proveedor: 0, operacion: 3 } };
      expect(() => leerMapeo([{ id: ID_META, data: meta }, ...lista.slice(1)])).toThrowError(/cliente tiene 1 entradas/);
    });

    it('un legado repetido dentro de un tipo', () => {
      const e = entradas(0);
      e.cliente.push({ legado: '1001', id: 'otro' });
      expect(() => leerMapeo(docs(e).lista)).toThrowError(/cliente 1001 repetido/);
    });
  });
});
