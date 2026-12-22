---
name: modulo-facturacion
description: Facturación de ApLog sobre InformeLiqNuevo (colección informesLiq) — estados emitido/facturado/revertido, vincular y desvincular facturas por QR, cargadas a mano o sin comprobante (FacturaLiq, declaración de tipo, perfil y bloque fiscal, FacturaQrService, facturasVinculadas), los orquestadores de InformeLiqService, la máquina de estados del InformeLiq (de borrador a revertido, con el contrato con Finanzas) y la UI de raiz/nueva-facturacion. Leer antes de trabajar sobre facturación, facturas, emitidos, facturados, revertidos o la vinculación de comprobantes.
---

## Frente Facturación — InformeLiqNuevo (Septiembre 2026)

Facturación sobre el camino nuevo. Mismo criterio que Liquidación: PARALELO
al viejo (Supabase no se tocó; los componentes viejos
`FacturacionListado`/`FacturacionHistorico`, `InformesTabla` y
`ModalVincularFactura`, con sus rutas comentadas, se borraron en el Frente
Finanzas, F9). Todo se hizo y probó en demo. Diseño y decisiones D1–D19: doc de
proyecto `claude/diseno-facturacion-nueva.md`; instrucciones por bloque:
`claude/instruccion-f0…f5-facturacion.md`.

Frente tipos de factura y validación (Diciembre 2026; spec y registro:
`docs/disenos/tipos-de-factura-y-validacion.md`, TF-1…TF-23, §11): la factura pasó a ser una
unión con tres orígenes, el usuario declara tipo, perfil y bloque fiscal al vincular,
`importeOk` es el invariante fiscal y `valoresFinancieros.total` es el total facturado. Lo
que cambió está integrado en "Modelo", "Orquestadores" y la máquina de estados, abajo; el
lado de Finanzas (el Mayor fecha el IVA en la factura, TF-23) en la skill `modulo-finanzas`.

### Estados y gestos
> **Estado de la operación:** qué hace cada gesto sobre `op.estado` (y sobre la baja y la
> restauración) está en la skill `modulo-operaciones`, sección "Máquina de estados de la
> operación". Esa es la fuente; esta skill no la copia.
>
> **Estado del InformeLiq:** transiciones, guardas y contrato con Finanzas en la sección
> "Máquina de estados del InformeLiq" de esta skill (más abajo).

- `'revertido'` es el ÚNICO gesto de salida de un emitido. Guarda
  `reversion: {motivo, usuario, fecha}` y conserva número interno (no se
  reutiliza), valores y composición. Sus InformeOp vuelven a 'activo' con
  `idInfLiq = null` (re-liquidables); la Operación pasa a
  `liquidacion.<lado> = false` y, si el ciclo era 'liquidada', vuelve a
  'cerrada'.
- `'anulado'` + `anulacion`: RESERVADOS, sin escritor. Ningún escenario
  relevado lo necesita: el no pago es un evento de Finanzas (incobrable), no
  un error de liquidación; operación errónea → revertir + baja de operación
  cerrada; bonificación → ajuste o valor 0; nota de crédito → desvincular y
  revertir/editar. Agregarlo después no requiere migrar datos.
- Migración de Vantruck: el 'anulado' viejo (`anularLiquidacion`) equivale al
  'revertido' nuevo.
- Reglas: un facturado no se edita ni se revierte (primero se desvincula).
  Revertir y desvincular exigen `valoresFinancieros.totalCobrado === 0` y
  `totalAjustado === 0` (contrato con Finanzas: 'facturado' es la puerta de
  cobros, pagos y ajustes; en revertir la de `totalAjustado` es defensiva, ver
  la máquina de estados). Un emitido es editable (detalle: `editable` =
  borrador|emitido y permiso `<modulo>.editar`).

### Modelo (`interfaces/informe-liq-nuevo.ts`)
- `periodoClave: 'YYYY-MM'` (`InformeLiqFactoryService.clavePeriodo`),
  persistido al crear y nunca editado. Índice `informesLiq (estado ASC,
  periodoClave DESC)`: históricos por rango de períodos, aunque crucen años
  (con `periodo.anio`/`mes` separados no se puede). Demo: backfill manual.
