import { RefCliente, RefChofer, RefProveedor } from './operacion';
import { Anulacion } from './anulacion';
import { InformeOpNuevo } from './informe-op-nuevo';
import { RefPerfilFacturacion } from './perfil-facturacion';
import { LineaImpuesto } from './valores-fiscales';

/** Las tres entidades que pueden ser parte de un InformeLiq. NO incluye las
 *  contrapartes que sólo existen en Finanzas: un proveedor externo no se
 *  liquida (ver TipoContraparteFin en interfaces/movimiento-fin.ts). */
export type TipoEntidadLiq = 'cliente' | 'chofer' | 'proveedor';

/** Informe de liquidación — modelo nuevo (camino paralelo a InformeLiq).
 *  Colección única `informesLiq`: el borrador (ex "proforma") y el emitido
 *  son el MISMO documento en distintos estados — emitir un borrador es una
 *  transición de estado, no un documento nuevo.
 *  Patrón ConId: `idInfLiq` es el id del documento Firestore — NO se persiste
 *  en el body, se agrega al leer. Mismo criterio que InformeOpNuevo.idInfOp.
 *  Espejo: InformeOpNuevo.idInfLiq apunta a este documento mientras el
 *  InformeOp está en 'proforma' o 'liquidado'. */
export interface InformeLiqNuevo {
  idInfLiq: string;

  tipo: TipoEntidadLiq;
  // Snapshot de la entidad — el mismo objeto que InformeOpNuevo.entidad de
  // los InformeOp que lo componen (copiado tal cual, no re-mapeado).
  entidad: RefCliente | RefChofer | RefProveedor;

  // Liquidación produce 'borrador' y 'emitido'. Facturación produce
  // 'facturado' (vincular factura), vuelve a 'emitido' (desvincular) y
  // 'revertido' (revertir un emitido: InformeOp → 'activo', re-liquidables;
  // el informe queda como registro histórico con su número).
  // 'anulado': RESERVADO — ningún flujo lo escribe (ver diseño Facturación
  // §9.1: ningún escenario relevado lo necesita). Se conserva en el tipo
  // para poder agregarlo sin migrar datos.
  estado: 'borrador' | 'emitido' | 'facturado' | 'revertido' | 'anulado';
  numeroInterno: string | null;     // null en borrador — se asigna al emitir (serie LQCL/LQCH/LQPR)

  fechaCreacion: string;            // ISO YYYY-MM-DD — alta del documento
  fechaEmision: string | null;      // ISO YYYY-MM-DD — null en borrador

  // Lo elige el usuario ANTES de seleccionar; define la ventana de fechas de
  // los InformeOp incluidos. No editable en borrador.
  periodo: PeriodoLiq;
  // 'YYYY-MM' derivado de `periodo` (InformeLiqFactoryService.clavePeriodo),
  // persistido al crear. Existe solo para consultar por RANGO de períodos
  // (índice estado + periodoClave): un texto AAAA-MM ordena igual que la
  // fecha. Nunca se edita (el período no es editable).
  periodoClave: string;

  // idInfOp de los InformeOp que lo componen — composición congelada. Es la
  // lista de refs que usan las transacciones (no pueden hacer queries) y la
  // traza histórica. No editable en borrador (no se agregan ni quitan).
  informesOp: string[];
  cantidadOperaciones: number;      // = informesOp.length — para listados sin leer los InformeOp

  valores: ValoresLiq;
  descuentos: DescuentoLiq[];
  columnas: string[];               // columnas elegidas para la exportación
  observaciones: string;

  // Frente Finanzas. Los escriben: Liquidación (total al crear/editar) y
  // Finanzas (cobros/pagos/ajustes, en la transacción del movimiento).
  // 'facturado' es la puerta de los cobros y pagos. Leer siempre con
  // normalizarValoresFinancieros (shared/utils/finanzas.util.ts): los docs
  // anteriores al frente no tienen totalAjustado.
  valoresFinancieros: ValoresFinancierosLiq;
  estadoFinanciero: EstadoFinancieroLiq;

  // Los escribe Facturación al vincular la factura (→ 'facturado') y los
  // limpia al desvincular (→ 'emitido'). `facturaUrl` es el PATH del PDF en
  // Firebase Storage (no una URL pública): la URL de descarga se resuelve
  // al abrir.
  facturaUrl: string | null;
  factura: FacturaLiq | null;

