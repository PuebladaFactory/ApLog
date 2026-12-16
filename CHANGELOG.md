# Changelog — ApLog

> **Qué es este archivo.** Registro histórico del proyecto. Cada entrada describe el estado
> **a la fecha en que se escribió** y puede haber sido superada después. Las entradas no se
> corrigen retroactivamente: lo que dice una entrada vieja no es necesariamente cierto hoy.
>
> **Para el estado vigente:** CLAUDE.md (proyecto, arquitectura, invariantes del proyecto,
> índice de deuda abierta) y las skills de `.claude/skills/` (conocimiento por módulo).
>
> Si una entrada de este archivo contradice a una skill o a CLAUDE.md, **manda la skill**.

## Refactorización arquitectural (en progreso)

### Infraestructura transversal

**StorageService** — métodos nuevos agregados (los existentes no fueron modificados):
- `addItemAndGetId`: alta con retorno del ID generado por Firestore
- `updateItemAsync`: edición async con log
- `deleteItemAsync`: baja async con log
- `deleteItemPapeleraCompuestoAsync`: baja con objeto compuesto en papelera

**DBFirestoreService** — métodos nuevos agregados:
- `createAndGetId`: crea documento con ID pre-generado por Firestore
- `getByField`: consulta documentos por campo y valor

**TablaGenericaComponent** (`src/app/shared/tabla/tabla-generica/`)
- Reemplaza ag-grid en módulos refactorizados
- Filtros por columna, ordenamiento, drag & drop de columnas, resize, columnas visibles
- Header sticky, scroll vertical sin paginación
- Recibe `columnas`, `filas` y `acciones` por @Input

**TablaAccionesComponent** (`src/app/shared/tabla/tabla-acciones/`)
- Renderiza botones de acción por fila usando componentes app-btn-*
- Soporta: ver, editar, eliminar, vehiculos

**Servicios de migración** (`src/app/servicios/migracion/`)
- `MigrationBackupService`: backup genérico de colecciones a `_backup_nombre_fecha`
- `ChoferMigrationService`: migración de choferes, vehículos y legajos
- `ProveedorMigrationService`: migración de proveedores, choferes de proveedor
  y reasignación de vehículos. Incluye migrarVehiculosProveedores() para corrección
  de vehículos no creados en primera pasada
- `ClienteMigrationService`: migración de clientes
- `MigracionComponent`: interfaz en `/migracion` para ejecutar migraciones

---

### Módulo Choferes — Junio 2026

**Interfaces modificadas** (`src/app/interfaces/chofer.ts`):
- `Chofer`: idChofer migrado a string, datos personales agrupados en `datosPersonales`,
  `idProveedor` reemplazado por `ContratacionChofer` (discriminated union directo/proveedor),
  campo `vehiculo[]` eliminado
- `Vehiculo`: entidad independiente con `AsignacionVehiculo` (chofer o proveedor),
  idVehiculo como string
- `Direccion`: renombrada sin tilde
- `ContratacionChofer`, `AsignacionVehiculo`: tipos nuevos
- `SeguimientoSatelital`: eliminada (estaba comentada)

**Interfaces con TODO** (migrar cuando se refactorice cada módulo):
- `informe-op.ts`, `tarifa-gral-cliente.ts`, `tarifa-eventual.ts`,
  `informe-liq.ts`, `movimiento-financiero.ts`, `ranking-moroso.ts`,
  `resumen-financiero-entidad.ts`, `resumen-venta.ts`, `log-doc.ts`, `log-entry.ts`

**Interfaces modificadas relacionadas**:
- `legajo.ts`: idLegajo y idChofer migrados a string
- `no-disponibilidad-chofer.ts`: idNoDisponibilidad y idChofer migrados a string

**Servicios nuevos**:
- `ChoferService` (`src/app/servicios/choferes/chofer.service.ts`):
  BehaviorSubject para choferes y vehículos, init() llamado desde HomeComponent,
  guardarChoferConVehiculos(), eliminarChoferConVehiculos(), toFirestore(),
  vehiculoToFirestore(), getVehiculosPorChofer(), getVehiculosPorProveedor(),
  esOperable(), verificarCuitDuplicado()
- `ChoferFactoryService`: crearChofer(), editarChofer()
- `VehiculoFactoryService`: crearVehiculo(), editarVehiculo()

**Componentes modificados**:
- `ChoferesAltaComponent`: usa ChoferFactoryService y ChoferService,
  sección de vehículos condicional según tipo de contratación,
  formularios deshabilitados en modo vista con form.disable()
- `ChoferesListadoComponent`: suscripto a ChoferService, usa TablaGenericaComponent
- `ModalVehiculoComponent`: usa VehiculoFactoryService, recibe asignadoA por @Input

**HomeComponent**: agrega this.choferService.init()

---

### Módulo Proveedores — Junio 2026

**Interfaces modificadas** (`src/app/interfaces/proveedor.ts`):
- idProveedor migrado a string
- idTarifa migrado a string
- campo `activo: boolean` agregado
- `Direccion` y `TarifaTipo` importadas desde chofer.ts

**Servicios nuevos**:
- `ProveedorService` (`src/app/servicios/proveedores/proveedor.service.ts`):
  BehaviorSubject para proveedores, init() llamado desde HomeComponent,
  guardarProveedor(), guardarProveedorConVehiculos(),
  eliminarProveedorConVehiculos() (baja en cascada: proveedor + vehículos
  + choferes + legajos → papelera), toFirestore(), verificarCuitDuplicado(),
  getVehiculosPorProveedor()
- `ProveedorFactoryService`: crearProveedor(), editarProveedor()

**Componentes modificados**:
- `ProveedoresAltaComponent`: usa ProveedorFactoryService y ProveedorService,
  gestión de vehículos del proveedor (usa ModalVehiculoComponent),
  verificación de CUIT duplicado, formularios deshabilitados en modo vista
- `ProveedoresListadoComponent`: suscripto a ProveedorService y ChoferService,
  usa TablaGenericaComponent, modal de vehículos actualizado a nueva estructura

**HomeComponent**: agrega this.proveedorService.init()

---

### Módulo Clientes — Junio 2026

**Interfaces modificadas** (`src/app/interfaces/cliente.ts`):
- idCliente migrado a string
- idTarifa migrado a string
- vendedor migrado de number[] a string[]
- activo deja de ser opcional
- `Direccion` y `TarifaTipo` importadas desde chofer.ts

**Servicios nuevos**:
- `ClienteService` (`src/app/servicios/clientes/cliente.service.ts`):
  BehaviorSubject para clientes, init() llamado desde HomeComponent,
  guardarCliente(), eliminarCliente(), toFirestore(), verificarCuitDuplicado()
- `ClienteFactoryService`: crearCliente(), editarCliente()

**Componentes modificados**:
- `ClienteAltaComponent`: usa ClienteFactoryService y ClienteService,
  verificación de CUIT duplicado, formularios deshabilitados en modo vista
- `ClientesListadoComponent`: suscripto a ClienteService,
  usa TablaGenericaComponent

**HomeComponent**: agrega this.clienteService.init()

**TODO**: lógica de vendedor[] pendiente para cuando se refactorice módulo Vendedores

---

### Módulo Operaciones — Junio 2026

> Refactor en curso. La app NO compila durante esta etapa: hay errores de tipado
> pendientes que se resuelven fase por fase. Lo listado abajo es lo ya completado.

**Interfaces modificadas** (`src/app/interfaces/operacion.ts`):
- `Operacion` rediseñada: los objetos embebidos `Cliente`/`Chofer` completos se
  reemplazan por snapshots con referencia por ID. Nuevas sub-interfaces `RefCliente`,
  `RefChofer`, `RefVehiculo`, `RefProveedor` (cada una con `id` canónico + campos
  congelados al alta para exhibición y verdad histórica)
- `idOperacion` migrado de number a string (document ID de Firestore). No se persiste;
  se reconstruye al leer. Sigue siendo el eje que relaciona los InformeOp con la Operacion
- `numeroOperacion: number` agregado: correlativo visible para el usuario (pendiente de
  implementar la generación vía servicio contador)
- `patenteChofer` eliminado: reemplazado por `vehiculo.dominio` (exhibición) y
  `vehiculo.id` (identificación), al ser Vehículo ahora colección independiente
- `facturaCliente`/`facturaChofer` renombrados a `informeOpCliente`/`informeOpChofer`
- `tarifaEventual`/`tarifaPersonalizada` (propiedades e interfaces) renombradas a
  `datosTarifaEventual`/`datosTarifaPersonalizada` (y tipos `DatosTarifaEventual`/
  `DatosTarifaPersonalizada`), ahora nullable, para no colisionar con las tarifas reales
- `acompanienteCant` corregido (typo: antes `acompaniante`)
- `EstadoOp` rediseñada de 7 flags booleanos a tres ejes ortogonales: `ciclo`
  ('abierta' | 'cerrada' | 'liquidada'), `liquidacion` ({cliente, chofer}) y
  `proforma` ({cliente, chofer}). "Liquidada total" pasa a ser derivada
  (liquidacion.cliente && liquidacion.chofer), no se almacena
- type `OperacionUI` eliminado (obsoleto, sin uso)

**Servicios modificados**:
- `LiquidacionService` (`servicios/liquidaciones/`): traducidas las cuatro transiciones
  de estado al nuevo modelo de `EstadoOp` (`actualizarOperacionProforma`,
  `actualizarOperacionInfOp`, y los bloques de estado de `revertirProforma` y
  `revertirInformeLiq`). Eliminada la mecánica vieja de apagar flags al facturar y la
  lógica condicional de reversión. Clonado de estado corregido a spread anidado
- `DbFirestoreService`: eliminados métodos muertos de liquidación/proforma ya migrados
  a LiquidacionService (procesarLiquidacion, revertirCambios, procesarProforma,
  anularProforma, anularInformeLiq + helpers). Imports huérfanos limpiados
- Lecturas/escrituras simples de estado traducidas en `reportes-op.service.ts`,
  `tablero.service.ts` y `valores-op.service.ts`

**Servicios eliminados**:
- `servicios/liquidacion/` (singular): duplicado legacy de `servicios/liquidaciones/`
  (plural, vigente), sin callers vivos

**Componentes modificados**:
- `tablero-op.component.ts`: lógica del badge de estado centralizada en
  `getEstadoLabel()` con prioridad estricta (Proforma CH > Proforma CL > Liquidada >
  Liq CL > Liq CH > Cerrada > Abierta). Nomenclatura corregida (Facturada → Liquidada).
  `getEstadoBadgeClass` actualizado
- `tablero-diario.component.ts`: guarda de eliminación traducida al nuevo modelo de estado
- `proforma.component.ts`: eliminado método muerto de armado/edición de proforma vieja

**Pendiente dentro de Operaciones**:
- Fase de conexión: componentes `tablero-diario` / `carga-multiple` / `operaciones-table`
  (integrar `altaDesdeAsignacion`, `AsignacionService.cargarFecha`, lista de items)
- Refactor módulo de carga/tablero (EstadoOp inválido en factories de carga — ver deuda crítica)
- Refactor Tarifas (rama especial deshabilitada — ver deuda crítica)
- Poblar `vendedor` en `OperacionFactoryService` (ver deuda crítica)

#### Fase D — Resolución de errores de tipado (COMPLETADA)

Resueltos los 221 errores de compilación introducidos por el rediseño de `Operacion`
(objetos embebidos → snapshots `RefCliente`/`RefChofer`/`RefVehiculo`/`RefProveedor`).
La app compila: 0 errores no-spec. 15 archivos corregidos.

**Archivos resueltos (en orden):**
db-firestore.service.ts, editar-tarifa-op.component.ts, reportes-op.service.ts,
liquidaciones-op.component.ts, tablero.service.ts, resumen-op-calculator.service.ts,
tablero-op.component.ts, editar-inf-op.component.ts, carga-multiple.component.ts,
valores-op-chofer.service.ts, valores-op-cliente.service.ts, modal-resumen-op.component.ts,
carga-tablero-diario.component.ts, operaciones-table.component.ts, valores-op.service.ts.

**Cambios estructurales (no solo de tipado):**
- Getters de resolución en ChoferService: `getChoferPorId`, `getTipoContratacion`, `getContratacionChofer`.
- `eliminarInformesPorIdOperacion` (DbFirestoreService) recibe `tipoContratacion` por parámetro
  (evita circular; la resolución vive en TableroService).
- `vendedor?: string[]` agregado a `RefCliente` (snapshot histórico).
- Firmas de `$calcularKm` y `$calcularCG` (valores-op-cliente/chofer) ampliadas a tipo estructural
  mínimo `{ categoria: { catOrden: number } }` — aceptan Vehiculo y RefVehiculo.
- `OperacionRuntime` redefinido con `Omit<Operacion,'chofer'> & { chofer: Chofer; patenteChofer? }`
  en carga-multiple, carga-tablero-diario, operaciones-table.

**⚠️ DEUDA CRÍTICA — RECUPERAR ANTES DE MERGEAR A PRODUCCIÓN**

Son cambios de COMPORTAMIENTO hechos para compilar bajo el criterio "mínimo en código que se reescribe":

1. **Tarifa especial deshabilitada en cálculo y preview.**
   En `valores-op.service.ts` y `modal-resumen-op.component.ts`, toda la lógica de tarifa
   ESPECIAL está COMENTADA y "especial" se trata como "general". `op.cliente.tarifaTipo` /
   `op.chofer.tarifaTipo` no están en el snapshot. **Una op de tarifa especial se
   factura/muestra como general mientras esté así.**
   Buscar: `// TODO: refactor Tarifas — rama especial deshabilitada`.

2. **EstadoOp inválido en factories de carga.**
   `crearOperacionRuntime` (carga-multiple) y la factory de carga-tablero-diario crean `estado`
   con los 7 flags viejos, NO el `EstadoOp` de 3 ejes, tapado por `as unknown as`.
   Recuperar en el refactor del módulo de carga/tablero.

3. **vendedor no se puebla en el factory.**
   `vendedor` está en `RefCliente` pero `OperacionFactoryService` no lo puebla aún.
   Las comisiones de vendedor no se asignan en ops nuevas hasta implementarlo.
   Buscar: `// TODO: refactor Vendedores`.

**Deuda menor / observaciones (no bloquean merge)**
- `.spec.ts`: ~676 errores pre-existentes, fuera de scope (refactor de tests, fase aparte).
- Bug lógico preexistente en `carga-tablero-diario.guardar`: `operacionesFinales.map((op) => { op = this.valoresIniciales(op); })` sin return — el map no reasigna.
- Inconsistencia centinela "sin proveedor": `idProveedor === '0'` vs `=== ''` (db-firestore L1694). Unificar en refactor Facturación/Tarifas.
- Métodos huérfanos: `getProveedor` (tablero-op), `$getTarifaTipoChofer` (valores-op-chofer) — sin callers, marcados, no borrados.
- Imports huérfanos pre-existentes: `parseActionCodeURL` y `Proveedor` en valores-op-cliente (limpiar con eslint --fix).

#### Subsistema Asignaciones — capa de servicios (COMPLETADA)

**Modelo nuevo (`interfaces/asignacion.ts`):**
- Reescritura completa: las viejas `Asignacion`/`AsignacionBase`/`AsignacionChofer`
  (anidadas, clavadas a `idChofer`) se reemplazan por:
  - `Asignacion`: tablero persistido de UNA fecha (document ID = fecha). Campos:
    `idAsignacion` (reconstruido, no se persiste), `fecha`, `asignado` (borrador→confirmado,
    one-way), `timestamp`, `items: AsignacionItem[]` (lista plana, no diccionario por cliente).
  - `AsignacionItem`: 1 item ↔ 1 op. `idItem` local (`crypto.randomUUID`), `idCliente`,
    `sujeto: SujetoAsignacion`, `ref` (snapshot de exhibición), `observacion`, `hojaDeRuta`,
    `idOperacion` (`null` en borrador), `estado: EstadoAsignacion`.
  - `SujetoAsignacion`: union discriminada por contratación —
    `'directo' { idChofer, idVehiculo|null }` | `'proveedor' { idProveedor, idChofer|null, idVehiculo|null }`.
    Captura que el vehículo es el objeto dominante y que tanto en `directo` como en
    `proveedor` el chofer y el vehículo pueden diferirse a operaciones-table.
  - `EstadoAsignacion`: `'activa' | 'anulada' { motivo, timestamp }`. Reemplaza el borrado
    físico del modelo viejo: anular marca el item, NUNCA lo elimina (registro histórico íntegro).
- Colección Firestore NUEVA: `asignaciones`. La vieja `tableroDiario` queda como
  backup intacto (sin callers nuevos).

**Servicios:**
- `OperacionFactoryService`: `crearOperacionBase` ahora recibe `chofer` y `vehiculo`
  nullable; construye `RefChofer`/`RefVehiculo` vacíos cuando están pendientes (estado
  transitorio, validado antes de persistir). `getTarifaTipo` tolera `chofer null`.
  `EstadoOp` de 3 ejes construido acá (resuelve deuda Fase D del EstadoOp inválido).
- `OperacionService`:
  - `crearOperacionesDesdeAsignacion(items, fecha) → { creadas: OperacionCreada[], errores }`:
    Puente entre asignación y operación. Resuelve cliente/vehículo/chofer/proveedor por
    `sujeto.tipo`; devuelve pares `item↔op` explícitos (`OperacionCreada`). Errores no abortan la tanda.
  - `calcularValoresIniciales(op)`: centraliza el cálculo de valores antes duplicado en
    `carga-multiple` y `carga-tablero-diario`. STUB — replica el flujo actual con
    `// TODO: refactor Tarifas`.
  - `altaDesdeAsignacion(fecha, items)`: coordinador atómico. Punto de entrada ÚNICO para
    ambos caminos de alta. Secuencia: construir → validar resolución → calcular valores →
    validar pendientes (chofer/vehículo) → reservar números (transacción) → pre-generar ids →
    armar tablero → batch atómico (ops `'crear'` + tablero `'reemplazar'`) → log único.
    Devuelve `Resultado<{creadas, errores}>`.
- `AsignacionService` (NUEVO): dueño del tablero del día. `BehaviorSubject` reemplazable con
  listener vivo (`cargarFecha`). Métodos: `getAsignacionActual`, `getTableroPorFecha`,
  `confirmarTablero` (arma sin persistir, para el batch del coordinador), `guardarBorrador`,
  `agregarItem`, `marcarItemAnulado` (marca, NUNCA borra), `actualizarItem`,
  `descartarBorrador` (solo si `asignado === false`). Escritura directa a `DbFirestoreService`
  + log directo a `LogService`.

**Infraestructura nueva:**
- `DbFirestoreService`: `generarId(coleccion)` (doc id sin escribir), `commitBatch`
  (batch atómico multi-colección, chunking ≤500, modo `crear`/`reemplazar` por escritura),
  `setDocSinId` (escribe sin inyectar id), `getDocObservable` (observable de doc único).
- `NumeradorService`: `reservarRangoOperaciones(n)` (transacción, contador `'OPER'`,
  avanza nunca retrocede, huecos tolerados).
- `interfaces/resultado.ts`: `Resultado<T>` genérico unificado.

**Deuda de Fase D resuelta en este frente:**
- `EstadoOp` de 3 ejes ahora se construye en el factory (eliminado el riesgo de los
  7 flags viejos en factories de carga).
- `crearOperacionBase` tolera snapshots pendientes (chofer/vehículo vacío transitorio).

**Deuda nueva registrada:**
- *Migración de tableros viejos* (`tableroDiario → asignaciones`): diferida al frente de
  migración de Operaciones. Se reconstruirán desde `idOperacion` (op migrada con `RefVehiculo`) —
  más fácil después de migrar las ops. Backup en colección `tableroDiario`.
- *`numeroOperacion` de ops históricas*: ops previas no tienen correlativo (contador `OPER`
  arranca en 1). Decidir en migración de Operaciones si se asigna retroactivo.
- *`commitBatch` usa `set` para modo `'crear'`*: el SDK web v11 no expone `batch.create()`.
  Protección anti-duplicado actual: bloqueo de UI. Si aparecen duplicados por reintento,
  agregar clave de idempotencia en `runTransaction` (el `modo` ya distingue qué escrituras
  la necesitan).
- *Interfaces `Resultado`/`ResultadoConObjeto` viejas* (en `db-firestore.service.ts`, con
  callers en tarifas/reportes/cliente-tarifa-personalizada): unificar con `Resultado<T>` nuevo
  y mover a `interfaces/`. Tarea de Facturación/Tarifas.
- *Exclusión del rol `'god'` del log*: se pierde al llamar `LogService` directo (antes vivía
  en `StorageService`). Redefinir en refactor de Roles.
- *Vínculo `item↔op`*: resuelto con pares explícitos (`OperacionCreada`), ya no por índice
  de array (cambio de diseño registrado en esta sesión).

#### Fachada de TableroService (COMPLETADA)

**TableroService** reescrito como fachada delgada PROVISORIA. Los cuatro callers externos
siguen llamándolo, pero ahora traduce al modelo nuevo (colección `asignaciones`, items con
estado `activa`/`anulada`) delegando en `AsignacionService`:

- `actualizarAsignacionDesdeOperacion` (modal-resumen) → `AsignacionService.actualizarItem`
- `anularOpEnTablero` (liquidaciones) → `marcarItemAnulado`. Ahora recibe `motivo`
  (el caller ya lo tenía del modal; se le agregó como parámetro).
- `anularOperacionYActualizarTablero` (tablero-op) → `marcarItemAnulado`. RETIENE la
  lógica de baja de op vieja (papelera + eliminar informes) hasta construir
  `OperacionService.bajaOperacion` (patrón A2).
- `altaOperacionYActualizarTablero` (papelera) → `reactivarItem` + reinicia estado
  (`OperacionFactoryService.estadoInicial`) y km, re-guarda con `setDocSinId`.
- `AsignacionService`: agregado `reactivarItem` (inverso de `marcarItemAnulado`).
- `PapeleraComponent`: comentada la mutación al EstadoOp viejo (7 flags) y km en
  `restaurarObjeto`; el reinicio correcto lo hace ahora la fachada.
- Imports y código muerto del modelo viejo limpiados en TableroService (`ChoferAsignado`
  local, `ExcelService`, `Swal`). `deleteTablero` comentado (sin callers).

**Convivencia de formatos (estado transitorio conocido):**
Toda la app escribe el tablero en el modelo NUEVO (`asignaciones`) EXCEPTO los dos
componentes de carga (`tablero-diario`, `carga-multiple`), que aún escriben el VIEJO
(`tableroDiario`) hasta su migración. Métodos viejos de TableroService que siguen activos
con callers desde los componentes de carga (a eliminar cuando migren): `getTableroPorFecha`,
`guardarTablero`, `altaMultipleOperacionesYActualizarTablero`, `getCategoriaDesdeOperacion`.

**Hueco conocido por la convivencia:** una op dada de alta desde `carga-multiple` se escribe
en `tableroDiario`; si luego se anula desde un caller externo (ya en modelo nuevo),
`marcarItemAnulado` busca el item en `asignaciones` y no lo encuentra. Se cierra al migrar
los componentes de carga — por eso esa migración es el cierre necesario del frente, no
opcional.

**Pendiente del frente Asignaciones (fase de conexión, próxima sesión):**
- Migrar `tablero-diario`: grilla por VEHÍCULOS (no choferes), resolución vía
  `ChoferService.getVehiculosActuales`/`getVehiculosPorChofer`, producir `AsignacionItem[]`
  con sujeto discriminado, usar `cargarFecha`/`guardarBorrador`/`descartarBorrador`,
  alta vía `OperacionService.altaDesdeAsignacion`. Eliminar `OperacionRuntime` (chofer
  completo) y `patenteChofer`.
- Migrar `carga-multiple`: listar directos + proveedores (no choferes de proveedor sueltos),
  producir la misma `AsignacionItem[]`, converger en `altaDesdeAsignacion`.
- `operaciones-table`: selección de vehículo/chofer cuando quedó pendiente (proveedor o
  multi-vehículo); recálculo de `tarifaTipo` al resolver chofer de proveedor.
- Al cerrar lo anterior: eliminar métodos viejos de TableroService, `deleteTablero`, e
  interfaces `TableroDiario`/`ChoferAsignadoBase` (definidas en tablero-diario.component.ts).

**Coordinadores pendientes en OperacionService (frentes propios posteriores):**
- `bajaOperacion` (atómico: papelera + eliminar informes + `marcarItemAnulado`). Hoy la baja
  vive retenida en la fachada (A2) y en liquidaciones-op paso a paso.
- `editarOperacion` (atómico: update op + `actualizarItem` tablero). Hoy en modal-resumen
  paso a paso.
- `restaurarOperacion` (atómico: reinicio estado/km + re-guardar + `reactivarItem`). Hoy en
  la fachada.

#### Módulo Operaciones — Componente tablero-asignaciones (migración de tablero-diario)

Componente nuevo creado de cero con el modelo nuevo del subsistema Asignaciones.
Reemplaza a `tablero-diario` (que queda intacto hasta el switch). Ubicación:
`src/app/raiz/operaciones/tablero-asignaciones/`. Declarado en OperacionesModule.
Construido al lado del viejo; el switch (activar ruta + eliminar viejo) está diferido
hasta migrar `operaciones-table` (ver deuda en CLAUDE.md).

**Estado:** completo en su dominio. El alta NO cierra end-to-end hasta migrar
`operaciones-table`.

**Pool de vehículos** (no choferes): 1 tarjeta por vehículo, construido reactivo
(`combineLatest` de `vehiculos$`/`choferes$`/`proveedores$`). Criterio de entrada:
vehículo existe + dueño (chofer/proveedor) ACTIVO y resoluble. Dueño en papelera o
inactivo → excluido. `asignadoA` resuelto contra ChoferService/ProveedorService;
muestra chofer (apellido, nombre) o proveedor (razón social).

**Viewmodels efímeros** (en el componente, NO en `interfaces/`): `VehiculoPool`
(`asignadoA` reusa `AsignacionRef['asignadoA']`), `GrupoCategoriaPool`, `EstiloCategoria`.

**Categorías:** catálogo desde `StorageService.loadInfo("tarifasGralCliente")[0].cargasGenerales`
(campo real `orden`, mapeado a `catOrden`). `// TODO: refactor Tarifas`. `categoriasOrdenadas`
(asc por `catOrden`) es la base de agrupamiento y color.

