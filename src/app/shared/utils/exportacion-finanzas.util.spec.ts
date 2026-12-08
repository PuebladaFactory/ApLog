import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { FilaComprobanteCuenta, informeLiqAportaATotales } from './cuenta-entidad.util';
import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import {
  armarLibroComprobantesExternos, armarLibroCuenta, armarLibroInformeComprobantesExcel, armarLibroInformeComprobantesPdf,
  armarLibroProveedoresExternos, ContextoInformeComprobantes, DatosExportCuenta,
} from './exportacion-finanzas.util';
import { armarInforme, FiltrosInformeComprobantes } from './informe-comprobantes-externos.util';

/** Fila de Comprobantes de prueba: total 1000, cobrado 200, saldo 800. */
function fila(estado: InformeLiqNuevo['estado'], numero: string, comprobante: string | null = null): FilaComprobanteCuenta {
  const liq = { numeroInterno: numero, periodo: { anio: 2026, mes: 10, tramo: 'mes' }, fechaCreacion: '2026-10-31' } as InformeLiqNuevo;
  return {
    liq, estado, fechaEmision: '2026-10-31', fechaFactura: null, comprobante,
    total: 1000, cobrado: 200, ajustado: 0, saldo: estado === 'revertido' ? 0 : 800,
    dias: null, abierto: estado !== 'revertido', estadoFinanciero: 'pendiente',
  };
}

function datos(comprobantes: FilaComprobanteCuenta[]): DatosExportCuenta {
  return {
    tipo: 'cliente', lado: 'cobrar', nombre: 'Cliente', cuit: null,
    resumen: {
      lado: 'cobrar',
      saldoFacturado: 0, cantidadFacturados: 0, sinFacturar: 0, cantidadSinFacturar: 0, saldoAFavor: 0, saldoTotal: 0,
      tramos: { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 }, diasMasAntiguo: null,
    },
    comprobantes, comprobantesExternos: [], soloAbiertos: false,
    mayor: { saldoAnterior: 0, lineas: [], totalDebe: 0, totalHaber: 0, saldoFinal: 0 },
    lineasMayor: [], mayorDesde: '', mayorHasta: '', movimientos: [], hoy: '2026-11-02',
  };
}

function hojaComprobantes(comprobantes: FilaComprobanteCuenta[]) {
  return armarLibroCuenta(datos(comprobantes)).hojas.find(h => h.nombre === 'Comprobantes')!;
}

describe('exportacion-finanzas.util — Comprobantes de la cuenta', () => {

  it('solo emitido y facturado aportan a los totales', () => {
    expect(informeLiqAportaATotales('emitido')).toBeTrue();
    expect(informeLiqAportaATotales('facturado')).toBeTrue();
    expect(informeLiqAportaATotales('borrador')).toBeFalse();
    expect(informeLiqAportaATotales('revertido')).toBeFalse();
    expect(informeLiqAportaATotales('anulado')).toBeFalse();
  });

  it('el revertido se lista pero no suma, con fila "Total vigentes" y nota', () => {
    const hoja = hojaComprobantes([fila('facturado', 'LQCL-1'), fila('revertido', 'LQCL-2'), fila('emitido', 'LQCL-3')]);
    const t = hoja.tablas[0];
    expect(t.filas.length).toBe(3);
    // Total, Cobrado, Ajustado, Saldo: solo facturado + emitido.
    expect(t.filaTotal!.slice(6, 10)).toEqual([2000, 400, 0, 1600]);
    expect(t.filaTotal![0]).toBe('Total vigentes');
    expect(hoja.notas.length).toBe(1);
    expect(hoja.notas[0]).toContain("'Revertido'");
  });

  it('sin comprobantes que no suman, el total es el de siempre y sin nota', () => {
    const hoja = hojaComprobantes([fila('facturado', 'LQCL-1'), fila('emitido', 'LQCL-3')]);
    expect(hoja.tablas[0].filaTotal![0]).toBe('Total');
    expect(hoja.tablas[0].filaTotal!.slice(6, 10)).toEqual([2000, 400, 0, 1600]);
    expect(hoja.notas).toEqual([]);
  });

  it('la columna Comprobante lleva el texto de la fila, distinto por origen, y "—" sin factura (B7)', () => {
    const hoja = hojaComprobantes([
      fila('facturado', 'LQCL-1', 'Factura A 0003-00000001'),
      fila('facturado', 'LQCL-2', 'Factura A 0003-00000002 (cargada a mano)'),
      fila('facturado', 'LQCL-3', 'Sin comprobante'),
      fila('emitido', 'LQCL-4'),
    ]);
    const t = hoja.tablas[0];
    const i = t.columnas.findIndex(c => c.etiqueta === 'Comprobante');
    expect(i).toBe(t.columnas.findIndex(c => c.etiqueta === 'Factura') + 1);
    expect(t.filas.map(f => f[i])).toEqual([
      'Factura A 0003-00000001', 'Factura A 0003-00000002 (cargada a mano)', 'Sin comprobante', '—',
    ]);
  });
});