  // La escribe Facturación al revertir un emitido. Un borrador no se
  // revierte: se elimina.
  reversion: ReversionLiq | null;

  // RESERVADO (ver `estado`): ningún flujo la escribe hoy.
  anulacion: AnulacionLiq | null;
}

/** Estados posibles de un InformeLiqNuevo (alias para filtros y consultas). */
export type EstadoInformeLiqNuevo = InformeLiqNuevo['estado'];

export interface PeriodoLiq {
  anio: number;
  mes: number;                      // 1–12
  tramo: 'mes' | '1q' | '2q';
}

export interface ValoresLiq {
  totalTarifaBase: number;
  totalAcompaniante: number;
  totalKmMonto: number;
  totalAdExtra: number;
  descuentoTotal: number;
  // Valor del SERVICIO, y la base imponible: los informes son sin IVA (CF-3).
  // Es también lo que se cobra o se paga: un anticipo no se descuenta acá,
  // se imputa en Finanzas sobre la liquidación facturada. No hay campo `neto`
  // a propósito (CF-4): ese nombre queda libre para la base imponible de la
  // factura A/C (docs/disenos/compensaciones-fuera-de-liquidacion.md).
  total: number;                    // suma de los 4 totales + descuentoTotal
  totalContraParte: number;         // informativo — suma de contraParte.monto
}

export interface DescuentoLiq {
  concepto: string;
  valor: number;                    // mismo criterio que el modelo viejo: se SUMA al total
}

/** Acumulados financieros de un InformeLiq (Frente Finanzas).
 *  Invariante: saldo = total − totalCobrado − totalAjustado
 *  (saldoDe en shared/utils/finanzas.util.ts).
 *  - totalCobrado: plata nueva — cobros a clientes, pagos a choferes y
 *    proveedores. El nombre se conserva por el contrato con Facturación:
 *    revertir y desvincular exigen totalCobrado === 0.
 *  - totalAjustado: ajustes (incobrable, bonificación posterior, redondeo,
 *    apertura). */
export interface ValoresFinancierosLiq {
  total: number;
  totalCobrado: number;
  totalAjustado: number;
  saldo: number;
}

/** Estado financiero de un InformeLiq. Para chofer/proveedor 'cobrado'
 *  significa "pagado" (mismo campo, mismo criterio). Lo deriva
 *  estadoFinancieroDe (finanzas.util); 'incobrable' solo lo pone un ajuste
 *  con ese motivo. */
export type EstadoFinancieroLiq = 'pendiente' | 'parcial' | 'cobrado' | 'incobrable';

/** De dónde sale la factura de un InformeLiq (TF-8). Sus escritores, en
 *  InformeLiqService: 'qr' → vincularFactura; 'manual' (D9) →
 *  vincularFacturaManual; 'sinComprobante' (TF-9) → facturarSinComprobante. */
export type OrigenFactura = 'qr' | 'manual' | 'sinComprobante';

/** Lo común a los tres miembros de FacturaLiq. */
interface FacturaLiqBase {
  fecha: string;               // ISO YYYY-MM-DD — la del comprobante; = fechaEmision en sinComprobante (TF-11)
  importe: number;             // total del comprobante
  fiscal: BloqueFiscalFactura;
  perfil: RefPerfilFacturacion | null;   // null si la entidad no tiene perfiles (TF-15)
  // Resultado de la validación contra el informe al vincular. Se permite
  // vincular con discrepancias (con confirmación, D8): queda registrado acá.
  // Las facturas vinculadas antes de CF-3 pueden traer además un campo `base`
  // que ya nadie lee; las anteriores a TF-8 no traen `fiscal`, `perfil` ni
  // `validacion.tipoOk` (los lectores no las tratan como discrepancia).
  validacion: ValidacionFactura;
  vinculadaPor: string;        // email
  fechaVinculacion: string;    // ISO 8601 completo, con hora
}

/** Con comprobante: QR leído, o cargado a mano cuando el QR no se puede leer
 *  (D9). Datos normalizados desde el QR AFIP del PDF (cuit, nroDocRec, ptoVta,
 *  tipoCmp, nroCmp, codAut, fecha, importe). Cliente: la emite Vantruck (se
 *  valida cuitReceptor contra la entidad). Chofer/proveedor: la emiten ellos a
 *  Vantruck (se valida cuitEmisor contra la entidad). */