**Color híbrido posicional** (`getEstiloCategoria`): posición en `categoriasOrdenadas` < 7 →
clase Bootstrap; ≥ 7 → HSL ángulo áureo (`hue = pos * 137.5 % 360`, sat 65%, luz 45%, texto
blanco); -1 (sin categoría) → gris. Reemplaza los 3 métodos viejos `getColorClassFor*`. Color
por IDENTIDAD (posición estable), no por índice de iteración.

**No-disponibilidad:** solo aplica a vehículos de chofer DIRECTO (`vehiculoNoOperativo()`).
Proveedor nunca se atenúa acá (chofer diferido a operaciones-table). Recalcula al cambiar de
fecha, NO recompone el pool.

**Dos modos** según `asignado`:
- `'edicion'`: tablero null o `asignado:false` → borrador local `itemsBorrador`, lectura
  one-shot `getTableroPorFecha`, sin listener.
- `'visor'`: `asignado:true` → solo lectura, listener vivo `cargarFecha` + `asignacion$`.

Variable explícita `modo:'edicion'|'visor'`. Transición al alta: one-way a visor.

**Borrador local:** copia profunda (`structuredClone`) de items al cargar. `borradorSucio`
(flag) para avisar antes de descartar al cambiar de fecha (Swal de confirmación). Sin
localStorage (eliminado por completo respecto al viejo).

**Drag & drop:** pool SOLO fuente; columnas de cliente SOLO destino. Drop CREA un
`AsignacionItem` nuevo (`idItem` `crypto.randomUUID`, sujeto derivado de `asignadoA`, ref
copiado del pool, `idOperacion null`, estado `activa`). NO `transferArrayItem`. Duplicados
permitidos. Solo en modo edición.

**Items por cliente ordenados** (`itemsDeCliente`): primario `ref.categoria.catOrden` asc;
desempate `claveOrden` alfabético (apellido+nombre chofer / razónSocial proveedor) con
`localeCompare`. Orden VISUAL (`itemsBorrador` conserva orden de inserción).

**Quitar item:** solo modo edición, filter por `idItem`, sin Firestore, sin modal. NO existe
baja de operaciones desde este componente (se hace en tablero-op).

**Feedback del pool** (solo edición): opacidad si asignado, contador `vecesAsignado`, tooltip
`clientesAsignados` (recorre `itemsBorrador` por `sujeto.idVehiculo`).

**Items anulados en visor:** se muestran atenuados con motivo en tooltip (registro histórico),
no se filtran.

**Acciones:**
- `guardarBorrador`: `AsignacionService.guardarBorrador` + recargar.
- `altaOp`: orquestador de 3 etapas (ver abajo).
- `limpiar`: caso A — `descartarBorrador` si hay borrador guardado en Firestore, con
  confirmación destructiva; caso B — vaciar local, confirmación liviana solo si `borradorSucio`.
- `descargar`: DIFERIDO, muestra aviso.

Regla unificada: toda persistencia exitosa termina en `cargarTablero(fecha)`.

**OperacionService.altaDesdeAsignacion — firma y cuerpo nuevos** (Bloque 1):
- Firma nueva: `altaDesdeAsignacion(fecha, creadas: OperacionCreada[])` — recibe ops FINALES,
  no `AsignacionItem[]`.
- Ya NO llama a `crearOperacionesDesdeAsignacion` (lo hace el componente antes de abrir la tabla).
- Paso nuevo: reconstruye `item.sujeto` desde la op final. El tipo directo/proveedor se resuelve
  vía `ChoferService.getTipoContratacion(op.chofer.id)`. `ref` NO se toca.
- Guardas: tipo `undefined` o proveedor sin `op.proveedor` → aborta sin escribir.
- Orden: validaciones que abortan ANTES de reservar números (evita huecos en el correlativo).
  `calcularValoresIniciales` se mantiene en el servicio (depende de datos que el usuario completa
  en la tabla — debe vivir acá).
- `crearOperacionesDesdeAsignacion` y `calcularValoresIniciales` NO se modificaron.

**Flujo de alta — 3 etapas:**

```
componente
  → crearOperacionesDesdeAsignacion(items, fecha)   [ops básicas, todo-o-nada, sin red]
  → operaciones-table (modal)                       [usuario completa → ops finales]
  → altaDesdeAsignacion(fecha, opsFinales)          [persiste atómico]
```

Cancelar el modal es inofensivo: ops básicas en memoria, nada persistido hasta el batch final.

**Prerequisito agregado:** `ProveedorService.getProveedorPorId(id)` — patrón de `getChoferPorId`.

**Borrador en curso (persistencia en memoria entre navegaciones).**
Problema: al salir y volver al componente, Angular lo destruye y recrea; el borrador
local no guardado (`itemsBorrador`) se perdía. El viejo lo preservaba vía localStorage,
que eliminamos.

Solución: el borrador en curso vive en `AsignacionService` (singleton, sobrevive a la
destrucción del componente), NO en localStorage ni en Firestore. Es un buffer en memoria
del trabajo en curso, distinto del listener (`cargarFecha`) y del borrador persistido
(`guardarBorrador`).

- `AsignacionService`: interfaz local `BorradorEnCurso { fecha, items }` + campo privado
  `_borradorEnCurso` + tres métodos (objeto plano + getter síncrono, NO `BehaviorSubject`:
  un solo consumidor que lo lee una vez al montarse, no se observa en vivo):
  `setBorradorEnCurso`, `getBorradorEnCurso`, `limpiarBorradorEnCurso`.
- `tablero-asignaciones`:
  · `ngOnInit` rehidrata: si hay borrador en curso, setea fecha/items/`modo='edicion'`/
    `borradorSucio=true` y NO va a Firestore (el borrador en curso tiene prioridad sobre
    Firestore: es lo más reciente que tocó el usuario).
  · `ngOnDestroy` espeja: si `modo==='edicion' && itemsBorrador.length>0`, llama
    `setBorradorEnCurso`. (En visor o vacío no espeja nada.)
  · `limpiarBorradorEnCurso` en: `guardarBorrador` (éxito), `altaOp` (éxito), `limpiar`
    (casos A y B), y al confirmar descartar en cambio de fecha. El trabajo persistido o
    descartado no debe reaparecer.

Alcance: cubre navegación (salir/entrar del componente). NO cubre F5/recarga de página
(el service singleton se reinicia con la app). Si se requiere F5, combinar con persistir
solo la fecha en localStorage — DIFERIDO, registrado como mejora futura.

Comportamiento por escenario:
- Borrador sin guardar → salir → volver: reaparece (rehidratado del service).
- Guardar borrador → salir → volver: NO reaparece del buffer (se limpió); el usuario
  elige fecha y `cargarTablero` lo levanta desde Firestore. Gana Firestore.
- Alta → salir → volver: NO reaparece (buffer limpio, quedó en visor/Firestore).
- Limpiar → salir → volver: NO reaparece (buffer limpio).

