# Auditoría — tipos de factura para los InformeLiq y validación de la vinculación

Fecha: 2026-12-04 · Rama: refactor (HEAD `0550a510`)

## Alcance

Relevamiento previo al frente "tipos de factura para los InformeLiq" (Factura A, Factura C y
"sin comprobante"). Se relevó:

- **R1:** lectores y escritores de `InformeLiqNuevo.factura` (entero y por campo), `facturaUrl`,
  la colección `facturasVinculadas` con `claveComprobante` / `claveComprobanteQr`,
  `valores.total`, `entidad.cuit` / nombre de la entidad y `condFiscal` de Cliente, Chofer y
  Proveedor. Se barrieron `.ts`, `.html`, specs y fixtures de `src/`, `functions/src`,
  `functions/*.mjs`, `firestore.rules` y `storage.rules`.
- **R2:** qué código asume que `'facturado'` implica factura, y al revés.
- **R3:** qué rompe el compilador en dos escenarios hipotéticos, **medido** en un worktree
  descartable (ver R3), más el inventario de `Record` exhaustivos y `switch` con
  `satisfies never`.
- **R4:** `main` contra `refactor`, sólo con `git show` / `git grep` (sin checkout, sin
  acceso a Firebase ni a Supabase).
- **R5:** acoplamiento del código de comprobantes externos.
- **R6:** red de tests, medida en el árbol (`npm run test:ci`, `npm run build:demo`).

Quedó afuera, a pedido, lo ya verificado: el camino de punta a punta de la vinculación, la
clave de unicidad, la máquina de estados del InformeLiq, la definición de la antigüedad y las
decisiones de comprobantes externos (§5.1, §5.2 y §6.3 de su diseño). Se citan sólo cuando un
hallazgo los toca.

No se leyeron datos de Firestore (ni demo ni Vantruck) ni de Supabase: todo lo que se dice
sobre datos persistidos se infiere del código que los escribe, y está marcado así.

## Contradicciones con la documentación vigente

1. **"Toda factura A se vincula con `importeOk` en falso"** (premisa de la instrucción y skill
   `modulo-facturacion`, "Deuda abierta") **no vale para las facturas que fabrica el generador
   de demo.** `GeneradorCircuitoService.datosQr` arma el QR sintético con
   `importe: liq.valores.total` y `tipoCmp: liq.tipo === 'chofer' ? 11 : 1` (Factura A para
   cliente y proveedor). Esas facturas A pasan `validarFacturaContraInforme` con
   `importeOk: true`. Es decir: en demo hay facturas A vinculadas cuyo `factura.importe` es
   igual al neto, y `GeneradorCircuitoService.facturar` es hoy un escritor que fabrica el
   mismo supuesto que el frente quiere eliminar. Además, que `qr.importe` sea el total con IVA
   es conocimiento externo (especificación del QR de AFIP): el código no lo dice en ningún
   lado.

2. **`condFiscal` "es un `string` libre, sin catálogo en `constantes/`"** (instrucción). Es
   cierto en el tipo (`Cliente.condFiscal`, `Chofer.condFiscal`, `Proveedor.condFiscal`:
   `string`) y en `constantes/` (sólo tiene `roles-acceso.ts` y `tipos-comprobante.ts`), pero:
   - En la UI **no es libre**: `ClienteAltaComponent`, `ChoferesAltaComponent` y
     `ProveedoresAltaComponent` lo cargan con un `<select>` (no ligado a FormControl, vía
     `changeCondFiscal`) con dos opciones fijas que **embeben la letra de la factura**:
     `"Responsable Inscripto - Factura A"` y `"Monotributista - Factura C"`. Hay dos más
     comentadas en los tres templates: `"Autónomo - Factura A"` y `"Autónomo - Factura B"`.
     La primera opción del select repite el valor guardado, así que un valor fuera de esas
     dos se conserva al editar.
   - **Ya existe un catálogo cerrado de condición de IVA, fuera de `constantes/`:**
     `CondicionIvaEmpresa` / `CondicionIvaContraparte` (`interfaces/configuracion-empresa.ts`)
     y `ETIQUETA_CONDICION_IVA`, `CONDICIONES_IVA_EMPRESA`, `CONDICIONES_IVA_CONTRAPARTE`
     (`shared/utils/datos-empresa.util.ts`). Lo usan `DatosEmpresa.condicionIva` y
     `ProveedorExterno.condicionIva`, este último validado contra el catálogo en
     `ProveedorExternoFactoryService`.

3. **"Las facturas históricas viven en Supabase"** (skill `modulo-facturacion`, deuda del
   camino viejo) es incompleta. En `main`, `SupabaseStorageService` (constructor) crea el
   cliente contra el proyecto marcado `//DEMO`; el bloque marcado `//VANTRUCK` está
   comentado. Desde el código no se puede saber en qué proyecto de Supabase están los PDF de
   Vantruck: depende de con qué versión de ese archivo se buildeó lo que está desplegado.

4. **Precisiones, no contradicciones** (lo afirmado se sostiene, pero el código tiene más):
   - `fechaBaseAntiguedad`: además de `documentoDeInforme`, `armarComprobantesCuenta` (en
     `cuenta-entidad.util`) y `filaDeInforme`, la lee `GeneradorCobrosService.planificar`
     (`liq.factura?.fecha ?? fechaBaseAntiguedad(liq)`). `armarMayor` **no** la usa: ubica la
     liquidación en `liq.fechaEmision ?? liq.fechaCreacion`.
   - `errorTotalLiq` "llamada por cuatro orquestadores": hay cuatro llamadas en
     `InformeLiqService` (`crearNuevo`, al que llegan `crearBorrador` y `emitir`;
     `emitirBorrador`; `editarDatos`; `editarInformeOp`) y dos réplicas de UI
     (`LiquidacionNuevaComponent`, `InformeLiqNuevoDetalleComponent`). Que ningún spec los
     recorra es **cierto** (ver R6).

## Inventario de archivos

| Archivo | Tipo | Rol en este tema |
|---|---|---|
| `interfaces/informe-liq-nuevo.ts` | interfaz | `InformeLiqNuevo`, `ValoresLiq`, `FacturaElectronicaLiq`, `FacturaVinculada` |
| `interfaces/operacion.ts` | interfaz | `RefCliente`, `RefChofer`, `RefProveedor` (forma de `InformeLiqNuevo.entidad`) |
| `interfaces/comprobante-externo.ts` | interfaz | `ValoresComprobante`, `LineaImpuesto`, `TipoImpuesto`, `ALICUOTAS_IVA`, `ETIQUETA_TIPO_IMPUESTO` |
| `interfaces/configuracion-empresa.ts` | interfaz | `CondicionIvaEmpresa`, `CondicionIvaContraparte` |
| `constantes/tipos-comprobante.ts` | constante | `TIPOS_COMPROBANTE` (array código AFIP → descripción) |
| `shared/utils/factura-electronica.util.ts` | util | `decodificarQrAfip`, `validarFacturaContraInforme`, `facturaDesdeQr`, `claveComprobante`, `claveComprobanteQr`, `numeroComprobante`, `descripcionTipoComprobante`, `listarDiscrepancias`, `fechaComprobanteLegible` |
| `servicios/informes-liq/informe-liq.service.ts` | servicio | `vincularFactura`, `desvincularFactura`, `obtenerUrlFactura`, orquestadores con `errorTotalLiq` |
| `servicios/informes-liq/informe-liq-factory.service.ts` | factory | `crear` (`factura: null`, `facturaUrl: null`), `calcularValores`, `recalcularTotal`, `recalcularValoresFinancieros`, `valoresFinancierosRevertido` |
| `servicios/informes-liq/informe-liq-consulta.service.ts` | servicio | `obtenerFacturaVinculada`, `observarPorEstado` |
| `servicios/informes-liq/liquidacion-export.service.ts` | fachada export | delega en `armarDocumentoLiq` |
| `servicios/factura-qr/factura-qr.service.ts` | servicio | `decodificarQRdesdePDF` |
| `raiz/nueva-facturacion/vincular-factura-liq/` | componente | `VincularFacturaLiqComponent` |
| `raiz/nueva-facturacion/{emitidos,facturados,revertidos}/` | componentes | listados |
| `shared/modales/informe-liq-nuevo-detalle/` | componente | detalle del InformeLiq |
| `shared/utils/documento-liq.util.ts` | util | `armarDocumentoLiq`, `subtitulos`, `pie` |
| `shared/utils/entidad-informe.util.ts` | util | `nombreEntidadRef`, `nombreEntidadInforme` |
| `shared/utils/finanzas.util.ts` | util | `errorTotalLiq`, `normalizarValoresFinancieros`, `saldoDe`, `aplicarImporte`, `estadoFinancieroDe` |
| `shared/utils/cuentas-finanzas.util.ts` | util | `fechaBaseAntiguedad`, `documentoDeInforme`, `armarCuentas` |
| `shared/utils/cuenta-entidad.util.ts` | util | `APORTA_A_TOTALES`, `armarComprobantesCuenta`, `armarMayor`, `armarHistoriaComprobante` |
| `shared/utils/documentos-imputables.util.ts` | util | `documentosAbiertosDe`, `filaDeInforme` |
| `shared/utils/movimiento-fin.util.ts` | util | `armarImputacion`, `validarDocumentoImputable` |
| `shared/utils/resumen-finanzas.util.ts` | util | `armarEvolucion`, `armarAlertas` |
| `shared/utils/exportacion-finanzas.util.ts` | util | `ETIQUETA_ESTADO_LIQ`, `hojaComprobantesLiq`, `armarLibroCuenta`, `armarLibroCuentas` |
| `shared/utils/comprobante-externo.util.ts`, `comprobante-externo-form.util.ts` | util | precedente (R5) |
| `servicios/desarrollo/generador-circuito.service.ts` | demo | `facturar`, `datosQr`, `pdfFactura` |
| `servicios/desarrollo/generador-cobros.service.ts` | demo | `planificar`, `entidadDe` |
| `servicios/desarrollo/limpieza-demo.service.ts` | demo | vacía `facturasVinculadas` |
| `firestore.rules`, `storage.rules` | reglas | `informesLiq` y `facturasVinculadas` → 'finanzas'; `match /facturas/{idInfLiq}/{archivo}` |