describe('exportacion-finanzas.util — Comprobantes externos (B8)', () => {

  function comp(p: Partial<ComprobanteExterno> = {}): ComprobanteExterno {
    return {
      idComprobante: 'x', tipoComprobante: 'factura', letra: 'A', puntoVenta: '00003', numero: '00010167',
      sentido: 'egreso', entidad: { id: 'ypf', nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979 },
      fecha: '2026-12-03', periodo: '2026-11', vencimiento: null, idCategoria: 'comb', categoria: 'Combustible',
      naturaleza: 'eventual', idVehiculo: '', vehiculo: '',
      valores: { neto: 1000, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 21, importe: 210 }], total: 1210 },
      valoresFinancieros: { total: 1210, totalPagado: 0, totalAjustado: 0, saldo: 1210 },
      estadoFinanciero: 'pendiente', observaciones: '', estado: 'vigente', anulacion: null, usuario: 'a@b.c',
      ...p,
    };
  }
  const filtros = { desde: '2026-09', hasta: '2026-11', verAnulados: false };
  const sinEtiquetas = { categoria: '', proveedor: '' };

  it('una fila por comprobante, en el orden recibido, con lo que muestra la pantalla', () => {
    const libro = armarLibroComprobantesExternos(
      [comp(), comp({ tipoComprobante: 'sinComprobante', letra: null, puntoVenta: '', numero: '', estadoFinanciero: 'pagado' })],
      filtros, sinEtiquetas, '2026-11-30',
    );
    const t = libro.hojas[0].tablas[0];
    expect(t.columnas.map(c => c.etiqueta)).toEqual(['Fecha', 'Período', 'Comprobante', 'Proveedor externo', 'Categoría', 'Total', 'Estado']);
    expect(t.filas[0]).toEqual(['2026-12-03', '2026-11', 'Factura A 00003-00010167', 'YPF', 'Combustible', 1210, 'Pendiente']);
    expect(t.filas[1][2]).toBe('Sin comprobante');
    expect(t.filas[1][6]).toBe('Pagado');
    expect(t.filaTotal).toEqual(['Total', null, null, null, null, 2420, null]);
    expect(libro.nombreArchivo).toBe('Comprobantes_externos_2026-09_a_2026-11');
  });

  it('el total: los anulados se listan y no suman; una nota de crédito resta', () => {
    const hoja = armarLibroComprobantesExternos([
      comp(),
      comp({ estado: 'anulado' }),
      comp({ tipoComprobante: 'notaCredito', sentido: 'ingreso', valores: { neto: 100, impuestos: [], total: 100 } }),
    ], { ...filtros, verAnulados: true }, sinEtiquetas, '2026-11-30').hojas[0];
    const t = hoja.tablas[0];
    expect(t.filas.length).toBe(3);
    expect(t.filas[1][6]).toBe('Anulado');
    expect(t.filas[2][5]).toBe(100);                 // la fila muestra el importe del comprobante
    expect(t.filaTotal![0]).toBe('Total vigentes');
    expect(t.filaTotal![5]).toBe(1110);              // 1210 − 100; el anulado no suma
    expect(hoja.notas).toContain('En el total, las notas de crédito y los reintegros restan.');
    expect(hoja.notas).toContain('Los comprobantes anulados se listan como registro y no suman.');
  });

  it('los filtros aplicados van en el subtítulo', () => {
    const hoja = armarLibroComprobantesExternos([comp()], { ...filtros, verAnulados: true },
      { categoria: 'Combustible', proveedor: 'YPF' }, '2026-11-30').hojas[0];
    expect(hoja.subtitulos[1]).toBe('Filtros: categoría Combustible, proveedor YPF, con anulados');
    expect(armarLibroComprobantesExternos([comp()], filtros, sinEtiquetas, '2026-11-30').hojas[0].subtitulos.length).toBe(1);
  });
});

