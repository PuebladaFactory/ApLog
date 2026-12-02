# Compensaciones fuera de las liquidaciones

Diseño del frente que retira la compensación del InformeLiq y devuelve la aplicación del
anticipo a Finanzas. Decisiones numeradas **CF-1 a CF-13**, plan de seis bloques.

Relevamiento previo: `docs/auditorias/compensaciones-fuera-de-liquidacion.md` (2026-11-30).
Este documento no repite su inventario: lo cita y decide sobre él.

Frente que se revierte: FC1 / FC1b / FC2 del frente Finanzas (skill `modulo-finanzas`).

---

## 1. Qué pide el cliente y por qué

De las cinco devoluciones del cliente sobre el módulo Finanzas (nov 2026), este frente toma
la primera: **las compensaciones no deben entrar en las liquidaciones.**

El motivo que dio es el que decide todo lo demás: **el `InformeLiq` tiene que ser un registro
inalterable de lo que factura la app, y tiene que coincidir con las facturas reales.** Los
ajustes siguen, pero sólo los de la operación logística (ej. combustible).

Las otras cuatro devoluciones no son este frente, pero son la misma idea y por eso conviene
tenerlas a la vista: los InformeLiq son todos sin IVA y el IVA se determina al vincular la
factura, donde hay que poder elegir el tipo de factura porque un mismo proveedor factura con
distintas razones sociales (A o C según el caso); el atraso de cobros y pagos se cuenta a la
fecha de la factura real; y tiene que poder vincularse más de una factura a una liquidación.

Leídas juntas dicen una sola cosa: **el InformeLiq es el registro pre-fiscal del servicio
prestado; todo lo fiscal y lo financiero pasa en la factura o después.** La compensación era
lo único que metía plata financiera *antes* de la factura.

### Respuestas del usuario que cierran el diseño

Las tres preguntas que quedaban abiertas al terminar el relevamiento, con su respuesta:

1. **¿El chofer factura el total de sus viajes o el total menos el anticipo?** El total.
2. **¿La liquidación que recibe tiene que mostrar el anticipo?** No: la liquidación tiene que
   ser reflejo de la facturación por la logística, así que muestra el **total**, y el anticipo
   se arregla por cuenta corriente.
3. **¿El anticipo se descuenta al emitir la liquidación o al pagar la factura?** Al pagar la
   factura.

La respuesta 3 es la que fija el tamaño del frente: ver CF-1.

---

## 2. La lectura del pedido, y las tres que se descartaron

"No deben entrar" admitía tres lecturas de tamaño muy distinto. El relevamiento permite
descartar dos y precisar la tercera.

**Lectura "no se muestran en la liquidación impresa" (presentación): descartada.** Si la
compensación no se imprime pero sigue consumiendo el `sinImputar` del movimiento y bajando el
saldo del documento, el papel dice "Total $ X" y la entidad cobra menos, sin nada que lo
explique. El documento queda *menos* fiel, no más, que es lo contrario del motivo que dio el
cliente.

**Lectura "no afectan el total": ya era verdad, y por eso no alcanzaba.** Las compensaciones
nunca tocaron `ValoresLiq.total` — `InformeLiqFactoryService.recalcularTotal` lo arma con los
cuatro totales base más `descuentoTotal`, y `aplicarCompensaciones` sólo fija
`totalCompensaciones` y `neto`. Lo que FC1 agregó fue el `neto`. Así que esta lectura, dicha
en código, es "sacá el `neto`", y deja la compensación en el documento sin hacer nada.

**Lectura "no se pueden imputar contra una liquidación": la correcta, en su forma "el gesto se
va a Finanzas".** La forma absoluta —el anticipo no se aplica nunca contra una liquidación— es
incompatible con el negocio: el anticipo tiene que salir de lo que se le paga al chofer. La
forma que el cliente pidió es que el gesto deje de ser de Liquidación y pase a ser de Finanzas,
después de la factura.

La evidencia técnica de que es esta lectura y no la primera: hoy **a un informe ya emitido se
le pueden agregar y quitar compensaciones** desde cinco pantallas (`BorradoresLiqComponent`,
`FacturacionEmitidosComponent`, `FacturacionFacturadosComponent`,
`FacturacionRevertidosComponent` y `CuentaEntidadComponent`; editable en `borrador` o
`emitido` con el permiso de editar del módulo), reescribiendo las imputaciones de los
movimientos. Eso es exactamente lo contrario de "registro inalterable", y es alcanzable
incluso desde la cuenta de la entidad en Finanzas, que es el módulo del que salió la
devolución.

---

## 3. Dónde queda el anticipo

El camino nuevo **ya existe y no hay que construirlo**: el gesto *Imputar saldo*
(`MovimientoFinService.imputarSaldo`, modal `ImputarSaldoComponent`) aplica un anticipo,
préstamo o saldo a favor a un documento con deuda, con `origen: 'saldo'`, y suma a
`totalCobrado`.

Secuencia completa después de este frente:

| Momento | Gesto | Qué pasa |
|---|---|---|
| Antes de liquidar | Registrar un pago con concepto `anticipo` o `prestamo` (Finanzas) | Nace con `sinImputar` = su total. No se imputa a nada |
| Liquidación | Emitir el InformeLiq | `total` = los cuatro totales base + ajustes. Sin compensaciones. El documento impreso muestra el total |
| Facturación | Vincular la factura | La factura valida contra el `total`, única base |
| Pago | *Imputar saldo* del anticipo contra el informe `facturado` | `origen: 'saldo'`, suma a `totalCobrado`, baja `sinImputar` |

**`validarDocumentoImputable` queda intacta.** Su exigencia de `estado === 'facturado'` es lo
que sostiene el invariante "un emitido no puede tener ajustes", del que dependen la guarda de
`totalAjustado` en `revertirEmitido` y la de `desvincularFactura`. La respuesta 3 del usuario
—el anticipo se descuenta al pagar la factura— significa que **no hay que relajarla**. Era el
único escenario en que este frente se volvía una revisión del contrato con Finanzas.

Entre la emisión y la factura, la entidad queda simultáneamente con una liquidación abierta
por su total y un anticipo como saldo a favor. Es correcto y es lo que el usuario describe:
la devolución 4 del cliente (el atraso se cuenta a la fecha de la factura real) dice que ese
tramo no es atraso.

---

## 4. Decisiones

### CF-1 — La compensación deja de ser un gesto de Liquidación

El anticipo se aplica desde Finanzas con *Imputar saldo*, sobre un informe `'facturado'`. No
se agrega ninguna puerta nueva y **no se toca `validarDocumentoImputable`**: imputar sobre un
`'emitido'` sigue rechazado.

### CF-2 — La liquidación impresa muestra el `total`

Salen del pie del documento (`pie`, en `documento-liq.util.ts`, consumida por
`armarDocumentoLiq`) la línea negativa por compensación y la línea "Neto a cobrar" / "Neto a
pagar". El pie conserva los ajustes (`DescuentoLiq`), que son los que el cliente mantiene.

### CF-3 — El `total` del InformeLiq es la base imponible

El InformeLiq queda **pre-fiscal: un solo importe**. Los InformeLiq son todos sin IVA, así que
su `total` ya *es* el neto gravado: no hay nada que calcular ni ningún campo que agregar. El
IVA se resuelve del lado de la factura, donde está la razón social.