## Interfaces y tipos

`interfaces/informe-liq-nuevo.ts`, `InformeLiqNuevo` (extracto):

```ts
tipo: TipoEntidadLiq;                                  // 'cliente' | 'chofer' | 'proveedor'
entidad: RefCliente | RefChofer | RefProveedor;        // copiado del primer InformeOp
estado: 'borrador' | 'emitido' | 'facturado' | 'revertido' | 'anulado';
valores: ValoresLiq;
valoresFinancieros: ValoresFinancierosLiq;             // { total, totalCobrado, totalAjustado, saldo }
estadoFinanciero: EstadoFinancieroLiq;
facturaUrl: string | null;
factura: FacturaElectronicaLiq | null;
export type EstadoInformeLiqNuevo = InformeLiqNuevo['estado'];
```

`ValoresLiq`: `totalTarifaBase`, `totalAcompaniante`, `totalKmMonto`, `totalAdExtra`,
`descuentoTotal`, `total`, `totalContraParte`. El comentario de `total` lo declara a la vez
"valor del servicio, y la base imponible (CF-3)" y "lo que se cobra o se paga", y dice que no
hay campo `neto` a propósito (CF-4).

`FacturaElectronicaLiq`:

```ts
cuitEmisor: string; cuitReceptor: string; puntoVenta: number;
tipoComprobante: number;      // código AFIP
numero: number; cae: string;
fecha: string;                // YYYY-MM-DD
importe: number; qrData: string;
origen: 'qr' | 'manual';      // hoy solo 'qr'
validacion: { importeOk: boolean; cuitOk: boolean };
vinculadaPor: string; fechaVinculacion: string;
```

`FacturaVinculada` (índice, doc id = `claveComprobante`):
`{ idInfLiq, numeroInterno, fechaVinculacion }`.

`interfaces/operacion.ts`:

```ts
RefCliente   { id; razonSocial; cuit: number; vendedor?; comisiones? }
RefChofer    { id; nombre; apellido; cuit: number }
RefProveedor { id; razonSocial; cuit: number }
```

Ninguna `Ref*` lleva `condFiscal`. No hay discriminante dentro de `entidad`: se usa
`InformeLiqNuevo.tipo` o `'apellido' in entidad` (`nombreEntidadRef`).

`validarFacturaContraInforme(qr: DatosQrAfip, liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores'>)`:
`importeOk = |qr.importe − liq.valores.total| < 0.01`; `cuitOk` compara `String(entidad.cuit)`
contra `qr.nroDocRec` si el informe es de cliente, o contra `qr.cuit` (emisor) si es de chofer
o proveedor; `cuitOk` es falso si la entidad no tiene CUIT.

## R1 — Lectores y escritores

Leyenda: **V** = usa el dato como valor (muestra, suma, compara, copia; un `?? fallback`
cuenta como V). **E** = sólo existencia (`if (liq.factura)`, `!!facturaUrl`).

### R1-a. `InformeLiqNuevo.factura`

**Escritores**

| Dónde | Qué escribe |
|---|---|
| `InformeLiqFactoryService.crear` | `factura: null` (borrador y emitido nacen sin factura) |
| `facturaDesdeQr` (factura-electronica.util) | arma el objeto: todo del QR salvo `qrData` (texto), `origen: 'qr'` fijo, `validacion` (la recibida), `vinculadaPor`, `fechaVinculacion`; `cuitReceptor: ''` si el QR no trae `nroDocRec` |
| `InformeLiqService.vincularFactura` | escritura parcial `{ estado: 'facturado', factura, facturaUrl }`; el log FACTURAR (`diffParcial`) copia el objeto entero, `qrData` incluido, a `registroLog` |
| `InformeLiqService.desvincularFactura` | `{ estado: 'emitido', factura: null, facturaUrl: null }`; el log DESVINCULAR copia el valor anterior |
| `GeneradorCircuitoService.facturar` (demo) | indirecto, vía `vincularFactura` |

`revertirEmitido`, `editarDatos`, `editarInformeOp` y `emitirBorrador` pasan el `liq` entero
como `anterior` al log, pero `diffParcial` sólo compara las claves escritas: `factura` no llega
al log por esos caminos.

**Lectores**

| Dónde | Qué lee | Uso |
|---|---|---|
| `InformeLiqService.desvincularFactura` | `if (!liq.factura) throw "Inconsistencia…"` | E |
| ídem | `claveComprobante(liq.factura)` (cuitEmisor, puntoVenta, tipoComprobante, numero) para borrar el índice | V |
| ídem | `descripcionTipoComprobante(tipoComprobante)` + `numeroComprobante` en el texto del log | V |
| `InformeLiqNuevoDetalleComponent`, getter `textoComprobante` | tipoComprobante, puntoVenta, numero | E + V |
| ídem, getter `fechaFactura` | fecha | E + V |
| ídem, getter `discrepanciasFactura` | `listarDiscrepancias(validacion)` | E + V |
| ídem, `vistaPrevia` | copia `...this.liq` (con `factura`) a `LiquidacionExportService.vistaPrevia` | V |
| `informe-liq-nuevo-detalle.component.html`, bloque `@if (liq.estado === 'facturado' && liq.factura)` | la guarda; dentro: `importe`, `cae`, `cuitEmisor`, `cuitReceptor`, `vinculadaPor`, `fechaVinculacion` y los tres getters | E (guarda) + V |
| `FacturacionFacturadosComponent.comprobante` (columna 'Factura', filtro de texto, Swal de `desvincular`) | tipoComprobante, puntoVenta, numero | E + V |
| ídem, columna `fechaFactura` (`valor` y `orden`) | fecha | E + V |
| ídem, `textoValidacion` (columna 'Validación': valor, orden, clase) | `'Sin factura'` si falta; si no `listarDiscrepancias(validacion)` | E + V |
| ídem, `descargar` | pasa el informe a `LiquidacionExportService.descargar` | V |
| `documento-liq.util`, `subtitulos` (Excel y PDF de la liquidación) | `if (estado === 'facturado' && factura)`: tipoComprobante, número, fecha | E + V |
| `cuentas-finanzas.util`, `fechaBaseAntiguedad` | `factura?.fecha ?? fechaEmision ?? fechaCreacion` | V |
| `cuentas-finanzas.util`, `documentoDeInforme` | `fechaAntiguedad` vía `fechaBaseAntiguedad`; el flag `facturado` sale del **estado**, no de `factura` | V |
| `cuenta-entidad.util`, `armarComprobantesCuenta` | `fechaFactura: factura?.fecha ?? null`; `dias` vía `fechaBaseAntiguedad` | V |
| `cuenta-entidad.util`, `armarHistoriaComprobante` | `if (liq.factura)`: `fecha` y `importe.toFixed(2)` (evento informativo, importe 0 en el saldo) | E + V |
| `CuentaEntidadComponent.armarColumnasComprobante`, columna 'factura'; `exportacion-finanzas.util`, `hojaComprobantesLiq` | `fechaFactura` derivado | V indirecto |
| `documentos-imputables.util`, `filaDeInforme` (vía `documentosAbiertosDe`, que filtra `'facturado'`) | `fechaBaseAntiguedad` → `fecha`, `fechaOrden`, `dias` | V indirecto |
| `movimiento-fin.util`, `armarImputacion` (vía `MovimientoFinService.imputarDocumento`) | `fechaFactura: factura?.fecha ?? null`, **persistido** en `ImputacionFin` de `movimientosFin` | V |
| `recibo-movimiento.util` (Recibo / Orden de pago), `detalle-movimiento.component.html` | `ImputacionFin.fechaFactura` (el snapshot, no el liq) | V del snapshot |
| `resumen-finanzas.util`, `armarEvolucion` | `if (estado !== 'facturado' \|\| !factura?.fecha) continue;` y `mesDe(factura.fecha)`. **Suma `valores.total`, no `factura.importe`** | E + V |
| `FinanzasConsultaService.observarFacturadosPorFechaFactura` | consulta por rango sobre `'factura.fecha'` | V (filtro en Firestore) |
| `GeneradorCobrosService.planificar` (demo) | `factura?.fecha ?? fechaBaseAntiguedad(liq)` | V |

