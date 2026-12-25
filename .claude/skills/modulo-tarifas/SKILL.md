---
name: modulo-tarifas
description: Tarifario nuevo de ApLog (colecciones tarifas, tarifasEspeciales y registrosOpEventuales; TarifarioService, ValoresTarifaService) — tarifas General, Especial, Personalizada y Eventual, versionado append-only con vigenciaDesde, tarifas habilitadas por entidad (RefTarifaHabilitada) y el cálculo de valoresNuevos de una operación. Leer antes de trabajar sobre tarifas, precios, tarifas habilitadas o el cálculo de valores de una operación.
---

### Decisiones de arquitectura — mini-frente RefTarifaHabilitada (multiplicidad de tarifas)

Patrones fijados al resolver "una entidad puede tener múltiples tarifas habilitadas a
la vez"; aplican como precedente al frente grande de Tarifas.

> **Nota (cierre de Tarifas, Octubre 2026):** `RefTarifaHabilitada` ya no lleva
> `idTarifa` en ningún nivel: es solo `{ nivel }`, y la tarifa concreta se elige por
> operación. Lo que sigue sobre `idTarifa` en especial/personalizada es histórico; los
> patrones (union discriminada, `null` explícito, puente con vencimiento, preservar
> sub-estado no editable) siguen valiendo.

**Union type discriminado por `nivel`, no un array de un tipo único con campos
opcionales.** `RefTarifaHabilitada` fuerza en el tipo que solo `especial`/
`personalizada` tienen `idTarifa` — `general`/`eventual` no pueden tenerlo por
error. Mismo criterio que `SujetoAsignacion`/`ContratacionChofer` en el resto del
proyecto.