Esto no es sólo una lectura cómoda: **la devolución 5 del cliente lo obliga.** Si el
InformeLiq llevara IVA adentro, repartir una liquidación entre dos facturas con razones
sociales de condición fiscal distinta (una A y una C) sería incoherente — no se puede partir
un importe que ya tiene el IVA de una sola de las dos. Para que "más de una factura por
liquidación" sea posible, la liquidación tiene que quedarse en la base.

### CF-4 — `ValoresLiq.totalCompensaciones` y `ValoresLiq.neto` se borran

No quedan en cero: salen del tipo. El motivo es el nombre. El frente futuro de factura A/C y
razones sociales va a necesitar un `neto` (base), un `iva` y un `total facturado`; si encuentra
un campo llamado `neto` en `ValoresLiq` que significa "total − compensaciones", alguien lo va a
reusar. **Liberar el nombre es el único acoplamiento entre los dos frentes**, y se salda acá.

### CF-5 — `InformeLiqNuevo.compensaciones` sale del tipo

No se conserva como historia, y `CompensacionLiq` se elimina. Fundamento, del relevamiento:

- **Vantruck: cero, estructuralmente.** La compensación sólo existe en el modelo nuevo
  (`informesLiq` + `movimientosFin`), que no está desplegado en producción. En `main` no hay
  nada parecido: cero resultados para "compensa", "adelanto", "anticipo" y "préstamo".
- **Demo: una sola liquidación compensada**, contada dos veces (emitida y revertida), con 2
  movimientos compensados, ninguna factura vinculada por el neto y un máximo de 2
  compensaciones por liquidación. Es dato generado y se regenera.

No hay historia que preservar, así que no hay deprecación ni migración de datos.

### CF-6 — `ValoresFinancierosLiq.totalCompensado` sale, y el invariante del saldo se acorta

Nuevo invariante: **`saldo = total − totalCobrado − totalAjustado`** (`saldoDe`, en
`finanzas.util.ts`). `AcumuladoFinanciero` pierde `'totalCompensado'`.

Propiedad útil: `aplicarImporte` está tipada sobre `AcumuladoFinanciero`, así que **el
compilador hace el barrido** de todo sitio que pase ese acumulado. `MovimientoFinService` no lo
pasa nunca (arrastra el campo sin administrarlo, vía `aplicarImporte`), así que el único
administrador real era `InformeLiqService` con los helpers del factory
(`valoresFinancierosConCompensado`, `valoresFinancierosIniciales`,
`recalcularValoresFinancieros`).

### CF-7 — `OrigenImputacionFin` pierde `'compensacion'`

Quedan `'directa'`, `'saldo'`, `'cierre'` y `'devolucion'`. Con eso, para un documento de tipo
`informeLiq` sólo quedan `'directa'` y `'saldo'`, las dos a `totalCobrado` (ver CF-9).

**Se ejecuta en B4, no en B3 (corregido al aplicar B3).** El origen de una imputación es
modelo, y **el modelo va después de sus consumidores**: es el mismo orden que pone a B5 al
final y que en B2 obligó a que el generador de circuito saliera antes que
`DatosLiquidacion.compensaciones`. B3 retira los escritores; el miembro del tipo se va con sus
lectores. El intento de sacarlo en B3 dejó el árbol sin compilar con tres errores TS2367.

**Los cinco lectores, que son el alcance de esta decisión en B4.** Los tres primeros comparan
el origen; los dos últimos lo muestran a través de la etiqueta:

1. `cuenta-entidad.util.ts`, en el armado del Mayor: dos comparaciones, el texto de la línea y
   su `orden` dentro del día. **Ojo:** las demás apariciones de `'compensacion'` en ese archivo
   son de `LineaMayor['tipo']`, que es otra unión y se retira por CF-2, no por acá.
2. `detalle-movimiento.component.ts`, el getter `compensado`, **sin uso**: su template no lo
   lee. Se borra.
3. `detalle-movimiento.component.html`, la columna de origen (`etiquetaOrigen[i.origen]`).
4. `recibo-movimiento.util.ts`, la columna "aplicación"
   (`ETIQUETA_ORIGEN_IMPUTACION[i.origen] ?? i.origen`).
5. La entrada `compensacion` de `ETIQUETA_ORIGEN_IMPUTACION`, que el `Record` exige mientras el
   miembro exista y que por eso no puede salir antes.

**Decisión sobre el fallback del Recibo (4).** Retirada la entrada de la etiqueta, un Recibo
sobre un movimiento legado imprimiría `compensacion` crudo. Ese `??` existe justamente para un
origen no mapeado en un documento viejo, así que **se hace legible en vez de quitarse**: una
etiqueta genérica. Es una línea, cubre este caso y cualquier origen futuro desconocido.

### CF-8 — Se preserva la guarda de total negativo, reformulada

**Hallazgo del relevamiento: `errorNeto` (F30) es hoy la única guarda contra un total
negativo.** Con `totalCompensaciones` en cero, su condición degenera en `total < 0`, y un
ajuste negativo mayor que el servicio produce ese caso. Ni `validarDatos`, ni
`recalcularTotal`, ni `LiquidacionNuevaComponent`, ni el detalle lo rechazan por otra vía. Si
`errorNeto` sale junto con las compensaciones, una liquidación de total negativo se emite en
silencio.

Decisión: **se conserva el rechazo**, con una función nueva sobre `total` y un mensaje en
términos de ajustes. Es preservar el comportamiento de hoy, no inventar una regla.

Dos cosas que la hacen menos trivial de lo que parece:

- Tiene **cuatro callers de servicio** (`crearNuevo`, `emitirBorrador`, `editarDatos`,
  `editarInformeOp`) más `CompensacionesLiqComponent.errorValidacion`, que se elimina.
- Tiene **dos réplicas de UI que copian la condición en línea** en vez de llamar a la
  función: `netoInvalido` en `InformeLiqNuevoDetalleComponent` y `puedeConfirmar` (con su
  alerta) en `LiquidacionNuevaComponent`. Esas réplicas **no se rompen** al borrar
  `errorNeto`: quedan evaluando una condición sobre un valor que siempre es cero. Residuo que
  pasa el compilador. Las dos pasan a llamar a la función nueva **en B2**, que es donde esos
  dos componentes se reescriben; ver el plan de bloques.

### CF-9 — La rama de compensación de `validarAnulable` se retira junto con el bug que tapaba

Hoy `validarAnulable` rechaza anular un movimiento con alguna imputación de
`origen: 'compensacion'`. Esa guarda existe porque **`reversionesDe` no distingue el origen**:
agrupa por documento (`mismoDocumento`, es decir `tipo` + `id`) y devuelve un solo `importe`.
Los otros orígenes están discriminados por *tipo de documento* — `'cierre'` y `'devolucion'`
apuntan a un `movimientoFin` y salen por la rama correspondiente de `RepartoReversiones` —, así
que la compensación era el **único** caso en que una imputación de un cobro o un pago sobre un
`informeLiq` alimentaba un acumulado distinto de `totalCobrado`. Sin la guarda, anular un
anticipo compensado restaría su importe de lo cobrado en vez de lo compensado.

Retirada la compensación, para un `informeLiq` quedan sólo `'directa'` y `'saldo'`, las dos a
`totalCobrado`: **`reversionesDe` queda correcta por construcción.** La guarda se retira y el
bug latente se va con ella. La rama F7b (`'cierre'` / `'devolucion'`) se conserva.

La rama no tiene test. El retiro va con un test nuevo que fije lo que queda: anular un anticipo
imputado con `origen: 'saldo'` resta de `totalCobrado` del informe.