**Por campo**

| Campo | Lectores | Nota |
|---|---|---|
| `validacion`, `.importeOk`, `.cuitOk` | `FacturacionFacturadosComponent.textoValidacion`, `InformeLiqNuevoDetalleComponent.discrepanciasFactura` (ambos vía `listarDiscrepancias`) | La `validacion` de `VincularFacturaLiqComponent` y la de `vincularFactura` (Swal, log) es la calculada desde el QR antes de persistir, no este campo |
| `tipoComprobante` | `desvincularFactura` (clave y log), `FacturacionFacturadosComponent.comprobante`, `InformeLiqNuevoDetalleComponent.textoComprobante`, `subtitulos` | todos V |
| `fecha` | Facturados (columna), detalle (getter), `subtitulos`, `fechaBaseAntiguedad` y sus lectores, `armarComprobantesCuenta`, `armarHistoriaComprobante`, `armarImputacion` (persiste), `armarEvolucion`, `observarFacturadosPorFechaFactura`, `GeneradorCobrosService.planificar` | todos V; es el campo con más lectores |
| `importe` | template del detalle, `armarHistoriaComprobante` (texto) | **ninguno lo suma ni lo compara**; los totales usan siempre `valores.total` |
| `origen` | — | sólo se escribe (`'qr'`); **sin lectores** |
| `cae` | template del detalle | |
| `qrData` | — | sólo se escribe y se copia al log; **sin lectores** |
| `cuitEmisor` | `claveComprobante` (en `desvincularFactura`), template del detalle | |
| `cuitReceptor` | template del detalle (`\|\| "—"`) | |
| `puntoVenta`, `numero` | `claveComprobante`, `numeroComprobante` (desvincular, Facturados, detalle, `subtitulos`) | |
| `vinculadaPor`, `fechaVinculacion` | template del detalle | el `fechaVinculacion` del índice es otro dato |

**Specs y fixtures que construyen `factura`:** `cuentas-finanzas.fixtures.ts` (`informe()`:
`{ fecha, importe: total }`, parcial con cast), `cuentas-no-regresion.esperado.json`
(`fechaFactura` derivados), `movimiento-fin.service.spec.ts` (`informeFacturado`:
`{ fecha, importe }` parcial). `finanzas.util.spec.ts` (`informeFacturado`) y
`movimiento-fin.util.spec.ts` (`informe()`) arman informes `'facturado'` **sin** `factura`
(ver R2). Todos los que traen factura usan `factura.importe == valores.total`.

**Homónimos que no son esta factura** (descartados): `DatosQrAfip` (`qr.importe`, `qr.tipoCmp`,
…) en `VincularFacturaLiqComponent` y `vincularFactura`; `GeneradorCircuitoService.datosQr` /
`pdfFactura`; `LiquidacionPlaneada.fechaFactura`; `ComprobanteExterno.*`;
`ImputacionFin.fechaFactura`; `FilaReciboImputacion.factura`; `BajaObjetoComponent`
(`factura!: any`, rama `modo === 'facturacion'`, sin opener encontrado); modelo viejo
`interfaces/informe-liq.ts` (`factura?: FacturaQR`, sin lectores en refactor).

### R1-b. `facturaUrl`

- **Escriben:** `InformeLiqFactoryService.crear` (`null`), `vincularFactura` (path devuelto por
  `StorageArchivosService.subirYObtenerPath(archivo, 'facturas/{idInfLiq}')`),
  `desvincularFactura` (`null`; el PDF queda en Storage). Los logs FACTURAR / DESVINCULAR
  copian el valor.
- **Leen:**
  - `desvincularFactura`: `facturaUrl ?? 'sin path'` en el texto del log (V).
  - `FacturacionFacturadosComponent`, acción `verFactura`: `visible: b => !!b.facturaUrl` (E);
    `verFactura()`: guarda + `obtenerUrlFactura(path)` (E + V).
  - `InformeLiqNuevoDetalleComponent.puedeVerFactura` (E, usado en `@if (puedeVerFactura)`,
    botón "Ver PDF") y `verFactura()` (E + V).
  - `InformeLiqService.obtenerUrlFactura(path)` (V).
- Sin referencias en exports, Finanzas, functions, specs ni fixtures.

### R1-c. `facturasVinculadas`, `claveComprobante`, `claveComprobanteQr`

- **Nombres de la colección:** `InformeLiqService.COL_FACTURAS`,
  `InformeLiqConsultaService.COL_FACTURAS`, `LimpiezaDemoService.COLECCIONES_A_VACIAR`,
  `firestore.rules` (`'facturasVinculadas': 'finanzas'`).
- **Escritores:**
  1. `InformeLiqService.vincularFactura` (crea, con pre-chequeo `getById` y relectura en la
     transacción);
  2. `InformeLiqService.desvincularFactura` (elimina `claveComprobante(liq.factura)`, sin leer
     antes);
  3. **`LimpiezaDemoService.limpiar`**: `eliminarTodosLosDocumentos('facturasVinculadas')`
     (sólo demo, rol dev);
  4. indirecto: `GeneradorCircuitoService.facturar` → `vincularFactura`.
  
  No hay escritores en `functions/src` ni en `functions/*.mjs` (ninguno menciona `informesLiq`
  ni `facturasVinculadas`).
- **Lectores:** `vincularFactura` (pre-chequeo y transacción) e
  `InformeLiqConsultaService.obtenerFacturaVinculada` (llamada desde
  `VincularFacturaLiqComponent.seleccionarArchivo` para el aviso en pantalla).
- **`claveComprobanteQr`:** la llaman `vincularFactura` y
  `VincularFacturaLiqComponent.seleccionarArchivo`; delega en `claveComprobante`.
- **`claveComprobante`:** la llaman `desvincularFactura` (sobre `liq.factura`) y
  `claveComprobanteQr`. (`claveUnicidadComprobante`, de `comprobante-externo.util`, es otra.)
- **Reglas:** dev/admin todo, demo lee; sin validación de campos.

### R1-d. `InformeLiqNuevo.valores.total`

Clasificación del significado que le da cada lector: **(i)** base / suma de lo liquidado;
**(ii)** lo que se factura, cobra o paga (deuda, saldo, imputación, comparación con la
factura); **(iii)** ambiguo.

El nudo: `valoresFinancieros.total` nace como copia de `valores.total`
(`InformeLiqFactoryService.crear` → `valoresFinancierosIniciales`), así que todo Finanzas hereda
el significado (ii) aunque no lea `valores.total` directo.

**Escritores** (todos calculan (i) y lo copian a lo financiero, (ii)):

