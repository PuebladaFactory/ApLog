---
name: modulo-liquidacion
description: Liquidación de ApLog sobre InformeLiqNuevo (colección informesLiq, InformeLiqService, InformeLiqFactoryService) — borradores, emisión y edición de liquidaciones, escritura con commitEnTransaccion, log, la UI de raiz/liquidacion y las columnas (etiquetaColumna). Leer antes de trabajar sobre liquidaciones, informes de liquidación o sus borradores.
---

## Frente Liquidación — InformeLiqNuevo (Septiembre 2026)

Camino nuevo de liquidación, PARALELO al viejo: `InformeLiq` / `resumenLiq` /
`proforma` / `LiquidacionService` / `LiquidacionBuilderService` no se tocaron
y se retiran en un frente aparte. En demo se arrancó de cero (sin migrar
datos). Vantruck tendrá su propio frente de migración. Diseño completo y
decisiones: doc de proyecto `claude/diseno-informe-liq-nuevo.md`.

### Modelo
- `interfaces/informe-liq-nuevo.ts` → `InformeLiqNuevo`, colección `informesLiq`
  (`firestore.rules`: módulo `finanzas`). `idInfLiq` = doc id, patrón ConId (no
  se persiste; se agrega al leer).
- `estado`: 'borrador' (ex proforma, `numeroInterno` null) | 'emitido' |
  'facturado' | 'revertido' | 'anulado'. 'facturado' y 'revertido' los escribe
  Facturación; 'anulado' está reservado sin escritor (ver la skill `modulo-facturacion`).
- `entidad`: snapshot `RefCliente | RefChofer | RefProveedor`.
- `periodo: {anio, mes 1-12, tramo 'mes'|'1q'|'2q'}`. Una liquidación no mezcla
  meses. El período no se edita en un borrador.
- `informesOp: string[]` (idInfOp). Hace falta porque una transacción no puede
  hacer queries: es la lista de refs a releer dentro de la tx. En la UI el
  detalle lee con `where('idInfLiq','==',id)` sobre `informesOp`. La
  composición de un borrador no se edita (para cambiarla: eliminar y rearmar).
- `valores` (`ValoresLiq`): los cuatro totales base de este lado,
  `descuentoTotal`, `total` (= los cuatro + `descuentoTotal`,
  `InformeLiqFactoryService.recalcularTotal`) y `totalContraParte`
  (informativo, no entra en el total). `descuentos` (ajustes, +/-),
  `columnas: string[]` (nombres persistidos; ver "Columnas"),
  `observaciones`.
- **El `total` es el único importe de la liquidación, y es la base
  imponible.** Los InformeLiq son todos sin IVA: el IVA lo resuelve la factura,
  del lado de la razón social. También es lo que se cobra o se paga: un
  anticipo no se descuenta en la liquidación, se imputa en Finanzas sobre la
  liquidación facturada (skill `modulo-finanzas`, "Anticipos y préstamos").
  **No hay gesto de compensación en Liquidación** (lo retiró el frente
  compensaciones fuera de las liquidaciones, 2026-12): no existen el modal
  de compensaciones, `InformeLiqNuevo.compensaciones`,
  `DatosLiquidacion.compensaciones` ni `CambiosDatosLiq.compensaciones`.
- **`ValoresLiq` no tiene `neto` ni `totalCompensaciones`, y el nombre `neto`
  está reservado.** El frente futuro de factura A/C y razones sociales va a
  necesitar un `neto` (base imponible), un `iva` y un total facturado; un
  `neto` que significara otra cosa (antes: total − compensaciones) se habría
  reusado por el nombre. Hoy no hace falta: el `total` ya *es* la base
  imponible. Un campo nuevo llamado `neto` sólo con ese significado (CF-3 y
  CF-4 de `docs/disenos/compensaciones-fuera-de-liquidacion.md`).
- `valoresFinancieros` / `estadoFinanciero`: los mantiene Finanzas (cobros,
  pagos, imputación de saldos y ajustes) — ver la skill `modulo-finanzas`.
- Tope: `MAX_INFORMES_OP = 150` por liquidación (presupuesto de 500
  escrituras por commit, sin chunking).