### CF-10 — F23 se conserva y sólo avisa

`AjustesLiqComponent.pareceAdelanto` detecta por expresión regular un concepto de ajuste que
diga *adelanto*, *anticipo* o *préstamo*, y avisa sin bloquear. Existe porque en `main` el
anticipo entraba exactamente así.

**No se elimina.** Si saliera junto con las compensaciones, el camino de `main` quedaría
disponible otra vez sin ningún aviso, y el riesgo cambió de categoría: antes era una ruta
equivocada, ahora sería un **doble descuento** — el anticipo bajaría el `total` como ajuste y
además seguiría vivo como movimiento con `sinImputar` esperando su imputación.

Lo que cambia es el destino que indica: los anticipos se registran en Finanzas y se imputan
cuando se paga la factura; en el ajuste de la liquidación, no. **Sigue avisando, no bloquea**
(un ajuste logístico legítimo puede tener esas palabras en el concepto).

### CF-11 — La alerta de anticipos se renombra; el umbral queda en 60

`armarAlertas` (`resumen-finanzas.util.ts`) arma hoy "Anticipos sin compensar (+60 días)"
leyendo `m.sinImputar`. Pasa a decir **"sin imputar"**, y su descripción deja de hablar de
compensar en una liquidación.

`DIAS_ALERTA_ANTICIPO` **queda en 60.** La latencia natural creció (liquidación → factura →
pago), así que es esperable que la alerta dispare más seguido al principio; mover el umbral sin
datos sería adivinar, y los 81 anticipos o préstamos sin imputar que hoy tiene demo son la
medición. Se revisa con datos, no ahora.

### CF-12 — El generador de circuito reproduce el flujo nuevo

`GeneradorCircuitoService` hoy compensa saldos de choferes y proveedores y **factura por el
neto**. Pasa a: facturar por el `total` y, **después del pago de la factura, imputar el
anticipo con `imputarSaldo`**.

Si sólo dejara de compensar, demo perdería el flujo del anticipo entero y el camino nuevo no se
ejercitaría nunca. El generador tiene que reproducir el flujo real, que es su razón de ser.
`GeneradorCobrosService` (modo Anticipos, antes del circuito) no cambia: sigue creando los
anticipos sin imputar.

**Corrección aplicada en B6a: la reproducción va en `GeneradorCobrosService`, modo `'cobros'`,
no en el circuito.** El circuito hace operaciones → liquidaciones → facturas y **no paga**; el
que paga es el generador de cobros. El retiro sí era del circuito, porque el circuito era el que
compensaba. Cómo quedó: antes de cobrar o pagar una factura, imputa los anticipos de esa entidad
por el menor entre lo disponible y el saldo, y cobra o paga el resto. Tres reglas, decididas al
aplicar: sólo anticipos con fecha ≤ la del cobro o pago (aplicar uno posterior sería plata que no
existía todavía), sólo concepto anticipo o préstamo (el saldo a favor de concepto `'normal'` no
se toca), y sólo sobre una factura que se salda en esa corrida. **Limitación conocida del dato
generado:** la imputación queda fechada hoy, porque `imputarSaldo` fecha con `new Date()` y no
por parámetro. No se le agregó un parámetro de fecha a propósito — es un camino de escritura de
producción y ese parámetro, llegado a la UI, dejaría retrodatar una imputación real. En una
corrida sobre historia vieja eso se ve fuerte: el pago del resto queda fechado meses antes que la
imputación que lógicamente lo precede. Los acumulados quedan correctos; lo que lee al revés es el
orden del Mayor.

**Esta decisión se parte en dos bloques, y el orden no es opcional.** El retiro va en **B2** y
la reproducción en **B6a**. El motivo: el generador no consume las compensaciones, las
**planifica** —`pctCompensar`, `pctFacturaNeto`, `LiquidacionPlaneada.compensaciones`,
`elegirCompensaciones`, el resumen "N con compensaciones (M facturadas por el neto)" y los dos
parámetros de su panel en `/migracion`—, así que es un **escritor del gesto**, igual que la UI.
En cuanto `InformeLiqService` deja de escribir compensaciones, un generador que todavía las
planifica informa un resultado que no ocurrió. **Una herramienta de demo que miente es peor que
una que le falta un paso**, así que el retiro no se puede diferir a B6.

### CF-13 — El mensaje de `validarDatosMovimiento` se reescribe

Dice hoy: *"Un anticipo o préstamo no se imputa a comprobantes al registrarlo (se compensa
después)."* El paréntesis queda mal: pasa a decir que se imputa después, cuando se paga la
factura.

---

## 5. Lo que se retira — inventario por capa

Del relevamiento, §1. Esta lista es el alcance del frente; cualquier hit fuera de ella es un
hallazgo nuevo y se reporta antes de tocarlo.

**Modelo (`interfaces/`)**
- `informe-liq-nuevo.ts`: `CompensacionLiq`; `InformeLiqNuevo.compensaciones`;
  `ValoresLiq.totalCompensaciones` y `.neto`; `ValoresFinancierosLiq.totalCompensado`;
  `ValidacionFactura` / `FacturaElectronicaLiq.validacion.base` deja de admitir `'neto'`.
- `movimiento-fin.ts`: `'compensacion'` fuera de `OrigenImputacionFin`; el comentario de
  `ImputacionFin.fechaFactura` que explica el null por compensación.

**Utils puros (`shared/utils/`)**
- `compensacion.util.ts`: **el archivo entero.** `CompensacionSolicitada`,
  `DocumentoCompensado`, `CompensableFin`, `compensacionesDe`, `totalCompensacionesDe`,
  `netoDe`, `errorNeto` (reemplazada, CF-8), `normalizarCompensaciones`, `compensadoEnInforme`,
  `disponibleParaInforme`, `armarCompensaciones`, `solicitudesDe`, `fijarCompensacion`,
  `quitarCompensacion`, `armarCompensables`, `totalDisponible`,
  `ETIQUETA_CONCEPTO_COMPENSACION`, `MAX_COMPENSACIONES`.
  `escrituraMovimientoParcial` y `COLECCION_MOVIMIENTOS_FIN` hay que verificar si tienen otros
  consumidores antes de borrarlos con el archivo; si los tienen, se mudan.
- `finanzas.util.ts`: `AcumuladoFinanciero` pierde un valor; `saldoDe` y
  `normalizarValoresFinancieros` pierden el término.
- `documento-liq.util.ts`: la sección de compensaciones y el "Neto" en `pie`.
- `factura-electronica.util.ts`: la rama del neto en `validarFacturaContraInforme` y lo que
  `listarDiscrepancias` diga de la base.
- `cuenta-entidad.util.ts`: `FilaComprobanteCuenta.compensado` y su cálculo en
  `armarComprobantesCuenta`; la línea informativa de compensación del Mayor; y en
  `armarHistoriaComprobante`, el renglón " (por el neto)" de la factura (lee `validacion.base`)
  y las dos comparaciones de `origen === 'compensacion'` (CF-7). Dos correcciones que dejó la
  aplicación: **el archivo NO importa nada de `compensacion.util.ts`** —arma las compensaciones
  del Mayor por su cuenta— y **las dos comparaciones del origen están en
  `armarHistoriaComprobante`, no en `armarMayor`**, que es donde este documento y el
  relevamiento de B3 las ubicaban. `resumirCuentaEntidad` no tenía ningún término de
  compensación: no hubo nada que sacar.