| Dónde | Qué hace |
|---|---|
| `InformeLiqFactoryService.calcularValores`, `recalcularTotal` | `total` = 4 totales + `descuentoTotal` (i) |
| `InformeLiqFactoryService.crear` | `valores` vía `calcularValores`; `valoresFinancieros.total = saldo = valores.total` (ii) |
| `InformeLiqFactoryService.recalcularValoresFinancieros`, `valoresFinancierosRevertido` | copian `valores.total` a `valoresFinancieros.total` y `saldo` (ii) |
| `InformeLiqService.crearNuevo` | `errorTotalLiq(valores.total)` (i) |
| `InformeLiqService.emitirBorrador` | `errorTotalLiq` (i) + `recalcularValoresFinancieros` (ii) |
| `InformeLiqService.editarDatos` | escribe `'valores.total'` + `valoresFinancieros` (+ `estadoFinanciero` si emitido) |
| `InformeLiqService.editarInformeOp` | escribe `'valores.total'`, `'valoresFinancieros.total'`, `'valoresFinancieros.saldo'`; no recalcula `estadoFinanciero` |
| `InformeLiqService.revertirEmitido` | `valoresFinancierosRevertido(valores.total)` (ii) |

`escrituraDeltaContraParte` toca sólo `totalContraParte`, no `total`.

**Lectores**

| Dónde | Uso | Sentido |
|---|---|---|
| `validarFacturaContraInforme` | `qr.importe − valores.total` | **(ii) — el conflicto central** |
| `VincularFacturaLiqComponent.seleccionarArchivo` y `.vincular` (Swal "Importe: factura X — liquidación Y"); template, fila "Importe" de la tabla factura vs liquidación | V | (ii) |
| `FacturacionFacturadosComponent.textoValidacion`, `InformeLiqNuevoDetalleComponent.discrepanciasFactura` | la validación persistida, derivada de `valores.total` | (ii) indirecto |
| `GeneradorCircuitoService.datosQr` (demo) | `importe: liq.valores.total` en el QR sintético | (ii) |
| `FacturacionEmitidosComponent.columnas` 'total' | V | (iii): emitido = "a facturar" |
| `FacturacionFacturadosComponent.columnas` 'total' (al lado de 'Factura' y 'Cobrado') | V | (iii) tirando a (ii) |
| `FacturacionRevertidosComponent.columnas` 'total' | V | (i) |
| `BorradoresLiqComponent.columnas` 'total' | V | (i) |
| `LiquidacionNuevaComponent` (getters `subtotal`, `total`, `errorTotal`, Swal, bloque "totales") | V | (i) |
| `InformeLiqNuevoDetalleComponent` (getters `subtotalBase`, `totalEditado`, `errorTotal`; bloque "TOTALES"; `vistaPrevia`) | V | (i) |
| `documento-liq.util`, `pie` (Excel/PDF: Subtotal, ajustes, 'Total') | V | (i) |
| `normalizarValoresFinancieros(vf, valores.total)` en: `MovimientoFinService.anular`, `.saldoDocumento`, `.imputarDocumento`; `documentoDeInforme`; `armarComprobantesCuenta`; `armarMayor`; `armarHistoriaComprobante` ("Emisión — total del servicio" abre el saldo); `filaDeInforme`; `armarEvolucion`; `armarAlertas`; `GeneradorCobrosService` | V como fallback (si falta `vf.total`) | (ii) |
| `armarImputacion` → `ImputacionFin.totalDocumento` (persistido; mostrado en `detalle-movimiento.component.html`) | V indirecto | (ii) |
| `historia-comprobante.component.html`, encabezado "Total del servicio" | V, lectura directa | (iii) |
| `armarEvolucion` | suma a `facturadoCobrar` / `facturadoPagar` | (ii), explícitamente "facturado" |
| `documentosAbiertosDe` | genérico: del lado del comprobante externo `total` es **con impuestos**, del lado del InformeLiq es el neto | (ii) mezclado |

Recibo / Orden de pago no leen `valores.total` (usan `m.total` e `i.importe`); el importe
imputable está topado por el saldo, que viene de `valores.total`.

**Sólo existencia** (no del total, pero del eje financiero): `revertirEmitido` y
`desvincularFactura` (`totalCobrado` / `totalAjustado` ≠ 0);
`FacturacionEmitidosComponent.acciones` 'revertir' y `FacturacionFacturadosComponent.acciones`
'desvincular' (`deshabilitada`).

`functions/src` no usa `informesLiq`.

### R1-e. `InformeLiqNuevo.entidad` (cuit y nombre)

**Origen del snapshot:** `OperacionFactoryService.crearOperacionBase` copia
`Cliente.razonSocial/cuit`, `Chofer.datosPersonales.nombre/apellido/cuit` y
`Proveedor.razonSocial/cuit` a la operación (`ResolucionTarifaOpService.asignarChofer` también
reescribe `op.chofer`). Al cierre, `InformeOpFactoryService.resolverEntidad` copia
`op.cliente` / `op.chofer` / `op.proveedor` a `InformeOpNuevo.entidad`. Al crear el
InformeLiq, `InformeLiqService.crearNuevo` pasa `informes[0].entidad` y
`InformeLiqFactoryService.crear` lo copia tal cual. **Nada reescribe `entidad` después.**

**Chofer de proveedor:** la entidad del informe es el **proveedor** (`tipo 'proveedor'`,
`entidad = op.proveedor`). La validación compara el CUIT emisor del QR contra el CUIT del
proveedor. El chofer sólo aparece como columna de la liquidación
(`documento-liq.util`, `datosOperacion.chofer`).

**Lectores de `entidad.cuit` (todos V):**

- `validarFacturaContraInforme` (compara como string; un `cuit: 0` da `'0'`, no `''`, así que
  produce `cuitOk: false` — inferido, no probado);
- `VincularFacturaLiqComponent`: getter `cuitEntidad`, Swal de discrepancia de CUIT, template
  (filas Emisor / Receptor de la tabla de comparación);
- `documentoDeInforme` → `armarCuentas` → `FinanzasCuentasComponent` (columna 'cuit', filtro de
  texto), `FinanzasAntiguedadComponent` (filtro), `armarLibroCuentas`;
- `CuentaEntidadComponent` (en la suscripción de `ngOnInit`: `informes[0]?.entidad.cuit`;
  encabezado "CUIT"; `exportar`; `registrar` y `entidadMovimiento` lo copian al snapshot
  `MovimientoFin.entidad`, que después usan Recibo / Orden de pago y los modales de Finanzas);
- `GeneradorCircuitoService.datosQr` (lo usa como emisor o receptor del QR sintético) y
  `GeneradorCobrosService.entidadDe` (demo).

**Lectores del nombre** (todos V, casi todos vía `nombreEntidadRef`): textos de log de
`crearNuevo`, `emitirBorrador`, `eliminarBorrador`, `editarDatos`, `editarInformeOp`,
`revertirEmitido`, `vincularFactura`; `VincularFacturaLiqComponent.nombreEntidad`; el método
privado `nombre(b)` de los tres listados de Facturación y de `BorradoresLiqComponent`
(columna, filtro, Swal); `LiquidacionNuevaComponent.nombreEntidad`;
`InformeLiqNuevoDetalleComponent.nombreEntidad`; `armarDocumentoLiq` (título y nombre de
archivo del Excel/PDF); `documentoDeInforme`, `resumen-finanzas.util` (pendientes por
entidad), `CuentaEntidadComponent`; los dos generadores de demo.

Por id (E): `validarInformesParaLiquidar`, `documentosAbiertosDe`, `validarDocumentoImputable`,
`FinanzasConsultaService.observarCuentaEntidad`, agrupaciones de `armarCuentas`.

El detalle del InformeLiq no muestra `entidad.cuit`: muestra `factura.cuitEmisor` /
`cuitReceptor`.

### R1-f. `condFiscal`

**Nadie decide nada con `condFiscal`.** Se carga, se persiste, se muestra y se copia en las
migraciones. El único chequeo es de existencia (`onSubmit` de los tres altas:
"Debe seleccionar una condición fiscal"). No se copia a ningún snapshot (`Ref*`, `Operacion`,
`InformeOpNuevo`, `InformeLiqNuevo`, `MovimientoFin`). No lo leen `validarFacturaContraInforme`,
ningún cálculo, Finanzas, `firestore.rules` ni functions. El generador de demo elige Factura C
para chofer por `liq.tipo`, no por `condFiscal`.