describe('exportacion-finanzas.util — Proveedores externos (B8)', () => {

  const proveedor = (p: Partial<ProveedorExterno>) => ({
    nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979 as number | null, categoria: 'Combustible',
    periodicidad: 'eventual' as const, activo: true, ...p,
  });

  it('una fila por proveedor, con CUIT formateado, periodicidad y estado; sin fila de total', () => {
    const libro = armarLibroProveedoresExternos([
      proveedor({}),
      proveedor({ nombreComercial: 'Estudio', razonSocial: 'Estudio SRL', cuit: null, periodicidad: 'mensual', activo: false }),
    ], 'todos', '2026-11-30');
    const hoja = libro.hojas[0];
    const t = hoja.tablas[0];
    expect(t.filas).toEqual([
      ['YPF', 'YPF S.A.', '30-54668997-9', 'Combustible', 'Eventual', 'Activo'],
      ['Estudio', 'Estudio SRL', '', 'Combustible', 'Mensual', 'Inactivo'],
    ]);
    expect(t.filaTotal).toBeNull();
    expect(hoja.subtitulos[0]).toBe('Al 30/11/2026 · 2 proveedor(es) activos e inactivos');
    expect(libro.nombreArchivo).toBe('Proveedores_externos_todos_2026-11-30');
  });
});