**`null` explícito en vez de estado "vacío pero técnicamente presente", cuando el dato
no aplica.** `Chofer.tarifasHabilitadas: null` para chofer de proveedor, en vez de `[]`
o de copiar la lista del proveedor al chofer. Un array vacío sería ambiguo ("no tiene
ninguna tarifa" vs. "no aplica, mirar al proveedor"); copiar la lista duplica un
estado que requeriría sincronizarse ante cada cambio del proveedor — mismo problema que
ya tenía `ChoferFormData.tarifaTipo` antes de este frente. La resolución por ID contra
el servicio vivo (patrón ya establecido en el proyecto) no tiene costo real: es un
`.find()` en memoria sobre un `BehaviorSubject` ya cacheado, no una consulta a
Firestore.

**Puente de compatibilidad temporal, con TODO explícito de cuándo desaparece.**
`habilitadasDesdeTarifaTipo` (inverso) existió solo mientras los formularios producían
selección única; se eliminó al conectar los componentes al modelo real de lista, en el
mismo bloque que originalmente lo marcó como su fecha de vencimiento. Útil como
plantilla: un shim temporal necesita, desde que se escribe, el comentario de qué
bloque futuro lo hace innecesario — no un TODO genérico sin fecha.

**Preservar sub-estado no editable en la UI al reconstruir un objeto desde el
formulario.** El formulario solo administra el booleano (¿está habilitado o no?), nunca
`idTarifa` (responsabilidad de otro módulo). Al editar, si un nivel especial/
personalizada no se destildó, se reusa su `idTarifa` real guardado al cargar el form,
en vez de reconstruirlo con `''` cada vez — evitar que un formulario que solo conoce
una parte del objeto destruya silenciosamente la parte que no administra.

## Frente Tarifas — tarifario nuevo (Agosto–Octubre 2026)

Reemplaza al sistema viejo: 7 colecciones vigentes por entidad (`tarifasGral*`,
`tarifasEsp*`, `tarifasPersCliente`) + 7 historiales + `tarifasEventuales`, pantallas
de tarifas dentro de Clientes/Choferes/Proveedores, `TarifasService` y el tipo de tarifa
de 4 booleanos. El tarifario nuevo factura todo desde el alta. El cierre del frente
(Octubre 2026, bloques TC1–TC11, TC-R1–TC-R5, TC-L y TC-P1) retiró el módulo viejo y
los campos legacy de `Operacion` y de las entidades, y corrigió bugs del motor. Diseño y
avance: `claude/diseno-tarifas-cierre.md` (Project).

### Modelo
- `interfaces/tarifa.ts` — `TarifaBase`: `idTarifa` (id del documento, poblado al
  leer), `nivel`, `idEntidadDueño` (null en General), `nombre`, `modoTarifacion`
  ('categoria' | 'km'), `kmDistancia`, `activo`, `vigenciaDesde`, `versionAnteriorId`,
  `fechaActualizacion?`, `actualizadoPor?`, `metadataAumento?`. `Tarifa` (General y
  Personalizada): secciones de `CategoriaTarifa` (`aCobrar`, `aPagar`,
  `aPagarProveedor?` y adicional por km por columna), acompañante por columna,
  `usaValoresProveedor`.
- `interfaces/tarifa-especial.ts` — `TarifaEspecial`: parche de la General para UNA
  entidad (`entidadTipo` + `idEntidadDueño`), solo con las categorías elegidas; un
  `valor` por categoría (la columna del lado de esa entidad) y `adicionalAcompaniante`.
  `alcance`: `entidad` o `entidadCliente` (chofer/proveedor: rige solo con ese cliente).
  **"Parche" vale a nivel del tarifario, no del cálculo:** toma un subconjunto de las
  categorías de la General y les cambia el valor, pero no hay derivación: cada tarifa tiene
  sus propios valores y sus aumentos son independientes por diseño (aumentar la General no
  mueve la Especial). Una operación cuya categoría no está en la Especial toma la General si
  la entidad tiene ese nivel habilitado. Al crearla, el form copia las categorías candidatas
  y la distancia de la General que rige en **su** `vigenciaDesde` (decisión 19 del frente
  vigencia de tarifas), y lo que copia queda en la Especial para siempre.
- General: singleton (una sola activa; `crearTarifa` lo valida). Personalizada: solo
  Clientes, varias vigentes posibles, y define LOS DOS lados (el lado chofer espeja la
  misma referencia). Especial: varias vigentes por entidad. Eventual: sin documento de
  tarifa.
- `registrosOpEventuales` (`RegistroOpEventual`, 3 lados): historial de operaciones
  eventuales; `estado?` ('activo' | 'anulado') + `anulacion`; sin `estado` = activo
  (registros migrados).
- `RefTarifaAplicada` (`interfaces/ref-tarifa-aplicada.ts`): `idTarifa`, `nivel`,
  `nombreTarifa`, `seccion`/`nombreSeccion`, `categoria`/`nombreCategoria` — referencia
  congelada **en el alta** de la tarifa usada en un lado de la operación. La mueve un solo
  gesto, el recálculo por vigencia (abajo).

### Versionado append-only y vigencia por fecha
- Editar o aumentar = documento nuevo con `versionAnteriorId` = el anterior; el
  anterior queda `activo: false` con `fechaActualizacion` = `vigenciaDesde` de la nueva.
  Los valores de una versión nunca se modifican. Baja sin reemplazo (`darDeBaja*`):
  `activo: false`, irreversible (para volver, se carga una tarifa nueva).
- `TarifarioService.nuevaVersionTarifa*` / `darDeBajaTarifa*` corren en
  `commitEnTransaccion`: releen el documento y abortan si ya no está activo (dos
  ediciones simultáneas no bifurcan el linaje), con el log adentro (EDITAR con diff
  contra la versión anterior / BAJA).
- Vigencia POR FECHA (`shared/utils/vigencia-tarifa.util.ts`, puro): una versión rige
  en la fecha F si `vigenciaDesde <= F < fin`; `fin` = `vigenciaDesde` de la versión
  que la reemplaza; sin sucesora y dada de baja, su `fechaActualizacion`; sin sucesora y
  activa, sin fin. Un aumento con `vigenciaDesde` futura no rige hasta esa fecha.
- **Tres conceptos** (frente vigencia de tarifas y recálculo, 2026-11;
  `docs/disenos/vigencia-de-tarifas-y-recalculo.md`, "Modelo"). `fecha` es obligatoria en
  los getters de vigencia: cada caller elige concepto.
  - **Cabeza del linaje** (la `activo: true`, sobre la que se encadena la próxima):
    `getTarifaGeneralCabeza`, `getTarifasPersonalizadasCabeza`, `getTarifasEspecialesCabeza`.
    Versionado, unicidad de la General, validadores de nombre, "Editar" y "Aumentar".
  - **Vigente hoy:** `getTarifaGeneralVigenteHoy` y `getLineaGeneralHoy` /
    `getLineasPersonalizadasHoy` / `getLineasEspecialesHoy` (una línea por cabeza, con la
    vigente hoy y la marca, `lineaVigenteHoy`). Pantallas de Tarifas, ficha, modal de
    vehículo. Con una cabeza **programada** se muestra la vigente con la marca "Programada
    desde dd/mm/aaaa" (o "Rige desde" si la única versión es futura) y "Ver la programada";
    "Editar" y "Aumentar" encadenan sobre la programada y el form lo avisa.
  - **Vigente a una fecha:** `getTarifaGeneralVigente(fecha)`,
    `getTarifasPersonalizadasVigentes(id, fecha)`, `getTarifasEspecialesVigentes(id, fecha)`:
    el motor (candidatos y acompañante eventual a `op.fecha`), el tablero y la carga de
    asignaciones (categorías a su fecha), y la General de la que copia una Especial.
  - `getLinaje(idTarifa, nivel)`: todas las versiones del linaje (`linajeDe`).
- **Guarda de fecha (estricta, sin excepciones):** una versión nueva rige desde el día
  siguiente a la cabeza como mínimo (`minimaVigenciaNueva` / `rechazoVigenciaNueva`). La
  real es la de `TarifarioService.versionarEnTransaccion`, sobre la anterior releída; los
  cuatro forms la repiten como `min` y validador. Igual o antes dejaría a la cabeza con
  intervalo vacío y dos versiones del linaje vigentes a la vez.
- **La baja de una cabeza programada se rechaza** (`darDeBajaEnTransaccion`,
  `motivoSinBajaProgramada`); las pantallas dejan "Dar de baja" deshabilitado con el motivo.
- **El orden es identidad, no posición.** El `orden` de una sección o categoría lo guardan los
  vehículos (`categoria.catOrden`; el tablero de asignaciones agrupa por él) y las referencias de las
  operaciones (`RefTarifaAplicada.seccion` / `.categoria`; `refReapuntada` exige además el mismo
  nombre). Por eso se conserva de una versión a la otra:
  - "Editar" lo resuelve con `asignarOrdenes` (`shared/utils/orden-tarifa.util.ts`): lo que ya estaba
    conserva el suyo; una agregada o duplicada toma el máximo usado en **todo el linaje** más uno (el
    de una quitada no se reusa); quitar una no renumera. En las categorías, el máximo es el de su
    sección.
  - Los dos aumentos copian el orden de la versión anterior y la Especial, el de la General.
  - Una tarifa sin versión anterior (nueva o duplicada) se numera por posición, desde 0. **Dar de baja
    la General y cargar otra rompe la correspondencia con los vehículos;** hay que editarla.
  - La posición en pantalla es la del array. Los formularios no reordenan, pero "Duplicar" inserta la
    copia al lado de la original: ahí la ven el form y el viewer, y los tableros y la ficha, que
    ordenan por `orden`, la muestran al final.
  - Los órdenes pueden no empezar en 0 ni ser consecutivos: no usarlos como índice.
- `vigenciaDesde` manual: el input lo ve quien tiene `tarifas.editar` (`PermisosService`;
  antes era un `esRol('dev')`), precargado con `vigenciaPrecargada` = `max(hoy, mínima)`.

### Servicios (`servicios/tarifario/`)
| Servicio | Responsabilidad |
|---|---|
| `TarifarioService` | Listener en memoria de `tarifas`, `tarifasEspeciales` y `registrosOpEventuales` (TODAS las versiones: hacen falta para la vigencia por fecha); getters por id y vigentes; alta, versionado y baja; escrituras del `RegistroOpEventual` (alta en el cierre, anulación en la baja de una cerrada) |
| `TarifaFactoryService` / `TarifaEspecialFactoryService` | Arman el documento desde el form (puros) |
| `TarifaGuardadoService` | Guardado centralizado de forms y aumentos (crear o versión nueva) y bajas, con sus avisos |
| `ValoresTarifaService` | Motor: `listarCandidatosLado`, `resolverSeccionCategoria`, `armarRefManual`, `calcularAlta`, `calcularCierre`, `armarRegistroEventual` |
| `ResolucionTarifaOpService` | Reglas compartidas por `operaciones-editor` y el generador (ver la skill `herramientas-demo`) |
| `RecalculoVigenciaService` (en `servicios/operaciones/`, no acá: cerraría el ciclo con `OperacionService`) | La herramienta del recálculo por vigencia: `calcularAlcance` y `ejecutarTanda` (ver "Recálculo por vigencia") |

### Motor (`ValoresTarifaService`)
- **Elección (antes del alta):** `operaciones-editor` y el generador, vía
  `ResolucionTarifaOpService.candidatosOp`. `listarCandidatosLado` devuelve TODAS las
  versiones vigentes a `op.fecha` de los niveles HABILITADOS de la entidad, sin
  fallback implícito entre niveles. Con un candidato y una sola sección/categoría
  posible se autoselecciona; si no, el usuario elige tarifa y sección/categoría.
  Especial: solo cubre sus categorías; con alcance por cliente, solo ese cliente.
- **Alta (`calcularAlta`, en `altaDesdeAsignacion`):** EXIGE las referencias elegidas
  (o eventual); si falta alguna, el alta se aborta. No resuelve jerarquía por su cuenta.
- **Cierre, edición de InformeOp y restaurar (`calcularCierre`):** reusa las
  referencias congeladas (no re-resuelve) con km, multiplicadores, acompañantes,
  adicional extra y overrides actuales. En el cierre lo llaman los callers
  (`ModalDetalleOpComponent.recalcular`, `GeneradorOperacionesService.cerrar`) para
  calcular, y además `OperacionService.validarCierre` para **comparar**: recalcula
  sobre un clon de la op recibida y rechaza si no coincide con su `valoresNuevos`
  (no escribe lo recalculado; frente cierre en lote, 1.1).
- **Cálculo por lado:** tarifa base de la categoría (modo km: valor × `op.km`);
  adicional por km con P = primer sector y S = intervalo: `km <= P` → 0; si no, primer
  sector + (ceil((km − P) / S) − 1) × intervalo (cada límite cierra su tramo; S = 0 no
  divide); acompañante de la tarifa aplicada (eventual: de la General vigente a
  `op.fecha`); `adExtra`; multiplicador 0 → el lado entero en 0;
  `tarifaBaseManual*` congela la base.
- **Eventual:** `valoresNuevos` desde `datosTarifaEventual`. Al cerrar,
  `armarRegistroEventual` arma el registro que `cerrarOperacion` escribe en SU
  transacción. `bajaOperacionCerrada` lo anula (query por `idOperacion` fuera de la
  transacción, relectura y anulación adentro, misma anulación que el par de InformeOp).

### Recálculo por vigencia (frente vigencia de tarifas y recálculo)
- **Qué hace:** alinea el linaje de una tarifa desde una fecha (nunca "aplica una versión"):
  cada lado de una operación cuya referencia está en el linaje queda con la versión que rige en
  su `op.fecha`, con la misma sección y categoría (por orden **y** nombre, `refReapuntada`; si
  no coinciden, la operación queda excluida como `'noCalculable'`). No vuelve a resolver la
  jerarquía. Recalcula con el mismo motor (`calcularCierre`).
- **Regla de alcance:** abiertas y cerradas; cada lado que se recalcula tiene que estar libre
  (sin proforma ni liquidación); el lado que no se recalcula conserva sus valores guardados y,
  si en seco daría otro número, se avisa (`'otroLadoDesfasado'`). `bloqueadoPorContraparte` no
  excluye. `contraParte.monto` y el `totalContraParte` del InformeLiq de la contraparte se
  actualizan en cualquier estado del informe. La marca de "lista para cerrar" se borra en
  toda abierta que reescribe.
- **Piezas:** coordinador `OperacionService.recalcularPorVigencia` (reglas en
  `prepararRecalculo`; ver la skill `modulo-operaciones`), herramienta
  `RecalculoVigenciaService` (alcance sin tope superior; tandas de `TAMANIO_TANDA` = 100,
  fijado por medición), panel `ModalRecalculoVigenciaComponent` (`raiz/tarifas/`): se abre al
  guardar una versión si el alcance no da vacío, y desde "Operaciones desalineadas"
  (`tarifas.editar`). "Continuar" reusa el alcance. Un EDITAR por operación ("Recálculo por
  vigencia: <tarifa> desde dd/mm/aaaa").
- **Criterio del frente:** la herramienta no mueve valores bajo revisión ni ya liquidados, ni
  campos de la operación compartidos entre los dos lados; sí mantiene al día las cifras de
  referencia que los espejan.

### Operaciones
- `operaciones-editor`: candidatos por lado, selector de sección/categoría, toggle
  Eventual (`OperacionFactoryService.aplicarEventual`, mantiene el invariante
  eventual ⟺ `datosTarifaEventual !== null`), badges de los niveles habilitados del
  cliente (`nivelesHabilitados`). No deja dar el alta sin referencias.
- Eventual forzada: cliente o chofer/proveedor con Eventual habilitada
  (`OperacionFactoryService.esEventualPorHabilitadas` /
  `ResolucionTarifaOpService.esEventualForzada`). Al resolver el chofer de un
  proveedor, `asignarChofer` recalcula la marca (`eventualRecalculado`).
- Leen `valoresNuevos`: InformeOp (tarifaBase × multiplicador), `modal-detalle-op`,
  `tablero-op` y su Excel, Reportes, comisiones de venta y la papelera.

### Pantallas (`raiz/tarifas`, ruta `tarifas`, lazy)
- Pestañas General, Personalizada, Especial, Eventual (registros, con los anulados
  marcados) e Historial (linajes).
- Viewers, forms, aumento (único / segmentado / manual; en Especial, único / manual;
  redondeo hasta miles; `metadataAumento` queda en la versión), duplicar (nombre único
  entre vigentes; plantilla: la versión que se está viendo, vigente hoy o programada),
  "Ver historial" y dar de baja (deshabilitado con el motivo si la cabeza está programada).
- Con una cabeza programada, la vista muestra la vigente hoy con la marca y "Ver la
  programada"; el form de "Editar" o "Aumentar" avisa que encadena sobre la programada.
- "Operaciones desalineadas" (`tarifas.editar`): el panel del recálculo por vigencia, desde
  la versión que se está viendo.
- Helpers del historial: `shared/utils/historial-tarifa.util.ts` (`deltaTarifa`,
  `deltaTarifaEspecial`, `textoAumentoTarifa`), expuestos en los componentes como
  propiedades.
- Permisos: entran dev/admin/user/demo; editar, solo dev/admin (`puedeEditar`).

### Reglas (`firestore.rules`)
- `tarifas`, `tarifasEspeciales` → módulo 'tarifas' (escritura dev/admin; lectura
  user/demo). `registrosOpEventuales` → 'informesOp' (lo escribe el cierre, que hace
  `user`, y lo anula la baja de una cerrada).
- Las colecciones viejas (vigentes → 'tarifas', `historialTarifas<…>` →
  'tarifasHistorial') siguen mapeadas: las leen las herramientas de `/migracion` hasta
  migrar Vantruck.

### Retiro del sistema viejo (cierre)
- Módulo viejo: rutas `clientes|choferes|proveedores/general|especial|personalizada|eventual`,
  sus pantallas, `servicios/tarifas/` (`TarifasService`), componentes shared
  (`ConsolaTarifa`, `HistorialTarifasGral`, `TarifasEventuales`, `TarigaGralEdicion`),
  7 listeners de `HomeComponent` y 33 subjects de `StorageService`.
- Código muerto acoplado: `EditarInfOp`, `EditarTarifaOp`, `BuscarTarifaService`,
  `ValoresOpClienteService.$calcularKm`, `DbFirestoreService.buscarContraParteInformeOp`
  / `guardarOpMultiple` / `buscarInformesPorIdOperacion` / `reemplazarConVersionNueva`,
  interfaces `TarifaEventual` y `TarifaPersonalizadaCliente`.
- `Operacion`: fuera `datosTarifaPersonalizada`, el tipo de tarifa de 4 booleanos (con
  su shim y el getter del proveedor), `adExtraConcepto` y el espejo `valores`
  (con sus espejos en el modal, el generador y `ValoresOpCliente/ChoferService`, que
  quedaron como calculadoras puras del InformeOp sobre `valoresNuevos`).
- Entidades: fuera `idTarifa` y `tarifaAsignada`.
- Reportes: fuera la fuente legacy; una op sin `valoresNuevos`, o sin tarifa aplicada y
  no eventual, es un error del aporte.
- Reglas: fuera `historialTarifas` / `historialTarifasEspeciales` (nunca se usaron).
- Se queda `interfaces/tarifa-gral-cliente.ts` (tipos viejos): lo usan `InformeOp`
  viejo y `choferes-alta`; se va con la Liquidación vieja (`migrar-datos` y las
  interfaces `TarifaGralCliente` / `AdicionalTarifa` se retiraron en el frente Lazy
  loading + fechas).

### Herramientas de `/migracion`
- `TarifaMigrationService` (lee las colecciones viejas directo de Firestore, como
  `any`): auditoría de colecciones viejas, auditoría de categorías de vehículo contra la
  General, volcado histórico de la General (para armar el linaje a mano) y migración
  Eventual → `RegistroOpEventual` (previsualizar / confirmar).
- Migración de entidades: `migrar<Entidad>()` deja `tarifaTipo` en el documento A
  PROPÓSITO; `migrarTarifasHabilitadas()` lo lee, arma `tarifasHabilitadas`
  (`habilitadasDesdeTarifaTipoMigracion`) y lo quita. El orden es obligatorio.
- Limpieza de campos de tarifa en operaciones (solo demo, rol dev;
  `OperacionMigrationService.auditarLimpiezaCamposTarifas` /
  `aplicarLimpiezaCamposTarifas`): traduce el adicional viejo a `adExtra` y borra con
  `deleteField()` los campos retirados de `Operacion`. Hace falta porque
  `opToFirestore` reescribe lo que se leyó (spread).

## Reglas vigentes — `ResolucionTarifaOpService`

**Reglas de decisión en `ResolucionTarifaOpService` (frente Generador, P2):**
la resolución de chofer/vehículo pendientes, eventual forzada, candidatos
de tarifa por lado, espejo de Personalizada y detección de selección manual
se movieron a `servicios/tarifario/resolucion-tarifa-op.service.ts`, que
también usa el generador de operaciones de prueba. Lo que sigue describe
esas reglas (siguen vigentes); el editor ya no inyecta `ChoferService` /
`ProveedorService` y conserva solo el estado de UI.

**Resolución de pendientes:**
- Chofer (caso proveedor): la detección del pendiente (`op.chofer.id === ''`) la hacen los
  callers, no el servicio (`operaciones-editor.component.ts`, `choferPendiente`;
  `generador-operaciones.service.ts`, `planificarOperacion`, en el paso que elige un
  chofer al azar del proveedor). Selector con
  `ChoferService.getChoferesPorProveedor(idProveedor)`. Al resolver,
  `ResolucionTarifaOpService.asignarChofer` recalcula si la op es eventual con las
  tarifas habilitadas del PROVEEDOR (`resolverTarifasHabilitadasChofer`) y devuelve
  `eventualRecalculado`.
- Vehículo: la detección del pendiente (`op.vehiculo.id === ''`) la hace el editor, no el
  servicio (`operaciones-editor.component.ts`, `vehiculoPendiente`);
  `ResolucionTarifaOpService` sólo lo usa en `candidatosOp`, para devolver
  `{ estado: 'pendiente' }`. Selector con vehículos del dueño (proveedor si
  `op.proveedor`, chofer si directo), filtro síncrono sobre `getVehiculosActuales()`.

## Deuda abierta — Tarifas (tras el cierre del frente)
- **Corregir la cabeza del linaje** (frente vigencia de tarifas, 0.7): la guarda es estricta,
  así que una cabeza cargada mal se corrige desde mañana y **los días entre su inicio y la
  corrección conservan los valores equivocados**. Se descartó permitir la fecha igual (deja la
  cabeza con intervalo vacío y dos versiones vigentes a la vez). Si hace falta, un gesto propio
  de corrección, no relajar la guarda.
- **Cancelar una versión programada** (0.8): no existe; la baja se rechaza. Devolverle
  `activo: true` a la anterior no alcanza, porque `finConSucesoras` la sigue terminando en la
  `vigenciaDesde` de la programada (la sucesora manda). Es cambio de modelo.
- **Datos de demo del frente vigencia de tarifas** (versiones cargadas para probar; cambian
  números de demo): Personalizada "x Km" (`1JVbjTUqlAZE0eBVpzmo`) y Especial de cliente
  "Gemez" (`r65JjOhA1FvQkQU4NPJS`), +10 % desde el 01/12/2026 sobre Gemez SA; General
  `Ho1Xfbo2KylWR7aehlYJ` desde el 20/11/2026 con valores idénticos; Personalizada "TASA-GBA"
  (`oTcp7VcuMBA2wTLjfK4s`) +10 % desde el 20/09/2026, con 10 operaciones de TASA Logistica SA
  recalculadas; General `WSBRYDHWz2dQEMxAXPbh` +1 % desde el 21/11/2026, con 209 operaciones
  del generador recalculadas (la medición de la tanda). Detalle y motivos:
  `docs/disenos/vigencia-de-tarifas-y-recalculo.md`, punto 8.
- **Renombrar `ResolucionTarifaOpService.choferesDisponibles` / `vehiculosDisponibles`**
  (y los métodos homónimos de `operaciones-editor` que los envuelven). Devuelven
  CANDIDATOS para resolver la tarifa (los choferes del proveedor, los vehículos de la
  entidad), no filtran por no disponibilidad. Desde el bloque 5 del frente No
  disponibilidad conviven en `operaciones-editor` con la disponibilidad de verdad
  (`DisponibilidadService`), y el nombre invita a suponer que ya filtran y saltear el
  chequeo real. Hoy hay un comentario en cada uno; el renombre (p. ej. `choferesCandidatos`
  / `vehiculosCandidatos`) se dejó afuera de ese frente para no arrastrar el diff a
  Tarifas. Callers: `operaciones-editor` y el generador de demo.
- Datos de demo: clientes/choferes/proveedores conservan `idTarifa`/`tarifaAsignada`
  en Firestore (inertes; las ediciones con merge no los borran).
- Papelera: una op sin `valoresNuevos` muestra $0 en "Tarifa Base" (solo ops de
  Vantruck dadas de baja antes de migrar).
- `interfaces/tarifa-gral-cliente.ts` sobrevive por `InformeOp` viejo y `choferes-alta`;
  se va con la Liquidación vieja (`migrar-datos` se borró en el frente Lazy loading +
  fechas).
- Demo: las ops con adicional viejo editadas o cerradas entre TC9 y TC-L quedaron con
  `adExtra: null` (el adicional viejo se perdió; datos de prueba).
- Cosmético: los campos de TC-L en `MigracionComponent` quedaron entre los de
  documentación y los de legajos.
- ~~`idCliente` number de `TarifaPersonalizadaCliente`, `idTarifa`/`tarifaAsignada` en
  entidades, bug de `proveedores-tarifa-gral` (colección equivocada), bug de
  `modal-resumen-op` (leía el tipo de tarifa sobre snapshots)~~ — RESUELTOS en el cierre
  de Tarifas: las interfaces, los campos y los componentes ya no existen
  (`modal-resumen-op` lo reemplazó `modal-detalle-op`).
