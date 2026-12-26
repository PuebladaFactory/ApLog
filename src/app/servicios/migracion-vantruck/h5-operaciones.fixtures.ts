/* Base sintética de los specs de H5: operaciones del modelo viejo sobre las entidades y las
 * tarifas ya migradas. Las tarifas las arma H4 de verdad. Ningún dato real. */

import { base as baseTarifas, cargarMapeo as cargarMapeoTarifas, CLIENTE_V2, ESP_CLIENTE, HOY, PERS_V2 } from './h4-tarifas.fixtures';
import { prepararTarifas } from './h4-tarifas.service';
import { aplicar, Base, Doc, lector } from './h9-h2-legajos.fixtures';
import { EntradaMapeo, TipoMapeo } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';

export const nivel = (...activos: string[]): Doc => ({
  general: activos.includes('general'), especial: activos.includes('especial'),
  eventual: activos.includes('eventual'), personalizada: activos.includes('personalizada'),
});

/** `estado` viejo, con estas claves en true. */
export const estadoViejo = (...claves: string[]): Doc => ({
  abierta: false, cerrada: false, facCliente: false, facChofer: false, facturada: false,
  ...Object.fromEntries(claves.map(k => [k, true])),
});

export const unidad = (dominio: string, catOrden = 1, extra: Doc = {}): Doc =>
  ({ dominio, marca: 'Marca', modelo: 'Modelo', categoria: { catOrden, nombre: 'texto tipeado' }, ...extra });

/** Un vehículo como lo escribe H1. */
export const vehiculo = (dominio: string, duenio: Doc, catOrden = 1, extra: Doc = {}): Doc =>
  ({ ...unidad(dominio, catOrden), categoria: { catOrden, nombre: 'Utilitario' }, asignadoA: duenio, ...extra });

export const deChofer = (idChofer: string): Doc => ({ tipo: 'chofer', idChofer });
export const deProveedor = (idProveedor: string): Doc => ({ tipo: 'proveedor', idProveedor });

export const clienteViejo = (idCliente: number, extra: Doc = {}): Doc =>
  ({ idCliente, razonSocial: `Cliente ${idCliente} de entonces`, cuit: 30111111118, tarifaTipo: nivel('general'), idTarifa: CLIENTE_V2, vendedor: [1], ...extra });
export const choferViejo = (idChofer: number, idProveedor = 0, extra: Doc = {}): Doc => ({
  idChofer, idProveedor, nombre: 'Nombre', apellido: `Apellido${idChofer}`, cuit: 20111111112,
  tarifaTipo: nivel('general'), idTarifa: 0, vehiculo: [unidad('AAA111')], ...extra,
});

/** Los importes viejos con estas tarifas base: 75,50 de adicionales del cliente y 30 del chofer. */
export const valoresViejos = (cliente: number, chofer: number): Doc => ({
  cliente: { tarifaBase: cliente, kmAdicional: 50, acompValor: 0, adExtraValor: 25.5, aCobrar: cliente + 75.5 },
  chofer: { tarifaBase: chofer, kmAdicional: 30, acompValor: 0, adExtraValor: 0, aPagar: chofer + 30 },
});

/** Una operación vieja general, liquidada, del chofer directo ch1 y el cliente c3. */
export function opVieja(idOperacion: number, extra: Doc = {}): Doc {
  return {
    idOperacion, fecha: '2025-06-10', km: 40, documentacion: null, hojaRuta: 'HR 1', observaciones: 'obs',
    cliente: clienteViejo(1003), chofer: choferViejo(2001), patenteChofer: 'AAA111',
    acompaniante: false, facturaCliente: 1, facturaChofer: 2,
    tarifaTipo: nivel('general'), tarifaPersonalizada: { seccion: 0, categoria: 0, nombre: '', aCobrar: 0, aPagar: 0 },
    tarifaEventual: { cliente: { concepto: '', valor: 0 }, chofer: { concepto: '', valor: 0 } },
    multiplicadorCliente: 1, multiplicadorChofer: 1, estado: estadoViejo('facturada'),
    valores: valoresViejos(1100, 900),
    adExtraConcepto: 'peaje', id: 'x', type: 'added', ...extra,
  };
}

const eventual = (cliente: number, chofer: number): Doc => ({
  tarifaTipo: nivel('eventual'),
  tarifaEventual: { cliente: { concepto: 'flete', valor: cliente }, chofer: { concepto: 'viaje', valor: chofer } },
  valores: valoresViejos(cliente, chofer),
});

/**
 * o1 general; o2 y o3 el mismo día, con ids de 13 y 16 dígitos; o4 especial del lado cliente y
 * General del otro; o5 personalizada; o6 eventual cerrada, de proveedor; o7 eventual abierta;
 * o8 de un chofer recreado; o9 descartada. Todas tienen la tarifa base igual al precio de su tarifa.
 */