- **`factura: FacturaLiq | null`, unión discriminada por `origen`** (frente tipos de factura,
  TF-8; antes `FacturaElectronicaLiq`, con un solo origen). Tres miembros:
  - `'qr'` y `'manual'` (`FacturaConComprobante`): la identidad fiscal normalizada,
    `cuitEmisor`/`cuitReceptor` (11 dígitos, sin guiones), `puntoVenta`/`tipoComprobante`/
    `numero`, `cae` y `qrData` (`''` en `'manual'`). La manual tiene la misma clave de
    unicidad que daría su QR: no se puede vincular dos veces cambiando de método.
  - `'sinComprobante'` (`FacturaSinComprobante`): sin identidad fiscal, sin PDF y sin
    índice. `importe` es la base, `impuestos` vacío, los tres ejes de validación en
    verdadero (no hay nada contra qué contrastar), y **`fecha` = `fechaEmision`** del
    informe (TF-11): denormalizada y no ausente, porque
    `FinanzasConsultaService.observarFacturadosPorFechaFactura` consulta por rango sobre
    `'factura.fecha'` y un documento sin ese campo quedaría afuera en silencio.

  Comunes a los tres (`FacturaLiqBase`): `fecha`, `importe` (total del comprobante),
  **`fiscal: BloqueFiscalFactura {base, impuestos: LineaImpuesto[]}`** (el bloque fiscal
  declarado, con el catálogo compartido de `interfaces/valores-fiscales.ts`),
  **`perfil: RefPerfilFacturacion | null`** (el perfil de facturación congelado; null si la
  entidad no tiene perfiles), `validacion {importeOk, cuitOk, tipoOk}`, `vinculadaPor`,
  `fechaVinculacion`. Las facturas anteriores a TF-8 no traen `fiscal`, `perfil` ni
  `tipoOk`, y una sin `origen` se lee como QR: los lectores no lo tratan como
  discrepancia. Las vinculadas antes de CF-3 pueden traer un `base` suelto que nadie lee.
- **`DeclaracionFactura {tipoComprobante, perfil, impuestos}`**: lo que el usuario declara al
  vincular. Parámetro **obligatorio** de `validarFacturaContraInforme`, `facturaDesdeQr` y
  los métodos de vincular: opcional sería renunciar en silencio a la protección (la lección
  de la `base` de `cerrarOperacion`). `declaracionNeutra(qr)` arma la que no declara nada.