### Transiciones (InformeLiqService)
> **Estado de la operación:** qué hace cada gesto sobre `op.estado` (y sobre la baja y la
> restauración) está en la skill `modulo-operaciones`, sección "Máquina de estados de la
> operación". Esa es la fuente; esta skill no la copia.
>
> **Estado del InformeLiq** (todas las transiciones, de borrador a revertido, con sus guardas
> y el contrato con Finanzas): skill `modulo-facturacion`, sección "Máquina de estados del
> InformeLiq". La tabla de abajo es el efecto de los gestos de Liquidación sobre las demás
> entidades.

| Acción | InformeLiqNuevo | InformeOp (este lado) | Contraparte | Operación.estado |
|---|---|---|---|---|
| crearBorrador | set 'borrador' | activo → 'proforma', idInfLiq | tipo ≠ cliente: bloqueadoPorContraparte = true | proforma.<lado> = true |
| emitir (directo) | set 'emitido', número, fechaEmision | activo → 'liquidado', idInfLiq | bloqueado = false | liquidacion.<lado> = true (ciclo 'liquidada' si ambos lados) |
| emitirBorrador | mismo doc → 'emitido', número | proforma → 'liquidado' | bloqueado = false | proforma.<lado> = false, liquidacion.<lado> = true |
| eliminarBorrador | delete | proforma → 'activo', idInfLiq = null | bloqueado = false | proforma.<lado> = false |
`<lado>` = cliente | chofer (proveedor usa el flag chofer). Numeración:
misma serie LQCL/LQCH/LQPR (`NumeradorService.leerProximoNumeroInterno(tx, tipo)`).

Ediciones:
- `editarDatos(id, CambiosDatosLiq)` (descuentos/observaciones/columnas,
  borrador o emitido): recalcula `descuentoTotal`/`total`/`valoresFinancieros`
  sin pisar `totalCobrado`.
- `editarInformeOp(resultado)`: editar un InformeOp que está dentro de una
  liquidación ('proforma' en un borrador, 'liquidado' en un emitido). **Es
  transaccional** (`commitEnTransaccion`; frente editarInformeOp, diseño y
  registro en `docs/disenos/editar-informe-op-en-liquidacion.md`, decisiones
  EIL-1 a EIL-12):
  - **Relee cuatro documentos:** el InformeOp editado, el InformeLiq, la
    operación y la contraparte. **La liquidación se lee con el `idInfLiq` de
    la copia del editor**, que es la que el detalle mostraba, no con el del
    releído: con ése, la guarda G2 sería una tautología.
  - **Cinco guardas sobre lo releído, en este orden**, todas en
    `rechazoEdicionEnLiquidacion`: **G1** el InformeOp existe y sigue en
    'proforma'/'liquidado'; **G2** sigue apuntando a la misma liquidación que
    la copia; **G3** la liquidación existe y sigue en 'borrador'/'emitido', con
    rama propia si se facturó, que manda a desvincular la factura; **G4** la
    operación existe y no cambió en `CAMPOS_DE_LA_EDICION`
    (`mensajeOperacionCambio`); **G5** la contraparte sigue en el estado que
    corresponde a su modo de escritura (`syncEsperadoContraparte` y
    `mensajeContraparteCambio`, en `cierre-op.util.ts`, compartidos con
    `InformeOpService.editar`). Después, `errorTotalLiq` sobre el total
    recalculado. Un rechazo no lanza: vuelve como `Resultado` con su texto
    (los literales están en EIL-7), sin escribir nada, y pasa una vez por
    `registrarError`.
  - **Escribe con `InformeOpService.armarEscriturasEdicion`** (política
    `'porPieza'`) y le pasa **siempre `anteriores`** con lo releído (EIL-3). El
    tipo lo deja opcional, pero sin él `agregarAlBatch` lee con `getById`,
    fuera de la transacción, y nada avisa.
  - **`estado`, `idInfLiq` y `bloqueadoPorContraparte`** de los dos InformeOp
    se toman del releído (`tomarDelInformeReleido`, EIL-5): el armador los
    reescribe enteros y la copia del editor puede tenerlos viejos. Sin esto, un
    borrador emitido con el editor abierto dejaba su InformeOp en 'proforma'.
  - **El InformeLiq propio se recalcula por valor absoluto sobre el releído:**
    el delta es editado − InformeOp **releído**, no la copia. El
    `totalContraParte` del InformeLiq de la **contraparte**, que no se relee,
    sigue yendo por `increment` (lo arma el armador; frente vigencia de
    tarifas, bloque 2).
  - **`estadoFinanciero` se deriva sólo con la liquidación en 'emitido'**
    (`estadoFinancieroDe(vf, liq.estadoFinanciero)`, EIL-8), igual que
    `editarDatos`. En 'borrador' no se escribe: ahí es un literal y lo deriva
    `emitirBorrador`. Un documento sin el campo no se rechaza (EIL-9).
  - El caller (`InformeLiqNuevoDetalleComponent.editarInformeOp`) recarga el
    detalle **también después de un rechazo** (EIL-11).
  - La operación se escribe parcial (`CAMPOS_DE_LA_EDICION_DE_INFORME_OP`).