export async function base(): Promise<Base> {
  const tarifas = baseTarifas();
  aplicar(tarifas, (await prepararTarifas(lector(tarifas), cargarMapeoTarifas, HOY)).escrituras);
  const empresa = (razonSocial: string): Doc => ({ razonSocial, cuit: 30222222229 });
  return {
    tarifas: tarifas['tarifas'], tarifasEspeciales: tarifas['tarifasEspeciales'], _backup_mapeoTarifas: tarifas['_backup_mapeoTarifas'],
    clientes: { c1: empresa('Cliente Uno'), c2: empresa('Cliente Dos'), c3: empresa('Cliente Tres') },
    choferes: {
      ch1: { contratacion: { tipo: 'directo' } }, ch2: { contratacion: { tipo: 'proveedor', idProveedor: 'p1' } },
      mig_chofer_2900: { contratacion: { tipo: 'directo' } },
    },
    proveedores: { p1: empresa('Proveedor de hoy') },
    vehiculos: {
      mig_vehiculo_ch1_0: vehiculo('AAA111', deChofer('ch1')),
      mig_vehiculo_ch2_0: vehiculo('BBB222', deProveedor('p1')),
      mig_vehiculo_mig_chofer_2900_0: vehiculo('CCC333', deChofer('mig_chofer_2900')),
    },
    asignaciones: {}, registrosOpEventuales: {}, numeradores: { LQCL: { ultimoNumero: 7 } },
    operaciones: {
      o1: opVieja(1700000000001),
      o2: opVieja(1700000000000123, { fecha: '10/03/2025', valores: valoresViejos(1100, 850) }),
      o3: opVieja(1700000000009, { fecha: '2025-03-10', estado: estadoViejo('facCliente'), valores: valoresViejos(1100, 850) }),
      o4: opVieja(1700000000004, {
        cliente: clienteViejo(1002, { tarifaTipo: nivel('especial'), idTarifa: ESP_CLIENTE }), tarifaTipo: nivel('especial'),
        estado: estadoViejo('facChofer'), valores: valoresViejos(1050, 900),
      }),
      o5: opVieja(1700000000005, {
        cliente: clienteViejo(1001, { tarifaTipo: nivel('personalizada'), idTarifa: PERS_V2 }), tarifaTipo: nivel('personalizada'),
        tarifaPersonalizada: { seccion: 1, categoria: 2, nombre: 'Larga', aCobrar: 900, aPagar: 700 }, estado: estadoViejo('proformaCh'),
        valores: valoresViejos(900, 700),
      }),
      o6: opVieja(1700000000006, {
        chofer: choferViejo(2002, 3001, { vehiculo: [unidad('BBB222')] }), patenteChofer: 'BBB222',
        estado: estadoViejo('cerrada'), ...eventual(5000, 4000),
      }),
      o7: opVieja(1700000000007, { fecha: '2026-12-20', estado: estadoViejo('abierta'), ...eventual(300, 200) }),
      o8: opVieja(1700000000008, {
        chofer: choferViejo(2900, 0, { vehiculo: [unidad('CCC333')] }), patenteChofer: 'CCC333', acompaniante: true, acompanienteCant: 2,
      }),
      o9: { idOperacion: 1700000000099, fecha: '2012-01-01', estado: estadoViejo('abierta') },
    },
  };
}

/** El mapeo que habría dejado H0 sobre `operaciones`: descarta las anteriores a 2025. */
export function mapeoDe(operaciones: Record<string, Doc>): MapeoIds {
  const operacion = Object.entries(operaciones).map(([id, d]): EntradaMapeo => ({
    legado: String(d['idOperacion']), id, ...(String(d['fecha']).startsWith('2012') ? { descartada: 'anteriorAlInicio' as const } : {}),
  }));
  const entradas: Record<TipoMapeo, EntradaMapeo[]> = {
    cliente: [{ legado: '1001', id: 'c1' }, { legado: '1002', id: 'c2' }, { legado: '1003', id: 'c3' }],
    chofer: [
      { legado: '2001', id: 'ch1' }, { legado: '2002', id: 'ch2' },
      { legado: '2900', id: 'mig_chofer_2900', recreado: { idOperacionFuente: 'o8' } },
    ],
    proveedor: [{ legado: '3001', id: 'p1' }],
    operacion,
  };
  return new MapeoIds({
    idCorrida: 'c', fechaReferencia: HOY, instante: '', trozos: 1, conteos: {},
    entradasPorTipo: { cliente: 3, chofer: 3, proveedor: 1, operacion: operacion.length },
  }, entradas);
}