- `raiz/finanzas-nueva/cuenta-entidad/cuenta-entidad.component.ts` y su template: el `case`
  `'compensacion'` del mapeo de etiqueta y clase, la columna "Compensado" de la tabla en
  pantalla, la rama de `verLineaMayor` que abría la historia para una línea de compensación, y
  la frase del Mayor sobre las compensaciones en gris.
- `raiz/finanzas-nueva/modales/historia-comprobante/historia-comprobante.component.ts` y su
  template (encontrado en el barrido de B4a): el getter `tieneCompensaciones`, que usa
  `compensacionesDe`, y el getter `neto`, que usa `netoDe`; el template muestra "Neto: …".
- `servicios/informes-liq/informe-liq.service.ts`: el texto " — importe = neto (con
  compensaciones)" del log de `vincularFactura`, que lee `validacion.base` (encontrado en el
  barrido de B4a).
- `movimiento-fin.util.ts`: la rama de `validarAnulable` (CF-9); la entrada `compensacion` de
  `ETIQUETA_ORIGEN`; el mensaje de `validarDatosMovimiento` (CF-13).
- `resumen-finanzas.util.ts`: los textos de la alerta en `armarAlertas` (CF-11).
- `exportacion-finanzas.util.ts`: la columna "Compensado" de la hoja de comprobantes, la
  etiqueta "Compensación" del Mayor y la nota "Las compensaciones son informativas (no mueven
  el saldo)".

**Servicios**
- `InformeLiqService`: las cinco entradas que escriben compensaciones — `crearNuevo` (modos
  `'borrador'` y `'emitido'`), `emitirBorrador`, `editarDatos`, `editarInformeOp` y
  `revertirEmitido` (que las libera).
- `InformeLiqFactoryService`: `aplicarCompensaciones`,
  `valoresFinancierosConCompensado`, el parámetro `totalCompensado` de
  `valoresFinancierosIniciales`, y el término en `recalcularTotal` y
  `recalcularValoresFinancieros`.
- `FinanzasConsultaService`: `obtenerCompensables`.

**Pantallas**
- `CompensacionesLiqComponent` (`shared/modales/compensaciones-liq/`): **se elimina** —
  componente, template y estilos, y su declaración en el módulo.
- `LiquidacionNuevaComponent`: la lista `compensaciones`, `saldoCompensable`,
  `totalCompensaciones`, `neto`, `abrirCompensaciones`, `quitarCompensacion`, el bloque del
  resumen de confirmación y lo que manda en `DatosLiquidacion`.
- `InformeLiqNuevoDetalleComponent`: ídem, más `compensacionesCambiaron`,
  `compensacionesSinGuardar`, `totalCompensacionesEditado`, `netoEditado`, `netoInvalido` (que
  pasa a la función nueva, CF-8) y el campo en `CambiosDatosLiq`.
- `VincularFacturaLiqComponent`: el import de `netoDe` y el bloque FC2 que muestra el neto.
- `CuentaEntidadComponent`: la etiqueta y la clase del tipo de línea `'compensacion'`.

**Datos de entrada de los servicios**
- `DatosLiquidacion.compensaciones` y `CambiosDatosLiq.compensaciones`.

**Herramientas de demo**
- `GeneradorCircuitoService` (CF-12).

**Tests y fixtures**
- `cuentas-finanzas.fixtures.ts` y `cuentas-no-regresion.esperado.json` (§7).

**Reglas, índices y Cloud Functions: nada.** `firestore.rules` no tiene validación de campos
sobre `informesLiq` ni `movimientosFin` (sólo el mapeo de `moduloDe()` a `finanzas`),
`firestore.indexes.json` no indexa ningún campo de compensación y ninguna Cloud Function toca
liquidaciones. Verificado en el relevamiento, §1.10.

---

## 6. Lo que NO se retira

Resumen, porque es lo que distingue este frente de un borrado:

1. **El rechazo de un total negativo** (CF-8), reformulado y con las dos réplicas de UI
   llamando a la función.
2. **`validarDocumentoImputable`** y su exigencia de `'facturado'` (CF-1). Nada de este frente
   la toca.
3. **El aviso F23** del modal de ajustes (CF-10), con el destino reescrito.
4. **La rama F7b de `validarAnulable`** (`'cierre'` / `'devolucion'`).
5. **Los ajustes de la liquidación** (`DescuentoLiq`, `descuentos`, `AjustesLiqComponent`), que
   son los que el cliente mantiene. Este frente no los toca.
6. **La escritura de `valores.neto`**, hasta que B4 retire sus lectores. Ver el invariante de
   abajo.

### Invariante del `neto` mientras el campo exista (encontrado en B2)

> **Mientras `valores.neto` exista y tenga lectores, todo escritor de `valores.total` tiene que
> escribir `valores.neto` en la misma escritura.**

El porqué, que es lo que lo hace no obvio: sin compensaciones los dos valen lo mismo, y la
única forma de que difieran es que uno se actualice sin el otro. **Pero esa diferencia no se lee
como "están desincronizados": se lee como "hay compensaciones".**
`VincularFacturaLiqComponent.tieneCompensaciones` es `Math.abs(neto − total) >= 0.01` —
numérico, no mira el arreglo de `compensaciones`— y `validarFacturaContraInforme` acepta el
importe si coincide con el total **o** con el neto, estampando `base: 'neto'`. Un `neto` viejo
no es un campo muerto: hace que la app **acepte una factura por el importe anterior**, sobre un
emitido, que es justo donde se vincula.

Apareció en B2: el marco pedía que `editarInformeOp` dejara de recalcular el neto, y cumplirlo
habría abierto exactamente ese agujero, porque `InformeLiqFactoryService.crear` sigue naciendo
toda liquidación con `neto = total`. Se mantuvo la escritura.

Dónde se cumple hoy, después de B2: `crearNuevo` y `editarDatos` pasan por `recalcularTotal`,
que fija `neto`; `editarInformeOp` escribe la clave explícitamente; `emitirBorrador` y
`revertirEmitido` no tocan `total`. **B3 y B4 pueden romperlo igual**, así que vale para los dos.

---

### Transitorios conocidos, y una nota de contrato

Tres cosas que durante el frente se ven raras y no son bugs. Las tres se cierran con la
regeneración de demo en B6, y ninguna existe en Vantruck.

1. **Entre B2 y B4**, el único documento compensado de demo sigue mostrando su compensación en
   la cuenta y en el Mayor, aunque el detalle de la liquidación ya no la muestre: esos lectores
   son de B4.
2. **Desde B3 y hasta B6: no anular en demo los dos anticipos compensados de
   `8e0UzTMTUJVJKgXVEN5k`.** Retirada la rama de `validarAnulable` (CF-9), anularlos restaría su
   importe de `totalCobrado` en vez de `totalCompensado`, porque `reversionesDe` no distingue el
   origen. No alcanza a ningún dato nuevo —nada escribe más ese origen— y en Vantruck no existe.
   **No se agrega una guarda** para un caso que sólo toca dato legado que está por desaparecer.
3. **Desde B4**, un Recibo sobre un movimiento legado muestra la etiqueta genérica en la columna
   de aplicación, en vez de "Compensación en liquidación" (CF-7, punto 4).