- **Total negativo: `errorTotalLiq`** (`shared/utils/finanzas.util.ts`) es
  el **único** rechazo de una liquidación con `total` negativo (un ajuste
  negativo mayor que el servicio). La llaman los cuatro orquestadores que
  fijan o cambian el total —`crearNuevo` (los dos modos), `emitirBorrador`,
  `editarDatos` y `editarInformeOp`— y las dos réplicas de UI llaman a la
  misma función (getter `errorTotal` de `LiquidacionNuevaComponent`, que
  muestra el mensaje e impide confirmar, y el de
  `InformeLiqNuevoDetalleComponent`, que lo muestra e impide guardar). Ni `validarDatos` ni `recalcularTotal`
  rechazan un total negativo por otra vía. **Un test recorre una sola de las
  cuatro llamadas**, la de `editarInformeOp`
  (`informe-liq.service.editar-informe-op.spec.ts`, caso "errorTotalLiq: un
  total negativo rechaza sin escribir, con su texto"). **Las de `crearNuevo`,
  `emitirBorrador` y `editarDatos` siguen sin red:** `finanzas.util.spec.ts`
  prueba la función, pero si una de esas tres llamadas se borra o queda mal
  puesta no falla nada. `InformeLiqService` tiene dos specs, ninguno sobre
  esos tres caminos (`informe-liq.service.spec.ts`, vincular y desvincular;
  el de `editarInformeOp`), y su factory no tiene ninguno. Al tocar un
  orquestador, contar que `errorTotalLiq` siga apareciendo cuatro veces en
  `informe-liq.service.ts` y probar a mano en demo un ajuste negativo mayor
  que el total por cada uno de los tres caminos sin red.
- Ruteo de UI: un InformeOp 'activo' se edita en InformeOpListado
  (`InformeOpService.editar`: transaccional, relee la operación y los dos
  InformeOp, rechaza una edición concurrente —"La operación N cambió desde que la
  abriste"— y una contraparte que cambió de estado con el editor abierto, y
  actualiza el `totalContraParte` del InformeLiq de la contraparte); uno en 'proforma' solo desde Borradores →
  detalle (`InformeLiqService.editarInformeOp`); 'liquidado' → pantalla de
  emitidos de Facturación (detalle con `modulo='facturacion'`).

### Escritura: `commitEnTransaccion`
`DbFirestoreService.commitEnTransaccion<R>(armar)`: mismo contrato
EscrituraBatch[] que `commitBatch`, aplicado dentro de `runTransaction`. Ambos
comparten `aplicarEscritura(destino, e)` (WriteBatch y Transaction tienen la
misma firma set/update/delete). Reglas:
- `armar` es PURA: Firestore puede reintentarla. Rearma el array en cada
  intento, sin efectos laterales.
- Todas las lecturas protegidas van por `leerEnTransaccion` (tx.get). Las
  escrituras se aplican recién cuando `armar` termina: lecturas antes que
  escrituras por construcción.
- Sin chunking (rompe la atomicidad); límite 500 escrituras.
- Todo `InformeLiqService` escribe con `commitEnTransaccion`: crear, emitir,
  eliminar, revertir, vincular y desvincular, y también las dos ediciones
  (leen fresco, verifican estados, reservan número). **Ya no usa
  `commitBatch` en ningún lado:** la última edición que lo hacía,
  `editarInformeOp`, pasó a transacción en el frente editarInformeOp.
  `lockLiquidacion` no se usa en el camino nuevo.
Helpers síncronos en el servicio dueño, divididos por mecanismo:
`agregarEscrituraInformeLiqCompleto` / `Parcial` / `agregarEliminacionInformeLiq`,
`OperacionFactoryService.agregarEscrituraOperacionParcial` (dot-notation sobre
`estado.*`).

### Log
- Un registro por InformeLiq, no por InformeOp: ALTA (borrador), EMITIR
  (emisión directa con `anterior = null`, y emitirBorrador con diff), BAJA
  (eliminar borrador), EDITAR (con diff).
- AccionLog suma 'CERRAR' (`OperacionService.cerrarOperacion`) y 'EMITIR'.
  `LogRegistroService.agregarAlBatch(..., anterior?)` calcula diff en
  EDITAR | EMITIR.
- `diffParcial`: diff para escrituras parciales en dot-notation (antes el diff
  de 'actualizar' salía roto).
- Igualdad de valores en diffs y en "hay cambios" de UI: `igualesPorContenido`
  (`shared/utils/igualdad.util.ts`), serialización con claves ordenadas.
  **No usar JSON.stringify para comparar objetos leídos de Firestore:**
  Firestore no preserva el orden de las claves de un map, y eso producía
  diffs falsos y "cambios sin guardar" fantasma.
- `cerrarOperacion` ya no persiste `idInfOp` en el body de la operación (generaba un diff
  falso `idInfOp → null`).

### UI (raiz/liquidacion)
- `LiqGralComponent`: pestañas Informes (`liquidacion/informes`), Borradores
  (`liquidacion/borradores`) y Anulados (`liquidacion/anulados`). Las del
  modelo viejo quedan comentadas. El calendario se oculta en Borradores.
- `InformeOpListadoComponent`: resumen por entidad + detalle expandible.
  "Liquidar" por fila (`liquidaciones.liquidar`) abre `LiquidacionNuevaComponent`.
  El lápiz aparece solo en activo y no bloqueado. Badges de estado y de
  "Bloqueado". Filas en proforma o bloqueadas atenuadas (`.isDisabled`).
  Columnas: "Total a Cobrar/Pagar" (monto propio) y "Contraparte a
  Pagar/Cobrar" (Σ contraParte.monto). Orden por encabezado con ícono. El
  orden se conserva entre emisiones del listener. La expansión va por id de
  entidad.
- `LiquidacionNuevaComponent` (modal): mes/año/tramo → preselección automática,
  en la que solo se puede desmarcar. Alertas arriba y repetidas en la
  confirmación, ajustes (verde ≥0 / rojo <0), observaciones, columnas (la
  tabla se arma con las seleccionadas). Devuelve `{accion: 'emitir'|'borrador',
  datos}`. "Vista previa" (PDF en pestaña, marca VISTA PREVIA): ver
  la skill `exportacion-excel-pdf`. El pie del documento (`pie`, en
  `documento-liq.util.ts`) termina en el Total: Subtotal y una línea por
  ajuste (sólo si hay ajustes) y Total, sin ninguna línea posterior.
- `BorradoresLiqComponent`: listado en vivo (`observarBorradores`), filtro por
  tipo, búsqueda, orden por encabezado. Acciones Ver/Emitir/Eliminar.
- `InformeLiqNuevoDetalleComponent` (modal): columnas guardadas, edición de
  InformeOp vía `InformeOpEditorComponent` → `editarInformeOp`. editarDatos con
  Guardar/Descartar. Totales en vivo con badge "sin guardar". "Vista previa"
  con lo que está en pantalla (ver la skill `exportacion-excel-pdf`).
- `InformeOpAnuladosComponent`: InformeOp 'anulado' (baja de operación
  cerrada) por período/tipo, solo lectura. Muestra `anulacion`
  (motivo/usuario/fecha); "Ver" abre InformeOpDetalleComponent; "Ver en
  papelera" navega a `ajustes/papelera?evento=<idEventoPapelera>`
  (PapeleraComponent admite ese deep link: muestra solo ese evento, con
  "Ver todos").

### Columnas (`shared/utils/columnas-liquidacion.util.ts`)
`columnasPorTipo`, `tipoColumna` (texto/numero/moneda/fecha), `esColumnaMonto`,
`valorCrudoColumna` (number para montos/km, 'YYYY-MM-DD' para la fecha — única
definición de cada columna, la usan la pantalla y el Excel/PDF),
`valorColumnaInformeOp` (= crudo + formato, para pantalla), `etiquetaColumna`.
El nombre PERSISTIDO de la columna de monto propio es 'A Cobrar' para todo
tipo. `etiquetaColumna(nombre, tipo)` lo muestra como 'A Pagar' para
chofer/proveedor. Cualquier salida nueva (Excel/PDF) debe usar
`etiquetaColumna`, no el nombre crudo.