describe('exportacion-finanzas.util — Informe por categoría (B8)', () => {

  function comp(p: Partial<ComprobanteExterno> & { neto?: number; iva?: number } = {}): ComprobanteExterno {
    const neto = p.neto ?? 1000;
    const iva = p.iva ?? 210;
    return {
      idComprobante: 'x', tipoComprobante: 'factura', letra: 'A', puntoVenta: '00001', numero: '00000001',
      sentido: 'egreso', entidad: { id: 'ypf', nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: null },
      fecha: '2026-10-15', periodo: '2026-10', vencimiento: null, idCategoria: 'comb', categoria: 'Combustible',
      naturaleza: 'eventual', idVehiculo: '', vehiculo: '',
      valores: { neto, impuestos: iva ? [{ tipo: 'iva', detalle: '', alicuota: 21, importe: iva }] : [], total: neto + iva },
      valoresFinancieros: { total: neto + iva, totalPagado: 0, totalAjustado: 0, saldo: neto + iva },
      estadoFinanciero: 'pendiente', observaciones: '', estado: 'vigente', anulacion: null, usuario: 'a@b.c',
      ...p,
    };
  }
  const filtros: FiltrosInformeComprobantes = {
    desde: '2026-10', hasta: '2026-11', respaldo: 'todos', naturaleza: 'todas', idEntidad: '', idVehiculo: '',
  };
  const contexto: ContextoInformeComprobantes = { filtros, proveedor: '', vehiculo: '', hoy: '2026-11-30' };
  const lista = [
    comp({ periodo: '2026-10', neto: 1000, iva: 210 }),
    comp({ periodo: '2026-11', idCategoria: 'seg', categoria: 'Seguros', neto: 3000, iva: 0 }),
    comp({ periodo: '2026-11', sentido: 'ingreso', tipoComprobante: 'notaCredito', neto: 200, iva: 42 }),
  ];
  const informe = armarInforme(lista, filtros);

  it('Excel: la pantalla tal cual — dos cifras por celda, mes como grupo de dos columnas, una tabla por sentido', () => {
    const libro = armarLibroInformeComprobantesExcel(informe, contexto);
    expect(libro.hojas.length).toBe(1);
    const [egresos, ingresos] = libro.hojas[0].tablas;
    expect(libro.hojas[0].tablas.length).toBe(2);
    expect(egresos.titulo).toBe('Egresos (gastos)');
    expect(ingresos.titulo).toBe('Ingresos (notas de crédito y reintegros)');
    expect(egresos.grupos).toEqual([
      { etiqueta: '', span: 1 }, { etiqueta: '10/2026', span: 2 }, { etiqueta: '11/2026', span: 2 },
      { etiqueta: 'Total del rango', span: 2 },
    ]);
    expect(egresos.columnas.map(c => c.etiqueta)).toEqual(['Categoría', 'Total', 'Neto', 'Total', 'Neto', 'Total', 'Neto']);
    expect(egresos.filas).toEqual([
      ['Combustible', 1210, 1000, 0, 0, 1210, 1000],
      ['Seguros', 0, 0, 3000, 3000, 3000, 3000],
    ]);
    expect(egresos.filaTotal).toEqual(['Total', 1210, 1000, 3000, 3000, 4210, 4000]);
    expect(ingresos.filaTotal).toEqual(['Total', 0, 0, 242, 200, 242, 200]);
  });

  it('PDF: total y neto en dos hojas con título propio, cada una con TODOS los meses y una cifra por celda', () => {
    const libro = armarLibroInformeComprobantesPdf(informe, contexto);
    expect(libro.hojas.map(h => h.titulo)).toEqual([
      'Comprobantes externos — Informe por categoría — TOTAL (con impuestos)',
      'Comprobantes externos — Informe por categoría — NETO (antes de impuestos)',
    ]);
    const [totales, netos] = libro.hojas;
    expect(totales.tablas.map(t => t.titulo)).toEqual([
      'Egresos (gastos) — TOTAL (con impuestos)', 'Ingresos (notas de crédito y reintegros) — TOTAL (con impuestos)',
    ]);
    const eT = totales.tablas[0];
    expect(eT.grupos).toEqual([]);
    expect(eT.columnas.map(c => c.etiqueta)).toEqual(['Categoría', '10/2026', '11/2026', 'Total del rango']);
    expect(eT.filas).toEqual([['Combustible', 1210, 0, 1210], ['Seguros', 0, 3000, 3000]]);
    expect(eT.filaTotal).toEqual(['Total', 1210, 3000, 4210]);
    const eN = netos.tablas[0];
    expect(eN.columnas.map(c => c.etiqueta)).toEqual(['Categoría', '10/2026', '11/2026', 'Neto del rango']);
    expect(eN.filas).toEqual([['Combustible', 1000, 0, 1000], ['Seguros', 0, 3000, 3000]]);
    expect(eN.filaTotal).toEqual(['Total', 1000, 3000, 4000]);
    expect(netos.tablas[1].filaTotal).toEqual(['Total', 0, 200, 200]);
  });

  it('PDF: con 12 meses cada tabla tiene 14 columnas (las dos cifras por celda daban 27)', () => {
    const doce = armarInforme(lista, { ...filtros, desde: '2025-12', hasta: '2026-11' });
    const ctx = { ...contexto, filtros: { ...filtros, desde: '2025-12', hasta: '2026-11' } };
    expect(armarLibroInformeComprobantesPdf(doce, ctx).hojas[0].tablas[0].columnas.length).toBe(14);
    expect(armarLibroInformeComprobantesExcel(doce, ctx).hojas[0].tablas[0].columnas.length).toBe(27);
  });

  it('sin ingresos, una sola tabla por hoja (como la pantalla); los cortes van en el subtítulo', () => {
    const soloEgresos = armarInforme([lista[0]], filtros);
    const ctx: ContextoInformeComprobantes = {
      ...contexto, filtros: { ...filtros, respaldo: 'conRespaldo', naturaleza: 'abono' }, proveedor: 'YPF', vehiculo: 'AB123CD',
    };
    const excel = armarLibroInformeComprobantesExcel(soloEgresos, ctx);
    expect(excel.hojas[0].tablas.length).toBe(1);
    expect(armarLibroInformeComprobantesPdf(soloEgresos, ctx).hojas.every(h => h.tablas.length === 1)).toBeTrue();
    expect(excel.hojas[0].subtitulos).toEqual([
      'Períodos 10/2026 a 11/2026 · al 30/11/2026',
      'Filtros: con respaldo fiscal, abono, proveedor YPF, vehículo AB123CD',
    ]);
    expect(excel.nombreArchivo).toBe('Informe_comprobantes_externos_2026-10_a_2026-11');
  });
});
