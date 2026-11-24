# Auditoría — camino de cierre de una operación y los datos que lo habilitan

> **Superada en parte (2026-11-24, frente vigencia de tarifas y recálculo, `2545d10`–`807fac8`):** B1 afirma dos cosas y el frente volvió falsa sólo una.
> - **Sigue en pie, y es la premisa de ese frente:** la `RefTarifaAplicada` se elige antes del alta (`operaciones-editor`) y queda congelada en el alta. Ningún camino vuelve a elegirla salvo el recálculo por vigencia (`OperacionService.recalcularPorVigencia`), que la re-apunta a la versión del mismo linaje que rige en `op.fecha`. El cambio de sección y categoría de una Personalizada en `ModalDetalleOpComponent` (sólo con la operación abierta) no es una excepción: conserva el `idTarifa`, es decir, la misma versión.
> - **Queda superada:** que con la operación cerrada se edite "sólo la documentación". `ModalDetalleOpComponent.ngOnInit` recalcula en cualquier ciclo, y `editarOperacion` guarda ese `valoresNuevos` sin tocar los InformeOp, `resumenesOp` ni `comisionesVenta` (contradicción 4 de ese frente). El único detector es el aviso `'otroLadoDesfasado'` del recálculo por vigencia, que lo informa y no lo corrige.
>
> Registro vigente: CLAUDE.md, "Deuda abierta", entrada "Editar la documentación de una cerrada desincroniza"; diseño en `docs/disenos/vigencia-de-tarifas-y-recalculo.md`.

> **Superada (2026-11-17, frente cierre en lote, `4c7c672`–`ae272f9`):** ya no valen que `cerrarOperacion` no recalcula (contradicción 1: ahora recalcula con `calcularCierre` sobre un clon y rechaza si no coincide), que muta el objeto recibido, que su pre-chequeo de InformeOp no llama a `registrarError`, que `editarOperacion` es un `set` sin relectura ni transacción (ahora es transaccional, relee, compara contra una base y toma del documento lo que no posee), que las guardas de km y multiplicadores viven sólo en el form, que no existe una marca de "lista para cerrar" (contradicción 3: existe `listaParaCerrar`) ni que `puedeCerrar` compara contra la etiqueta; quedan contestadas las preguntas sobre `valoresNuevos` desfasado en demo y sobre la escritura sostenida en `general_AAAA_MM`; siguen en pie las deudas menores que lista y que el cierre escribe todos los campos de la copia. Estado actual: CLAUDE.md ("Coordinadores cerrarOperacion / editarOperacion y el cierre en lote" y "Deuda abierta"), skill `modulo-operaciones` y `docs/disenos/cierre-en-lote.md`.

Fecha: 2026-11-14 · Rama: refactor

## Alcance

Relevamiento previo a diseñar un cierre de operaciones en lote. Se relevó el cierre individual
tal como está hoy:

- **A.** El coordinador `OperacionService.cerrarOperacion`: firma, callers, guardas, lecturas,
  escrituras, tarifa, errores, round-trips y log.
- **B.** Los campos de `Operacion` que escribe el alta, los que se editan después y los que
  consume el cierre, con qué pasa en cada uno si llega en cero, vacío, nulo o `undefined`.
- **C.** Los documentos de `resumenesOp` y `comisionesVenta` que toca un cierre, y cuáles se
  comparten.
- **D.** La concurrencia del cierre con la edición y la baja de la misma operación.
- **E.** Permisos y reglas.
- **F.** El gesto actual en `tablero-op` y qué hay para seleccionar filas.
- **G.** Los precedentes de proceso largo en `/migracion`.

Se contrastaron CLAUDE.md y las skills `modulo-operaciones`, `modulo-reportes`,
`modulo-vendedores`, `modulo-tarifas`, `modulo-liquidacion`, `botones-y-permisos`,
`subsistema-log` y `herramientas-demo` contra el código.

**Fuera de alcance** (por instrucción): la capa de eventos y la automatización, las alertas de
la fase 1, Finanzas y `movimientosFin`, Liquidación, proformas y facturación más allá de los
`InformeOp` que crea el cierre, la migración a Vantruck y cualquier propuesta de diseño. No se
midió nada, no se leyeron datos de ningún proyecto y no se verificaron las reglas contra el
emulador: lo de reglas sale de leer `firestore.rules`.

## Contradicciones con la documentación vigente