- **Escritores:** `ClienteAltaComponent`, `ChoferesAltaComponent`, `ProveedoresAltaComponent`
  (`changeCondFiscal`, con `console.log`; `onSubmit`; armado de datos); `ClienteFactoryService`,
  `ChoferFactoryService`, `ProveedorFactoryService` (copia directa de `data.condFiscal`); las
  migraciones `ClienteMigrationService`, `ChoferMigrationService`, `ProveedorMigrationService`
  (`datos.condFiscal ?? ''`). Los generadores de demo no lo escriben.
- **Lectores (todos muestran):** `ficha-entidad.component.html` (encabezados de chofer,
  proveedor y cliente; pestaña 'proveedor' del chofer de proveedor),
  `FichaChoferDatosComponent`, `FichaEmpresaDatosComponent`, `ClientesListadoComponent` y
  `ProveedoresListadoComponent` (columna 'Cond. Fiscal' oculta por defecto),
  `documento-entidades.util` (`COLUMNAS_EMPRESA`, `filaEmpresa`, `COLUMNAS_CHOFERES`,
  `armarLibroChoferes`), y los altas en modo edición.
- **Valores:** las opciones del select (ver Contradicción 2). **No hay ningún fixture, spec ni
  dato de ejemplo con un valor de `condFiscal`.** Los valores reales de Firestore no se vieron;
  por las migraciones, puede haber valores fuera de las dos opciones (no confirmado).
- **Catálogo existente, fuera de `constantes/`:** `CondicionIvaContraparte`
  (`'responsable_inscripto' | 'monotributo' | 'exento' | 'no_categorizado'`), usado por
  `ProveedorExterno.condicionIva` (select con FormControl en `ProveedorExternoAltaComponent`,
  validado en `ProveedorExternoFactoryService`). Ningún lector de negocio lo usa: no deriva la
  letra del comprobante externo, y `armarLibroProveedoresExternos` no lo exporta.

## R2 — `'facturado'` ⇒ hay factura (y al revés)

**Ningún código accede a la factura de forma insegura apoyado sólo en el estado.** No hay
`factura!`, `liq.factura!.x`, destructurings de `factura`, ni accesos `liq.factura.<campo>` sin
`?.` que no estén precedidos por un chequeo de existencia.

Comportamiento ante un `'facturado'` sin factura:

| Reacción | Dónde |
|---|---|
| **Corta con error** | `InformeLiqService.desvincularFactura` ("Inconsistencia…"). La acción 'desvincular' de `FacturacionFacturadosComponent` no mira `factura` (sólo `totalCobrado` / `totalAjustado`), así que llegaría al servicio y fallaría ahí |
| **Chequea las dos cosas y omite en silencio** | template del detalle (`@if (liq.estado === 'facturado' && liq.factura)`); `documento-liq.util`, `subtitulos`; `armarEvolucion` (`continue`; además `observarFacturadosPorFechaFactura` no lo traería) |
| **Decide por estado y cae a un fallback silencioso** | `documentoDeInforme` (antigüedad desde `fechaEmision`); `armarComprobantesCuenta` (`dias` desde emisión, `fechaFactura: null` → '—'); `filaDeInforme` (la "fecha de factura" pasa a ser la de emisión); `armarImputacion` (persiste `fechaFactura: null`, el Recibo muestra '—'); `GeneradorCobrosService.planificar`; `FacturacionFacturadosComponent` (`comprobante()` → `''`, fecha `''`, `textoValidacion` → **'Sin factura'**, contemplado explícitamente; "Ver factura" oculta) |
| **Decide por estado sin leer `factura`** | `armarMayor` (`sinFacturar = estado === 'emitido'`); `armarCuentas` / `resumirCuentaEntidad`; `validarDocumentoImputable` y `MovimientoFinService.anular` (exigen `'facturado'`); `CuentaEntidadComponent.accionesComprobante` (ajustar / cerrar) |

**Al revés (hay factura ⇒ `'facturado'`):** ningún código lo asume.

- `desvincularFactura` pone `factura` y `facturaUrl` en `null`.
- `revertirEmitido` sólo acepta `'emitido'` y no toca `factura`; como un emitido nace con
  `null` y desvincular vuelve a `null`, un revertido no tiene factura. No hay transición
  directa facturado → revertido.
- **`vincularFactura` exige estado `'emitido'` (pre-chequeo y `leerEmitido`), pero no exige
  `factura === null`:** sobre un emitido con factura (dato inconsistente) la pisaría.
