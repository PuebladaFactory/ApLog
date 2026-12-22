---
name: modulo-finanzas
description: Finanzas de ApLog (colección movimientosFin, MovimientoFinService, FinanzasConsultaService) — cobros, pagos, Recibo y Orden de pago, imputación de saldos, ajustes, cuentas calculadas desde informesLiq y comprobantes externos (el lado de una cuenta mixta, la antigüedad y el Mayor), proveedores y comprobantes externos con su informe por categoría y período, y los generadores de demo, más el retiro del módulo viejo (movimientos, resumenFinanzas). Leer antes de trabajar sobre finanzas, cobros, pagos, cuentas o saldos.
---

## Frente Finanzas — cobros, pagos y cuentas (Octubre 2026)

Módulo nuevo sobre el camino `InformeLiqNuevo`. Reemplaza al módulo viejo
(`raiz/finanzas`, `servicios/finanzas`, `servicios/cuenta-corriente`:
`resumenLiq` / `infOpLiq*`, ids numéricos, agregado `resumenFinanzas` que
necesitaba "reparar", log fuera de la transacción), retirado en F9. Todo se
hizo y probó en demo. Diseño y decisiones F1–F73: doc de proyecto
`claude/diseno-finanzas.md`; instrucciones
`claude/instruccion-f0…f9-finanzas.md` (+ `f4b`, `f5a…f5d`, `f6a`, `f6b`,
`f7a`, `f7b`, `f8a`, `f8a1`, `f8b`, `f8c`, `f8c1`) y `g1…g4b`. La
compensación de anticipos dentro de la liquidación (FC1 / FC1b / FC2 de ese
diseño) la retiró el frente compensaciones fuera de las liquidaciones
(2026-12, `docs/disenos/compensaciones-fuera-de-liquidacion.md`): ver
"Anticipos y préstamos", abajo.

### Modelo
- Saldos EN EL INFORME (F2): `InformeLiqNuevo.valoresFinancieros`
  `{ total, totalCobrado, totalAjustado, saldo }` y
  `estadoFinanciero` ('pendiente' | 'parcial' | 'cobrado' | 'incobrable';
  para chofer/proveedor 'cobrado' significa pagado). No hay agregado por
  entidad: las cuentas se calculan al consultar sobre los informes abiertos
  (emitidos + facturados con saldo), los comprobantes externos vigentes con
  saldo (B6) y los movimientos con `sinImputar > 0`.
- **Invariante del saldo:** `saldo = total − totalCobrado − totalAjustado`
  (`finanzas.util`). `AcumuladoFinanciero` tiene dos valores,
  `'totalCobrado'` y `'totalAjustado'`: son los únicos acumulados que un
  movimiento mueve sobre un informe. **Está escrito dos veces** —`saldoDe` y
  `aplicarImporte`, que no llama a `saldoDe`— y cada copia tiene sus propios
  tests con cobrado y ajustado distintos de cero; consolidarlas es deuda
  (`CLAUDE.md`, "Deuda abierta").
- **`valoresFinancieros.total` es el total facturado, no la base** (frente tipos
  de factura, TF-6): lo que la contraparte debe, o sea el total del comprobante
  (`totalFacturado(factura.fiscal)` = base + Σ impuestos declarados). Coincide
  con `valores.total` (la base imponible, que no se toca) en una factura sin
  impuestos, sin comprobante, o mientras el informe está emitido; difiere por el
  IVA en una A. Lo escriben los gestos de vincular de `InformeLiqService` y lo
  devuelve a la base `desvincularFactura`, con `recalcularValoresFinancieros`, que
  no pisa lo imputado. **Por lo tanto el saldo de un facturado es lo que falta
  cobrar o pagar del comprobante, IVA incluido.** Ningún lector de Finanzas
  cambió: todos pasan por `valoresFinancieros` + `normalizarValoresFinancieros`, y
  así el informe dice lo mismo que `ValoresFinancierosComprobante.total` del
  comprobante externo, que ya era el total con impuestos. Los dos renglones del
  Mayor (base a la emisión, impuestos a la factura) están en "Consultas y
  pantallas", cuenta de la entidad. Vincular y desvincular **no** escriben
  `estadoFinanciero` (TF-6, decidido en B5a).
- **`estadoFinanciero` desfasado: dónde pesa.** Invariante: a partir de
  'emitido', `estadoFinanciero` es `estadoFinancieroDe(valoresFinancieros)`
  (quién lo escribe del lado de Liquidación y Facturación: skill
  `modulo-facturacion`, "Contrato con Finanzas"). Si se desfasa, **no se nota
  mientras el informe está 'emitido' y empieza a pesar cuando pasa a
  'facturado'**, por cómo están armadas las dos lecturas que deciden:
  - `FinanzasConsultaService.observarInformesAbiertos` junta los 'emitido'
    **sin filtro de `estadoFinanciero`** con los 'facturado' filtrados por
    `estadoFinanciero in ['pendiente', 'parcial']`. Esa segunda mitad es la
    única consulta que usa el índice `informesLiq (estado, estadoFinanciero)`,
    y el campo no tiene otro lector que decida algo (ni `firestore.rules` ni
    `functions/src` lo leen).
  - `documentosAbiertosDe` (`documentos-imputables.util`), que arma la lista de
    los modales, se queda con los 'facturado' **y** con `saldo > 0`. Un
    informe con saldo 0 no llega a imputarse aunque esté en la lista de
    abiertos.

  Las consecuencias, un caso por desfase:
  - **`'cobrado'` con saldo positivo (el caso grave):** facturado, queda fuera
    de `observarInformesAbiertos`, así que **no aparece para cobrar ni para
    imputar un saldo**: Registrar cobro/pago e Imputar saldo listan desde esa
    consulta. Lo único que todavía lo alcanza es el ajuste desde la cuenta de
    la entidad (`RegistrarAjusteComponent` recibe los informes de
    `observarCuentaEntidad`, que no filtra por `estadoFinanciero`), y
    `registrarAjuste` deriva el estado de nuevo. Es una salida de casualidad,
    no un camino: cobrarla exige registrar un ajuste que no ocurrió, o
    desvincular la factura, mover el total con una edición y volver a
    vincular.
  - **`'pendiente'` con saldo 0 (el fantasma):** aparece en la lista de
    abiertos pero `documentosAbiertosDe` lo descarta, así que no llega a los
    modales. Ensucia la lista, no rompe nada.

  El desfase que dejaba la app lo producía `InformeLiqService.editarInformeOp`
  al editar un InformeOp de un emitido, y lo cerró el frente editarInformeOp
  (`docs/disenos/editar-informe-op-en-liquidacion.md`). **Una versión anterior
  de la deuda en CLAUDE.md lo describía mal:** decía que el informe "no entra
  en `observarInformesAbiertos` y no se puede cobrar" sin aclarar que eso
  recién pasa en 'facturado'; un emitido entra siempre.
- `movimientosFin` (`interfaces/movimiento-fin.ts`): `tipo` cobro | pago |
  ajuste, número `RC-000001` / `OPG-000001` / `AJ-000001`
  (`NumeradorService.leerProximoNumeroMovimientoFin`, dentro de la
  transacción), `fecha` 'YYYY-MM-DD' (día en que entró o salió la plata,
  nunca futura; la fecha de un cheque diferido va en el medio),
  `fechaRegistro`, snapshot de la entidad, `concepto` normal | anticipo |
  préstamo, `medios[]` (efectivo, transferencia, cheque, e-cheq, retención
  con impuesto + jurisdicción + certificado, otro; total = Σ medios),
  `imputaciones[]`, `totalImputado`, `sinImputar` (saldo a favor / anticipo),
  `motivoAjuste`, `estado` vigente | anulado + `anulacion`.
- **`idsDocumentos` se retiró en B6** (de la interfaz y de los cinco
  constructores): no tenía ningún lector en `src`, `functions`, los índices ni
  las reglas. **Los movimientos anteriores a B6 lo traen en Firestore y no hay
  que creerle:** las escrituras parciales posteriores (imputar saldo, quitar
  un espejo) ya no lo actualizan, así que puede no coincidir con sus
  `imputaciones`. Nada en el código sabe que existe.