1. **El coordinador no recalcula los valores: el cálculo de tarifa del cierre vive en el
   caller.** `OperacionService.cerrarOperacion` no llama a `ValoresTarifaService.calcularCierre`.
   Consume el `op.valoresNuevos` que trae el objeto que recibe
   (`ValoresOpService.calcularValoresCierre` sólo exige que no sea nulo). Lo recalculan los dos
   callers antes de llamarlo: `ModalDetalleOpComponent.recalcular` (en cada `valueChanges` del
   form y en `ngOnInit`) y `GeneradorOperacionesService.cerrar`.
   - La skill `modulo-tarifas` ("Motor") dice "**Cierre, edición de InformeOp y restaurar
     (`calcularCierre`)**: reusa las referencias congeladas…". Es cierto del gesto de cerrar,
     pero no del coordinador. `herramientas-demo` ("Generador") sí describe bien la secuencia del
     caller: "km; adicional en `op.adExtra` con `armarAdExtra`; `calcularCierre`; `cerrarOperacion`".
   - **Contra la premisa del encargo** ("el lote va a llamar a `cerrarOperacion`, no a
     reimplementarlo"): un caller que llame sólo a `cerrarOperacion` cierra con los
     `valoresNuevos` que quedaron escritos en el documento. Pueden ser los del alta, o los de la
     última edición si esa edición pasó por el modal (`recalcular` corre también en modo
     `editar`). Los km, multiplicadores y adicionales que tenga el documento no se vuelven a
     aplicar.
2. **Un comentario del código contradice al coordinador.** El JSDoc de
   `ModalDetalleOpComponent.cerrarOperacion` dice "registro de tarifa eventual best-effort, ver
   ese método". `OperacionService.cerrarOperacion` dice lo contrario y el código lo sostiene: el
   `RegistroOpEventual` va en la misma transacción ("si falla, no se cierra nada").
3. **No hay ninguna regla de "lista para cerrar", y ninguna documentación afirma que exista.** No
   aparece en CLAUDE.md ni en las ocho skills, y no hay ningún campo de ese tipo en `Operacion`
   (ver B4). No es una contradicción, pero se deja dicho porque el encargo lo pedía.
4. **Pregunta abierta de CLAUDE.md que queda contestada.** "Deuda abierta" pregunta si
   `firestore.rules` impone algo según el estado de la op. No impone nada: el archivo no
   referencia `resource.data` ni `request.resource.data` en ninguna regla (ver E3).

No se encontraron otras afirmaciones de CLAUDE.md o de las skills sobre el cierre que el código
no sostenga. Las guardas, las escrituras, las claves de resúmenes y comisiones, el log único
CERRAR y el mapeo `cerrar → editar` coinciden con lo documentado.

## Inventario de archivos

| Archivo | Tipo | Rol |
|---|---|---|
| `src/app/servicios/operaciones/operacion.service.ts` | Servicio | `cerrarOperacion`, `editarOperacion`, `bajaOperacion`, `leerOperacionEnTransaccion`, `guardaDisponibilidadEdicion` |
| `src/app/servicios/operaciones/operacion-factory.service.ts` | Factory | `crearOperacionBase`, `estadoInicial`, `opToFirestore`, `agregarEscrituraOperacionParcial` |
| `src/app/servicios/valores-op/valores-op/valores-op.service.ts` | Servicio | `calcularValoresCierre` (exige `valoresNuevos`) |
| `src/app/servicios/valores-op/valores-op-cliente/…`, `…/valores-op-chofer/…` | Servicio | `calcularValoresCliente` / `calcularValoresChofer` (valores del InformeOp) |
| `src/app/servicios/tarifario/valores-tarifa.service.ts` | Servicio | `calcularCierre`, `armarValoresNuevos`, `calcularLado`, `valoresEventual`, `armarRegistroEventual` |
| `src/app/servicios/tarifario/tarifario.service.ts` | Servicio | `agregarEscrituraRegistroEventual` |
| `src/app/servicios/informes-op/informe-op.service.ts` | Servicio | `existeParaOperacion`, `crearPar`, `agregarEscriturasCreacionPar` |
| `src/app/servicios/informes-op/informe-op-factory.service.ts` | Factory | `crear`, `resolverEntidad` |
| `src/app/servicios/reportes/resumenes-op/resumen-op-factory.service.ts` | Factory | `escriturasSuma`, `clavesDeOperacion`, `aporteDeOperacion` |
| `src/app/servicios/vendedores/comision-venta-factory.service.ts` | Factory | `escriturasCierre`, `comisionesDeOperacion`, `idComision` |
| `src/app/shared/utils/periodo.util.ts` | Util | `periodoDeFecha`, `sufijoMes` |
| `src/app/servicios/database/db-firestore.service.ts` | Servicio | `commitEnTransaccion`, `leerEnTransaccion`, `aplicarEscritura`, `commitBatch`, `getByFieldValue` |
| `src/app/servicios/log-registro/log-registro.service.ts` | Servicio | `agregarAlBatch`, `registrarError`, `ACCIONES_CON_DIFF` |
| `src/app/interfaces/operacion.ts`, `ref-tarifa-aplicada.ts`, `resultado.ts` | Interfaces | `Operacion`, `EstadoOp`, `RefTarifaAplicada`, `Resultado` |
| `src/app/raiz/operaciones/modal-detalle-op/modal-detalle-op.component.{ts,html}` | Componente | Único gesto de cierre de la app |
| `src/app/raiz/operaciones/tablero-op/tablero-op.component.{ts,html}` | Componente | Botón de cierre por fila, filtros, tabla propia |
| `src/app/shared/botones/btn-agregar/btn-agregar.component.ts` | Componente | Visibilidad por permiso del botón |
| `src/app/servicios/permisos/permisos.service.ts`, `matriz-esperada.json` | Permisos | `matrizBase.operaciones`, `mapaAccionCrud.cerrar` |
| `firestore.rules` | Reglas | `moduloDe`, `permitido` |
| `src/app/servicios/desarrollo/generador-operaciones.service.ts` | Servicio (demo) | Segundo caller de `cerrarOperacion` |
| `src/app/servicios/desarrollo/{recalculo-resumenes,recalculo-comisiones,limpieza-demo}.service.ts` | Servicios (dev) | Precedentes de proceso largo |
| `src/app/componentes/{generador-operaciones,recalculo-resumenes,recalculo-comisiones,limpieza-demo}/` | Componentes | UI de `/migracion` |
| `src/app/raiz/liquidacion/modales/liquidacion-nueva/`, `raiz/operaciones/carga-asignacion/`, `raiz/operaciones/operaciones-editor/` | Componentes | Precedentes de selección múltiple |

## Interfaces y tipos

`src/app/interfaces/operacion.ts`, `Operacion` (los campos que importan al cierre):

```ts
idOperacion: string;            // id del doc, no se persiste
numeroOperacion: number;
fecha: string;                  // 'YYYY-MM-DD'
km: number;
documentacion: DocumentoOperacion[];
hojaRuta: string;
observaciones: string;
cliente: RefCliente;            // { id, razonSocial, cuit, vendedor?: string[] /*LEGACY*/, comisiones?: AsignacionVenta[] }
chofer: RefChofer;
vehiculo: RefVehiculo;          // { id, dominio, categoria: { catOrden, nombre } }
proveedor: RefProveedor | null;
acompaniante: boolean;
acompanianteCant?: number;
informeOpCliente: string;
informeOpChofer: string;
datosTarifaEventual: DatosTarifaEventual | null;  // eventual ⟺ !== null
tarifaAplicadaCliente: RefTarifaAplicada | null;
tarifaAplicadaChofer: RefTarifaAplicada | null;
valoresNuevos: Valores | null;
multiplicadorCliente: number;
multiplicadorChofer: number;
adExtra: AdicionalExtraOp | null;
tarifaBaseManualCliente?: number | null;
tarifaBaseManualChofer?: number | null;
estado: EstadoOp;               // { ciclo: 'abierta'|'cerrada'|'liquidada'; liquidacion: {cliente, chofer}; proforma: {cliente, chofer} }
lockLiquidacion?: { usuario: string; timestamp: number; };
resumenProcesado?: boolean;
```

`Valores` (`valoresNuevos`): `cliente: { acompValor, kmAdicional, tarifaBase, aCobrar, adExtraValor? }`
y `chofer: { acompValor, kmAdicional, tarifaBase, aPagar, adExtraValor? }`. `tarifaBase` se
guarda sin multiplicar; `aCobrar`/`aPagar` ya lo incluyen.

`src/app/interfaces/resultado.ts`:

```ts
export interface Resultado<T = void> { exito: boolean; mensaje: string; objeto?: T; }
```

## Servicios y métodos

| Servicio | Método | Qué hace | Escribe en | Atómico |
|---|---|---|---|---|
| `OperacionService` | `cerrarOperacion(op, msj = 'Cierre de Operación'): Promise<Resultado<void>>` | Pre-chequeo de InformeOp, armado, transacción con relectura y guardas | `operaciones`, `informesOp`, `comisionesVenta`, `resumenesOp`, `registrosOpEventuales`, `registroLog` | Sí, `commitEnTransaccion` |
| `ValoresTarifaService` | `calcularCierre(op)` | Recalcula `op.valoresNuevos` mutando el objeto; devuelve `{ op, errores }` | — | — |
| `ValoresOpService` | `calcularValoresCierre(op)` | Lanza si `!op.valoresNuevos`; arma los `Valores` de cada InformeOp | — | — |
| `InformeOpService` | `existeParaOperacion(idOperacion)` | `getDocs` por `idOperacion` en `informesOp`; ignora anulados | — | — |
| `InformeOpService` | `crearPar` / `agregarEscriturasCreacionPar` | Par con ids pre-generados; dos escrituras `'crear'` | `informesOp` | En la transacción del caller |
| `ComisionVentaFactoryService` | `escriturasCierre(op)` | Una escritura `'fusionar'` por vendedor del snapshot | `comisionesVenta` | En la transacción del caller |
| `ResumenOpFactoryService` | `escriturasSuma(op, 1)` | Tres escrituras `'fusionar'` con `increment()` | `resumenesOp` | En la transacción del caller |
| `TarifarioService` | `agregarEscrituraRegistroEventual` | Una escritura `'crear'` si la op es eventual | `registrosOpEventuales` | En la transacción del caller |
| `LogRegistroService` | `agregarAlBatch(…, 'CERRAR', …)` / `registrarError` | Entrada CERRAR dentro de la transacción; ERROR suelto en el `catch` | `registroLog` | La primera sí; la segunda no |
| `OperacionService` | `editarOperacion(op, msj)` | Reemplazo completo del doc + item del tablero | `operaciones`, `asignaciones`, `registroLog` | `commitBatch`, sin relectura |
| `OperacionService` | `bajaOperacion(op, motivo)` | Relee la op y el tablero en transacción | `operaciones` (delete), papelera, `asignaciones`, `registroLog` | Sí, `commitEnTransaccion` |

### A) El coordinador `cerrarOperacion`

**A1. Firma, archivo, callers y retorno.** Está en `src/app/servicios/operaciones/operacion.service.ts`:
`async cerrarOperacion(op: ConId<Operacion>, msj: string = 'Cierre de Operación'): Promise<Resultado<void>>`.

Tiene dos callers:
- `ModalDetalleOpComponent.cerrarOperacion` (privado), al que se llega por `guardar()` o por
  `onKmEnter()`. Le pasa `this.op`, que es un `structuredClone` de la fila del tablero.
- `GeneradorOperacionesService.cerrar` (sólo demo). Le pasa `{ ...op, id: op.idOperacion }`.

Nunca lanza: todo error se convierte en `{ exito: false, mensaje }`. Los retornos posibles son:
- Éxito: `{ exito: true, mensaje: 'Operación <idOperacion> cerrada correctamente.' }`, sin `objeto`.
- InformeOp ya existente: `{ exito: false, mensaje: 'Ya existe un InformeOp para la operación <id>.' }`.
  Sale con un `return`, no con `throw`, así que **no** pasa por `registrarError`.
- Cualquier excepción: `{ exito: false, mensaje: 'Error al cerrar la operación: <e.message>.' }`, más
  `registrarError('CERRAR', 'operaciones', id, …)`.

**Efecto lateral:** `cerrarOperacion` **muta el objeto recibido antes de la transacción**: asigna
`op.estado = { ciclo: 'cerrada', … }`, `op.informeOpCliente` y `op.informeOpChofer`. Si la
transacción falla, el objeto del caller queda con `ciclo: 'cerrada'`. Los dos callers actuales
pasan una copia (el modal un `structuredClone`; el generador un spread, y `estado` se reasigna,
no se muta).

**A2. Guardas duras, por lugar.**

| Guarda | Antes de la transacción | Dentro de la transacción | Sólo en la UI |
|---|---|---|---|
| No existe InformeOp no anulado de la op | `existeParaOperacion` (query) | — | — |
| `op.valoresNuevos` no nulo | `ValoresOpService.calcularValoresCierre` lanza | — | — |
| Los factories no lanzan (ver B2) | `crearPar` → `InformeOpFactoryService.resolverEntidad`; `escriturasCierre` → `idComision`; `escriturasSuma` → `aporteDeOperacion` / `claveEntidad` / `periodoDeFecha` | — | — |
| La op existe | — | `leerOperacionEnTransaccion` lanza "no existe" | — |
| `estado.ciclo === 'abierta'` | — | Sobre la op releída | `TableroOpComponent.puedeCerrar` (`op.estado === 'Abierta'`, la etiqueta de la fila) deshabilita el botón |
| `!resumenProcesado` | — | Sobre la op releída | — |
| `km` cargado | — | — | `Validators.required` sólo si `modo === 'cerrar'` en `ModalDetalleOpComponent.ngOnInit`. El 0 pasa; no hay `min` |
| Multiplicadores cargados, entre 0 y 2 | — | — | `[Validators.required, Validators.min(0), Validators.max(2)]` en el form del modal |
| Acompañante con cantidad | — | — | Validador de grupo `acompanianteValido()` del modal |
| Permiso `operaciones.cerrar` | — | — (las reglas lo exigen al escribir, ver E) | `BtnAgregarComponent.visible` en el botón de `tablero-op` |
| `valoresNuevos` recalculado con lo cargado | — | — | `ModalDetalleOpComponent.recalcular` → `calcularCierre` (ver A6) |
| Adjuntos subidos | — | — | `ModalDetalleOpComponent.aplicarCambiosDocumentacion` aborta si falla Storage |

**Viven sólo en la UI**, y ningún otro caller las hereda: km requerido, multiplicadores
requeridos y acotados a [0, 2], acompañante con cantidad, el recálculo de `valoresNuevos`, el
permiso y la subida de adjuntos. La de `ciclo` está en los dos lugares. `GeneradorOperacionesService.cerrar`
replica a mano sólo el recálculo (y km y adicional desde su plan).

**A3. Si las guardas son evaluables desde afuera.** No hay un validador del cierre equivalente
a `validarBaja(op, cicloEsperado)`. Las dos guardas de estado están escritas inline en el cuerpo
de la transacción (`actual.estado?.ciclo !== 'abierta'`, `actual.resumenProcesado`). Las demás
están repartidas como `throw` dentro de los factories. Dependen de:
- **Sólo el documento de la operación:** ciclo, `resumenProcesado`, `valoresNuevos`, los ids, la
  fecha y lo que está en B3.
- **Otra colección (query):** el InformeOp preexistente (`informesOp` por `idOperacion`).
- **Memoria de otros servicios** (sólo si se recalcula): `TarifarioService` (tarifa por id) y
  `ChoferService` (`contratacion.tipo`).

**A4. Qué lee y dónde.**
- **Antes de la transacción:**
  - `informesOp`, con una query `where('idOperacion', '==', id)` vía `DbFirestoreService.getByFieldValue`
    (`getDocs`, de una sola vez).
  - En memoria, dentro del armado: `ChoferService.getChoferPorId` (en `armarRegistroEventual`).
  - Si el caller recalcula: `TarifarioService.getTarifaPorId` / `getTarifaEspecialPorId` /
    `getTarifaGeneralVigente`.
- **Dentro de la transacción:** sólo `operaciones/{idOperacion}`, con `tx.get` vía
  `leerEnTransaccion`. CERRAR no está en `LogRegistroService.ACCIONES_CON_DIFF`, así que
  `agregarAlBatch` no hace la lectura `getById` del diff.
- **No se leen** `resumenesOp`, `comisionesVenta` ni `registrosOpEventuales`.

**A5. Qué escribe.** Todo se arma una sola vez **antes** de la transacción (`escriturasNegocio`).
Adentro sólo se copia el array y se suma el log.

| Colección | Doc | Modo | Contenido |
|---|---|---|---|
| `operaciones` | `{idOperacion}` | `'actualizar'` (`update`) | `{ ...opToFirestore(op), resumenProcesado: true }`. Son **todos los campos de primer nivel del objeto en memoria**; los objetos anidados se reemplazan enteros. Incluye `estado` cerrado e `informeOpCliente`/`informeOpChofer` |
| `informesOp` | dos ids pre-generados | `'crear'` (`set`) | El par de `InformeOpNuevo` (cliente y chofer o proveedor), con `contraParte` cruzada |
| `comisionesVenta` | `{idOperacion}_{idVendedor}`, uno por vendedor del snapshot `op.cliente.comisiones` | `'fusionar'` | Ver C4 |
| `resumenesOp` | tres docs | `'fusionar'` con `increment()` | Ver C1 |
| `registrosOpEventuales` | id generado, sólo si `datosTarifaEventual !== null` | `'crear'` | `{ idOperacion, fecha: toISODateString(new Date()), idCliente, idChofer, idProveedor, cliente, chofer \| null, proveedor \| null, estado: 'activo' }` |
| `registroLog` | id generado | `'crear'` | Entrada CERRAR (ver A9) |

Total por cierre: 1 + 2 + V + 3 + (0 o 1) + (0 o 1) escrituras, con V = vendedores del snapshot.
El límite de `commitEnTransaccion` es 500 por transacción.

**A6. Resolución de tarifa.** El coordinador no la resuelve ni la recalcula (contradicción 1).
`calcularCierre` está en el caller y nunca re-resuelve: usa las `tarifaAplicada*` congeladas en
el alta.

- **Los errores de `calcularCierre` se descartan.** `ModalDetalleOpComponent.recalcular` y
  `GeneradorOperacionesService.cerrar` ignoran el `errores` que devuelve. No queda registrado en
  ningún lado.
- **Pero la falla no se tolera hasta la escritura**, salvo en un caso:
  - Una `tarifaAplicada*` nula, la tarifa ausente en memoria, o la sección o categoría ausentes
    hacen que `armarValoresNuevos` devuelva `null`. `calcularCierre` deja `op.valoresNuevos = null`,
    `calcularValoresCierre` lanza "La operación no tiene valoresNuevos calculados…" y el cierre
    **aborta**: `registrarError` y `{ exito: false }`.
  - Eventual con `datosTarifaEventual` `undefined` (doc viejo sin el campo): pasa `!== null`,
    `valoresEventual` devuelve `null` y el cierre aborta.
  - **Caso que no aborta:** las dos `tarifaAplicada*` nulas en una op no eventual.
    `calcularCierre` sale temprano **sin tocar** `valoresNuevos`. Si el doc traía un
    `valoresNuevos` no nulo, `calcularValoresCierre` no lanza. Igual aborta más adelante, en
    `ResumenOpFactoryService` (`nivelDeLado` lanza "no tiene tarifa aplicada del lado …"). Por el
    código, entonces, toda falla de tarifa termina en aborto antes de escribir.
  - Eventual sin tarifa General vigente a la fecha: el acompañante **calcula cero** y no se
    registra nada.

**A7. Errores.** Son texto libre en `Resultado.mensaje`, sin código ni tipo. Los errores de
Firestore (por ejemplo `permission-denied`) llegan como `e.message` dentro del mismo texto. Los
mensajes que hoy se distinguen sólo por su redacción:
- "Ya existe un InformeOp para la operación …"
- "La operación N ya no está abierta (ciclo '…')."
- "La operación N ya fue procesada en resúmenes."
- "La operación X no existe."
- "La operación no tiene valoresNuevos calculados…"
- los `throw` de los factories ("ResumenOpFactory: …", `periodoDeFecha`, `claveEntidad`,
  `idComision`, `resolverEntidad`)

**A8. Round-trips (contados sobre el código, no medidos).**
1. Lectura: query de `informesOp` (`getDocs`).
2. Lectura: `tx.get` de la op dentro de `runTransaction`.
3. Escritura: el commit de la transacción, con todas las escrituras de A5.

Son tres en el camino feliz. Se suman:
- Ante contención sobre la op, el SDK reintenta: 2 y 3 se repiten.
- Si falla: una escritura suelta más (`registrarError`, `setDoc`), salvo para `dev`.
- Lo que el modal hace antes de llamar: las subidas de adjuntos a Storage.

**A9. Log.** Una sola entrada `CERRAR` sobre `operaciones` / `idOperacion`, dentro de la
transacción:
- Texto: `msj` ('Cierre de Operación' por defecto), o
  `'<msj> — registro de operación eventual <idRegistro>'` si hubo registro eventual.
- Sin diff de campos (CERRAR no está en `ACCIONES_CON_DIFF`).
- Las escrituras derivadas no loguean.
- Si falla: una entrada ERROR suelta, con 'Error al cerrar operación <id>: <mensaje>'.
- Con rol `dev` no se escribe ninguna de las dos (`construirEntrada` devuelve `null`).

### B) Qué puede saber la pantalla de confirmación antes de escribir

**B1. Campos que escribe el alta y los que se editan después.**

`OperacionFactoryService.crearOperacionBase`, que se escribe con `'crear'` en
`OperacionService.altaDesdeAsignacion`:

| Campo | Valor inicial |
|---|---|
| `km` | `0` |
| `documentacion` | `[]` |
| `hojaRuta` / `observaciones` | los del item del tablero |
| `cliente` | snapshot, con `comisiones` siempre como array |
| `chofer`, `vehiculo` | snapshot (vacíos si están pendientes; el alta aborta si siguen vacíos) |
| `proveedor` | snapshot o `null` |
| `acompaniante` / `acompanianteCant` | `false` / `0` |
| `informeOpCliente` / `informeOpChofer` | `''` |
| `datosTarifaEventual` | `{ concepto: '', valor: 0 }` por lado si es eventual; si no, `null` |
| `tarifaAplicada*` | `null`, después elegidas en `operaciones-editor` |
| `valoresNuevos` | lo calcula `ValoresTarifaService.calcularAlta`; el alta aborta si queda nulo |
| `multiplicador*` | `1` |
| `adExtra` | `null` |
| `estado` | `estadoInicial()` |

`tarifaBaseManual*`, `lockLiquidacion` y `resumenProcesado` no se escriben en el alta.
`OperacionesEditorComponent.validarOperacion` exige chofer, vehículo, conceptos de eventual (el
valor no: 0 pasa), tarifas aplicadas y acompañante con cantidad.

Quién escribe `operaciones` después del alta:
- **`OperacionService.editarOperacion`**, desde `ModalDetalleOpComponent.guardarEdicion`.
  Reemplaza el documento entero. Por el form cambian `acompaniante`, `acompanianteCant`,
  `hojaRuta`, `observaciones`, `km`, `adExtra`, los multiplicadores, `documentacion`,
  `tarifaAplicada*` (sólo Personalizada) y `valoresNuevos` (recalculado). Con la op abierta se
  puede editar todo eso; con la op cerrada, sólo la documentación.
- **`InformeOpService.armarEscriturasEdicion`**, ya cerrada: reemplazo completo. Es el único
  escritor de `tarifaBaseManual*`.
- **`InformeLiqService`**: escrituras parciales de `estado.proforma`, `estado.liquidacion` y
  `estado.ciclo`.
- **`restaurarOperacion`** y las bajas.
- **`RecalculoComisionesService`**: `'cliente.comisiones'`.

**B2. Campos que consume el cierre y qué pasa con cero, vacío, nulo o `undefined`.**

| Campo | Aborta | Calcula cero | Ignora |
|---|---|---|---|
| `valoresNuevos` | nulo o `undefined` | — | — |
| `tarifaAplicada*` (no eventual) | uno nulo, o los dos nulos (por resúmenes) | — | — |
| Tarifa, sección o categoría ausentes en memoria (si se recalcula) | sí | — | — |
| `datosTarifaEventual` | `undefined` | `valor` 0 → base 0 | `concepto` vacío (se copia tal cual) |
| `multiplicador*` | — | 0 o `null` → todo ese lado en 0 | — |
| `km` | — | 0 o `null` → sin adicional por km; en Personalizada por km, base 0 | — |
| `acompaniante` / `acompanianteCant` | — | `false`, o `true` con cantidad 0 → 0 (cantidad `undefined` cuenta como 1) | — |
| `adExtra` | — | `null` → 0 | concepto vacío |
| `tarifaBaseManual*` | — | 0 → base 0 | `null`/`undefined` → usa la tarifa |
| `proveedor` | `undefined` (sale `tipoOtro = 'proveedor'` y `resolverEntidad` lanza) | — | `null` → chofer |
| `cliente.id`, `chofer.id` o `proveedor.id` | vacío, `undefined` o con `/` (`claveEntidad`) | — | — |
| `fecha` | fuera de `YYYY-MM` o mes inválido (`periodoDeFecha`) | — | — |
| `cliente.comisiones` | algún `idVendedor` vacío (`idComision`) | `porcentaje` 0 → comisión 0 | `undefined` o `[]` → sin comisiones |
| `numeroOperacion` | — | — | 0 sólo afecta textos |
| `documentacion` | — | — | no interviene en el cálculo; se reescribe |

Además, y sin abortar: `multiplicador*` o `km` en `undefined` producen `NaN`. Según el
relevamiento, en `ValoresOpCliente/ChoferService` (`tarifaBase * multiplicador`) y en
`calcularKmAdicional` (`undefined <= primerSector` da `false` y sigue a `Math.ceil(NaN)`). Ese
`NaN` llega al InformeOp. Los resúmenes se protegen con `?? 0`. El form del modal es lo único
que lo impide.

Por otro lado, cualquier campo con valor `undefined` en una escritura de cuerpo completo hace
fallar el commit: `app.module.ts` usa `getFirestore()` sin `ignoreUndefinedProperties`.

**B3. Qué se evalúa sólo con el documento de la operación.** Con el documento alcanza para:
ciclo y `resumenProcesado` (como dato previo; la verdad es la relectura), que `valoresNuevos` no
sea nulo, que estén las dos `tarifaAplicada*` (no eventual), que `datosTarifaEventual` y
`proveedor` no sean `undefined`, los ids no vacíos y sin `/`, el formato de la fecha, los
`idVendedor` del snapshot, la ausencia de `undefined` en km y multiplicadores, y todos los datos
informativos (km, acompañante, adicional, multiplicadores, documentación, eventual, totales de
`valoresNuevos`).

Hace falta otra fuente para:
- **InformeOp preexistente:** una query a `informesOp` por operación. Es lo único que obliga a N
  lecturas.
- **Si `valoresNuevos` se puede recalcular:** `TarifarioService` y `ChoferService`, en memoria,
  sin lecturas a Firestore.

El `valoresNuevos` guardado puede no coincidir con lo que daría un recálculo hoy. Con el
documento solo no se puede saber.

**B4. Campos tipo "revisada" o "completa".** No existe ninguno. `lockLiquidacion` está declarado en
`Operacion` y **no tiene escritores ni lectores** en `src/`, `functions/src` ni `firestore.rules`:
sobrevive sólo porque `restaurarOperacion` reescribe el cuerpo archivado. `RefCliente.vendedor`
está comentado como "LEGACY … nunca se pobló". Lo más parecido es `resumenProcesado` (el cierre
escribe `true`, la restauración `false`; no se escribe en el alta) y los ids
`informeOpCliente/Chofer`. Los chequeos de `OperacionesEditorComponent.validarOperacion` no se
persisten.

### C) `resumenesOp` y `comisionesVenta`

**C1. Documentos de `resumenesOp` que toca un cierre.** Siempre son tres, por
`ResumenOpFactoryService.clavesDeOperacion`, con `p = periodoDeFecha(op.fecha)`:
- `general_<AAAA>_<MM>`
- `cliente_<idCliente>_<AAAA>_<MM>`
- `proveedor_<idProveedor>_<AAAA>_<MM>` si la op tiene proveedor; si no,
  `chofer_<idChofer>_<AAAA>_<MM>`

El mes va con dos dígitos (`sufijoMes`).

Los campos:
- Identidad fija: `tipo`, `tipoEntidad`, `entidadId`, `anio`, `mes`, `periodo`.
- Con `increment()`: `cantidadOps`, `kmRecorridos`, `acompanianteOps`, `acompanianteCantidadTotal`
  y `ganancia`, más los mapas anidados `cliente` y `chofer` (`tarifaBase`, `kmAdicional`,
  `acompValor`, `adExtraValor`, `total`, `niveles.{general, especial, personalizada, eventual}`).
- `actualizado: Date.now()`.

**C2. Cómo se escriben.** Con `'fusionar'`, que en `DbFirestoreService.aplicarEscritura` es
`tx.set(ref, data, { merge: true })`, con `increment()`, **sin leer el documento** ni antes ni
dentro de la transacción. Firestore sólo controla el conflicto sobre la op leída. Por
construcción no hay reintentos por contención de estos documentos; el factor que queda es la
tasa de escritura sostenida sobre un mismo documento.

**C3. Documentos compartidos.** No hay ninguna clave por día: la granularidad es mensual.

| Doc | Dos ops del mismo día | Dos ops del mismo cliente (mismo mes) |
|---|---|---|
| `general_AAAA_MM` | Siempre | Siempre |
| `cliente_<id>_AAAA_MM` | Si son del mismo cliente | Siempre |
| `chofer_<id>_…` / `proveedor_<id>_…` | Si son del mismo chofer o proveedor | Si son del mismo chofer o proveedor |

Todo cierre del mes escribe sobre `general_AAAA_MM`.

**C4. `comisionesVenta`.** Un documento por operación y vendedor, `{idOperacion}_{idVendedor}`
(`ComisionVentaFactoryService.idComision`), sin agregados. Se escribe con `'fusionar'`, sin
lectura:
- Identidad: `idOperacion`, `numeroOperacion`, `fecha`, `anio`, `mes`, `periodo`, `idCliente`,
  `razonSocial`, `idVendedor`, `porcentaje`.
- `base` (= `valoresNuevos.cliente.aCobrar`).
- `monto: increment(m)`, `saldo: increment(m)`, `montoLiquidado: increment(0)`.
- `anulada: false`, `actualizado`.

Dos cierres distintos nunca escriben el mismo documento de comisión.

**C5. Precedentes de escritura repetida sobre `resumenesOp`.**
- `RecalculoResumenesService.ejecutar` no repite escrituras: calcula los totales en memoria y
  escribe cada documento una vez (`'reemplazar'`, más `'eliminar'` para los que sobran) en un solo
  `commitBatch`, partido en lotes de 500 sin pausa.
- El único camino que escribe el mismo documento una y otra vez es el cierre en vivo. Incluye a
  `GeneradorOperacionesService`, que cierra en serie sobre los mismos `general_`, `cliente_`, etc.
  No tiene pausas ni manejo especial: cada cierre es su propia transacción.

### D) Concurrencia con otros gestos sobre la misma operación

**D1. `editarOperacion`.** **No** corre en transacción y **no** relee la op antes de escribir:
- Usa `commitBatch` con `'reemplazar'` (un `set` sin merge) de `opToFirestore(op)`, el objeto en
  memoria. Ese objeto es el `structuredClone` que tomó el modal al abrirse.
- No chequea `estado.ciclo` en el servicio. `guardaDisponibilidadEdicion` sólo compara chofer,
  vehículo y proveedor contra la caché `_operaciones$` (con `getById` si no está) y devuelve "ya
  no existe" si no la encuentra.
- Antes del `try` corren `agregarAlBatch('EDITAR')` (con un `getById` fuera de transacción, para
  el diff) y `AsignacionService.agregarEscrituraActualizarItem`. Ésta lee el tablero de una vez,
  **lanza si no existe** (es la deuda ya registrada), y empuja el tablero entero con
  `'reemplazar'`, más su propio log EDITAR.
- Lo que implica esa deuda para la relectura: las lecturas previas son de un solo disparo, fuera
  de transacción, y ninguna sirve de precondición para el commit.

**D2. Cierre y edición simultáneos.** Los dos pueden pisarse sin enterarse:
- **La edición se confirma mientras el cierre está en curso:** la transacción del cierre leyó la
  op, así que se reintenta. La relectura sigue en `'abierta'`, la guarda pasa, y el cierre escribe
  su `update` con **todos los campos de primer nivel tomados de su copia en memoria**. Los cambios
  de la edición (km, observaciones, documentación, etc.) **se pierden sin aviso**. El tablero, que
  el cierre no toca, conserva la observación y la hoja de ruta de la edición.
- **La edición sale desde una copia vieja después de que el cierre se confirmó** (otra pestaña, o
  un modal abierto antes): el `set` completo vuelve a escribir `estado.ciclo: 'abierta'`,
  `informeOpCliente/Chofer: ''` y `resumenProcesado` ausente o falso. **Revierte el cierre sin
  aviso.** Quedan el par de InformeOp `activo` y los incrementos de `resumenesOp` y
  `comisionesVenta`.
  - Un nuevo cierre de esa op lo rechaza `existeParaOperacion`.
  - `bajaOperacion` la aceptaría como abierta y la borraría sin restar resúmenes ni comisiones.
  - Lo mismo vale para editar la documentación de una op cerrada desde una copia vieja: pisa
    `estado.proforma` y `estado.liquidacion`, que otros gestos escriben en parcial.
- En el código no hay ninguna precondición ni campo de versión que lo detecte.

**D3. Cierre y `bajaOperacion` en paralelo.** Son seguros en los dos órdenes, porque los dos
gestos releen la op en su transacción:
- Si la baja va primero, el cierre se reintenta y `leerOperacionEnTransaccion` lanza "no existe".
- Si el cierre va primero, la baja se reintenta y `validarBaja(actual, 'abierta')` la rechaza.

Hay un caso aparte, que no es del cierre: una baja seguida de una edición vieja dentro de la
ventana en que la caché todavía tiene la op. El `set` de la edición **recrea** la op borrada.

**D4. Locks o coordinación entre pestañas.** No hay ninguno. No se usan `BroadcastChannel`,
eventos `storage`, `navigator.locks` ni campos de lock, versión o `updatedAt` comparados antes de
escribir. Lo único compartido entre pestañas es `ultimaActividad` de `InactividadService`.

### E) Permisos y reglas

**E1. Permiso del cierre.**
- En la UI es `operaciones.cerrar`, que `PermisosService.mapaAccionCrud` traduce a `editar`.
  Está declarado en `PermisosService.matrizBase.operaciones` y en
  `src/app/servicios/permisos/matriz-esperada.json`. No tiene override.
- En las reglas, el cierre necesita:
  - `operaciones`: `update`, es decir `editar`.
  - `informesOp` y `registrosOpEventuales` (módulo `informesOp`): `crear`.
  - `resumenesOp` (`resumenes`) y `comisionesVenta` (`comisiones`): `crear` o `editar`, según
    exista el documento.
  - `registroLog` (`logs`): `crear`.

**E2. Roles.** `dev`, `admin` y `user` tienen todo lo de E1. `manager` y `demo`, no.

**E3. Guardas por estado en las reglas.** No hay ninguna. `firestore.rules` no referencia
`resource.data` ni `request.resource.data`. Todas las colecciones pasan por
`permitido(moduloDe(coleccion), accion)`, por rol × módulo × acción. La única guarda de negocio
del cierre es la del coordinador (A2).

### F) El gesto actual y qué hace falta para seleccionar en el tablero

**F1. Desde dónde se cierra.**
- **El botón:** está en `tablero-op.component.html`, celda de acciones de cada fila:
  `<app-btn-agregar [disabled]="!puedeCerrar(row)" name="FacturaColor" modulo="operaciones" accion="cerrar" (click)="abrirModalDetalle(row.idOperacion, 'cerrar')">`.
  - Su visibilidad la da `BtnAgregarComponent.visible`, con `PermisosService.puede`.
  - Cuando está deshabilitado, un `pointer-events: none` impide el click.
- **El modal:** `TableroOpComponent.modalDetalle` abre `ModalDetalleOpComponent` con `modo = 'cerrar'`
  e ignora el resultado (`modalRef.result.then((result) => {}, (reason) => {})`). El tablero se
  entera del cambio porque `operaciones$` es una consulta viva.
- **En el modal:** el botón "Cerrar operación" del pie (`modo !== 'vista'`, `[disabled]="isLoading"`)
  y Enter en el campo km llevan a `cerrarOperacion()`. Ésta valida el form y pide confirmación
  con un Swal ("¿Desea cerrar la operación?", con el botón de confirmar que dice "Guardar").
  Después sube los adjuntos y llama al servicio.
- **Al terminar:**
  - Éxito: Swal "Confirmado / La operación ha sido cerrada." y `activeModal.close(this.op)`.
  - Error: Swal "Error / Ha ocurrido un error: <mensaje>" y `activeModal.close()`.

**F2. Filtros de `tablero-op`.**
- `FiltrosState`: `{ textoGlobal, columnas, clienteId, choferId, principal, sortCampo, sortDir }`.
- Controles: búsqueda global, `<select>` de cliente y de chofer, una fila de filtros de texto por
  columna (el estado se filtra sólo por la etiqueta en esa fila), orden por encabezado y el rango
  de fechas de `app-tablero-fechas`.
- Lo que persiste en `localStorage`:

| Clave | Contenido |
|---|---|
| `tablero_op_filtros_v2` | `{ filtros, clienteSeleccionado, choferSeleccionado }` |
| `tablero_op_range_v1` | `{ desde, hasta, tipo }` |
| `tablero_op_colwidth_v1` | Anchos de columna |
| `op_cols` | Columnas visibles |

"Las de un día" se expresa con el período `'dia'` del selector de fechas (`PeriodoTipo`), que
recarga con `cargarOperaciones(desde, hasta)`. "Las de un cliente" se expresa con
`filtros.clienteId`. Los dos persisten.

**F3. Componente de tabla.** `tablero-op` no usa `TablaGenericaComponent` ni
`TablaListadoComponent`: tiene su propia `<table>` en el template. Ninguno de los tres soporta
hoy una columna de selección:
- `TablaGenericaComponent`: entradas `columnas`, `filas`, `acciones` y `modulo`, sin salidas, con
  `track $index`.
- `TablaListadoComponent`: entradas `items`, `columnas`, `acciones`, `ordenInicial`, `cargando`,
  `bloqueada`, `mensajeVacio` y `trackKey`; una salida, `accion`. Nada de selección.

Los únicos checkboxes de las tres son los de visibilidad de columnas.

**F4. Id estable por fila.** `TableroOpComponent.aplicarFiltros` reconstruye los `OpRow` en cada
refiltrado y en cada emisión de Firestore (`this.operacionesPeriodo.map((o, i) => this.mapOp(o, i))`).
Cada fila lleva `idOperacion` (el id del documento) y `_raw`. El template ya usa
`@for (row of operacionesVista; track row.idOperacion)`. `indice` es posicional y no es estable.

**F5. Precedentes de selección múltiple.** Todos son un `Set<string>` local de ids, sin
componente ni helper compartido:
- `OperacionesEditorComponent`: `private eliminados = new Set<string>()` por `idItem`. Es un
  conjunto de exclusión, sin checkbox.
- `CargaAsignacionComponent`: `choferesSeleccionadosIds` y `proveedoresSeleccionadosIds`,
  `toggleChofer` / `toggleProveedor`, checkbox inline con `[checked]="….has(id)"`. Se vacían en
  `onFechaChange` y se podan los bloqueados.
- `LiquidacionNuevaComponent` (`raiz/liquidacion/modales/liquidacion-nueva`): `seleccion = new Set<string>()`
  por `idInfOp`, preseleccionada completa, con `toggle(inf)`, `get seleccionados()` (intersección
  con lo visible), un tope `MAX`, columna de checkbox en la tabla y el pie
  "Informes: {{seleccion.size}} / {{informes.length}}". No tiene "seleccionar todo". Es el más
  parecido a una columna de selección con acción en lote.

### G) Precedentes de proceso largo con resultado por ítem

| Proceso | Recorrido | Progreso | Resultado por ítem | Si falla uno | ¿Se puede detener? |
|---|---|---|---|---|---|
| `GeneradorOperacionesService.ejecutar` | En serie: por día, `await altaDesdeAsignacion`; después `for` con `await this.cerrar(o)` uno por uno | Callback `alAvanzar(msg)` a un string: "<fecha>: alta de N…" y "<fecha>: cierre i/N…". Es "i de N" por día, no global | `errores: { fecha, operacion, mensaje }[]`; la UI muestra 30 y la cuenta del resto; el lote `generacionesPrueba/{id}` guarda hasta 200 | Sigue: un alta del día fallida saltea sus cierres; un cierre fallido se anota. Una excepción fuera de `Resultado` corta con 'interrumpido' | No: no hay bandera ni botón. Hay un aviso `beforeunload`. Si se cierra la pestaña, lo hecho queda válido y el lote queda 'en curso' |
| `RecalculoResumenesService.ejecutar` | Dos lecturas, cálculo en memoria y un `commitBatch` (lotes de 500 en serie) | Mensajes por fase, sin conteo | Sólo en la simulación (errores, diferencias hasta 50); al final `{ escritos, borrados }` | No ejecuta si la simulación tiene errores; si falla un commit, "se interrumpió… Se puede volver a ejecutar" | No. Los lotes ya confirmados quedan; es idempotente |
| `RecalculoComisionesService.ejecutar` | Igual; sólo escribe lo distinto | Mensajes por fase | Sólo en la simulación; al final `{ comisionesEscritas, opsCompletadas }` | Igual | No. Igual |
| `LimpiezaDemoService` | En serie por colección: `eliminarTodosLosDocumentos` en lotes de 500 | "<colección>: N borrados…" por lote | Cantidad por colección | La primera excepción corta | No. Al reejecutar sigue desde donde quedó |

Patrón común de la UI: un booleano `ejecutando`, `progreso` y `error` como strings, paso
"Simular/Contar" antes de "Ejecutar" con confirmación escrita (salvo el generador, que confirma
con un Swal), y guardas de rol `dev` (y `demoapplog` en el generador y la limpieza).

## Componentes y puntos de consumo

| Componente | Cómo lo usa | Archivo |
|---|---|---|
| `TableroOpComponent` | Botón por fila (`puedeCerrar`, `operaciones.cerrar`); abre el modal en `'cerrar'`; ignora el resultado | `raiz/operaciones/tablero-op/tablero-op.component.{ts,html}` |
| `ModalDetalleOpComponent` | Form con las guardas de UI, `recalcular` → `calcularCierre`, subida de adjuntos, `OperacionService.cerrarOperacion` | `raiz/operaciones/modal-detalle-op/modal-detalle-op.component.{ts,html}` |
| `GeneradorOperacionesService` (no es componente) | km y `adExtra` desde el plan → `calcularCierre` → `cerrarOperacion`, en serie | `servicios/desarrollo/generador-operaciones.service.ts` |
| `VisualizadorObjetoService` | Abre `ModalDetalleOpComponent` sólo en `'vista'` | `servicios/visualizador-objeto/visualizador-objeto.service.ts` |

## Colecciones de Firestore involucradas

| Colección | Forma (lo que toca el cierre) | Escribe el cierre | Lee el cierre |
|---|---|---|---|
| `operaciones` | `Operacion` completa | `update` con todo el cuerpo en memoria + `resumenProcesado: true` | `tx.get` de la op |
| `informesOp` | `InformeOpNuevo` (par con `contraParte`) | 2 × `set` | Query por `idOperacion` antes de la transacción |
| `resumenesOp` | `general_/cliente_/chofer_|proveedor_<…>_AAAA_MM` con incrementos | 3 × `set` con merge | No |
| `comisionesVenta` | `{idOperacion}_{idVendedor}` | V × `set` con merge | No |
| `registrosOpEventuales` | `RegistroOpEventual` | 0 o 1 × `set` | No |
| `registroLog` | entrada CERRAR (o ERROR) | 0 o 1 en la transacción; 0 o 1 suelta si falla | No |

## Dependencias con otros módulos

- **Tarifas:** `ValoresTarifaService` y `TarifarioService`, en memoria, para el recálculo (en el
  caller) y el registro eventual.
- **Choferes:** `ChoferService.getChoferPorId` (`esProveedor`), en memoria.
- **Reportes:** `ResumenOpFactoryService`.
- **Vendedores:** `ComisionVentaFactoryService`, sobre el snapshot `op.cliente.comisiones`
  congelado en el alta.
- **Liquidación:** el par de InformeOp nace `'activo'`, sin `idInfLiq`. `InformeLiqService`
  escribe después `estado.proforma`, `estado.liquidacion` y `estado.ciclo` de la op en parcial.
- **Asignaciones:** el cierre no toca el tablero; la edición sí.
- **Modelo viejo:** ninguna dependencia del camino de cierre. `lockLiquidacion` es el único resto,
  sin uso.

## Inconsistencias y deuda detectada

- `cerrarOperacion` no recalcula `valoresNuevos`. Cierra con lo que trae el objeto y depende de
  que el caller haya llamado antes a `calcularCierre` (contradicción 1).
- Los `errores` de `calcularCierre` se descartan en los dos callers, sin registro.
- `cerrarOperacion` muta el objeto que recibe antes de la transacción. Si falla, el objeto queda
  con `ciclo: 'cerrada'`.
- La escritura de la op en el cierre es un `update` con todos los campos de la copia en memoria.
  La relectura de la transacción sólo valida; no se fusiona ningún dato.
- `editarOperacion` hace un `set` completo sin relectura, sin chequeo de ciclo en el servicio y
  sin transacción. Puede revertir un cierre, pisar los flags de liquidación o proforma, o recrear
  una op dada de baja (D2, D3).
- Las guardas de km, multiplicadores y acompañante viven sólo en el form del modal. `km` o un
  multiplicador `undefined` producen `NaN` en el InformeOp sin abortar.
- El pre-chequeo de InformeOp preexistente devuelve `exito: false` sin `registrarError`; los demás
  rechazos sí lo registran.
- Los errores son texto libre, sin código.
- El JSDoc de `ModalDetalleOpComponent.cerrarOperacion` dice "best-effort" para el registro
  eventual; el coordinador lo hace atómico.
- El Swal de confirmación del cierre dice "Guardar" en el botón de confirmar.
- `TableroOpComponent.puedeCerrar` compara contra la etiqueta (`'Abierta'`), no contra
  `estado.ciclo`.
- Queda un `console.log("op: ", …)` en `ModalDetalleOpComponent.ngOnInit`.
- `lockLiquidacion` es un campo muerto: declarado, sin escritores ni lectores.
- Ninguno de los procesos largos de `/migracion` se puede detener a mitad.

## Preguntas abiertas

- ¿Hay en demo operaciones abiertas con `valoresNuevos` nulo, con las dos `tarifaAplicada*` nulas
  sin ser eventuales, con `datosTarifaEventual` o `proveedor` ausentes, o con `km` o
  multiplicadores ausentes? Para saber qué tan seguido abortaría o daría `NaN` un cierre sin el
  form del modal. No se leyeron datos.
- ¿El `valoresNuevos` que hoy queda en el documento de una op abierta coincide con lo que daría
  `calcularCierre` sobre ese mismo documento? Depende de si la última edición pasó por el modal; no
  se puede afirmar leyendo código.
- Que `undefined` en `km` o en un multiplicador produce `NaN` en el InformeOp sale de leer
  `ValoresOpClienteService` / `ValoresOpChoferService` y `calcularKmAdicional`, no de una prueba.
  Falta confirmar si Firestore guarda ese `NaN` tal cual o si algo lo intercepta antes.
- ¿Qué límite de escritura sostenida sobre `general_AAAA_MM` alcanza un cierre en serie? Se
  posterga a la medición en demo, por instrucción.
- ¿Las reglas desplegadas hoy en demo coinciden con `firestore.rules` en los módulos `informesOp`,
  `resumenes` y `comisiones`? Lo sabe quien deployó.