**Nota de contrato, encontrada al escribir el test de CF-9: `sinImputar` sólo significa algo en
un movimiento `'vigente'`.** `anular` escribe `estado` y `anulacion`, y deja las `imputaciones`
y el `sinImputar` como historia; los lectores descartan el movimiento por su estado. Es lo
correcto y no se cambia: devolverle el saldo sin imputar a un movimiento anulado publicaría un
anticipo disponible sobre un movimiento que no existe. Un lector futuro que olvide filtrar por
estado vería ese saldo fantasma. No se registra como deuda: es el comportamiento documentado y
hoy todos los consumidores lo cumplen.

## 7. La red de tests y la foto de no regresión

Dos hechos del relevamiento, que juntos definen el procedimiento:

- **Ningún spec prueba las compensaciones como comportamiento.** No hay un test que falle
  cuando el retiro esté mal hecho.
- **Si `InformeLiqNuevo.compensaciones` sale del tipo, `cuentas-finanzas.fixtures.ts` deja de
  compilar y no corre ninguno de los 731 tests.** El tipo y el fixture están acoplados, y eso
  obliga a que salgan en el mismo bloque.

Y un tercero, que confirmó la mutación de B1 (2026-11-30): **con la guarda de total invertida
—un estado en que se rechazaría toda liquidación de total positivo— no falló ningún test fuera
de `finanzas.util.spec.ts`.** Es decir que **ningún spec pasa por `crearNuevo`,
`emitirBorrador`, `editarDatos`, `editarInformeOp` ni `revertirEmitido`.**

**Corrección importante (B3).** Una versión anterior de esta sección concluía de ahí que "el
lado de escritura no lo cubre nada". Era una generalización indebida a partir de una sola
mutación, y la mutación de B3 la desarmó: al romper `reversionesDe` falló, entre otros, un spec
de `MovimientoFinService`. Lo correcto es distinguir los dos servicios:

- **`MovimientoFinService` sí tiene red.** `servicios/finanzas-nueva/movimiento-fin.service.spec.ts`
  trae un doble de la base y ejercita `anular` de punta a punta. El test de CF-9 se anidó ahí
  para reusarlo.
- **`InformeLiqService` no tiene ninguna.** Sus cinco orquestadores no los recorre ningún spec.
  Construirle un arnés es un frente propio: sus escrituras van por `commitEnTransaccion`, no
  por el camino que el doble existente cubre.

**Una tercera laguna, que descubrió la mutación de B4a (2026-12-01):** quitarle `celdasAjuste` a
la fórmula del Total del renderer de Excel **no hace fallar ningún test**. La cadena de fórmulas
de `ExcelTabularService` —el `SUM` del subtotal, la suma del total y la Tabla de Excel real— no
tiene ninguna red automática, y ese renderer lo usa **todo informe tabular de la app**, no sólo
la liquidación. Su única verificación es abrir el archivo descargado. Es anterior a este frente
y se registra como deuda; escribirle un spec es trabajo propio.

**Y una cuarta, de la mutación de B4b:** invertir el `orden` intradía del Mayor (los
movimientos antes que los documentos) **no hace fallar nada**, porque ninguna entidad del
fixture tiene un documento y un movimiento el mismo día, que es el único caso donde ese orden
importa. Es un caso real y frecuente —una liquidación emitida y un cobro el mismo día—, así que
la laguna sobrevive al frente. Se tapa agregando un caso al fixture, y **no se hizo en B4b a
propósito**: habría sumado líneas nuevas al diff de la foto que ese bloque tenía que justificar
contra cinco categorías. Queda como deuda.

**Y una quinta, de la mutación de B5, que es la más de fondo:** con el signo de `totalAjustado`
invertido en `saldoDe` **no fallaba nada**. Ningún spec llamaba a `saldoDe` ni a
`normalizarValoresFinancieros` sobre un informe con ajustes —el helper del fixture los fija en
0— y, el dato que importa, **`aplicarImporte` calcula el saldo con su propia fórmula sin pasar
por `saldoDe`**. O sea que el invariante sobre el que descansa todo Finanzas está **escrito dos
veces en el mismo archivo**, y hasta B5 ninguna de las dos copias tenía cobertura con ajustes.

La cobertura se cerró en el cierre de B5 con cuatro tests, y las dos mutaciones ahora fallan por
separado: cada test cubre su copia. **La duplicación queda**, y consolidarla es trabajo propio:
`aplicarImporte` lo usan todos los caminos de escritura de Finanzas y recién ahora tiene red.

**Consecuencia práctica, acotada a lo que corresponde: es en B5 donde "los tests en verde" no
verifica el bloque**, porque es el que toca `InformeLiqService`. B2 ya se cerró con una pasada
manual por ese mismo motivo. B4 toca sobre todo funciones puras y el Mayor, y eso **sí** lo
cubre la foto.

### Pasada manual en demo — B2 y B5

Dos pasadas, una al cerrar B2 y otra al cerrar B5, sobre demo y con un usuario `dev` o
`admin`. En cada una, sobre una entidad con anticipos sin imputar:

1. Armar una liquidación nueva y **guardarla como borrador**: no tiene que haber ningún lugar
   donde elegir compensaciones, y el total tiene que ser el de las operaciones más los ajustes.
2. **Emitir** ese borrador: el movimiento del anticipo no tiene que cambiar su `sinImputar`.
3. Abrir el detalle de un **emitido** y editarle los ajustes: tiene que guardar, y seguir sin
   ofrecer compensaciones.
4. **Revertir** un emitido: no tiene que liberar nada ni tocar ningún movimiento.
5. **Vincular una factura** por el total: tiene que validar contra el total, sin opción de neto.
6. Después de facturar, **Imputar saldo** del anticipo contra ese informe: tiene que dejarlo
   imputado con `origen: 'saldo'` y bajar el saldo del informe.
7. Descargar el **Excel y el PDF** de la liquidación: el pie no tiene que tener ninguna línea
   de compensación ni "Neto".

El paso 6 es el que prueba que el camino nuevo quedó completo, y es el único de los siete que
no es una comprobación de ausencia.

### Línea de base (del árbol, 2026-11-30)

- `npm run test:ci`: **731 de 731**, todos SUCCESS.
- `npm run build:demo`: sale bien, **9 advertencias**, ninguna en un archivo de compensaciones.
  Bundle inicial 1,53 MB.

Cualquier desvío de estos dos números durante el frente es un hallazgo, no ruido.

### Qué contiene hoy la foto

De `cuentas-no-regresion.esperado.json`, relevamiento §5.4:

| Dónde | Cantidad |
|---|---|
| `porEntidad.cliente_c1.mayor.lineas` → línea `tipo: 'compensacion'` | 1 |
| `porEntidad.cliente_c1.mayorRango.lineas` → la misma | 1 |
| `porEntidad.cliente_c1.libro`, hoja Mayor → la fila "Compensación" | 1 |
| `porEntidad.*.comprobantes[].compensado` | 12 campos (c1: 6, c3: 1, h1: 4, h2: 1), todos 0 |
| `porEntidad.*.libro`, hoja Comprobantes → columna "Compensado" | 5 columnas + sus valores |
| `porEntidad.*.libro`, hoja Mayor → la nota "Las compensaciones son informativas…" | 5 |
| `alertas` → "Anticipos sin compensar (+60 días)" | 1 (título y descripción) |

Hay **un solo caso con compensación real** (`cliente_c1`, 3 apariciones) y la columna, la nota
y la alerta están en **las cinco** entidades. Sacar las compensaciones mueve la foto en las
cinco cuentas, no sólo en `cliente_c1`.