**Memoria del tablero al salir/entrar — corrección de badges y recuerdo del alta.**
El borrador en curso (arriba) cubría el trabajo local no guardado, pero dejaba dos casos
mal al volver al componente:
- Borrador PERSISTIDO: al volver mostraba badges incorrectos ("Sin tablero para esta
  fecha" + "Cambios sin guardar") aunque el tablero existiera guardado, porque la
  rehidratación seteaba `itemsBorrador` pero dejaba `this.tablero=null` y forzaba
  `borradorSucio=true`, saltándose `cargarTablero`.
- Tablero DADO DE ALTA: no se recordaba al volver — `ngOnDestroy` solo espejaba en modo
  edición; no existía recuerdo de la fecha en visor.

Solución (enfoque B — dos memorias separadas):
- Borrador en curso (ya existía): SOLO trabajo local no guardado.
- Última fecha vista (nueva, en `AsignacionService`): la fecha en cualquier estado.

`AsignacionService`: agregado `_ultimaFechaVista` con `setUltimaFechaVista` /
`getUltimaFechaVista` / `limpiarUltimaFechaVista` — memoria en el singleton, sobrevive
navegación (no F5), mismo patrón que el borrador en curso.

`tablero-asignaciones`:
- `ngOnInit`: prioridad (1) borrador en curso → rehidrata local (`tablero=null`,
  `borradorSucio=true`, correcto para trabajo no guardado); si no hay, (2) última fecha
  vista → `cargarTablero(fecha)`, que reconstruye modo/tablero/badges/`borradorSucio`
  correctamente desde Firestore porque pasa por la máquina de estados en vez de saltarla.
  Los badges se corrigen justamente por dejar que `cargarTablero` haga su trabajo.
- `ngOnDestroy`: (1) espeja el borrador en curso SOLO si `modo==='edicion' &&
  borradorSucio` (corrección respecto al diseño inicial, que usaba
  `itemsBorrador.length>0`: tras guardar, los items quedan poblados pero limpios, y
  `length>0` reproducía el bug original — `borradorSucio` es el criterio correcto de
  "trabajo local sin guardar"); (2) recuerda la última fecha vista siempre que haya
  `fechaSeleccionada` (cualquier modo/estado).
- `limpiar()` caso A (descartar borrador persistido): además de `limpiarBorradorEnCurso`,
  llama `limpiarUltimaFechaVista()` y resetea `fechaSeleccionada=''` y
  `fechaAnterior=null` (el tablero de esa fecha ya no existe → el componente vuelve a
  estado inicial; además evita que `ngOnDestroy` regrabe la fecha descartada).
- `guardarBorrador` y `altaOp`: mantienen `limpiarBorradorEnCurso` (tras persistir, el
  trabajo está en Firestore → al volver cae en última fecha vista → estado correcto). NO
  limpian la última fecha vista (el tablero sigue existiendo en esa fecha, se puede volver
  a él).

Comportamiento por escenario (verificado):
- Borrador local no guardado → salir → volver: reaparece, badge "sin tablero" + sucio
  (correcto para local).
- Guardar borrador → salir → volver: reaparece, badge "Borrador guardado, sin alta", SIN
  "cambios sin guardar". (corrige el bug principal)
- Tablero dado de alta → salir → volver: reaparece en modo visor, badge "Dado de alta".
  (corrige el caso no cubierto)
- Descartar borrador persistido → salir → volver: NO reaparece, arranca sin fecha.

**Limitación conocida y aceptada (no es bug pendiente):** borrador PERSISTIDO + cambios
locales sin guardar → al volver muestra badges "sin tablero / cambios sin guardar". Causa:
hay borrador en curso (los cambios sin guardar), que tiene prioridad y rehidrata como
local, perdiendo visualmente que había una versión persistida debajo. Es coherente (hay
trabajo sin guardar, el estado real ES "sucio"). Resolverlo requeriría guardar en el
borrador en curso también el tablero persistido — la fragilidad del enfoque A que se
descartó. Se deja así deliberadamente.

---

#### Módulo Operaciones — Componente operaciones-editor (migración de operaciones-table)

Componente nuevo creado de cero, reemplaza a `operaciones-table` (que queda intacto hasta el
switch). Ubicación: `src/app/raiz/operaciones/operaciones-editor/`. Cierra el alta
end-to-end desde tablero-asignaciones.

**Contrato cumplido:** `@Input() operacionesCreadas: OperacionCreada[]` (plano, tipado) in /
`OperacionCreada[]` out por `modalRef.result`. Agrupa por `item.idCliente` internamente.

**Resolución de pendientes en la tabla:**
- Chofer de proveedor (`op.chofer.id === ''`): selector con `getChoferesPorProveedor`;
  recalcula tarifaTipo con la tarifa del PROVEEDOR.
- Vehículo (`op.vehiculo.id === ''`): selector con vehículos del dueño (proveedor o chofer).

**Eliminar = excluir del resultado (Opción B):** `Set<idItem>`, sin mutar el input, sin tocar
Firestore. Cancelar el modal es inocuo.

**Toggle eventual:** `OperacionRuntime` ELIMINADO. El tipo original se guarda en un
`Map<idItem, TarifaTipo>` del componente (estado de UI); la mutación coherente vive en el
factory.

**Servicios — getters síncronos nuevos:**
- `ChoferService.getChoferesPorProveedor(idProveedor)`
- `ProveedorService.getTarifaTipo(idProveedor)` — fuente de verdad de la tarifa heredada por
  choferes de proveedor (reemplaza leer `chofer.tarifaTipo` para ese caso).
- `ClienteService.getClientePorId(id)`

**OperacionFactoryService — refactor + 3 métodos:**
- `getTarifaTipo` privado reemplazado por `resolverJerarquiaTarifa(cliente, tarifaSecundaria)`
  (jerarquía parametrizada, una sola fuente de verdad). `crearOperacionBase` sin cambio de
  comportamiento.
- `recalcularTarifaTipo(cliente, tarifaSecundaria)` — público, para el recálculo al resolver
  chofer de proveedor.
- `aplicarTarifaEventual(op, activar, tarifaOriginal)` — toggle eventual con invariante
  datosTarifaX.
- `aplicarTarifaTipo(op, tipo)` — aplica un tipo resuelto con invariante datosTarifaX.

**Integración:** `tablero-asignaciones.altaOp()` abre `OperacionesEditorComponent` directo
(`componentInstance.operacionesCreadas = opsBasicas`). Eliminado el `as any` y el TODO del
contrato provisorio.

**Deuda registrada:**
- `idCliente` de TarifaPersonalizadaCliente: interfaz dice `number`, datos corregidos a string
  en Firestore; `getTarifaPersonalizada(idCliente: any)`. Verificar alta/edición de tarifas
  personalizadas al refactor de Tarifas.
- Estilos SCSS duplicados de operaciones-table (consolidar en el switch).

---

#### Módulo Operaciones — Componente carga-asignacion (migración de carga-multiple)

Componente nuevo creado de cero, reemplaza a `carga-multiple` (ELIMINADO en esta
misma sesión — ver más abajo). Ubicación:
`src/app/raiz/operaciones/carga-asignacion/`. Declarado en OperacionesModule.

**Selección sin pool de vehículos:** a diferencia de `tablero-asignaciones`
(que arrastra vehículos concretos vía drag&drop), acá se eligen CHOFERES
DIRECTOS o PROVEEDORES (checkboxes, dos listas separadas — no choferes de
proveedor sueltos como en el viejo). Filtro defensivo asimétrico: choferes
directos sin vehículo asociado se excluyen (tener vehículo es requisito de
alta de chofer directo — seguro, no regla activa); proveedores sin vehículo
NO se excluyen (caso válido, se resuelve después).

**Pre-resolución de vehículo único:** si la entidad seleccionada tiene
exactamente un vehículo, `armarItems()` completa `sujeto.idVehiculo` y `ref`
(dominio, categoria) de inmediato — sin necesidad de elegir en
operaciones-editor. Con 2+ vehículos, queda pendiente como antes.

**Detección temprana de borrador sin confirmar:** nuevo método
`AsignacionService.existeBorradorSinConfirmar(fecha)`. Al cambiar de fecha,
si existe un tablero borrador para esa fecha, deshabilita todo el formulario
y muestra aviso — evita que el usuario arme una selección que
`altaDesdeAsignacion` bloquearía igual al final.

**Flujo de alta:** igual a `tablero-asignaciones.altaOp()` en 3 etapas
(`crearOperacionesDesdeAsignacion` → modal `operaciones-editor` →
`altaDesdeAsignacion(fecha, opsFinales, 'bloquear')`), sin borrador propio ni
modo edición/visor — no hay estado de larga vida entre navegaciones.

**Orden alfabético** en las tres listas de selección (clientes, choferes
directos, proveedores).

**`OperacionService.altaDesdeAsignacion` extendido:**
- Nuevo parámetro `siExisteBorrador: 'reemplazar' | 'bloquear' = 'reemplazar'`.
- Antes de armar el tablero final, lee el existente vía `getTableroPorFecha`:
  si `asignado === true`, fusiona `existente.items` con `creadas` (habilita
  altas parciales repetidas sobre una fecha ya confirmada — necesario para que
  `carga-asignacion` pueda agregar operaciones a un tablero ya dado de alta
  desde `tablero-asignaciones`). Si `asignado === false` (borrador) y el modo
  es `'bloquear'`, aborta sin escribir nada.
- `c.item.ref` ahora se reconstruye en el mismo paso donde ya se reconstruía
  `c.item.sujeto`, usando los datos finales de la op. Idempotente para
  `tablero-asignaciones` (el ref ya nacía correcto desde el pool); corrige el
  placeholder (`dominio:''`, `categoria:{catOrden:0,nombre:''}`) que nace en
  `carga-asignacion` cuando el vehículo queda pendiente hasta operaciones-editor.

**Layout del modal:** fix de altura flex (`.modal-content > *`) agregado en
`tablero-op.component.scss` (único caller actual de `modal-super-xl`) — el
host del componente ahora se estira para ocupar el alto fijo del modal,
corrigiendo que el footer quedara a mitad de altura. Cards de choferes/
proveedores igualadas en alto (flex-grow-1/h-100). DEUDA: fix scopeado a ese
archivo, no global — replicar si otro caller abre el mismo modal sin pasar
por tablero-op.

**Eliminación de `carga-multiple` (mismo frente, cierre):**
- Diagnóstico previo confirmó sin referencias cruzadas: `OperacionRuntime`,
  `TarifaBase`, `GrupoTabla` eran definiciones/copias locales de
  `carga-multiple.component.ts`, sin uso externo. Las copias de
  `OperacionRuntime` en `carga-tablero-diario` y `operaciones-table` son
  independientes (ya documentado en Fase D), no importan del archivo eliminado.
- Eliminados: `carga-multiple.component.ts/.html/.scss/.spec.ts` completos.
- `OperacionesModule`: quitado import + declaración.
- `tablero-op.component.ts`: quitado import muerto (el call site ya abría
  `CargaAsignacionComponent` desde antes de esta limpieza).
- Switch PARCIAL, no el switch completo de la deuda crítica: `tablero-diario`,
  `operaciones-table` y los métodos viejos de `TableroService` siguen
  pendientes e intactos.

(Corrección de redacción: una versión anterior de esta entrada afirmaba
erróneamente que carga-asignacion no tenía caller — sí lo tenía, ver
CLAUDE.md sección 'Switch completado' para el estado confirmado.)

---

#### Switch completo — eliminación de tablero-diario / carga-tablero-diario / operaciones-table

Cierre del frente de migración a Asignaciones. Diagnóstico previo (mismo
criterio ya aplicado a carga-multiple) confirmó que los tres formaban un
bloque único: operaciones-table se usa como selector embebido
(app-operaciones-table) dentro de carga-tablero-diario, que a su vez solo
es abierto como modal desde tablero-diario — ningún componente eliminable
por separado.

**Eliminados** (archivos completos, .ts/.html/.scss/.spec.ts):
- tablero-diario
- carga-tablero-diario
- operaciones-table

**Interfaces eliminadas** (definidas en tablero-diario.component.ts,
sin consumidores fuera del bloque): TableroDiario, ChoferAsignadoBase.

**Métodos eliminados** (sin caller externo al bloque, confirmado por
diagnóstico):
- TableroService: getTableroPorFecha (viejo, sobre colección tableroDiario
  — no confundir con el de AsignacionService), guardarTablero,
  altaMultipleOperacionesYActualizarTablero (ya @deprecated),
  getCategoriaDesdeOperacion (sin caller propio, solo interno al anterior),
  deleteTablero (ya comentado).
- DbFirestoreService.getTableroPorFecha: no contemplado en el alcance
  original — detectado durante la ejecución al quedar con import roto
  (TableroDiario) tras la eliminación de tablero-diario.component.ts.
  Verificado sin caller propio antes de eliminar.

**Routing y UI:**
- Ruta 'diario' quitada de operaciones-routing.module.ts.
- Pestaña "Tablero Diario" quitada del array tabs de OpControlComponent
  (shell de Operaciones). Única pestaña de tablero de asignaciones activa:
  "Tablero Asignaciones" → tablero-asignaciones.

**Corrección de diagnóstico durante la sesión:** un diagnóstico previo
había calificado a operaciones-table como "huérfano, eliminable de forma
aislada" — incorrecto: solo se había buscado por nombre de clase/modal.open(),
no por selector en templates. Corregido antes de ejecutar ningún borrado.
Mismo error de método se repitió al evaluar si '/diario'/'asignaciones'
tenían acceso de UI real: la búsqueda inicial solo cubrió routerLink
literal, sin detectar la navegación programática (router.navigate()) que
arma OpControlComponent — ambas rutas sí eran alcanzables por pestaña,
no solo por URL manual. Corregido antes de decidir el alcance del switch.

**Deuda nueva detectada (no resuelta, no bloqueante):** desincronización
entre `selectedTab` y la ruta activa en OpControlComponent — el resaltado
de pestaña no se sincroniza con la URL real al refrescar o entrar por
deep-link. Mismo patrón shell-con-pestañas se repite en ~12 componentes
*-control del proyecto. Ver CLAUDE.md para detalle.

---

#### Coordinadores OperacionService.bajaOperacion / restaurarOperacion

- Dos coordinadores nuevos, mismo patrón de `altaDesdeAsignacion`: ownership por entidad
  primaria, batch atómico, log único, `Resultado<T>` como retorno.
- `bajaOperacion`: valida liquidación (fuera de alcance si en curso), resuelve
  `tipoContratacion`, busca informes SOLO si ciclo `'cerrada'` (aborta si no existen), arma
  `LogDoc` de papelera con `LogService.createLogEntry` (método puro, sin escribir), anula el
  item de asignación con el nuevo método puro, todo en un `commitBatch`.
- `restaurarOperacion`: resuelve id real de papelera vía `getByField`, reinicia estado/km,
  reactiva el item de asignación, mismo `commitBatch`.
- `AsignacionService`: agregados `anularItemEnLista`/`reactivarItemEnLista` (puros);
  `marcarItemAnulado`/`reactivarItem` refactorizados para delegarles la lógica sin cambiar su
  comportamiento externo.
- `DbFirestoreService`: `EscrituraBatch` admite modo `'eliminar'` (`batch.delete`), aditivo.
- Deuda registrada: caller de PapeleraComponent y de la baja paso a paso siguen sin migrar a
  estos coordinadores (ver CLAUDE.md).

---

#### Componente tablero-op — migración a servicios nuevos + conexión de bajaOperacion

Migración de consultas y catálogos del modelo viejo (`StorageService`) al esquema de
servicios por entidad, y conexión del coordinador `bajaOperacion` como caller real.

**Consultas de operaciones:**
- Reemplazado `StorageService.syncChangesDateValue` + `storage.getObservable` por
  `OperacionService.cargarOperaciones(desde, hasta, 'desc')` + suscripción única a
  `operacionService.operaciones$`.
- La suscripción a `operaciones$` se movió a `ngOnInit`, **fuera** del callback de
  `dateRange.range$` (que ahora solo llama `cargarOperaciones`). Corrige una fuga de
  suscripciones preexistente: antes cada cambio de rango agregaba una suscripción nueva
  a `storage.getObservable` sin liberar la anterior (todas vivían hasta `destroy$`).
- Como `getAllByDateValue` usa un listener vivo de Firestore, ya no hace falta
  re-disparar una carga manual después de la baja: el listener refleja el borrado solo.

**Catálogos de clientes/choferes/proveedores eliminados del componente:**
Se confirmó que ningún método del componente los consumía — los datos que se muestran
(nombre de cliente, chofer, proveedor) salen de los snapshots (`RefCliente`/`RefChofer`/
`RefProveedor`) de cada operación, no de un catálogo completo. Se sacaron las
propiedades `choferes`/`clientes`/`proveedores`, su carga en `ngOnInit`, y los imports
correspondientes (`ChoferService`/`ClienteService`/`ProveedorService` no se inyectan en
este componente).

**`getProveedor(idProveedor)` eliminado:** confirmado huérfano (CLAUDE.md ya lo tenía
marcado como sin caller); se borró en vez de solo mantenerlo marcado.

**Tipado de IDs corregido:** `OpRow.idCliente`/`idChofer` y `FiltrosState.clienteId`/
`choferId` pasaron de `number` a `string` (venían con `Number(op.cliente.id)` /
`Number(op.chofer.id)` marcados con TODO desde la Fase D). Ajustado en cascada:
`seleccionarCliente`/`seleccionarChofer`, `rebuildDropdownsDesdeFiltradas` (`Map<string,string>`),
y el binding en el HTML de los `<select>` de filtro cruzado (se sacó el cast a `+number`).

**Baja conectada a `OperacionService.bajaOperacion`:** `openModalBaja()` reemplazó el
llamado a `TableroService.anularOperacionYActualizarTablero` por
`OperacionService.bajaOperacion(opSeleccionada, motivo)`, manejando `Resultado<void>`
(Swal de error con `resultado.mensaje` si `exito:false`). `TableroService` dejó de
inyectarse en este componente (sin otros usos acá).

**Alcance confirmado (decisión de negocio):** el botón de baja sigue habilitado solo
para operaciones en `'Abierta'` (`puedeEliminar()` sin cambios) — las cerradas se anulan
desde el módulo de Liquidaciones, no desde tablero-op.

**Fuera de esta sesión (sin tocar):** edición, cierre, e informe Excel de `descargarOp()`
— siguen dependiendo del refactor de Tarifas / verificación aparte.

---

### Refactor de Roles y Seguridad — Julio 2026

Primer frente que toca autenticación/autorización desde el arranque del
proyecto (adaptado de un proyecto anterior, sin revisión previa) y
primera incorporación de Cloud Functions. Hasta este frente, toda la
seguridad era de UI (`RoleGuard`/`*appRole`); Firestore no tenía
ninguna restricción real por rol.

**Modelo de datos:**
- `roles: {god, admin, manager, user}` (mapa de booleanos) → `role: 'dev'|'admin'|'manager'|'user'|'demo'`
  (string único). `god` renombrado a `dev` en código y en los valores
  reales de Firestore. Migración de documentos reales hecha manualmente
  por el desarrollador (pocos usuarios, no ameritaba
  `XxxMigrationService`).
- Nueva interfaz `Usuario` (`interfaces/usuario.ts`), primera interfaz
  tipada para el usuario (antes todo `any`).

**Servicios nuevos:**
- `UsuarioSesionService`: fuente única de la sesión en memoria,
  reemplaza el caché disperso de `StorageService` bajo la clave
  `'usuario'` (que `AuthService` dejó de poblar — se auditaron y
  corrigieron ~14 puntos de lectura de ese caché que hubieran quedado
  rotos en producción, incluyendo `LogService.createLogEntry`,
  transversal a todas las escrituras del proyecto).
- `GestionUsuariosService`: lectura puntual de `/users` (sin listener),
  siguiendo el precedente ya existente de
  `CuentaCorrienteService.obtenerRankingMorosos()`.

**`AuthService` reescrito de cero:**
- Métodos renombrados a español (`iniciarSesion`, `cerrarSesion`,
  `resetearPassword`).
- Eliminado: login con Google (`GoogleAuth`/`AuthLogin`, sin uso real,
  además estaba incompleto/roto — no navegaba ni poblaba sesión tras
  loguear).
- Corregido bug real: `VerifyEmailComponent.SendVerificationMail` usaba
  `this.afAuth.currentUser` nunca inyectado (`afAuth: any` sin asignar)
  — no funcionaba nunca. Corregido en su momento, luego el componente
  entero fue eliminado al cerrar el autoregistro (ver más abajo).
- Corregido: `StorageService.initializerAdmin()` traía la colección
  completa de `users` (emails, roles) al navegador de CUALQUIER usuario
  logueado sin chequear rol — bug de exposición de datos activo desde
  antes de este frente, sin relación directa con el refactor pero
  detectado y corregido en el camino porque las Security Rules nuevas
  lo iban a exponer como error en runtime para roles no autorizados.
- `SignOut`: orden de operaciones corregido (cerrar sesión en Firebase
  antes de limpiar storage, no al revés). `Swal` reemplaza
  `window.alert` en toda mensajería de error, consistente con el resto
  del proyecto.

**`RoleGuard`/`*appRole`:** migrados a comparación contra `role` string.
Sin jerarquía (confirmado por auditoría que no existía en código, pese a
la jerarquía documentada como intención en `CLAUDE.md` desde el inicio
del proyecto) — se preserva el comportamiento plano ya existente, no se
introduce jerarquía nueva.

**Migración de ~30 puntos de lectura de `roles.xxx`** en toda la app
(componentes, templates, `StorageService`, `LogService`, directiva
`*appRole` en 11 archivos adicionales detectados por el chequeo de
tipos de TypeScript al migrar `RolUsuario`) a `usuarioSesion.esRol(...)`.
Incluye rename `god`→`dev` en 7 routing modules y en la query Firestore
de `getAllColectionUsers`.

**Cloud Functions (primera incorporación al proyecto):**
- Proyecto `functions/` inicializado (TypeScript, 2nd gen, codebase
  único compartido entre `demo`/`vantruck`).
- `syncRoleClaim`: sincroniza `role` del documento al Custom Claim de
  Auth, con guard anti-escrituras-redundantes.
- `crearUsuario`/`editarUsuario`/`editarEmailUsuario`/`eliminarUsuario`:
  gestión completa de usuarios por `dev`/`admin`, autorización validada
  en código (Admin SDK, no depende de Security Rules). Detalle completo
  en `CLAUDE.md` → "Autenticación y roles".
- Verificado end-to-end contra el emulador de Firebase antes de
  cualquier deploy real: sincronización de claims, matriz de
  autorización completa (12 casos), rechazo/permiso de escritura por
  rol contra las reglas nuevas.

**`firestore.rules` reescrito de cero:** de
`allow read, write: if request.auth != null` (sin restricción real) a
matriz rol × módulo × acción. Fail-safe por defecto (colección sin
mapear → denegada). Detalle completo de categorías y excepciones en
`CLAUDE.md` → "Security Rules". Desplegado y verificado en `demo`
(encontró y expuso un bug real de UI preexistente: botones de baja
visibles para rol `user` en Operaciones/Clientes que las reglas
bloquean correctamente — ver deuda en `CLAUDE.md`).

**Pantalla de gestión de usuarios** (`raiz/ajustes/gestion-usuarios/`):
reemplaza a `ajustes-usuarios`/`usuarios-edicion` (eliminados
completos). Alta con generación de link de contraseña
(`generatePasswordResetLink`, comunicado manualmente, sin envío
automático de mail), edición de nombre/rol, cambio de email como acción
secundaria, eliminación con confirmación. Protecciones agregadas tras
pruebas: modal no cerrable sin haber copiado el link generado
(`backdrop: 'static'`, `keyboard: false`, botón Cerrar y botón × del
header deshabilitados hasta copiar) — perder el link sin copiarlo deja
a esa persona sin forma de generar contraseña. Cambiar el email de la
propia cuenta fuerza cierre de sesión inmediato (Firebase invalida el
refresh token automáticamente ante cambios de email; se adelanta el
cierre en vez de esperar a que el token falle solo).

**Cierre de autoregistro:** `register-user` (ex `sign-up`) y
`verify-email-address` eliminados junto con toda la maquinaria de
verificación de email asociada (innecesaria: el alta ahora la hace
`dev`/`admin`, que da fe del mail al crearlo con `emailVerified: true`
directo). `LimboComponent` se mantiene, cambia de propósito (de
"esperando verificación" a "sesión válida sin rol/acceso"; ya era el
mismo componente usado por `RoleGuard`). `resetearPassword` no se toca,
es independiente.

**Deuda nueva registrada** (detalle en `CLAUDE.md` → Deuda conocida):
control de permisos de UI disperso en `*appRole` por componente, sin
relación con la matriz real de Security Rules — candidato a
`PermisosService` centralizado, no abordado en este frente.

**Pendiente de este frente:**
- Réplica completa en `vantruck` (funciones → esperar propagación →
  reglas → código Angular + migración manual de documentos reales de
  producción), una vez validado el comportamiento en `demo`.

---

### Botones y Permisos — Julio 2026 (en progreso)

Frente de auditoría y rediseño del sistema de botones de acción
(`app-btn-*`) y del chequeo de rol disperso en `*appRole`/`esRol()`,
continuación del refactor de Roles y Seguridad.

**`BtnReimpresionComponent` eliminado** (`shared/botones/btn-reimpresion/`):
reemplazado por `app-btn-leer name="print"` en su único caller
(`finanzas/historial-movimientos.component.html`). No era código
muerto — el botón se renderizaba igual (sin `@if` sobre `nombre`) y su
`(click)="imprimirDetalle(m)"` era funcional — pero sus dos `@Input()`
(`nombre`, `disabled`) nunca se leían en el template: un componente con
Inputs muertos, no un componente sin uso.

**Bloque 1 — fundaciones de `PermisosService`/`*appPermiso` (sin conectar):**
infraestructura nueva agregada sin tocar ningún consumidor — el árbol
compila igual que antes, ningún `*appRole` existente fue reemplazado.
Detalle completo de la arquitectura de 4 capas acordada (dominio /
gating / presentación / consumidores) en `CLAUDE.md` → "Frente Botones
y Permisos".

- Interfaces de tabla renombradas (colisión de nombres detectada por la
  auditoría — dos `AccionTabla`/`ColumnaTabla` distintas e
  incompatibles convivían en el proyecto): `interfaces/tabla.ts` →
  `interfaces/tabla-generica.ts` (`ColumnaTablaGenerica`,
  `AccionTablaGenerica`), `interfaces/tablas.ts` →
  `interfaces/informes-tabla.ts` (`ColumnaInformesTabla<T>`,
  `AccionInformesTabla<T>`, `EventoInformesTabla<T>`,
  `OrdenInformesTabla`). Solo nombres, campos sin cambios. Imports
  actualizados en los 9 consumidores (`TablaGenericaComponent`,
  `TablaAccionesComponent`, `gestion-usuarios`,
  `choferes/clientes/proveedores-listado`, `InformesTablaComponent`,
  `facturacion-listado`, `facturacion-historico`).
- `interfaces/permiso.ts` (nuevo): `ModuloPermiso` (unión cerrada, 11
  módulos reales) y `AccionPermiso` (unión abierta a propósito).
- `PermisosService` (`servicios/permisos/`, nuevo): `matrizBase`
  traducida literal de `permitido()` en `firestore.rules`, granularidad
  por módulo (no por acción). `liquidaciones`/`facturacion`/`reportes`
  espejan `finanzas` 1:1 — sus colecciones reales comparten el mismo
  módulo `'finanzas'` en `moduloDe()`, sin distinción propia en las
  reglas hoy (confirmado con el desarrollador antes de asumir).
  `overrides` (por `'modulo.accion'`) queda vacío, listo para casos
  reales en frentes futuros. Hallazgo de la traducción: el rol
  `'manager'` no tiene ningún acceso real en `firestore.rules`
  (`permitido()` no lo menciona en ningún módulo), pese a que la UI lo
  habilita ampliamente vía `*appRole` — traducido literal (`false`).
  Resuelto como decisión explícita en el Bloque 2 (ver abajo), no deuda.
- `*appPermiso` (`shared/directives/permiso.directive.ts`, nuevo):
  calco de `RoleDirective`, sintaxis `'modulo'` o `'modulo.accion'`.
  Declarada en `SharedModule` junto a `RoleDirective`. Sin consumidores.

**Bloque 2 — los 4 `app-btn-*` consumen `PermisosService` (sin conectar
todavía):** ningún caller pasa `modulo`/`accion` todavía, comportamiento
visible idéntico a antes salvo la corrección de bug descrita abajo.

- **Bug de `disabled` inerte corregido** (independiente de permisos):
  20 de 40 ramas `@if` con `<button>` real entre los 4 componentes
  recibían `@Input() disabled` pero nunca lo bindeaban al `<button>`
  interno. Agregado `[disabled]=disabled` en 13 variantes de
  `BtnAgregarComponent` (Cerrar, Guardar, Descargar Legajo,
  GuardarClaro, GuardarCambios, GuardarCambiosClaro, guardarTarifa,
  Agregar, Confirmar, 'Agregar Contacto', AgregarContactoClaro,
  Facturar, Pagar) y 7 de `BtnLeerComponent` (DetalleColor, Detalle,
  Vehiculos, Imprimir, excel, pdf, print). `BtnEditarComponent`/
  `BtnEliminarComponent` ya estaban bien. La rama muerta `editarTarifa`
  de `BtnAgregarComponent` (0 invocaciones, valor real vive en
  `BtnEditarComponent`) quedó intacta a propósito, fuera de este
  arreglo. Caller real que este fix pone a funcionar por primera vez:
  `modal-contacto-proveedores.component.html` pasa
  `[disabled]="formContacto.invalid"` a `app-btn-agregar name="Agregar"`
  — antes el formulario inválido no bloqueaba el submit pese a la
  intención explícita del caller.
- **Inputs `modulo?: ModuloPermiso` / `accion?: AccionPermiso`**
  agregados a `BtnAgregarComponent`/`BtnEditarComponent`/
  `BtnEliminarComponent`/`BtnLeerComponent`, mismo patrón en los
  cuatro: inyectan `PermisosService`, getter `visible` (`!modulo ||
  permisosService.puede(modulo, accion)`) — sin `modulo`, siempre
  `true`, compatibilidad total con los ~90 sitios de uso existentes.
- Las 40 ramas `@if` de los 4 componentes envueltas con `&& visible`,
  sin excepción (incluidas variantes sin caller activo detectadas por
  la auditoría).
- **Decisión sobre `'manager'`:** rol teórico sin uso actual, sin
  ningún usuario real asignado. `PermisosService` lo deniega en los 11
  módulos a propósito. La migración de `*appRole`→`*appPermiso` en
  bloques futuros le va a quitar también el acceso visible en la UI
  (hoy incluido en varios `*appRole` de tarifas generales) — no se
  mantiene como botón visible sin respaldo real en las reglas. Detalle
  en `CLAUDE.md` → "Frente Botones y Permisos".

**Bloque 3 — `AccionGenericaComponent` (capa de Presentación, sin
conectar todavía):** componente nuevo (`shared/botones/accion-generica/`,
selector `app-accion-generica`) para botones crudos `<button>` repetidos
por la app que no encajan en el catálogo semántico cerrado de los 4
`app-btn-*` (ej. los de `tablero-asignaciones`) — no los reemplaza,
cubre un caso distinto.

- `label`/`variante`/`tamano`/`disabled` como inputs; `claseCompleta`
  arma `btn btn-${variante}` + `btn-${tamano}` si se pasa. `disabled`
  bindeado real al `<button>`, mismo criterio que los otros 4 (nunca
  `ngClass`). `<ng-content select="[icono]">` para ícono opcional.
- Mismo patrón de permisos que los otros 4: `modulo?`/`accion?`,
  `PermisosService` inyectado, getter `visible`.
- Sin `@Output()` — `(click)` se bindea directo en el host, igual que
  los otros 4 `app-btn-*` (burbujea del `<button>` interno).
- Declarado en `SharedModule`. Cero callers — se conecta en un bloque
  posterior.

**Bloque 4 — `TablaAccionesComponent` conectado a `PermisosService`, con
callers reales.** No es funcionalidad nueva: cierra en producción el
hallazgo de la auditoría "ningún `accionesTabla` de los 3 listados CRUD
vía `TablaAccionesComponent` aplica chequeo de rol a editar/eliminar"
(deuda ya registrada en `CLAUDE.md`).

- `TablaAccionesComponent`/`TablaGenericaComponent` reciben
  `@Input() modulo?: ModuloPermiso` y lo reenvían en cascada hasta los
  4 `app-btn-*`, con `accion` fija por bloque (`ver`/`editar`/
  `eliminar`/`vehiculos` — coinciden 1:1 con `AccionPermiso`, sin
  rename necesario). El `[disabled]="estaDeshabilitada(tipo)"` de
  editar/eliminar no se tocó, sigue siendo la regla de negocio por
  fila.
- 4 callers con `modulo` conectado: `clientes-listado="clientes"`,
  `choferes-listado="choferes"`, `proveedores-listado="proveedores"`,
  `gestion-usuarios="usuarios"`.
- **Efecto real al momento de este bloque** (`matrizBase` todavía
  colapsada por módulo, ver corrección abajo): `manager` pierde
  ver/editar/eliminar/vehiculos en los 3 listados CRUD (antes sin
  chequeo alguno); `gestion-usuarios` además oculta editar/eliminar
  para `user`/`demo` (antes solo corría la regla de jerarquía
  dev/admin, sin filtro de acceso al módulo). En ese momento, sin
  cambios para `user`/`demo` en los 3 listados CRUD — eso lo corrige el
  bloque siguiente. Sin cambios para `dev`/`admin`, antes ni después.
- No tocado: botón de alta crudo de cada listado (esquema `*appRole`
  viejo, migra después); `InformesTablaComponent`/
  `InformesAccionesCellComponent` (bloque aparte, necesita rename).

**Corrección (no es un bloque nuevo — corrige el Bloque 1):**
`matrizBase` de `PermisosService` rediseñada. El diseño original
colapsaba a un solo booleano por `[modulo][rol]`; pruebas manuales
post-Bloque 4 encontraron que `user`/`demo` heredaban `eliminar` en
clientes/choferes/proveedores por tener `leer` permitido en el
módulo — el mismo bug que este frente busca cerrar. Firma pública
`puede(modulo, accion?)` sin cambios; los Bloques 2-4 no requirieron
ningún ajuste.

- `matrizBase` pasa a `Record<ModuloReglas, Record<AccionCrud,
  Record<RolUsuario, boolean>>>` — transcripción literal, entrada por
  entrada, de `permitido()` en `firestore.rules` (11 módulos reales +
  `'usuarios'` como caso especial). `AccionCrud`
  (`'leer'|'crear'|'editar'|'eliminar'`) nuevo en
  `interfaces/permiso.ts`.
- `mapaModuloReglas` (`ModuloPermiso` → módulo real de las reglas) y
  `mapaAccionCrud` (`AccionPermiso` → `AccionCrud`) nuevos, privados en
  `PermisosService`.
- `usuarios` poblado directo (Opción A): `dev`/`admin` `true` en las 4
  acciones, resto `false` — no pasa por `permitido()`/`moduloDe()`
  (regla propia `/users/{uid}`). La jerarquía fina por fila
  (`editarDeshabilitado`/`eliminarDeshabilitado` en
  `gestion-usuarios.component.ts`) no se toca.
- Sin `accion`: default `'leer'` (gating de sección completa = "¿puede
  al menos leer?").
- El caso de deuda `operaciones.eliminar` para `user` (citado desde el
  Bloque 1) queda resuelto por la matriz sin necesitar `override` —
  pendiente solo de cablear `tablero-op` a `PermisosService`, no de
  lógica.

**Bloque 5 — Facturación: reglas de negocio ya escritas, cableadas por
primera vez.** No son reglas nuevas: `puede()`/`puedeAnular()`/
`puedeVincularFactura()` en `facturacion-listado` y `puede()` en
`facturacion-historico` (usando `informe-liq.rules.ts`) existían desde
la creación de ambos componentes pero nunca se llamaban desde ningún
template — el único gating real era `disbledDemo()` (3 columnas
enteras, solo rol `demo`, sin distinguir fila ni estado). Corrección de
un mecanismo roto desde su creación, no funcionalidad nueva.

- `InformesTablaComponent`: eliminado código muerto confirmado
  (`@Input() acciones` a nivel de componente, nunca poblado por ningún
  caller; `ejecutarAccion()`/`mostrarAccion()`/`accionDeshabilitada()`,
  nunca en el camino real de render; import de `EventoInformesTabla`
  sin uso; `disbledDemo()` y su `UsuarioSesionService` inyectado).
- `ColumnaInformesTabla<T>.acciones`: `string[]` → `AccionInformesTabla<T>[]`
  (interfaz ya existente, uso real por primera vez).
- `AccionInformesTabla<T>` gana `accionPermiso?: AccionPermiso` (campo
  nuevo, no interfaz nueva): `id` es la identidad de negocio (lo que
  lee `onAccion()`), `accionPermiso` la desambigua cuando no coincide
  con el `AccionPermiso` real para `PermisosService` — primer caso:
  `excel`/`pdf` (dos ids distintos, necesarios para que `onAccion()`
  siga eligiendo el formato correcto) comparten `accionPermiso:
  'reimprimir'`. Fallback `accion.accionPermiso ?? accion.id` para el
  resto (donde sí coinciden).
- Ids renombrados para alinear con `AccionInformeLiq`: `detalle`→`ver`
  (ambos componentes); `factura`→`vincularFactura` en
  `facturacion-listado`; `factura`→`verFactura` en
  `facturacion-historico` (acción de negocio distinta pese a compartir
  botón visual hoy). `onAccion()` actualizado en cascada.
- `columnas[].acciones` de ambos componentes pobladas con `disabled`
  real conectado a los métodos ya existentes (`puede`/`puedeAnular`/
  `puedeVincularFactura`), sin reescribirlos.
- `InformesAccionesCellComponent` reescrito: itera `acciones` en vez
  de `@if (acciones.includes(...))` fijo por string; mismo mapeo
  visual id→botón que antes; pasa `disabled` real +
  `modulo`/`accion` a cada `app-btn-*`.
- Cascada de `modulo="facturacion"` (mismo patrón que Bloque 4):
  ambos callers → `InformesTablaComponent` → `InformesAccionesCellComponent`
  → cada `app-btn-*`.
- ⚠️ Gap residual conocido, fuera de alcance (`app-btn-*` no se toca
  en este bloque): la rama `'electronica'` de `BtnAgregarComponent`
  (usada por vincularFactura/verFactura) no bindea `[disabled]` al
  `<button>` — no estaba en las 13 variantes corregidas en el Bloque 2.
  El click sigue bloqueado igual (`ejecutar()` no emite si
  `disabled` es `true`), pero el botón no se ve gris. Pendiente:
  sumarla a la lista de variantes corregidas. **Corregido, ver más
  abajo.**
- **Verificado:** informe `anulado` (`REGLAS_ESTADO_INFORME.anulado =
  ['ver']`) ahora deshabilita correctamente reimprimir/verFactura en
  `facturacion-historico` — antes quedaban clickeables sin importar el
  estado del informe.

**Corrección de alcance incompleto del Bloque 2:** `BtnAgregarComponent`,
rama `'electronica'`, quedó afuera de las 13 variantes corregidas por
error de conteo al enumerarlas — mismo bug de `disabled` inerte que las
otras 13, no un caso nuevo. Agregado `[disabled]=disabled` al
`<button>`. Efecto visible: el botón de vincularFactura/verFactura en
Facturación ahora se ve gris cuando el informe no permite la acción,
consistente con el bloqueo de click que ya funcionaba por el guard en
`ejecutar()` (Bloque 5).

**Bloque 6 (sub-bloque 1) — barrido de `*appRole`/`esRol()`/`ngClass`
sueltos: `tablero-op.component.html`.** Caso más enredado de la
auditoría: `[disabled]` nativo + `[ngClass]` + regla de negocio +
`esRol('demo')` repetido en los 3 botones de acción de la fila, más un
botón crudo de alta con su propio `esRol('demo')` inline.

- `AccionPermiso` gana `'cerrar'`; `mapaAccionCrud['cerrar'] =
  'editar'` (cerrar una operación actualiza `EstadoOp.ciclo`, no crea
  ni elimina).
- Los 4 botones de la fila (`DetalleColor`/`EditarColor`/
  `EliminarColor`/`FacturaColor`) reciben `modulo="operaciones"` +
  `accion` (`ver`/`editar`/`eliminar`/`cerrar`). `[ngClass]`/`[disabled]`
  con `esRol('demo')` mezclado quitados; `[disabled]` queda como única
  fuente, apuntando solo a la regla de negocio existente
  (`puedeEditar`/`puedeEliminar`/`puedeCerrar`).
- Botón crudo "Alta de Operación": `[disabled]="esRol('demo')"` →
  `*appPermiso="'operaciones.agregar'"`.
- `UsuarioSesionService` (inyección + import) eliminado de
  `tablero-op.component.ts` — sin otros usos confirmados antes de
  quitarla.
- ⚠️ **Efecto real para `demo`, más amplio que "verse igual pero
  bloqueado":** `demo` solo tiene `leer` en `operaciones` — `modulo`/
  `accion` oculta el botón entero si no hay permiso (no solo lo
  deshabilita), así que Editar/Eliminar/Cerrar dejan de verse para
  `demo` (antes se veían grises); solo queda visible Ver. Mismo efecto
  para `user` en Eliminar específicamente (el caso de deuda
  `operaciones.eliminar`/`user` ya cerrado en la corrección de
  `PermisosService`, ahora reflejado en la UI). `dev`/`admin` sin
  cambios.

**Corrección — bug estructural preexistente en los 5 `app-btn-*`/
`AccionGenericaComponent`:** encontrado en pruebas manuales del
sub-bloque anterior, no específico de Operaciones ni introducido por
este frente. Con rol `admin`, una operación `'Cerrada'` (`disabled`
correctamente presente en el `<button>` interno) igual ejecutaba
`eliminar()` al hacer clic en el margen del botón. Causa: `(click)` se
declara sobre el tag host en los ~95 call sites (estos componentes
nunca definieron `@Output() click`, Angular lo trata como listener DOM
nativo del host); `[disabled]` en el `<button>` interno bloquea clics
en su propia caja pero no en el `margin: 10px`, que es layout del host
— un clic ahí cae directo sobre el host y dispara la acción igual. El
Bloque 2 corrigió que `disabled` llegara al `<button>`, pero eso nunca
iba a alcanzar: el problema vive un nivel más arriba.

- `@HostBinding('style.pointer-events')` agregado a los 5 componentes
  (`'none'` si `disabled`, si no `null`) — `pointer-events` se hereda,
  así que el `<button>` interno también queda fuera del hit-testing
  cuando corresponde. Ningún clic en la caja del host llega al
  listener. Sin `@Output()` nuevo, sin tocar `(click)="..."` en ningún
  caller.
- ⚠️ Este bug pudo haber afectado cualquier sitio de la app con
  `disabled` ya cableado antes de este frente, no solo los migrados acá
  — sin forma práctica de auditar retroactivamente cada caso histórico.
  De acá en más queda blindado en la base para todos, migrados o no.

**Bloque 6 (sub-bloque 2) — `proforma.component`.** A diferencia de
`tablero-op`/Facturación, acá no existía ningún método `puedeXxx` de
regla de negocio — el único gating eran 9 `[ngClass]` de
`esRol('demo')` (3 tablas × `print`/`Eliminar`/`Factura`); `Detalle`
sin gating de ningún tipo. Solo se conecta permiso, no hay regla de
negocio que cablear porque no existe.

- `AccionPermiso` gana `'liquidar'` (crea un `InformeLiq` nuevo desde
  una proforma, distinto de `vincularFactura`/`anular`);
  `mapaAccionCrud['liquidar'] = 'crear'`.
- Las 3 tablas: `Detalle`→`accion="ver"` (nuevo), `print`→
  `accion="reimprimir"`, `Eliminar`→`accion="anular"`,
  `Factura`→`accion="liquidar"`, `modulo="liquidaciones"` en los 4.
  `ngClass` de `esRol('demo')` quitado en los 9 sitios que lo tenían.
  Sin `[disabled]` en ninguno (no hay regla de negocio). `usuarioSesion`
  se mantiene inyectada (uso real confirmado en `ngOnInit`).
- ⚠️ **Efecto real por rol, con matices:** `liquidaciones` espeja
  `finanzas`. `Detalle`: antes abierto para los 5 roles, ahora oculto
  para `manager`/`user`. `print`: antes bloqueado visual solo para
  `demo`, ahora oculto para `manager`/`user` y **habilitado para
  `demo`** (`reimprimir`→`leer`, que `demo` sí tiene — desbloqueo real,
  no solo restricción). `Eliminar`/`Factura`: antes **sin ningún
  gating** para `manager`/`user` (podían anular proformas y liquidar
  sin restricción alguna) — ahora visibles solo para `dev`/`admin`,
  cierra una exposición real no señalada como deuda hasta ahora.
  `dev`/`admin` sin cambios.

**Bloque 6 (sub-bloque 3) — `liquidaciones-op.component`** (reusado por
cliente/chofer/proveedor vía `llamadaOrigen`). Dos columnas usaban
`*appRole` sobre `<td>` completo (SVG crudo, no `app-btn-*`); el botón
"Liquidar" mezclaba `[ngClass]` con `||` de regla de UI + rol sobre un
`<button>` crudo. Reutiliza `'editar'`/`'eliminar'`/`'liquidar'` — sin
extender `AccionPermiso`.

- Botón "Liquidar": envuelto en `<ng-container
  *appPermiso="'liquidaciones.liquidar'">` (dos directivas
  estructurales no van en el mismo elemento). `[disabled]="!mostrarTabla[i]"`
  como única fuente; `esRol('demo')` quitado del `ngClass`.
- Columnas editar/eliminar de `informeOp`: `*appRole="['dev','admin','manager']"`
  → `*appPermiso="'liquidaciones.editar'"` / `'liquidaciones.eliminar'`
  — quitando `'manager'` (decisión ya tomada en el frente). Header
  combinado con `colspan="2"`: un solo `*appPermiso="'liquidaciones.editar'"`
  alcanza porque ambas columnas comparten rol hoy.
- Checkboxes de selección (armado local, no escriben en Firestore): sin
  gating, `ngClass` de `esRol('demo')` quitado sin reemplazo — mismo
  criterio que `Detalle` en proforma.
- `usuarioSesion` se mantiene (otro uso real confirmado).
- ⚠️ **Efecto real, en los 3 orígenes:** Editar/Eliminar — `manager`
  los pierde (estaba en el `*appRole`), `user`/`demo` sin cambio (nunca
  los vieron). Liquidar — `demo` pasa de gris a oculto (el caso
  señalado), pero **`manager`/`user` también lo pierden por completo**
  (antes sin ninguna restricción para ellos, no solo `demo` — efecto
  adicional no cubierto por el pedido original). Checkboxes — `demo`
  gana acceso (antes bloqueado, ahora libre). `dev`/`admin` sin
  cambios.

**Bloque 6 (sub-bloque 4, ÚLTIMO) — botón de alta de los 4 listados
CRUD, `vendedores-listado`, `sidebar`, `nueva-facturacion/modal-detalle`.**
Cierra el barrido de `*appRole`/`esRol()`/`ngClass` sueltos.

- Botón de alta de los 4 listados: `ngClass` de `esRol('demo')`
  quitado, `modulo`/`accion="agregar"` agregado. `'Descargar X'`/
  `'X Visibles'` sin tocar (decisión ya tomada, incluye el `ngClass`
  de `demo` en `'Visibles'`).
- `vendedores-listado` (cards, no `TablaGenericaComponent`):
  Editar/Eliminar conectados a `modulo="vendedores"`.
- `sidebar`: 4 `@if (esRol(...))` → `*appPermiso` sobre el `<li>`
  completo. Configuración/Facturación/Reportes coinciden 1:1 con el
  comportamiento anterior (verificado contra la matriz). **Finanzas
  cambia a propósito:** antes solo `dev`, ahora fiel a
  `matrizBase.finanzas.leer` — `admin` y `demo` ganan el link. Resto
  del sidebar sin gating (protegido por `RoleGuard` de ruta).
- `nueva-facturacion/modal-detalle`: único `*appRole` del archivo →
  `*appPermiso="'facturacion.eliminar'"`, quitando `'manager'`.

**Bloque 6 CERRADO.** Verificado por grep: el único `*appRole` restante
en toda la app son los 6 sitios de Tarifas (cliente/choferes/proveedores
× gral/especial) — frente aparte, pendiente. (`facturacion/modal-detalle`
legacy comentado y `acciones-cell-renderer` sin caller también usan
`*appRole` pero por código muerto/orfandad, no por ser Tarifas.)

### Bloque 7 (ÚLTIMO) — `tablero-asignaciones`, primer uso real de
`overrides` en `PermisosService`

8 botones crudos sin gating hasta ahora (4 modales de gestión + Alta de
Op/Guardar/Descargar/Limpiar, esta última con el TODO comentado ya
señalado como deuda). Requisito de negocio: `user` (único empleado
activo en producción) conserva los 8 sin excepción; `demo` no ve
ninguno.

- `AccionPermiso` gana `'descargarTablero'`/`'limpiarTablero'`;
  `mapaAccionCrud`: `descargarTablero→'leer'`, `limpiarTablero→'eliminar'`.
- Primeros dos `overrides` reales (vacío desde el Bloque 1):
  `'operaciones.descargarTablero': { demo: false }` (bloquea la
  descarga del tablero para `demo` sin afectar `'reimprimir'` en
  Facturación) y `'operaciones.limpiarTablero': { user: true }`
  (`user` conserva la acción pese a que `'eliminar'` general le daría
  `false`).
- 4 botones de gestión (izquierda) → `*appPermiso="'operaciones.editar'"`
  en los 4. 4 de acción (derecha): Alta de Op→`'operaciones.agregar'`,
  Guardar→`'operaciones.editar'`, Descargar→`'operaciones.descargarTablero'`,
  Limpiar→`'operaciones.limpiarTablero'`. `[disabled]` propio de cada
  botón (UI/negocio) intacto. TODO de `esRol('demo')` eliminado.
- **Verificado contra la matriz, exacto:** `user` ve y usa los 8;
  `demo` no ve ninguno; `dev`/`admin` sin cambios.

## FRENTE BOTONES Y PERMISOS — CERRADO

4 capas operativas de punta a punta: `PermisosService` (matriz real +
overrides reales) → `*appPermiso`/`modulo`+`accion` en los 4 `app-btn-*`
→ catálogo semántico + `AccionGenericaComponent` (con el bug
estructural de `pointer-events` corregido en los 5) → wrappers de tabla
+ ~15 componentes migrados directamente. Único `*appRole` restante en
toda la app: los 6 sitios de Tarifas, frente aparte no iniciado. Detalle
completo de los 7 bloques y las 3 correcciones intercaladas en
`CLAUDE.md` → "Frente Botones y Permisos".

### Fix post-cierre — `firestore.rules`: `asignaciones` desacoplado de `operaciones`

Bug real reportado en producción: `user` recibía "Missing or
insufficient permissions" al usar "Limpiar" (caso A, borrar un
borrador) en `tablero-asignaciones`. El gating del cliente (Bloque 7)
ya estaba correcto — el servidor no lo reflejaba: `moduloDe()` mapeaba
`asignaciones` al mismo módulo que `operaciones`, heredando su
`eliminar=false` para `user`. Son colecciones con perfil de riesgo
distinto (un tablero borrador es descartable; una `Operacion` real no)
y debían desacoplarse.

- `firestore.rules`: `asignaciones` con categoría propia en
  `moduloDe()`; nueva rama en `permitido()` —
  `dev`/`admin`/`user` con las 4 acciones sin distinción, `demo`/`manager`
  denegados por completo (fail-safe).
- `PermisosService`: `matrizBase.asignaciones` agregada (mismos
  valores) por fidelidad de transcripción con `firestore.rules`, aunque
  ningún `ModuloPermiso` de Angular la consume todavía — evita dejar
  una categoría real de las reglas sin representar en el servicio,
  causa raíz de esta clase de bug. Sin más cambios en Angular: el
  gating de `tablero-asignaciones` (Bloque 7) ya era correcto.
- Verificado contra el emulador (`functions/test-asignaciones-rules.mjs`,
  mismo patrón que `test-emulator.mjs`) antes de deploy: `user`
  leer/crear/eliminar en `asignaciones` — OK; `demo` sin ningún acceso
  — OK; `admin` sin cambios — OK. 6/6 PASS.
- Deploy de `firestore.rules` a `demo` (`demoapplog`) únicamente —
  alias confirmado contra `.firebaserc` antes de ejecutar. **NO
  desplegado a Vantruck/producción** — la réplica queda diferida hasta
  cerrar la restructuración completa del proyecto, según el proceso ya
  establecido. Smoke test real en demo con un usuario `user` real
  queda pendiente de confirmación manual (sin credenciales ni browser
  automation disponibles en este entorno para hacerlo de punta a
  punta).

### Limpieza — proyecto Firebase remanente `lplog-31164` (sin relación con el frente de Botones y Permisos)

Discrepancia detectada durante ese frente entre `CLAUDE.md` (tabla
"Entornos de build": `vantruck` → `lplog-31164`) y la config real
(`environment.ts` usa `pf-logistics` como producción). Confirmado por
el desarrollador: `lplog-31164` es remanente de pruebas viejas con un
tercer proyecto Firebase, sin uso actual. Los dos proyectos reales son
`demo` (`demoapplog`) y `vantruck`/producción (`pf-logistics`).

Auditoría de solo lectura previa (grep de `lplog-31164` en todo el
repo, 6 ocurrencias en 3 archivos) antes de tocar nada, confirmando
puntualmente: `.firebaserc` sin ningún alias apuntando a
`lplog-31164` (los reales: `demo`→`demoapplog`, `default`→`demoapplog`,
`vantruck`→`pf-logistics`); `deploy:demo`/`deploy:vantruck` en
`package.json` usan `firebase use <alias> && firebase deploy`, no
`ng deploy` — confirmado que ningún script invoca el builder
`@angular/fire:deploy` de `angular.json` antes de tocarlo; dos bloques
comentados distintos en `environment.ts` (uno con `lplog-31164` mal
etiquetado "PARA PRODUCCION", otro separado con `pf-logistics` que es
el interruptor manual intencional de debug local, sin tocar).

- `src/environments/environment.ts`: bloque comentado de `lplog-31164`
  eliminado. Bloque de `pf-logistics` (debug local) intacto.
- `angular.json`: bloque `"deploy"` (builder `@angular/fire:deploy`,
  apuntaba a `lplog-31164`) eliminado — sin invocador confirmado.
- `.firebaserc`: sin cambios, no tenía ninguna referencia a
  `lplog-31164`.
- `build:demo`/`build:vantruck` verificados sin errores tras la
  limpieza.
- `CLAUDE.md`: tabla "Entornos de build" corregida — `vantruck` →
  `pf-logistics` (no `lplog-31164`); aclarado que `development` apunta
  a `demo` por defecto, y que el bloque de `pf-logistics` en
  `environment.ts` es un interruptor manual existente para debug
  local, no un tercer entorno.

### Mini-frente — Multiplicidad de tarifas por entidad (`RefTarifaHabilitada`) — Agosto 2026

Frente derivado del refactor grande de Tarifas (diseñado en chat aparte, aún no
iniciado). Resuelve la pieza específica de cómo Cliente/Chofer/Proveedor administran
múltiples tarifas habilitadas a la vez, reemplazando el viejo `tarifaTipo: TarifaTipo`
(4 booleanos, selección única). El resto del frente de Tarifas (interfaces
`Tarifa`/`TarifaEspecial`/`TarifaEventual`, el cálculo, el módulo de administración de
tarifas en sí) sigue sin iniciar — ver `CLAUDE.md` → "Sistema de tarifas".

**Modelo nuevo:**

```typescript
export type RefTarifaHabilitada =
  | { nivel: 'general' }
  | { nivel: 'especial'; idTarifa: string }       // '' = habilitado, tarifa aún no creada
  | { nivel: 'personalizada'; idTarifa: string }  // '' = habilitado, tarifa aún no creada
  | { nivel: 'eventual' };
```

`Cliente`/`Proveedor`: `tarifasHabilitadas: RefTarifaHabilitada[]`. `Chofer`:
`tarifasHabilitadas: RefTarifaHabilitada[] | null` — `null` para
`contratacion.tipo === 'proveedor'` (hereda la tarifa del proveedor, nunca se copia al
chofer — ver más abajo).

**Reglas de negocio** (validadas en los 3 factories, `interfaces/tarifa-habilitada.ts` →
`validarTarifasHabilitadas`): `'eventual'` solo es válida como única entrada de la
lista; debe haber al menos una tarifa habilitada (lista vacía inválida).

**Chofer de proveedor — resolución centralizada, no duplicada:**
`ProveedorService.resolverTarifasHabilitadasChofer(chofer)` es la única fuente de
verdad — directo lee `chofer.tarifasHabilitadas`, proveedor resuelve por ID contra el
proveedor vivo (`getProveedorPorId`). Reemplaza el patrón viejo donde `ChoferFormData`
copiaba `tarifaTipo` también para choferes de proveedor (dato duplicado, ya señalado
como deuda en un comentario preexistente de `ProveedorService.getTarifaTipo` antes de
este frente). Consumido por `OperacionFactoryService.crearOperacionBase`,
`operaciones-editor` (badge de chofer), `choferes-listado`, `objeto-papelera`.

**Shim de compatibilidad, vigente:** `tarifaTipoDesdeHabilitadas(lista):  TarifaTipo`
(en `interfaces/tarifa-habilitada.ts`) reconstruye los 4 booleanos legacy para
consumidores que todavía no resuelven multiplicidad real:
`OperacionFactoryService` (`crearOperacionBase`, `resolverJerarquiaTarifa`,
`recalcularTarifaTipo`, `aplicarTarifaTipo`, `aplicarTarifaEventual`),
`operaciones-editor` (badges), `ProveedorService.getTarifaTipo`. Marcados
`// TODO: refactor Tarifas — operaciones-editor con multiplicidad` — la resolución real
de "qué pasa cuando cliente Y chofer tienen múltiples tarifas a la vez" es problema
propio, explícitamente fuera de alcance de este mini-frente, a encarar en el frente
grande de Tarifas.

**El puente inverso `habilitadasDesdeTarifaTipo` (temporal) ya NO existe** — se usó
solo mientras los formularios producían selección única, y se eliminó al conectar los
3 componentes de alta al modelo real de lista (ver "Componentes" más abajo).

**Servicios — reordenamiento Component→Service→Factory (aprovechado de paso):**
`ClienteService`/`ChoferService`/`ProveedorService` ganan `altaXxx`/`editarXxx`, que
invocan al factory internamente y persisten — los 3 componentes de alta dejan de
inyectar `XxxFactoryService` directo. Efecto colateral no buscado pero bienvenido:
antes del reordenamiento, un `throw` del factory (p. ej. `validarTarifasHabilitadas`)
quedaba como promise rejection no manejada, porque el `.catch()` del componente colgaba
solo de la promesa de `guardarXxx`, no de la construcción vía factory. Con la llamada
al factory dentro de la función `async` del servicio, el `throw` se propaga
correctamente al `.catch()` del componente.

**Componentes — switches multi-select:** `formTipoTarifa` pasa de comportarse como
radio (`onTarifaTipoChange`, un solo `true` a la vez) a switches independientes.
`'eventual'` es excluyente: tildarlo destilda y deshabilita los otros 3; tildar
cualquier otro deshabilita `'eventual'` mientras haya al menos uno activo
(`onEventualChange`/`onOtraTarifaChange`). Alta: arranca sin nada tildado (antes
`general: true` por defecto) — coherente con que general ya no es implícito en el
modelo de datos. Guard nuevo en `onSubmit()`: bloquea si los 4 switches están
apagados. **Preservación de `idTarifa` al editar:** cada componente guarda
`tarifasHabilitadas` original al cargar el form (`armarForm()`); si el usuario no
destilda especial/personalizada ya habilitada, se reusa su `idTarifa` real en vez de
resetear a `''` en cada guardado — sin esto, cada edición de una entidad con tarifa
especial/personalizada ya creada hubiera roto la referencia real a esa tarifa
(pérdida de datos silenciosa).

**Migración de datos (demo):** nuevo método `migrarTarifasHabilitadas()` en los 3
`XxxMigrationService`, sobre documentos ya migrados una vez (no requiere backup nuevo,
mismo criterio que los métodos `corregirIdXxx` ya existentes — transforma el campo
puntual y sobreescribe el documento completo, `idTarifa`/`tarifaAsignada` intactos).
Helper de conversión recreado en `servicios/migracion/tarifa-habilitada-migracion.util.ts`
(`habilitadasDesdeTarifaTipoMigracion`, uso exclusivo de scripts de migración —
trabajan sobre `any`, no sobre tipos de dominio). Choferes de proveedor migrados
directo a `tarifasHabilitadas: null`, ignorando el `tarifaTipo` legacy que tenían
(dato duplicado desde siempre, nunca fuente de verdad real). **Pendiente: réplica en
Vantruck/producción**, diferida al proceso ya establecido (toda la reestructuración se
corre en demo primero).

**Ajustes post-prueba manual:**
- Los 3 listados (`clientes`/`choferes`/`proveedores-listado`) mostraban solo la
  PRIMERA tarifa habilitada en la columna "Tarifa" (`tarifaTipoDesdeHabilitadas` +
  ternaria en cascada, correcto con selección única, incorrecto con multiplicidad).
  Corregido a listar todas, separadas por coma. `TablaGenericaComponent` ganó `[title]`
  en la celda genérica (afecta a todos los listados, no solo Tarifa) aprovechando el
  truncado por columna que ya existía (`text-overflow: ellipsis` + `max-width` por
  `col.width`).
- **Código muerto eliminado en `ProveedoresAltaComponent`:** gestión de vehículos
  completa (`vehiculos`, `openModalVehiculo`/`editarVehiculo`/`eliminarVehiculo`/
  `cargarVehiculosProveedor`, y `ngOnDestroy`/`Subject`/`takeUntil` que solo existían
  para esa suscripción) — nunca tuvo sección correspondiente en el `.html`, nunca se
  renderizaba, y `addItem()` nunca la persistía (`guardarProveedor` sin vehículos, no
  `guardarProveedorConVehiculos`). Confirmado con evidencia real que los vehículos de
  proveedor se administran en un modal propio de `proveedores-listado.component.ts`
  (acción `'vehiculos'` de `TablaAccionesComponent` → `mostrarVehiculos()` →
  `guardarVehiculos()` → `ProveedorService.guardarProveedorConVehiculos`, su único
  caller real, confirmado por grep) — no era un gap a corregir, era código que nunca
  debió sobrevivir al copy-paste original entre `ChoferesAltaComponent` (que sí
  gestiona vehículos, porque un chofer directo los necesita) y `ProveedoresAltaComponent`.

**Deuda registrada (no resuelta en este frente, a propósito):**
- `idTarifa: string`/`tarifaAsignada: boolean` en las 3 entidades: NO se tocaron.
  Cumplían exactamente el rol que hoy vive en cada entrada `{ idTarifa }` de
  `tarifasHabilitadas`, pero `RefTarifaHabilitada` no tiene `idTarifa` en los niveles
  `general`/`eventual`, así que no alcanza para sustituirlos limpio todavía. Quedan con
  `// TODO: refactor Tarifas — reemplazar por RefTarifaHabilitada` en las 3 interfaces.
  Auditoría confirmó consumidores externos activos en el módulo de Tarifas actual
  (`Xxx-tarifa-gral.component.ts` × 3, `TarifasService.guardarTarifaPersonalizada`) —
  ese módulo entero desaparece con el frente grande de Tarifas, momento natural para
  resolver esta deuda también.
- **Bug preexistente, no relacionado, detectado en la auditoría:**
  `proveedores-tarifa-gral.component.ts` (líneas ~560, ~591) escribe `idTarifa` de un
  `Chofer` en la colección `"proveedores"` en vez de `"choferes"`. No corregido — el
  archivo entero se elimina con el frente grande de Tarifas.
- **Bug preexistente, no relacionado, detectado en la auditoría:**
  `modal-resumen-op.component.html` lee `op.cliente.tarifaTipo`/`op.chofer.tarifaTipo`
  sobre `RefCliente`/`RefChofer`, que no tienen ese campo desde la Fase D (snapshots).
  Probablemente lee `undefined` en runtime hoy. No corregido, fuera de alcance — queda
  para revisión de ese componente en particular.
- Módulo de Tarifas actual (`Xxx-tarifa-gral`/`Xxx-tarifa-especial`/
  `cliente-tarifa-personalizada`, `TarifasService`): las líneas que leían/escribían
  `entidad.tarifaTipo` fueron comentadas al mínimo (`// TODO: eliminar en frente
  Tarifas — módulo completo a reescribir`) para mantener el árbol compilando. Ningún
  tratamiento fino — el módulo entero desaparece con el frente grande.

---

## MÓDULO LEGAJOS — RECONSTRUCCIÓN COMPLETA — CERRADO (Agosto 2026)

Reescritura completa del módulo (no migración incremental) — decisión inicial del
frente, confirmada explícitamente: `interfaces/legajo.ts` se reescribió desde cero
sabiendo que iba a romper la compilación de los 3 componentes existentes y de
`VisibilidadListadosComponent` (en su rama `case 'legajos'`), excepción deliberada al
principio de "cada bloque compila" que rige el resto del proyecto. 11 bloques en total
(agrupados acá):

**Modelo e infraestructura (Bloques 1-6):** `interfaces/legajo.ts` reescrita
(`EstadoDocumentacion` como union type reemplaza los 4 booleanos de `Estado`;
`CategoriaDocumentacion` como catálogo editable, no unión cerrada; `Documentacion` con
`idCategoria` real + `titulo` snapshot; `Legajo` sin `estadoGral` persistido —
`estadoGeneralDeLegajo()` lo deriva en exhibición). `StorageArchivosService` nuevo
(`servicios/storage-archivos/`, genérico, reutilizable fuera de Legajos — primer uso
real de Firebase Storage en el proyecto). `CategoriaDocumentacionService`/
`LegajoService`/`LegajoFactoryService` nuevos, patrón estándar BehaviorSubject +
`init()` + getters síncronos. Pipes `iconoArchivo`/`acortarNombreArchivo`
(`shared/pipes/`) reemplazan los métodos de renderizado de SVG/nombre-corto duplicados
idénticos en los 2 componentes viejos.

**Empalme de callers (Bloque 4) — 2 bugs reales corregidos de paso, no solo
refactor:**
- `ChoferService.guardarChoferConVehiculos` (alta): la llamada al `LegajosService`
  viejo no esperaba la promesa (`this.legajosService.crearLegajo(idChofer);` sin
  `await`) — escondía en silencio cualquier error de permisos. El nuevo
  `LegajoService.crearLegajoParaChofer` sí se espera.
- `ProveedorService.eliminarProveedorConVehiculos` (baja en cascada): tenía una
  doble lectura de legajos (una lectura cruda para armar el objeto de papelera, otra
  llamada aparte para eliminar) — unificado en una sola pasada que lee y elimina en el
  mismo lugar.
- `LegajosService` viejo eliminado por completo (Bloque 4.5) tras confirmar por grep
  cero callers reales (solo quedaba su propio `.spec.ts` boilerplate).

**Componentes reescritos (Bloques 7-10):** `tablero-legajos` (columnas dinámicas por
categoría en vez de 13 títulos hardcodeados; `GestionCategoriasDocumentacionComponent`
nuevo, modal accesible solo desde acá) → `cargar-documentos` (fix del bug de fecha:
`event.target.value` del `<input type="date">` directo, sin pasar nunca por
`toLocaleString()`; archivos retenidos como `File[]` crudos hasta el guardado, sin
lectura a base64 en ningún punto del flujo de selección; secuencia Storage→Firestore
todo-o-nada) → `consulta-legajos` (UI de historial de versiones anteriores por
documento, nueva — `LegajoService.getHistorialDocumento`; bug de duplicado de
`SafeUrlPipe` resuelto: existían dos clases idénticas con el mismo `name: 'safeUrl'`,
una en `SharedModule` sin `exports` — nunca había estado realmente disponible fuera de
`SharedModule` — y otra copiada local en `consulta-legajos.component.ts`; quedó una
sola, exportada correctamente).

**`firestore.rules` — 2 fixes durante el frente** (detalle completo en `CLAUDE.md` →
"Módulo Legajos"): `crear` agregado para `user` en el módulo `legajos` (la cascada de
alta de chofer necesita `crear` en `entidades` Y `legajos` a la vez); `moduloDe()`
sin mapear `categoriasDocumentacion`/`documentacionHistorial` (colecciones nuevas del
frente) — bloqueaba incluso a `dev`/`admin` por el fail-safe de colección-sin-mapeo,
encontrado en pruebas manuales reales, no en el diseño.

**Activación de Firebase Storage en demo — primera vez que el proyecto usa este
producto.** El bucket de `demoapplog` no existía (ni `.appspot.com` ni
`.firebasestorage.app`) pese a que el SDK config ya reportaba un nombre válido —
activado manualmente vía Firebase Console (región `SOUTHAMERICA-EAST1`). Tres piezas
verificadas por separado antes de que una subida funcionara: bucket con nombre correcto
en `environment.ts`, CORS configurado a nivel de bucket (vía cliente Node de Cloud
Storage, sin `gsutil`/`gcloud` disponibles en el entorno), y `storage.rules` (existía
desde el Bloque 2, nunca desplegado) desplegado realmente a demo. Verificado end-to-end
contra el browser real con una subida real exitosa, no solo contra el emulador.

**Migración de datos:** `LegajoMigrationService` corrido una vez contra demo — 59/59
legajos migrados desde el modelo legacy, cero casos de revisión manual. Esa migración
heredó una mezcla de `idChofer` legacy/nuevo (deuda de una migración de IDs anterior,
sin relación con este frente). Como los datos de demo son ficticios, se optó por un
reset manual posterior (script ad-hoc fuera de `LegajoMigrationService`, que sigue
representando la lógica real para Vantruck): `legajos` vaciada y recreada con un legajo
vacío por chofer real. **Estado actual de demo: cada chofer tiene un legajo vacío**,
listo para pruebas reales, sin documentación precargada.

**3 ajustes de UI post-pruebas manuales** (encontrados después del cierre técnico de
los 10 bloques, corregidos en un bloque de pulido aparte): select de chofer en
`cargar-documentos` sin binding real, no se limpiaba visualmente tras guardar; columnas
de categoría en `tablero-legajos` con ancho variable según el largo del nombre del
header en vez de uniforme (requirió `table-layout: fixed` + `width: max-content` en la
tabla — `width`/`max-width` fijos por sí solos no alcanzaban contra el `width: 100%`
que fuerza `.table` de Bootstrap); dropdown de proveedores tapado por
`thead.sticky-top` (z-index scopeado al dropdown puntual, sin tocar la clase global de
Bootstrap).

Detalle técnico completo (los 11 bloques, uno por uno) en `CLAUDE.md` → "Módulo
Legajos — reconstrucción completa (Agosto 2026)".

**Deuda registrada:** confirmar antes de migrar a Vantruck que el bucket de Storage de
`pf-logistics` existe de verdad (no solo por el nombre en config), tiene CORS para los
dominios reales, y `storage.rules` desplegado ahí — mismo gap que se encontró recién en
demo. Ver `CLAUDE.md` → "Deuda conocida".

---

## Verificación periódica de vencimientos — Cloud Function programada (Agosto 2026)

Cierra el backend del hueco documentado al cerrar el módulo Legajos: `estado` de cada
`Documentacion` se calculaba una sola vez, al cargar/reemplazar el documento, y nunca
avanzaba solo por el paso del tiempo. La pantalla "Próximos vencimientos" en el
cliente queda para un frente aparte, no construida acá (decisión explícita de alcance).

**`functions/src/verificarVencimientosDocumentacion.ts` (nuevo)** — primera función
PROGRAMADA del proyecto (Cloud Scheduler vía `onSchedule`, 2nd gen; las 5 funciones
previas son triggers `onWrite`/`onCall`). Corre diario, 03:00
`America/Argentina/Buenos_Aires`. Recalcula `calcularEstadoDocumentacion()` sobre
todos los `Documentacion[]` de todos los `legajos` y reescribe (batch) solo los
legajos cuyo estado cambió. Genera además la colección nueva `vencimientos`
(`idLegajo`, `idChofer`, `idCategoria`, `titulo`, `fechaVto`, `estado`) —
reconstrucción TOTAL en cada corrida (borra todo, recrea con los `'vencido'`/
`'porVencer'` vigentes), no diff incremental: más simple a esta escala (59 legajos en
demo) y evita alertas huérfanas de documentos que pasaron a `'enFecha'` o se
eliminaron. Sin nombre/apellido del chofer snapshoteado en `vencimientos` — a
diferencia del patrón de snapshot histórico de Operaciones, acá no aplica: es una
colección derivada que se reconstruye entera todos los días, no un registro histórico;
el nombre se resuelve en el cliente contra `ChoferService`.

**`calcularEstadoDocumentacion()` DUPLICADA manualmente**, no importada — Cloud
Functions es un proyecto TypeScript separado (build/deploy propio vía
`functions/tsconfig.json`) que no puede importar de `src/app/`. Comentario del
original en `interfaces/legajo.ts` corregido: ya no dice "candidata a reutilizarse
literal", dice dónde está la copia y que hay que mantener ambas sincronizadas.

**Región `southamerica-east1` para todo el codebase de funciones.** Las 5 funciones
anteriores corrían en la región default (`us-central1`, nunca declarada). Se alineó
todo vía `setGlobalOptions({ region: 'southamerica-east1' })` — deployado solo contra
`demoapplog`; implica delete + recreate de las 5 funciones ya existentes ahí (esperado
en un cambio de región de una función 2nd gen, sin ventana de riesgo real por ser
`demo`). **Deuda nueva:** alinear también `pf-logistics`/Vantruck cuando se aborde ese
frente — ahí el mismo delete + recreate es un corte real en producción, coordinar el
momento. Ver `CLAUDE.md` → "Deuda conocida".

**`firestore.rules`:** `vencimientos` en `moduloDe()` con módulo propio (no reusa
`'legajos'`), `permitido()` con solo `'leer'` para los 4 roles — sin
`crear`/`editar`/`eliminar` desde el cliente para ninguno, ni siquiera `dev`; lo único
que escribe ahí es la Cloud Function vía Admin SDK.

**Verificado contra el emulador:** `functions/test-vencimientos-scheduler.mjs` (nuevo)
siembra legajos con `estado` desactualizado a propósito, dispara la función manualmente
vía el endpoint HTTP que el emulador de Functions expone para scheduled functions, y
corre dos veces seguidas para confirmar reescritura selectiva de `legajos` (solo lo que
cambió) y reconstrucción total de `vencimientos` en ambas corridas — 8/8 aserciones.
`functions/test-vencimientos-rules.mjs` (nuevo) confirma lectura para los 4 roles y
escritura denegada para los 4 desde el cliente — 8/8 aserciones. Detalle completo en
`CLAUDE.md` → "Módulo Legajos" → "Verificación periódica de vencimientos" y →
"Cloud Functions".

---

## Pantalla "Próximos Vencimientos" — frente cliente (Agosto 2026)

Cierra el frente de vencimientos: consume la colección `vencimientos` (backend ya
deployado en `demo`, ver entrada anterior). Nueva 4ta pestaña en `ControlComponent` de
Legajos (`legajos/vencimientos`), al lado de Tablero/Cargar Documentos/Consultar.

**`raiz/legajos/vencimientos/` (nuevo).** Listener LOCAL al componente (abre en
`ngOnInit` vía `DbFirestoreService.getAllStateChanges`, cierra en `ngOnDestroy`) — no un
service con `BehaviorSubject`/`init()` global, porque `vencimientos` no la consume nadie
más que esta pantalla. Listado plano con `TablaGenericaComponent` (Chofer, Categoría,
Fecha de Vencimiento, Estado), ordenado vencidos primero y luego por vencer, fecha
ascendente dentro de cada grupo. Acción "ver" abre `CarruselComponent` con las imágenes
del documento, resuelto contra `LegajoService.getLegajoPorChofer()` ya en memoria (sin
query nueva) — deshabilitada si el legajo o el documento puntual ya no existen (baja de
chofer, documento reemplazado desde que se generó la alerta). Chofer no resuelto: `—`,
mismo fallback que `TableroLegajosComponent.getChofer()`.

**`interfaces/legajo.ts`:** interfaz `Vencimiento` agregada (documento de la colección
derivada, solo lectura desde el cliente).

**Dos hallazgos reales corregidos de paso, no solo el feature nuevo:**
- `TablaAccionesComponent` nunca pasaba `[disabled]` a `app-btn-leer` en la rama
  `'ver'` (sí lo hacía para `'editar'`/`'eliminar'`) — el guard en `ejecutar()` ya
  bloqueaba el click igual, pero el botón nunca se veía deshabilitado visualmente.
  Ningún consumidor existente de `'ver'` lo necesitaba hasta ahora; esta pantalla es el
  primer caso real. Corregido con una línea (`[disabled]="estaDeshabilitada('ver')"`),
  mismo patrón que las otras dos acciones — no afecta a los ~90 usos existentes de
  `'ver'` (ninguno pasa `disabled`).
- `TablaGenericaComponent` no tenía ningún mecanismo para colorear una celda
  condicionalmente (el `<td>` solo interpolaba texto plano) — necesario para el badge
  rojo/amarillo de la columna Estado. Extendido de forma aditiva:
  `ColumnaTablaGenerica.claseCelda?: (fila) => string` + `[ngClass]` en el `<td>` del
  template compartido. Retrocompatible (ningún consumidor existente lo usa, así que
  ninguno cambia); confirmado con el desarrollador antes de tocar el componente
  compartido, no asumido. Las clases `.rojo`/`.amarillo` viven en
  `tabla-generica.component.scss` (tienen que estar ahí, no en
  `vencimientos.component.scss` — encapsulación de estilos de Angular, el CSS del padre
  no le llega al `<td>` que renderiza el hijo).

Detalle completo (las 5 decisiones de diseño, uno por uno) en `CLAUDE.md` → "Módulo
Legajos" → "Pantalla 'Próximos Vencimientos' (frente cliente)".

**Verificación:** build (`npm run build:demo`) y compilación AOT limpios, sin
warnings/errores nuevos. Sin verificación manual en navegador contra `demo` real en
esta sesión — sin credenciales de sesión disponibles, queda para el desarrollador
confirmar contra su propia sesión: orden correcto (vencidos primero), fallback `—` en
fecha/chofer no resueltos, badge de color por estado, botón "ver" deshabilitado cuando
corresponde y abriendo el carrusel con la imagen correcta cuando sí resuelve.

---

## Ajustes sobre Vencimientos — umbral + badge (Agosto 2026)

Dos cambios chicos, independientes, sobre el frente ya cerrado de Vencimientos.

**Umbral de `'porVencer'`: 30 → 45 días.** Decisión de negocio, no técnica — 30 días
quedaba corto para cubrir turno + trámite + emisión + carga del documento nuevo.
Aplicado en las dos copias de `calcularEstadoDocumentacion()`
(`interfaces/legajo.ts` y `functions/src/verificarVencimientosDocumentacion.ts`),
docstring actualizado. **Deployado a `demo`** (`firebase deploy --only
functions:verificarVencimientosDocumentacion --project demo`) — update in-place, sin
delete+recreate (no hubo cambio de región esta vez). Se aplica a partir de la próxima
corrida (schedule diario); sin migración de datos, la corrida siguiente recalcula todo
con el umbral nuevo.

**Badge de Estado: de celda pintada a `<span class="badge">` de ancho fijo.** La
primera versión (ver entrada anterior) pintaba el `<td>` completo con clases propias
`.rojo`/`.amarillo` — visualmente pesado y de ancho variable según el texto ("Vencido"
vs. "Por vencer"). Reemplazado por un badge Bootstrap (`text-bg-danger`/
`text-bg-warning`, Bootstrap 5.3+) dentro de la celda, con una clase propia
`.badge-ancho-fijo` (`min-width: 90px`) para que no cambie de tamaño entre estados.
`ColumnaTablaGenerica.claseCelda` (mismo campo del frente anterior) ahora devuelve
clases Bootstrap directas en vez de clases CSS propias del proyecto — su comentario en
`interfaces/tabla-generica.ts` actualizado para reflejarlo. Único consumidor real
verificado antes de tocar el `.scss` compartido: Vencimientos — ningún otro listado
(Choferes/Clientes/Proveedores/Usuarios) usa `claseCelda`, así que ninguno cambió de
aspecto. Nota agregada en `CLAUDE.md` (no deuda, nada roto): candidato a reutilizarse
cuando las tablas de Finanzas migren a `TablaGenericaComponent`, sin generalizar el
mecanismo de antemano para ese caso — su necesidad real todavía no está relevada.

Detalle completo en `CLAUDE.md` → "Módulo Legajos" → "Verificación periódica de
vencimientos" (umbral) y → "Pantalla 'Próximos Vencimientos'" (badge).

**Verificación:** build + lint de `functions/` limpios, deploy real confirmado exitoso
(update in-place). Build de Angular (`npm run build:demo`) limpio, sin warnings/errores
nuevos. Visual en `demo` real: pendiente de confirmación del desarrollador (mismo
motivo que la entrada anterior — sin credenciales de sesión disponibles en esta sesión).

---

## Frente Log — mecanismo unificado (Agosto 2026)

Reemplaza el mecanismo disperso de logging (`StorageService` acoplado a cada CRUD +
coordinadores atómicos llamando directo a `LogService`, con duplicados y registros
faltantes confirmados) por uno único: el registro de log es una escritura más dentro
del mismo batch atómico que persiste el negocio, no una llamada aparte después — si el
batch no commitea, no hay log; si commitea, el log queda garantizado adentro.

**Piezas nuevas, conviven con las viejas:** `RegistroLog`/`AccionLog`/`CambioCampo`
(`interfaces/registro-log.ts`) y `LogRegistroService` (`servicios/log-registro/`),
colección nueva `registroLog` — no reemplazan a `LogEntry`/`LogService`/`logs`.
`agregarAlBatch()` pliega la entrada de log al mismo `EscrituraBatch[]` del caller;
para EDITAR arma el diff (`cambios: CambioCampo[]`) leyendo el estado anterior antes
del commit. Exclusión del rol `dev` centralizada en un único punto.

**Migrado:** ALTA/EDITAR/BAJA simple de Cliente/Chofer/Proveedor y sus vehículos, alta
de Operación desde Asignación, y los métodos de `AsignacionService` sobre el tablero.
**Explícitamente NO migrado en esta primera etapa:** toda baja que pase por la
colección vieja `papelera` (bajas principales de Cliente/Chofer/Proveedor, baja/
restaurar de Operación) — brecha resuelta después por el Frente Papelera (ver entrada
siguiente).

**Consolidación de cascadas:** Chofer/Proveedor + vehículos, y el resto del CRUD de
Legajos, pasaron de un `commitBatch` por escritura suelta (sin atomicidad entre sí) a
un solo `commitBatch` por cascada completa, sin perder granularidad de auditoría.
Reconciliación de vehículos por `dominio` (única clave de negocio estable) para evitar
escrituras/logs innecesarios en vehículos sin cambios.

**Pantalla `RegistroLogComponent`:** nueva, independiente de la pantalla vieja
(`RegistroComponent`/`logs`, que sigue viva como histórico congelado — decisión
explícita de no migrar los logs viejos, motivos completos en CLAUDE.md). Paginación
con cursor real (`DbFirestoreService.getPaginado`, genérico), filtros de fecha/
colección server-side y de acción/usuario/status client-side, fila expandible con el
diff de EDITAR. `VisualizadorObjetoService` nuevo (dispatcher colección → modal real
en modo vista), pensado desde el vamos para reusarse en Papelera — terminó conectado
ahí en el frente siguiente.

**Complementos:** login/logout y las 4 Cloud Functions de gestión de usuarios
migrados también a `LogRegistroService` (`registrarMutacionSuelta()`, nuevo, para
mutaciones que ya se escribieron fuera de un batch del cliente). **Bug real
encontrado y corregido en el camino:** cerrar sesión con rol admin/user tiraba
`permission-denied` y dejaba la sesión trabada — el log de LOGOUT se escribía después
de `signOut()`, con el token ya inválido. Fix de dos partes: `registrarAccion()`/
`registrarError()` pasaron a ser best-effort de verdad (nunca propagan), y el log se
reordenó antes de `signOut()`.

**Fix post-cierre — bloqueante, no detectado por `tsc`/`ng build`:** `registroLog`
nunca se agregó a `moduloDe()` de `firestore.rules` — colección sin mapeo = denegada
por defecto, lo que hacía fallar el batch ENTERO de cualquier mutación migrada (no
solo el log), incluso para `dev`. Corregido y verificado contra el emulador, pero
quedó sin deployar un tiempo — resuelto recién junto con el deploy del Frente
Papelera (ver esa entrada).

Detalle completo (los distintos frentes, los complementos y el fix) en `CLAUDE.md` →
"Frente Log — mecanismo unificado".

**Verificación:** `tsc --noEmit` + `ng build` limpios en cada etapa (mismo error de
budget de bundle preexistente). Contra el emulador: `test-registro-log-rules.mjs`
(14/14), `test-registro-log-paginacion.mjs` (8/8), `test-auth-log-registro.mjs`
(6/6), `test-logout-orden.mjs` (4/4, reproduce y confirma el fix del bug de
cerrarSesion), `test-gestion-usuarios-log.mjs` (11/11, contra las Cloud Functions
reales). Prueba manual real (clics contra demo) pendiente de quien lo despliegue en
varios puntos — detalle en CLAUDE.md.

---

## Frente Papelera — mecanismo de referencia (Agosto 2026)

Reemplaza el mecanismo de papelera de Cliente/Chofer/Proveedor/Operación —
escrituras sueltas no atómicas, objeto embebido compuesto con 3 formas distintas
según el caller — por uno único, atómico, y conectado a `registroLog` (cierra la
brecha que el Frente Log había dejado abierta a propósito: hoy BAJA/RESTAURAR de
estas 4 entidades y sus sub-entidades generan entradas reales en `registroLog`, no
solo en el `logs` viejo).

**El modelo** (`interfaces/registro-papelera.ts`): `PapeleraEvento` — un doc por
acción de baja, colección `papeleraEventos`, con `estado: 'activo'|'restaurado'`
(nunca se borra, queda como historial) y `refs: RefObjetoPapelera[]` (una entrada por
entidad tocada). `objetosEliminados` — un doc por entidad archivada (principal o
secundaria), sin wrapper, id determinístico (`${coleccion}__${idOriginal}`) para
lookup directo sin query. Separa el EVENTO del CONTENIDO archivado — a diferencia
del mecanismo viejo, que guardaba todo embebido con una forma distinta por caller.

**`PapeleraService`** (servicio de apoyo "tonto respecto al dominio", nunca importa
Cliente/Chofer/Proveedor/OperacionService): arma las escrituras de baja/restauración
sobre el `EscrituraBatch[]` que cada `XxxService` ya viene construyendo — no
commitea. Cada servicio dueño de la entidad decide cómo reconstruirla al restaurar.
`PapeleraConsultaService` para la paginación de la pantalla.

**Atomicidad ganada de paso, más allá del log:** `eliminarChoferConVehiculos` y
`eliminarProveedorConVehiculos` hacían 2 y 3 `commitBatch` separados respectivamente
(el peor caso: un loop SIN batch, uno por cada chofer del proveedor) — ahora un solo
`commitBatch` por cascada completa.

**Pantallas:** la vieja se renombró a `PapeleraLegadoComponent`
(`ajustes/papelera-legado`), sin tocar su lógica — sigue siendo el único camino de
papelera para Vendedores/Facturación/Liquidación (fuera de alcance de este frente, a
propósito). La ruta `ajustes/papelera` pasa a la pantalla nueva
(`PapeleraComponent`), sobre el modelo por referencia, con detalle vía
`VisualizadorObjetoService` (snapshot para eventos activos, objeto vivo para
restaurados).

**Dos fixes de Security Rules encontrados al implementar** (además del bug de
permisos para `demo` que motivó el frente): `restaurarXxx()` marca el evento como
`'restaurado'` con un `set()` sobre un doc existente — Firestore lo evalúa como
`update`, por lo que faltaba `editar` para `admin`; y `getObjetoEliminado` es un
`getById` alcanzable por `user` desde flujos de Operaciones/Liquidaciones sin pasar
por la pantalla de Papelera, por lo que faltaba `leer` para ese rol. Verificado
contra el emulador (32/32) sin regresión en `registroLog`/`asignaciones`.

**Fix post-implementación:** `OperacionService.opToFirestore` no excluía el campo
`id` (metadata de `ConId`) — al restaurar una operación, el documento quedaba con un
`id` de más en el cuerpo. Bug preexistente al frente, no introducido por él;
corregido.

**Deployado a `demoapplog`** (`firebase deploy --only
firestore:rules,firestore:indexes --project demoapplog`) — junto con los dos fixes
de `registroLog` que habían quedado pendientes del Frente Log. NO deployado a
`pf-logistics`/Vantruck.

Detalle completo en `CLAUDE.md` → "Frente Papelera — mecanismo de referencia".

**Verificación:** `tsc --noEmit` + `ng build:demo` limpios. Security Rules
verificadas contra el emulador (ver arriba). Prueba manual del desarrollador contra
`demo`, en curso: baja simple (Operación) y baja en cascada (Chofer, con vehículos +
legajo) confirmadas OK; resto (Cliente, Proveedor, restaurar cada caso, pantallas de
detalle) sigue en curso.

---

## Frente Liquidación — InformeLiqNuevo (Septiembre 2026)

- Liquidación — camino nuevo `InformeLiqNuevo` (colección `informesLiq`),
  paralelo al viejo: borradores, emisión directa o desde borrador,
  eliminación de borradores, edición de datos (ajustes/observaciones/
  columnas) y de InformeOp dentro de una liquidación, con recálculo de la
  contraparte.
- `DbFirestoreService.commitEnTransaccion` / `leerEnTransaccion` /
  `observarPorCampo`; `aplicarEscritura` compartido con `commitBatch`.
- Log: acciones CERRAR y EMITIR; `diffParcial` para escrituras dot-notation;
  comparación independiente del orden de claves (`igualesPorContenido`), que
  elimina diffs falsos en todos los logs EDITAR/EMITIR.
- UI Liquidación: pestañas Informes y Borradores; modal de liquidación nueva
  por período; modal de detalle; badges de estado; totales en vivo; orden por
  encabezado con ícono; etiquetas de monto por tipo de entidad.
- Fix: `cerrarOperacion` persistía `idInfOp` en el body de la operación.
- Fix: pestaña activa desincronizada de la URL en los 13 componentes
  shell-con-pestañas (F5/deep-link/atrás-adelante); de paso se elimina un
  listener sin desuscribir en finanzas-control.

Detalle completo en `CLAUDE.md` → "Frente Liquidación — InformeLiqNuevo".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Frente Facturación — InformeLiqNuevo (Septiembre 2026)

- Facturación — camino nuevo sobre `InformeLiqNuevo`, paralelo al viejo
  (rutas y pestañas viejas comentadas). Pestañas Emitidos (bandeja en vivo),
  Facturados y Revertidos (consulta por rango de períodos).
- Revertir un emitido (`revertirEmitido`): estado 'revertido' con motivo;
  InformeOp vuelven a 'activo' (re-liquidables); copia congelada de los
  InformeOp en `informesLiqSnapshots`. 'anulado' queda reservado sin
  escritor.
- Vincular factura electrónica (`vincularFactura`): QR AFIP leído del PDF,
  validación de importe y CUIT según el lado (con confirmación si no
  coincide), PDF en Firebase Storage (`facturas/…`, se guarda el path),
  unicidad del comprobante con `facturasVinculadas`. Desvincular
  (`desvincularFactura`) con motivo; el PDF se conserva.
- Guardas de Finanzas: revertir y desvincular solo con `totalCobrado === 0`;
  un facturado no se edita.
- Modelo: `periodoClave` + índice `informesLiq (estado, periodoClave)`;
  `FacturaElectronicaLiq` normalizada; `reversion`; interfaces
  `InformeLiqSnapshot` y `FacturaVinculada`.
- Log: acciones REVERTIR, FACTURAR, DESVINCULAR (y ANULAR reservada), con
  diff. Permisos: `revertir` y `desvincular` (→ editar).
- Nuevos: `InformeLiqConsultaService`, `TablaListadoComponent` (tabla
  genérica del camino nuevo, también en Borradores), util
  `factura-electronica`, util `abrir-url`, modal `VincularFacturaLiqComponent`.
  `StorageArchivosService.subirYObtenerPath` / `urlDescarga`. El detalle de
  InformeLiqNuevo y AjustesLiq pasan a SharedModule.
- Reglas (solo demo): `informesLiqSnapshots` y `facturasVinculadas` →
  'finanzas'; `storage.rules` para `facturas/` (solo PDF, < 10 MB).
- Eliminado `raiz/facturacion/` (módulo muerto) y el link comentado del
  sidebar.
- Fix: Papelera — el listado quedaba vacío después de restaurar.
- Fix: Registro Log — textos largos sin espacios desbordaban la tabla.

Detalle completo en `CLAUDE.md` → "Frente Facturación — InformeLiqNuevo".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Herramientas de desarrollo (solo demo) — Limpieza + Generador de operaciones (Septiembre 2026)

- Limpieza de demo en `/migracion` (guarda proyecto demo + rol dev):
  allowlist de colecciones operativas, papelera de operaciones, numeradores
  a 0. Contar → confirmación escrita → Limpiar (lotes de 500).
- `DbFirestoreService`: `contarDocumentos`, `obtenerTodosConId`,
  `eliminarTodosLosDocumentos`. `PapeleraService.armarPurgaPorColeccion`.
- `ResolucionTarifaOpService`: resolución de chofer/vehículo/tarifas
  extraída de `operaciones-editor` (el editor delega; mismo
  comportamiento).
- Generador de operaciones de prueba en `/migracion`: Simular (plan
  reproducible con semilla, sin escrituras) y Generar (alta por día +
  cierres por los mismos orquestadores que la UI); lote registrado en
  `generacionesPrueba`.
- `shared/utils/azar.util.ts` (PRNG con semilla). RaizModule importa
  FormsModule.
- Reglas (solo demo): `noOperativo` → 'operaciones' (faltaba); módulo
  nuevo 'desarrollo' (solo dev) para `generacionesPrueba`.
- Demo: export de Firestore, purga única de 28 colecciones del modelo
  viejo + backups (CLI), limpieza operativa y primer lote (508 operaciones
  de agosto 2026, 408 cerradas, 0 errores).
- Confirmado con volumen: resúmenes de Reportes corridos de mes (día 1, huso
  horario) y con ids NaN — deuda del frente Reportes. Pendiente auditar el
  manejo de fechas 'YYYY-MM-DD' en toda la app.

Detalle completo en `CLAUDE.md` → "Herramientas de desarrollo (solo demo)".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Frente Excel/PDF — InformeLiqNuevo (Septiembre 2026)

- Excel y PDF de las liquidaciones del camino nuevo: proforma, emitido,
  facturado (con el comprobante vinculado), revertido (marca REVERTIDO) y
  vista previa (marca VISTA PREVIA). Servicio nuevo; los viejos no se tocaron.
- Arquitectura: `armarDocumentoLiq` (pura, QUÉ dice el documento) →
  `DocumentoTabular` (modelo neutro) → renderers genéricos
  `PdfTabularService` / `ExcelTabularService` (`servicios/exportacion/`,
  librerías con import dinámico) → fachada `LiquidacionExportService`.
- `columnas-liquidacion.util`: `valorCrudoColumna` + `tipoColumna`; la
  pantalla y la exportación comparten la definición de cada columna.
- PDF: ancho de columna por contenido (fecha y montos nunca se parten),
  encabezado repetido, marca de agua, numeración de páginas. Excel: montos
  como números, pie con fórmulas, impresión A4 al ancho.
- Liquidación: vista previa en LiquidacionNueva y en el Detalle (con lo que
  está en pantalla); pregunta Excel / PDF / No descargar al emitir o guardar
  un borrador; PDF / Excel en Borradores.
- Facturación: PDF / Excel en Emitidos, Facturados y Revertidos (sin
  confirmación redundante). Revertidos suma spinner/bloqueo.
- Log REIMPRIMIR solo al descargar documentos con número. Permiso
  `reimprimir`.

Detalle completo en `CLAUDE.md` → "Frente Excel/PDF — InformeLiqNuevo".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Finales de línea normalizados (Septiembre 2026)

- `.gitattributes` (`* text=auto eol=lf`; `.bat`/`.cmd`/`.ps1` en CRLF;
  binarios marcados) y `.editorconfig` (`end_of_line = lf`).
- Repositorio y copia de trabajo en LF. Commit solo de finales de línea,
  sin cambios de contenido.

---

## Frente Reportes — resúmenes de operaciones (Septiembre–Octubre 2026)

- Colección nueva `resumenesOp` (reemplaza a `resumenOpMensual`): ids
  deterministas con id de entidad string y mes de dos dígitos; período desde
  el string de la fecha (`periodoDeFecha`, sin el corrimiento de huso
  horario); conteo de niveles de tarifa por lado.
- Fuente de verdad: la Operacion (`valoresNuevos`, tarifaBase ×
  multiplicador), con fallback a `op.valores` / `op.tarifaTipo` para ops
  históricas. Factory pura `ResumenOpFactoryService`.
- Modo `'fusionar'` en `EscrituraBatch` (`set` + merge): resúmenes sin
  lecturas previas, sin carreras y sin pisar sub-mapas.
- Cierre de operación en `commitEnTransaccion` con guarda contra doble
  cierre; edición de InformeOp (resta lo viejo / suma lo nuevo por clave) y
  baja de cerrada sobre la misma factory.
- Editor de InformeOp: vuelve a espejar `valoresNuevos` → `op.valores` y
  guarda la tarifaBase multiplicada (como el cierre); la contraparte
  congelada ya no se recalcula. Check de acompañante: 1 al tildar (con foco),
  0 al destildar.
- Reglas: `informesOp` y `resumenesOp` en módulos propios; `user` puede
  cerrar operaciones (desplegado solo en demo).
- Recálculo en `/migracion` (simular/verificar + ejecutar con el id del
  proyecto; rol dev; también para la migración de Vantruck). Demo agosto
  2026 recalculado y verificado (0 diferencias).
- Pantallas general y por entidad: entidades de los servicios nuevos, fila
  Total, botonera Totales / Promedios / Porcentajes, tabla de operaciones por
  nivel de tarifa, ops por día sobre días del mes sin domingos, tope de 36
  meses.
- Excel y PDF del resumen: libro de 3 hojas (`LibroTabular` +
  `generarLibro` en los renderers de `servicios/exportacion/`), encabezado
  compacto.
- Retiro del camino viejo (`ReportesOpService`, `ResumenOpCalculatorService`,
  `ResumenBuilderService`, métodos muertos de DbFirestore / Excel / Log /
  Storage); `LimpiezaDemo` vacía también `resumenesOp`.

Detalle completo en `CLAUDE.md` → "Frente Reportes — resúmenes de
operaciones".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Frente Vendedores — comisiones de venta (Octubre 2026)

- Vendedores corregidos en el lugar (`VendedorNuevo`: datos personales +
  `activo`); `VendedorService` con listener en memoria, normaliza el
  formato viejo; desactivar/reactivar en vez de borrar.
- Asignación en `Cliente.comisionesVenta` (suma ≤ 100 por cliente) y
  snapshot `RefCliente.comisiones` congelado en el alta de la op.
- Colección nueva `comisionesVenta` (id `{idOperacion}_{idVendedor}`,
  modelo saldo = monto − liquidado): cierre, edición de InformeOp y baja de
  cerrada escriben con 'fusionar' + increment, sin lecturas. Reemplaza a
  `informesVenta`.
- Colección nueva `liquidacionesVenta` (`LVEN-0001`): emitir con todo el
  saldo hasta el mes de corte (validación del total en la transacción),
  pagar / revertir pago / anular, cada gesto con su log (`AccionLog`
  'PAGAR'). Reemplaza a `resumenVenta`.
- Pantallas nuevas: Tablero del mes (arrastre, vendedores en cero,
  Liquidar), Listado en tabla con modal de alta/edición/asignación,
  Historial de liquidaciones con detalle y acciones.
- Excel/PDF de la liquidación y del tablero sobre los renderers de
  `servicios/exportacion/` (`ComisionesExportService`).
- Recálculo de comisiones en `/migracion` (simular + ejecutar con el id del
  proyecto). `LimpiezaDemo` vacía `comisionesVenta` y `liquidacionesVenta`.
- Reglas: `comisionesVenta` (módulo 'comisiones') y `liquidacionesVenta`
  ('vendedores'); ruta del módulo solo dev/admin/demo (desplegado solo en
  demo; 17/17 en el emulador).
- Fix fuera del frente: restaurar una operación vuelve al estado del alta
  (sin tarifa base manual, acompañantes, multiplicadores ni adicional extra
  del cierre).
- Retiro del camino viejo (componentes viejos, `exportarResumenVenta*`,
  interfaces viejas, cachés de `StorageService`, listener de Home, campo sin
  uso de `OperacionService`).

Detalle completo en `CLAUDE.md` → "Frente Vendedores — comisiones de venta".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Frente Finanzas — cobros, pagos y cuentas (Octubre 2026)

- Módulo nuevo `raiz/finanzas-nueva` (ruta `finanzas`, dev/admin/demo,
  lazy): pestañas Resumen (posición, flujo del mes, evolución de 6 meses,
  top 5, alertas), Cuentas, Antigüedad (tramos, días promedio ponderados,
  estado por lado) y Movimientos; página Cuenta de la entidad con
  comprobantes, movimientos, Mayor e historia de un comprobante; el nombre
  de la entidad enlaza a su cuenta.
- Saldos en el informe (`valoresFinancieros` con `totalCompensado` /
  `totalCobrado` / `totalAjustado`; `estadoFinanciero` + 'incobrable') y
  cuentas calculadas al consultar, sin agregado por entidad.
- Colección nueva `movimientosFin` (RC / OPG / AJ): cobros y pagos con
  varios medios (transferencia, cheque, e-cheq, efectivo, retenciones),
  anticipos y préstamos sin imputar, imputar saldo, anular, ajustes
  (incobrable, bonificación, redondeo, otro), cierre de saldos y
  devoluciones; cada gesto en una transacción con su log.
- Compensaciones en la liquidación (anticipos / saldos a favor descontados
  en el borrador, aplicados al emitir, liberados al revertir); neto en el
  PDF/Excel de la liquidación; la factura se valida contra el total o el
  neto.
- Excel/PDF de Cuentas, Antigüedad, Movimientos y la cuenta de la entidad;
  Recibo / Orden de pago en PDF con monto en letras.
- Datos de la empresa (`configuracion/empresa`, Ajustes → Datos de la
  empresa) con módulo de permisos 'configuracion'.
- Facturación: desvincular también exige `totalAjustado = 0`.
- Generadores de demo: Circuito (liquidar, facturar, compensar, con fechas
  realistas) y Cobros y pagos (modos Anticipos y Cobros y pagos);
  `DatosLiquidacion.fechaEmision` opcional para cargar liquidaciones con
  fecha pasada.
- Reglas: `movimientosFin` ('finanzas') y `configuracion`; índice
  `informesLiq (estado, estadoFinanciero)` (desplegado solo en demo).
- Retiro del módulo viejo (`raiz/finanzas`, `servicios/finanzas`,
  `servicios/cuenta-corriente`, interfaces, `resumenFinanzas$`,
  `generarMovimientoPdf`, llamadas de `LiquidacionService`) y de los
  componentes viejos de Facturación que dependían de él; `FinanzasModule`
  ya no se importa en `RaizModule` (bundle inicial 8,79 → 8,60 MB).

Detalle completo en `CLAUDE.md` → "Frente Finanzas — cobros, pagos y cuentas".

**Verificación:** `ng build --configuration=demo` limpio.

---

## Frente Tarifas — tarifario nuevo y cierre (Agosto–Octubre 2026)

- Tarifario nuevo (`servicios/tarifario/`, `raiz/tarifas`): `Tarifa` (General
  singleton / Personalizada por cliente) y `TarifaEspecial` en `tarifas` /
  `tarifasEspeciales`, append-only con `versionAnteriorId`; pantallas General,
  Personalizada, Especial, Eventual e Historial con viewers, forms, aumento
  (único / segmentado / manual, redondeo hasta miles), duplicar, historial
  por linaje y baja.
- Motor `ValoresTarifaService`: candidatos de los niveles habilitados sin
  fallback implícito, alta con la tarifa elegida y cierre con la referencia
  congelada, modo km, multiplicador 0, tarifa base manual, Personalizada que
  define los dos lados; `operaciones-editor` con multiplicidad real.
- Cierre (Octubre 2026):
  - Fixes del motor: adicional por km sin división por cero y con límites de
    tramo inclusivos (antes cobraba de más en 50, 60, 70…); el alta se aborta
    sin tarifa elegida; vigencia por fecha de la operación
    (`vigencia-tarifa.util`): un aumento con fecha futura ya no rige en el
    acto.
  - Versionado y baja de tarifas en transacción, con el log adentro.
  - `RegistroOpEventual` dentro de la transacción del cierre y anulado en la
    baja de una cerrada; reglas: `registrosOpEventuales` → 'informesOp'
    (antes `user` no podía crearlo).
  - Retiro del módulo viejo de tarifas (rutas y pantallas por entidad,
    `TarifasService`, componentes shared, listeners de Home y cachés de
    `StorageService`) y del código muerto acoplado de Liquidación
    (`EditarInfOp`, `EditarTarifaOp`, `BuscarTarifaService`).
  - `Operacion` sin campos legacy de tarifa: marca de eventual =
    `datosTarifaEventual`, adicional extra en `op.adExtra`, única fuente de
    valores `valoresNuevos` (Excel de operaciones y papelera incluidos);
    Reportes sin fuente legacy.
  - Entidades sin `idTarifa`/`tarifaAsignada`; badges con varios niveles
    habilitados (`nivelesHabilitados`); helpers del historial en
    `historial-tarifa.util`.
  - Herramienta de demo en `/migracion` para limpiar los campos de tarifa de
    las operaciones.
  - Reglas: fuera `historialTarifas` / `historialTarifasEspeciales` (nunca
    usadas). Desplegadas solo en demo.

Detalle completo en `CLAUDE.md` → "Frente Tarifas — tarifario nuevo";
checklist de Vantruck en "Deuda conocida" → "Checklist — migración de Tarifas
a Vantruck".

**Verificación:** `ng build --configuration=demo` limpio en cada bloque;
pruebas manuales en demo.

---

## Frente Lazy loading + fechas (Octubre 2026)

- **Lazy loading:**
  - `AppModule` sin `RaizModule`; `''` lazy al final de `app-routing`, con
    compatibilidad `/raiz` y `'**'` → página no encontrada;
  - `RaizModule` sin imports de feature: cada módulo es su chunk, y
    `/migracion` va en `DesarrolloModule`;
  - `RoleGuard` con `canMatch`;
  - QR de facturas con `import()`;
  - budget del inicial en `demo` (2 / 3 MB);
  - bundle inicial 8,49 → 1,53 MB.
- **Fuera:**
  - dependencias: AG Grid, jquery, DataTables, Cloudinary,
    `ngx-filter-pipe` y `@supabase/supabase-js`;
  - los CDN de `index.html` y el Bootstrap duplicado;
  - la Liquidación vieja sin ruta (Proforma, LiquidacionesOp, MigrarDatos,
    `LiquidacionService`, `LiquidacionBuilderService` y sus modales);
  - los miembros, imports, inyecciones y archivos sin uso (StorageService
    1047 → 337 líneas; DbFirestoreService 1547 → 1063).
- **Fechas** (util único `shared/utils/fecha.util.ts`, "hoy" con huso fijo
  de Argentina):
  - Legajos: vigente todo el día del vencimiento y vencido desde el
    siguiente, igual en el cliente y en la Cloud Function (deployada en
    demo);
  - "Últimos 12 meses" de Reportes (los días 31 daba 11 meses);
  - "hoy" por defecto en Registro, Papelera (últimos 30 días) y baja: antes
    daba mañana desde las 21:00;
  - flechas de día del tablero de asignaciones;
  - rango del Registro viejo y año del InformeLiq viejo;
  - consolidación de los helpers duplicados (días, formato DD/MM/AAAA, fin
    de mes);
  - nombres de archivo con la fecha de Argentina.
- **`deploy:demo` / `deploy:vantruck`** regeneran `version.ts`
  (`set-version.js`).

Detalle en `CLAUDE.md` → "Frente Lazy loading + fechas"; deudas en "Deuda —
tras el frente Lazy loading + fechas"; pasos para Vantruck en "Checklist —
migración a Vantruck: frente Lazy loading + fechas".

**Verificación:** `ng build --configuration=demo` limpio en cada bloque
(mismas 9 advertencias), pruebas del util en Node bajo varios husos y
pruebas manuales en demo. Diseño y avance: `claude/diseno-lazy-fechas.md`
(Project).

---

## Frente Ficha de entidad (Octubre 2026)

- **Ficha de entidad:** modal de solo lectura de chofer, proveedor y cliente
  (`FichaEntidadService.abrir`), con datos vivos y sin lecturas nuevas:
  - chofer: Datos personales, Vehículos, Legajo, Tarifas y Proveedor (si es de
    proveedor);
  - proveedor: Datos de la empresa, Contactos, Choferes, Vehículos y Tarifas;
  - cliente: Datos de la empresa, Contactos y Tarifas.
- **Navegación** chofer ↔ proveedor dentro del mismo modal, con "← Volver a …".
- **Tarifas:** niveles habilitados y vigentes; "Ver en Tarifas".
- **Detalle de valores (FI7):** "Ver valores" en cada tarifa de la ficha,
  solo del lado de la entidad (regla del motor: a cobrar / a pagar / a pagar
  al proveedor / valor especial), con las categorías de sus vehículos (vista
  inicial solo esas, "Ver todas" las resalta) y aviso si una no está en la
  tarifa.
- **Acciones:** "Editar" (abre el modal de edición; carga diferida con
  `import()`) y "Ver cuenta" (Finanzas), según permisos.
- **Accesos:** el "ver" de los listados de Clientes, Choferes y Proveedores;
  Legajos → Tablero y Vencimientos (nombre) y Consultar ("Ver ficha").
  `tabla-generica` suma `accionCelda`.
- **Fecha de nacimiento del chofer:** siempre 'YYYY-MM-DD' (tipo `string`,
  factory que valida y lanza, form que no re-guarda el objeto leído);
  herramienta de `/migracion` para normalizar lo guardado (ejecutada en demo);
  Excel de choferes corregido (D6). Fuera el anonimizador de choferes.

Detalle en `CLAUDE.md` → "Frente Ficha de entidad"; deudas en "Deuda — tras el
frente Ficha de entidad"; pasos para Vantruck en "Checklist — migración a
Vantruck: frente Ficha de entidad".

**Verificación:** por bloque, aplicación por script sobre una copia limpia,
`tsc`, pruebas de render con Karma, `build:demo` (mismas 9 advertencias,
inicial 1,53 MB) y pruebas manuales en demo. Diseño y avance:
`claude/diseno-ficha-entidad.md` (Project).

## Frente Informes Excel/PDF (Octubre 2026)

- **Retirados `ExcelService` y `PdfService`** (`servicios/informes/`: 4 archivos y
  1.276 líneas con sus `.spec.ts`) y **`pdfmake` sale del proyecto**. Todos los informes
  tabulares de la app salen ahora de una función pura por informe + los renderers
  genéricos (`ExcelTabularService` / `PdfTabularService`), a través de una fachada por
  dominio.
- **Tabla de Excel real** (`TablaDoc.excel?`, extensión aditiva del renderer): filtro y
  ordenamiento por columna, bandas, encabezado inmovilizado y fila de totales por
  `SUBTOTAL`, que sigue al filtro. Los 4 consumidores previos no cambian (XML idéntico
  byte a byte).
- **Informe de operaciones** por el camino nuevo (`documento-operaciones.util.ts` +
  `OperacionesExportService`): exporta lo filtrado en pantalla y suma las columnas
  **Nivel** y **Tarifa**, una por operación, resolviendo entre los dos lados con la
  jerarquía de `ORDEN_NIVELES` (`nivel-tarifa-op.util.ts`).
- **Listados de Clientes, Choferes y Proveedores** por el camino nuevo
  (`documento-entidades.util.ts` + `EntidadesExportService`): Vehículos de Choferes
  ARREGLADA (salía siempre vacía: leía un campo del modelo viejo), "Vendedores asignados"
  en Clientes, "Choferes" y "Vehículos" en Proveedores, y Fecha de Nacimiento como fecha
  real.
- **Descargas en dev/admin:** `AccionPermiso` suma `descargarListado`, con overrides para
  el tablero de operaciones y para los tres listados. El botón de los listados no tenía
  gating: `user`, `demo` y `manager` dejan de verlo.
- **Borrados dos botones muertos:** la columna "Reimpresión" de la Papelera legado
  (estaba rota) y el "⬇ Descargar" inerte del tablero de asignaciones.
- **Bundle: ninguna ruta descarga una librería de exportación al entrar.** IE0 saca el
  chunk de `pdfmake` (2,51 MB) del build entero; `exceljs` sale de `/op`, de
  `clientes` / `choferes` / `proveedores` y, junto con `jspdf`, de `ajustes`
  (1.331,88 kB / 324,46 kB). El inicial sigue en 1,53 MB.

Detalle en `CLAUDE.md` → "Frente Informes Excel/PDF"; deudas y ofertas abiertas en
"Deuda — tras el frente Informes Excel/PDF".

**Verificación:** por bloque, aplicación por script sobre una copia limpia comparando
hashes de git, `tsc` (+ `--noUnusedLocals`), `build:demo` (mismas 9 advertencias,
inicial 1,53 MB), medición de chunks antes y después, y el .xlsx generado de verdad con
el código real y releído. Diseño y avance: `claude/diseno-informes-excel-pdf.md`
(Project).

## Informe del tablero de asignaciones (Octubre 2026)

- **Vuelve el informe del tablero de asignaciones**, que el frente Informes había retirado
  por inerte (IE4, D6). Reescrito de cero sobre `LibroTabular`: el viejo era un layout con
  celdas pintadas por categoría y notas de celda, que el renderer genérico no tiene.
- **Dos hojas, en Excel y en PDF:** "Asignaciones" (una fila por asignación: cliente,
  categoría, dominio, chofer o proveedor, observación, hoja de ruta, estado y motivo de
  anulación) y "No disponibles" (una fila por chofer no disponible y vehículo, con desde,
  hasta y motivo, solo las vigentes en la fecha del tablero). Exporta lo que está en
  pantalla: el borrador en modo edición, el tablero confirmado en modo visor.
- **Permiso propio `descargarAsignaciones`** (dev/admin/user; demo no). No reusa
  `descargarTablero`, que desde IE1b gobierna el tablero de operaciones y quedó en
  dev/admin.
- **`no-disponibilidad.util.ts`:** la regla "¿está no operativo en esta fecha?" estaba
  escrita cuatro veces entre `tablero-asignaciones` y `carga-asignacion`, con dos
  implementaciones distintas. Queda una sola y los dos componentes delegan.
- **Bundle:** ninguna ruta pide `exceljs` ni `jspdf`, pese a que la fachada inyecta los dos
  renderers. El inicial sigue en 1,53 MB.

Detalle en `CLAUDE.md` → "Frente Informes Excel/PDF" → "Informe del tablero de
asignaciones".

**Verificación:** round-trip por hash de los nueve archivos y rematerialización del bloque
desde su propia instrucción, `tsc` (+ `--noUnusedLocals`), `build:demo` (mismas 9
advertencias, inicial 1,53 MB), medición de las cinco rutas contra los chunks de las
librerías de exportación, y el .xlsx y el .pdf generados de verdad con el código real y
revisados, con casos límite (proveedor sin chofer resuelto, chofer dado de baja, anulada
sin motivo, cliente borrado, chofer sin vehículos y con dos, no-disponibilidad que no
cubre la fecha).

---

### Pendiente

Detalle de cada punto en `CLAUDE.md` → "Deuda conocida".

**Frentes de refactor**
- Finanzas (frentes aparte): cartera de cheques, pago de liquidaciones de
  vendedores como movimiento, plazo de pago por entidad.
- ~~Ajustes: retirar el `LogService` viejo (colección `logs`) y la Papelera
  legado (con `objeto-papelera`; la exportación y PDFMake ya se fueron en el
  frente Informes).~~ — HECHO (2026-11-04, `30526b9` y `beb4d26`): se fueron
  `LogService` y la Papelera legado; `RegistroComponent` queda como histórico
  congelado de `logs`, sólo lectura. Lo que quedaba de `StorageService` se fue
  en el frente remanente de StorageService (ver abajo).
- UX: el `<h1>` sin cerrar de `index.html` envuelve toda la app (ver "Deuda —
  tras el frente Lazy loading + fechas").
- Frente futuro: el nombre de la entidad como enlace a su ficha en toda la
  app (pieza compartida, por etapas; ver "Frente futuro — nombre de la entidad
  como enlace a la ficha en toda la app").

**Transversales**
- ~~Excel/PDF de los demás informes sobre `DocumentoTabular` + los renderers
  de `servicios/exportacion/`~~ — RESUELTO en el frente Informes: se retiraron
  `ExcelService` / `PdfService` y `pdfmake`, y ninguna ruta descarga una
  librería de exportación al entrar.
- ng-bootstrap 15 sobre Angular 20 (NG0309 en componentes con
  `hostDirectives`): actualizar a la versión de Angular 20.
- Specs de Karma: 7 no compilan (`npm test` no corre).
- Estilo global `.col-numero` (hoy repetido en Vendedores y
  `tabla-listado`).
- ~~Sidebar: cierre al navegar y modos por tamaño de pantalla~~ — RESUELTO
  (SB1): superpuesto y cerrado al navegar por debajo de 1600 px.

**Migración a Vantruck (al final)**
- Migración de datos (entidades, tarifas, operaciones, liquidaciones y
  facturación, con los checklists registrados en CLAUDE.md; tarifas:
  "Checklist — migración de Tarifas a Vantruck", que incluye el método de
  migración de operaciones al modelo nuevo antes del Recálculo), deploy de
  reglas / índices / `storage.rules` en `pf-logistics` (incluidas las de
  `tarifas` / `tarifasEspeciales` / `registrosOpEventuales` /
  `informesOp` / `resumenesOp` / `comisionesVenta` / `liquidacionesVenta` /
  `movimientosFin` / `configuracion` y el índice
  `informesLiq (estado, estadoFinanciero)`), Recálculo de `resumenesOp` y
  de `comisionesVenta` sobre el histórico, vendedores y asignaciones (mapa
  de idCliente viejo), lo pagado con `resumenVenta`, Datos de la empresa,
  apertura de Finanzas (fecha de corte, saldos reales, importador),
  liquidaciones históricas con su `fechaEmision` real, borrado de
  `resumenOpMensual` / `informesVenta` / `resumenVenta` / `movimientos` /
  `resumenFinanzas` y de las colecciones viejas de tarifas. Del frente Lazy
  loading + fechas: "Checklist — migración a Vantruck: frente Lazy loading +
  fechas" (deploy de la Function de vencimientos, budget de `vantruck`,
  eventuales D7, legajos FL4). Del frente Ficha de entidad: normalizar la
  fecha de nacimiento de los choferes migrados ("Checklist — migración a
  Vantruck: frente Ficha de entidad").

## Deuda saldada — consolidado desde CLAUDE.md (Octubre 2026)

### Switch completado — tablero-asignaciones / operaciones-editor / carga-asignacion

tablero-diario, carga-tablero-diario y operaciones-table (y su modal embebido) fueron
eliminados junto con sus interfaces exclusivas (TableroDiario, ChoferAsignadoBase) y los
métodos acotados de TableroService/DbFirestoreService que solo ellos usaban
(getTableroPorFecha viejo, guardarTablero, altaMultipleOperacionesYActualizarTablero,
getCategoriaDesdeOperacion, deleteTablero — el último ya estaba comentado).

Única ruta de tablero de asignaciones activa hoy: tablero-asignaciones (pestaña 'Tablero
Asignaciones' en el shell de Operaciones). La pestaña 'Tablero Diario' fue quitada de
op-control.component.ts. La ruta 'diario' fue quitada del routing — /op/diario ya no
resuelve a ningún componente.

Los dos caminos de alta activos son tablero-asignaciones (principal) y carga-asignacion
(caso especial — agregar a fecha ya confirmada o alta puntual), ambos convergiendo en
operaciones-editor + altaDesdeAsignacion.

**Cerrado (Bloque 7 del frente Botones y Permisos):** los 8 botones de acción de
`tablero-asignaciones` (4 modales de gestión + Alta de Op/Guardar/Descargar/Limpiar)
conectados a `PermisosService` vía `*appPermiso`. Detalle completo, incluidos los dos
primeros `overrides` reales del servicio, en "Frente Botones y Permisos" → Bloque 7.

### Resuelto — pestaña activa derivada de la URL (shell-con-pestañas)

Resuelto en el cierre del frente InformeLiqNuevo (B4).
Aplicado a los 13 shells, incluido LiqGral; tarifas-control y
finanzas-control abandonaron su suscripción propia (la de finanzas no se
desuscribía).

> La convención vigente para shells nuevos vive en la skill `shells-con-pestanas`.

### Componente operaciones-editor (migración de operaciones-table — COMPLETADA)

`operaciones-table` migrado a un componente NUEVO `operaciones-editor`
(`src/app/raiz/operaciones/operaciones-editor/`), construido de cero al lado del viejo
(patrón de migración estructural profunda). `operaciones-table` fue eliminado por completo
en el switch de Asignaciones (Bloques 13-19) — ya no está declarado en OperacionesModule.

> El contrato vigente de `operaciones-editor` (entrada, salida, y que no calcula valores ni persiste) vive en la skill `modulo-operaciones`.

> Las reglas vigentes de `ResolucionTarifaOpService` (resolución de chofer y vehículo pendientes, eventual forzada, candidatos por lado, espejo de Personalizada, selección manual) viven en la skill `modulo-tarifas`.

> Las conductas vigentes de `operaciones-editor` (eliminar = excluir del resultado, toggle eventual reversible, badges de tarifa del encabezado) viven en la skill `modulo-operaciones`.

`OperacionRuntime` y `patenteChofer` ELIMINADOS en operaciones-editor. El viejo
operaciones-table (que sí los usaba) fue eliminado por completo en el switch de
Asignaciones — no quedan copias vivas de estos tipos en ningún componente.

### Componente carga-asignacion (migración de carga-multiple — COMPLETADA)

`carga-multiple` migrado a un componente NUEVO `carga-asignacion`
(`src/app/raiz/operaciones/carga-asignacion/`), construido de cero al lado del viejo (mismo
patrón que `tablero-asignaciones`/`operaciones-editor`). `carga-multiple` ELIMINADO en sesión
posterior (ver "Eliminado en esta sesión" más abajo).

**Selección sin pool de vehículos:** a diferencia de `tablero-asignaciones` (que arrastra
vehículos concretos), acá se elige CHOFER DIRECTO o PROVEEDOR (checkboxes), sin resolver
vehículo. `armarItems()` arma cada `AsignacionItem` con `sujeto.idVehiculo: null` siempre —
la resolución de vehículo (único candidato o varios) queda enteramente para
`operaciones-editor`. El `item.ref` que arma este componente es un placeholder
(`dominio: ''`, `categoria: {catOrden:0, nombre:''}`); ver más abajo cómo se corrige.

> La regla vigente de que `altaDesdeAsignacion` es el único lugar donde se reconstruye el `ref` de un `AsignacionItem` vive en la skill `modulo-operaciones`.

> El contrato vigente de `siExisteBorrador` en `altaDesdeAsignacion` (fusión con un tablero confirmado, bloqueo ante un borrador ajeno) vive en la skill `modulo-operaciones`.

> Las conductas vigentes de `carga-asignacion` (filtro defensivo asimétrico, flujo de alta en 3 etapas, pre-resolución de vehículo único, orden alfabético, detección temprana de borrador sin confirmar) viven en la skill `modulo-operaciones`.

> El fix de altura del modal de `carga-asignacion` y su deuda abierta (está limitado a `tablero-op`) viven en la skill `modulo-operaciones`.

**Eliminado en esta sesión:** `carga-multiple.component.ts/.html/.scss/.spec.ts` borrados
completos, entrada quitada de `OperacionesModule`, import muerto quitado de
`tablero-op.component.ts`. Diagnóstico previo confirmó sin referencias cruzadas
(`OperacionRuntime`/`TarifaBase`/`GrupoTabla` eran copias locales en
`carga-tablero-diario`/`operaciones-table`, no compartidas — ambos componentes fueron, a su
vez, eliminados en una sesión posterior junto con `tablero-diario`, ver "Switch completado").

> El renombre pendiente de `tablero-op.modalCargaMultiple()` (abre `CargaAsignacionComponent`) vive como deuda en la skill `modulo-operaciones`.

### ~~Pendiente — sidebar: apertura/cierre según tamaño de pantalla y navegación~~ — RESUELTO (SB1, Octubre 2026)
`HomeComponent`: dos modos con breakpoint 1600 px (`matchMedia`, se recalcula solo al
cruzar). Ancho: fijo, empuja el contenido, abierto por defecto. Angosto: superpuesto con
fondo (z-index 1045/1040, debajo de los modales), cerrado por defecto, se cierra al navegar
(`NavigationEnd`), con Esc o tocando el fondo. Fuera los listeners de resize (uno tiraba
`TypeError`), `sidebarAbierto` / clase `cerrado`, `<main id="content">`. Texto original:

**Síntoma (Nico, Octubre 2026):** el sidebar "ya no se cierra de forma
automática"; revisar su comportamiento con distintos tamaños de pantalla y
en las distintas pestañas/pantallas. Sin reproducir todavía: falta precisar
en qué ancho y después de qué acción (navegar desde el menú, cambiar el
tamaño de la ventana, cambiar de pestaña del navegador).

**Cómo funciona hoy (relevado del código, sin cambios):**
- El estado vive en `HomeComponent` (`raiz/home`), el shell de TODAS las
  rutas de raiz: `activo: boolean`; el template pone la clase `active`
  cuando `!activo` (nombre invertido: `active` = oculto,
  `#sidebar.active { margin-left: -200px }`).
- Reglas: al iniciar, `activo = window.innerWidth >= 1600`; en CADA evento
  `resize` se vuelve a calcular igual (pisa lo que eligió el usuario con el
  botón); el botón ☰ (`toogleSidebar`) lo invierte.
- **Navegar NO lo cierra:** `HomeComponent` no se recrea al cambiar de
  ruta hija y no escucha eventos del router; los links del menú son
  `routerLink` sin `(click)`. Con ancho < 1600, si se abre con ☰ queda
  abierto en todas las pantallas siguientes hasta cerrarlo a mano o hasta
  un `resize`. Probable explicación del síntoma.
- Es un elemento flex al lado del contenido (empuja, no se superpone): en
  pantallas angostas abierto achica el contenido (tablas anchas como
  tablero-op o Finanzas).
- **Bug:** el resize se escucha DOS veces: `@HostListener('window:resize')`
  (funciona) y `window.addEventListener('resize', this.onResize)` en
  `ngOnInit` SIN bind → en ese listener `this` es `window` y cada resize
  tira `TypeError: this.setInitialSidebarState is not a function` en la
  consola (no rompe el cierre porque el HostListener corre antes).
- Otros: `<body id="content">` anidado dentro del componente (HTML
  inválido); `SidebarComponent.navegar()` (solo el logo) escribe `ruta` en
  localStorage, sin efecto sobre el sidebar; `#menu { height: 93vh }` +
  `sticky-top`; `home.component.css` conserva media queries comentadas.

**Propuesta (a confirmar al encarar):**
1. Dos modos por ancho (breakpoint a definir, hoy 1600): ancho → fijo
   abierto, empuja el contenido (como hoy); angosto → superpuesto
   (offcanvas) cerrado por defecto, con fondo que lo cierra al tocar
   afuera.
2. En modo angosto, cerrarlo al navegar (`Router.events` →
   `NavigationEnd`) y con Esc.
3. Reaccionar solo al CRUZAR el breakpoint (`matchMedia(...).addEventListener('change')`
   o `BreakpointObserver` de CDK, que ya está en el proyecto) en lugar de en
   cada `resize`: así se respeta la elección manual mientras el ancho no
   cambia de lado.
4. Quitar el listener duplicado sin bind; renombrar `activo`/`active` a
   algo explícito (`sidebarAbierto` / clase `cerrado`); `<body>` → `<main>`.
5. Pruebas: ≥ 1600, 1200–1599, 768–1199, < 768; navegar desde el menú;
   abrir/cerrar a mano y redimensionar sin cruzar el breakpoint; volver de
   otra pestaña del navegador; pantallas con tablas anchas.

### ~~Deuda — RaizModule importa los módulos de feature en forma eager~~ — RESUELTO (frente Lazy loading + fechas, Octubre 2026)
Ver "Frente Lazy loading + fechas → Lazy loading" (bundle inicial 8,49 → 1,53 MB). Texto
original:
`RaizModule` importa en forma EAGER casi todos los módulos de feature
(Ajustes, Choferes, Legajos, Proveedores, Liquidacion, Vendedores,
NuevaFacturacion, Reportes; Finanzas salió en el Frente Finanzas), que además se cargan lazy desde
raiz-routing. Efectos: el lazy loading queda anulado (todo va al bundle
inicial: causa probable del budget excedido) y el `RouterModule.forChild`
de cada feature registra sus rutas también en el router de Raiz (hoy no
ganan porque RaizRoutingModule va primero). No se quita a ciegas: hay
dependencias reales vía exports (ej. `MigracionComponent`, declarado en
RaizModule, puede depender de `MigrarDatosComponent`, exportado por
LiquidacionModule). Frente propio: auditar qué usan realmente
HomeComponent / SidebarComponent / MigracionComponent y quitar los imports
eager uno por uno. Detectado en el frente Facturación (F0).

### ~~Pendiente — auditar fechas 'YYYY-MM-DD' vs huso horario en toda la app~~ — RESUELTO (frente Lazy loading + fechas, Octubre 2026)
Ver "Frente Lazy loading + fechas → Fechas" y "Convenciones". Lo que quedó afuera está en
"Deuda — tras el frente Lazy loading + fechas". Texto original:
Averiguar si la inconsistencia de `getPeriodo` se repite en otros lugares.
Relevamiento preliminar por patrón (sin verificar caso por caso):
- `new Date('YYYY-MM-DD').getFullYear()/getMonth()/getDate()` → día
  anterior en Argentina (el 1/1 cae en el año anterior): `excel.service`,
  `liquidaciones-op`, `proforma` (`facturacion-historico` / `-listado` y
  `cuenta-corriente.service` se borraron en el Frente Finanzas). También
  `pdf.service` con `new Date(<fecha>)`.
- `toISOString().split('T')[0]` (o `slice`) sobre una fecha LOCAL → desde
  las 21:00 en Argentina da el día siguiente. 16 archivos, entre ellos
  código vivo: `tablero-asignaciones`, `TableroService`,
  `tablero-calendario`, `InformeOpFactoryService`, `registro-log`,
  `papelera`, `baja-objeto`; además `StorageService` y servicios
  de migración.
- Pipe `date` sobre strings 'YYYY-MM-DD' (muestra el día anterior):
  `informe-liq-nuevo-detalle`, `informe-op-anulados`. En Facturación ya se
  resolvió con `fechaComprobanteLegible`.
- Comparaciones/ordenamientos con `getTime()` no se ven afectados
  (corrimiento parejo).
Criterio a definir: las fechas de negocio son strings 'YYYY-MM-DD' y se
operan como strings o con helpers en hora local (`toISODateString` de
`servicios/fechas/date-range.service.ts` ya usa hora local); no usar
`new Date(string)` ni `toISOString()` para fechas de negocio. Posible util
único en `servicios/fechas/`. Frente propio (decisión R8 del frente
Reportes: la auditoría quedó fuera). Semilla: `shared/utils/periodo.util.ts`
(`periodoDeFecha` toma año y mes del string, sin `Date`), usado por Reportes.

### ~~Deuda — campos legacy de Operacion~~ — RESUELTO (cierre de Tarifas, Octubre 2026)
Fuera de `Operacion`: el campo de datos de Personalizada, el tipo de tarifa de 4
booleanos, `adExtraConcepto` y el espejo `valores`. Marca de eventual:
`datosTarifaEventual !== null`; adicional extra: `op.adExtra` (entrada) →
`valoresNuevos.<lado>.adExtraValor` (salida); única fuente de valores:
`valoresNuevos` (tablero-op, su Excel, la papelera, Reportes y comisiones). Las ops de
demo se limpiaron con la herramienta de `/migracion`; las de Vantruck se traducen con el
método de migración (ver "Checklist — migración de Tarifas a Vantruck").

### ~~Deuda — Excel/PDF~~ — SALDADA (frente Informes, Octubre 2026)
`ExcelService` y `PdfService` se retiraron, con `pdfmake`; todos los informes de la app
salen de `DocumentoTabular` / `LibroTabular` + los renderers de `exportacion/`, por una
fachada por dominio. Con eso quedaron hechos los cuatro puntos que esta entrada pedía: el
logo en una sola copia, el import dinámico sacando de verdad las librerías del bundle
(ninguna ruta las descarga al entrar), el Excel de choferes reescrito y `exceljs` fuera
de `/op`. Ver "Frente Informes Excel/PDF" y, para lo que quedó abierto, "Deuda — tras el
frente Informes Excel/PDF".

### Deuda — integración de callers para bajaOperacion/restaurarOperacion

**Saldada (frente Baja de Operación, Septiembre 2026):** la baja de operación
cerrada desde Liquidación ya tiene camino nuevo (`bajaOperacionCerrada`,
ver "Coordinadores"). El texto de abajo queda como historial. El código
legacy sin callers (`DbFirestoreService.eliminarOperacionEInformes`,
`DbFirestoreService.eliminarInformesPorIdOperacion`,
`TableroService.anularOpEnTablero`, `TableroService.anularOperacionYActualizarTablero`
y `AsignacionService.marcarItemAnulado`) fue eliminado en el bloque C3 de ese frente.

Los coordinadores existen y son atómicos (ver "Coordinadores bajaOperacion / restaurarOperacion
(Operaciones)" más arriba) pero NO tienen caller nuevo todavía. Pendiente:
- Baja de operación paso a paso (liquidaciones-op / tablero-op, lugar exacto a confirmar):
  migrar a `OperacionService.bajaOperacion(op, motivo)`.
- Al migrar ambos callers: evaluar eliminar `TableroService.anularOperacionYActualizarTablero`
  y `DbFirestoreService.eliminarInformesPorIdOperacion` (único caller)
  (eliminados — frente Baja de Operación, C3).
- `editarOperacion` sigue diferido al refactor de Tarifas (sin cambios respecto a la deuda ya
  registrada).
- `tablero-op` ya usa `OperacionService.bajaOperacion` para la baja de operaciones
  abiertas (sesión de migración de tablero-op). Sigue pendiente:
  - Caller de `restaurarOperacion` desde `PapeleraComponent` (sin cambios respecto a
    lo ya registrado).
  - Caller de `bajaOperacion` para operaciones **cerradas** desde el módulo de
    Liquidaciones (hoy la baja de una op cerrada sigue el camino paso a paso legacy,
    lugar exacto a confirmar en esa sesión).
- **Hallazgo (sesión de diseño del frente Log, ago-2026):** mientras `PapeleraComponent`
  siga llamando a `TableroService.altaOperacionYActualizarTablero` /
  `anularOperacionYActualizarTablero` (eliminado — frente Baja de Operación, C3), restaurar y dar de baja una operación generan
  **dos registros de log por una sola acción de usuario**, no uno:
  - Restaurar: `altaOperacionYActualizarTablero` loguea `'ALTA'` directo, y después llama
    a `AsignacionService.reactivarItem`, que loguea su propio `'EDITAR'` (vía
    `registrarLog`).
  - Baja: `StorageService.deleteItemPapelera` loguea `'BAJA'`, y después
    `TableroService.anularOperacionYActualizarTablero` (eliminado — frente Baja de Operación, C3) llama a
    `AsignacionService.marcarItemAnulado` (eliminado — frente Baja de Operación, C3), que loguea su propio `'EDITAR'` — el propio
    comentario del método ya lo señala (línea ~127-130 de `asignacion.service.ts`).
  - Los coordinadores atómicos (`bajaOperacion`/`restaurarOperacion`) YA evitan esto:
    usan las versiones puras `anularItemEnLista`/`reactivarItemEnLista` (sin log
    propio) en vez de `marcarItemAnulado` (eliminado — frente Baja de Operación, C3)/`reactivarItem`. Migrar los callers de arriba
    (`PapeleraComponent` → `restaurarOperacion`; baja paso a paso → `bajaOperacion`)
    elimina el duplicado como efecto colateral — no requiere trabajo aparte.
  - Diferido a propósito al frente de Papelera (no al frente de Log): decisión explícita
    tomada en la sesión de diseño de Log, porque esta migración de callers cae del lado
    "acciones que trabajan con papelera", excluido del nuevo mecanismo de log por
    criterio de esa sesión.

⚠️ **Actualizado (Frente Papelera, Agosto 2026) — parcialmente saldada, NO borrar esta
entrada, sigue habiendo deuda real:**
- `OperacionService.bajaOperacion`/`restaurarOperacion` migraron al mecanismo de
  papelera por referencia (`PapeleraService`) — `restaurarOperacion` cambió de firma,
  de `(logDoc: LogDoc)` a `(idEvento: string)`. El caller nuevo es
  `PapeleraComponent` (`raiz/ajustes/papelera/`, la pantalla NUEVA de este frente,
  no la vieja renombrada `PapeleraLegadoComponent`) — el hallazgo de arriba (doble
  log por restaurar/dar de baja una operación, vía
  `TableroService.altaOperacionYActualizarTablero`/`anularOperacionYActualizarTablero`
  (eliminado — frente Baja de Operación, C3))
  queda resuelto para este caller: `PapeleraComponent` llama directo a
  `restaurarOperacion(idEvento)`, sin pasar por `TableroService`.
  `bajaOperacion`/`restaurarOperacion` ya no dependen de `LogService`/`LogDoc` —
  loguean vía `LogRegistroService.agregarAlBatch` dentro del mismo `commitBatch`.
- **Sigue sin resolver, a propósito, fuera de este frente:** la baja de operación
  **cerrada** desde Liquidaciones (`liquidaciones-op.component.ts` →
  `openModalBaja`/`bajaInformeOp`) sigue en su camino legacy
  (`eliminarOperacionEInformes` (eliminado — frente Baja de Operación, C3) + `TableroService.anularOpEnTablero` (eliminado — frente Baja de Operación, C3) +
  `StorageService.addSimpleLogPapelera`) — NO pasa por `bajaOperacion`. Motivo
  puntual (ver también "Fuera de alcance" del Frente Papelera): esa baja también
  elimina los informes de liquidación, que habría que refactorizar antes de
  poder unificarla con el coordinador atómico — queda para el frente de
  Liquidación. `TableroService.anularOperacionYActualizarTablero` (eliminado — frente Baja de Operación, C3) y
  `DbFirestoreService.eliminarInformesPorIdOperacion` (eliminado — frente Baja de Operación, C3) por lo tanto siguen sin
  eliminarse (siguen intactos, sin caller nuevo agregado en este frente —
  `anularOperacionYActualizarTablero` de hecho quedó sin ningún caller real, ver
  nota en el propio método).
- `editarOperacion` sigue diferido al refactor de Tarifas, sin cambios.

### Deuda — Liquidación (camino InformeLiqNuevo)
- ~~Excel/PDF para `InformeLiqNuevo` y los dos botones "Vista previa"~~ —
  RESUELTO en el Frente Excel/PDF (Septiembre 2026). Ver esa sección y
  "Deuda — Excel/PDF".
- ~~Camino nuevo de Facturación para emitidos~~ — RESUELTO en el Frente
  Facturación (Septiembre 2026): ver/editar emitidos, facturar, desvincular y
  revertir. Ver esa sección y "Deuda — Facturación".
- ~~Cascada de Finanzas sobre `InformeLiqNuevo`~~ — RESUELTO en el Frente
  Finanzas (saldos en `valoresFinancieros`, cuentas calculadas al consultar;
  editar un emitido respeta neto ≥ 0 con compensaciones).
- ~~Reportes: ids NaN en los resúmenes por entidad~~ — RESUELTO en el Frente
  Reportes (`resumenesOp`).
- ~~`revertirInformeLiq` (camino viejo) no restaura `bloqueadoPorContraparte`~~ y
  ~~retirar el camino viejo (LiquidacionesOp, Proforma, LiquidacionService,
  LiquidacionBuilderService, rutas comentadas en liquidacion-routing y
  LiqGral)~~ — RESUELTO en el frente Lazy loading + fechas (LR1): no tenía ruta
  ni consumidores vivos. ~~Se quedan el Registro viejo y la Papelera legado
  (frente Ajustes).~~ Hoy (2026-11-04): la Papelera legado se eliminó
  (`30526b9`); el Registro viejo (`RegistroComponent`) sigue, como histórico
  congelado de `logs`, sin pestaña en Ajustes (deuda en CLAUDE.md).
- ~~InformeVenta (comisiones) quedan huérfanos al dar de baja una operación
  cerrada~~ — RESUELTO en el Frente Vendedores (`comisionesVenta`).
- ~~Resúmenes: mes corrido por huso horario~~ — RESUELTO en el Frente
  Reportes (`periodoDeFecha`).
- ~~Pantallas viejas que leen por `InformeOpService.obtenerPorIdsOperacion`~~
  — RESUELTO: el método y `proforma` se borraron en el frente Lazy loading +
  fechas (LR1 / LR1b).

---

## Finanzas: se cierra el camino de reversión de un InformeLiq emitido (Noviembre 2026)

`20c190e`. Tres cambios en `revertirEmitido` y en el informe descargado, y una deuda
corregida.
- **Guarda defensiva en `revertirEmitido`:** chequea `totalAjustado` junto a `totalCobrado`,
  con la misma condición y el mismo mensaje que `desvincularFactura`. Hoy es inalcanzable,
  porque un ajuste sólo se imputa a un informe `'facturado'` (`validarDocumentoImputable`) y
  la única salida de ese estado ya exige `totalAjustado === 0`. Va igual porque si el
  invariante se rompe no hay vuelta atrás. Sin test.
- **Compensación contada dos veces:** `revertirEmitido` liberaba las compensaciones con
  `quitarCompensacion` pero dejaba `totalCompensado` como estaba. Ahora
  `valoresFinancierosRevertido` recalcula en la misma transacción. `total` no cambia,
  `totalCompensado` pasa a 0 y `saldo` queda igual a `total`, no en 0, para que se siga
  cumpliendo `saldo = total - compensado - cobrado - ajustado`. `compensaciones` y los
  valores de la emisión quedan intactos. En demo el único revertido ya tenía
  `totalCompensado` en 0.
- **El revertido no suma en el informe descargado:** la fila de totales de la hoja
  Comprobantes sumaba también los revertidos. El revertido sigue listado pero no aporta,
  según `informeLiqAportaATotales`, una tabla sobre los cinco estados donde sólo `emitido` y
  `facturado` suman. Con alguna fila que no aporta, el total pasa a "Total vigentes" y una
  nota al pie nombra los estados excluidos. 3 tests nuevos (36 en total).
- **Deuda corregida:** "`revertirEmitido` no chequea `totalAjustado`" describía un escenario
  imposible y se sacó. La reemplaza "el ajuste atrapado", con su restricción para la
  migración: los ajustes de `'apertura'` se imputan sobre informes `'facturado'` (anotada en
  `modulo-finanzas`, `migracion-vantruck` y CLAUDE.md).
- Agrega `docs/auditorias/reversion-informe-liq-emitido-y-ajustes.md`.

## Activar/desactivar queda en el log; la visibilidad escribe parcial (Noviembre 2026)

`ca16b78`. Dos gestos que mutaban sin dejar rastro se deciden en sentidos opuestos, cada
uno por un motivo. `activo` decide quién puede ser asignado, así que se registra. `visible`
es una preferencia de presentación, así que no.
- **`ActivacionEntidadService` (nuevo):** sin estado ni listener, con un método
  parametrizado por colección. Escribe sólo `{ activo }` y pone la entrada de log en el
  mismo batch. Si falla, registra el error y devuelve `Resultado` sin tirar. La acción es
  `EDITAR`, no `BAJA`/`RESTAURAR`, porque para estas entidades `BAJA` ya es la baja con
  papelera. Se borró el TODO del modal que proponía `'INTERNA'`.
- **La visibilidad tenía tres defectos:**
  - escribía el documento entero, con `idCliente`/`idChofer`/`idProveedor`; ahora escribe
    sólo `{ visible }` por `updateConResultado`;
  - mutaba el objeto que emite el BehaviorSubject; ahora el modal clona al abrirse y
    revierte el clon si falla;
  - tragaba el error en un `console.log`; ahora el error le llega al usuario.
- **`LegajoService.toggleVisibilidad`:** quedó sin callers y se borró, con su log.
- **Consecuencia:** `StorageService.updateItem` quedó sin callers.
- **Relevado en demo:** 1 de 61 choferes tiene `idChofer` guardado. No se limpió; quedó
  anotado en `migracion-vantruck`.
- **Documentación:** en `subsistema-log` hay una sección nueva, "Asimetría activo /
  visible", para que la diferencia no se lea como un olvido.

## Eliminación de la Papelera legado y del log viejo (Noviembre 2026)

`30526b9`. Sale el camino de **escritura** de `logs` y la restauración legada; el de lectura
se conserva.
- **Eliminados:** `PapeleraLegadoComponent` (ruta `ajustes/papelera-legado`, pestaña `tab5`),
  `ObjetoPapeleraComponent`, `TableroService` completo, `LogService` completo (con la interfaz
  `LogDoc`), `AsignacionService.reactivarItem` y su `registrarLog`, los miembros de
  `StorageService` que sólo usaban ellos (`addItem`, `deleteItem`, `updateItem`,
  `controlLog`, `users$`, `clientes$`, `choferes$`, entre otros) y cinco métodos de
  `DbFirestoreService` sin caller.
- **Motivo:** el camino legado restauraba peor que `restaurarOperacion` (escrituras sueltas,
  sin atomicidad, dejaba la operación con los campos del cierre) y era el último escritor de
  `logs`.
- **Conservado:** `RegistroComponent`, histórico congelado de `logs` (lectura por
  `DbFirestoreService`), y las colecciones `logs` y `papelera` en Firestore, intactas.
- Bundle inicial 1.525.476 → 1.520.653 B; chunk de Ajustes 103,20 → 64,47 kB.

## `logs` y `papelera` congeladas en firestore.rules (Noviembre 2026)

`beb4d26`. Bucket nuevo `historicoSoloLectura` en `permitido()`: leen `dev`, `admin`, `user`
y `demo`; ninguna escritura para nadie, `dev` incluido, para que una escritura remanente
falle visible. Separado de `legacySoloLectura`, que deja leer a cualquier rol autenticado.
Los buckets `logs` y `papelera` siguen existiendo para `registroLog`, `papeleraEventos` y
`objetosEliminados`. Verificado con `functions/test-historico-rules.mjs` (100/100) contra el
emulador. Sin desplegar.

## Frente remanente de StorageService (Noviembre 2026)

Elimina el store central viejo por completo. Auditoría:
`docs/auditorias/remanente-storage-service-localstorage-y-arranque.md`.
- **SS1 (en `aa3de7a`) — nombre de usuario en un solo lugar.** `UsuariosConsultaService`
  (`servicios/gestion-usuarios/`) reemplaza la caché de `/users` en `localStorage` (que se
  pisaba con deltas del listener, excluía a los `dev` y no se poblaba para `demo`) y las tres
  copias de `getUsuario` de Registro, Registro Log y Papelera. Lectura puntual en memoria,
  sólo `dev`/`admin`, por uid y cayendo a email. Reusa
  `GestionUsuariosService.obtenerUsuarios` (sin filtro por rol). Spec nuevo: 9 tests.
- **SS2 (`60c9a59`) — tres hilos muertos y el servicio.** Sale `clearAllLocalStorage` (login y
  logout): las preferencias de `tablero-op` e `informe-op-listado` sobreviven y desaparece el
  bug entre pestañas. Sale la clave `ruta` y `SidebarComponent.navegar`: el logo del sidebar
  ahora navega a `/op`. Sale `proveedores$` de `ModalVehiculoComponent`. Borrados
  `StorageService` y `DbFirestoreService.getAllColectionUsers`. `CargaComponent` sin
  `initializerAdmin` ni campos sin uso (la espera de 3 s queda).
- **SS3 — documentación.** Barrido de los símbolos muertos sobre código comentado, CLAUDE.md,
  skills y `docs/`; secuencia de arranque documentada en CLAUDE.md; convención nueva de notas
  fechadas en auditorías superadas (`docs/README.md`), aplicada a cuatro auditorías.
- **Deuda nueva** (CLAUDE.md → "Deuda abierta"): la sesión sobrevive a la pantalla de login
  (decidir antes del corte a Vantruck), preferencias de UI compartidas entre usuarios del
  mismo navegador, `/carga` sin propósito claro, la pestaña "Registro" comentada, el criterio
  de acceso de `demo` a Ajustes y tres módulos de `permitido()` sin equivalente en
  `ModuloReglas`.

## Frente cierre de operaciones en lote (Noviembre 2026)

`4c7c672`–`ae272f9` y el cierre documental. Una sola entrada para todo el frente, no una por
commit (ver la deuda "CHANGELOG con huecos" en CLAUDE.md). Auditoría:
`docs/auditorias/cierre-de-operacion.md`; diseño y registro por bloque:
`docs/disenos/cierre-en-lote.md`.
- **Cierre en lote desde `tablero-op`.** "Cerrar en lote" → selección (preselecciona las
  marcadas, tope de 100) → revisión en cuatro grupos (se cierran marcadas, se cierran sin
  marcar con tilde propio, no se pueden cerrar con su motivo, abiertas sin marcar no
  seleccionadas). La ejecución es en serie, con una llamada a `cerrarOperacion` por operación,
  progreso, Detener, corte a tres fallas seguidas y resultado por operación. No reimplementa el
  cierre: cada cierre es el del coordinador, con su CERRAR en el Registro.
- **La marca `listaParaCerrar`:** el usuario declara que una abierta está lista, con la
  bandera de la fila o con el interruptor del modal de detalle. Se borra cuando cambian los
  valores (salvo un cambio sólo de documentación) y al restaurar.
- **`cerrarOperacion` endurecido** (bloque 1):
  - recalcula y compara con lo guardado;
  - rechaza km y multiplicadores que no son números;
  - no muta el objeto recibido;
  - registra todo rechazo;
  - exige una base y rechaza si la operación cambió en el medio, en vez de pisar la edición.
- **`editarOperacion` transaccional** (bloque 2): relee, rechaza si cambió el ciclo o si otro
  gesto cambió algún campo, toma del documento lo que no administra y devuelve `Resultado`
  siempre. Un chequeo de tipos obliga a clasificar todo campo nuevo de `Operacion`.
- **`puedeCerrar`** del tablero compara contra `estado.ciclo`, no contra la etiqueta.
- **Medición de contención en demo:**
  - un lote de 100 sobre un mes tardó 61,8 s, sin esperas ni degradación;
  - dos lotes de 50 en paralelo sobre el mismo mes cerraron todo, con esperas de segundos al
    principio que absorbieron los reintentos del SDK.
  
  Justifica el tope de 100 y que no haya pausa entre cierres ni bloqueo entre pestañas.
- **Deuda nueva** (CLAUDE.md → "Deuda abierta"):
  - tipar el rechazo del coordinador (dos lotes sobre selecciones superpuestas pueden cortar
    con un diagnóstico equivocado);
  - el evento "se cerraron N operaciones" para cuando exista la capa de eventos;
  - los mensajes de 1.1 sin decidir;
  - que la herramienta de recálculo de tarifas borre la marca;
  - el cierre todavía escribe campos que no posee (arreglo de fondo: desacoplar guardar de
    cerrar en el modal).

**Verificación:** por bloque, los cuatro pasos del hook (esRol, `tsc`, `test:ci`, `build:demo`)
y pruebas manuales en demo con `admin`, `user` y `demo`. Quedan en demo 200 operaciones de
marzo de 2026 cerradas por la medición. Si se limpian, después hay que correr el Recálculo de
resúmenes.

## Frente vigencia de tarifas y recálculo (Noviembre 2026)

`2545d10`–`807fac8` y el cierre documental. Una sola entrada para todo el frente, con el mismo
criterio que el del cierre en lote. Auditoría: `docs/auditorias/vigencia-de-tarifas-y-recalculo.md`;
diseño y registro por bloque: `docs/disenos/vigencia-de-tarifas-y-recalculo.md`.
- **Tres conceptos de la vigencia** (bloque 1): cabeza del linaje (sobre qué se encadena),
  vigente hoy (qué se muestra) y vigente a una fecha (el motor). `fecha` es obligatoria en los
  getters de vigencia. Las pantallas de Tarifas, la ficha y el modal de vehículo muestran la
  vigente hoy, con la marca "Programada desde" cuando la cabeza todavía no rige; el tablero y
  la carga de asignaciones toman las categorías de la General vigente a su fecha.
- **Guarda de fecha estricta:** una versión nueva rige desde el día siguiente a la cabeza, en
  la transacción y en los cuatro forms. La baja de una cabeza programada se rechaza. El input
  de `vigenciaDesde` pasa de `dev` a `tarifas.editar`, precargado con `max(hoy, mínima)`.
- **La Especial copia de la General que rige en su fecha:** con la fecha primero en el form;
  si cambia y rige otra General, rearma sin preguntar o con confirmación si hay valores
  cargados.
- **La edición de un InformeOp, endurecida** (bloque 2): el cálculo sale del componente a
  `EdicionInformeOpService.calcular`; `InformeOpService.editar` pasa a ser transaccional, con
  relectura, rechazo ante una edición concurrente y guardas de estado; la operación se escribe
  parcial (`CAMPOS_DE_LA_EDICION_DE_INFORME_OP`); el `totalContraParte` del InformeLiq de la
  contraparte se actualiza con `increment`; una excepción del armado vuelve como error; sin el
  punto doble en "Error al guardar la edición".
- **El recálculo por vigencia** (bloques 3 y 4): `OperacionService.recalcularPorVigencia`
  alinea una operación con el linaje desde una fecha (abierta: escritura parcial y la marca en
  `null`; cerrada: el camino de la edición de un InformeOp, con lo releído y una entrada de log
  por operación); `RecalculoVigenciaService` calcula el alcance y ejecuta en tandas; el panel
  se abre al guardar una versión o desde "Operaciones desalineadas". Reemplaza la herramienta
  de `main` (`98edb35`), que no se porta. Detener del panel y del cierre en lote, fijo arriba.
- **Medición de la tanda en demo:** 209 operaciones (120 abiertas, 89 cerradas); 100 abiertas
  en 20,8 s, cerradas a 0,50 s de promedio (unos 50 s por tanda de 100). Fija
  `TAMANIO_TANDA` = 100, sin pausa entre operaciones.
- **Deuda nueva** (CLAUDE.md → "Deuda abierta"): corregir la cabeza del linaje, cancelar una
  versión programada, la documentación de una cerrada que desincroniza los agregados, y el
  editor de InformeOp que pisa un cambio concurrente de `observacionInforme`. Sale, saldada,
  la herramienta de recálculo de tarifas.

**Verificación:** por bloque, los cuatro pasos del hook y pruebas manuales en demo con `dev`,
`admin` y `user`. Quedan en demo versiones de prueba que cambian números (las de Gemez SA, la de
TASA-GBA y la General del 1 % desde el 21/11) y 209 operaciones del generador del 21/11 al 24/11;
detalle en el punto 8 de la spec.

## Frente compensaciones fuera de las liquidaciones (Diciembre 2026)

Una sola entrada para todo el frente, no una por commit (ver la deuda "CHANGELOG con huecos" en
CLAUDE.md). Relevamiento: `docs/auditorias/compensaciones-fuera-de-liquidacion.md`; diseño,
decisiones CF-1 a CF-13 y registro por bloque:
`docs/disenos/compensaciones-fuera-de-liquidacion.md`. Siete commits sobre seis bloques (B4 se
desdobló).

Revierte FC1 / FC1b / FC2 del frente Finanzas, por devolución del cliente: el `InformeLiq` tiene
que ser un registro inalterable de lo que factura la app y coincidir con las facturas reales.
Los ajustes de la operación logística siguen; las compensaciones salen.

- **La compensación deja de ser un gesto de Liquidación.** El anticipo se aplica desde Finanzas
  con *Imputar saldo* (`origen: 'saldo'`) sobre un informe `'facturado'`, que es el camino que ya
  existía. **`validarDocumentoImputable` no se tocó**: el usuario confirmó que el anticipo se
  descuenta al pagar la factura, así que no hubo que abrir la imputación sobre un `'emitido'` —
  que era el único escenario en que el frente se volvía una revisión del contrato con Finanzas.
- **La liquidación impresa muestra el total.** Salen del pie las líneas de compensación y el
  "Neto a cobrar / a pagar", y de `LineaPieDoc` los dos tipos que sólo ese pie emitía.
- **La factura valida contra el total como única base.** Muere la validación de FC2 contra el
  total *o* el neto. El `InformeLiq` queda **pre-fiscal, con un solo importe**: su `total` es la
  base imponible, porque los informes son todos sin IVA. Eso es lo que hace posible el frente
  futuro de más de una factura por liquidación con razones sociales distintas.
- **El modelo sale entero:** `InformeLiqNuevo.compensaciones`, `CompensacionLiq`,
  `ValoresLiq.totalCompensaciones`, `ValoresLiq.neto`, `ValoresFinancierosLiq.totalCompensado`,
  `'compensacion'` de `OrigenImputacionFin`, y `compensacion.util.ts` borrado. El invariante del
  saldo queda en `total − totalCobrado − totalAjustado`.
- **`neto` se borra en vez de quedar en cero.** El frente de factura A/C va a necesitar un `neto`
  que signifique base imponible; dejar un campo con ese nombre significando "total −
  compensaciones" era una trampa para ese frente.
- **Se preservó una guarda que estaba escondida.** `errorNeto` (F30) era, de hecho, el único
  rechazo de un total de liquidación negativo —con `totalCompensaciones` en cero su condición
  degenera en `total < 0`, y un ajuste negativo mayor que el valor de las operaciones produce ese
  caso—. Se reemplazó por `errorTotalLiq` en `finanzas.util.ts` **antes** de retirar nada, y las
  dos réplicas de UI que copiaban la condición en línea pasaron a llamarla.
- **La rama de compensación de `validarAnulable` se retiró junto con el bug latente que tapaba.**
  `reversionesDe` agrupa por documento sin distinguir el origen, y la compensación era el único
  caso en que una imputación de un cobro o un pago sobre un `informeLiq` alimentaba un acumulado
  distinto de `totalCobrado`. Sin ella queda correcta por construcción; no se le agregó
  discriminación por origen a propósito.
- **F23 se conserva.** El aviso del modal de ajustes sigue avisando sin bloquear, con el destino
  reescrito. En `main` el anticipo entraba exactamente por ese renglón —y bajaba el total—, así
  que sin el aviso el camino viejo queda disponible, ahora con un riesgo peor: doble descuento.
- **Los generadores de demo:** el retiro salió del Generador de circuito (que era el que
  compensaba) y la reproducción entró en el **Generador de cobros**, modo Cobros y pagos, que es
  el que paga. Antes de cobrar o pagar una factura imputa los anticipos de esa entidad y cobra o
  paga el resto. Tres reglas: sólo anticipos con fecha ≤ la del cobro, sólo concepto anticipo o
  préstamo, y sólo sobre una factura que se salda en esa corrida. **Limitación conocida:** la
  imputación queda fechada hoy, porque `imputarSaldo` fecha con `new Date()`; no se le agregó un
  parámetro de fecha a propósito, para no habilitar una imputación retrodatada en producción.
- **Restricción nueva para la migración**, registrada en la skill `migracion-vantruck`: en
  Vantruck los anticipos se cargan como renglón de ajuste, que **baja el total**, así que las
  liquidaciones históricas ya los tienen neteados adentro y la apertura de saldos no puede
  volver a cargarlos como movimientos con `sinImputar`.

**Verificación.** El procedimiento de la foto de no regresión de las cuentas (leer el diff línea
por línea y justificar cada una contra cinco categorías) en el único bloque que la mueve; cinco
mutaciones; y dos pasadas manuales en demo, incluida la prueba de un ajuste negativo mayor que el
total en los cuatro orquestadores, que es lo único que distingue cuatro guardas bien puestas de
cuatro mal puestas. Al cierre: 742 tests en verde y la regeneración del paso de imputación sobre
demo (13 imputaciones por $ 2.456.000).

**Tres lagunas de cobertura anteriores al frente** que dejaron a la vista las mutaciones, ahora
en la deuda abierta de CLAUDE.md: la cadena de fórmulas de `ExcelTabularService`, el orden
intradía del Mayor y el invariante del saldo escrito dos veces.

## Frente tipos de factura y validación (Diciembre 2026)

`ff243842`–`c4cb46e0` más B8 (el generador y el cierre documental). Una sola entrada para todo
el frente, con el mismo criterio que el del cierre en lote. Diseño, decisiones TF-1 a TF-23 y
registro por bloque: `docs/disenos/tipos-de-factura-y-validacion.md`. El plan tenía ocho
bloques y se ejecutaron catorce: B2b, B3b, B4b y B7b salieron de hallazgos de la ejecución, y
B5 se partió en la maquinaria (B5a) y el gesto (B5b).

Precondición que dejó el frente compensaciones: con el `InformeLiq` pre-fiscal (su `total` es
la base imponible), **toda factura A se vinculaba con `importeOk` en falso**, justo en el caso
que la señal tenía que detectar.

- **La red primero** (B1, B2b): 58 casos sobre `factura-electronica.util`, que no tenía
  ninguno, con dos marcados "COMPORTAMIENTO ACTUAL" que el frente dio vuelta después; y spec
  propio para `sumaDeValores` y `rechazoTotales`, con las facturas reales de YPF y Pan American.
- **El catálogo fiscal compartido** (B2): `interfaces/valores-fiscales.ts` y
  `valores-fiscales.util.ts`, que Facturación usa sin importar el comprobante externo.
- **Perfiles de facturación** (B3): una entidad puede facturar con más de una razón social,
  cada una con su CUIT y su condición de IVA (`perfilesFacturacion` en Cliente, Chofer y
  Proveedor, editor compartido). Desde la vinculación se puede agregar uno
  (`agregarPerfilFacturacion`).
- **`FacturaLiq`, unión discriminada por `origen`** (B4): `'qr'`, `'manual'` y
  `'sinComprobante'`, con el bloque fiscal declarado, el perfil congelado y un tercer eje de
  validación, `tipoOk`. **`TIPOS_COMPROBANTE` reconciliado con la tabla oficial de ARCA** (B4b):
  41 entradas, factura de crédito MiPyME en 201-213 y la familia 51-55.
- **La declaración y el invariante** (B5a, B5b): al vincular, el usuario declara tipo, perfil y
  bloque fiscal; la expectativa del tipo sale del perfil o de la condición fiscal, no del QR.
  `importeOk` pasa a ser el invariante `base + Σ impuestos = importe` (más estricto: medio
  centavo de tolerancia, la única del proyecto). `cuitOk` compara contra el perfil y **la
  ausencia de expectativa no es discrepancia** (TF-21). Nada bloquea: las discrepancias se
  confirman y quedan registradas (D8).
- **`valoresFinancieros.total` es el total facturado** (TF-6): con una A, el saldo incluye el
  IVA. `valores.total` sigue siendo la base. Ningún lector de Finanzas cambió.
- **Carga manual y "sin comprobante"** (B6): `vincularFacturaManual` para un QR ilegible o no
  conforme (la A de YPF trae un QR de dos campos), con CUIT validados por módulo 11 y la misma
  clave de unicidad que daría el QR; y `facturarSinComprobante`, que lleva el informe a
  `'facturado'` sin estado nuevo. **`'facturado'` se redefine como "cerrado para Finanzas"**
  (TF-10). Cuando el QR no valida, el modal muestra el texto detectado en vez del `console.log`.
- **La exhibición** (B7): el comprobante se ve en la cuenta de la entidad, su Excel y PDF y los
  modales de Finanzas; la carga manual se distingue ("cargada a mano"); cada CUIT dice de quién
  es. Primer partial de estilos compartido, `shared/estilos/_formulario.scss`.
- **El Mayor fecha el IVA en la factura** (B7b, TF-23): la emisión lleva la base y los
  impuestos van en su propio renglón a la fecha de la factura, así el renglón de emisión no se
  mueve al vincular ni al desvincular. Cerró de paso la deuda del orden intradía del Mayor.
- **El generador de circuito factura como un usuario** (B8, TF-17): letra por perfil o
  condición fiscal, importe por tratamiento con una línea de IVA al 21 %, perfiles de prueba
  (un cliente con dos razones sociales) y los tres orígenes. Las A generadas quedan con
  `importeOk: true` porque el invariante cierra, no porque el importe sea la base.

**Verificación.** Por bloque: `tsc` app y spec en 0, `ngc` sin errores nuevos, `test:ci` y
`build:demo` sin advertencias nuevas ni cambio del bundle inicial (1,53 MB); mutaciones
restauradas con `cp` y la suite en verde entre una y otra; la foto de no regresión de las
cuentas recapturada en dos pasos con el diff revisado en B7 y B7b. Suite: 742 → 1024. Pruebas
manuales en demo por bloque.

**Deuda nueva** (CLAUDE.md → "Deuda abierta"): `editarInformeOp` sin transacción, junto con el
`estadoFinanciero` que no escribe; el fixture L3 de las cuentas, que viola el invariante del
saldo; el alta de una entidad pisa un perfil agregado desde Facturación; dos validadores de
CUIT con el mismo nombre; `jsQR` lee un solo código por imagen; el editor de líneas de impuesto
existe dos veces.

## Frente editarInformeOp en transacción (Diciembre 2026)

`efd32999`–`c2e4fa4c` más B7 (el cierre documental). Una sola entrada para todo el frente, con
el criterio del cierre en lote. Diseño, decisiones EIL-1 a EIL-12 y registro por bloque:
`docs/disenos/editar-informe-op-en-liquidacion.md`; relevamiento:
`docs/auditorias/editar-informe-op-en-liquidacion.md`. Salda la deuda "`editarInformeOp`: la
migración a transacción que quedó sin terminar", que había dejado el frente tipos de factura.

El gesto es editar un InformeOp que está dentro de una liquidación en `'borrador'` o
`'emitido'` (`InformeLiqService.editarInformeOp`). Era el último de su familia que escribía
desde una lectura previa con `commitBatch`, con dos síntomas: una factura con IVA vinculada con
el editor abierto perdía el IVA del saldo, y `estadoFinanciero` no se actualizaba al mover el
total.

- **El gesto es transaccional, con cinco guardas sobre lo releído** (B3b): el InformeOp sigue
  en la liquidación (G1), sigue apuntando a la misma (G2, guarda nueva), la liquidación sigue en
  `'borrador'`/`'emitido'` (G3), la operación no cambió (G4) y la contraparte sigue en el estado
  de su modo de escritura (G5), en ese orden. **Siete mensajes propios**, con "no se guardó
  nada" y una rama para la liquidación que se facturó, que dice cómo salir. Un rechazo no lanza:
  vuelve con su texto y pasa una vez por `registrarError`. El caller recarga el detalle también
  después de un rechazo (B4).
- **`estadoFinanciero` derivado sólo a partir de `'emitido'`** (EIL-8): en un emitido, con los
  mismos dos argumentos que `editarDatos`; en un borrador no se escribe, porque ahí es un literal
  que deriva `emitirBorrador`. Un documento sin el campo se tolera (EIL-9).
- **Los campos de la máquina de estados, del releído** (B2, EIL-5):
  `CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO` (`estado`, `idInfLiq`,
  `bloqueadoPorContraparte`) y `tomarDelInformeReleido`, en `cierre-op.util.ts`. Sin esto, un
  borrador emitido con el editor abierto dejaba su InformeOp en `'proforma'` y la liquidación
  no se podía revertir.
- **La regla de la contraparte, compartida** (B1): `syncEsperadoContraparte` y
  `mensajeContraparteCambio` salen de `InformeOpService.rechazoEdicion` a `cierre-op.util.ts`, y
  los dos gestos de edición la llaman. El texto no cambió ni un carácter.
- **Un doble en memoria que no finge los `increment`** (B3a): el de
  `informe-liq.service.editar-informe-op.spec.ts`, validado con sus propios casos antes de
  juzgar nada. Detecta el `FieldValue` antes de clonar, no lo aplica, lo anota y lanza donde
  Firestore lanzaría; B3a midió que `structuredClone(increment(5))` no lanza y devuelve un objeto
  plano con el operando en una propiedad minificada.
- **`InformeLiqService` ya no usa `commitBatch` en ningún lado.**

**Verificación.** Por bloque: `tsc` app y spec en 0, `test:ci` y `build:demo` en verde;
mutaciones restauradas con `cp` y la suite en verde entre una y otra. B5 barrió el gesto con 15
mutaciones: mordieron todas salvo una equivalente por construcción, y el barrido agregó el caso
en que G1 es la única red. Suite: 1024 → 1071. Las tres pruebas manuales de §4.3 (la carrera de
la factura con IVA, el `estadoFinanciero` en las dos direcciones y emitir con el editor abierto)
pasaron en demo el 10/12/2026.

**Deuda nueva** (CLAUDE.md → "Deuda abierta"): los dobles en memoria anteriores al frente tratan
mal los `increment`; `InformeOpNuevo` no tiene chequeo de clasificación de campos. La deuda de
`observacionInforme` sigue abierta, con su alcance acotado en este caller. Corregido de paso: la
nota de que ningún spec recorre los orquestadores de `errorTotalLiq` (hoy uno de cuatro).

## Frente base tipográfica (Diciembre 2026)

`729e982b`–`725b9cce` (B1 a B7) y el cierre documental (B8). Una sola entrada para todo el
frente, no una por bloque. Diseño y registro por bloque: `docs/disenos/base-tipografica.md`.
- **El movimiento de fondo: separar la perilla del texto de la unidad de longitud.**
  `html { font-size: 60% }` hacía dos trabajos: fijar el tamaño del texto y ser la unidad de
  longitud de toda la app. Como el texto quedaba en 9,6 px, cada componente que quiso leerse
  normal se subió el tamaño en su propia hoja (`1.3rem`, `1.2rem`, `1.5rem`…).
  - La raíz quedó **sólo como unidad de longitud** y no se normaliza: los `rem` de Bootstrap
    y los de layout no se movieron.
  - El texto pasó a una sola perilla, `--bs-body-font-size: 1.3rem` (12,48 px), que leen `body`
    y `#content`.
  - Las reglas globales que reponen los tamaños de Bootstrap (controles, botones y sus
    variantes `-sm`/`-lg`, encabezados, `.fs-*` y las trece familias del barrido completo)
    están en `em` y acotadas a `:where(#content, .modal)`: no tocan el sidebar ni las pantallas
    fuera de `HomeComponent`.
  - Las hojas de componente escriben tamaños en `em`, sólo para acentos con intención (una
    tarjeta, un total, una pestaña, un badge). Las reglas sobre familias enteras de elementos
    y los `:host` con `font-size` se borraron y heredan la base.
- **El mixin `tipografia-formulario` se retiró** (B5a, con `shared/estilos/_formulario.scss`).
  Era el camino que proponía la deuda "Tamaños de letra copiados por componente", y cubría
  sólo una quinta parte de las declaraciones copiadas.
- **Decisiones que quedan como criterio** (TP-1 a TP-20 en el diseño): la escala de
  encabezados sin RFS, la convención de badges (`0.75em` en filas y celdas, `1em` para un
  indicador suelto, excepciones con motivo) y TP-20 (un formulario que edita un registro
  muestra sus controles `-sm` al tamaño base; una tabla que edita muchas filas los deja
  chicos).
- **Resultado medido** (`src/app` sin el login, que está en `px` y fuera de alcance):
  - el cuerpo de las pantallas pasó de 9,6 a 12,48 px;
  - las declaraciones de `font-size` bajaron de 235 a 66;
  - las de `rem`, de 209 a 6: tres del sidebar, fuera de la base, y tres de íconos (los dos
    `btn-close` de `operacion-detalle-general` y el indicador de orden de `tablero-op`);
  - `1.3rem` pasó de 42 hojas a ninguna;
  - las once islas `:host` con tamaño propio se disolvieron.
- **Verificación:** por bloque, el hook (esRol, `tsc`, `test:ci`, `build:demo`) y la
  comparación del bundle contra el bloque anterior; las tandas que no debían cambiar nada (B4a,
  B4b y siete de las once islas de B7) se compararon contra una captura previa. La revisión
  visual la hizo Nico, en escritorio y a 1366 px, el ancho mínimo soportado.
- **Correcciones de paso:** la skill `lazy-loading-y-fechas` (el `<h1>` de `index.html` ya
  no manda dentro de las pantallas), el comentario de los flotantes de `styles.scss` (son
  código muerto y Bootstrap no los monta en `body` por defecto) y el del `(click)` en el host
  de los `app-btn-*` (39 llamados, no ~95).
- **Deuda nueva** (CLAUDE.md → "Deuda abierta"), ninguna tipográfica:
  - importes sin cifras tabulares;
  - layout de escritorio: el fondo que no acompaña al scroll horizontal, 1024 px sin
    soporte, las columnas de texto de `tablero-op` y la `.botonera` de ancho fijo;
  - Poppins cargada desde la hoja de `HomeComponent`, por la red, sin llegar al login;
  - la bandera "lista para cerrar" sin respuesta inmediata;
  - `liq-gral` redefine `.invisible`.

## Frente UX de escritorio (Diciembre 2026)

`d6474078`–`a6d646ea` (UX1 a UX6), la spec y su cierre documental. Una sola entrada para todo
el frente, no una por bloque. Auditoría: `docs/auditorias/ux-numeros-anchos-y-respuesta.md`;
diseño y registro por decisión: `docs/disenos/ux-numeros-anchos-y-respuesta.md`.
- **UX-1, Poppins retirada.** La app no declara familia, a propósito: gobierna
  `--bs-body-font-family` de Bootstrap, el stack del sistema. Se fueron el `@import` de Google
  Fonts y la familia de `#content`. Poppins alcanzaba mucho menos de lo que se creía: no llegaba
  al sidebar, a los modales, a SweetAlert2, al login ni a las celdas de número. Cargarla bien la
  habría extendido a lugares donde nunca estuvo, y sus dígitos proporcionales dejaban inerte al
  bloque siguiente. Sin perilla de familia: tendría el mismo valor que Bootstrap.
- **UX-2, cifras tabulares en `body`.** Una sola declaración heredada, más una regla que les
  devuelve la herencia a los controles de formulario. Alcanza a todo dígito, no sólo a los
  importes.
- **UX-3, retiro de las 69 declaraciones redundantes:** 45 de `tabular-nums` y 24 de `"Inter"`
  (que nunca se cargó), 9 reglas que quedaban vacías y una hoja. Censo primero y aplicación
  después, con una predicción de bytes: los chunks encogieron 3037 contra 3041. Los 4 de
  diferencia son de Angular, que con una hoja vacía deja de emitir `styles` y emite
  `encapsulation: 2`.
- **UX-4, truncado con tooltip en `tablero-op`.** Todas las celdas de datos truncan con elipsis
  y `title`, que es el patrón de `TablaGenericaComponent`. Los importes también, porque sin
  espacio desbordaban sobre la columna vecina. La política del tooltip vive en
  `TableroOpComponent.tituloCelda`.
- **UX-5, spinner en la bandera "lista para cerrar".** La demora era el viaje al servidor, porque
  Firestore no aplica compensación de latencia a las transacciones. Se resolvió con un spinner y
  no con estado optimista, y la transacción queda. El estado en vuelo se libera en un `finally`.
- **UX-6, `nowrap` en los importes de los tops de Resumen de Finanzas.** Es un seguro, no una
  corrección: desde UX-1 ya no partían. De paso quedó claro que el caso testigo de la deuda vieja
  señalaba la tabla equivocada.
- **Medición posterior del supuesto de UX-2:** con `tabular-nums`, Segoe UI iguala los dígitos en
  los cinco pesos. Sin la propiedad ya es tabular en 400 y 700, pero no en 300, 500 ni 600, así
  que la declaración global no es redundante.
- **Salió del frente hacia el de 1024 px:** el fondo que no acompaña al scroll horizontal. Las
  pantallas con wrapper propio son inmunes; las que scrollean el documento son las mismas tablas
  de Finanzas que desbordan a 1024. Truncar en `TablaListadoComponent` queda como frente propio.
- **Deuda nueva** (CLAUDE.md → "Deuda abierta"):
  - `OpRow` con `[key: string]: any`, cruzada con las preferencias de `localStorage`;
  - `alternarMarca` rechaza sin avisar si el servicio lanzara;
  - residuos de UX-3 y UX-1 (comentarios "dígitos de ancho fijo", `.col-importe` sin regla y las
    reglas `body` inertes del login).
- **Verificación:** por bloque, `build:demo` y `test:ci` en serie (1075/1075 en los seis), la
  comparación sobre los archivos generados y la revisión visual a 1366 px.