- **Contraparte y sentido** (frente comprobantes y pagos a proveedores
  externos, B1 y B5a; spec `docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md`,
  PE-4, PE-5, PE-6 y PE-16):
  - `EntidadMovimientoFin.tipo` es `TipoContraparteFin`
    (`interfaces/movimiento-fin.ts`) = `TipoEntidadLiq | 'proveedorExterno'`
    desde B5a. Es un tipo **independiente** del del informe
    (`TipoEntidadLiq`, `interfaces/informe-liq-nuevo.ts`): el proveedor
    externo tiene cuenta y movimientos pero nunca un InformeLiq, y ampliar el
    tipo del informe diría que se lo puede liquidar. No volver a declararlo
    como alias. Para saber si una contraparte tiene informe: `esEntidadLiq`
    (finanzas.util, reparto exhaustivo).
  - **El pago de una contraparte externa (B5b)**, ver "Pagos y cobros a un
    proveedor externo", abajo.
  - **El lado de la cuenta se deriva del sentido, no del tipo de entidad.**
    `SentidoFin` ('ingreso' | 'egreso'). `ladoDe` (cuentas-finanzas.util),
    `tipoMovimientoPara` y `motivosAjustePara` (movimiento-fin.util),
    `presentarSaldo` (cuenta-entidad.util), los textos de `armarLibroCuenta` y
    los getters `esLadoCobrar` de `CuentaEntidadComponent` y
    `SaldoSinImputarComponent` reciben o calculan un sentido. El único lugar
    donde un tipo de entidad se convierte en sentido es
    `sentidoDeEntidadLiq` (finanzas.util), que recibe un `TipoEntidadLiq`.
    Excepción: `FinanzasConsultaService.obtenerEntidad` sigue mirando el tipo,
    porque no decide un sentido sino contra qué colección resolver la entidad.
  - **De dónde sale el sentido desde el ensanche (B5a).** Un cobro o un pago
    lo sabe por su propio tipo (`sentidoDeMovimiento`, inversa de
    `tipoMovimientoPara`); el ajuste no tiene sentido propio y lo toma de los
    documentos que imputa. Un documento con deuda responde con
    `sentidoDeDocumento` (movimiento-fin.util), la única respuesta para
    cualquier documento: el InformeLiq lo deriva de su tipo de entidad, el
    comprobante externo lo tiene escrito. Sitio por sitio:
    - `RegistrarMovimientoComponent.armarDatos`: el tipo que el usuario está
      registrando (`esCobro`, el lado del modal), no el que deduce la
      contraparte.
    - `SaldoSinImputarComponent.esLadoCobrar`: el tipo del movimiento.
    - `validarDatosMovimiento`: **conserva la regla por contraparte para las
      tres entidades**, también sin imputaciones (un pago a un cliente se
      rechaza aunque sea un anticipo: con la regla por documento sola habría
      pasado, porque un anticipo no imputa nada). Con un proveedor externo no
      exige nada antes de leer.
    - `validarDocumentoImputable`, en la transacción: el tipo de movimiento
      tiene que coincidir con el sentido del documento (un cobro imputa
      ingresos, un pago egresos; el ajuste no se compara). Para las tres
      entidades es redundante con la contraparte; para el proveedor externo es
      la única regla.
    - **Lo de la cuenta entera** (`CuentaEntidadComponent.tipo`,
      `TIPOS_VALIDOS`, `DatosExportCuenta.tipo`) se angostó en B5a y **B6 lo
      devolvió a la unión ancha**, con el lado de la cuenta (ver "Cuentas con
      comprobantes externos", abajo). **Los motivos de ajuste volvieron a la
      unión ancha en B5b** (`DatosAjusteFin.entidad`, `RegistrarAjusteComponent`):
      salen del lado de la cuenta, no del tipo de entidad (ver "Pagos y cobros
      a un proveedor externo").
    - **Un filtro a propósito, decidido en B5b:** `flujoDelMes` deja **fuera**
      los ajustes de un proveedor externo. Es honesto porque el flujo es de
      caja: los ajustes no mueven plata, no entran en `netoCaja` y sólo se
      muestran como dos renglones informativos ("a clientes" / "a choferes /
      proveedores") que nombran a las entidades del informe. Su lado no se
      puede saber ahí sin una lectura nueva (sale del comprobante imputado y
      esa consulta sólo trae movimientos). El ajuste se ve en la cuenta y el
      Mayor del proveedor. El de `armarCuentas` que dejó B5a **se retiró en
      B6**.
    - `ETIQUETA_TIPO_ENTIDAD` (exportacion-finanzas.util) suma 'Proveedor
      externo': lo exige el `Record`.
  - **Reparto exhaustivo de documentos:** lo que despacha comportamiento según
    `TipoDocumentoImputable` es un reparto con chequeo `never`
    (`repartirReversiones`, que usa `MovimientoFinService.anular`): si la
    unión suma un valor, no compila hasta darle su rama. Lo que filtra un tipo
    a propósito sigue siendo un filtro, con un comentario que dice qué deja
    afuera. Desde B5a, `anular` tiene la rama `'comprobanteExterno'`: relee el
    comprobante (tiene que estar vigente) y le resta lo imputado de
    `totalPagado` o `totalAjustado` (`acumuladoComprobanteDeMovimiento`,
    `aplicarImporteComprobante`, `estadoFinancieroComprobanteDe`).
  - **Documentos con deuda:** `TipoDocumentoConDeuda` (todos menos
    `'movimientoFin'`, el espejo de un cierre o una devolución) y
    `DocumentoConDeuda`, la unión discriminada releída que reciben
    `sentidoDeDocumento` y `validarDocumentoImputable`. Un tipo de documento
    nuevo no compila hasta tener rama ahí o salir a propósito
    (`CLASIFICACION_DOCUMENTOS_COMPLETA`). `esDocumentoConDeuda` es el mismo
    reparto para filtrar (el conteo de comprobantes del Swal de anular).
- Imputación con documento generalizado (§9.3):
  `documento: { tipo: 'informeLiq' | 'comprobanteExterno' | 'movimientoFin', id }` y `origen`
  (`OrigenImputacionFin`, cuatro miembros) 'directa' | 'saldo' | 'cierre' |
  'devolucion'. Cierres y devoluciones de un saldo sin imputar imputan al
  movimiento original, que recibe una imputación ESPEJO ('cierre' /
  'devolucion') para que su `sinImputar` cierre sin tocar a los consumidores.
  Sobre un `informeLiq` sólo caen 'directa' y 'saldo', y las dos van a
  `totalCobrado`. Un origen que no figura en `ETIQUETA_ORIGEN_IMPUTACION`
  (dato legado) se muestra con una etiqueta genérica, en el detalle del
  movimiento y en el Recibo.
  **La identidad de un documento imputado es tipo + id** (`mismoDocumento`,
  movimiento-fin.util; nada compara `documento.id` solo).
- **Cuentas con comprobantes externos** (B6; spec §10.5). El lado se resuelve
  en **dos niveles distintos**, escritos como dos funciones de
  `cuentas-finanzas.util`:
  - **El lado de la CUENTA, `ladoDeCuenta`**, es de presentación: en qué
    sección aparece, qué dice su saldo y cómo se orienta su Mayor. Sale de la
    suma con signo de los **documentos** abiertos (ingreso suma, egreso
    resta), **sin el saldo a favor**; si suman cero o no hay, desempata el
    sentido de los movimientos con saldo; si tampoco hay, `sentidoHabitual`
    (egreso para un proveedor externo). **No por el neto de la cuenta:** un
    cliente con sólo un anticipo, o con más a favor que deuda, tiene neto
    negativo y habría saltado de lado (y se habría llevado la alerta del
    Resumen). Un saldo a favor es una posición transitoria, no la naturaleza
    de la cuenta.
  - **Los umbrales de antigüedad de un DOCUMENTO, `umbralesDeDocumento`**,
    van por su propio sentido: un egreso envejece con los de pagar (15 / 30) y
    un ingreso con los de cobrar (60 / 90), aunque estén en la misma cuenta.
  - **Totales de una cuenta mixta:** el documento del sentido contrario al
    lado (una nota de crédito) **resta** (`signoEnCuenta`) en facturado, en su
    tramo, en +60 días y en el vencido. "Más antigua", el promedio ponderado y
    las críticas cuentan **sólo los documentos del lado de la cuenta**: un
    crédito a favor no es deuda que envejece, así que hay un solo juego de
    umbrales en juego y `marcaCriticas` no cambia. `estadoCuenta` sigue con
    los umbrales del lado (es un promedio de toda la cuenta).
  - **Mayor orientado al lado:** el debe sube el saldo del lado y el haber lo
    baja. Un documento va al debe si su sentido es el del lado y al haber si
    es el contrario; un cobro o un pago, al haber si su sentido es el del
    lado y al debe si es el contrario (así caen las devoluciones, que es lo
    que pasaba antes). El ajuste no tiene sentido propio: un cierre de saldo
    va al debe, y el resto se orienta por los documentos que imputa (B5b, ver
    "Pagos y cobros a un proveedor externo"); sobre informes, al haber. Para
    clientes y choferes, cada línea cae donde caía.
  - **Una cuenta tiene documentos de UNA sola colección** (lo garantiza el
    modelo): informes para las tres entidades, comprobantes externos para un
    proveedor externo. `DocumentoConSaldo` (PE-13) es lo que una cuenta
    necesita de un documento venga de donde venga (`documentoDeInforme`,
    `documentoDeComprobante`); `observarCuentaEntidad` consulta sólo la
    colección que corresponde.
  - **Lectura de los abiertos:** `observarComprobantesAbiertos`, por
    `valoresFinancieros.saldo > 0` (un campo, sin índice compuesto) y los
    vigentes en memoria, como `sinImputar > 0`. Es seguro porque el saldo de
    un comprobante nunca es negativo. `observarBaseCuentas` y
    `observarCuentas` suman ese listener; `armarCuentas` y
    `resumirCuentaEntidad` reciben los comprobantes.
  - **La cuenta de un proveedor externo** (`finanzas/cuenta/proveedorExterno/:id`):
    tarjetas sin "Emitido sin facturar", sección Comprobantes con columnas
    propias (tipo, número, fecha, período, categoría, sentido, total, pagado,
    ajustado, saldo, días; `armarComprobantesExternosCuenta`) y sólo "Ver" (el
    modal del comprobante en modo vista) y, desde B5b, "Ajustar" y "Cerrar
    diferencia" sobre los abiertos; Mayor con "Comprobantes" / "Pagos y
    créditos", y libro de Excel/PDF con su propia hoja de Comprobantes (el
    total netea las notas de crédito). Sin "Historia" todavía:
    `armarHistoriaComprobante` es de InformeLiq. Los textos del saldo a
    favor dicen "del proveedor" (`presentarSaldo` y `etiquetaSaldoAFavor`
    con la contraparte); para las tres entidades no cambian.
- **Pagos y cobros a un proveedor externo** (B5b; spec §10.2, §10.5, PE-14).
  - **El tipo de movimiento lo decide el gesto.** En su cuenta y en su fila de
    Cuentas van los dos: "Registrar pago" (la prima del seguro) y "Registrar
    cobro" (nos paga una indemnización), sea cual sea el lado de la cuenta.
    `RegistrarMovimientoComponent` respeta el `lado` que le pasan para un
    proveedor externo; para las tres entidades del informe, con `cuenta`,
    sigue mandando el lado de la cuenta. `armarOpciones` suma los
    proveedores externos activos de los dos lados ("Nuevo cobro/pago").
  - **La colección del documento sale de la contraparte**
    (`tipoDocumentoDeContraparte`): una cuenta tiene documentos de una sola
    colección. Por eso `ImputacionSolicitada` es `{ idDocumento, importe }`
    (antes `idInfLiq`: el nombre mentía para un comprobante).
  - **Los modales** (registrar, imputar saldo, ajuste) listan los documentos
    abiertos con `documentosAbiertosDe` (`documentos-imputables.util`):
    informes facturados con saldo o comprobantes vigentes con saldo
    (`observarComprobantesAbiertos`), con número legible, fecha, período y
    saldo. Registrar e imputar saldo listan sólo los del sentido del
    movimiento (un pago, egresos); el ajuste, todos.
  - **En el servicio, un solo camino por documento:** `leerDocumento` (la
    colección según la contraparte) e `imputarDocumento`, el ÚNICO que mueve
    el saldo al imputar: `aplicarImporte` para el informe,
    `aplicarImporteComprobante` para el comprobante (los dos rechazan dejarlo
    negativo). `validarDocumentoImputable` (B5a) no se rehízo: el camino lo
    atraviesa en registrar, ajuste e imputar saldo. La imputación a un
    comprobante (`armarImputacionComprobante`) guarda su número legible
    (`numeroDeDocumento`), su período 'YYYY-MM' y su fecha como fecha de
    factura, que es lo que lee el Recibo.
  - **Motivos de ajuste por el LADO de la cuenta** (`DatosAjusteFin.lado`, que
    pone quien abre el ajuste con `ladoDeCuenta`; no se persiste):
    incobrable sólo del lado que cobra; bonificación, redondeo y otro de los
    dos lados. Para las tres entidades da lo mismo que antes, mensaje
    incluido. La transacción además exige que un incobrable vaya sobre un
    documento **ingreso**.
  - **El Mayor orienta el ajuste por sus documentos:** baja lo del lado (haber)
    y sube lo del contrario (debe: ajustar una nota de crédito en una cuenta a
    pagar sube lo que le debemos), con el sentido de cada comprobante tomado
    de los de la cuenta. Para informes, al haber como siempre.
  - **Cerrar saldo y devolución** funcionan igual sobre un proveedor externo,
    por el tipo del movimiento, en los dos sentidos.
  - **La identidad del snapshot es la razón social**, y la cuenta muestra el
    nombre comercial: al crear un movimiento o un ajuste desde la cuenta se
    lee la entidad una vez (`obtenerEntidad`, que ahora devuelve
    `razonSocial`), como `armarOpciones` usa la entidad viva. **El Recibo /
    Orden de pago lee sólo el snapshot** del movimiento (PE-11): razón
    social, CUIT y las imputaciones. Sus textos dicen "del proveedor" en vez
    de "del cliente" y "futuros comprobantes" en vez de "futuras
    liquidaciones" para un proveedor externo.
  - `obtenerEntidad` pasó a mapeo explícito por tipo (las cuatro colecciones;
    un tipo desconocido falla visible; B6): antes cualquier tipo que no fuera
    cliente ni chofer caía a `proveedores`.
  - La no regresión de clientes y choferes compara contra una foto: ver
    "Foto de no regresión de las cuentas", abajo.
- **Foto de no regresión de las cuentas** (B6).
  - **Qué es:** `shared/utils/cuentas-no-regresion.esperado.json`, lo que
    devolvían las cuentas para los fixtures de `cuentas-finanzas.fixtures.ts`
    (dos clientes con casos borde —sólo un anticipo, más a favor que deuda—,
    un cliente completo, un cliente con IVA y sin comprobante —B7 del frente
    tipos de factura— y dos choferes), capturado con el código **anterior**
    a B6. Lo compara `cuentas-finanzas.util.spec.ts`, en "Cuentas — no
    regresión para clientes y choferes". Es la prueba de que generalizar las
    cuentas a los comprobantes externos no movió nada de lo que ya existía.
    Su última recaptura deliberada fue la del frente compensaciones fuera de
    las liquidaciones (B4b): salieron la columna "Compensado", la línea
    informativa del Mayor, la nota del pie del Mayor y el texto viejo de la
    alerta, y nada más. Ningún caso del fixture tiene compensaciones.
    La siguiente fue la de B7 del frente tipos de factura, en dos pasos:
    1. Con el código anterior al bloque, los fixtures ganaron un tercer cliente
       (`CLIENTE_IVA`), las facturas con la forma real de cada miembro de
       `FacturaLiq` (L8 cargada a mano) y el cobro M10. El diff fueron sólo
       las filas de la cuenta nueva, y los agregados se movieron exactamente
       en su aporte.
    2. Con el código del bloque, salió el texto del comprobante en las filas
       de Comprobantes y en la columna "Comprobante" del libro, y nada más:
       ningún número cambió.

    `CLIENTE_IVA` tiene una Factura A con IVA (L9: `valores.total` 1000,
    `valoresFinancieros.total` 1210, TF-6) y un sin comprobante (L10). **Es el
    único caso donde los dos totales difieren:** sin él, una cuenta que leyera
    `valores.total` en vez del total financiero pasaba todos los tests.

    Y la de B7b (TF-23), también en dos pasos:
    1. Con el código anterior, los fixtures ganaron los cobros M11 y M12 del
       mismo día que un documento. El diff fueron −200 en `cliente_c4` y en
       los agregados, y nada más.
    2. Con el código del bloque, el Mayor de `cliente_c4` partió la
       liquidación con IVA: la emisión de L9 bajó de 1.210 a la base (1.000)
       y entró un renglón "Impuestos de la factura …" por 210 en la fecha de
       la factura, antes del cobro del mismo día. Lo mismo en el Mayor con
       rango y en la hoja Mayor del libro. Los saldos finales no cambiaron.
  - **Qué cubre:** `armarCuentas` campo por campo (lado, totales, tramos, +60,
    vencido, críticas, promedio); `estadoCuenta` y `marcaCriticas`; los libros
    de Cuentas y de Antigüedad de los dos lados; las alertas del Resumen; y
    por entidad, `resumirCuentaEntidad`, las filas de Comprobantes, el Mayor
    con y sin rango (cada línea en su columna) y el libro de la cuenta. No
    cubre proveedores externos: eso lo prueban tests escritos a mano en el
    mismo spec.
  - **Cómo se regenera:** `npm run capturar:cuentas`. Corre sólo
    `cuentas-no-regresion.captura.ts` (no es un spec: no termina en
    `.spec.ts`, así que `npm test` y `test:ci` no lo corren; se compila con
    `tsconfig.captura.json`), toma la foto que imprime y reescribe el JSON.
    Si la captura falla, el JSON no se toca. La captura imprime exactamente lo
    que el spec compara: si cambia uno, cambia el otro.
  - **Regenerarla es un acto deliberado, nunca un reflejo ante un test en
    rojo.** Se regenera cuando un cambio de comportamiento de las cuentas de
    clientes o choferes es **querido** —se decidió, y se puede nombrar— y
    después de leer el diff entero. Si el test falla y nadie decidió cambiar
    nada, lo que está mal es el código, no la foto.
  - **Un diff inesperado en ese JSON es la señal, no la molestia:** quiere
    decir que el comportamiento de una cuenta existente cambió (un lado, un
    total, una línea del Mayor que se mudó de columna, un texto del libro).
    Cada línea del diff es un cambio que ve el usuario; si no se puede
    explicar con el cambio que se está haciendo, no se commitea.
  - Cambiar los fixtures también cambia la foto: hacerlo con un código que se
    sepa correcto, regenerar y revisar que lo único que cambió sea lo que el
    fixture nuevo agrega.
- **Anticipos y préstamos.** Un pago (o cobro) con `concepto` 'anticipo' o
  'prestamo' nace sin imputar: `sinImputar` = su total. **Se aplica con
  *Imputar saldo*** (`imputarSaldo`, modal `ImputarSaldoComponent`, `origen:
  'saldo'`, suma a `totalCobrado`) **sobre un informe en 'facturado'**, cuando
  se paga la factura. Es el único camino: no hay compensación dentro de la
  liquidación (la retiró el frente compensaciones fuera de las
  liquidaciones). La liquidación se emite y se factura por su `total`, y
  entre la emisión y el pago la entidad tiene a la vez una liquidación
  abierta por el total y el anticipo como saldo a favor: es correcto.
  `validarDocumentoImputable` sigue exigiendo 'facturado' y **no hay que
  relajarlo** para aplicar un anticipo antes: de esa exigencia depende el
  invariante "un emitido no puede tener ajustes" (skill
  `modulo-facturacion`). No existen `obtenerCompensables` ni
  `CompensableFin`. El aviso F23 del modal de ajustes de la liquidación
  (`AjustesLiqComponent.pareceAdelanto`) avisa sin bloquear cuando un ajuste
  dice *adelanto*, *anticipo* o *préstamo*: cargado como ajuste, el anticipo
  se descontaría dos veces (baja el total y sigue vivo sin imputar).
- `configuracion/empresa` (`DatosEmpresa`, uno por proyecto): razón social,
  CUIT (dígito verificador), condición de IVA, IIBB, inicio de actividades,
  domicilio, contacto. `ConfiguracionEmpresaService` (lectura con caché,
  guardar con log ALTA/EDITAR); pantalla Ajustes → Datos de la empresa
  (dev/admin editan, demo lee). Lo usan el Recibo / Orden de pago y el
  Generador de circuito.
- **Catálogo de categorías de comprobante** (`categoriasComprobante`,
  `interfaces/categoria-comprobante.ts`; frente comprobantes y pagos a
  proveedores externos, B2, PE-8). Molde: `CategoriaDocumentacion` de Legajos.
  - `CategoriaComprobante { idCategoria, nombre, activa, orden }`. El id es
    estable y es lo que referencian el proveedor externo (B3) y el
    comprobante (B4); los dos congelan `nombre` como snapshot en su campo
    `categoria`, así que renombrar no reescribe la historia. Baja lógica con
    `activa` (una categoría usada no se borra). Un solo nivel.
  - `CategoriaComprobanteService`: BehaviorSubject, `getCategoriasActuales()`,
    `getCategoriasActivas()` (activas por `orden`, para los combos),
    `getCategoriaPorId()`; `crearCategoria` (ALTA, al final del orden),
    `editarNombreCategoria` y `actualizarOrden` (EDITAR parcial),
    `desactivarCategoria` (BAJA) y `reactivarCategoria` (RESTAURAR), cada una
    con su log en el mismo batch.
  - **`init()` NO lo arranca `HomeComponent`** (a diferencia del molde): 'user'
    no lee 'finanzas' y el arranque abre listeners para todos los roles. Lo
    abren las pantallas de Finanzas que usan el catálogo; por eso sigue el
    patrón de `NoDisponibilidadService`: idempotente dentro de la sesión, y si
    cambió el uid o el listener murió, corta (`reinicio$`), vacía y resuscribe.
  - Reglas: `moduloDe()` → 'finanzas' (dev/admin todo, demo lee). Verificación:
    `functions/test-categorias-comprobante-rules.mjs`. En `COLECCIONES_REGISTRO_LOG`;
    fuera de `LimpiezaDemoService` (como el molde: un catálogo no se vacía).
  - **ABM: `GestionCategoriasComprobanteComponent`** (modal, molde
    `GestionCategoriasDocumentacionComponent`): listar, crear, renombrar,
    reordenar, desactivar y reactivar. Lo abre el botón "Categorías" de la
    pantalla de proveedores externos, oculto sin `finanzas.editar` (demo no lo
    ve: ve las categorías congeladas). Desde B4b tiene un segundo acceso desde
    la pantalla de comprobantes. La semilla la carga Nico a mano por ese modal.
- **Proveedores externos** (`proveedoresExternos`, `interfaces/proveedor-externo.ts`;
  B3, §6.1 de la spec). La contraparte que no es cliente, chofer ni proveedor de
  choferes. Es una contraparte de Finanzas desde B5a (`'proveedorExterno'` en
  `TipoContraparteFin`), tiene cuenta desde B6 y se le paga y nos paga desde
  B5b (ver "Pagos y cobros a un proveedor externo").
  - Campos: `nombreComercial` (como lo conoce el usuario) y `razonSocial` (la de
    la factura) separados a propósito; `cuit` **opcional** (`number | null`: a
    algunos se les paga sin factura y se cargan igual; dígito verificador y
    unicidad sólo si hay valor, dos sin CUIT no chocan), `condicionIva`
    (`CondicionIvaContraparte` = `CondicionIvaEmpresa | 'no_categorizado'`, en
    `interfaces/configuracion-empresa.ts`; sin "consumidor final", que describe
    al comprador),
    `idCategoria` + `categoria` (snapshot del `nombre` de la categoría,
    congelado al guardar: PE-8, PE-9), `periodicidad` (descriptiva, PE-10),
    `direccion: Direccion | null` (**reusa** `Direccion` de Cliente, Chofer y
    Proveedor; opcional entera y puede quedar parcial, sin ningún dato es
    `null`; se carga con los mismos selects encadenados de `DomicilioService`,
    API Georef), `telefono`, `email`, `contacto` y `observaciones` (`string`,
    `''` si vacío: la convención de las entidades) y `activo`.
  - **Condición de IVA: dos uniones, un mapa.** `ETIQUETA_CONDICION_IVA`
    (`datos-empresa.util`) está tipado por la unión ancha. Las opciones de cada
    formulario **no** salen de sus claves: salen de `CONDICIONES_IVA_EMPRESA` y
    `CONDICIONES_IVA_CONTRAPARTE`, que son `Object.values` de un
    `Record<K, K>`, así que un valor nuevo en cualquiera de las dos uniones no
    compila hasta que se lo agregue a su lista. El formulario de Datos de la
    empresa derivaba antes sus opciones de las claves del mapa con un cast: al
    ensancharlo habría ofrecido "No categorizado" sin que el compilador
    avisara. Lo cubre `datos-empresa.component.spec.ts`.
  - **Divergencias justificadas — no unificar sin pensarlo:**
    - **Contacto en campos sueltos, no `contactos: Contacto[]`** de Cliente y
      Proveedor. `Contacto.telefono` es `number` y pierde el `+54`, los ceros
      iniciales y los internos: adoptar esa forma metería un defecto conocido en
      datos nuevos. Además el editor de contactos vive dentro de los módulos de
      Clientes y Proveedores y `Contacto` está declarada dos veces
      (`cliente.ts` y `proveedor.ts`). Acá `telefono` es `string`. Si algún día
      hacen falta varios contactos, migrar los registros cargados a mano es
      trivial.
    - **`nombreComercial`, no `nombreFantasia`** (el de `DatosEmpresa`):
      `nombreComercial` es cómo lo llama el usuario, puede ser un apellido
      ("Destefano") y es obligatorio; `nombreFantasia` es fiscal y opcional.
      Semánticas distintas, nombres distintos.
    - **Sin `visible`**: en las entidades es un filtro de exhibición del
      tablero, que acá no aplica.
  - `ProveedorExternoFactoryService`: construye y valida, sin tocar la base ni
    inyectar servicios. Recibe la categoría ya resuelta. Valida nombre, razón
    social, CUIT con dígito verificador (`cuitValido` de `datos-empresa.util`),
    condición de IVA, periodicidad, email y categoría: una desactivada no se
    puede elegir, pero el proveedor que ya la tenía la conserva al editarse.
  - `ProveedorExternoService`: resuelve la categoría contra
    `CategoriaComprobanteService` (patrón puente) y delega en el factory.
    `altaProveedorExterno` (ALTA; rechaza un CUIT que ya tiene otro proveedor
    externo, activo o no), `editarProveedorExterno` (EDITAR **parcial**, sin
    `activo`: no pisa una baja hecha mientras el modal estaba abierto),
    `desactivar` (BAJA, motivo obligatorio en el log) y `reactivar`
    (RESTAURAR). **Baja lógica, no papelera** (molde `VendedorService`): no
    hay cascada y los comprobantes guardan la identidad congelada.
  - `init()` con el mismo patrón que `CategoriaComprobanteService` (no lo
    arranca `HomeComponent`).
  - Pantalla: pestaña **"Proveedores externos"** del shell de Finanzas (ruta
    `finanzas/proveedores-externos`, hereda el `canMatch` de `finanzas`). No
    "Proveedores" a secas: en este dominio un proveedor es de choferes.
    `FinanzasProveedoresExternosComponent` (TablaListado; Activos / Inactivos /
    Todos; acciones Ver, y Editar / Desactivar / Reactivar con
    `finanzas.editar`; "Nuevo proveedor externo" con `finanzas.agregar`)
    arranca los dos `init()`. Alta, edición y vista:
    `ProveedorExternoAltaComponent` (molde `VendedorAltaComponent`).
  - Reglas: `moduloDe()` → 'finanzas'. Verificación:
    `functions/test-proveedores-externos-rules.mjs`. En
    `COLECCIONES_REGISTRO_LOG`; fuera de `LimpiezaDemoService`.
- **Comprobantes externos** (`comprobantesExternos`, `interfaces/comprobante-externo.ts`;
  B4a, §6.2 y §6.3 de la spec). **La deuda, no la plata:** ocupa el lugar del
  `InformeLiqNuevo`; el pago es un `MovimientoFin` (B5b: "Pagos y cobros a un
  proveedor externo"). Es pagable desde que se carga, sin puerta de
  `'facturado'`. Pantalla: B4b (abajo, "Pantalla").
  - **Lo carga una persona, no lo calcula la app (PE-3).** De ahí:
    - `puntoVenta` y `numero` son los del proveedor, tal cual: `NumeradorService`
      no interviene. **Van en dos campos** porque es la identidad canónica de un
      comprobante argentino: con uno solo, `A-00003-…` y `00003-…` no chocaban.
      Factura y notas exigen los dos, sólo dígitos, hasta 5 y 8
      (`LARGO_PUNTO_VENTA`, `LARGO_NUMERO_COMPROBANTE`); `'recibo'`, `'boleta'`,
      `'otro'` y `'sinComprobante'` pueden dejar los dos vacíos y son texto libre
      ("VEP 123456"), pero punto de venta sin número se rechaza. Se guarda lo
      tipeado (recortado), no lo normalizado.
    - **Invariante de totales:** `neto + Σ impuestos.importe = total`, comparado
      con `importesIguales` de `finanzas.util` (`rechazoTotales`, en
      `shared/utils/comprobante-externo.util.ts`), en alta y en edición. **Nunca
      con `===`:** la factura real de YPF no da exacta en flotante (la mutación
      con `===` la rechaza).
    - **Unicidad:** entidad + `tipoComprobante` + `letra` + `puntoVenta` +
      `numero` (`claveUnicidadComprobante`, `buscarDuplicado`). Una factura y una
      nota de crédito con el mismo número son documentos distintos, y también dos
      facturas con el mismo número en distintos puntos de venta. **Normalización
      para comparar** (`parteParaComparar`): recortado y en mayúsculas, y si es
      sólo dígitos, rellenado con ceros a la izquierda hasta 5 (punto de venta) y
      8 (número): `"3"` = `"00003"`, y los puntos de venta de 4 dígitos que
      imprimen YPF (`"1420"`) y Pan American (`"8813"`) = `"01420"` y `"08813"`. **No bloquean:** un anulado (anular el mal
      cargado y recargarlo es el camino esperado) ni un comprobante sin número.
  - **Bloque fiscal: lista abierta (PE-7).** `valores { neto, impuestos:
    LineaImpuesto[], total }`, con `LineaImpuesto { tipo, detalle, alicuota,
    importe }` y `TipoImpuesto` de ocho valores (IVA, percepciones de IVA e IIBB,
    ITC, CO2, sellos, tasa municipal, otro). `detalle` es la jurisdicción (`''` si
    no hay); `alicuota` es `null` cuando el impuesto no es un porcentaje. Varias
    líneas de IVA a distintas alícuotas, cada una del juego real
    (`ALICUOTAS_IVA`: 0 / 2,5 / 5 / 10,5 / 21 / 27). **Un cambio de alícuota por
    ley necesita tocar código** (esa constante): es el precio aceptado de atrapar
    el typo de 2,1 por 21. El formulario de B4b ofrece las seis en un select, así
    que en la práctica la validación no debería dispararse. Percepciones acá; retenciones
    no (las practica quien paga: van en el movimiento). **Qué impuesto es
    recuperable no está en el modelo:** lo define el contador (§9.4), y agregarlo
    después es una constante, sin migración.
  - Campos que no se deducen del nombre: `tipoComprobante` ancho a propósito
    (`'boleta'` y `'sinComprobante'` admiten el bloque fiscal vacío; factura y
    notas exigen letra; sin comprobante no lleva letra); `periodo` ('YYYY-MM',
    mes del servicio) separado de `fecha` (la del comprobante); `naturaleza`
    `'abono' | 'eventual'` (PE-10, su default lo pone la UI desde la
    `periodicidad` de la entidad); `idVehiculo` + `vehiculo` (dominio, PE-15),
    `''` si no aplica.
  - **Snapshots congelados AL CREAR, y no se refrescan al editar.** `entidad {
    id, nombreComercial, razonSocial, cuit }`: la razón social y el CUIT son **los
    recibidos del formulario**, no los de la entidad viva (PE-11: el proveedor
    puede facturar con otra razón social). `ResueltosComprobante.entidad` ni
    siquiera trae la razón social de la entidad. `categoria` (el nombre) y
    `vehiculo` (el dominio). **Distinto de B3:** el proveedor externo es un
    registro vivo y refresca su snapshot de categoría al editar; el comprobante
    es un documento histórico y no. Si lo refrescara, editar las observaciones de
    un comprobante de marzo después de renombrar la categoría reclasificaría ese
    gasto solo, y el informe por categoría de B7 cambiaría sin que nadie lo
    pidiera. **Sólo se re-congela lo que el usuario cambia explícitamente**
    (otra entidad, otra categoría, otro vehículo: se toma el nombre actual de la
    elegida). Sin cambiar el id, el factory ni mira lo resuelto: conserva el
    snapshot aunque la entidad esté inactiva, la categoría desactivada o el
    vehículo dado de baja. Elegir una nueva exige que exista y esté activa.
  - **Valores financieros propios** (`ValoresFinancierosComprobante { total,
    totalPagado, totalAjustado, saldo }`, PE-13): `totalPagado`, no
    `totalCobrado`. No reusa `ValoresFinancierosLiq`; la interfaz mínima
    compartida es `DocumentoConSaldo` (B6, cuentas-finanzas.util).
    `EstadoFinancieroComprobante`: `'pendiente' | 'parcial' | 'pagado' |
    'incobrable'`. Nace `'pendiente'` con saldo = total. **El saldo nunca es
    negativo:** el total es > 0, una edición que cambia valores lo reinicia
    (y con importes aplicados no se pueden cambiar), y lo único que lo mueve
    es `aplicarImporteComprobante`, que rechaza dejarlo negativo. De eso
    depende la consulta `saldo > 0` de las cuentas, y B5b imputa por esa
    función (`imputarDocumento`).
  - **Estados: `'vigente' | 'anulado'`.** Sin borrador, emitido, revertido ni
    papelera. **La puerta de `'facturado'` no aplica:** el comprobante es la
    factura: la rama `'comprobanteExterno'` de `validarDocumentoImputable`
    (B5a) exige `'vigente'`, no `'facturado'`.
  - **Guardas sobre importes aplicados** (escritas en B4a, antes que el riesgo;
    desde B5b se disparan de verdad): no se anula con `totalPagado` o
    `totalAjustado` distintos de cero (`rechazoAnulacion`), y con importes
    aplicados no se cambian **los `valores`** (desfasaría el saldo), **la
    entidad** (el pago quedaría imputado a la cuenta de otro) **ni el `sentido`**
    (lo dejaría del lado contrario). El resto sí, incluidas la razón social y el
    CUIT del comprobante. Sin importes aplicados, cambiar los valores rehace los
    valores financieros desde el total nuevo.
  - `ComprobanteExternoFactoryService`: construye y valida, sin base ni
    servicios. Recibe entidad, categoría y vehículo ya resueltos. La unicidad no
    es suya (necesita la base).
  - `ComprobanteExternoService`: patrón puente contra `ProveedorExternoService`,
    `CategoriaComprobanteService` y `ChoferService` (vehículos). `crear` (ALTA,
    `commitBatch`), `editar` (EDITAR, transacción: relee y decide sobre el
    documento releído; escritura parcial, sin `estado`, `anulacion` ni `usuario`)
    y `anular` (ANULAR, transacción, motivo obligatorio, tipo `Anulacion`
    compartido). Todo rechazo pasa por `registrarError`.
    - **Unicidad por consulta, no por memoria:** `getByField('entidad.id')` y
      filtro en memoria, porque el estado sólo tiene el rango cargado. Va
      **fuera** de la transacción (el SDK web no consulta adentro de una): dos
      altas simultáneas del mismo número en dos pestañas no se frenan entre sí.
    - **Lectura por rango de períodos:** `cargarPeriodos(desde, hasta)` sobre
      `periodo` ('YYYY-MM'). Rango sobre un solo campo: índice simple automático,
      **sin índice compuesto**. Patrón de `OperacionService.cargarOperaciones`:
      cada carga reemplaza el estado y corta la anterior (`cancelarRango$`); si
      cambió el uid, vacía antes de volver a consultar (bloque 2c). Dentro de la
      red de sesión inválida (`vigilar()`). **No lo arranca `HomeComponent`:** lo
      arranca la pestaña Comprobantes externos. No tiene `init()`: la carga es
      `cargarPeriodos`.
  - **Pantalla (B4b):** pestaña **"Comprobantes externos"** del shell de Finanzas
    (ruta `finanzas/comprobantes-externos`, hereda el `canMatch` de `finanzas`). No
    "Comprobantes" a secas: los de Liquidación y Facturación son otra cosa.
    No paga: el pago se registra desde la cuenta del proveedor (B5b). Tiene dos
    vistas, Listado e Informe (B7, abajo).
    - `FinanzasComprobantesExternosComponent` arranca `cargarPeriodos` y los
      `init()` de proveedores externos y categorías. Consulta por **rango de
      período** (dos `input type="month"`; inicial: dos meses atrás al mes
      actual, `rangoInicialPeriodos`); categoría, proveedor y "Ver anulados"
      (apagado) se filtran en memoria (`filtrarComprobantes`). Filtros
      recordados en `FinanzasConsultaService.filtrosComprobantesExternos`.
      TablaListado: fecha, período, comprobante (tipo + `numeroLegible`: letra,
      punto de venta y número), proveedor, categoría, total (moneda) y estado
      (el **financiero**: pendiente, parcial, pagado; "Anulado" para los
      anulados). Acciones: Ver, Editar
      (`finanzas.editar`) y Anular (`finanzas.anular`, motivo obligatorio en un
      Swal, como en el resto del módulo), las dos sólo en vigentes. "Nuevo
      comprobante" con `finanzas.agregar`; "Categorías" es el **segundo acceso
      al mismo** `GestionCategoriasComprobanteComponent` de B3, oculto sin
      `finanzas.editar`.
    - `ComprobanteExternoAltaComponent` (alta, edición y vista): Reactive Forms,
      el bloque fiscal en un `FormArray` de líneas (precedente: `tarifa-form`;
      el molde de Finanzas, `RegistrarMovimientoComponent`, es template-driven
      sobre un array plano). **Las reglas de B4a se ven en el formulario, no al
      guardar:** según el tipo, la letra se pide, es opcional o se esconde, y
      punto de venta y número pasan a obligatorios en dígitos o a opcionales
      (`reglasIdentificacion`; punto de venta sin número, error del grupo).
      Según el impuesto, la alícuota sale del **select con las seis del juego
      legal** (IVA), es opcional (percepciones, sellos, tasas, otro) o no va
      (ITC, CO2: monto fijo) (`modoAlicuota`); el detalle (jurisdicción) sólo
      donde corresponde (`llevaDetalle`).
    - **El total lo tipea el usuario y la app NO lo calcula.** Es la razón de ser
      del invariante: si se calculara, una línea mal tipeada daría en silencio un
      total que no coincide con el papel. `valoresDelFormulario` toma el total
      tipeado; `cuadreTotales` muestra en vivo la suma y **cuánto falta o
      cuánto sobra** (misma tolerancia que `rechazoTotales`), para que el
      usuario encuentre el renglón equivocado. Guardar con diferencia se
      rechaza antes de llamar al servicio; el factory vuelve a validar.
    - **Aviso de alícuota de IVA (no bloquea).** El invariante suma importes, así
      que una alícuota mal elegida pasa con totales correctos y deja mal el
      desglose que usa el contador (Pan American no imprime la alícuota: se
      deduce). `avisoAlicuotaIva`: sólo con **exactamente una** línea de IVA y
      neto > 0; compara el **cociente** importe / neto contra el juego legal con
      `importesIguales`, y avisa si calza una alícuota distinta de la elegida. Si
      no calza ninguna (parte exenta, base distinta del neto), no dice nada. Se
      compara el cociente y no el importe porque los proveedores calculan el IVA
      renglón por renglón: el de YPF (4.752,05) queda a 0,0085 de neto × 21 %,
      fuera de la tolerancia de un importe. Con varias líneas de IVA la base de
      cada una no es el neto: no se deduce nada.
    - Defaults: al elegir el proveedor se precargan razón social y CUIT
      (**editables, "como figuran en este comprobante"**, PE-11), su categoría si
      está activa y la naturaleza por su periodicidad (mensual → abono,
      `defaultsDeEntidad`). El período se **propone** con el mes de la fecha y la
      sigue mientras el usuario no lo cambie (`periodoPropuesto`); el
      vencimiento es opcional. Sentido: egreso, salvo la **nota de crédito**, que
      propone el **opuesto al habitual** (PE-14, `sentidoPropuesto`): cargada como
      egreso duplicaría la deuda en vez de netearla, en silencio. Salir de nota de
      crédito a otro tipo vuelve a egreso, para que ir y volver no deje una
      factura como ingreso; la nota de débito no cambia nada. Sigue editable, y
      con importes aplicados no se toca (está bloqueado). El select dice qué
      significa en plata ("Egreso — le debemos" / "Ingreso — nos debe"). Al
      abrir una edición no se aplica ningún default.
    - En edición, con pagos o ajustes aplicados, importes, proveedor y sentido
      se deshabilitan con el motivo (`controlesBloqueados`): la guarda de B4a se
      ve antes de guardar. Los selects muestran la entidad, la categoría y el
      vehículo propios con su **snapshot** (lo que se conserva si no se
      cambian), también si hoy están inactivos o dados de baja.
    - La lógica de armado es pura, en `shared/utils/comprobante-externo-form.util.ts`;
      el componente sólo la aplica. Su spec lo instancia sin TestBed ni template,
      e incluye las tres facturas reales tipeadas en el formulario y pasadas por
      el factory real.
    - **Informe por categoría y período (B7; spec §1.1, §5.2, §9.1, §9.4,
      PE-10, PE-15).** Es lo que reemplaza el dashboard del Excel del usuario.
      - **Dónde:** segunda vista de la misma pestaña (botones "Listado" /
        "Informe por categoría"), no una pestaña del shell: Finanzas ya tiene
        seis y §9.5 (¿vista propia en Cuentas?) sigue abierta. El shell no se
        toca; la vista vive en `FinanzasConsultaService.vistaComprobantesExternos`.
      - **Rango propio** (`filtrosInformeComprobantes`, recordado en la sesión):
        por defecto los **últimos 12 meses**, el actual incluido
        (`rangoInicialInforme`, el de Reportes), con tope de
        `MAX_MESES_INFORME` (24). `ComprobanteExternoService` tiene un solo
        rango cargado, así que **al cambiar de vista se consulta el rango de la
        vista activa** (`cargarPeriodos`, mismo listener, sin índice nuevo).
      - **En memoria** (§9.1): `armarInforme`
        (`shared/utils/informe-comprobantes-externos.util.ts`, puro, con su
        spec). El agregado con `fusionar` + `increment` al estilo
        `resumenesOp` queda como salida si el volumen lo justifica; hoy no.
      - **Qué muestra:** una tabla de categorías por mes
        (`TablaInformeComprobantesComponent`, sólo presenta), con totales por
        fila, por columna y general. Reglas:
        - el eje temporal es el **`periodo`** (mes del servicio), no la fecha
          de la factura ni la del pago;
        - es **lo devengado, no la caja**: entran todos los **vigentes** del
          rango, pagados o no, y los anulados no; la pantalla lo dice;
        - cada celda tiene **total y neto**, dos hechos y ningún "costo real":
          qué impuestos son recuperables lo define el contador (§9.4);
        - **egresos e ingresos en tablas separadas**, nunca sumados con signo:
          una nota de crédito o un reintegro no se resta del gasto de su
          categoría;
        - todos los meses del rango son columnas, también un mes en cero;
        - las filas son las categorías con comprobantes, por `idCategoria`, con
          el nombre (snapshot) más reciente del rango.
      - **Cortes** (filtros en memoria, `comprobantesDelInforme`): respaldo
        fiscal (con, sin o los dos), naturaleza (abono, eventual o las dos),
        proveedor y vehículo. **Sin respaldo fiscal = `'sinComprobante'`**
        (`TIPOS_SIN_RESPALDO_FISCAL`, §5.2): factura, notas, recibo, boleta y
        otro son del conjunto del contador. Es el único lugar a tocar si el
        criterio cambia. Las opciones de vehículo salen de los comprobantes
        cargados y se acumulan entre rangos.
      - **Exportación (B8):** Excel y PDF con formas distintas a propósito
        (ver "Excel/PDF"). **Fuera:** el mapa de impuestos recuperables (§9.4).
  - Reglas: `moduloDe()` → 'finanzas'. Verificación:
    `functions/test-comprobantes-externos-rules.mjs`. En
    `COLECCIONES_REGISTRO_LOG`. **En `LimpiezaDemoService` desde B8:** lo
    arrastra `movimientosFin` (sus acumulados de pago apuntan a movimientos);
    su catálogo y su entidad se conservan.
  - Migración a Vantruck: skill `migracion-vantruck`, "Checklist — migración a
    Vantruck: frente comprobantes y pagos a proveedores externos".

### Gestos (`MovimientoFinService`; cada uno en `commitEnTransaccion` con su log)
| Gesto | Qué hace | Log |
|---|---|---|
| `registrar` | Cobro (cliente) o pago (chofer/proveedor); a un proveedor externo, cualquiera de los dos (B5b): numerador + documentos imputados (InformeLiq **facturados**: `totalCobrado`; comprobantes externos vigentes: `totalPagado`) + movimiento; anticipo/préstamo sin imputar | COBRAR / PAGAR |
| `anular(id, motivo)` | Devuelve lo imputado a cada informe (`totalCobrado` / `totalAjustado`) y a cada comprobante externo (`totalPagado` / `totalAjustado`, B5a) y quita espejos; bloqueado si el movimiento ya está anulado o tiene espejos (`validarAnulable`, ver abajo) | ANULAR |
| `imputarSaldo` | Aplica `sinImputar` a documentos abiertos de la entidad: informes facturados o comprobantes externos (origen 'saldo'). Es el camino de un anticipo o préstamo hacia la liquidación. Fecha la imputación con el día de hoy (`new Date()`), sin parámetro de fecha a propósito | IMPUTAR |
| `registrarAjuste` | AJ sobre documentos abiertos: incobrable (sólo del lado que cobra y sobre un documento ingreso, saldo completo → 'incobrable'), bonificación, redondeo (≤ $ 1.000, acción rápida "Cerrar diferencia"), otro (con observación) | AJUSTAR |
| `cerrarSaldo` / `registrarDevolucion` | Saldo sin imputar que no se va a aplicar: AJ (incobrable / redondeo / otro) o devolución en sentido inverso (OPG a un cliente, RC de un chofer/proveedor) | AJUSTAR / PAGAR / COBRAR |
| Recibo / Orden de pago | PDF (`ReciboPdfService`, jsPDF): datos de la empresa, monto en letras, medios, aplicado a, saldo a cuenta, firma, marca ANULADO | REIMPRIMIR |

Contrato con Facturación: 'facturado' es la puerta de cobros, pagos y ajustes **sobre un
InformeLiq** (`validarDocumentoImputable`, dentro de la transacción) y también de su anulación
(`anular` exige 'facturado'); revertir y desvincular exigen `totalCobrado === 0` y
`totalAjustado === 0`. Sobre un comprobante externo la puerta es `'vigente'` (B5a).
`totalAjustado` es un acumulado vivo (suma de los ajustes vigentes imputados). Estados,
transiciones y el invariante "un emitido no puede tener ajustes": skill `modulo-facturacion`,
"Máquina de estados del InformeLiq".

**`validarAnulable` tiene dos ramas:** el estado (un movimiento anulado no se vuelve a anular)
y F7b (si su saldo se cerró o se devolvió con otro movimiento, primero se anula ese). Tenía una
tercera, que rechazaba anular un movimiento compensado en una liquidación, y se retiró con la
compensación. **Por qué se pudo retirar:** `reversionesDe` agrupa las imputaciones por
documento (`mismoDocumento`, tipo + id) y devuelve un solo importe, **sin distinguir el
origen**; el acumulado al que se resta sale del tipo del movimiento. Los demás orígenes
quedan discriminados por el tipo de documento ('cierre' y 'devolucion' apuntan a un
`movimientoFin` y salen por su rama de `repartirReversiones`), así que la compensación era el
único caso en que una imputación de un cobro o un pago sobre un `informeLiq` alimentaba un
acumulado distinto de `totalCobrado`. Sin ella, `reversionesDe` es correcta por construcción.
**No hay que agregarle discriminación por origen:** no hace falta, y si algún día un origen
nuevo sobre `informeLiq` alimentara otro acumulado, lo que corresponde es volver a mirar este
razonamiento, no parchear la agrupación de antemano. Lo fija un test de `anular` de punta a
punta en `movimiento-fin.service.spec.ts` (anular un anticipo imputado con origen 'saldo' resta
de `totalCobrado`).

### Consultas y pantallas (`raiz/finanzas-nueva/`, ruta `finanzas`, dev/admin/demo; lazy, fuera de RaizModule)
- `FinanzasConsultaService`: informes abiertos, comprobantes externos abiertos
  (B6) y movimientos con saldo en vivo, movimientos por rango de `fecha`,
  cuenta de una entidad, facturados
  por `factura.fecha`; filtros de cada pestaña recordados en
  la sesión. Índice compuesto `informesLiq (estado, estadoFinanciero)`.
- Utils puros en `shared/utils/`: `finanzas.util` (redondeo con tolerancia,
  `estadoFinancieroDe`, FIFO, tramos; los días van con `diasEntre` /
  `diasEntreONulo` de `fecha.util`), `movimiento-fin.util`
  (validar/armar movimientos, ajustes, cierres, devoluciones, totales),
  `cuentas-finanzas.util` (`armarCuentas`: facturado, +60, sin facturar, a
  favor, tramos, días promedio ponderados por saldo, estado; el lado de la
  cuenta y los umbrales por documento, B6),
  `cuenta-entidad.util` (comprobantes, comprobantes externos, Mayor, historia),
  `resumen-finanzas.util`, `exportacion-finanzas.util`,
  `recibo-movimiento.util`, `numero-letras.util`, `datos-empresa.util`,
  `comprobante-externo.util` (invariante, unicidad, guardas) y
  `comprobante-externo-form.util` (la pantalla de comprobantes externos).
- Pestañas: **Resumen** (inicial: posición a cobrar / a pagar, flujo del mes
  con selector, evolución de 6 meses, top 5 vencidos, alertas) · **Cuentas**
  (A cobrar / A pagar) · **Antigüedad** (tramos 0–30 / 31–60 / 61–90 / +90
  desde la fecha de la factura, días promedio ponderados, estado por lado:
  cobrar 60/90, pagar 15/30, con piso "Atención" si alguna factura es
  crítica) · **Movimientos** (rango + filtros; tarjetas Cobros · Pagos ·
  Devoluciones · Sin imputar · Anulados) · **Proveedores externos** y
  **Comprobantes externos** (ver arriba, en "Modelo").
- **Alerta "Anticipos sin imputar (+60 días)"** (`armarAlertas`,
  `resumen-finanzas.util`): pagos vigentes con concepto distinto de 'normal' y
  `sinImputar > 0` con más de `DIAS_ALERTA_ANTICIPO` días. **El umbral quedó
  en 60 a propósito** aunque la latencia natural del anticipo creció (ahora
  espera liquidación → factura → pago, no sólo la emisión): es esperable que
  la alerta dispare más seguido, y moverlo sin datos sería adivinar. Se revisa
  con datos (CF-11 de la spec del frente compensaciones).
- Cuenta de la entidad: `finanzas/cuenta/:tipo/:id` (`?origen=` para
  volver a la pestaña de origen): tarjetas, comprobantes (total, cobrado,
  ajustado, saldo: sin columna "Compensado"), movimientos,
  Mayor (liquidación al DEBE con su fecha de emisión; cobros/pagos al HABER;
  cierres y devoluciones al DEBE; saldo final = saldo de la cuenta; desde B6,
  orientado al lado de la cuenta; todas sus líneas mueven el saldo: no hay
  líneas informativas) e historia de un comprobante. **Desde B7b del frente
  tipos de factura (TF-23)** una liquidación cuya factura trae impuestos va
  en dos renglones (`partesDelTotalLiq`): la base (`valores.total`) a la fecha
  de emisión y la suma de los impuestos a la fecha de la factura. Así el
  renglón de emisión no se mueve al vincular ni al desvincular. La historia
  hace lo mismo: el renglón de la factura deja de ser informativo cuando trae
  impuestos. Sin impuestos (Factura C, sin comprobante, factura sin `fiscal`)
  todo sigue en la emisión. Dentro del mismo día el Mayor ordena los
  documentos (0), los impuestos de una factura (1) y los movimientos (2)
  (`orden` de `armarMayor`), cubierto por la foto y por
  `cuenta-entidad.util.spec.ts`. Para un proveedor externo, ver
  "Cuentas con comprobantes externos".
  El nombre de la entidad es un enlace a la cuenta en 5 pestañas (Resumen,
  Cuentas, Antigüedad, Movimientos y Proveedores externos) y en el detalle del
  movimiento (`enlaceCuenta`, `ColumnaListado.enlace`). En Proveedores externos
  son dos columnas, nombre comercial y razón social, con el mismo destino y el
  origen `'proveedores-externos'` para volver.
- Modales: registrar movimiento, detalle, imputar saldo, registrar ajuste,
  cerrar / devolver saldo, historia. Importes con `appMonto` +
  `inputmode="decimal"`; tablas de entidades por razón social A→Z,
  historiales por fecha descendente.
- Permisos: `finanzas.ver` / `agregar` / `editar` / `anular` /
  `reimprimir`.

### Excel/PDF
`exportacion-finanzas.util` arma `LibroTabular` (Cuentas, Antigüedad,
Movimientos, la cuenta de la entidad con 4 hojas y, desde B8, los listados de
Proveedores externos y de Comprobantes externos, y el informe por categoría)
para `generarLibro`
(`FinanzasExportService`, sin log); exporta lo que se ve (filtros, orden,
rango). El PDF va apaisado si las columnas superan el ancho vertical; los
totales del pie se alinean como su columna (jspdf-autotable no aplica
`columnStyles` al foot). Solo caracteres WinAnsi.
Hoja Comprobantes de la cuenta: los no vigentes (revertidos; la regla es
`informeLiqAportaATotales`) se listan pero no suman; si hay alguno, la fila
dice "Total vigentes" y una nota nombra los estados que no suman (mismo
criterio que "Total vigentes" de Movimientos con los anulados).
Listado de Comprobantes externos (`armarLibroComprobantesExternos`): mismo
criterio que la hoja Comprobantes de la cuenta de un proveedor externo (los
anulados se listan y no suman; un comprobante ingreso resta, con su nota); los
filtros aplicados van en el subtítulo. Proveedores externos
(`armarLibroProveedoresExternos`): sin fila de total.
**Informe por categoría: el Excel y el PDF NO tienen la misma forma, a
propósito** (decisión de B8; no "arreglarlo"):
- **Excel** (`armarLibroInformeComprobantesExcel`): la pantalla tal cual, dos
  cifras por celda. Cada mes es un grupo de dos columnas (Total, Neto) con
  `GrupoColumnasDoc`; una tabla por sentido.
- **PDF** (`armarLibroInformeComprobantesPdf`): dos hojas, **TOTAL** y **NETO**,
  cada una en página nueva y con título propio bien visible (un total y un neto
  se parecen demasiado para distinguirlos por contexto). Cada una con todos los
  meses, una cifra por celda, sus tablas de egresos e ingresos y los totales
  por fila, por columna y general.
- **Por qué:** con dos cifras por celda y 12 meses son 27 columnas, unos 9,5 mm
  cada una en A4 apaisada, y un importe de seis cifras necesita 14 mm aun en
  fuente 6 (medido con jsPDF): cada importe se partía en dos líneas, y eso en
  una tabla de plata se lee como un error. Se parte por **medida** y no por
  meses porque el informe existe para comparar meses: cada tabla conserva los
  doce (14 columnas, entran). Partir por semestres cortaba justo ese eje.

### Generadores de demo (`/migracion`, solo demo + rol dev)
- **Generador de circuito** (`GeneradorCircuitoService`): sobre los
  InformeOp activos de un rango, liquida con `InformeLiqService` y factura con
  los gestos reales.
  **Desde B8 del frente tipos de factura (TF-17)** factura como lo haría un
  usuario, con la lógica pura en `shared/utils/factura-de-prueba.util.ts` (con
  spec):
  - la **letra** sale de `tipoEsperado`: del perfil elegido, si no de la
    `condFiscal` de la entidad, si no Factura A (`TIPO_SIN_EXPECTATIVA`), nunca
    de `liq.tipo`;
  - el **importe** sigue el tratamiento del tipo: con IVA discriminado, la
    declaración lleva una línea de IVA al 21 % (`ALICUOTA_IVA_DE_PRUEBA`, del
    catálogo `ALICUOTAS_IVA`) y el importe es `totalFacturado`, así que las A
    quedan con `importeOk: true` **porque el invariante cierra**, no porque el
    importe sea la base;
  - **perfiles de prueba** (`perfilesDePrueba`): a la primera entidad de cada
    tipo sin perfiles le agrega perfiles con `agregarPerfilFacturacion` antes de
    facturar —un cliente con dos razones sociales, un chofer con un segundo
    perfil monotributista, un proveedor con uno—, con CUIT válidos por módulo 11
    (`cuitSintetico`). Las demás entidades facturan sin perfil;
  - **los tres orígenes**: ~15 % sin comprobante (`facturarSinComprobante`,
    fecha = emisión), ~15 % carga manual (`vincularFacturaManual`; cae a QR si
    algún CUIT no pasa el módulo 11) y el resto por QR (`vincularFactura`, PDF +
    QR AFIP sintético). El panel muestra el reparto por origen, los perfiles a
    agregar y el origen y perfil de cada liquidación.
  **Liquida y factura por el total**: no toca los anticipos ni los movimientos
  (no paga; el que paga es el generador de cobros). Fechas
  realistas (G4): emisión = fin del período + 1–15 días
  (`DatosLiquidacion.fechaEmision`, validada: fin del período ≤ fecha ≤ hoy;
  la UI no la manda), factura = emisión + 0–10 días; lo que caería después
  de hoy no se liquida / no se factura; ejecución cronológica (borradores al
  final); CUIT de la empresa desde Datos de la empresa.
- **Generador de cobros y pagos** (`GeneradorCobrosService`), dos modos:
  Anticipos (ANTES del circuito: por chofer/proveedor y mes, día 5–25,
  10–25 % del total del mes; quedan sin imputar) y Cobros y pagos (DESPUÉS:
  clientes a 30–60 días con atrasados, morosos, parciales, retención IIBB y
  saldo a favor; choferes/proveedores a 2–10 días de su factura).
  **Antes de cobrar o pagar una factura, el modo Cobros y pagos imputa los
  anticipos de esa entidad** con `imputarSaldo`, del más viejo al más nuevo
  (fecha, después número), por el menor entre lo disponible y el saldo, y
  cobra o paga el resto (si no queda resto, no registra movimiento). Tres
  reglas:
  - sólo anticipos con **fecha ≤ la del cobro o pago** planeado (uno
    posterior sería plata que todavía no existía);
  - sólo **concepto 'anticipo' o 'prestamo'** (el saldo a favor 'normal' de
    un cliente no se toca);
  - sólo sobre una **factura que se salda en esa corrida** (una morosa,
    pendiente o con fecha futura no imputa).

  El plan lleva las imputaciones aparte (`PlanCobros.imputaciones`) y
  `ejecutar` las aplica **antes** que los movimientos, que están planeados
  por el saldo que ellas dejan. El panel muestra cuántas imputaciones y por
  cuánto (`imputacionesAnticipo`, `totalImputadoAnticipos`; `imputados` en el
  resultado y en el lote). La imputación queda fechada hoy: ver la deuda de
  la skill `herramientas-demo`. Ningún test recorre el generador.
- Regenerar demo: Limpieza → Operaciones → Cobros (Anticipos) → Circuito →
  Cobros (Cobros y pagos). No son idempotentes. Lotes en
  `generacionesPrueba`.

### Retiro del módulo viejo (F9)
Borrados: `raiz/finanzas` (era import EAGER de `RaizModule`: el bundle
inicial bajó de 8,79 a 8,60 MB), `servicios/finanzas`,
`servicios/cuenta-corriente`, sus interfaces, `PdfService.generarMovimientoPdf`,
`StorageService.resumenFinanzas$`, las llamadas de `LiquidacionService`
(camino viejo) a `FinanzasResumenService` (ya no escribe
`resumenFinanzas`), y los componentes viejos de Facturación que lo usaban
(`facturacion-listado` / `-historico`, `informes-tabla`,
`modal-vincular-factura`, `reglas/informe-liq.rules.ts`,
`estado-informeliq`). La ruta pasó de `finanzasNueva` a `finanzas`
(carpetas y clases `finanzas-nueva` / `FinanzasNueva*` sin cambio). Se
conservan los mapeos de `movimientos` y `resumenFinanzas` en
`firestore.rules` (ver "Deuda — Finanzas"). En Vantruck existe sólo
`resumenFinanzas` (117 documentos); `movimientos` no existe (inventario del
2026-12-21 sobre la copia de `pf-logistics`).

## Deuda abierta — Finanzas (`movimientosFin`, camino `InformeLiqNuevo`)
- Migración a Vantruck, checklist de Finanzas (después del backup
  completo):
  1. Deploy en `pf-logistics` de las reglas de `movimientosFin` ('finanzas')
     y `configuracion` (módulo 'configuracion') y del índice
     `informesLiq (estado, estadoFinanciero)`, junto con el código nuevo.
  2. Cargar Ajustes → Datos de la empresa (lo usan el Recibo / Orden de
     pago).
  3. Liquidaciones históricas: conservar su `fechaEmision` real
     (`DatosLiquidacion.fechaEmision` ya lo permite); si no, el Mayor
     muestra los cobros antes que sus liquidaciones.
  4. Apertura (§9.4 del diseño): fecha de corte, AJ con motivo 'apertura'
     para lo resuelto antes del corte, saldos reales de lo impago.
     **Los AJ de 'apertura' tienen que imputarse sobre informes en
     'facturado', o nacen atrapados** (ver "El ajuste atrapado" abajo);
     ese motivo no se elige en la UI, así que la herramienta que los cree
     tiene que pasar por `registrarAjuste` o reproducir su guarda;
     documento `saldoInicial` para deudas anteriores a la app (hoy
     `TipoDocumentoImputable` es 'informeLiq' | 'movimientoFin' |
     'comprobanteExterno': agregarlo y darle rama en `DocumentoConDeuda` y en
     `repartirReversiones`, que no compilan sin ella);
     importador desde Excel en `/migracion`. Conciliar saldos por entidad
     con la empresa.
  5. Ajustes "Adelanto / Anticipo / Préstamo" ya cargados como `descuentos`
     en liquidaciones de Vantruck (F32): esas liquidaciones **ya tienen el
     anticipo neteado dentro de su total**. Si la apertura carga esos
     anticipos otra vez como movimientos con `sinImputar`, se descuentan dos
     veces. Qué hacer con ellos se decide al diseñar la apertura: skill
     `migracion-vantruck`, "Restricción — los anticipos ya neteados en las
     liquidaciones históricas".
  6. Los proveedores y comprobantes externos tienen su propio checklist en
     la skill `migracion-vantruck` (frente comprobantes y pagos a proveedores
     externos): nacen vacíos y se cargan a mano, sin apertura con ajustes.
  7. Después: borrar `resumenFinanzas` (`movimientos` no existe en
     producción: sólo se quita su mapeo), los mapeos de las dos en
     `firestore.rules` y sus entradas en `LimpiezaDemoService`;
     `NumeradorService.leerProximoNumeroMovimiento` (módulo viejo, sin uso;
     el contador `numeradores/RC` es el mismo documento que usan los RC
     nuevos).
- Frentes aparte (fuera de este): cartera de cheques con ciclo de vida
  (hoy el cheque es un medio con datos); pago de liquidaciones de
  vendedores como movimiento (V-a); plazo de pago por entidad (hoy la
  antigüedad cuenta desde la factura); antigüedad "a una fecha pasada"
  (hoy al día de hoy).
- **El ajuste atrapado.** Un ajuste imputado sólo se puede quitar anulando
  el movimiento (`anular`; no hay desimputación parcial ni edición), y sólo
  mientras el informe siga en 'facturado' (`anular` lo exige dentro de la
  transacción). Un ajuste vigente sobre un informe en cualquier otro estado
  no se puede quitar por ningún camino existente. Hoy la app no puede
  producirlo (invariante en la skill `modulo-facturacion`, "Máquina de
  estados del InformeLiq"; `revertirEmitido` tiene además una guarda
  defensiva); el riesgo está en datos escritos por fuera de
  `registrarAjuste` — en particular los AJ de 'apertura' de la migración
  (checklist, punto 4). Auditoría:
  `docs/auditorias/reversion-informe-liq-emitido-y-ajustes.md`.
- ~~**El orden intradía del Mayor no tiene red.**~~ RESUELTO en B7b del
  frente tipos de factura: `CLIENTE_IVA` tiene un cobro el día de la emisión
  de L10 (M12) y otro el día de la factura de L9 (M11). Los cubren la foto y
  los casos a mano de `cuenta-entidad.util.spec.ts`. El orden dentro del
  día: documentos (0), impuestos de una factura (1), movimientos (2).
- Las cuentas se calculan en memoria desde los informes abiertos, los
  comprobantes externos con saldo y los movimientos con saldo (sin agregado): si el volumen abierto crece mucho,
  evaluar un agregado por entidad con 'fusionar' + increment.
- El Recibo / Orden de pago es un comprobante interno, no fiscal.
- Generadores de demo no idempotentes: para rehacer, Limpieza y regenerar
  en el orden de "Frente Finanzas → Generadores de demo".
