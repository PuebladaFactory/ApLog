import { ColumnaDoc, HojaDoc, LibroTabular, TablaDoc, ValorCeldaDoc } from 'src/app/interfaces/documento-tabular';
import { ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO } from 'src/app/interfaces/comprobante-externo';
import { ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO, ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import {
  ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE, FiltrosComprobantesExternos, numeroLegible,
} from 'src/app/shared/utils/comprobante-externo-form.util';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import {
  FiltrosInformeComprobantes, InformeComprobantes, TablaInformeComprobantes,
} from 'src/app/shared/utils/informe-comprobantes-externos.util';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { MovimientoFin, TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';
import {
  FilaComprobanteCuenta, FilaComprobanteExternoCuenta, LineaMayor, MayorCuenta, ResumenCuentaEntidad,
  etiquetaSaldoAFavor, informeLiqAportaATotales, presentarSaldo, textoPeriodoCorto,
} from 'src/app/shared/utils/cuenta-entidad.util';
import {
  CuentaEntidadFin, DIAS_ALERTA_ANTIGUEDAD, EstadoAntiguedad, LadoCuenta, UMBRALES_ANTIGUEDAD, estadoCuenta, etiquetaEstadoAntiguedad,
  marcaCriticas, sentidoDeLado, signoEnCuenta, totalizarCuentas,
} from 'src/app/shared/utils/cuentas-finanzas.util';
import { fechaComprobanteLegible } from 'src/app/shared/utils/factura-electronica.util';
import { TRAMOS_ANTIGUEDAD, esEntidadLiq, redondear2 } from 'src/app/shared/utils/finanzas.util';
import {
  ETIQUETA_TIPO_MOVIMIENTO, FiltrosMovimientosFin, etiquetaConceptoMovimiento, resumenMedios,
} from 'src/app/shared/utils/movimiento-fin.util';

/** Exportación de Finanzas (F8a) — utils PUROS que arman un LibroTabular
 *  (Reportes) con lo que la pantalla muestra (F57: filtros, rango y orden
 *  actuales). Lo dibujan ExcelTabularService.generarLibro (una pestaña por
 *  hoja) y PdfTabularService.generarLibro (una página por hoja). Solo
 *  caracteres WinAnsi en los textos (el PDF usa las fuentes estándar).
 *  Diseño: claude/diseno-finanzas.md §22.1. */

const ETIQUETA_ESTADO_LIQ: Readonly<Record<InformeLiqNuevo['estado'], string>> = {
  borrador: 'Borrador',
  emitido: 'Emitido (sin facturar)',
  facturado: 'Facturado',
  revertido: 'Revertido',
  anulado: 'Anulado',
};

/** Etiqueta de cada tipo de contraparte. La usan también las pantallas de
 *  cuentas (B6): 'proveedorExterno' no se lee bien capitalizado. */
export const ETIQUETA_TIPO_ENTIDAD: Readonly<Record<TipoContraparteFin, string>> = {
  cliente: 'Cliente',
  chofer: 'Chofer',
  proveedor: 'Proveedor',
  proveedorExterno: 'Proveedor externo',
};

const ETIQUETA_TRAMO: Readonly<Record<string, string>> = {
  '0-30': '0–30', '31-60': '31–60', '61-90': '61–90', '90+': '+90',
};

/** Nombre de archivo sin acentos ni caracteres problemáticos. */
export function sanearNombreArchivo(texto: string): string {
  return texto
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._ -]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 120) || 'finanzas';
}