### Procedimiento

1. **Antes de tocar nada:** `npm run capturar:cuentas` y confirmar que el diff contra
   `cuentas-no-regresion.esperado.json` es **vacío**. Si no lo es, la red ya está
   desincronizada y eso se resuelve antes de empezar el frente, no durante.
2. **B1 a B3 no deberían mover la foto.** Si la mueven, es un hallazgo: se investiga antes de
   seguir, no se acepta.
3. **B4 la mueve a propósito.** Se lee el diff **línea por línea** y se justifica cada una
   contra la tabla de arriba. **Cualquier línea de diff que no esté en esa lista es un efecto
   no previsto y detiene el bloque.** Recién con el diff entero justificado se acepta la foto
   nueva.
4. **B5 no debería moverla otra vez** (el tipo ya no se lee). Mismo criterio si la mueve.

Regenerar la foto antes de leer el diff resetea la red de no regresión de toda la cuenta y el
Mayor a lo que haga el código nuevo. Es el riesgo más alto del frente y es de procedimiento,
no de código.

**Un límite del procedimiento, que apareció en B4b.** Justificar el diff *por categoría* no
alcanza cuando un retiro mueve algo más que lo que nombra. La fila de totales de la hoja de
Comprobantes del export **suma por índice de columna**: al sacar "Compensado" había que
reajustar los índices, y de no hacerlo la fila habría quedado corrida — con su diff cayendo
dentro de la categoría "columna Compensado", o sea justificado por error. Lo que detectó el
problema fue leer el código del retiro, no el diff de la foto. **La categoría dice que una línea
*puede* haber cambiado, no que haya cambiado bien.**

### Verificación por mutación

Donde el frente agrega o conserva comportamiento, se verifica rompiendo a propósito:

- **CF-8:** romper la guarda nueva de total negativo y confirmar que falla el test que tiene
  que fallar, con el mensaje que corresponde. Revertir.
- **CF-9:** romper el test nuevo de `anular` sobre una imputación `'saldo'` y confirmar que
  falla donde corresponde. Revertir.

Y un conteo, no una mutación, por lo que dejó ver B1: cuando B5 retire `errorNeto`, **confirmar
que `errorTotalLiq` sigue apareciendo exactamente cuatro veces en `informe-liq.service.ts`**.
El compilador no protege esto: si una de las cuatro llamadas se borra junto con la línea de
`errorNeto` que tiene al lado, nada falla y la guarda queda con un agujero en un orquestador.
No hay ningún test que pase por esos cuatro sitios.

### Un residuo del fixture que no se hereda

El relevamiento dejó sin determinar si es deliberada la incoherencia del caso `L2` del fixture
(una compensación de 100 con `totalCompensado` en 0 y sin el movimiento `mc`; el fixture la usa
sólo para la línea del Mayor, que no mira `totalCompensado`, y no hay comentario que lo
explique). Al reescribir el fixture **no se hereda**: los casos nuevos tienen que ser
coherentes entre las dos caras.

---

## 8. Plan de bloques

El orden no es arbitrario: **consumidores primero, modelo al final**, que es el patrón del
proyecto, con dos acoplamientos que lo fuerzan.

- La guarda de total negativo (CF-8) va **antes** de retirar `errorNeto`, para que no haya un
  momento del frente sin guarda.
- El tipo y el fixture salen **juntos** (§7), porque si el tipo sale primero no corre ningún
  test.

**Regla de trabajo, aprendida a costa de tres replanteos en este frente (B3, B4a y el supuesto
sobre el Mayor).** Un bloque que retira **un campo del modelo o un miembro de una unión** se
define por el **barrido de sus lectores**, no por una lista escrita de antemano. Las tres veces
el error tuvo la misma forma: programar el retiro a partir de los lectores conocidos. Si el
barrido devuelve un lector que el marco no tiene, el bloque **no se amplía sobre la marcha**: se
replantea, y el lector decide a qué bloque pertenece el retiro. El corolario práctico es que el
barrido lo hace quien tiene el árbol entero —Claude Code—, y el marco se escribe sobre su
resultado, no sobre la lectura parcial del diseño.

Cada bloque deja el código compilando y los 731 tests en verde. Una propiedad que lo hace
posible: FC1 se construyó compatible hacia atrás —`compensaciones`, `totalCompensaciones` y
`neto` son opcionales y los lectores toleran su ausencia (`compensacionesDe`, `netoDe`)—, así
que la retirada también puede ser compatible hacia atrás.

### B1 — La guarda de total negativo (aditivo)

CF-8. Función nueva sobre `total`, con mensaje en términos de ajustes, y sus tests. Los cuatro
callers de servicio la llaman **además de** `errorNeto`, que sigue existiendo: todavía no se
retira nada.

**El bloque no cambia qué se acepta y qué se rechaza**, y se puede demostrar: con
compensaciones ≥ 0, `neto ≥ 0` implica `total ≥ 0`, así que `errorNeto` ya cubre hoy el caso
que cubre la función nueva. Lo único que cambia es el mensaje del caso de total negativo, que
deja de hablar de compensaciones de $ 0,00. Por eso los tests de la función nueva son unitarios:
a través del servicio el caso no es alcanzable mientras `errorNeto` esté.

**Las dos réplicas de UI no se tocan acá.** Su condición sobre el neto todavía es la correcta
—las compensaciones existen—, y los dos componentes se reescriben en B2: arreglarlas en B1
sería escribir código que B2 borra.

### B2 — Retiro del gesto en Liquidación

CF-1, CF-2 parcial. Se elimina `CompensacionesLiqComponent`; `LiquidacionNuevaComponent` e
`InformeLiqNuevoDetalleComponent` dejan de ofrecer y de mandar compensaciones;
`DatosLiquidacion.compensaciones` y `CambiosDatosLiq.compensaciones` salen; las cinco entradas
de `InformeLiqService` dejan de escribirlas y `revertirEmitido` deja de liberarlas.

**Acá se saldan las dos réplicas de UI** (CF-8): la condición copiada de `netoInvalido` en el
detalle y la del neto en `puedeConfirmar` de `LiquidacionNuevaComponent` pasan a ser una
llamada a la función de B1 sobre el `total`.

**Y acá sale también la mitad de retiro de CF-12**, el generador de circuito y su panel: es un
escritor del gesto y el retiro de `DatosLiquidacion.compensaciones` lo rompería. El porqué
está en CF-12.

El modelo y los lectores quedan en pie: una liquidación nueva nace sin el campo, que es el caso
que los lectores ya manejan. **Al terminar este bloque el comportamiento visible ya es el que
pidió el cliente.** Queda una incoherencia transitoria conocida, y no es un bug: el único
documento compensado de demo sigue mostrando su compensación en la cuenta y el Mayor (que son
de B4) aunque el detalle ya no la muestre. Se va con la regeneración de demo en B6.

### B3 — Retiro de la cara Finanzas

CF-7, CF-9, CF-13. `'compensacion'` fuera de `OrigenImputacionFin`; `obtenerCompensables` y
`CompensableFin`; la rama de `validarAnulable` con su test nuevo; la entrada de
`ETIQUETA_ORIGEN`; el mensaje de `validarDatosMovimiento`.

### B4 — Documento, factura, cuenta y alerta (en dos pasadas)

Se desdobla porque son unos trece archivos, tres asuntos distintos y **sólo uno mueve la
foto**. Aislar el movimiento de la foto es el propósito del procedimiento de §7: mezclado con
el diff del documento, el chequeo de "cada línea del diff tiene que estar en la lista" se
degrada.