- Leen la factura sin mirar el estado: `armarHistoriaComprobante` (`if (liq.factura)`),
  `armarComprobantesCuenta.fechaFactura` (también lista revertidos y anulados),
  `fechaBaseAntiguedad`, y los getters `textoComprobante` / `fechaFactura` /
  `discrepanciasFactura` del detalle (el template sí exige el estado).
  `observarFacturadosPorFechaFactura` lo contempla en su comentario ("trae todos los estados
  que tengan factura; el que llama filtra 'facturado'").

**Fixtures que ya violan "facturado ⇒ factura":** `finanzas.util.spec.ts`
(`informeFacturado`) y `movimiento-fin.util.spec.ts` (`informe()`), con estado `'facturado'` y
sin `factura`.

**Reglas:** `informesLiq` y `facturasVinculadas` no validan campos, estado ni el par
estado/factura.

## R3 — Qué rompe el compilador

**Medido**, no razonado. Método: worktree descartable en el scratchpad sobre `HEAD`, con
`node_modules` enlazado y `src/environments/version.ts` copiado (no está versionado). Se
corrieron `npx tsc -p tsconfig.app.json --noEmit`, `npx tsc -p tsconfig.spec.json --noEmit` y
`npx ngc -p tsconfig.app.json --noEmit` (este último para los templates, con
`strictTemplates`). Línea base: los tres en cero errores. Después de cada escenario, el worktree
se revirtió y se eliminó; el árbol de trabajo del repo no se tocó.

`npx tsc --noEmit` a secas no sirve como medida: el `tsconfig.json` raíz no declara `files` ni
`include`.

**Hallazgo de método:** `ngc` no reporta los errores de template mientras haya errores de
TypeScript. Los tres errores de template del escenario (a) aparecieron recién después de
neutralizar los errores TS con casts en el worktree. Una corrida de verificación que muestre
sólo errores TS no dice nada sobre los templates.

### (a) `FacturaElectronicaLiq` como unión discriminada

Forma probada: una base común (`fecha`, `importe`, `validacion`, `vinculadaPor`,
`fechaVinculacion`) y dos miembros discriminados por `origen`:
`'qr' | 'manual'` con todos los campos actuales, y `'sinComprobante'` sin `cae`, `qrData`,
`tipoComprobante`, `puntoVenta`, `numero`, `cuitEmisor` ni `cuitReceptor`. Se usó `origen` como
discriminante para no fabricar errores artificiales en los constructores existentes
(`facturaDesdeQr` ya escribe `origen: 'qr'`); con un discriminante nuevo y obligatorio
sumarían errores en `facturaDesdeQr` y en los fixtures.

**14 errores, en 6 archivos** (los de `tsconfig.spec.json` son los mismos 11 de la app: ningún
spec ni fixture suma errores, porque construyen la factura parcial con cast):

| Archivo | Dónde | Errores |
|---|---|---|
| `shared/utils/factura-electronica.util.ts` | firma de `claveComprobante` (`Pick<…, 'cuitEmisor' \| 'puntoVenta' \| 'tipoComprobante' \| 'numero'>`) | 1 (TS2344) |
| ídem | firma de `numeroComprobante` (`Pick<…, 'puntoVenta' \| 'numero'>`) | 1 (TS2344) |
| `servicios/informes-liq/informe-liq.service.ts` | `desvincularFactura`: `claveComprobante(liq.factura)`, `liq.factura.tipoComprobante`, `numeroComprobante(liq.factura)` | 3 |
| `raiz/nueva-facturacion/facturados/facturacion-facturados.component.ts` | `comprobante` | 2 |
| `shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component.ts` | getter `textoComprobante` | 2 |
| `shared/utils/documento-liq.util.ts` | `subtitulos` | 2 |
| `shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component.html` | bloque `@if (liq.estado === 'facturado' && liq.factura)`: `liq.factura.cae`, `.cuitEmisor`, `.cuitReceptor` | 3 (sólo visibles con los TS resueltos) |

Los dos TS2344 de las firmas dependen de cómo se escriba el `Pick` (sobre la unión o sobre el
miembro con comprobante): si apuntan al miembro, desaparecen de ahí y aparecen en los callers.

**Lo que el compilador no marca:** todo lector de `fecha`, `importe` o `validacion` (campos de
la base común) compila igual: `fechaBaseAntiguedad`, `armarHistoriaComprobante`,
`armarImputacion`, `armarEvolucion`, `observarFacturadosPorFechaFactura`, `textoValidacion`,
`discrepanciasFactura`. Tampoco marca que `vincularFactura` / `facturasVinculadas` /
`desvincularFactura` dependen de que exista una clave (`cuitEmisor`, `puntoVenta`,
`tipoComprobante`, `numero`) para el índice de unicidad.

### (b) un valor nuevo en `InformeLiqNuevo['estado']`

Valor probado: `'estadoNuevoExp'`. **3 errores, en 3 archivos**, todos `Record` exhaustivos
(los mismos en app y specs; ninguno de template):

| Archivo | Constante |
|---|---|
| `raiz/finanzas-nueva/cuenta-entidad/cuenta-entidad.component.ts` | `ETIQUETA_ESTADO` |
| `shared/utils/cuenta-entidad.util.ts` | `APORTA_A_TOTALES` |
| `shared/utils/exportacion-finanzas.util.ts` | `ETIQUETA_ESTADO_LIQ` |

Todo lo demás que decide por estado compila sin aviso: comparaciones `=== 'facturado'` /
`=== 'emitido'` (R2), las listas pasadas a `InformeLiqConsultaService.observarPorEstado` y a la
consulta por varios estados, `leerEmitido`, `validarDocumentoImputable`, y la lista literal de
estados del spec `movimiento-fin.util.spec.ts`.

### Inventario de exhaustivos

- **Indexados por `InformeLiqNuevo['estado']`:** sólo los tres de (b). No hay `switch` con
  `satisfies never` sobre el estado.
- **Indexados por el tipo de la factura:** ninguno. `TIPOS_COMPROBANTE` es un array (no
  exhaustivo); `descripcionTipoComprobante` lo recorre. `ETIQUETA_TIPO_COMPROBANTE_EXTERNO`
  (`Record<TipoComprobanteExterno, string>`) es de comprobantes externos.
- **`switch` con `satisfies never` / `never` del dominio Finanzas** (no indexados por estado ni
  por factura, sino por tipo de documento, contraparte o reversión; se listan porque son los
  que avisarían si el InformeLiq se partiera en otro tipo de documento):
  `FinanzasConsultaService.observarMovimientosPorFecha`; `MovimientoFinService.leerDocumento`,
  `.saldoDocumento`, `.imputarDocumento`; `documentosAbiertosDe`; `esEntidadLiq`
  (finanzas.util); `esDocumentoConDeuda`, `sentidoDeDocumento`, `validarDocumentoImputable`,
  `numeroDeDocumento`, `repartirReversiones` (movimiento-fin.util).

## R4 — `main` (producción) contra `refactor`

Sólo lectura con `git show main:…` / `git grep main`.

- **Sí existe un camino de vinculación en `main`, y dos módulos ruteados.**
  `raiz-routing.module.ts` de `main` carga `facturacion` (`FacturacionModule`) y
  `nueva-facturacion` (`NuevaFacturacionModule`).
  - `raiz/nueva-facturacion/facturacion-listado/facturacion-listado.component.ts`,
    `vincularFacElec`: abre `ModalVincularFacturaComponent`; con resultado, pone
    `estado = "facturado"`, sube el PDF a Supabase (`SupabaseStorageService.uploadFactura`,
    nombre `${numeroInterno}_${Date.now()}.pdf`), guarda `facturaUrl` y persiste el informe
    entero en `resumenLiq` con `storageService.updateItem(…, "VINCULAR FACTURA", …)`.
    `verPdf` usa `verFactura` (URL firmada de 60 s).
  - Copia vieja con el mismo flujo en `raiz/facturacion/facturacion-listado/` y
    `raiz/facturacion/modales/modal-vincular-factura/`.
- **Validación en `main`:** `ModalVincularFacturaComponent.validarFacturaConInforme`:
  `|factura.importe − informe.valores.total| < 0.01` y CUIT (receptor `nroDocRec` para cliente,
  emisor `cuit` para el resto). No valida tipo de comprobante, fecha ni unicidad. No bloquea:
  ante falla, Swal y confirmación. El chequeo `form.invalid` de `guardar()` está comentado. Si
  el QR no se lee, se vincula sólo el PDF.
- **El total de `main` ya trae los ajustes, y eso alimenta la validación.**
  `LiquidacionBuilderService.calcularValores` (llamado por `construirInforme`) suma
  `descuentoTotal` (la suma de `descuentos[].valor`) al total; `InformeLiqDetalleComponent`
  (`openModalDescuentos` → `actualizarInformeLiq`) recalcula
  `valores.total = Σ informeOp.valores.total + descuentoTotal` y persiste en `resumenLiq`. El
  ajuste se **suma**: para bajar el total el valor tiene que cargarse negativo; no se encontró
  validación de signo en `DescuentosComponent.agregarDescuento`.
- **Forma de las facturas históricas en `main`.** `InformeLiq` (`interfaces/informe-liq.ts`)
  declara `factura?: FacturaQR` (`cuit`, `nroDocRec`, `cae`, `numero`, `puntoVenta`,
  `tipoComprobante: string`, `fecha`, `importe`, `qrData?`) y `facturaUrl?: string`. **Pero lo
  que se persiste no es esa forma:** `ModalVincularFacturaComponent.cargarDesdeQR` asigna
  `this.informeLiq.factura = datosFactura`, de tipo `FacturaQRData`
  (`cuit`, `ptoVta: number`, `tipoCmp: number`, `nroCmp: number`, `fecha`, `codAut`, `importe`,
  `nroDocRec`, `qrData`). Es decir: **sí hay tipo de comprobante guardado, como `tipoCmp`
  numérico** (código AFIP), y el CAE como `codAut`; los campos declarados `cae`, `numero`,
  `puntoVenta`, `tipoComprobante` no se pueblan. Inferido del código, no visto en datos.
- **Dónde viven:** metadatos en Firestore `/Vantruck/datos/resumenLiq` (`factura`,
  `facturaUrl` = sólo el nombre del archivo); PDF en el bucket `facturas` de Supabase Storage
  (sin tablas). El proyecto de Supabase activo en `main` es el marcado `//DEMO` (Contradicción
  3).
- **Colecciones viejas de factura** referenciadas en `main` (`StorageService`): `resumenLiq`,
  `resumenLiqClientes/Choferes/Proveedores`, `facturaCliente/Chofer/Proveedor`,
  `facturaOpCliente/…`, `facOpLiq…`. Las formas viejas de liquidación
  (`migrar-datos.component.ts`) no tienen tipo de comprobante ni CAE, y la migración a
  `InformeLiq` crea `entidad.cuit: 0` (la validación de CUIT de esos informes fallaría
  siempre).
- **Diferencia con `refactor`:** en `refactor` no queda Supabase (`git grep` sobre `src` y
  `package.json`: sin resultados); el PDF va a Firebase Storage `facturas/{idInfLiq}`.
  `vincularFactura`, `validarFacturaContraInforme` y `facturasVinculadas` no existen en `main`;
  `FacturaQrService` existe en las dos. El criterio de validación es el mismo en las dos ramas
  (importe contra `valores.total`, CUIT por lado).

## R5 — Acoplamiento del precedente

**Imports.**

- `comprobante-externo.util.ts`: de `interfaces/comprobante-externo` (`ComprobanteExterno`,
  `EstadoFinancieroComprobante`, `LineaImpuesto`, `TipoComprobanteExterno`,
  `ValoresComprobante`, `ValoresFinancierosComprobante`) y de `finanzas.util` (`esCero`,
  `importesIguales`, `redondear2`, `TOLERANCIA_IMPORTE`).
- `comprobante-externo-form.util.ts`: de `interfaces/comprobante-externo` (`ALICUOTAS_IVA`
  —valor—, `ComprobanteExterno`, `EstadoFinancieroComprobante`, `NaturalezaComprobante`,
  `TipoComprobanteExterno`, `TipoImpuesto`, `ValoresComprobante`), `interfaces/movimiento-fin`
  (`SentidoFin`), `interfaces/proveedor-externo` (`PeriodicidadProveedorExterno`,
  `ProveedorExterno`), `FormatearValorPipe`, `comprobante-externo.util`
  (`TIPOS_COMPROBANTE_FISCALES`, `sumaDeValores`, `tieneImportesAplicados`),
  `datos-empresa.util` (`formatearCuit`), `fecha.util` (`esFechaNegocio`) y `finanzas.util`
  (`importesIguales`, `redondear2`).

Importar cualquiera de los dos archivos trae como dependencia de módulo a
`interfaces/comprobante-externo` y a `finanzas.util` (el segundo, además, a `movimiento-fin`,
`proveedor-externo` y `FormatearValorPipe`).

**Las ocho funciones:**

| Función | Archivo | Firma | ¿Llamable sin ComprobanteExterno ni Finanzas? |
|---|---|---|---|
| `sumaDeValores` | `comprobante-externo.util` | `(v: Pick<ValoresComprobante, 'neto' \| 'impuestos'>) => number` | Lógica neutra; el tipo vive en `interfaces/comprobante-externo` |
| `rechazoTotales` | `comprobante-externo.util` | `(v: ValoresComprobante) => string \| null` | Lógica neutra; usa `importesIguales` / `redondear2` de **finanzas.util** |
| `cuadreTotales` | `comprobante-externo-form.util` | `(v: ValoresComprobante) => CuadreTotales` | Lógica neutra; finanzas.util y `FormatearValorPipe` a nivel de módulo; mensajes hablan de "el total de la factura" |
| `avisoAlicuotaIva` | `comprobante-externo-form.util` | `(v: ValoresComprobante) => string \| null` | Lógica neutra (lee `LineaImpuesto.tipo === 'iva'`, no el tipo de comprobante); usa `ALICUOTAS_IVA` e `importesIguales` |
| `valoresDelFormulario` | `comprobante-externo-form.util` | `(v: ValoresForm) => ValoresComprobante` | Lógica neutra (`ValoresForm`, `LineaImpuestoForm` en el mismo archivo) |
| `reglasIdentificacion` | `comprobante-externo-form.util` | `(tipo: TipoComprobanteExterno) => ReglasIdentificacion` | **No**: parámetro `TipoComprobanteExterno`, usa `TIPOS_COMPROBANTE_FISCALES` y compara con `'sinComprobante'` |
| `modoAlicuota` | `comprobante-externo-form.util` | `(tipo: TipoImpuesto) => ModoAlicuota` | Lógica neutra |
| `llevaDetalle` | `comprobante-externo-form.util` | `(tipo: TipoImpuesto) => boolean` | Lógica neutra |

Siete de las ocho no leen nada propio del comprobante externo (`tipoComprobante`, `categoria`,
`'sinComprobante'`), pero **ninguna se puede llamar hoy sin importar el archivo que las
contiene**, y con él `interfaces/comprobante-externo` y `finanzas.util`. Sólo
`reglasIdentificacion` está atada al comprobante por su lógica. En los mismos archivos hay
funciones atadas (`TIPOS_COMPROBANTE_FISCALES`, `buscarDuplicado`, `rechazoAnulacion`,
`controlesBloqueados`, `filtrarComprobantes`) y neutras que no se pidieron (`valoresIguales`,
`lineasIguales`).

**Tipos y constantes fiscales.** Definidos en `interfaces/comprobante-externo.ts`:

```ts
export interface ValoresComprobante { neto: number; impuestos: LineaImpuesto[]; total: number; }
export interface LineaImpuesto { tipo: TipoImpuesto; detalle: string; alicuota: number | null; importe: number; }
export type TipoImpuesto =
  | 'iva' | 'percepcionIva' | 'percepcionIibb' | 'itc' | 'co2' | 'sellos' | 'tasaMunicipal' | 'otro';
export const ETIQUETA_TIPO_IMPUESTO: Readonly<Record<TipoImpuesto, string>> = { … };
export const ALICUOTAS_IVA: readonly number[] = [0, 2.5, 5, 10.5, 21, 27];
```

Los importan: `comprobante-externo.util.ts`, `comprobante-externo-form.util.ts`,
`ComprobanteExternoFactoryService` (`valoresDe`, `valoresValidos`, `validarLinea`,
`ComprobanteExternoFormData`; el import de `LineaImpuesto` ahí no se confirmó leyendo el bloque
entero), `ComprobanteExternoAltaComponent` y dos specs
(`comprobante-externo-alta.component.spec.ts`,
`comprobante-externo-factory.service.spec.ts`). `functions/` no los importa
(`test-comprobantes-externos-rules.mjs` escribe un literal de `valores`).

Moverlos a un archivo compartido: los seis archivos de arriba más
`interfaces/comprobante-externo.ts`; con un re-export desde `interfaces/comprobante-externo.ts`
no hace falta tocar ningún importador.

**Documentos guardados: no se ven afectados.** `comprobantesExternos` no tiene converter ni
`toFirestore`; `ComprobanteExternoService.crear` persiste el objeto del factory menos
`idComprobante` (`commitBatch`), `editar` escribe campos parciales en `commitEnTransaccion`, y
`ComprobanteExternoFactoryService.valoresDe` arma un literal plano. No hay campo con el nombre
del tipo, ni discriminante, ni versión de esquema; el único `tipo` persistido es el de cada
`LineaImpuesto`, que un movimiento de archivo no toca.

**El bloque fiscal de la UI está embebido**, no es reusable: vive en
`ComprobanteExternoAltaComponent` (`raiz/finanzas-nueva/modales/comprobante-externo-alta/`;
modal `NgbActiveModal`, `standalone: false`, único `@Input() fromParent`, sin `@Output` ni
`ControlValueAccessor`). Depende del FormGroup raíz `form` (controles `neto`,
`impuestos: FormArray`, `total`, validador de grupo `puntoVentaConNumero`). Template: sección
`<!-- Bloque fiscal -->` (`neto`, `formArrayName="impuestos"` con tipo / detalle / alícuota /
importe, `total`, el div `.cuadre`, la alerta `avisoIva`). Miembros: getters `impuestos`,
`cuadre` (`cuadreTotales(valoresDelFormulario(form.getRawValue()))`), `avisoIva`;
`modoAlicuotaDe`, `lineaConError`, `agregarLinea`, `quitarLinea`, `crearLinea`,
`aplicarModoLinea`, `armarDatos`, `llevaDetalle`. Como los getters leen `form.getRawValue()`
entero, el bloque no tiene un FormGroup propio separable; el bloqueo de esos controles viene de
`controlesBloqueados`.

## R6 — La red de tests

**Medido en el árbol** (HEAD `0550a510`, árbol limpio):

- `npm run test:ci`: **742 tests, 742 SUCCESS**, exit 0.
- `npm run build:demo`: exit 0, **9 advertencias**: 8 de template (NG8107 en
  `ChoferesAltaComponent` ×3, `ProveedoresListadoComponent`, `TarifasEspecialComponent`,
  `TarifasPersonalizadaComponent`; NG8102 en `BajaObjetoComponent` y `TablaGenericaComponent`)
  y 1 de CommonJS (`jspdf` depende de `html2canvas`). Ninguna en el camino de este frente.

**Cobertura de las piezas del camino:**

| Pieza | Spec |
|---|---|
| `InformeLiqService` (vincular, desvincular, todos los orquestadores) | **No existe `informe-liq.service.spec.ts`.** El único spec que lo inyecta, `movimiento-fin.service.spec.ts`, lo reemplaza con un stub (`agregarEscrituraInformeLiqParcial`) |
| `InformeLiqFactoryService` | No |
| `VincularFacturaLiqComponent`, `FacturaQrService` | No |
| `factura-electronica.util.ts` (`validarFacturaContraInforme`, `claveComprobante`, `claveComprobanteQr`, `facturaDesdeQr`, `decodificarQrAfip`) | **No, ni directo ni indirecto** |
| Listados de `raiz/nueva-facturacion` | No |
| `LiquidacionExportService`, `documento-liq.util` y los demás `documento-*` | No |
| `documentos-imputables.util` (`documentosAbiertosDe`, `filaDeInforme`) | No |
| `cuentas-finanzas.util` | Sí (`cuentas-finanzas.util.spec.ts`) |
| `cuenta-entidad.util` | Sin spec propio; cubierto desde `cuentas-finanzas.util.spec.ts`, `finanzas.util.spec.ts` y `exportacion-finanzas.util.spec.ts` |
| `finanzas.util` | Sí |
| `comprobante-externo.util`, `comprobante-externo-form.util` | Sí |

**`errorTotalLiq`:** confirmado que ningún spec recorre sus cuatro llamadas de
`InformeLiqService` ni las dos réplicas de UI. Sólo hay llamada directa en
`finanzas.util.spec.ts`, describe "finanzas.util — errorTotalLiq (CF-8)" (total positivo y
cero válidos; negativo rechazado con el importe en el mensaje; tolerancia de medio centavo).

**Antigüedad:** `fechaBaseAntiguedad` no se llama directo en ningún spec. La cubre
indirectamente `cuentas-finanzas.util.spec.ts` (describe "Cuentas — no regresión para clientes
y choferes (B6)": `armarCuentas` campo por campo contra `cuentas-no-regresion.esperado.json`;
"Antigüedad: estado y marca de críticas…"; filas de Comprobantes con `dias`; resumen de la
cuenta). El fixture `informe()` pone `factura.fecha` distinta de `fechaEmision` e incluye
emitidos sin factura, así que la rama `factura?.fecha` y la caída a `fechaEmision` quedan
ejercitadas. La rama `?? fechaCreacion` no (los borradores no entran a la cuenta; no
confirmado). Las otras dos vías (`filaDeInforme`, `GeneradorCobrosService.planificar`) no
tienen spec.

**Las tres zonas sin red de la deuda de CLAUDE.md, contra el camino de R1:**

- **(a) Cadena de fórmulas de `ExcelTabularService`: la toca.** Los tres listados de Facturación
  descargan con `LiquidacionExportService.descargar` → `armarDocumentoLiq` →
  `ExcelTabularService.generar`, que escribe el pie con fórmulas (Subtotal `SUM`, Total =
  subtotal + ajustes) a partir del `pie` de `documento-liq.util` (`v.total`). El subtítulo de
  la factura (`subtitulos`) no lleva fórmula. Un cambio en el pie de la liquidación (por
  ejemplo, neto / impuestos / total facturado) pasaría por ahí sin que ningún test avise.
- **(b) Orden intradía del Mayor: no la toca por la factura.** `armarMayor` ordena por
  `fechaEmision ?? fechaCreacion`, no por `factura.fecha` ni por `fechaBaseAntiguedad`. Sí lee
  el total (`normalizarValoresFinancieros(…, valores.total).total`), pero la laguna del fixture
  es de orden, no de importe.
- **(c) Invariante del saldo escrito dos veces: lo toca indirectamente.** `saldoDe` y
  `aplicarImporte` no leen `valores.total`, pero lo reciben como `vf.total` (copiado en la
  creación y en los recálculos del factory) o como fallback de `normalizarValoresFinancieros`,
  y `MovimientoFinService` imputa y revierte con `aplicarImporte` sobre ese `vf`. Si el importe
  de la deuda deja de ser `valores.total`, las dos copias tienen que seguir coincidiendo. Las
  dos copias sí tienen red (cuatro tests en el describe "finanzas.util — invariante del saldo
  (saldoDe y aplicarImporte)"); lo que no tiene red es quién calcula `vf.total`
  (`InformeLiqFactoryService`, sin spec).

## Colecciones de Firestore involucradas

| Colección | Forma relevante | Escribe | Lee |
|---|---|---|---|
| `informesLiq` | `factura`, `facturaUrl`, `estado`, `valores`, `valoresFinancieros`, `entidad` | `InformeLiqService` (todos los orquestadores), `MovimientoFinService` (`valoresFinancieros`, `estadoFinanciero` por escritura parcial) | Facturación, Liquidación, Finanzas, generadores de demo |
| `facturasVinculadas` | `{ idInfLiq, numeroInterno, fechaVinculacion }`, id = `claveComprobante` | `vincularFactura`, `desvincularFactura`, `LimpiezaDemoService.limpiar` | `vincularFactura`, `InformeLiqConsultaService.obtenerFacturaVinculada` |
| `movimientosFin` | `ImputacionFin.fechaFactura` y `totalDocumento`, snapshot congelado de la factura y del total | `MovimientoFinService` (vía `armarImputacion`) | detalle de movimiento, Recibo / Orden de pago |
| `registroLog` | diff de FACTURAR / DESVINCULAR con la `factura` entera (`qrData` incluido) | `LogRegistroService.agregarAlBatch` | Registro de actividad |
| Storage `facturas/{idInfLiq}/…` | PDF | `vincularFactura` (y compensación si falla) | `obtenerUrlFactura`; queda después de desvincular |
| `comprobantesExternos` | `valores: ValoresComprobante` | `ComprobanteExternoService` | Finanzas (R5) |

## Dependencias con otros módulos

- **Finanzas** depende de `factura.fecha` (antigüedad, días, evolución, snapshot de
  imputación), de `estado === 'facturado'` (puerta de imputación y anulación) y de
  `valores.total` vía `valoresFinancieros.total` (toda la deuda). Es el consumidor más grande
  del eje que el frente tocaría.
- **Liquidación** escribe `valores.total` y `factura: null`; el Excel/PDF de la liquidación lee
  la factura en el subtítulo y `valores.total` en el pie.
- **Registro de actividad** guarda copias de la factura en el log (forma histórica congelada en
  `registroLog`).
- **Herramientas de demo:** `GeneradorCircuitoService` fabrica facturas con
  `importe = valores.total` y letra por `liq.tipo`; `GeneradorCobrosService` lee la fecha de la
  factura; `LimpiezaDemoService` vacía `facturasVinculadas`.
- **Modelo viejo (`main`):** `resumenLiq` con `factura` en forma `FacturaQRData` y PDF en
  Supabase; refactor no lo lee.

## Inconsistencias y deuda detectada

- `vincularFactura` no exige `factura === null` (sólo estado `'emitido'`).
- `origen` y `qrData` se escriben y no tienen lectores; `factura.importe` no lo suma ni compara
  nadie.
- `ImputacionFin.fechaFactura` y `ImputacionFin.totalDocumento` son copias persistidas en
  `movimientosFin`: un cambio de semántica de la factura o del total no las alcanza.
- `registroLog` guarda la factura entera con la forma actual.
- `GeneradorCircuitoService.datosQr` fabrica Factura A con `importe = valores.total`, y elige
  la letra por `liq.tipo` (chofer → C, resto → A), no por `condFiscal`.
- Fixtures `'facturado'` sin `factura` en `finanzas.util.spec.ts` y
  `movimiento-fin.util.spec.ts`; los que traen factura asumen `factura.importe == valores.total`.
- `documentosAbiertosDe` mezcla en la misma columna `total` el total con impuestos del
  comprobante externo y el neto del InformeLiq.
- `InformeLiqService.editarInformeOp` reescribe `valoresFinancieros.total` y `saldo` sin
  recalcular `estadoFinanciero` (en borrador o emitido no hay cobros; no se confirmó si
  importa).
- `condFiscal`: el select de los altas no está ligado a un FormControl y `changeCondFiscal`
  deja un `console.log` en los tres componentes.
- `FacturaQrService.decodificarQRdesdePDF` conserva el `console.log` del texto del QR (deuda ya
  registrada en `modulo-facturacion`).
- `main`: la interfaz `FacturaQR` no describe lo que se persiste (`FacturaQRData`).
- `ngc` oculta los errores de template mientras haya errores TS (ver R3).

## Preguntas abiertas

1. Valores reales de `condFiscal` en demo y en Vantruck: ¿hay valores fuera de las dos opciones
   del select (por ejemplo, los "Autónomo" comentados o textos migrados)?
2. Qué proyecto de Supabase contiene los PDF de Vantruck (el código de `main` apunta al de
   demo).
3. Si los documentos de `resumenLiq` en Vantruck tienen `factura` con la forma `FacturaQRData`
   (`tipoCmp`, `codAut`), como indica el código de `main`, y cuántos la tienen.
4. Si los descuentos históricos de `main` se cargaron con signo negativo.
5. Cuántas facturas vinculadas hay hoy en demo y cuántas las fabricó el generador
   (`importeOk: true` con Factura A) frente a vinculaciones manuales.
6. Si la rama `modo === 'facturacion'` de `BajaObjetoComponent` está muerta (no se encontró
   quien la abra).
7. Qué pasa con `cuitOk` cuando `entidad.cuit` es `0` (chofer pendiente o informe migrado):
   inferido `false`, no probado.