/** "$ 1.234,50" (es-AR) para los textos. */
function pesos(v: number): string {
  return `$ ${v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function col(etiqueta: string, tipo: ColumnaDoc['tipo'], ancho: number, alineacion?: ColumnaDoc['alineacion']): ColumnaDoc {
  return alineacion ? { etiqueta, tipo, ancho, alineacion } : { etiqueta, tipo, ancho };
}

function suma(filas: ValorCeldaDoc[][], i: number): number {
  return redondear2(filas.reduce((acc, f) => acc + (typeof f[i] === 'number' ? (f[i] as number) : 0), 0));
}

/** Fila de totales: suma las columnas indicadas; `etiqueta` en la primera. */
function filaTotal(columnas: ColumnaDoc[], filas: ValorCeldaDoc[][], indices: number[], etiqueta = 'Total'): ValorCeldaDoc[] {
  return columnas.map((_, i) => (i === 0 ? etiqueta : indices.includes(i) ? suma(filas, i) : null));
}

function tabla(titulo: string | null, columnas: ColumnaDoc[], filas: ValorCeldaDoc[][], total: ValorCeldaDoc[] | null): TablaDoc {
  return { titulo, grupos: [], columnas, filas, filaTotal: total };
}

function textoLado(lado: LadoCuenta): string {
  return lado === 'cobrar' ? 'A cobrar · Clientes' : 'A pagar · Choferes y proveedores';
}

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------

/** Pestaña Cuentas: las filas en el orden de la tabla. */
export function armarLibroCuentas(cuentas: CuentaEntidadFin[], lado: LadoCuenta, texto: string, hoy: string): LibroTabular {
  const cobrar = lado === 'cobrar';
  // Anchos (≈ caracteres): también deciden la orientación del PDF (más de
  // ANCHO_HOJA_HORIZONTAL = 140 → apaisada). Los montos van en 17 (el valor
  // más largo, "$ 326.240.416,00", tiene 16): así A cobrar suma 149 y sale
  // apaisada como A pagar, sin partir "$" e importe en dos líneas (F8a.1).
  const columnas: ColumnaDoc[] = [
    col(cobrar ? 'Cliente' : 'Entidad', 'texto', 32),
    ...(cobrar ? [] : [col('Tipo', 'texto', 10)]),
    col('CUIT', 'texto', 13),
    col('Facturado abierto', 'moneda', 17),
    col('Comprob.', 'numero', 9),
    col(`+${DIAS_ALERTA_ANTIGUEDAD} días`, 'moneda', 17),
    col('Antigüedad (días)', 'numero', 10),
    col('Sin facturar', 'moneda', 17),
    col(cobrar ? 'Saldo a favor' : 'Anticipos', 'moneda', 17),
    col('Neto', 'moneda', 17),
  ];
  const filas: ValorCeldaDoc[][] = cuentas.map(c => [
    c.nombre,
    ...(cobrar ? [] : [ETIQUETA_TIPO_ENTIDAD[c.tipo]]),
    String(c.cuit ?? ''),
    c.saldoFacturado, c.cantidadFacturados, c.saldoMas60, c.diasMasAntiguo,
    c.sinFacturar, c.saldoAFavor, c.neto,
  ]);
  const off = cobrar ? 0 : 1;
  const montos = [2, 3, 4, 6, 7, 8].map(i => i + off);   // CUIT es la 1; antigüedad (5) no se suma
  const hoja: HojaDoc = {
    nombre: cobrar ? 'Cuentas a cobrar' : 'Cuentas a pagar',
    titulo: `Cuentas — ${textoLado(lado)}`,
    subtitulos: [`Al ${fechaComprobanteLegible(hoy)} · ${cuentas.length} cuenta(s)`, ...(texto.trim() ? [`Búsqueda: "${texto.trim()}"`] : [])],
    tablas: [tabla(null, columnas, filas, filaTotal(columnas, filas, montos))],
    notas: [
      'Facturado abierto: informes facturados con saldo. Sin facturar: emitidos sin factura (todavía no se cobran ni pagan).',
      `Neto: facturado abierto menos ${cobrar ? 'saldo a favor' : 'anticipos'}.`,
    ],
  };
  return { nombreArchivo: sanearNombreArchivo(`Cuentas ${cobrar ? 'a cobrar' : 'a pagar'} ${hoy}`), hojas: [hoja] };
}

// ---------------------------------------------------------------------------
// Antigüedad
// ---------------------------------------------------------------------------

export function armarLibroAntiguedad(
  cuentas: CuentaEntidadFin[],
  lado: LadoCuenta,
  filtros: { texto: string; estado: string },
  hoy: string,
): LibroTabular {
  const cobrar = lado === 'cobrar';
  const u = UMBRALES_ANTIGUEDAD[lado];
  const columnas: ColumnaDoc[] = [
    col(cobrar ? 'Cliente' : 'Entidad', 'texto', 30),
    ...(cobrar ? [] : [col('Tipo', 'texto', 10)]),
    ...TRAMOS_ANTIGUEDAD.map(t => col(ETIQUETA_TRAMO[t], 'moneda', 14)),
    col('Facturado abierto', 'moneda', 15),
    col('Más antigua (días)', 'numero', 9),
    col('Días prom.', 'numero', 8),
    col('Estado', 'texto', 20),
    col('Sin facturar', 'moneda', 14),
    col(cobrar ? 'Saldo a favor' : 'Anticipos', 'moneda', 14),
  ];
  const filas: ValorCeldaDoc[][] = cuentas.map(c => {
    const e = estadoCuenta(c);
    const marca = marcaCriticas(c);
    const estado = e ? etiquetaEstadoAntiguedad(e, c.lado) + (marca ? ` · ${marca}` : '') : null;
    return [
      c.nombre,
      ...(cobrar ? [] : [ETIQUETA_TIPO_ENTIDAD[c.tipo]]),
      ...TRAMOS_ANTIGUEDAD.map(t => c.tramos[t]),
      c.saldoFacturado, c.diasMasAntiguo, c.diasPromedio, estado, c.sinFacturar, c.saldoAFavor,
    ];
  });
  const off = cobrar ? 0 : 1;
  const montos = [1, 2, 3, 4, 5, 9, 10].map(i => i + off);
  const t = totalizarCuentas(cuentas);
  const pct = (v: number) => (t.saldoFacturado > 0
    ? `${(Math.round((v / t.saldoFacturado) * 1000) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
    : '0 %');
  const subtitulos = [
    `Al ${fechaComprobanteLegible(hoy)} · ${cuentas.length} cuenta(s) con facturas abiertas`,
    TRAMOS_ANTIGUEDAD.map(tr => `${ETIQUETA_TRAMO[tr]}: ${pct(t.tramos[tr])}`).join(' · '),
  ];
  const filtrosTexto = [
    filtros.estado !== 'todos' ? `estado ${etiquetaEstadoAntiguedad(filtros.estado as EstadoAntiguedad, lado).toLowerCase()}` : '',
    filtros.texto.trim() ? `búsqueda "${filtros.texto.trim()}"` : '',
  ].filter(Boolean).join(', ');
  if (filtrosTexto) subtitulos.push(`Filtros: ${filtrosTexto}`);
  const hoja: HojaDoc = {
    nombre: cobrar ? 'Antigüedad a cobrar' : 'Antigüedad a pagar',
    titulo: `Antigüedad — ${textoLado(lado)}`,
    subtitulos,
    tablas: [tabla(null, columnas, filas, filaTotal(columnas, filas, montos))],
    notas: [
      'Antigüedad desde la fecha de la factura. Sin facturar y saldo a favor / anticipos son referencia: no entran en los tramos.',
      `Estado por días promedio ponderados por saldo: hasta ${u.atencion} días al día, ${u.atencion + 1}–${u.critico} atención, ` +
        `más de ${u.critico} ${cobrar ? 'crítico' : 'atrasado'}. Con alguna factura de más de ${u.critico} días, como mínimo atención.`,
    ],
  };
  return { nombreArchivo: sanearNombreArchivo(`Antiguedad ${cobrar ? 'a cobrar' : 'a pagar'} ${hoy}`), hojas: [hoja] };
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

function columnasMovimientos(conEntidad: boolean): ColumnaDoc[] {
  return [
    col('Fecha', 'fecha', 11),
    col('Número', 'texto', 12),
    col('Tipo', 'texto', 8),
    col('Concepto', 'texto', 18),
    ...(conEntidad ? [col('Entidad', 'texto', 26), col('Tipo entidad', 'texto', 10)] : []),
    col('Medios', 'texto', 18),
    col('Total', 'moneda', 15),
    col('Imputado', 'moneda', 15),
    col('Sin imputar', 'moneda', 14),
    col('Estado', 'texto', 9),
  ];
}

function filasMovimientos(movimientos: MovimientoFin[], conEntidad: boolean): ValorCeldaDoc[][] {
  return movimientos.map(m => [
    m.fecha,
    m.numero,
    ETIQUETA_TIPO_MOVIMIENTO[m.tipo],
    etiquetaConceptoMovimiento(m),
    ...(conEntidad ? [m.entidad.razonSocial, ETIQUETA_TIPO_ENTIDAD[m.entidad.tipo]] : []),
    resumenMedios(m.medios),
    m.total, m.totalImputado, m.sinImputar,
    m.estado === 'anulado' ? 'Anulado' : 'Vigente',
  ]);
}

/** Totales SOLO de los vigentes (los anulados se listan pero no suman). */
function totalVigentes(columnas: ColumnaDoc[], movimientos: MovimientoFin[], conEntidad: boolean): ValorCeldaDoc[] {
  const vigentes = filasMovimientos(movimientos.filter(m => m.estado === 'vigente'), conEntidad);
  const base = conEntidad ? 7 : 5;
  return filaTotal(columnas, vigentes, [base, base + 1, base + 2], 'Total vigentes');
}

export function armarLibroMovimientos(
  movimientos: MovimientoFin[],
  filtros: FiltrosMovimientosFin,
  hoy: string,
): LibroTabular {
  const columnas = columnasMovimientos(true);
  const filas = filasMovimientos(movimientos, true);
  const detalle = [
    filtros.tipo !== 'todos' ? `tipo ${ETIQUETA_TIPO_MOVIMIENTO[filtros.tipo].toLowerCase()}` : '',
    filtros.estado !== 'todos' ? `estado ${filtros.estado}` : '',
    filtros.texto.trim() ? `búsqueda "${filtros.texto.trim()}"` : '',
  ].filter(Boolean).join(', ');
  const hoja: HojaDoc = {
    nombre: 'Movimientos',
    titulo: 'Movimientos de Finanzas',
    subtitulos: [
      `Del ${fechaComprobanteLegible(filtros.desde)} al ${fechaComprobanteLegible(filtros.hasta)} · ${movimientos.length} movimiento(s)`,
      ...(detalle ? [`Filtros: ${detalle}`] : []),
    ],
    tablas: [tabla(null, columnas, filas, totalVigentes(columnas, movimientos, true))],
    notas: ['Los totales suman solo los movimientos vigentes. Sin imputar: saldo a favor del cliente o anticipo / préstamo pendiente.'],
  };
  return { nombreArchivo: sanearNombreArchivo(`Movimientos ${filtros.desde} a ${filtros.hasta}`), hojas: [hoja] };
}

// ---------------------------------------------------------------------------
// Cuenta de la entidad (F40)
// ---------------------------------------------------------------------------

/** Los textos del libro salen del `lado` de la cuenta entera (ladoDeCuenta,
 *  B6), no del tipo de contraparte. Una cuenta tiene documentos de una sola
 *  colección (§10.5): `comprobantes` para las tres entidades del informe,
 *  `comprobantesExternos` para un proveedor externo. */
export interface DatosExportCuenta {
  tipo: TipoContraparteFin;
  lado: LadoCuenta;
  nombre: string;
  cuit: number | null;
  resumen: ResumenCuentaEntidad;
  /** Las filas visibles (filtro "solo abiertos" aplicado). */
  comprobantes: FilaComprobanteCuenta[];
  comprobantesExternos: FilaComprobanteExternoCuenta[];
  soloAbiertos: boolean;
  mayor: MayorCuenta;
  /** Líneas del Mayor en el orden elegido. */
  lineasMayor: LineaMayor[];
  mayorDesde: string;               // '' = sin límite
  mayorHasta: string;
  movimientos: MovimientoFin[];
  hoy: string;
}

export function armarLibroCuenta(d: DatosExportCuenta): LibroTabular {
  const sentido = sentidoDeLado(d.lado);
  const ingreso = sentido === 'ingreso';
  const externa = !esEntidadLiq(d.tipo);
  const cobrado = externa ? 'Pagos y créditos' : ingreso ? 'Cobrado' : 'Pagado';
  const aFavor = etiquetaSaldoAFavor(sentido, d.tipo);
  const encabezado = `${ETIQUETA_TIPO_ENTIDAD[d.tipo]} ${d.nombre}${d.cuit ? ` — CUIT ${d.cuit}` : ''}`;
  const fecha = `Al ${fechaComprobanteLegible(d.hoy)}`;

  // --- Resumen ---
  const st = presentarSaldo(d.resumen.saldoTotal, sentido, d.tipo);
  const resumen = tabla('Saldo de la cuenta', [col('Concepto', 'texto', 40), col('Importe', 'moneda', 18)], externa
    ? [
      [`Comprobantes abiertos (${d.resumen.cantidadFacturados})`, d.resumen.saldoFacturado],
      [aFavor, -d.resumen.saldoAFavor],
    ]
    : [
      [`Facturado abierto (${d.resumen.cantidadFacturados})`, d.resumen.saldoFacturado],
      [`Emitido sin facturar (${d.resumen.cantidadSinFacturar})`, d.resumen.sinFacturar],
      [aFavor, -d.resumen.saldoAFavor],
    ], ['Saldo de la cuenta', d.resumen.saldoTotal]);
  const tramos = tabla('Antigüedad del facturado', [
    ...TRAMOS_ANTIGUEDAD.map(t => col(`${ETIQUETA_TRAMO[t]} días`, 'moneda', 15)),
    col('Más antigua (días)', 'numero', 12),
  ], [[...TRAMOS_ANTIGUEDAD.map(t => d.resumen.tramos[t]), d.resumen.diasMasAntiguo]], null);
  const hojaResumen: HojaDoc = {
    nombre: 'Resumen',
    titulo: `Cuenta — ${d.nombre}`,
    subtitulos: [encabezado, `${fecha} · saldo: ${pesos(st.importe)} ${st.texto}`],
    tablas: [resumen, tramos],
    notas: [externa
      ? 'Saldo de la cuenta = comprobantes abiertos (las notas de crédito restan) - anticipos / saldo a favor.'
      : `Saldo de la cuenta = facturado abierto + emitido sin facturar - ${ingreso ? 'saldo a favor' : 'anticipos / saldo a favor'}.`],
  };

  // --- Comprobantes ---
  const hojaComp = externa ? hojaComprobantesExternos(d, encabezado, fecha) : hojaComprobantesLiq(d, encabezado, fecha, cobrado);

  // --- Mayor ---
  const colsMayor: ColumnaDoc[] = [
    col('Fecha', 'fecha', 11), col('Tipo', 'texto', 13), col('Comprobante', 'texto', 13), col('Detalle', 'texto', 44),
    col(externa ? 'Comprobantes' : 'Liquidado', 'moneda', 15), col(cobrado, 'moneda', 15), col('Saldo', 'moneda', 15),
    col('Situación', 'texto', 16),
  ];
  const filaMayor = (l: LineaMayor): ValorCeldaDoc[] => [
    l.fecha, tipoLineaMayor(l), l.referencia, l.detalle,
    l.debe || null, l.haber || null,
    l.informativa ? null : l.saldo,
    l.informativa ? 'informativa' : presentarSaldo(l.saldo, sentido, d.tipo).texto,
  ];
  const filasMayor = d.lineasMayor.map(filaMayor);
  if (d.mayorDesde) {
    const anterior: ValorCeldaDoc[] = [
      d.mayorDesde, 'Saldo anterior', null, `Saldo antes del ${fechaComprobanteLegible(d.mayorDesde)}`,
      null, null, d.mayor.saldoAnterior, presentarSaldo(d.mayor.saldoAnterior, sentido, d.tipo).texto,
    ];
    // Pegada a lo más viejo: arriba si el orden es ascendente, abajo si es descendente.
    const ascendente = d.lineasMayor.length < 2 || d.lineasMayor[0].fecha <= d.lineasMayor[d.lineasMayor.length - 1].fecha;
    if (ascendente) filasMayor.unshift(anterior);
    else filasMayor.push(anterior);
  }
  const rango = d.mayorDesde && d.mayorHasta
    ? `Del ${fechaComprobanteLegible(d.mayorDesde)} al ${fechaComprobanteLegible(d.mayorHasta)}`
    : d.mayorDesde ? `Desde el ${fechaComprobanteLegible(d.mayorDesde)}`
      : d.mayorHasta ? `Hasta el ${fechaComprobanteLegible(d.mayorHasta)}` : 'Toda la historia';
  const sf = presentarSaldo(d.mayor.saldoFinal, sentido, d.tipo);
  const saldoNegativo = presentarSaldo(-1, sentido, d.tipo).texto;
  const hojaMayor: HojaDoc = {
    nombre: 'Mayor',
    titulo: `Mayor — ${d.nombre}`,
    subtitulos: [encabezado, `${rango} · saldo final ${pesos(sf.importe)} ${sf.texto}`],
    tablas: [tabla(null, colsMayor, filasMayor, [
      'Totales del rango / saldo final', null, null, null, d.mayor.totalDebe, d.mayor.totalHaber, d.mayor.saldoFinal, sf.texto,
    ])],
    notas: externa
      ? [
        'Comprobantes: los del lado de la cuenta, a su fecha. Pagos y créditos: los pagos y anticipos, y las notas de crédito si la cuenta es a pagar.',
        `Saldo positivo: ${ingreso ? 'nos debe' : 'le debemos'}; negativo: ${saldoNegativo}.`,
      ]
      : [
        'Liquidado: liquidaciones emitidas, a la fecha de emisión. Las compensaciones son informativas (no mueven el saldo).',
        'Una devolución o un cierre de saldo van en Liquidado: suben el saldo porque la entidad deja de tener saldo a favor.',
        `Saldo positivo: ${ingreso ? 'nos debe' : 'le debemos'}; negativo: ${saldoNegativo}.`,
      ],
  };

  // --- Movimientos ---
  const colsMov = columnasMovimientos(false);
  const hojaMov: HojaDoc = {
    nombre: 'Movimientos',
    titulo: `Movimientos — ${d.nombre}`,
    subtitulos: [encabezado, `${fecha} · ${d.movimientos.length} movimiento(s)`],
    tablas: [tabla(null, colsMov, filasMovimientos(d.movimientos, false), totalVigentes(colsMov, d.movimientos, false))],
    notas: ['Los totales suman solo los movimientos vigentes.'],
  };

  return {
    nombreArchivo: sanearNombreArchivo(`Cuenta ${d.nombre} ${d.hoy}`),
    hojas: [hojaResumen, hojaComp, hojaMayor, hojaMov],
  };
}

/** Hoja Comprobantes de una cuenta de las tres entidades del informe. */
function hojaComprobantesLiq(d: DatosExportCuenta, encabezado: string, fecha: string, cobrado: string): HojaDoc {
  const colsComp: ColumnaDoc[] = [
    col('Número', 'texto', 13), col('Período', 'texto', 12), col('Estado', 'texto', 18),
    col('Emisión', 'fecha', 11), col('Factura', 'fecha', 11),
    col('Total', 'moneda', 15), col('Compensado', 'moneda', 14), col(cobrado, 'moneda', 15),
    col('Ajustado', 'moneda', 13), col('Saldo', 'moneda', 15), col('Días', 'numero', 6),
  ];
  const filaComp = (f: FilaComprobanteCuenta): ValorCeldaDoc[] => [
    f.liq.numeroInterno ?? '—',
    textoPeriodoCorto(f.liq.periodo),
    ETIQUETA_ESTADO_LIQ[f.estado] + (f.estadoFinanciero === 'incobrable' ? ' · incobrable' : ''),
    f.fechaEmision, f.fechaFactura,
    f.total, f.compensado, f.cobrado, f.ajustado, f.saldo, f.dias,
  ];
  const filasComp = d.comprobantes.map(filaComp);
  // Totales SOLO de los vigentes: un revertido se lista (es un hecho) pero no
  // suma; sus operaciones pueden estar en otra liquidación de la lista.
  const filasVigentes = d.comprobantes.filter(f => informeLiqAportaATotales(f.estado)).map(filaComp);
  const estadosQueNoSuman = [...new Set(d.comprobantes.filter(f => !informeLiqAportaATotales(f.estado))
    .map(f => `'${ETIQUETA_ESTADO_LIQ[f.estado]}'`))];
  const hayNoVigentes = estadosQueNoSuman.length > 0;
  return {
    nombre: 'Comprobantes',
    titulo: `Comprobantes — ${d.nombre}`,
    subtitulos: [encabezado, `${fecha} · ${d.soloAbiertos ? 'solo abiertos' : 'todos'} · ${d.comprobantes.length} comprobante(s)`],
    tablas: [tabla(null, colsComp, filasComp,
      filaTotal(colsComp, filasVigentes, [5, 6, 7, 8, 9], hayNoVigentes ? 'Total vigentes' : 'Total'))],
    notas: hayNoVigentes
      ? [`Los totales suman solo los comprobantes vigentes (emitidos y facturados). Los que están en estado ${estadosQueNoSuman.join(' o ')} se listan como registro y no suman.`]
      : [],
  };
}

/** Hoja Comprobantes de la cuenta de un proveedor externo (B6). Los importes
 *  de cada fila van sin signo, como en la pantalla; el total los netea: un
 *  comprobante del sentido contrario al lado (una nota de crédito) resta. Los
 *  anulados se listan y no suman. */
function hojaComprobantesExternos(d: DatosExportCuenta, encabezado: string, fecha: string): HojaDoc {
  const cols: ColumnaDoc[] = [
    col('Tipo', 'texto', 16), col('Número', 'texto', 18), col('Fecha', 'fecha', 11), col('Período', 'texto', 9),
    col('Categoría', 'texto', 18), col('Total', 'moneda', 15), col('Pagado', 'moneda', 14),
    col('Ajustado', 'moneda', 13), col('Saldo', 'moneda', 15), col('Días', 'numero', 6),
  ];
  const fila = (f: FilaComprobanteExternoCuenta, signo: number): ValorCeldaDoc[] => [
    ETIQUETA_TIPO_COMPROBANTE_EXTERNO[f.tipoComprobante] + (f.anulado ? ' · anulado' : ''),
    f.numero || '—', f.fecha, `${f.periodo.slice(5, 7)}/${f.periodo.slice(0, 4)}`, f.categoria,
    signo * f.total, signo * f.pagado, signo * f.ajustado, signo * f.saldo, f.dias,
  ];
  const filas = d.comprobantesExternos.map(f => fila(f, 1));
  const vigentes = d.comprobantesExternos.filter(f => !f.anulado).map(f => fila(f, signoEnCuenta(f.sentido, d.lado)));
  const hayAnulados = d.comprobantesExternos.some(f => f.anulado);
  const hayContrarios = d.comprobantesExternos.some(f => !f.anulado && signoEnCuenta(f.sentido, d.lado) === -1);
  return {
    nombre: 'Comprobantes',
    titulo: `Comprobantes — ${d.nombre}`,
    subtitulos: [encabezado, `${fecha} · ${d.soloAbiertos ? 'solo abiertos' : 'todos'} · ${d.comprobantesExternos.length} comprobante(s)`],
    tablas: [tabla(null, cols, filas, filaTotal(cols, vigentes, [5, 6, 7, 8], hayAnulados ? 'Total vigentes' : 'Total'))],
    notas: [
      ...(hayContrarios ? ['En el total, las notas de crédito restan.'] : []),
      ...(hayAnulados ? ['Los comprobantes anulados se listan como registro y no suman.'] : []),
    ],
  };
}

function tipoLineaMayor(l: LineaMayor): string {
  switch (l.tipo) {
    case 'liquidacion': return 'Liquidación';
    case 'comprobante': return 'Comprobante';
    case 'compensacion': return 'Compensación';
    case 'ajuste': return 'Ajuste';
    default:
      if (l.concepto === 'anticipo') return 'Anticipo';
      if (l.concepto === 'prestamo') return 'Préstamo';
      if (l.concepto === 'devolucion') return 'Devolución';
      return l.tipo === 'cobro' ? 'Cobro' : 'Pago';
  }
}

// ---------------------------------------------------------------------------
// Comprobantes externos y proveedores externos (frente comprobantes y pagos a
// proveedores externos, B8)
// ---------------------------------------------------------------------------

/** Pestaña Comprobantes externos, vista Listado: las filas en el orden de la
 *  tabla, con los filtros aplicados. `etiquetas`: los nombres de la categoría
 *  y del proveedor filtrados ('' = sin filtro), resueltos por la pantalla.
 *  Total como el de la hoja Comprobantes de la cuenta (B6): sólo vigentes, y
 *  un comprobante ingreso (nota de crédito, reintegro) resta. */
export function armarLibroComprobantesExternos(
  comprobantes: Pick<
    ComprobanteExterno,
    'fecha' | 'periodo' | 'tipoComprobante' | 'letra' | 'puntoVenta' | 'numero' | 'entidad' | 'categoria'
    | 'valores' | 'estado' | 'estadoFinanciero' | 'sentido'
  >[],
  filtros: Pick<FiltrosComprobantesExternos, 'desde' | 'hasta' | 'verAnulados'>,
  etiquetas: { categoria: string; proveedor: string },
  hoy: string,
): LibroTabular {
  const columnas: ColumnaDoc[] = [
    col('Fecha', 'fecha', 11),
    col('Período', 'texto', 9, 'centro'),
    col('Comprobante', 'texto', 28),
    col('Proveedor externo', 'texto', 26),
    col('Categoría', 'texto', 20),
    col('Total', 'moneda', 17),
    col('Estado', 'texto', 11),
  ];
  const valor = (c: (typeof comprobantes)[number], signo: number): ValorCeldaDoc[] => [
    c.fecha,
    c.periodo,
    `${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante]} ${numeroLegible(c)}`.trim(),
    c.entidad.nombreComercial,
    c.categoria,
    signo * c.valores.total,
    c.estado === 'anulado' ? 'Anulado' : ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE[c.estadoFinanciero],
  ];
  const filas = comprobantes.map(c => valor(c, 1));
  const vigentes = comprobantes.filter(c => c.estado === 'vigente');
  const filasTotal = vigentes.map(c => valor(c, c.sentido === 'ingreso' ? -1 : 1));
  const hayAnulados = vigentes.length < comprobantes.length;
  const hayIngresos = vigentes.some(c => c.sentido === 'ingreso');
  const detalle = [
    etiquetas.categoria ? `categoría ${etiquetas.categoria}` : '',
    etiquetas.proveedor ? `proveedor ${etiquetas.proveedor}` : '',
    filtros.verAnulados ? 'con anulados' : '',
  ].filter(Boolean).join(', ');
  const hoja: HojaDoc = {
    nombre: 'Comprobantes externos',
    titulo: 'Comprobantes externos',
    subtitulos: [
      `Períodos ${filtros.desde} a ${filtros.hasta} · ${comprobantes.length} comprobante(s) · al ${fechaComprobanteLegible(hoy)}`,
      ...(detalle ? [`Filtros: ${detalle}`] : []),
    ],
    tablas: [tabla(null, columnas, filas, filaTotal(columnas, filasTotal, [5], hayAnulados ? 'Total vigentes' : 'Total'))],
    notas: [
      'Período: mes del servicio (puede no ser el de la fecha del comprobante).',
      ...(hayIngresos ? ['En el total, las notas de crédito y los reintegros restan.'] : []),
      ...(hayAnulados ? ['Los comprobantes anulados se listan como registro y no suman.'] : []),
    ],
  };
  return {
    nombreArchivo: sanearNombreArchivo(`Comprobantes externos ${filtros.desde} a ${filtros.hasta}`),
    hojas: [hoja],
  };
}

/** Pestaña Proveedores externos: las filas en el orden de la tabla. */
export function armarLibroProveedoresExternos(
  proveedores: Pick<ProveedorExterno, 'nombreComercial' | 'razonSocial' | 'cuit' | 'categoria' | 'periodicidad' | 'activo'>[],
  filtroEstado: 'activos' | 'inactivos' | 'todos',
  hoy: string,
): LibroTabular {
  const columnas: ColumnaDoc[] = [
    col('Nombre comercial', 'texto', 24),
    col('Razón social', 'texto', 30),
    col('CUIT', 'texto', 13),
    col('Categoría por defecto', 'texto', 22),
    col('Periodicidad', 'texto', 11),
    col('Estado', 'texto', 9),
  ];
  const filas: ValorCeldaDoc[][] = proveedores.map(p => [
    p.nombreComercial,
    p.razonSocial,
    formatearCuit(p.cuit),
    p.categoria,
    ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO[p.periodicidad],
    p.activo ? 'Activo' : 'Inactivo',
  ]);
  const estado = { activos: 'activos', inactivos: 'inactivos', todos: 'activos e inactivos' }[filtroEstado];
  const hoja: HojaDoc = {
    nombre: 'Proveedores externos',
    titulo: 'Proveedores externos',
    subtitulos: [`Al ${fechaComprobanteLegible(hoy)} · ${proveedores.length} proveedor(es) ${estado}`],
    tablas: [tabla(null, columnas, filas, null)],
    notas: ['La categoría por defecto es la que propone el formulario al cargar un comprobante del proveedor.'],
  };
  return { nombreArchivo: sanearNombreArchivo(`Proveedores externos ${filtroEstado} ${hoy}`), hojas: [hoja] };
}

// ---------------------------------------------------------------------------
// Informe de comprobantes externos por categoría y período (B7 / B8)
// ---------------------------------------------------------------------------

/** Lo que el informe muestra arriba de las tablas: el rango y los cortes. */
export interface ContextoInformeComprobantes {
  filtros: FiltrosInformeComprobantes;
  /** Nombres del proveedor y del vehículo filtrados ('' = sin filtro). */
  proveedor: string;
  vehiculo: string;
  hoy: string;
}

const ANCHO_CATEGORIA_INFORME = 26;
const ANCHO_MONTO_INFORME = 15;

/** 'YYYY-MM' → 'MM/YYYY', como la pantalla. */
function mesInforme(m: string): string {
  return `${m.slice(5, 7)}/${m.slice(0, 4)}`;
}

function subtitulosInforme(c: ContextoInformeComprobantes): string[] {
  const f = c.filtros;
  const cortes = [
    f.respaldo === 'conRespaldo' ? 'con respaldo fiscal' : f.respaldo === 'sinRespaldo' ? 'sin respaldo fiscal' : '',
    f.naturaleza === 'abono' ? 'abono' : f.naturaleza === 'eventual' ? 'eventual' : '',
    c.proveedor ? `proveedor ${c.proveedor}` : '',
    c.vehiculo ? `vehículo ${c.vehiculo}` : '',
  ].filter(Boolean).join(', ');
  return [
    `Períodos ${mesInforme(f.desde)} a ${mesInforme(f.hasta)} · al ${fechaComprobanteLegible(c.hoy)}`,
    ...(cortes ? [`Filtros: ${cortes}`] : []),
  ];
}

const NOTAS_INFORME = [
  'Lo devengado, no lo pagado: todos los comprobantes vigentes del rango, pagados o no, por el período '
    + '(mes del servicio); los anulados no cuentan.',
  'Total: lo que se debe o se pagó. Neto: antes de impuestos.',
  'Egresos e ingresos van en tablas separadas: un ingreso (nota de crédito, reintegro) no se resta del gasto de su categoría.',
];

function tituloSentido(t: TablaInformeComprobantes): string {
  return t.sentido === 'egreso' ? 'Egresos (gastos)' : 'Ingresos (notas de crédito y reintegros)';
}

/** Las tablas que se exportan: egresos siempre (como la pantalla, aunque
 *  vacía) e ingresos sólo si hay. */
function tablasDelInforme(informe: InformeComprobantes): TablaInformeComprobantes[] {
  return informe.ingresos.filas.length > 0 ? [informe.egresos, informe.ingresos] : [informe.egresos];
}

/** Excel del informe: **la pantalla tal cual**, dos cifras por celda. Cada mes
 *  es un grupo de dos columnas (Total, Neto), más el par de totales de la
 *  fila; la fila Total es la de cada columna, y el general. Una tabla por
 *  sentido. El PDF NO sale de acá: ver `armarLibroInformeComprobantesPdf`. */
export function armarLibroInformeComprobantesExcel(
  informe: InformeComprobantes,
  c: ContextoInformeComprobantes,
): LibroTabular {
  const tablaExcel = (t: TablaInformeComprobantes): TablaDoc => {
    const columnas: ColumnaDoc[] = [
      col('Categoría', 'texto', ANCHO_CATEGORIA_INFORME),
      ...t.meses.flatMap(() => [col('Total', 'moneda', ANCHO_MONTO_INFORME), col('Neto', 'moneda', ANCHO_MONTO_INFORME)]),
      col('Total', 'moneda', ANCHO_MONTO_INFORME),
      col('Neto', 'moneda', ANCHO_MONTO_INFORME),
    ];
    return {
      titulo: tituloSentido(t),
      grupos: [
        { etiqueta: '', span: 1 },
        ...t.meses.map(m => ({ etiqueta: mesInforme(m), span: 2 })),
        { etiqueta: 'Total del rango', span: 2 },
      ],
      columnas,
      filas: t.filas.map(f => [
        f.categoria,
        ...f.porMes.flatMap(x => [x.total, x.neto]),
        f.total.total, f.total.neto,
      ]),
      filaTotal: ['Total', ...t.totalPorMes.flatMap(x => [x.total, x.neto]), t.total.total, t.total.neto],
    };
  };
  const hoja: HojaDoc = {
    nombre: 'Informe por categoria',
    titulo: 'Comprobantes externos — Informe por categoría',
    subtitulos: subtitulosInforme(c),
    tablas: tablasDelInforme(informe).map(tablaExcel),
    notas: NOTAS_INFORME,
  };
  return { nombreArchivo: nombreArchivoInforme(c), hojas: [hoja] };
}

/** PDF del informe: **a propósito NO es igual al Excel ni a la pantalla.** No
 *  es una inconsistencia; no "arreglarlo" volviendo a las dos cifras por
 *  celda.
 *
 *  Por qué: con el rango por defecto (12 meses), las dos cifras por celda dan
 *  27 columnas; en A4 apaisada son unos 9,5 mm cada una, y un importe de seis
 *  cifras necesita 14 mm aun en fuente 6, así que cada importe se partía en
 *  dos líneas (medido con jsPDF en B8). Un importe partido en una tabla de
 *  plata se lee como un error de la app.
 *
 *  Por qué partir por MEDIDA y no por meses (decisión de B8): el informe
 *  existe para comparar meses, y partirlo por semestres corta justo ese eje.
 *  Total y neto son dos lecturas distintas que nadie compara de un vistazo, así
 *  que separarlos no rompe nada: cada tabla conserva todos los meses (14
 *  columnas, entran).
 *
 *  Forma: dos hojas (cada una empieza en página nueva), "TOTAL" y "NETO", con
 *  el título bien visible porque un total y un neto se parecen demasiado para
 *  distinguirlos por contexto. Cada una con sus tablas por sentido y los
 *  totales por fila, por columna y general. */
export function armarLibroInformeComprobantesPdf(
  informe: InformeComprobantes,
  c: ContextoInformeComprobantes,
): LibroTabular {
  const medidas = [
    { clave: 'total' as const, nombre: 'Totales', titulo: 'TOTAL (con impuestos)', etiqueta: 'Total' },
    { clave: 'neto' as const, nombre: 'Netos', titulo: 'NETO (antes de impuestos)', etiqueta: 'Neto' },
  ];
  const hojas: HojaDoc[] = medidas.map(m => ({
    nombre: m.nombre,
    titulo: `Comprobantes externos — Informe por categoría — ${m.titulo}`,
    subtitulos: subtitulosInforme(c),
    tablas: tablasDelInforme(informe).map(t => {
      const columnas: ColumnaDoc[] = [
        col('Categoría', 'texto', ANCHO_CATEGORIA_INFORME),
        ...t.meses.map(mes => col(mesInforme(mes), 'moneda', ANCHO_MONTO_INFORME)),
        col(`${m.etiqueta} del rango`, 'moneda', ANCHO_MONTO_INFORME),
      ];
      return {
        titulo: `${tituloSentido(t)} — ${m.titulo}`,
        grupos: [],
        columnas,
        filas: t.filas.map(f => [f.categoria, ...f.porMes.map(x => x[m.clave]), f.total[m.clave]]),
        filaTotal: ['Total', ...t.totalPorMes.map(x => x[m.clave]), t.total[m.clave]],
      };
    }),
    notas: NOTAS_INFORME,
  }));
  return { nombreArchivo: nombreArchivoInforme(c), hojas };
}

function nombreArchivoInforme(c: ContextoInformeComprobantes): string {
  return sanearNombreArchivo(`Informe comprobantes externos ${c.filtros.desde} a ${c.filtros.hasta}`);
}