#### B4a — El documento de la liquidación (CF-2, parcial)

`pie` en `documento-liq.util.ts`; `LineaPieDoc['tipo']` en `documento-tabular.ts`; y los dos
renderers compartidos de `servicios/exportacion/`, de donde salen el acumulador de celdas de
compensación, la rama de fórmula del neto y `celdaTotal`, su único lector.

**No mueve la foto** (el documento de la liquidación no está en ella) y **toca el renderer que
usa todo informe tabular de la app**, así que su verificación es la descarga manual: que el pie
termine en el Total y que la celda del Total siga siendo una fórmula que recalcula.

#### B4b — La factura y Finanzas (CF-2 resto, CF-3, CF-7, CF-11)

`validacion.base` y todos sus lectores; `validarFacturaContraInforme`;
`VincularFacturaLiqComponent`; la marca "(neto)" del detalle;
`FilaComprobanteCuenta.compensado`, el renglón informativo del Mayor y `resumirCuentaEntidad`
en `cuenta-entidad.util.ts`; `CuentaEntidadComponent`; `historia-comprobante.component.ts` y su
template; `exportacion-finanzas.util.ts`; `armarAlertas`; y CF-7 completo con sus cinco
lectores.

**Acá se mueve la foto.** Se aplica el procedimiento de §7, paso 3.

**Las dos escrituras de `valores.neto` NO salen en B4** (corregido al aplicar B4a): se mueven a
**B5**. `editarDatos` escribe el neto a través de `recalcularTotal`, que vive en el factory, y
cuando B5 retire el campo de `ValoresLiq` el compilador fuerza las dos escrituras afuera.
Sacarlas a mano en B4 sería trabajo sin red. Una vez que B4b retira los lectores, el neto queda
escrito y sin leer, y el invariante de §6 se cumple de forma trivial.

### B5 — Retiro del modelo (con el fixture)

CF-4, CF-5, CF-6. `ValoresLiq.totalCompensaciones` y `.neto`;
`InformeLiqNuevo.compensaciones`; `CompensacionLiq`; `ValoresFinancierosLiq.totalCompensado`;
`AcumuladoFinanciero`, `saldoDe` y `normalizarValoresFinancieros`; los helpers del factory;
`compensacion.util.ts` entero, `errorNeto` incluida; **y `cuentas-finanzas.fixtures.ts` en el
mismo bloque.**

Arrastra además, todo forzado por el retiro de los campos:

- **Las dos escrituras de `valores.neto`**: la clave explícita de `editarInformeOp` y la que
  `editarDatos` escribe vía `recalcularTotal` en el factory.
- **`errorNeto` y sus cuatro callers** en `InformeLiqService`. Al sacarlos hay que confirmar que
  **`errorTotalLiq` sigue apareciendo cuatro veces** en ese archivo: las llamadas quedaron
  pegadas, el compilador no protege contra borrar una de más y ningún test recorre esos
  orquestadores (§7).
- El comentario de `DatosCrearInformeLiq.compensaciones` en `InformeLiqFactoryService`, que
  nombra `armarCompensaciones`, retirada en B3.

`escrituraMovimientoParcial` y `COLECCION_MOVIMIENTOS_FIN` ya salieron en B3 sin consumidores,
así que no queda nada que mudar al borrar el archivo.

### B6 — Generadores, F23 y documentación

CF-10 y la mitad de reproducción de CF-12 (el retiro ya salió en B2): `GeneradorCircuitoService`
gana el paso de imputar el anticipo con *Imputar saldo* después de pagar la factura; F23 con el
destino reescrito. Barrido de documentación: skills `modulo-liquidacion`, `modulo-facturacion` (la
fila de la compensación en "Contrato con Finanzas"), `modulo-finanzas` (FC1 / FC1b / FC2 / F30
/ F33 / F35 y la foto de no regresión), `CLAUDE.md`, el cierre de §10.4 de
`comprobantes-y-pagos-a-proveedores-externos.md`, y la entrada nueva en `migracion-vantruck`
(§10 de este documento).

**Se hace en dos pasadas, por quién escribe qué.** B6a es código: el paso nuevo del generador,
F23 y los comentarios. B6b es la documentación: las skills, que viven en `.claude/` y van por
Claude Code. En paralelo, del lado del diseño: las tres entradas de deuda en `CLAUDE.md`, la
entrada del CHANGELOG, el cierre de §10.4 de la spec de comprobantes externos y el estado final
de este documento. **`CLAUDE.md` no nombra las compensaciones en ninguna parte** (verificado al
cerrar B5), así que ahí no hay barrido: sólo se agregan las entradas.

**Las tres deudas que este frente descubrió y que B6 registra**, con cómo se descubrió cada una
(todas por mutación, y las tres son anteriores al frente):

1. La cadena de fórmulas de `ExcelTabularService` no tiene red automática, y la usa todo
   informe tabular de la app (B4a, §7).
2. El orden intradía del Mayor tampoco, porque ninguna entidad del fixture tiene un documento y
   un movimiento el mismo día (B4b, §7).
3. El invariante del saldo está escrito dos veces en `finanzas.util.ts` (B5, §7). La cobertura
   ya se cerró; la duplicación queda.

El barrido incluye los comentarios de código que quedaron describiendo el camino viejo y que B4b
dejó a propósito para acá: `generador-cobros.service.ts`, `movimiento-fin.service.ts` y
`movimiento-fin.ts`. **Los textos de pantalla no esperaron a B6**: los tres que habían quedado
falsos se corrigieron al cerrar B4b, porque un texto de ayuda que enuncia una regla que el
sistema ya no aplica es un defecto, no documentación vieja.

Al cerrar: regenerar demo (Limpieza → Operaciones → Cobros/Anticipos → Circuito → Cobros y
pagos), que es lo que retira de los datos la única liquidación compensada.

---

## 9. Fuera de alcance

- **Factura A o C y razones sociales por entidad** (devoluciones 2 y 3 del cliente). Frente
  propio. Este frente sólo le libera el nombre `neto` (CF-4), que es el único acoplamiento.

  **Lo primero que ese frente tiene que resolver, encontrado al barrer las skills en B6b y
  verificado en el código:** `validarFacturaContraInforme` hace
  `Math.abs(qr.importe - liq.valores.total) < 0.01`, y `qr.importe` del QR de AFIP es el
  **importe total del comprobante**. En una factura A ese importe trae el IVA y el `total` del
  informe es la base (CF-3), así que **toda factura A se vincula con `importeOk` en falso**. Por
  D8 vincular con discrepancia está permitido, con confirmación, y queda registrado, así que no
  bloquea: lo que rompe es la utilidad de la señal, que queda en falso siempre justo para el
  caso que debería detectar. No es una regresión de este frente —antes la validación aceptaba
  `total` o `neto`, y ninguno de los dos era base + IVA—, pero CF-3 lo vuelve explícito. La skill
  `modulo-facturacion` tenía una línea que afirmaba que el total ya incluía IVA: era falsa y se
  retiró en B6b.
- **Más de una factura por liquidación** (devolución 5). Frente propio. CF-3 lo deja posible.
- **El atraso contado a la fecha de la factura real** (devolución 4). Frente propio.
- **Arreglar `reversionesDe` para que discrimine por origen.** No hace falta: el retiro la
  vuelve correcta por construcción (CF-9).