- **`valoresFinancieros.total` es el total facturado** (TF-6): `totalFacturado(fiscal)` =
  base + Σ impuestos, a centavos. `valores.total` sigue siendo la base imponible y
  `errorTotalLiq` sigue operando sobre ella. Lo escriben los tres gestos de vincular con
  `recalcularValoresFinancieros` (no pisa lo imputado) y lo devuelve a la base
  `desvincularFactura`. **No administran `estadoFinanciero`**, a propósito (TF-6): quien lo
  deriva cuando una edición mueve el total de un emitido es la edición misma (ver "Contrato
  con Finanzas", abajo).
- **Perfiles de facturación** (`PerfilFacturacion {cuit, razonSocial, condicionIva}`,
  `perfilesFacturacion` en Cliente, Chofer y Proveedor; reglas en
  `validarPerfilesFacturacion`): una entidad puede facturar con más de una razón social. El
  modal de vincular puede agregar uno con `agregarPerfilFacturacion` del servicio de la
  entidad (transaccional, escritura parcial). Ver la deuda "El alta de una entidad pisa un
  perfil agregado desde Facturación" en CLAUDE.md.
- **El InformeLiq es pre-fiscal, con un solo importe** (`valores.total`), que
  es la base imponible: los InformeLiq son todos sin IVA, y el IVA se resuelve
  del lado de la factura, donde está la razón social. Es lo que hace posible
  el frente futuro de vincular **más de una factura** a una liquidación, con
  razones sociales distintas (una A y una C): un importe que ya trajera el IVA
  de una de las dos no se podría repartir. No hay `neto` en la liquidación
  (skill `modulo-liquidacion`, "Modelo").
- `facturaUrl` = PATH del PDF en Storage (`facturas/{idInfLiq}/{timestamp}_{nombre}`),
  NO la URL de descarga: la URL de `getDownloadURL` lleva un token permanente
  que saltea las reglas. Se resuelve al abrir (`InformeLiqService.obtenerUrlFactura`
  → `StorageArchivosService.urlDescarga`).
- `informesLiqSnapshots/{idInfLiq}` = `InformeLiqSnapshot {fecha, informesOp: InformeOpNuevo[]}`:
  copia congelada de los InformeOp al revertir (misma transacción, +1
  escritura, 0 lecturas extra). El detalle de un revertido lee de acá (los
  InformeOp vivos ya no le pertenecen).
- `facturasVinculadas/{cuitEmisor}_{ptoVta}_{tipo}_{nro}` = `FacturaVinculada {idInfLiq, numeroInterno, fechaVinculacion}`:
  unicidad "una factura → un InformeLiq". Una transacción no puede hacer
  queries: se lee por id dentro de la tx (mismo principio que
  `objetosEliminados`). Vincular lo crea, desvincular lo borra.
- `firestore.rules`: `informesLiqSnapshots` y `facturasVinculadas` → módulo
  'finanzas'. `storage.rules`: `facturas/{idInfLiq}/{archivo}` — read
  dev/admin/demo; create dev/admin, solo `application/pdf` < 10 MB; delete
  dev/admin. (Deployados SOLO en demo.)

### Orquestadores (`InformeLiqService`) — todos con `commitEnTransaccion`
| Gesto | Lee en tx | Escribe | Log |
|---|---|---|---|
| `revertirEmitido(id, motivo)` | liq (emitido, cobrado 0, ajustado 0), InformeOp ×N (liquidado, de este informe), operaciones | liq {estado 'revertido', reversion}; InformeOp parcial ×N (activo, idInfLiq null); Operación parcial ×N; snapshot | REVERTIR (diff) |
| `vincularFactura(id, pdf, textoQr, declaracion)` / `vincularFacturaManual(id, pdf, carga, declaracion)` / `facturarSinComprobante(id)` | liq (emitido), `facturasVinculadas/{clave}` si hay clave | liq {estado 'facturado', factura, facturaUrl, valoresFinancieros}; crea índice si hay clave | FACTURAR (diff; el detalle nota las discrepancias) |
| `desvincularFactura(id, motivo)` | liq (facturado, cobrado 0, ajustado 0) | liq {estado 'emitido', factura null, facturaUrl null}; borra índice | DESVINCULAR (diff; detalle con path del PDF y motivo) |
- **Tres métodos, uno por gesto, sobre un núcleo privado `vincularComprobante`** (frente
  tipos de factura, B6):
  - `vincularFactura(id, pdf, textoQr, declaracion)`: el miembro `'qr'`.
  - `vincularFacturaManual(id, pdf, carga: CargaManualComprobante, declaracion)`: el miembro
    `'manual'`, para cuando el QR no se lee o no es conforme (D9: la factura A de YPF trae
    un QR de dos campos). Revalida la carga en el servicio (`rechazoCargaManual`, CUIT por
    módulo 11) en vez de confiar en el formulario. PDF obligatorio, índice normal.
  - `facturarSinComprobante(id)`: el miembro `'sinComprobante'`. Sin PDF, sin índice.
  
  El núcleo: pre-chequeos con lecturas sueltas (sólo para no subir un PDF en vano) → sube el
  PDF si hay archivo (storage-first, lo reversible primero) → transacción → si la
  transacción falla, borra el PDF (best-effort). Storage y el índice de unicidad corren sólo
  si hay archivo y clave (`claveDeFactura`, el mismo criterio que usa desvincular). La
  validación se recalcula dentro de la tx con el informe fresco y la declaración;
  confirmar discrepancias es responsabilidad de la UI (D8: nunca bloquea, queda registrado
  en `factura.validacion` y en el log).
- `desvincularFactura` conserva el PDF en Storage (D18).
- Lecturas: `InformeLiqConsultaService` (solo lectura): `observarPorEstado`
  (en vivo, una igualdad, sin índice), `consultarPorPeriodo(estados, desde, hasta)`
  (`DbFirestoreService.consultarPorInYRango`), `obtenerFacturaVinculada(clave)`.
- Util puro `shared/utils/factura-electronica.util.ts` (con spec propio desde B1):
  - `decodificarQrAfip` (endurecido en B5a, TF-22), `datosParcialesDelQr`,
    `textoQrParaDiagnostico`, y `lecturaDelQr` (toda falla da `ok: false`: decide si se
    ofrece la carga manual).
  - **`validarFacturaContraInforme(qr, liq, declaracion)`**, tres ejes:
    - `importeOk` es **el invariante** (TF-4): `valores.total + Σ impuestos declarados =
      importe`, por `rechazoTotales` de `valores-fiscales.util`, con la tolerancia única
      del proyecto (medio centavo). No es igualdad contra la base: una A con IVA cierra si
      se declaró el IVA.
    - `cuitOk`: el CUIT del lado de la entidad (`cuitDelComprobante`: receptor si es
      cliente, emisor si es chofer/proveedor) contra el perfil declarado o, sin perfil,
      contra `entidad.cuit`. Sin un valor conocido del lado esperado da verdadero (TF-21:
      una discrepancia es un desacuerdo entre dos valores conocidos).
    - `tipoOk`: el tipo declarado contra el `tipoCmp` del comprobante.
  - Armado: `facturaDesdeQr`, `facturaManual`, `facturaSinComprobante`, `totalFacturado`,
    `declaracionNeutra`; carga manual: `rechazoCargaManual`, `datosDeCargaManual`,
    `cargaManualInicial`.
  - Exhibición: `etiquetaComprobante`, `comprobanteDeInforme`, `rotulosCuit`,
    `descripcionTipoComprobante`, `numeroComprobante`, `fechaComprobanteLegible`,
    `listarDiscrepancias`.
  - Catálogo: `tratamientoIva` (`'conIva'`/`'sinIva'`/`'noAplica'`, o null fuera del
    catálogo: "sin decisión"), `ivaDiscriminado`, `letraComprobante`,
    `CODIGOS_COMPROBANTE_SIN_LETRA`. `TIPOS_COMPROBANTE` está reconciliado con la tabla
    oficial de ARCA (B4b).
  - Unicidad: `claveComprobante`/`claveComprobanteQr`/`claveDeFactura` (null sin
    comprobante).
- Util puro `shared/utils/declaracion-factura.util.ts` (B5b): `entidadVivaDelInforme` y
  `perfilesDeLaEntidad` (sólo el catálogo del tipo del informe, por id: nunca una búsqueda
  global, TF-13), `preseleccionarPerfil`, **`tipoEsperado`** (la letra sale del perfil, si
  no de `condFiscal`, si no del propio comprobante —con lo que `tipoOk` da verdadero
  trivialmente—; la clase de documento sale siempre del comprobante), `ofreceBloqueFiscal`
  (`'conIva'` y "sin decisión", no `'sinIva'`).
- `ImpuestosFacturaComponent` (`shared/impuestos-factura/`): el editor de líneas de impuesto
  del modal, con la base del informe y el total del comprobante como inputs y el cuadre en
  vivo (`cuadreTotales`).
- `StorageArchivosService`: `subirYObtenerPath` y `urlDescarga` nuevos.
  `subir()`/`subirVarios()`/`ArchivoSubido` quedaron intactos a propósito:
  Legajos (`cargar-documentos`) y Operaciones (`modal-detalle-op`) persisten
  el objeto devuelto entero en Firestore.
- AccionLog: REVERTIR, FACTURAR, DESVINCULAR (y ANULAR, reservado), las
  cuatro en `LogRegistroService.ACCIONES_CON_DIFF`. AccionPermiso:
  `revertir` y `desvincular` → 'editar' (`vincularFactura` y `verFactura`
  ya existían).

### UI (`raiz/nueva-facturacion`, ruta `nuevaFacturacion`)
- Pestañas: Emitidos (tab3, default) · Facturados (tab4) · Revertidos
  (tab5). Las viejas ("Informes Emitidos"/"Informes Facturados") quedan
  comentadas en el routing y en `ControlComponent`.
- Emitidos (`FacturacionEmitidosComponent`): bandeja en vivo. Acciones Ver
  (detalle con `modulo='facturacion'`, editable), Facturar
  (`facturacion.vincularFactura`) y Revertir (`facturacion.revertir`, Swal
  con motivo obligatorio, deshabilitada si hay algo cobrado).
- `VincularFacturaLiqComponent` (modal): lee el QR al elegir el PDF
  (`FacturaQrService`, sin cambios), compara factura vs liquidación, avisa si
  el comprobante ya está vinculado a otra liquidación y pide confirmación si
  hay discrepancias. Llama al servicio él mismo: si falla, queda abierto con
  el PDF ya leído.
  - **Frente tipos de factura, B7:** los dos CUIT, en la carga manual y en la
    tabla de comparación, llevan el rol según `liq.tipo`: "CUIT emisor
    (Vantruck)", "CUIT receptor (<entidad>)". Lo arma `rotulosCuit`, con el
    nombre de fantasía o la razón social de `DatosEmpresa` (lo lee
    `ngOnInit`) y el de la entidad del informe. Es el mismo criterio que
    `cuitDelComprobante`, que no cambió.
- **El texto del comprobante** sale de `etiquetaComprobante` y distingue los
  tres miembros (B7):
  - QR: "Factura A 0003-00001234";
  - cargada a mano: el mismo texto + " (cargada a mano)", porque su
    validación es autodeclarada;
  - sin comprobante: "Sin comprobante".

  `comprobanteDeInforme(liq)` lo da para un informe, o null sin factura. Se
  ve en Facturados, en el detalle, en la cuenta de la entidad (columna
  "Comprobante", también en su Excel/PDF) y en los modales de
  cobro/pago, imputar saldo y ajuste: debajo de la fecha de la factura, por
  el campo `comprobante` de `FilaDocumentoImputable`.
- Facturados / Revertidos: consulta one-shot por rango de períodos (default:
  últimos 3 meses); tipo y texto se filtran en memoria. Facturados: Ver, Ver
  factura (`facturacion.verFactura`), Desvincular (`facturacion.desvincular`,
  motivo obligatorio). Revertidos: Ver (detalle desde el snapshot).
- Detalle `InformeLiqNuevoDetalleComponent` (movido a
  `shared/modales/informe-liq-nuevo-detalle`, declarado en SharedModule junto
  con `AjustesLiqComponent`, ex `DescuentosComponent` de liquidación): bloque
  de factura + "Ver PDF" en facturado; alerta gris de reversión en revertido;
  aviso al editar un emitido.
- `TablaListadoComponent<T>` (`shared/tabla/tabla-listado`, interfaz
  `interfaces/tabla-listado.ts`): tabla genérica del camino nuevo (columnas
  con valor/orden/tipo/align/clase, acciones de texto con permiso
  'modulo.accion', cargando/bloqueada). La usan Borradores, Emitidos,
  Facturados y Revertidos. El caller filtra y recalcula el array solo al
  cambiar datos o filtros (no con un getter).
- `abrirUrlEnPestana` (`shared/utils/abrir-url.util.ts`): abre la pestaña
  ANTES del await (si se abre después, el bloqueador de ventanas emergentes
  la frena). Se llama sin awaits previos desde el click.
- Las fechas 'YYYY-MM-DD' se muestran con `fechaComprobanteLegible` (desde el
  frente Lazy loading + fechas delega en `fechaLegible`). Corrección: el pipe
  `date` de Angular toma 'YYYY-MM-DD' como fecha LOCAL, no como UTC; igual se
  prefiere el util para no depender de Date.
- Bundle: el modal nuevo vuelve a traer pdfjs + jsQR (`FacturaQrService`),
  +~0,5 MB al bundle inicial (8,02 → 8,54 MB) porque RaizModule importa los
  módulos de feature en forma eager (ver Deuda). RESUELTO en el frente Lazy
  loading + fechas: Facturación es lazy y pdfjs + jsQR se cargan con `import()`
  recién al leer una factura.

### Limpieza y fixes durante el frente
- F0: eliminado `raiz/facturacion/` (módulo muerto: rutas inexistentes,
  modal duplicado), su ruta en raiz-routing y los imports en
  LiquidacionModule y RaizModule.
- Fix Papelera: restaurar dejaba el listado vacío (`buscar()` se llamaba con
  `cargando = true` y `cargarPagina()` salía por su guarda). Ahora recarga
  después del `finally`.
- Fix Registro Log: textos sin espacios (paths de Storage, `qrData` en
  base64) desbordaban la tabla. `.celda-larga { overflow-wrap: anywhere; }`
  en Detalle y en los valores del diff. `anywhere` y no `break-word`: solo
  `anywhere` reduce el ancho mínimo de la celda, que es lo que manda en una
  tabla con layout automático.
- Sidebar: eliminado el link comentado a `/facturacion`.

## Máquina de estados del InformeLiq

Fuente única de esta máquina (`InformeLiqNuevo`, colección `informesLiq`). Las skills
`modulo-liquidacion`, `modulo-finanzas` y `modulo-operaciones` apuntan acá; no la copian.
Lo que cada gesto le hace a la OPERACIÓN está en `modulo-operaciones`, "Máquina de estados de
la operación". Relevamiento de origen: `docs/auditorias/reversion-informe-liq-emitido-y-ajustes.md`.

Todas las transiciones de `estado` viven en `InformeLiqService`. Finanzas
(`MovimientoFinService`) escribe en el informe sólo `valoresFinancieros` y
`estadoFinanciero`, nunca `estado`. Todas corren en `commitEnTransaccion`: el informe se relee
dentro de la transacción y la guarda de estado se evalúa ahí (`leerBorrador`, `leerEmitido`,
`leerFacturado`). Los tres gestos de vincular además pre-chequean afuera, para no subir un PDF en
vano. Las dos ediciones también: `editarDatos` y, desde el frente editarInformeOp,
`editarInformeOp`, que era la excepción (`docs/disenos/editar-informe-op-en-liquidacion.md`).

```
(nuevo) ──crearBorrador──► borrador ──eliminarBorrador──► (borrado físico)
   │                          │
   │                          └──emitirBorrador──┐
   └──────────emitir────────────────────────────►│
                                                 ▼
                         ┌──────────────────► emitido ──revertirEmitido──► revertido (final)
                         │                       │
                desvincularFactura        vincularFactura
                         │                       │
                         └────────────────── facturado

anulado: en el tipo, RESERVADO. Ningún flujo lo escribe.
```

### Estados

| Estado | Qué significa | Qué se puede hacer |
|---|---|---|
| `borrador` | Liquidación armada, sin número. Sus InformeOp en 'proforma' con `idInfLiq` | `editarDatos`, `editarInformeOp`, emitir, eliminar |
| `emitido` | Emitida, con número. Sus InformeOp en 'liquidado'. Sin nada de Finanzas imputado | `editarDatos`, `editarInformeOp`, vincular factura, revertir |
| `facturado` | **"Cerrado para Finanzas"**, no "tiene factura" (TF-10): tiene un comprobante vinculado (QR o cargado a mano) **o se facturó sin comprobante** (TF-9: no es un estado nuevo). **Única puerta de Finanzas**: cobros, pagos y ajustes se imputan y se anulan sólo acá | Desvincular la factura. Desde Finanzas: imputar o anular movimientos |
| `revertido` | Registro histórico; sus InformeOp volvieron a 'activo' (re-liquidables) | Nada: sin transición de salida |
| `anulado` | Reservado (también el campo `anulacion`) | — |

### Transiciones

| Transición | Método | La habilita | La impide |
|---|---|---|---|
| (nuevo) → `borrador` | `crearBorrador` (→ `crearNuevo`) | InformeOp 'activo' de una entidad y un período | Selección vacía, más de `MAX_INFORMES_OP`, repetidos, período inválido; InformeOp no 'activo', bloqueado por proforma de la contraparte, de otro tipo/entidad, fuera del período u op repetida; total negativo (`errorTotalLiq`) |
| (nuevo) → `emitido` | `emitir` (→ `crearNuevo`) | Ídem | Lo anterior; fecha de emisión inválida, anterior al fin del período o posterior a hoy; total negativo (`errorTotalLiq`) |
| `borrador` → `emitido` | `emitirBorrador` | 'borrador' y sus InformeOp en 'proforma' apuntando a él | Otro estado; InformeOp inconsistentes; total negativo (`errorTotalLiq`). Sin chequeos de cobrado/ajustado (en borrador son 0 por construcción) |
| `borrador` → (borrado) | `eliminarBorrador` | 'borrador' | Otro estado; InformeOp inconsistentes; operación inexistente |
| `borrador`/`emitido` → igual | `editarDatos`, `editarInformeOp` | 'borrador' o 'emitido' | Otro estado; total negativo (`errorTotalLiq`). Recalculan total y saldo sin pisar lo imputado y, en un 'emitido', derivan `estadoFinanciero` (`editarDatos` cuando cambian los ajustes; `editarInformeOp` siempre). Las dos transaccionales. `editarInformeOp` además rechaza una carrera con el editor abierto: el InformeOp salió de la liquidación o pasó a otra, la liquidación se facturó o cambió de estado, la operación o la contraparte cambiaron (skill `modulo-liquidacion`) |
| `emitido` → `facturado` | `vincularFactura`, `vincularFacturaManual`, `facturarSinComprobante` | 'emitido'; comprobante libre (si tiene clave) | Otro estado; comprobante ya vinculado (`facturasVinculadas`); carga manual inválida. Sin chequeos financieros; las discrepancias no bloquean (D8) |
| `facturado` → `emitido` | `desvincularFactura` | 'facturado', motivo | `totalCobrado !== 0`; `totalAjustado !== 0` ("anulalos antes de desvincular la factura"); facturado sin `factura` (inconsistencia) |
| `emitido` → `revertido` | `revertirEmitido` | 'emitido', motivo, InformeOp 'liquidado' apuntando a él | `totalCobrado !== 0`; `totalAjustado !== 0` (**defensiva**, ver abajo); InformeOp inconsistentes |

`revertirEmitido` escribe en el informe `estado: 'revertido'`, `reversion` y los valores
financieros post-reversión (`InformeLiqFactoryService.valoresFinancierosRevertido`, con
`estadoFinanciero` recalculado). No toca ningún movimiento de Finanzas: un emitido no tiene
nada imputado. Valores financieros de un revertido:

| Campo | Valor | Por qué |
|---|---|---|
| `total` | sin cambio | Hecho histórico: el informe tuvo ese importe |
| `totalCobrado` | 0 (ya lo era) | La reversión lo exige |
| `totalAjustado` | 0 (ya lo era) | La reversión lo exige (guarda defensiva) |
| `saldo` | = `total` | Sale de la invariante (`saldoDe`: `total − totalCobrado − totalAjustado`). Que no se deba nada lo dice el estado: los lectores fuerzan el saldo a 0 fuera de emitido/facturado |

`valores` y `descuentos` NO se tocan: son la composición del documento tal como se emitió
(historia). Ningún lector necesita los valores financieros previos a la reversión:
`informesLiqSnapshots` guarda sólo los InformeOp, y el diff del log REVERTIR conserva los
anteriores.

Totales: sólo emitido y facturado aportan cifras (`informeLiqAportaATotales`,
`cuenta-entidad.util`, Record exhaustivo por estado: un estado nuevo no compila hasta
decidir si suma).

UI: Revertir (Emitidos, `facturacion.revertir`, deshabilitado si `totalCobrado !== 0`) y
Desvincular (Facturados, `facturacion.desvincular`, deshabilitado si `totalCobrado !== 0 ||
totalAjustado !== 0`), los dos con motivo obligatorio en un Swal. El detalle del informe no
dispara transiciones.

### Contrato con Finanzas

| Gesto | Estado del informe exigido | Acumulado |
|---|---|---|
| Cobro / pago imputado (`registrar`) | 'facturado' (`validarDocumentoImputable`) | `totalCobrado` + |
| Imputación de un saldo sin imputar: anticipo, préstamo o saldo a favor (`imputarSaldo`, origen 'saldo') | 'facturado' (`validarDocumentoImputable`) | `totalCobrado` + |
| Ajuste (`registrarAjuste`, "Cerrar diferencia") | 'facturado' (`validarDocumentoImputable`) | `totalAjustado` + |
| Anulación de un movimiento (`anular`) | 'facturado' | el del tipo − |

Eso es todo lo que Finanzas hace sobre un informe: cobrar, pagar, imputar un saldo y ajustar,
siempre sobre 'facturado'. Liquidación no aplica nada de Finanzas: la compensación de
anticipos al emitir la retiró el frente compensaciones fuera de las liquidaciones
(`docs/disenos/compensaciones-fuera-de-liquidacion.md`), y un anticipo se aplica con
`imputarSaldo` cuando se paga la factura.

`totalAjustado` es un acumulado vivo: la suma de los ajustes VIGENTES imputados (nace en 0,
sube con `registrarAjuste`, baja con `anular`). De ahí el invariante: **un emitido no puede
tener ajustes** — sólo se imputan sobre 'facturado' (`validarDocumentoImputable`, dentro de la
transacción) y la única salida de 'facturado' (`desvincularFactura`) exige `totalAjustado ===
0`. Por eso la guarda de `totalAjustado` en `revertirEmitido` es defensiva: está porque, si el
invariante se rompe, el ajuste queda atrapado (`anular` exige 'facturado' y de 'revertido' no
sale nada). Ver "El ajuste atrapado" en la skill `modulo-finanzas`.

**Quién escribe `estadoFinanciero` del lado de Liquidación y Facturación.** El invariante es
que, a partir de 'emitido', `estadoFinanciero` es `estadoFinancieroDe(valoresFinancieros)`:

| Gesto | `estadoFinanciero` |
|---|---|
| `crearNuevo` (factory) | Lo deriva al emitir directo; en un borrador nace con el literal `'pendiente'` |
| `emitirBorrador` | Lo deriva |
| `editarDatos` | Lo deriva en un 'emitido' cuando cambian los ajustes (lo único que mueve el total) |
| `editarInformeOp` | Lo deriva en un 'emitido', siempre (frente editarInformeOp, EIL-8) |
| `revertirEmitido` | Lo deriva sobre los valores post-reversión |
| `vincularFactura`, `vincularFacturaManual`, `facturarSinComprobante`, `desvincularFactura` | **No lo escriben, a propósito** (TF-6): mueven `valoresFinancieros.total` entre la base y el total facturado, pero con lo imputado en cero el estado que le corresponde al informe no cambia salvo con un total cero |

**Por qué importa que las ediciones lo deriven.** Antes del frente editarInformeOp, editar un
InformeOp de un emitido movía el total y el saldo sin tocar `estadoFinanciero`. Como vincular
no lo corrige (tabla de arriba), el estado viejo viajaba intacto hasta 'facturado', que es
donde Finanzas lo lee: un `'cobrado'` con saldo positivo quedaba fuera de la lista de
abiertos y no se podía cobrar. Ese era el hueco: ningún gesto entre la edición y la factura
recalculaba el estado. Cómo pesa un estado desfasado en Finanzas: skill `modulo-finanzas`,
"`estadoFinanciero` desfasado: dónde pesa".

## Deuda abierta — Facturación (camino InformeLiqNuevo)
- ~~Excel/PDF en Emitidos/Facturados/Revertidos + vistas previas~~ —
  RESUELTO en el Frente Excel/PDF (Septiembre 2026).
- ~~**Toda factura A se vincula con `importeOk` en falso**~~ — RESUELTO en el frente tipos de
  factura (B5a/B5b): `importeOk` es el invariante base + Σ impuestos declarados = importe
  (TF-4), y el modal declara el bloque fiscal. El generador de circuito de demo produce
  facturas A que cierran por el invariante (B8).
- ~~Carga manual de la factura cuando el QR no se puede leer (D9)~~ — RESUELTO en B6:
  `vincularFacturaManual`, y además `facturarSinComprobante`.
- ~~Cascada de Finanzas sobre InformeLiqNuevo~~ — RESUELTO en el Frente
  Finanzas: cobros/pagos sobre 'facturado', incobrable como ajuste; revertir
  y desvincular exigen `totalCobrado === 0` y `totalAjustado === 0`.
- ~~`revertirEmitido` no chequea `totalAjustado`~~ — era inalcanzable (un
  emitido no puede tener ajustes) y quedó como guarda defensiva comentada
  (auditoría `docs/auditorias/reversion-informe-liq-emitido-y-ajustes.md`).
  Lo que sí es real es "el ajuste atrapado": ver la skill `modulo-finanzas`,
  "Deuda abierta".
- `'anulado'` + `anulacion` reservados sin escritor (ver "Frente
  Facturación → Estados y gestos").
- Prueba con una factura REAL que coincida en importe y CUIT con un emitido
  de demo (camino "todo coincide"): el frente tipos de factura lo dejó posible
  (§7 de su spec: facturas C con el perfil cargado; A con una liquidación cuyo
  `valores.total` sea el neto de la factura, por la carga manual si el QR no es
  conforme). El camino con discrepancias, unicidad, ver PDF y desvincular sí se probaron.
- ~~`FacturaQrService`: deja un `console.log` con el texto del QR~~ — RESUELTO
  en B6 del frente tipos de factura: ya no loguea. Cuando el payload no valida,
  el modal de vincular muestra el texto detectado, recortado
  (`textoQrParaDiagnostico`), dentro del mensaje de error, y ofrece la carga
  manual. ~~Carga pdfjs + jsQR en el bundle inicial~~ — RESUELTO en el frente
  Lazy loading + fechas (import dinámico). Queda que `jsQR` lee un solo QR por
  página (deuda en CLAUDE.md).
- Estilos `col-numero`/`col-moneda` definidos por componente (tabla-listado;
  `informes-tabla` se borró en el Frente Finanzas): consolidar en un estilo
  global.
- Camino viejo de Facturación: las facturas históricas viven en Supabase;
  decidir en la migración si se copian a Storage (con una herramienta nueva
  de `/migracion`). En Firestore de producción nada las referencia
  (medido el 2026-12-21 sobre la copia de `pf-logistics`): ningún
  `resumenLiq` ni `proforma` tiene `facturaVinculada` con valor, y
  `facturaCliente` (192), `facturaChofer` (310) y `facturaProveedor` (42)
  no tienen ningún campo que apunte a una liquidación. Qué archivos guarda
  Supabase no se midió. ~~`SupabaseStorageService` con anon key hardcodeada~~ y
  ~~`anularLiquidacion` en chunks no atómicos~~ — borrados en el frente Lazy
  loading + fechas (CI2 y LR1). Las anon keys siguen en el historial de git:
  rotarlas en Supabase.
  ~~`updateItem` de documento entero en vincular y en el detalle viejo;
  métodos de migración/debug en los componentes viejos~~ — los componentes
  viejos de Facturación (`facturacion-listado` / `-historico`,
  `informes-tabla`, `modal-vincular-factura`) se borraron en el Frente
  Finanzas (F9).
- Migración a Vantruck, checklist de Facturación (cifras del 2026-12-21, sobre
  la copia de `pf-logistics`): viejo 'anulado' → nuevo 'revertido' (2
  `resumenLiq` en 'anulado'); `periodoClave` en los documentos migrados,
  **derivado de `fecha`** (`YYYY-MM-DD` en las 2.158 de `resumenLiq`) o de
  `anio` + `mes` (los dos en 1.195): el campo viejo `periodo` **no es un
  año-mes** (falta en 822 y, cuando está, tiene formas como `AAA`,
  `9° AAAAAAAA` o `AAAAAAAA`); deploy del índice
  `informesLiq (estado, periodoClave)`, de las rules de
  `informesLiqSnapshots`/`facturasVinculadas` y de `storage.rules`
  (`facturas/…`) — más la verificación del bucket (ver la skill `migracion-vantruck`,
  subsección "Deuda abierta — verificar bucket de Storage de `pf-logistics`…").
  ~~Poblar `facturasVinculadas` con las facturas históricas~~ — **ya no
  aplica:** en producción no hay ninguna factura vinculada a una
  liquidación (ningún `facturaVinculada` con valor y ninguna `factura*` con
  campo de vínculo), así que no hay nada que poblar ni conflicto previo de
  unicidad.
- ~~Finales de línea mezclados~~ — RESUELTO: `.gitattributes` +
  `.editorconfig`, todo el repo en LF (ver "Convenciones").
