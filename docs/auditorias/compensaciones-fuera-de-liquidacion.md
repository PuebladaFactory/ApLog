# Relevamiento — Compensaciones fuera de las liquidaciones

Relevamiento de solo lectura, rama `refactor`, 2026-11-30. No propone diseño ni bloques: dice
qué hay hoy, quién lo lee y lo escribe, qué lo protege y qué se rompe si se saca.

Fuentes leídas antes de relevar: skills `modulo-liquidacion`, `modulo-facturacion` ("Máquina de
estados del InformeLiq" y "Contrato con Finanzas"), `modulo-finanzas` y `migracion-vantruck`;
`CLAUDE.md`; `docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md` (§10.3, §10.3.1,
§10.4 y "Avance"); `docs/auditorias/reversion-informe-liq-emitido-y-ajustes.md`.

Lo de `main` salió de `git show` / `git grep` sobre la rama local `main` (último commit
`c0106e17`, 2026-11-27), no de Firebase. De producción (`pf-logistics`) no se leyó nada.

## Ubicación en la máquina de estados (antes de todo lo demás)

La compensación vive en el `InformeLiqNuevo` y sigue su máquina de estados (skill
`modulo-facturacion`, "Máquina de estados del InformeLiq"):

| Estado del informe | Qué es la compensación ahí | ¿Toca `movimientosFin`? |
|---|---|---|
| `borrador` | Una **propuesta**: `compensaciones[]`, `valores.totalCompensaciones` y `valores.neto` guardados; `valoresFinancieros.totalCompensado` = 0 | No. Se valida contra los movimientos sin reservar nada |
| `emitido` | **Aplicada**: además `totalCompensado` en el informe y una imputación `origen: 'compensacion'` en cada movimiento | Sí, en la misma transacción |
| `facturado` | Aplicada y **congelada**: el detalle no es editable en este estado, así que no se puede agregar ni quitar | No (nada la toca en este estado) |
| `revertido` | **Liberada**: las imputaciones se borran de los movimientos y `totalCompensado` vuelve a 0, pero `compensaciones[]`, `totalCompensaciones` y `neto` quedan como historia | Sí, al revertir |

La única manera de cambiar las compensaciones de un informe facturado es desvincular la
factura (vuelve a `emitido`, exige `totalCobrado === 0` y `totalAjustado === 0`), editarlas y
volver a vincular.

## Hipótesis A–I: veredicto

| | Veredicto | Matiz |
|---|---|---|
| A | **Confirmada** | Las dos caras existen y en demo están coherentes (ver §6) |
| B | **Confirmada** | `recalcularTotal` = 4 totales base + `descuentoTotal`; `aplicarCompensaciones` sólo fija `totalCompensaciones` y `neto`. `recalcularTotal` también recalcula `neto` arrastrando el `totalCompensaciones` que ya tenía |
| C | **Confirmada** | `DescuentoLiq.valor` "se SUMA al total" (comentario del tipo); `CompensacionLiq.importe` > 0 se resta sólo del neto |
| D | **Refutada en parte** | El escritor de las compensaciones es `InformeLiqService`, pero son **cinco** entradas, no cuatro: `editarInformeOp` también reescribe `valores.totalCompensaciones` y `valores.neto` y aplica `errorNeto`. Además `MovimientoFinService` reescribe el mapa `valoresFinancieros` entero (con `totalCompensado` de pasada) cada vez que imputa o anula. Detalle en §2 |
| E | **Confirmada y ampliada** | El detalle es editable en `borrador` y `emitido` con `<modulo>.editar`. Lo abren cinco pantallas, no dos (ver §2) |
| F | **Confirmada** | Entre `emitido` y `facturado` la compensación es el único camino. `imputarSaldo` también aplica un anticipo, pero exige `facturado` (`validarDocumentoImputable`) |
| G | **Confirmada** | Ni un hit en `firestore.rules`, `firestore.indexes.json` ni `functions/src`; las reglas no referencian `resource.data` ni `request.resource.data` en ningún lado |
| H | **Confirmada con corrección** | Las comisiones no leen la liquidación (`ComisionVenta.base` = "aCobrar vigente de la op"; cero hits de `informesLiq` en vendedores). `flujoDelMes` lee **más** que `fecha`, `total` y `concepto`: también `estado`, `tipo`, `entidad.tipo`, `imputaciones` (vía `esDevolucion`, que mira si imputa a otro movimiento) y `medios` (vía `retencionesDe`). Nada de eso depende del origen `'compensacion'` |
| I | **Confirmada** | Aplicada en B5a (commit `6b450aa5`); ver §8 |

---

## 1. Barrido exhaustivo de consumidores

Patrón: `compensa` (sin distinguir caja), `totalCompensaciones`, `totalCompensado`,
`valores.neto`, `netoDe`, `'compensacion'`, `MAX_COMPENSACIONES`, `compensacion.util`,
`CompensableFin`, `obtenerCompensables`, sobre `src` (`.ts`, `.html`, `.spec.ts`, fixtures,
`.json`), `functions/src`, `firestore.rules` y `firestore.indexes.json`. 50 archivos con hits.

### 1.1 Falsos positivos (no son esta compensación)

| Archivo | Por qué no cuenta |
|---|---|
| `raiz/ajustes/registro/registro.component.ts` | Comentario: "se ponía mañana para compensar" (fechas) |
| `raiz/operaciones/tablero-asignaciones/tablero-asignaciones.component.ts` | Comentario: "se compensaban dos corrimientos UTC" |
| `servicios/comprobantes-externos/comprobante-externo-factory.service.ts`, `comprobante-externo-alta.component.ts` y su spec, `informe-comprobantes-externos.util.ts` y su spec, `comprobante-externo-form.util.spec.ts`, `comprobante-externo.service.spec.ts`, `movimiento-fin.service.spec.ts`, los `neto` de `exportacion-finanzas.util.spec.ts` | `valores.neto` del **comprobante externo**: el neto fiscal (`neto + impuestos = total`), otro concepto |
| `cuentas-finanzas.util.spec.ts` (`cuenta.neto`) | El neto de la **cuenta** (suma con signo), no el de la liquidación |
| `comprobante-externo.util.ts` | Comentario: "Sin compensaciones: no hay liquidación (PE-13)" |

### 1.2 Modelo

| Archivo | Sitio | E/L | Si el campo desapareciera |
|---|---|---|---|
| `interfaces/informe-liq-nuevo.ts` | `InformeLiqNuevo.compensaciones?`, `ValoresLiq.totalCompensaciones?` / `neto?`, `CompensacionLiq`, `ValoresFinancierosLiq.totalCompensado`, `FacturaElectronicaLiq.validacion.base?` | — | Es la definición. Todos los usos tipados de abajo dejan de compilar |
| `interfaces/movimiento-fin.ts` | `OrigenImputacionFin` incluye `'compensacion'`; comentarios de `concepto` y de `fechaFactura` ("null en compensaciones") | — | Sacar el valor de la unión rompe la compilación de `compensacion.util`, `validarAnulable`, `armarHistoriaComprobante`, `DetalleMovimientoComponent.compensado` y `ETIQUETA_ORIGEN_IMPUTACION` (`movimiento-fin.util`, un `Record` por origen) |
| `interfaces/documento-tabular.ts` | `LineaPieDoc.tipo` incluye `'compensacion'` y `'neto'` | — | Rompe `documento-liq.util` (`pie`) y los dos renderers |

### 1.3 Escritores (`InformeLiqService` y su factory)

| Archivo | Método | E/L | Si desapareciera |
|---|---|---|---|
| `servicios/informes-liq/informe-liq.service.ts` | `crearNuevo` (vía `crearBorrador` / `emitir`) | **E** en `informesLiq` (documento completo, con `compensaciones`, `totalCompensaciones`, `neto`, `totalCompensado` si es emitido); **E** en `movimientosFin` sólo si es emitido | Ver §2 |
| | `emitirBorrador` | **E** en los dos | Ver §2 |
| | `editarDatos` | **E** en `informesLiq` (siempre que cambien descuentos o compensaciones); **E** en `movimientosFin` sólo en emitido y si cambian las compensaciones | Ver §2 |
| | `editarInformeOp` | **E** `valores.totalCompensaciones` y `valores.neto` (recalculados con el `totalCompensaciones` que ya tenía) y **L** para `errorNeto` | Ver §2 |
| | `revertirEmitido` | **E** `totalCompensado` = 0 (vía `valoresFinancierosRevertido`) y **E** en `movimientosFin` (`quitarCompensacion`) | Ver §2 |
| | `vincularFactura` | **L** indirecta: `validarFacturaContraInforme` acepta el neto; el texto del log FACTURAR dice "importe = neto (con compensaciones)" si `base === 'neto'` | Sin neto, la factura sólo se valida contra el total |
| | `DatosLiquidacion.compensaciones?`, `CambiosDatosLiq.compensaciones?`, `agregarEscriturasCompensacion`, `textoCompensaciones`, `leerMovimientosFin` | Tipos y helpers internos | Desaparecen con la función |
| `servicios/informes-liq/informe-liq-factory.service.ts` | `crear` (aplica compensaciones; `totalCompensado` inicial sólo en emitido), `calcularValores` (inicia `totalCompensaciones: 0, neto: 0`), `recalcularTotal` (mantiene `totalCompensaciones`, recalcula `neto`), `aplicarCompensaciones`, `valoresFinancierosConCompensado`, `valoresFinancierosRevertido`, `valoresFinancierosIniciales` | Arma lo que escribe el servicio | `recalcularTotal` y `calcularValores` siguen siendo necesarios para `total`; lo de compensación es separable |

### 1.4 Utils puros

| Archivo | Función | E/L | Si desapareciera |
|---|---|---|---|
| `shared/utils/compensacion.util.ts` | Todo el archivo: `COLECCION_MOVIMIENTOS_FIN`, `MAX_COMPENSACIONES` (20), `compensacionesDe`, `totalCompensacionesDe`, `netoDe`, `errorNeto`, `normalizarCompensaciones`, `compensadoEnInforme`, `disponibleParaInforme`, `armarCompensaciones`, `solicitudesDe`, `fijarCompensacion`, `quitarCompensacion`, `escrituraMovimientoParcial`, `ETIQUETA_CONCEPTO_COMPENSACION`, `CompensableFin`, `armarCompensables`, `totalDisponible` | Arma escrituras (E) y lecturas (L) | Archivo entero; **ojo con `errorNeto`**: hoy es también la única guarda contra un total negativo (§3) y la usan cinco sitios. `escrituraMovimientoParcial` y `COLECCION_MOVIMIENTOS_FIN` sólo los usa `InformeLiqService` para compensaciones |
| `shared/utils/finanzas.util.ts` | `saldoDe`, `normalizarValoresFinancieros`, `AcumuladoFinanciero`, `aplicarImporte`, `estadoFinancieroDe` (comentario: "las compensaciones son parte del acuerdo, no un pago") | L/arma | `totalCompensado` es uno de los tres acumulados del invariante `saldo = total − totalCompensado − totalCobrado − totalAjustado`. Sacarlo cambia la fórmula del saldo de **todos** los informes |
| `shared/utils/movimiento-fin.util.ts` | `validarAnulable` (rama de compensación), `ETIQUETA_ORIGEN_IMPUTACION.compensacion` ("Compensación en liquidación"), mensaje de `validarDatosMovimiento` para anticipos ("se compensa después") | L | Ver §3 para `validarAnulable`: es la guarda de la que depende `anular` |
| `shared/utils/cuenta-entidad.util.ts` | `FilaComprobanteCuenta.compensado` (← `vf.totalCompensado`) en `armarComprobantesCuenta`; `LineaMayor.tipo 'compensacion'` y la línea informativa por compensación en `armarMayor` (vía `compensacionesDeLiq`, copia local de `compensacionesDe`); `armarHistoriaComprobante` (etiqueta "Compensación con …", orden 0.5, y "(por el neto)" en la factura) | L | Desaparece la columna "Compensado" de la pestaña Comprobantes y del libro, las líneas grises del Mayor y los eventos de la historia. Los saldos no cambian (las líneas del Mayor son `debe: 0, haber: 0`) |
| `shared/utils/documento-liq.util.ts` | `pie`: una línea negativa por compensación y "Neto a cobrar / Neto a pagar" | L | El PDF/Excel de la liquidación deja de mostrar compensaciones y neto |
| `shared/utils/factura-electronica.util.ts` | `validarFacturaContraInforme`: `base` = `'total'` o `'neto'` | L | Una factura por el neto pasaría a discrepancia de importe |
| `shared/utils/exportacion-finanzas.util.ts` | Columna "Compensado" del libro de la cuenta; nota "Las compensaciones son informativas (no mueven el saldo)" del Mayor; `tipoLineaMayor` → 'Compensación' | L | Cambian los libros exportados (y la foto de no regresión, §5) |
| `shared/utils/resumen-finanzas.util.ts` | Alerta "Anticipos sin compensar (+60 días)": pagos vigentes con `concepto` ≠ 'normal' y `sinImputar` > 0 | L | No lee compensaciones: lee `sinImputar`. Si las compensaciones desaparecieran sin otro camino para consumir anticipos, **todo** anticipo de chofer/proveedor terminaría en esta alerta hasta que el informe se facture y se impute el saldo |

### 1.5 Consultas

| Archivo | Método | E/L | Si desapareciera |
|---|---|---|---|
| `servicios/finanzas-nueva/finanzas-consulta.service.ts` | `obtenerCompensables(entidad: {tipo: TipoEntidadLiq; id}, idInfLiq, idsActuales)` | L (movimientos con saldo + los ya compensados + borradores) | Sus dos callers son `CompensacionesLiqComponent.ngOnInit` y `LiquidacionNuevaComponent.cargarSaldoCompensable`. El generador de circuito **no** la usa: llama a `armarCompensables` directo |
| `servicios/finanzas-nueva/movimiento-fin.service.ts` | `anular` (comentario y la guarda vía `validarAnulable`) | L | Ver §3 |

### 1.6 Pantallas

| Archivo | Sitio | E/L | Si desapareciera |
|---|---|---|---|
| `raiz/liquidacion/modales/liquidacion-nueva/` (ts + html) | `compensaciones`, `saldoCompensable`, `cargarSaldoCompensable`, `totalCompensaciones`, `neto`, `saldoSinCompensar`, `puedeConfirmar` (exige `neto ≥ −tolerancia`), `abrirCompensaciones`, `quitarCompensacion`, `vistaPrevia`, el Swal de confirmación y el `DatosLiquidacion.compensaciones` que devuelve; template: botón "Compensaciones", aviso "4b. SALDO PARA COMPENSAR", tabla, "Compensaciones / Neto" en el pie, alerta de neto negativo | L (arma la solicitud) | Entrada de UI de `crearNuevo` |
| `shared/modales/compensaciones-liq/` (ts + html) | `CompensacionesLiqComponent` entero (usa `obtenerCompensables`, `MAX_COMPENSACIONES`, `errorNeto`) | L | Modal entero |
| `shared/modales/informe-liq-nuevo-detalle/` (ts + html) | `compensaciones`, `totalCompensacionesEditado`, `netoEditado`, `netoInvalido`, `compensacionesSinGuardar`, `compensacionesCambiaron`, `abrirCompensaciones`, `quitarCompensacion`, `descartarCambios`, `guardar` (manda `cambios.compensaciones`), `vistaPrevia`; template: sección Compensaciones, alerta de emitido ("las compensaciones ya están aplicadas…"), pie Compensaciones/Neto, "(neto)" junto a la factura | L (arma `CambiosDatosLiq`) | Entrada de UI de `editarDatos` |
| `shared/modales/ajustes-liq/` (ts + html) | `pareceAdelanto` (F23) y su alerta | L | El aviso remite a Compensaciones: sin ellas, el aviso no tiene a dónde mandar |
| `shared/shared.module.ts` | Declara `CompensacionesLiqComponent` | — | Quitar la declaración |
| `raiz/nueva-facturacion/vincular-factura-liq/` (ts + html) | `neto` (vía `netoDe`), `tieneCompensaciones` (neto ≠ total), mensaje del Swal | L | La factura sólo contra el total |
| `raiz/finanzas-nueva/cuenta-entidad/` (ts + html) | Columna "Compensado" de Comprobantes; badge 'Compensación' y clic de la línea del Mayor (abre la historia); texto "Las compensaciones (en gris) no mueven el saldo…" | L | Desaparecen la columna y las líneas grises |
| `raiz/finanzas-nueva/modales/historia-comprobante/` (ts + html) | `neto` (`netoDe`), `tieneCompensaciones` (`compensacionesDe`) | L | La historia pierde la referencia al neto |
| `raiz/finanzas-nueva/modales/detalle-movimiento/detalle-movimiento.component.ts` | getter `compensado` (**sin uso en el template**: código muerto), `motivoNoAnulable` (vía `validarAnulable`), `etiquetaSinImputar` ("pendiente de compensar", comentario) | L | El aviso de por qué no se anula |
| `raiz/finanzas-nueva/modales/registrar-movimiento/…html` | Texto: "compensa después con sus facturas / en sus liquidaciones" | L | Texto de UI |
| `raiz/finanzas-nueva/movimientos/…html` | Texto: "Un movimiento compensado en una liquidación no se puede anular." | L | Texto de UI |

### 1.7 Exportación

| Archivo | Sitio | E/L |
|---|---|---|
| `servicios/exportacion/excel-tabular.service.ts` | Pie: `'neto'` = fórmula Total + celdas de compensación; `'neto'` con estilo de total | L |
| `servicios/exportacion/pdf-tabular.service.ts` | `'neto'` con estilo de total | L |

### 1.8 Herramientas de demo

`servicios/desarrollo/generador-circuito.service.ts`, `generador-cobros.service.ts` (sólo
comentarios), `componentes/generador-circuito/` y `componentes/generador-cobros/…html`: ver §7.

### 1.9 Tests, fixtures y foto

`shared/utils/cuentas-finanzas.fixtures.ts`, `cuentas-no-regresion.esperado.json`,
`exportacion-finanzas.util.spec.ts`, `finanzas.util.spec.ts`: ver §5.

### 1.10 Reglas, índices y Cloud Functions

**Cero hits** en `firestore.rules`, `firestore.indexes.json` y `functions/src`. Las reglas mapean
`informesLiq` y `movimientosFin` al módulo `'finanzas'` sin mirar ningún campo (no hay
`resource.data` ni `request.resource.data` en el archivo). `functions/src` no menciona
`informesLiq` ni `movimientosFin`. **G confirmada.** Si alguna conclusión dependiera de las
reglas que demo está ejecutando hoy (no del archivo), eso hay que preguntárselo a Nico.

---

## 2. Las cinco entradas de `InformeLiqService` y las de UI

### 2.1 Qué escribe cada entrada

| Entrada | Estado leído → escrito | `informesLiq` | `movimientosFin` |
|---|---|---|---|
| `crearNuevo` modo `'borrador'` (vía `crearBorrador`) | (nuevo) → `borrador` | Documento completo: `compensaciones` (snapshot validado con `armarCompensaciones`, `idInfLiq` null), `totalCompensaciones`, `neto`; `totalCompensado` = 0 | **Nada.** Lee los movimientos en la transacción para validar |
| `crearNuevo` modo `'emitido'` (vía `emitir`) | (nuevo) → `emitido` | Ídem, con `totalCompensado` = Σ importes | Una escritura parcial por movimiento (`fijarCompensacion`: imputación `'compensacion'` con `fecha` = fecha de emisión, `totalImputado`, `sinImputar`) |
| `emitirBorrador` | `borrador` → `emitido` | Parcial: `compensaciones` revalidadas (re-snapshot), `valores.totalCompensaciones`, `valores.neto`, `valoresFinancieros` (`valoresFinancierosConCompensado`), `estadoFinanciero` | Una por movimiento, como arriba; la imputación lleva `fecha` = hoy |
| `editarDatos` | `borrador` o `emitido` → igual | Parcial: `compensaciones` (si vinieron), `valores.totalCompensaciones`, `valores.neto`, `valoresFinancieros` y, en emitido, `estadoFinanciero`. En borrador `totalCompensado` no se toca (`recalcularValoresFinancieros`) | **Sólo en emitido y si vinieron compensaciones:** reescribe la imputación de cada movimiento elegido (fecha = `fechaEmision` del informe) y quita la de los que salieron (`quitarCompensacion`) |
| `editarInformeOp` | `borrador` o `emitido` → igual (lecturas **fuera** de transacción, `commitBatch`) | Parcial con dot-notation: los 4 totales, `total`, `totalContraParte`, `valores.totalCompensaciones` (sin cambio), `valores.neto` (recalculado) y `valoresFinancieros.total` / `.saldo` | Nada |
| `revertirEmitido` | `emitido` → `revertido` | `estado`, `reversion`, `valoresFinancieros` con `totalCompensado` = 0 y `saldo` = `total`, `estadoFinanciero`. **No** toca `compensaciones`, `totalCompensaciones` ni `neto` (historia) | Una por movimiento compensado: `quitarCompensacion` (el anticipo recupera su `sinImputar`) |

`eliminarBorrador`, `vincularFactura` y `desvincularFactura` no escriben compensaciones.
`MovimientoFinService` (`registrar`, `imputarSaldo`, `registrarAjuste`, `anular`) reescribe el
mapa `valoresFinancieros` del informe entero vía `aplicarImporte`, que **arrastra**
`totalCompensado` sin cambiarlo; no lo administra, pero lo escribe.

### 2.2 Entradas de UI

| Pantalla | Gesto | Llama a |
|---|---|---|
| `LiquidacionNuevaComponent` (desde "Liquidar" en `InformeOpListadoComponent`) | Elegir compensaciones de un informe nuevo | `InformeOpListadoComponent` → `emitir` / `crearBorrador` |
| `InformeLiqNuevoDetalleComponent` | Editar compensaciones (y ajustes) de un borrador o emitido | `editarDatos` (y `editarInformeOp` para un InformeOp) |
| `BorradoresLiqComponent` | Emitir un borrador (aplica las compensaciones guardadas, sin pantalla para elegirlas) | `emitirBorrador` |
| `FacturacionEmitidosComponent` | Revertir (libera) | `revertirEmitido` |

**`editarDatos` tiene un solo caller:** `InformeLiqNuevoDetalleComponent.guardar`. Ningún
servicio ni otra pantalla lo llama.

### 2.3 E, ampliada: quién abre el detalle

`InformeLiqNuevoDetalleComponent` lo abren cinco pantallas: `BorradoresLiqComponent`
(`modulo` por defecto `'liquidaciones'`), `FacturacionEmitidosComponent`,
`FacturacionFacturadosComponent`, `FacturacionRevertidosComponent` y
`CuentaEntidadComponent` (acción "ver" de la pestaña Comprobantes), estas cuatro con
`modulo = 'facturacion'`. `editable` = estado `borrador` o `emitido` **y**
`permisos.puede(modulo, 'editar')`. Consecuencia: a un emitido se le pueden agregar y quitar
compensaciones desde Emitidos **y desde la cuenta de la entidad en Finanzas**, con
`facturacion.editar`. En Facturados y Revertidos el detalle abre pero no es editable por
estado.

---

## 3. Qué rechazan hoy las guardas

Los mensajes están transcriptos tal cual (`${…}` = interpolación). "¿Alcanzable hoy?" responde
si la app, usada por sus pantallas, puede producir el caso que la guarda rechaza.

### 3.1 `validarDocumentoImputable` (`movimiento-fin.util`, rama `'informeLiq'`)

| Condición | Mensaje | ¿Alcanzable hoy? | Depende de |
|---|---|---|---|
| `liq.estado !== 'facturado'` | `` `${nombre} está en estado '${liq.estado}': solo se cobra/paga un informe facturado.` `` (`nombre` = `` `El informe ${numeroInterno ?? id}` ``) | Sí: es la puerta. Por pantalla, los modales sólo ofrecen informes abiertos, pero la transacción relee y rechaza si cambió | Contrato Facturación ↔ Finanzas: `facturado` es la única puerta de cobros, pagos y ajustes |
| `liq.tipo !== entidad.tipo \|\| liq.entidad.id !== entidad.id` | `` `${nombre} no pertenece a ${entidad.razonSocial}.` `` | Por pantalla no (cada modal arma la lista de la entidad) | Un movimiento es de una sola contraparte |
| `tipoMovimiento` ≠ `'ajuste'` y distinto del que corresponde al sentido del documento | Pago: `` `${nombre} es un ingreso (nos deben): se cancela con un cobro, no con un pago.` ``; cobro: `` `${nombre} es un egreso (les debemos): se cancela con un pago, no con un cobro.` `` | Para las tres entidades del informe, no: es redundante con la contraparte (lo dice el comentario) | `sentidoDeDocumento` |

Por qué importa acá: es lo que hace que **un anticipo no se pueda imputar a un emitido**. La
compensación es el único camino entre `emitido` y `facturado` (F).

### 3.2 `MovimientoFinService.anular`

| Condición | Mensaje | ¿Alcanzable hoy? | Depende de |
|---|---|---|---|
| Motivo vacío | `'Falta el motivo de la anulación.'` | Sí | — |
| Movimiento inexistente | `` `No existe el movimiento ${idMovimiento}.` `` | Sólo por carrera | — |
| `validarAnulable`: `mov.estado !== 'vigente'` | `` `El movimiento ${mov.numero} ya está anulado.` `` | Por carrera | — |
| `validarAnulable`: alguna imputación con `origen === 'compensacion'` | `` `El movimiento ${mov.numero} está compensado en una liquidación: primero quitá la compensación o revertí la liquidación.` `` | **Sí**: un anticipo compensado en un emitido o facturado | **Ver abajo: es estructural, no cosmética** |
| `validarAnulable`: imputación espejo `'cierre'` o `'devolucion'` | `` `El saldo de ${mov.numero} se ${'cerró' \| 'devolvió'} con ${espejo.numeroDocumento}: primero anulá ese movimiento.` `` | Sí | F7b |
| Informe imputado inexistente | `` `No existe el informe de liquidación ${rev.numeroDocumento}. Anulación abortada.` `` | No (inconsistencia) | — |
| Informe imputado no `'facturado'` | `` `El informe ${rev.numeroDocumento} está en estado '${liq.estado}' (se esperaba 'facturado'). Anulación abortada.` `` | No hoy: un informe con cobros o ajustes no sale de `facturado` (desvincular y revertir exigen cobrado y ajustado en 0) | Invariante "un emitido no puede tener ajustes" |
| `aplicarImporte`: acumulado negativo | `` `La reversión deja ${acumulado} negativo (${nuevoAcumulado}).` `` | No (inconsistencia) | — |
| Comprobante externo inexistente / no vigente | `` `No existe el comprobante externo ${…}. Anulación abortada.` `` / `` `El comprobante ${…} está anulado (se esperaba 'vigente'). Anulación abortada.` `` | No | B4a: un comprobante con importes no se anula |

**La guarda de compensación de `validarAnulable` protege algo que no se ve en `anular`:**
`reversionesDe` agrupa **todas** las imputaciones del movimiento por documento y **no filtra
por `origen`**. Si un movimiento compensado se pudiera anular, `anular` le restaría el importe
de la compensación al acumulado del tipo del movimiento (`acumuladoDeMovimiento`: un pago resta
de `totalCobrado`), no a `totalCompensado`, y además exigiría `facturado` (rechazaría la
anulación si el informe está emitido). Hoy no pasa porque la guarda corta antes. Cualquier
cambio que deje de bloquear un movimiento con imputaciones `'compensacion'` tiene que mirar
`reversionesDe` y `repartirReversiones`. La rama de compensación de `validarAnulable` **no
tiene test** (§5).

### 3.3 `revertirEmitido`

| Condición | Mensaje | ¿Alcanzable hoy? | Depende de |
|---|---|---|---|
| Motivo vacío | `'El motivo de la reversión es obligatorio.'` | Sí | — |
| `leerEmitido`: no `'emitido'` | `` `El informe ${numeroInterno ?? id} está en estado '${estado}' (se esperaba 'emitido').` `` | Por carrera | — |
| `totalCobrado !== 0` | `` `La liquidación ${liq.numeroInterno} tiene importes cobrados/pagados imputados: no se puede revertir.` `` | No por pantalla (un cobro exige `facturado`; la UI además deshabilita Revertir) | Contrato con Finanzas |
| `totalAjustado !== 0` | `` `La liquidación ${liq.numeroInterno} tiene ajustes de Finanzas imputados: anulalos antes de revertir.` `` | **No** (defensiva, comentada así en el código) | "Un emitido no puede tener ajustes" |
| InformeOp inconsistentes | (de `validarInformesDelEmitido`) | No | — |
| Movimiento compensado inexistente | `` `Inconsistencia: no existe el movimiento ${idMov} compensado en esta liquidación.` `` | No (un movimiento no se borra; uno compensado no se anula) | La guarda de compensación de `validarAnulable` |

Nota: **no hay guarda sobre `totalCompensado`**. Revertir con compensaciones es el caso
normal: las libera.

### 3.4 `desvincularFactura`

| Condición | Mensaje | ¿Alcanzable hoy? | Depende de |
|---|---|---|---|
| Motivo vacío | `'El motivo de la desvinculación es obligatorio.'` | Sí | — |
| `totalCobrado !== 0` | `` `La liquidación ${liq.numeroInterno} tiene importes cobrados/pagados imputados: no se puede desvincular la factura.` `` | Sí | Contrato con Finanzas |
| `totalAjustado !== 0` | `` `La liquidación ${liq.numeroInterno} tiene ajustes de Finanzas imputados: anulalos antes de desvincular la factura.` `` | Sí | Es la mitad del invariante "un emitido no puede tener ajustes" |
| Facturado sin `factura` | `` `Inconsistencia: la liquidación ${liq.numeroInterno} está facturada pero no tiene factura.` `` | No | — |

No mira `totalCompensado` ni `compensaciones`: un facturado con compensaciones se desvincula y
vuelve a `emitido` con ellas aplicadas (y ahí se vuelven editables).

### 3.5 `errorNeto` (F30)

Condición: `redondear2(total − totalCompensaciones) < −TOLERANCIA_IMPORTE`. Mensaje:

`` `Las compensaciones ($ ${totalCompensaciones.toFixed(2)}) superan el total de la liquidación ($ ${redondear2(total).toFixed(2)}): el neto no puede ser negativo. Reducí las compensaciones.` ``

Callers: `crearNuevo`, `emitirBorrador`, `editarDatos`, `editarInformeOp` (servicio) y
`CompensacionesLiqComponent.errorValidacion` (UI). El detalle (`netoInvalido`) y
`LiquidacionNuevaComponent` (`puedeConfirmar`, alerta) replican la condición sin llamar a la
función.

**Hallazgo: `errorNeto` es hoy la única guarda contra un total negativo.** Con
`totalCompensaciones` = 0, la condición es `total < 0`. Ni `validarDatos` ni
`recalcularTotal` ni ningún otro sitio de `InformeLiqService`, del factory, de
`LiquidacionNuevaComponent` o del detalle rechazan un total negativo (un ajuste negativo mayor
que el servicio). Hoy ese caso se rechaza con un mensaje que habla de compensaciones
("Las compensaciones ($ 0.00) superan…"). Sacar `errorNeto` junto con las compensaciones
afloja esa validación sin que se note.

### 3.6 Validaciones de compensación

`normalizarCompensaciones` (sin lecturas, antes de la transacción):

| Condición | Mensaje | ¿Alcanzable hoy? |
|---|---|---|
| Solicitud sin `idMovimiento` | `'Hay una compensación sin movimiento.'` | No por pantalla |
| Importe < 0 | `'Hay una compensación con importe negativo.'` | No por pantalla (el modal lo valida) |
| Movimiento repetido | `'Un movimiento aparece más de una vez en las compensaciones.'` | No por pantalla |
| Más de `MAX_COMPENSACIONES` (20) | `` `Una liquidación admite hasta ${MAX_COMPENSACIONES} compensaciones (elegidas: ${normalizadas.length}).` `` | No por pantalla (el modal lo valida). Depende del presupuesto de la transacción: 1 lectura + 1 escritura por compensación |

Las cinco de `armarCompensaciones` (sobre los movimientos releídos en la transacción):

| # | Condición | Mensaje | ¿Alcanzable hoy? | Depende de |
|---|---|---|---|---|
| 1 | Movimiento inexistente | `` `No existe el movimiento ${s.idMovimiento} elegido para compensar.` `` | No (un movimiento no se borra) | — |
| 2 | `mov.estado !== 'vigente'` | `` `El movimiento ${mov.numero} está anulado: quitalo de las compensaciones.` `` | **Sí**: un borrador que propone un anticipo que después se anuló (un anticipo de un borrador no está "compensado" todavía, así que se puede anular) | Borrador = propuesta sin reserva |
| 3 | `mov.tipo === 'ajuste'` | `` `El movimiento ${mov.numero} es un ajuste: no se compensa.` `` | No por pantalla (`armarCompensables` excluye ajustes) | Un ajuste no tiene saldo propio |
| 4 | Otra entidad (`tipo` o `id`) | `` `El movimiento ${mov.numero} es de otra entidad (${mov.entidad.razonSocial}).` `` | No por pantalla | Compensación = misma entidad |
| 5 | `importe − disponible > TOLERANCIA_IMPORTE` (disponible = `sinImputar` + lo ya compensado en este informe) | `` `El movimiento ${mov.numero} tiene $ ${disponible.toFixed(2)} disponibles y se quieren compensar $ ${s.importe.toFixed(2)} (¿se usó en otra liquidación o en una imputación?).` `` | **Sí**: dos borradores que eligen el mismo anticipo (F35, el modal sólo avisa); gana el primero que se emite | Borrador sin reserva |

Y una sexta, sólo en `crearNuevo`: movimiento con `fecha` posterior a la fecha de emisión →
`` `El movimiento ${posterior.numero} (${posterior.fecha}) es posterior a la fecha de emisión (${fecha}): no se puede compensar.` ``
Alcanzable sólo con `fechaEmision` explícita (generadores, migración). **Asimetría
encontrada:** `editarDatos` sobre un emitido **no** aplica esta regla; se le puede compensar a
un emitido un anticipo entregado después de su `fechaEmision`, y la imputación queda fechada
en la `fechaEmision` (anterior al movimiento). `emitirBorrador` tampoco la aplica, pero ahí
la fecha es hoy y ningún movimiento es futuro.

Notas sobre el alcance de las cinco: no restringen el **concepto** (un saldo a favor
`'normal'` también se compensa) ni el **tipo de entidad**: un cliente puede compensar su
anticipo o su saldo a favor (un cobro) en su liquidación. El generador de circuito sólo
compensa choferes y proveedores; la UI, cualquiera de los tres.

---

## 4. `main` contra `refactor`

### 4.1 ¿Existe la compensación en `main`?

**No, con ningún nombre.** `git grep -i compensa main -- src functions firestore.rules`: cero
hits. `git grep -iE "adelanto|anticipo|pr[eé]stamo" main -- src`: cero hits. `main` no tiene
`interfaces/informe-liq-nuevo.ts`, ni `movimientosFin`, ni concepto de saldo sin imputar.
Todo el mecanismo nació en `refactor`: commits `db6fd2e4` (FC1a, modelo y servicio) y
`50eacf20` (FC1b, UI), ambos del 2026-10-06, y no están en `main`.

### 4.2 ¿Hay en `main` otro mecanismo para descontar un anticipo?

Barridas las entidades de `main` que tocan una liquidación:

| Entidad en `main` | ¿Puede llevar un anticipo? |
|---|---|
| `InformeLiq` (`interfaces/informe-liq.ts`) | **Sí, por `descuentos: Descuento[]`** (`{concepto: string; valor: number}`, concepto libre, valor con signo). Es el único lugar |
| `MovimientoFinanciero` (colección `movimientos`, `raiz/finanzas`) | **No.** `tipo` sólo `cobro` \| `pago`; `SaldoEngineService.calcularImpactoMovimiento` tira `"No hay imputaciones"` si no imputa a ningún informe, y rechaza informes en `borrador` o `anulado`. Un pago entregado **antes** de liquidar no se puede registrar. Después de emitir, un pago se imputa al informe (un `emitido` alcanza: no hay puerta de `facturado`) y suma a `totalCobrado`: es un pago parcial, no un anticipo |
| `FacturaReal` | Esqueleto sin campos (`ClienteInfo`, `DetalleItem`, `Impuesto` vacíos) |
| `FacturaCliente` / `FacturaChofer` / `FacturaProveedor` | No existen en el `main` de hoy (borradas el 2025-07-02, `d9c3a3e6`). **Antes de eso tenían el mismo `descuentos: Descuento[]` y `valores.descuentoTotal`**: los datos legados de `facturaCliente` / `facturaChofer` / `facturaProveedor` pueden traer el mismo tipo de renglón |
| `Ledger`, `InformeOp` | Sin campo de descuento ni ajuste |

### 4.3 Cómo entra el renglón de ajuste en `main`

- **Por qué campo:** `InformeLiq.descuentos[]`, cargado en el modal "Aplicar Ajuste"
  (`DescuentosComponent`, en `shared/modales/descuentos` y en `liquidacion/modales/descuentos`),
  concepto libre y valor con signo (`appMonto [permitirNegativos]="true"`).
- **¿Suma al total?** **Sí.** `LiquidacionBuilderService.calcularValores`: `descuentoTotal` =
  Σ `valor`; `total` = tarifa base + acompañante + km + adicional extra + `descuentoTotal`. Un
  "Adelanto" cargado como −X **baja el total** del informe.
- **Deuda:** `construirInforme` arma `valoresFinancieros` con `total: valores.total` y
  `saldo: valores.total`. El anticipo descontado así también baja lo que se debe.
- **Factura:** `ModalVincularFacturaComponent` valida el importe contra `informe.valores.total`
  (±0,01). Con el anticipo como renglón, la factura correcta es por el total **ya reducido**.
- **¿Queda en el documento impreso?** **Sí.** `PdfService` dibuja "Subtotal", un renglón por
  cada descuento (concepto y valor) y "Total"; `ExcelService` hace lo mismo ("Sub Total" y una
  fila por descuento).

**Diferencia de fondo con `refactor`:** en `main` el anticipo como renglón de ajuste **es parte
del total** (del servicio, de la deuda y de la factura). En `refactor` la compensación **no
toca el total**: va después, como "Neto a pagar / a cobrar", y la factura puede ser por el
total o por el neto (`validacion.base`). Y en `refactor` el renglón de ajuste sigue existiendo
con la misma mecánica que en `main` (C): el usuario que hoy carga "Adelanto −X" como ajuste
puede seguir haciéndolo, con un aviso.

### 4.4 La guarda F23

**No está en `main`.** El modal de `main` es `DescuentosComponent` y no tiene ningún aviso
(`git grep pareceAdelanto main` = 0). F23 (`AjustesLiqComponent.pareceAdelanto`: regex
`/adelanto|anticipo|pr[eé]stamo/i` sobre el concepto, sólo avisa, no bloquea) entró en
`refactor` con FC1b (`50eacf20`, 2026-10-06).

### 4.5 Lo que esto permite afirmar y lo que no

- Afirmable desde el código: **en producción, hoy, la única forma de que un anticipo aparezca
  dentro de una liquidación es un renglón de ajuste con concepto libre**, que suma al total, baja
  la deuda, define el importe de la factura y se imprime.
- **No** afirmable: que en producción efectivamente se hayan cargado así. La skill
  `modulo-finanzas` ("Deuda abierta", punto 5 del checklist) dice que hay ajustes
  "Adelanto / Anticipo / Préstamo" ya cargados como `descuentos` en liquidaciones de Vantruck
  (F32), pero la fuente de F32 (`claude/diseno-finanzas.md`) no está en el repo y producción no
  se leyó. Ver la sección final.

---

## 5. Tests y red de no regresión

### 5.1 Specs que cubren compensaciones

**Ninguno las cubre como comportamiento.** No existe `compensacion.util.spec.ts`; ningún spec
de `InformeLiqService`, de `InformeLiqFactoryService` ni de `FinanzasConsultaService` las
ejercita; `movimiento-fin.util.spec.ts` no prueba la rama `'compensacion'` de
`validarAnulable`. Lo que hay es contacto indirecto:

| Spec | Casos (`it`) | Qué toca |
|---|---|---|
| `shared/utils/cuentas-finanzas.util.spec.ts` | 26 en total; 24 comparan contra la foto (4 fijos + 4 por cada una de las 5 entidades) | Vía fixtures: la línea informativa de compensación del Mayor y la columna "Compensado" (ver 5.3–5.4) |
| `shared/utils/exportacion-finanzas.util.spec.ts` | 11 | La fila de prueba de Comprobantes lleva `compensado: 200` (campo de `FilaComprobanteCuenta`, de `totalCompensado`); los casos de la hoja Comprobantes la usan (`fila`) |
| `shared/utils/finanzas.util.spec.ts` | 14 | Un fixture con `totalCompensado: 0` en `valoresFinancieros` (el invariante del saldo) |

### 5.2 Qué fallaría si `InformeLiqNuevo.compensaciones` desapareciera del tipo

- **Compilación:** `cuentas-finanzas.fixtures.ts` importa `CompensacionLiq` y pasa
  `{ compensaciones: [COMPENSACION] }` como `Partial<InformeLiqNuevo>` y `compensaciones: []`
  en `informe`. Con el campo fuera del tipo, el literal no compila. Karma compila todos los
  specs juntos: **no corre ninguno de los 731** hasta arreglar el fixture.
- **Ejecución**, con el fixture arreglado pero el Mayor sin líneas de compensación: fallan
  `cliente_c1: cada línea del Mayor…` y `cliente_c1: el libro exportado de la cuenta` (la foto
  tiene la línea y la fila "Compensación"). Si además se quita `totalCompensado` /
  `FilaComprobanteCuenta.compensado` / la columna "Compensado": fallan las filas de
  Comprobantes de las cuatro entidades que tienen comprobantes, los cinco libros de cuenta,
  y casos de `exportacion-finanzas.util.spec.ts` y `finanzas.util.spec.ts` que construyen
  `valoresFinancieros` con `totalCompensado`.

### 5.3 `cuentas-finanzas.fixtures.ts`

**Sí, un informe con compensación:** `L2` de `CLIENTE_UNO` (facturado, total 800, cobrado 300),
con una `CompensacionLiq` `{idMovimiento: 'mc', numero: 'RC-mc', concepto: 'anticipo',
importe: 100}`. Es **incoherente a propósito o por descuido** (no se puede saber cuál): el
movimiento `mc` no existe en `MOVIMIENTOS_CUENTAS` y el informe tiene `totalCompensado: 0`
(el helper `informe` lo fija en 0 para todos). Sólo ejercita la línea informativa del Mayor,
no la mecánica.

### 5.4 `cuentas-no-regresion.esperado.json`

**Sí incluye compensaciones.** Barrido del JSON por clave y por texto (`/compens/i`):

| Dónde | Cantidad | Qué |
|---|---|---|
| `porEntidad.cliente_c1.mayor.lineas` | 1 | Línea `tipo: 'compensacion'`, detalle "Compensa RC-mc — $ 100.00 (ya descontado al entregarse)" |
| `porEntidad.cliente_c1.mayorRango.lineas` | 1 | La misma, dentro del rango |
| `porEntidad.cliente_c1.libro` (hoja Mayor) | 1 fila | "Compensación" / "Compensa RC-mc…" |
| `porEntidad.*.comprobantes[].compensado` | 12 campos (c1: 6, c3: 1, h1: 4, h2: 1), todos 0 | `FilaComprobanteCuenta.compensado` |
| `porEntidad.*.libro` (hoja Comprobantes) | 5 columnas "Compensado" (una por entidad) + sus valores en cada fila | Columna del libro |
| `porEntidad.*.libro` (hoja Mayor, notas) | 5 | "…Las compensaciones son informativas (no mueven el saldo)." |
| `alertas` | 1 | Título y descripción "Anticipos sin compensar (+60 días)" |

Es decir: **un solo caso con compensación real (cliente_c1, 3 apariciones)**, y la columna,
la nota y la alerta presentes en las cinco entidades. Sacar las compensaciones cambia la foto en
las cinco cuentas, no sólo en `cliente_c1`. El procedimiento para regenerarla es deliberado
(`npm run capturar:cuentas`, `cuentas-no-regresion.captura.ts`; skill `modulo-finanzas`,
"Foto de no regresión de las cuentas").

### 5.5 Línea de base (del árbol, 2026-11-30)

- `npm run test:ci`: **731 de 731, todos SUCCESS.** Coincide con el último número de la
  documentación (spec de comprobantes externos, B8: 723 → 731).
- `npm run build:demo`: **sale bien, 9 advertencias**: 8 de plantilla (NG8107 ×6 en
  `choferes-alta` ×3, `proveedores-listado`, `tarifas-especial`, `tarifas-personalizada`;
  NG8102 ×2 en `baja-objeto` y `tabla-generica`) y 1 de CommonJS (`jspdf` → `html2canvas`).
  **Ninguna en un archivo de compensaciones.** Bundle inicial 1,53 MB. Coincide con las "mismas
  9 advertencias" que cita la skill `ficha-entidad`.

---

## 6. Datos en demo (solo lectura)

**Cómo:** `runQuery` sobre la API REST de Firestore de `demoapplog`
(`Vantruck/datos/informesLiq` y `Vantruck/datos/movimientosFin`, colección completa paginada
de a 500, con `select` de los campos necesarios), con el token de la sesión del CLI de Firebase
(refrescado con `firebase projects:list`). Script en el scratchpad de la sesión, fuera del repo.
Ninguna escritura. Leído el 2026-11-30 a las 18:34 UTC.

| Pregunta | Resultado |
|---|---|
| `informesLiq` totales | 361 (facturado 313, emitido 38, borrador 7, revertido 3) |
| `informesLiq` con `compensaciones` no vacío, por `estado` | **2: 1 `emitido`, 1 `revertido`** |
| `movimientosFin` con al menos una imputación `origen: 'compensacion'` | **2** (de 379), los dos `pago` / `vigente` / `anticipo`, con `sinImputar` 0 y una sola imputación cada uno |
| `informesLiq` con `factura.validacion.base === 'neto'` | **0.** Bases: `'total'` 312, `null` 1 (sin coincidencia de importe), sin campo 0 |
| Máximo de compensaciones en un solo informe | **2** |

Los dos informes son **la misma liquidación dos veces**: `r4nqjRnrwt15vutoysI6` (revertido) y
`8e0UzTMTUJVJKgXVEN5k` (emitido), con las mismas dos compensaciones (OPG-000013 por 148.000 y
OPG-000033 por 74.000; total 804.800, `totalCompensaciones` 222.000, neto 582.800). El revertido
tiene `totalCompensado` 0 y `saldo` 804.800 (liberado, la historia queda en `compensaciones`);
el emitido tiene `totalCompensado` 222.000 y `saldo` 582.800. Las dos imputaciones de los
movimientos apuntan al emitido. **Coherencia de las dos caras:** 2 de 2 compensaciones de
informes emitidos/facturados tienen su imputación; 0 imputaciones `'compensacion'` sin su
compensación en un informe vivo.

Datos de contexto que salieron de la misma lectura: 0 informes con `descuentos` (ningún ajuste
cargado en demo, y por lo tanto ninguno con concepto tipo adelanto), y **81 movimientos vigentes
de anticipo o préstamo con `sinImputar` > 0** (el material que hoy alimenta la alerta "Anticipos
sin compensar"). Que demo tenga sólo una liquidación compensada indica que los datos actuales
no salieron de una corrida del generador de circuito con anticipos previos; no se investigó
más.

---

## 7. Generadores de demo

### 7.1 `GeneradorCircuitoService`

- **Dónde compensa:** en `planificar`, paso "3) G3": lee
  `FinanzasConsultaService.observarMovimientosConSaldo()` una vez, y para cada liquidación
  planeada que **no es de cliente** llama a `elegirCompensaciones`. Ese método filtra con
  `armarCompensables` (entidad, sin borradores, `idInfLiq` null) + `fecha ≤ fechaEmision`, y
  con probabilidad `pctCompensar` (0,8 por defecto) toma saldos de más viejo a más nuevo hasta
  cubrir el total estimado (neto ≥ 0), respetando `MAX_COMPENSACIONES` y llevando un
  `disponibleRestante` para no usar dos veces el mismo saldo. Resultado:
  `LiquidacionPlaneada.compensaciones` / `totalCompensado`.
- **Dónde lo aplica:** en `ejecutar`, lo pasa como `DatosLiquidacion.compensaciones` a
  `InformeLiqService.crearBorrador` o `emitir` (el servicio valida y aplica).
- **Dónde factura por el neto:** en `planificar`, `facturarPorNeto` = factura prevista y hay
  compensaciones y neto > 0 y `azar.chance(pctFacturaNeto)` (0,7). En `ejecutar` →
  `facturar(…, porNeto)` → `datosQr`, que pone `importe: porNeto ? netoDe(liq.valores) :
  liq.valores.total` en el QR sintético; `vincularFactura` real lo registra con `base: 'neto'`.
- **Pantalla** (`componentes/generador-circuito/`): parámetro "Compensar saldos de
  choferes/proveedores (0–1)", el resumen `totalCompensadas` / "facturadas por el neto" y las
  columnas "Compensadas" / "Compensado".
- **Si las compensaciones dejaran de existir:** `planificar` no compila (usa
  `CompensacionSolicitada`, `MAX_COMPENSACIONES`, `armarCompensables`, `netoDe`);
  `pctCompensar` y `pctFacturaNeto` (validados en `validarParametros`) y los campos del plan
  quedan sin sentido. Funcionalmente, el circuito liquidaría por el total y facturaría siempre
  por el total, y los anticipos generados antes quedarían todos sin imputar hasta el modo
  "Cobros y pagos".

### 7.2 `GeneradorCobrosService`

- **No crea compensaciones.** En modo `'anticipos'` (`planificarAnticipos`) crea los anticipos
  que el circuito después compensa: un pago `concepto: 'anticipo'` **sin imputaciones** por
  chofer/proveedor y mes, con probabilidad `pctAnticipos` (0,25), día 5–25, 10–25 % del total
  del mes. Las dos menciones a "compensa" son comentarios de la cabecera.
- En modo `'cobros'` (`planificar`) depende de las compensaciones **indirectamente**: paga cada
  informe facturado por su `saldo` (`normalizarValoresFinancieros(...).saldo`), que ya descuenta
  `totalCompensado`.
- **Si las compensaciones dejaran de existir:** el modo `'anticipos'` sigue funcionando, pero
  sus anticipos no los consume nadie en el circuito; el modo `'cobros'` pagaría los informes por
  el total y los anticipos quedarían como saldo sin imputar (y en la alerta del Resumen) hasta
  imputarlos a mano.

---

## 8. §10.4 y la higiene del frente anterior

### 8.1 `obtenerCompensables` → `TipoEntidadLiq`

- **Aplicada.** `FinanzasConsultaService.obtenerCompensables(entidad: { tipo: TipoEntidadLiq;
  id: string }, …)`, con el comentario que remite a §10.4. Entró en B5a (commit `6b450aa5`,
  2026-11-28, "el ensanche"); el diff lo muestra, el mensaje del commit no lo nombra.
- **Registro:** está en la skill `modulo-finanzas` ("`FinanzasConsultaService.obtenerCompensables`
  recibe un `TipoEntidadLiq` (§10.4)…"). **En la spec no quedó cerrada:** §10.4 sigue titulada
  "Para revisar en B5" sin línea de estado (a diferencia de §10.3, que dice "Estado: hecho en
  B1b"), y la entrada de B5a en "Avance" no la menciona.
- **Lo que quedó ancho:** las funciones de `compensacion.util` que reciben la entidad
  (`armarCompensaciones`, `armarCompensables`) siguen tipadas con
  `Pick<EntidadMovimientoFin, 'tipo' | 'id'>`, es decir `TipoContraparteFin`, que admite
  `'proveedorExterno'`. El angostamiento está en la consulta, no en el util.

### 8.2 Importadores del modelo viejo `interfaces/informe-liq.ts`

**Uno solo:** `shared/modales/ajustes-liq/ajustes-liq.component.ts` (`Descuento`). Ningún otro
archivo de `src` ni de `functions/src` lo importa (ni por ruta absoluta ni relativa). El tipo
nuevo equivalente es `DescuentoLiq` en `interfaces/informe-liq-nuevo.ts`, con la misma forma.
`interfaces/informe-liq.ts` sigue declarando además `InformeLiq`, `EntidadLiq`, `Valores` y
`ValoresFinancieros`, sin otros usos.

### 8.3 Lo que el frente anterior dejó en `compensacion.util`

Historial del archivo: FC1a y FC1b (2026-10-06), B1 (`631ebfa1`), B1b (`8771f8fb`) y B6
(`dd12285f`). Lo que conviene saber:

- **B1b:** los tres filtros por informe (`compensadoEnInforme`, `fijarCompensacion`,
  `quitarCompensacion`) identifican con `mismoDocumento` (tipo + id), con
  `{ tipo: 'informeLiq', id }` fijo. El origen `'compensacion'` sólo existe sobre `informeLiq`.
- **B6:** `CamposImputacionMovimiento` perdió `idsDocumentos`. Los movimientos compensados antes
  de B6 pueden tener en Firestore un `idsDocumentos` viejo que no coincide con sus imputaciones;
  nada lo lee (§10.3.1 de la spec, retirado del código).
- **`escrituraMovimientoParcial`** es la vía por la que `InformeLiqService` escribe en
  `movimientosFin` sin inyectar `MovimientoFinService` (para no crear una dependencia circular).
  Es el único escritor de `movimientosFin` fuera de `MovimientoFinService`.

---

## Lo que no pude determinar y por qué

1. **Si en producción hay anticipos cargados como renglón de ajuste.** El código de `main` dice
   que es el único camino (§4); la skill `modulo-finanzas` lo afirma (F32). Pero la fuente de
   F32 no está en el repo y producción no se lee (regla del proyecto). Para saberlo hay que
   preguntárselo a Nico o al cliente, o que alguien con autorización mire los `descuentos` de
   `informesLiq` (camino viejo) y de las colecciones `factura*` legadas.
2. **Si el módulo Finanzas viejo de `main` (`movimientos`) se usa en producción.** El código está
   ruteado (`finanzas` en `raiz-routing`), pero que se use es un dato, no código.
3. **Qué está ejecutando demo en reglas.** Este relevamiento no depende de las reglas vivas: el
   archivo no tiene validación de campos sobre estas colecciones. Si algo posterior dependiera de
   ellas, preguntar a Nico.
4. **Si la incoherencia del fixture `L2` (compensación de 100 con `totalCompensado` 0 y sin el
   movimiento `mc`) es deliberada.** El fixture la usa sólo para la línea del Mayor, que no mira
   `totalCompensado`; no hay comentario que lo diga.
5. **Quién tiene `liquidaciones.editar` y `facturacion.editar` hoy**, que es quién puede tocar
   las compensaciones de un emitido. Está en `PermisosService.matrizBase` y en los overrides; no
   lo relevé porque no hacía falta para el inventario.
6. **Por qué demo tiene una sola liquidación compensada** con 81 anticipos sin imputar: no
   investigué el historial de corridas de los generadores (`generacionesPrueba`).
