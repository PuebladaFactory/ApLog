import {
  catOrdenDeOperacion, EntradaMapeoTarifa, leerMapeoTarifas, MapeoTarifas, nivelDelLado, PedidoReferencia, resolverReferencia, VersionMapeada,
} from './mapeo-tarifas.util';

const entrada = (idTarifa: string, cambios: Partial<EntradaMapeoTarifa>): EntradaMapeoTarifa => ({
  idTarifa, familia: 'PersCliente', entidad: 'c1', alcance: null, idsNuevos: [`n${idTarifa}`],
  descartada: false, reemplazadaPor: null, desde: '2025-01-01', hasta: null, ...cambios,
});

/** Personalizada de c1: 10 (enero) → 11 descartada el 01/03 → 12 (marzo) → 13 (junio, vigente).
 *  General de cliente: 20 (enero, en g1 y g2) → 21 (mayo, en g3). Especial de ch1: 30 con
 *  alcance a c2. Especial de c3: 40, dada de baja el 01/04. */
const ENTRADAS: EntradaMapeoTarifa[] = [
  entrada('10', { hasta: '2025-03-01' }),
  entrada('11', { desde: '2025-03-01', hasta: '2025-03-01', descartada: true, reemplazadaPor: '12', idsNuevos: [] }),
  entrada('12', { desde: '2025-03-01', hasta: '2025-06-01' }),
  entrada('13', { desde: '2025-06-01' }),
  entrada('20', { familia: 'GralCliente', entidad: null, idsNuevos: ['g1', 'g2'], hasta: '2025-05-01' }),
  entrada('21', { familia: 'GralCliente', entidad: null, idsNuevos: ['g3'], desde: '2025-05-01' }),
  entrada('25', { familia: 'GralChofer', entidad: null, idsNuevos: ['g1', 'g2', 'g3'] }),
  entrada('30', { familia: 'EspChofer', entidad: 'ch1', alcance: 'c2' }),
  entrada('40', { familia: 'EspCliente', entidad: 'c3', hasta: '2025-04-01' }),
];
const VIGENCIAS = new Map([
  ['n10', '2025-01-01'], ['n12', '2025-03-01'], ['n13', '2025-06-01'],
  ['g1', '2025-01-01'], ['g2', '2025-02-01'], ['g3', '2025-05-01'], ['n30', '2025-01-01'], ['n40', '2025-01-01'],
]);
/** Todas con las categorías 1 y 2, salvo las que se indiquen. */
const versiones = (extra: [string, string][] = [], categorias: Record<string, number[]> = {}) => new Map([...VIGENCIAS, ...extra]
  .map(([id, vigenciaDesde]): [string, VersionMapeada] => [id, { vigenciaDesde, categorias: new Set(categorias[id] ?? [1, 2]) }]));
const mapeo = new MapeoTarifas(ENTRADAS, versiones());

const resolver = (cambios: Partial<PedidoReferencia>) => resolverReferencia(mapeo, {
  lado: 'cliente', nivel: 'personalizada', entidad: 'c1', cliente: 'c1', idTarifaRegistrada: 10, fecha: '2025-02-01', catOrden: 1, ...cambios,
});
const resuelta = (idTarifa: string, motivo: string, nivel = 'personalizada') => ({ estado: 'resuelta', nivel, idTarifa, motivo });