- **Permitir imputar sobre un informe `'emitido'`.** Descartado explícitamente por la
  respuesta 3 del usuario. No se toca `validarDocumentoImputable`.
- **Mover `DIAS_ALERTA_ANTICIPO`.** Se revisa con datos (CF-11).
- **El modelo viejo `interfaces/informe-liq.ts`**, del que `AjustesLiqComponent` todavía
  importa `Descuento`. Es higiene conocida y no es de este frente.

---

## 10. Restricción nueva para la migración a Vantruck

**Hecho confirmado por el usuario (2026-11-30): en Vantruck hay anticipos cargados como
renglón de ajuste.**

Esto cierra lo que el relevamiento había dejado abierto (§"Lo que no pude determinar", punto 1)
y tiene una consecuencia que no es de este frente pero que hay que registrar ahora, porque el
día del corte es tarde.

En `main`, el renglón de ajuste con concepto libre **baja el `total`** de la liquidación, baja
lo que se debe, fija el importe contra el que se valida la factura y sale impreso. Entonces:

> **Las liquidaciones históricas de Vantruck ya tienen el anticipo neteado adentro de su
> total.** Si la apertura de saldos carga esos anticipos otra vez como movimientos con
> `sinImputar`, el anticipo se descuenta dos veces: una dentro del total histórico y otra como
> saldo a favor pendiente de imputar.

Es una restricción del mismo tipo que la que ya está registrada para los ajustes de motivo
`'apertura'` (que tienen que imputarse sobre informes `'facturado'` o nacen atrapados).

Lo que hay que decidir cuando se diseñe la apertura, y que **no se decide acá**: si los
anticipos ya neteados en liquidaciones históricas simplemente no se cargan, o si se cargan con
su imputación hecha de entrada para que la historia quede completa y el saldo en cero.

Y una segunda entrada, de capacitación y no de código: el día del corte el usuario deja de
tener el camino del renglón de ajuste como forma de descontar un anticipo. F23 sólo avisa
(CF-10), así que el camino sigue físicamente disponible: hay que decirle explícitamente cuál es
el camino nuevo (registrar el anticipo en Finanzas e imputarlo al pagar la factura).

Las dos van a la skill `migracion-vantruck`.

---

## 11. Registro de avance

| Bloque | Estado | Commit | Notas |
|---|---|---|---|
| Foto base (§7, paso 1) | **hecho** (2026-11-30) | — | diff vacío: la red estaba sincronizada |
| B1 — Guarda de total negativo | **commiteado** (2026-11-30) | — | `errorTotalLiq` en `finanzas.util.ts`, llamada en los cuatro orquestadores antes de `errorNeto`. 734/734 tests (731 + 3). Build con las mismas 9 advertencias. Foto sin movimiento. La mutación dejó ver que ningún spec pasa por los orquestadores (§7) |
| B2 — Retiro del gesto en Liquidación | **aplicado**, pasada manual OK (2026-11-30) | — | Nada escribe compensaciones: eliminado `CompensacionesLiqComponent`, retirado el eje de los dos modales, de `DatosLiquidacion`/`CambiosDatosLiq` y de las cinco entradas; `InformeLiqService` no escribe más en `movimientosFin`. Retiro de CF-12 en el generador de circuito y su panel. Las dos réplicas de UI de CF-8 pasaron a `errorTotalLiq`. 734/734, build con las mismas 9 advertencias, foto sin movimiento. **Desvío del marco, aceptado:** se conservó la escritura de `valores.neto` — ver el invariante de §6 |
| B3 — Retiro de la cara Finanzas | **commiteado** (2026-12-01) | — | Nada propone ni registra una compensación. `compensacion.util.ts` queda con cuatro supervivientes de lectura (`totalCompensacionesDe` tampoco tenía consumidores); fuera `obtenerCompensables` y `CompensableFin`; fuera la rama de compensación de `validarAnulable` (CF-9) y reescrito el mensaje de CF-13. **CF-7 se movió a B4**: el tipo no podía salir antes que sus cinco lectores. Tests nuevos: tres puros de CF-9 más uno de punta a punta en `movimiento-fin.service.spec.ts`. 738/738, build con las mismas 9 advertencias, foto sin movimiento |
| B4a — El documento de la liquidación | **commiteado** (2026-12-01) | — | El pie termina en el Total; `LineaPieDoc['tipo']` sin `'compensacion'` ni `'neto'`; los dos renderers sin la fórmula del neto, con la del Total intacta. 738/738, foto sin movimiento, descarga manual de Excel y PDF correcta. Los puntos de la factura se movieron a B4b: `validacion.base` tenía dos lectores fuera del marco |
| B4b — La factura y Finanzas | **commiteado** (2026-12-01) | — | Nada en la app lee una compensación. Tres tramos: `validacion.base` y sus cuatro lectores, después el campo; cuenta, Mayor, exports y alerta (CF-11, umbral en 60); CF-7 completo. `compensacion.util.ts` queda con `errorNeto` sola. Hallazgo: la fila de totales del export suma por índice de columna y hubo que reajustarlos. Foto recapturada: +7 / −99 líneas, todas en las cinco categorías. Dos specs actualizados (los 11 de no regresión y la fila de prueba de `exportacion-finanzas`, con sus 200 de `compensado` a `cobrado` para conservar el caso parcialmente pagado). Cierre: el fallback de la columna de origen del detalle y los tres textos de pantalla que habían quedado falsos |
| B5 — Retiro del modelo (con el fixture) | **commiteado** (2026-12-01) | — | El modelo salió entero y `compensacion.util.ts` está borrado. Invariante en `total − totalCobrado − totalAjustado`. Bloque ciego: ningún spec recorre los orquestadores ni el factory, así que lo verificaron el diff y la pasada manual, **incluido un ajuste negativo mayor que el total en los cuatro caminos** — lo único que distingue cuatro llamadas a `errorTotalLiq` bien puestas de cuatro mal puestas. Quinta laguna encontrada y su cobertura cerrada con cuatro tests. 742/742, foto sin movimiento como estaba previsto |
| B6a — Generador, F23 y comentarios | **commiteado** (2026-12-01) | — | El paso de imputación en `GeneradorCobrosService` modo `'cobros'` (no en el circuito: ver CF-12), F23 con el destino reescrito, los comentarios del camino viejo y el puntero a esta spec repuesto en el JSDoc de `errorTotalLiq`. 742/742, y ningún test recorre el generador: lo verificó la corrida sobre demo — 13 imputaciones por $ 2.456.000, la columna Anticipos bajó exactamente ese importe |
| B6b — Skills (Claude Code) | **aplicado** (2026-12-01) | — | Seis skills: `modulo-finanzas`, `modulo-liquidacion`, `modulo-facturacion`, `herramientas-demo`, `exportacion-excel-pdf` y `subsistema-log` (su tabla de cobertura listaba una escritura a `movimientosFin` desde `InformeLiqService` que ya no ocurre, y esa tabla es el inventario que tiene que estar completo antes del corte). Se retiró de `modulo-facturacion` una línea falsa que afirmaba que el `total` ya incluía IVA, de donde salió la precondición del frente de factura A/C anotada en §9 |
| B6b — Documentación (diseño) | **hecho** (2026-12-01) | — | Las tres entradas de deuda en `CLAUDE.md`, la entrada del CHANGELOG (una por frente), el cierre de §10.4 de la spec de comprobantes externos y este registro |