export interface FacturaConComprobante extends FacturaLiqBase {
  origen: 'qr' | 'manual';
  cuitEmisor: string;          // 11 dígitos, sin guiones (QR: cuit)
  cuitReceptor: string;        // 11 dígitos, sin guiones (QR: nroDocRec)
  puntoVenta: number;          // QR: ptoVta
  tipoComprobante: number;     // código AFIP (QR: tipoCmp) — ver constantes/tipos-comprobante
  numero: number;              // QR: nroCmp
  cae: string;                 // 14 dígitos (QR: codAut)
  qrData: string;              // texto completo del QR (traza/auditoría); '' en 'manual'
}

/** Sin comprobante: no hay QR, CUIT, CAE, punto de venta ni número. Es un
 *  'facturado' igual (TF-9, TF-10): cerrado para Finanzas. No genera documento
 *  en `facturasVinculadas` (no hay clave que indexar). */
export interface FacturaSinComprobante extends FacturaLiqBase {
  origen: 'sinComprobante';
}

/** La factura de un InformeLiq, discriminada por `origen` (TF-8). Ex
 *  FacturaElectronicaLiq. */
export type FacturaLiq = FacturaConComprobante | FacturaSinComprobante;

/** Invariante: base + Σ impuestos.importe = factura.importe, con la tolerancia
 *  de finanzas.util (nunca con ===). `impuestos` es [] cuando el tipo no lleva
 *  IVA (TF-3). `base` se congela al vincular: es el valores.total del informe
 *  en ese momento. Lo aplica `validarFacturaContraInforme` en `importeOk`
 *  (TF-4), y base + Σ impuestos es el total facturado que va a
 *  `valoresFinancieros.total` (TF-6, `totalFacturado`). */
export interface BloqueFiscalFactura {
  base: number;
  impuestos: LineaImpuesto[];
}

export interface ValidacionFactura {
  importeOk: boolean;          // base + Σ impuestos declarados = importe del comprobante (TF-4)
  cuitOk: boolean;             // el CUIT del comprobante es el del perfil declarado o el de la entidad (TF-13, TF-21)
  tipoOk: boolean;             // el tipo declarado es el del comprobante (TF-2)
}

/** Lo que el usuario declara al vincular un comprobante (frente tipos de
 *  factura, B5a). La valida `validarFacturaContraInforme` y la congela
 *  `facturaDesdeQr`. Obligatoria en los dos y en `vincularFactura`: un
 *  parámetro opcional sería una renuncia silenciosa a la validación para un
 *  caller futuro (la lección de la `base` de `cerrarOperacion`).
 *  - `perfil`: uno de los perfiles de la ENTIDAD DEL INFORME, resuelto por el
 *    modal (TF-14); nunca el resultado de una búsqueda global (TF-13). null si
 *    la entidad no tiene perfiles.
 *  - `impuestos`: [] cuando no se declara bloque fiscal. */
export interface DeclaracionFactura {
  tipoComprobante: number;
  perfil: RefPerfilFacturacion | null;
  impuestos: LineaImpuesto[];
}

/** Alias del tipo compartido (ver interfaces/anulacion.ts). RESERVADO. */
export type AnulacionLiq = Anulacion;

/** Datos de la reversión de un emitido (quién, cuándo, por qué) — mismo
 *  tipo compartido que Anulacion. */
export type ReversionLiq = Anulacion;

/** Copia congelada de los InformeOp de un InformeLiq al revertirlo —
 *  colección `informesLiqSnapshots`, doc id = idInfLiq. El detalle de un
 *  'revertido' se lee de acá (los InformeOp vivos quedan libres y pueden
 *  cambiar o re-liquidarse). Cada elemento conserva su `idInfOp`: es un
 *  elemento de array, no un documento (no aplica el patrón ConId). */
export interface InformeLiqSnapshot {
  fecha: string;                  // ISO 8601 con hora — igual a reversion.fecha
  informesOp: InformeOpNuevo[];
}

/** Índice de unicidad de facturas electrónicas: una factura → un
 *  InformeLiq. Colección `facturasVinculadas`, doc id = claveComprobante
 *  (`{cuitEmisor}_{ptoVta}_{tipoComprobante}_{numero}`, ver
 *  shared/utils/factura-electronica.util.ts). Lo crea vincularFactura y lo
 *  borra desvincularFactura. */
export interface FacturaVinculada {
  idInfLiq: string;
  numeroInterno: string | null;
  fechaVinculacion: string;       // ISO 8601 con hora
}