describe('RD24 — la referencia de un lado de una operación', () => {
  it('la registrada, hasta el día anterior a su reemplazo', () => {
    expect(resolver({})).toEqual(resuelta('n10', 'registrada') as never);
    expect(resolver({ fecha: '2025-02-28' })).toEqual(resuelta('n10', 'registrada') as never);
  });

  it('desde el día del reemplazo: la que regía en la fecha', () => {
    expect(resolver({ fecha: '2025-03-01' })).toEqual(resuelta('n12', 'porFecha') as never);
    expect(resolver({ fecha: '2025-03-02' })).toEqual(resuelta('n12', 'porFecha') as never);
    expect(resolver({ fecha: '2026-01-01' })).toEqual(resuelta('n13', 'porFecha') as never);
  });

  it('cargada antes del inicio de su registrada: la conserva (carga tardía)', () => {
    expect(resolver({ idTarifaRegistrada: 13, fecha: '2025-02-01' })).toEqual(resuelta('n13', 'registrada') as never);
  });

  it('la registrada se descartó: la que la reemplazó', () => {
    expect(resolver({ idTarifaRegistrada: 11, fecha: '2025-02-28' })).toEqual(resuelta('n12', 'registrada') as never);
    // El mismo día y después, también: ahora por fecha.
    expect(resolver({ idTarifaRegistrada: 11, fecha: '2025-03-01' })).toEqual(resuelta('n12', 'porFecha') as never);
    expect(resolver({ idTarifaRegistrada: 11, fecha: '2025-03-02' })).toEqual(resuelta('n12', 'porFecha') as never);
  });

  it('la registrada es de otro nivel o de otra entidad: por fecha, y antes de la primera, la primera', () => {
    expect(resolver({ idTarifaRegistrada: 20, fecha: '2025-07-01' })).toEqual(resuelta('n13', 'porFecha') as never);
    expect(resolver({ idTarifaRegistrada: 40, fecha: '2025-04-01' })).toEqual(resuelta('n12', 'porFecha') as never);
    expect(resolver({ idTarifaRegistrada: 20, fecha: '2024-12-31' })).toEqual(resuelta('n10', 'primera') as never);
    expect(resolver({ idTarifaRegistrada: undefined })).toEqual(resuelta('n10', 'porFecha') as never);
  });

  it('Personalizada: la del cliente también en el lado chofer', () => {
    expect(resolver({ lado: 'chofer', entidad: 'ch1' })).toEqual(resuelta('n10', 'registrada') as never);
  });

  it('General: la versión fundida que regía en la fecha, entre las que contienen a la registrada', () => {
    const general = (fecha: string, id: unknown = 20, lado: 'cliente' | 'chofer' = 'cliente') =>
      resolver({ nivel: 'general', idTarifaRegistrada: id, fecha, lado });
    expect(general('2025-01-15')).toEqual(resuelta('g1', 'registrada', 'general') as never);
    expect(general('2025-04-30')).toEqual(resuelta('g2', 'registrada', 'general') as never);
    expect(general('2025-05-01')).toEqual(resuelta('g3', 'porFecha', 'general') as never);
    expect(general('2024-12-01')).toEqual(resuelta('g1', 'registrada', 'general') as never);
    // Una de cliente no vale para el lado chofer.
    expect(general('2025-04-01', 20, 'chofer')).toEqual(resuelta('g2', 'porFecha', 'general') as never);
  });

  it('Especial con alcance: sólo con ese cliente; con otro, la General', () => {
    const especial = (cliente: string) => resolver({ nivel: 'especial', lado: 'chofer', entidad: 'ch1', cliente, idTarifaRegistrada: 30 });
    expect(especial('c2')).toEqual(resuelta('n30', 'registrada', 'especial') as never);
    expect(especial('c1')).toEqual(resuelta('g2', 'porFecha', 'general') as never);
  });

  it('el linaje del cliente le gana al general de la entidad', () => {
    const con = new MapeoTarifas([...ENTRADAS, entrada('31', { familia: 'EspChofer', entidad: 'ch1' })], versiones([['n31', '2025-01-01']]));
    const de = (cliente: string) => resolverReferencia(con, {
      nivel: 'especial', lado: 'chofer', entidad: 'ch1', cliente, idTarifaRegistrada: null, fecha: '2025-02-01', catOrden: 1,
    });
    expect(de('c2')).toEqual(resuelta('n30', 'porFecha', 'especial') as never);
    expect(de('c1')).toEqual(resuelta('n31', 'porFecha', 'especial') as never);
  });

  it('la Especial no tiene la categoría: la General de la fecha, con su motivo', () => {
    const con = new MapeoTarifas(ENTRADAS, versiones([], { n30: [1], n40: [1], g3: [1] }));
    const de = (cambios: Partial<PedidoReferencia>) => resolverReferencia(con, {
      nivel: 'especial', lado: 'chofer', entidad: 'ch1', cliente: 'c2', idTarifaRegistrada: 30, fecha: '2025-02-01', catOrden: 2, ...cambios,
    });
    const general = (idTarifa: string, especial: string) => ({ estado: 'resuelta', nivel: 'general', idTarifa, motivo: 'sinCategoria', especial });
    expect(de({ catOrden: 1 })).toEqual(resuelta('n30', 'registrada', 'especial') as never);
    expect(de({})).toEqual(general('g2', 'n30') as never);
    expect(de({ fecha: '2025-01-15' })).toEqual(general('g1', 'n30') as never);
    // Llega igual si la Especial salió por fecha, y en el lado cliente con la General de cliente.
    expect(de({ idTarifaRegistrada: null })).toEqual(general('g2', 'n30') as never);
    expect(de({ lado: 'cliente', entidad: 'c3', cliente: 'c3', idTarifaRegistrada: 40 })).toEqual(general('g2', 'n40') as never);
    // La General tampoco la tiene: no se elige nada.
    expect(de({ fecha: '2025-05-01' }).estado).toBe('sinVersion');
  });

  it('la categoría del vehículo no cuenta en una Personalizada', () => {
    expect(resolver({ catOrden: 99 })).toEqual(resuelta('n10', 'registrada') as never);
  });

  it('la categoría de la operación sale de su propio vehículo, el primero con esa patente', () => {
    const v = (dominio: string, catOrden: unknown) => ({ dominio, categoria: { catOrden } });
    const op = (...vehiculo: unknown[]) => ({ patenteChofer: 'AA', chofer: { vehiculo } });
    expect(catOrdenDeOperacion(op(v('BB', 1), v('AA', 2), v('AA', 3)))).toBe(2);
    expect(catOrdenDeOperacion(op(v('BB', 1)))).toBeNull();
    expect(catOrdenDeOperacion(op(v('AA', 'x')))).toBeNull();
    expect(catOrdenDeOperacion({})).toBeNull();
  });

  it('sin ninguna que corresponda, lo dice', () => {
    expect(resolver({ cliente: 'c9' }).estado).toBe('sinVersion');
    // Un linaje dado de baja: vale hasta el día anterior a la baja (H4 la pone el día
    // siguiente a la última operación que lo usó).
    const deBaja = (fecha: string) => resolver({ nivel: 'especial', entidad: 'c3', cliente: 'c3', idTarifaRegistrada: 40, fecha });
    expect(deBaja('2025-03-31')).toEqual(resuelta('n40', 'registrada', 'especial') as never);
    expect(deBaja('2025-04-01').estado).toBe('sinVersion');
  });

  it('el nivel del lado: en una especial, el lado que no lo es usa la General', () => {
    const t = (nivel: string) => ({ general: false, especial: false, eventual: false, personalizada: false, [nivel]: true });
    expect(nivelDelLado(t('general'), t('especial'))).toBe('general');
    expect(nivelDelLado(t('especial'), t('especial'))).toBe('especial');
    expect(nivelDelLado(t('especial'), t('general'))).toBe('general');
    expect(nivelDelLado(t('personalizada'), t('general'))).toBe('personalizada');
    expect(nivelDelLado(t('eventual'), t('general'))).toBe('eventual');
    expect(nivelDelLado(undefined, t('general'))).toBeNull();
  });
});

describe('lectura del mapeo de tarifas', () => {
  const docs = () => [{ id: 'meta', data: { entradas: ENTRADAS.length } as unknown }, ...ENTRADAS.map(e => ({ id: e.idTarifa, data: { ...e } as unknown }))];
  const tarifas = [...VIGENCIAS].map(([id, vigenciaDesde]) => ({ id, data: { vigenciaDesde, secciones: [] as unknown[] } }));

  it('lee uno completo y lanza con cualquier diferencia', () => {
    expect(leerMapeoTarifas(docs(), tarifas).entradas.length).toBe(ENTRADAS.length);
    expect(() => leerMapeoTarifas(docs().slice(1), tarifas)).toThrowError(/Ejecutá H4/);
    expect(() => leerMapeoTarifas(docs().slice(0, -1), tarifas)).toThrowError(/los metadatos dicen/);
    expect(() => leerMapeoTarifas(docs(), tarifas.slice(1))).toThrowError(/no existe/);
    const rota = docs();
    rota[1].data = { ...ENTRADAS[0], idsNuevos: [] };
    expect(() => leerMapeoTarifas(rota, tarifas)).toThrowError(/no es válida/);
  });
});
