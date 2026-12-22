# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Proyecto

Aplicación web de administración para empresa de logística (Vantruck). Angular 20 SPA con Firebase (Firestore + Auth + Hosting). En producción activa — se agregan funcionalidades, se mejoran las existentes y se corrigen errores.

**Firebase plan Blaze (pay-as-you-go). Cloud Functions disponibles y en uso** (gestión de
usuarios, sync de roles, verificación programada de vencimientos — ver "Cloud Functions"
más abajo). La migración desde el plan gratuito también habilitó Firebase Storage (ver
la skill `modulo-legajos`). La lógica de negocio de dominio (Operaciones, Liquidaciones, Tarifas,
etc.) sigue corriendo mayormente en el cliente por continuidad arquitectónica del proyecto,
no por limitación de la plataforma.

## Stack técnico

- **Frontend:** Angular 20, TypeScript 5.8 (strict mode), RxJS 7
- **UI:** Bootstrap 5 (`bootstrap.min.css` local, sin CDN) + ng-bootstrap; íconos
  `bootstrap-icons` locales. Tablas de datos: `TablaGenericaComponent` propio (AG Grid,
  jquery y DataTables se retiraron en el frente Lazy loading + fechas)
- **Backend/DB:** Firebase (Firestore + Auth + Hosting + Storage + Cloud Functions)
- **Exports:** ExcelJS y jsPDF (+ autotable), los dos con `import()` dinámico desde los
  renderers de `servicios/exportacion/` (PDFMake se retiró en el frente Informes)
- **Fechas:** `shared/utils/fecha.util.ts`, sin librerías (ver "Convenciones")
- **Editor:** VSCode

## Comandos

```bash
npm start                   # Dev server en localhost:4200
npm test                    # Tests con Karma (modo watch, necesita CHROME_BIN)
npm run test:ci             # Tests una vez, Karma + Chrome Dev headless (~12 s). Specs al lado del archivo (*.spec.ts)
npm run build               # Build de producción
npm run build:demo          # Build para entorno demo
npm run build:vantruck      # Build para entorno Vantruck (producción)
npm run deploy:demo         # set-version + build + firebase deploy (demo)
npm run deploy:vantruck     # set-version + build + firebase deploy (vantruck)
```

`npm install` / `npm uninstall` necesitan `--legacy-peer-deps` (`@angular/fire` 19 con
Angular 20: ERESOLVE preexistente). `deploy:*` regeneran `src/environments/version.ts`
(`set-version.js`): commitearlo después de deployar. `build:*` no lo regeneran a propósito
(cada build de verificación dejaría el archivo modificado).

**Verificación por mutación: restaurar con `cp` (o reescribiendo el contenido), nunca con
`mv`.** Al mutar un archivo, correr `test:ci` y restaurarlo, `mv archivo.bak archivo` le
devuelve el mtime de la copia, que es **más viejo** que el de la versión mutada. La
explicación probable es que la caché del build lo da por no cambiado y sigue sirviendo la
compilación mutada, así que **la mutación siguiente muestra las fallas de la anterior**. El
resultado falso no se nota: la tanda parece correcta. **Síntoma para reconocerlo:** dos
mutaciones distintas, sobre archivos o reglas distintas, devuelven la misma lista de casos
fallidos (en B5a del frente tipos de factura, "`valoresFinancieros.total` sigue siendo la
base" devolvió las cuatro fallas de "invertir el signo del invariante", incluidas dos del
util que esa mutación no toca). `cp archivo.bak archivo` deja un mtime nuevo. Red de fondo:
correr la suite **restaurada** después de cada mutación y confirmar que vuelve a verde
antes de aplicar la siguiente; si ya pasó, `rm -rf .angular/cache` y repetir la tanda.

**`test:ci` y `build:demo` no se corren solapados.** En UX1 del frente UX de escritorio,
Karma no pudo levantar Chrome porque el build seguía vivo en segundo plano. Se lee como una
falla del árbol y no lo es. Uno después del otro, siempre.

**`[ \t]$` en el `grep` de Git Bash sobre-matchea:** marca también las líneas terminadas en
"t", así que no sirve para buscar espacios al final. Usar `grep -P` o un tabulador literal.

**El estimador de transferencia de Angular no sirve a escala de decenas de bytes.** En UX1 del
frente UX de escritorio se borraron bytes y el total estimado subió 20; en UX2 marcó +180
donde el archivo real crecía 55 con gzip. Para un bloque de CSS, comparar sobre los archivos
generados. Y un dato del compilador que apareció midiendo: **cuando la hoja de un componente
queda vacía, Angular deja de emitir su arreglo `styles` y emite `encapsulation: 2` (None) en
su lugar**, porque la encapsulación emulada sin estilos no sirve. Eso mueve los bytes por un
motivo que no es el cambio que se está midiendo.

## Arquitectura

### Estructura de módulos

```
src/app/
├── appLogin/          # Rutas sin autenticación (login, registro, reset)
├── componentes/       # Herramientas de /migracion (DesarrolloModule lazy, solo rol dev)
├── raiz/              # Shell (Home, Sidebar) lazy en '' + un módulo lazy por feature
│   ├── operaciones/   # Operaciones diarias (tablero, alta/baja/cierre)
│   ├── clientes/      # CRUD + tarifas
│   ├── choferes/      # CRUD + tarifas + documentación
│   ├── proveedores/   # CRUD + tarifas
│   ├── liquidacion/   # Liquidación de operaciones cerradas
│   ├── nueva-facturacion/ # Facturación (ruta nuevaFacturacion) — Emitidos/Facturados/Revertidos sobre InformeLiqNuevo
│   ├── legajos/       # Legajos de choferes
│   ├── vendedores/    # Vendedores, asignación a clientes, comisiones y liquidaciones
│   ├── reportes/      # Resúmenes mensuales de operaciones (resumenesOp)
│   ├── finanzas-nueva/ # Finanzas (ruta finanzas): cobros, pagos, ajustes, cuentas, antigüedad, proveedores y comprobantes externos (con su informe por categoría y período)
│   └── ajustes/       # Usuarios, log de actividad, papelera
├── shared/            # Componentes, directivas y pipes reutilizables
├── servicios/         # 37 carpetas de servicios
├── interfaces/        # 32+ interfaces TypeScript de dominio
├── guards/            # RoleGuard (control de acceso por rol)
└── constantes/        # Constantes de negocio
```

Ruteo (frente Lazy loading + fechas):
- `AppModule` no importa `RaizModule` ni ningún módulo de feature. `app-routing`: rutas
  sin autenticación, compatibilidad `/raiz` → `/op` y `/raiz/x` → `/x`,
  `''` → `loadChildren(RaizModule)` al final y `'**'` → `PagenotfoundComponent`. Las URLs
  no llevan `/raiz`.
- `RaizModule` declara solo el shell; cada feature es un chunk lazy desde `raiz-routing`
  (y `/migracion`, `DesarrolloModule`).
- `RoleGuard`: `canMatch` en las rutas de `raiz-routing` (13, un rol sin acceso no descarga
  el chunk) y `canActivate` en **sólo 6** rutas internas: las 5 hijas de `ajustes-routing`
  y `cargarDoc` de `legajos-routing`. **Las demás rutas internas no tienen guard propio y
  heredan sólo el `canMatch` del padre** — incluidas las de Finanzas, el resto de Legajos,
  Liquidación, Facturación, Operaciones, Reportes, Tarifas, Vendedores y `/migracion`, y
  `listado` en los tres listados CRUD (sus routings no tienen ruta `alta`). Los dos devuelven
  `Promise<true | UrlTree>` (esperan a que la sesión esté reconciliada, ver "Autenticación
  y roles"); nunca `false` en `canMatch` (el router seguiría buscando y caería en `'**'`).

### Autenticación y roles

Firebase Auth (email/password). Google Auth fue removido (sin uso
real). Al autenticarse, se lee `/users/{uid}` en Firestore (top-level,
NO bajo `/Vantruck/datos/` — única excepción a ese árbol) para obtener
el rol.

**Modelo de rol:** campo único `role: 'dev'|'admin'|'manager'|'user'|'demo'`
(interfaz `Usuario` en `interfaces/usuario.ts`). Reemplaza al modelo
viejo (`roles: {god, admin, manager, user}`, mapa de booleanos,
`god` renombrado a `dev`). Sin jerarquía en código: cada guard/directiva
enumera explícitamente los roles permitidos: `'dev'` no implica acceso
automático a rutas que no lo listen.

**`UsuarioSesionService`** (`servicios/usuario-sesion/`): fuente única
de la sesión en memoria, **reconciliada con Firebase Auth** (frente eje de
sesión; diseño y contrato completos en `docs/disenos/eje-de-sesion.md`).
Getters síncronos `getUsuarioActual()`/`getRol()`/`esRol(...roles)`, sin
observable. Persiste en `localStorage` bajo la clave `usuarioSesion` y la
rehidrata de forma síncrona en su constructor, validando `uid` no vacío y
`role` de los cinco. Además escucha `onAuthStateChanged` durante toda la
app: cada cambio de Auth relee `/users/{uid}` y establece o limpia la
sesión según la tabla de `decidirReconciliacion`
(`reconciliacion-sesion.util.ts`). **La identidad es la de Auth**: el `uid`
de la sesión lo pone Auth, no el documento; un `role` fuera de los cinco
es "sin rol". **La reconciliación es el único escritor de la sesión** en el
camino de Auth y nunca llama a `signOut`. Si la lectura falla por conexión
o timeout (`TIMEOUT_RECONCILIACION_MS`, 5 s) con la misma identidad, se
conserva la sesión rehidratada (un F5 sin conexión no desloguea).
`sesionResuelta()` es lo que espera el guard; siempre resuelve, también si
el primer evento de Auth no llega. `AuthService` autentica, ya no lee
`/users`: `iniciarSesion` espera el resultado de la reconciliación para el
uid recién autenticado (`resultadoPara(uid, marca)`) y decide el gesto
(log LOGIN y `/carga`, o `signOut` + `/limbo` sin documento o sin rol).

**Cierre de sesión:** `AuthService.cerrarSesion` escribe el LOGOUT con
espera acotada (3 s), `limpiar()`, `signOut` y termina **siempre** en una
carga completa de `/login` (`location.replace`): deja en cero todo lo que
hay en memoria —servicios, caché del SDK de Firestore— para que el próximo
usuario de la pestaña no vea nada del anterior. `limpiar()` va antes de
`signOut` a propósito (distingue un logout deliberado de una sesión
perdida).

**Red de sesión inválida (`SesionInvalidaService`):** los listeners del
arranque pasan por `vigilar()`, un `tap` sobre el error que no lo traga. Si
el error es de sesión (`unauthenticated`, o `permission-denied` con Auth
contradiciendo a la app; con Auth y app de acuerdo es la matriz de reglas y
no actúa), cierra por la salida compartida con el motivo `'vencida'`. Actúa
una sola vez aunque fallen todos los listeners juntos.

**Salida compartida de un cierre forzado** (`SesionInvalidaService.cerrarSesionForzada(motivo)`):
la usan la red de sesión inválida (`'vencida'`) y el vencimiento por
inactividad (`'inactividad'`). Cierra Firebase Auth, no sólo la app (si no,
un F5 reconstruiría la sesión): marca con el motivo en `sessionStorage`,
`signOut` acotado y carga completa de `/login`, donde `LoginComponent`
elige el texto del aviso según el motivo. Decide por el motivo
(`cierreEscribeLogout`): con `'inactividad'` escribe LOGOUT (cierre real y
atribuible, con token válido) con espera acotada antes de `limpiar()` y del
`signOut`; con `'vencida'` no escribe LOGOUT (no hay token con el que
escribirlo) y `limpiar()` va primero y sincrónico.

**Vencimiento por inactividad (`InactividadService`, frente eje de sesión,
bloque 4):** es la política de persistencia de la sesión. La sesión vence
tras `INACTIVIDAD_MAXIMA_MS` (30 min) sin interacción en **ninguna**
pestaña; `AVISO_PREVIO_MS` (1 min) antes aparece un aviso con cuenta
regresiva y "Seguir conectado", y sin respuesta vence por la salida
compartida. La marca de última actividad va en `localStorage`
(`ultimaActividad`), compartida entre pestañas a propósito; la decisión es
por marca de tiempo (`estadoInactividad` en `inactividad.util.ts`), no por
tics. Actividad: click, tecla, scroll, touch y navegación entre rutas (el
mouse no; el aviso tampoco, salvo su botón). Lo arranca
`HomeComponent.ngOnInit` (`iniciar()`, idempotente); el login escribe la
marca, y `/login` no ofrece "Continuar" sobre una sesión cuya marca ya
venció: la cierra por la salida compartida. La persistencia de Firebase
Auth queda en IndexedDB (no `browserSessionPersistence`: la amenaza real es
la máquina compartida con la sesión abierta y nadie adelante, no el
navegador cerrado). Diseño: `docs/disenos/eje-de-sesion.md`, "Bloque 4".

**Secuencia de arranque:** `/login` → `AuthService.iniciarSesion` (Firebase
Auth; la reconciliación lee `/users/{uid}` y hace `setUsuario`; log LOGIN)
→ `/carga`, que espera 3 s y navega → `/op`, donde `HomeComponent.ngOnInit`
corre los `init()` de los servicios por entidad. Tras un F5 no se pasa por
`/carga`: el guard espera la reconciliación y decide con la sesión ya
reconciliada; mientras tanto se ve el spinner de arranque de `index.html`.
`/login` con sesión viva no muestra el formulario: ofrece "Continuar" o
"Cerrar sesión", sin redirigir sola (salvo que la sesión ya haya vencido
por inactividad: ahí la cierra).

**`RoleGuard`/`esRol()`**: comparación plana contra `usuario.role`
(`rolesEsperados.includes(usuario.role)` / `esRol(...)`), sin jerarquía.
Sin sesión → `/login`. Con sesión pero sin acceso a la ruta → `/limbo`.
`/limbo` ("Sin acceso") recibe dos poblaciones: con sesión y rol pero sin
acceso a esa ruta (viene del guard), y sin documento o sin rol (viene del
login, ya sin sesión de ninguna de las dos clases). Su "Salir" llama a
`cerrarSesion`. La ruta `/unauthorized` se retiró: lo que no matchea va a
`'**'` (`PagenotfoundComponent`).

**Custom Claims + Cloud Function `syncRoleClaim`:** trigger `onWrite` en
`users/{uid}` que sincroniza `role` al Custom Claim de Firebase Auth
(`functions/src/syncRoleClaim.ts`), con guard para evitar escrituras
redundantes. El Custom Claim solo lo consumen las Security Rules — el
cliente Angular sigue leyendo el documento de Firestore (vía
`UsuarioSesionService`), no el token, para no depender de refresh de
token para reactividad de UI.

⚠️ **Ventana de propagación conocida y aceptada:** un cambio de rol
tarda hasta 1 hora en reflejarse en el token de una sesión ya abierta
(comportamiento estándar de Firebase, sin mitigación agregada — decisión
consciente, bajo volumen de usuarios: en producción hay 6 cuentas en Auth y
5 documentos en `/users`, una cuenta sin documento; relevado en diciembre de
2026). Si hace falta inmediato, la persona debe cerrar sesión y volver a entrar.

**Alta/edición/baja de usuarios — exclusiva de `dev`/`admin`, vía Cloud
Functions** (`functions/src/gestionUsuarios.ts`), NO por escritura
directa a Firestore (`firestore.rules` mantiene `write` de `/users/{uid}`
restringido a `dev` únicamente; `admin` opera solo a través de estas
funciones, que corren con Admin SDK y validan autorización en código,
no en reglas declarativas):
- `crearUsuario(email, name, role)`: crea en Auth con
  `emailVerified: true` (el admin da fe del mail, no hace falta
  verificación out-of-band), crea el documento en Firestore (dispara
  `syncRoleClaim` solo), devuelve un link de "establecer contraseña"
  (`generatePasswordResetLink`) que se comunica manualmente — sin envío
  automático de mail, no se justifica para el volumen real (en producción, 6 cuentas
  en Auth y 5 documentos en `/users`).
  `role` nunca puede ser `'dev'`.
- `editarUsuario(uid, name?, role?)`, `editarEmailUsuario(uid, nuevoEmail)`,
  `eliminarUsuario(uid)`: mismo patrón de autorización, centralizado en
  el helper `exigirObjetivoEditable` — único lugar a tocar si la regla
  de jerarquía cambia. Matriz: un usuario `'dev'` nunca es tocable desde
  la app (siempre por consola); un `'admin'` solo es tocable por `'dev'`
  o por sí mismo (y nunca puede cambiarse su propio rol); el resto,
  libre para `dev`/`admin`.
- Cambiar el email de un usuario invalida automáticamente su sesión
  (comportamiento nativo de Firebase Auth ante cambios de email o
  contraseña — no requiere código adicional para revocar). Si el cambio
  es sobre la propia cuenta, la UI fuerza `cerrarSesion()` explícito en
  vez de esperar a que el token falle solo.
- Sin envío automático del link, el modal de alta/cambio de email no
  puede cerrarse sin haber copiado el link al menos una vez (botón
  Cerrar deshabilitado, sin cierre por backdrop/Escape) — perder el
  link deja a esa persona sin forma de acceder.

**Pantalla:** `raiz/ajustes/gestion-usuarios/` (reemplaza a
`ajustes-usuarios`/`usuarios-edicion`, eliminados). Lectura puntual de
`/users` (sin listener — `GestionUsuariosService.obtenerUsuarios()` con
`getDocs`, sin `ConId` porque el
doc ya trae su propio `uid`; devuelve `/users` completo). El filtro
`role !== 'dev'` lo aplica `GestionUsuariosComponent.cargarUsuarios`, siempre —
`dev` no se lista ni gestiona desde la app, exclusivamente por consola.
**Que `obtenerUsuarios` no filtre por rol es deliberado:** tiene dos
consumidores con criterios opuestos. Gestión de usuarios excluye a `dev`;
`UsuariosConsultaService` (nombre de usuario en Registro, Registro Log y
Papelera) los necesita, porque hay entradas de `logs` y `papeleraEventos`
escritas por un `dev`. Cada consumidor filtra lo suyo.

**Autoregistro cerrado:** `register-user` (ex `sign-up`) y
`verify-email-address` eliminados junto con toda la maquinaria de
verificación de email que dependía de ellos
(`enviarEmailVerificacion`/`chequearVerificacionEmail`/
`actualizarEmailVerificado`) — innecesaria una vez que el alta la hace
`dev`/`admin` dando fe del mail. `resetearPassword` (recuperación de
contraseña de un usuario existente) es independiente y se mantiene.

### State management

El refactor arquitectónico migró el manejo de estado desde un store central único hacia
servicios por entidad:

**Módulos refactorizados** (Choferes, Proveedores, Clientes; Operaciones en progreso — subsistema Asignaciones: capa de servicios y fachada completas; switch completo de `tablero-diario` → `tablero-asignaciones` (tablero-diario, carga-tablero-diario y operaciones-table eliminados); `carga-multiple` migrado a `carga-asignacion` y switch completado (carga-multiple eliminado), con caller confirmado en tablero-op (`modalCargaMultiple()`); coordinadores `bajaOperacion`/`restaurarOperacion` en OperacionService completos (atómicos,
batch + log único), con `tablero-op` ya usando `bajaOperacion` como caller para la baja
de operaciones abiertas; `editarOperacion` ya existe en `OperacionService` (`servicios/operaciones/operacion.service.ts`), transaccional (relee la operación y el tablero, guarda de ciclo, base obligatoria contra la edición concurrente), y lo usa `modal-detalle-op`):
cada entidad tiene su `XxxService` con un BehaviorSubject propio que mantiene el estado
en memoria (NO en localStorage). El `init()` del servicio abre el listener de Firestore
y se llama al arrancar la app. Los componentes se suscriben directamente al observable
del servicio.

**Store central viejo: eliminado por completo** (frente remanente de StorageService,
2026-11-04). El estado de datos vive sólo en los servicios por entidad. `localStorage`
queda para tres cosas, sin capa intermedia: la sesión (`usuarioSesion`, de
`UsuarioSesionService`), las preferencias de UI de `tablero-op` e `informe-op-listado`,
que cada componente lee y escribe directo, con su propia clave, y la marca de
última actividad (`ultimaActividad`, de `InactividadService`), compartida entre
pestañas a propósito: la sesión vence cuando todas estuvieron quietas. Nada borra
`localStorage` entero.

**Papelera:** el único mecanismo es `PapeleraService` sobre `papeleraEventos`/
`objetosEliminados` (skill `subsistema-papelera`), escrito atómico vía
`DbFirestoreService.commitBatch`/`commitEnTransaccion` + `LogRegistroService`, igual que el
resto de las escrituras. La colección vieja `papelera` queda en Firestore sin escritores
ni lectores (la Papelera legado se eliminó).

Flujo de datos en módulos refactorizados:
```
Lectura:   Firestore --(listener)--> XxxService (BehaviorSubject) --> Component
Escritura (alta/edición/baja simple, y baja/restauración con papelera):
           Component --> XxxService --> DbFirestoreService.commitBatch (log +
           evento de papelera incluidos) --> Firestore
```

### Capa de datos

`DbFirestoreService` (`servicios/database/db-firestore.service.ts`) envuelve todas las operaciones de Firestore. Todas las colecciones viven bajo `/Vantruck/datos/`. Colecciones principales: `operaciones`, `clientes`, `choferes`, `proveedores`, `tarifas`, `tarifasEspeciales`, `registrosOpEventuales`, `facturaCliente`, `facturaChofer`, `legajos`, `vendedores`, `comisionesVenta`, `liquidacionesVenta`, `movimientosFin`, `categoriasComprobante`, `proveedoresExternos`, `comprobantesExternos`, `configuracion`, `logs`, `registroLog`, `users`.

### Sistema de tarifas

Resumen del modelo; el detalle (versionado, vigencia por fecha, motor, pantallas,
reglas, migración) está en la skill `modulo-tarifas`.

- **Tarifas:** `Tarifa` (`nivel` 'general' | 'personalizada'; `aCobrar`/`aPagar`/
  `aPagarProveedor` por categoría) y `TarifaEspecial` (parche de la General para una
  entidad), en las colecciones `tarifas` y `tarifasEspeciales`. Append-only: editar o
  aumentar crea una versión nueva. Eventual no tiene documento de tarifa: los valores se
  cargan por operación (`op.datosTarifaEventual`) y el historial queda en
  `registrosOpEventuales`.
- **"Parche" vale a nivel del tarifario, no del cálculo:** la Especial toma un subconjunto de
  las categorías de la General y les cambia el valor, pero **no hay derivación**: cada tarifa
  tiene sus propios valores y sus aumentos son independientes por diseño (aumentar la General
  no mueve la Especial). Una operación cuya categoría no está en la Especial toma la General
  si la entidad tiene ese nivel habilitado.
- **Vigencia: tres conceptos** (`shared/utils/vigencia-tarifa.util.ts`; diseño:
  `docs/disenos/vigencia-de-tarifas-y-recalculo.md`). Un linaje es la cadena de versiones
  unidas por `versionAnteriorId`.
  - **Cabeza del linaje:** la versión `activo: true`, sobre la que se encadena la próxima
    (`getTarifaGeneralCabeza`, `getTarifas…Cabeza`). Versionado, unicidad de la General,
    validadores de nombre, "Editar" y "Aumentar".
  - **Vigente hoy:** la que rige hoy (`getTarifaGeneralVigenteHoy`, `getLinea…Hoy`). Lo que
    muestran las pantallas y la ficha. Difiere de la cabeza sólo cuando la cabeza está
    **programada** (`vigenciaDesde` futura): se muestra la vigente con la marca "Programada
    desde dd/mm/aaaa" (`lineaVigenteHoy`, una sola implementación).
  - **Vigente a una fecha:** la que regía en `op.fecha` (`getTarifaGeneralVigente(fecha)`,
    `getTarifas…Vigentes(id, fecha)`): el motor, la elección de tarifa y la General de la que
    copia una Especial nueva. `fecha` es obligatoria: cada caller elige concepto.
  - **Guarda de fecha:** una versión nueva rige desde el día siguiente a la cabeza como mínimo
    (`rechazoVigenciaNueva`, en `TarifarioService.versionarEnTransaccion` sobre la releída y
    como `min` y validador en los cuatro forms). Estricta, sin excepciones. La baja de una
    cabeza programada se rechaza (`motivoSinBajaProgramada`). El input de `vigenciaDesde` lo ve
    quien tiene `tarifas.editar`, precargado con `max(hoy, mínima)`.
- **Entidades:** `tarifasHabilitadas: RefTarifaHabilitada[]` (`Chofer`: `| null`, ver
  abajo). `RefTarifaHabilitada` (`interfaces/tarifa-habilitada.ts`) es solo `{ nivel }`
  ('general' | 'especial' | 'personalizada' | 'eventual'), sin id de tarifa: la tarifa
  concreta se elige POR OPERACIÓN entre las vigentes de los niveles habilitados. Reglas:
  al menos una entrada; 'eventual' solo como única (`validarTarifasHabilitadas`, en los 3
  factories). Para leerla: `nivelesHabilitados(lista)` (orden fijo personalizada,
  especial, general, eventual). Personalizada: solo Clientes.
- **Operación:** `tarifaAplicadaCliente/Chofer: RefTarifaAplicada | null` (elegida antes
  del alta y congelada en el alta; **la mueve un solo gesto, el recálculo por vigencia**:
  `OperacionService.recalcularPorVigencia` la re-apunta a la versión del mismo linaje que rige
  en `op.fecha`, con la misma sección y categoría por orden y nombre —si no coinciden, no la
  mueve— y sin volver a resolver la jerarquía), `valoresNuevos` (única fuente de valores), `datosTarifaEventual`
  (única marca de eventual: `!== null`), `adExtra` (entrada del adicional extra),
  `tarifaBaseManualCliente/Chofer?`, `multiplicadorCliente/Chofer`.

**Chofer de proveedor:** `tarifasHabilitadas: null` — no tiene tarifa propia, hereda la
del proveedor. Resolver SIEMPRE vía
`ProveedorService.resolverTarifasHabilitadasChofer(chofer)` (nunca leer
`chofer.tarifasHabilitadas` directo sin chequear `contratacion.tipo` antes).

### Operaciones — modelo de estado y reglas de dominio

Conocimiento de dominio que debe tenerse presente al tocar Operaciones, Liquidaciones o
los servicios de cálculo de valores.

**Estado de la operación (`EstadoOp`).** Tres ejes ortogonales, no flags sueltos:
```typescript
estado.ciclo: 'abierta' | 'cerrada' | 'liquidada'        // valor único, secuencial
estado.liquidacion: { cliente: boolean; chofer: boolean } // progreso por parte
estado.proforma: { cliente: boolean; chofer: boolean }    // congelamiento por parte
```
- "Liquidada total" es DERIVADO (`liquidacion.cliente && liquidacion.chofer`), nunca se
  almacena. Los flags de `liquidacion` no se apagan una vez activados.
- `ciclo = 'liquidada'` solo cuando ambas partes están liquidadas; la liquidación parcial
  se refleja en `liquidacion`, no en `ciclo`.
- En los métodos de transición, los modos `'chofer'` y `'proveedor'` afectan ambos el lado
  chofer (proveedor es variante de chofer).
- El ciclo de vida del estado de la op termina al crear el `InformeLiq`. Liquidar
  (incluir un InformeOp en un InformeLiq) NO es lo mismo que facturar (factura electrónica
  real, externa a la app): por eso el modelo dice `liquidacion`, no "factura".
- Las transiciones de estado viven en `OperacionFactoryService.estadoInicial`,
  `OperacionService` (cierre) e `InformeLiqService` (liquidar / revertir). El
  `LiquidacionService` viejo se retiró en el frente Lazy loading + fechas (LR1). El
  `EstadoOp` debería construirse siempre desde el factory de Operaciones, nunca con
  literales inline.

**Regla de bloqueo de proformas (negocio, no obvia).** La proforma de CHOFER es dominante:
bloquea los InformeOp del CLIENTE de las mismas operaciones. No se puede liquidar a un
cliente mientras sus op estén dentro de una proforma de chofer no confirmada. La regla NO
es simétrica: las proformas de cliente no bloquean los InformeOp del chofer. Las dos
proformas pueden coexistir en los datos; es el bloqueo lo que las separa en la práctica.
Por eso `Proforma CH` tiene mayor prioridad visual que `Proforma CL` en el badge del tablero.

### Servicios clave

| Servicio | Responsabilidad |
|---|---|
| `autentificacion/` | `AuthService`: Firebase Auth (login, logout con carga completa de `/login`, reset de contraseña). No lee `/users`: espera el resultado de la reconciliación |
| `usuario-sesion/` | `UsuarioSesionService`: fuente única de la sesión en memoria (rol, uid, email), reconciliada con Firebase Auth vía `onAuthStateChanged` (único escritor de la sesión; `sesionResuelta()` para el guard). Getters síncronos, sin observable. `SesionInvalidaService`: red ante errores de sesión en los listeners del arranque (`vigilar()`) y salida compartida de un cierre forzado (`cerrarSesionForzada(motivo)`). `InactividadService`: vencimiento por inactividad. Funciones puras en `reconciliacion-sesion.util.ts`, `sesion-invalida.util.ts` e `inactividad.util.ts`. Diseño: `docs/disenos/eje-de-sesion.md` |
| `gestion-usuarios/` | `GestionUsuariosService.obtenerUsuarios` (lectura puntual de `/users` completo, sin filtro por rol) y `UsuariosConsultaService`: resuelve el nombre de usuario en Registro, Registro Log y Papelera (`cargar()` + `nombreDe(userId, userEmail)`, por uid y después por email). Lectura puntual en memoria, sin localStorage, una por pantalla; sólo `dev`/`admin` leen `/users`, el resto y cualquier fallo degradan a email |
| `database/` | CRUD Firestore |
| `log-registro/` | `LogRegistroService` (escritura, dentro del batch atómico de negocio) + `RegistroLogConsultaService` (lectura/paginación, para `RegistroLogComponent`) sobre `registroLog` — ver la skill `subsistema-log` |
| `papelera/` | `PapeleraService` (preparación de escrituras de baja/restauración por referencia, dentro del batch atómico de negocio) + `PapeleraConsultaService` (lectura/paginación, para `PapeleraComponent`) sobre `papeleraEventos`/`objetosEliminados` — ver la skill `subsistema-papelera` |
| `visualizador-objeto/` | `VisualizadorObjetoService` — dispatcher `coleccion -> modal de vista real`, usado por `RegistroLogComponent` y (desde el Frente Papelera) por `PapeleraComponent` vía el parámetro `snapshot` de `verObjeto` |
| `ficha-entidad/` | `FichaEntidadService.abrir(tipo, id)` (ficha de solo lectura de chofer / proveedor / cliente) y `EdicionEntidadService` ("Editar" desde la ficha, con `import()` dinámico de los modales de alta) — ver la skill `ficha-entidad` |
| `tarifario/` | Tarifario nuevo: `TarifarioService` (estado y escritura de `tarifas` / `tarifasEspeciales` / `registrosOpEventuales`), factories, `TarifaGuardadoService`, motor `ValoresTarifaService` y `ResolucionTarifaOpService` — ver la skill `modulo-tarifas` |
| `informes-op/` | `InformeOpService` (+ Factory) — `InformeOpNuevo` en la colección única `informesOp` (un doc por lado de cada operación, con `contraParte`). `armarEscriturasEdicion` (armado sin commit; la operación en escritura parcial, `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`; política de log `'porPieza'` o `unaEntrada`; el delta del `totalContraParte` del InformeLiq de la contraparte con `increment`) + `editar` (transaccional: relee la operación y los dos InformeOp, compara contra `operacionVieja` en `CAMPOS_DE_LA_EDICION` y aplica las guardas de estado: operación cerrada, InformeOp libre, contraparte en el estado que corresponde al modo de escritura). `EdicionInformeOpService.calcular`: el cálculo de la edición, fuera del editor |
| `informes-liq/` | `InformeLiqService` + `InformeLiqFactoryService` — `InformeLiqNuevo` en `informesLiq`: borradores, emisión, edición (skill `modulo-liquidacion`); vincular una factura por QR, cargada a mano o sin comprobante, con la declaración de tipo, perfil y bloque fiscal, y desvincular (skill `modulo-facturacion`) |
| `exportacion/` | Renderers GENÉRICOS de `DocumentoTabular` (`generar`) y `LibroTabular` (`generarLibro`, varias hojas con varias tablas) — no saben de qué informe se trata: `PdfTabularService` (jsPDF + autotable), `ExcelTabularService` (exceljs, con Tabla de Excel real cuando la tabla trae `excel`), formatos y logo compartidos. Librerías con import dinámico. Desde el frente Informes, TODO informe tabular de la app sale de acá, por la fachada de su dominio (la única excepción es el Recibo / Orden de pago, que no es una tabla) — ver la skill `exportacion-excel-pdf` |
| `reportes/resumenes-op/` | Resúmenes mensuales de operaciones (`resumenesOp`): `ResumenOpFactoryService` (pura: aporte de una op, claves, escrituras de cierre/edición/baja, agregados del Recálculo), `ResumenOpConsultaService` (solo lectura, pantallas), `TablaResumenConfigService` (columnas y fórmulas por modo), `ResumenOpExportService` (Excel/PDF) — ver la skill `modulo-reportes` |
| `vendedores/` | Vendedores y comisiones de venta: `VendedorService` (listener en memoria; alta/edición/asignación, desactivar/reactivar), `ComisionVentaFactoryService` (pura: escrituras de cierre/edición/baja sobre `comisionesVenta`), `ComisionVentaConsultaService` (solo lectura: mes, pendientes, tablero), `LiquidacionVentaService` (emitir/pagar/revertir/anular en transacción), `ComisionesExportService` (Excel/PDF) — ver la skill `modulo-vendedores` |
| `finanzas-nueva/` | Finanzas: `MovimientoFinService` (registrar, anular, imputar saldo, ajustes, cerrar saldo, devolución; cada gesto en transacción con log), `FinanzasConsultaService` (solo lectura, en vivo), `FinanzasExportService` (Excel/PDF de listados y cuenta), `ReciboPdfService` (Recibo / Orden de pago) — ver la skill `modulo-finanzas` |
| `categoria-comprobante/`, `proveedores-externos/`, `comprobantes-externos/` | Frente comprobantes y pagos a proveedores externos, dentro de Finanzas: `CategoriaComprobanteService` (catálogo), `ProveedorExternoService` (la entidad) y `ComprobanteExternoService` (+ Factory; la deuda, cargada a mano, leída por rango de período). Los paga `MovimientoFinService`; el informe por categoría y período se arma en memoria (`informe-comprobantes-externos.util`) — ver la skill `modulo-finanzas` |
| `configuracion/` | `ConfiguracionEmpresaService`: datos de la empresa (`configuracion/empresa`), lectura con caché y guardado con log — ver la skill `modulo-finanzas` |
| `numerador/` | Generación de IDs secuenciales (operaciones, facturas) |
| `validar/` | Validación de reglas de negocio |
| `formato-numerico/` | Formateo de números/moneda estilo Argentina |
| `fechas/` | `DateRangeService` (rango del tablero) y `toISODateString` (delega en `fechaNegocioDe`). El util único de fechas es `shared/utils/fecha.util.ts` — ver la skill `lazy-loading-y-fechas` |
| `desarrollo/` | Herramientas de `/migracion`. SOLO demo (guarda projectId `demoapplog` + rol dev): `LimpiezaDemoService`, `GeneradorOperacionesService` — ver la skill `herramientas-demo`; `GeneradorCircuitoService`, `GeneradorCobrosService` — ver la skill `modulo-finanzas`. En cualquier proyecto (rol dev + confirmación escrita del id de proyecto; se usa en la migración de Vantruck): `RecalculoResumenesService` — ver la skill `modulo-reportes`; `RecalculoComisionesService` — ver la skill `modulo-vendedores`; `NormalizacionFechaNacService` — ver la skill `ficha-entidad` |

### Entornos de build

Dos proyectos Firebase reales — no tres. `lplog-31164` fue un remanente de pruebas viejas
con un tercer proyecto, sin uso actual — limpiado del repo (`environment.ts`, `angular.json`,
esta tabla; detalle en `CHANGELOG.md`).

| Config | Proyecto Firebase | Uso |
|---|---|---|
| `development` | `demoapplog` (por defecto) | Dev local — `environment.ts` apunta a `demo` de forma estándar |
| `demo` | `demoapplog` | Staging |
| `vantruck` | `pf-logistics` | Producción |

`environment.ts` tiene un segundo bloque de config comentado con `pf-logistics` —
interruptor manual existente para debug local contra el proyecto de producción real
(descomentar temporalmente, nunca commitear activo). No es un entorno de build separado
ni un tercer proyecto, es una práctica ya establecida sobre el mismo `development`.

Budget del bundle inicial: `demo` aviso 2 MB / error 3 MB (hoy 1,53 MB); `production`
6 / 7 MB; `vantruck` sin budget hasta la migración (ver la skill `migracion-vantruck`,
subsección "Checklist — migración a Vantruck: frente Lazy loading + fechas").

### Cloud Functions

Primera incorporación al proyecto (hasta ahora toda la lógica corría en
el cliente). Carpeta `functions/`, TypeScript, 2nd gen
(`firebase-functions/v2`), un solo codebase compartido entre los
proyectos `demo` y `vantruck` (mismo código, deploy independiente por
proyecto vía `--project`).

- `syncRoleClaim`: ver "Autenticación y roles".
- `crearUsuario`/`editarUsuario`/`editarEmailUsuario`/`eliminarUsuario`:
  ver "Autenticación y roles".
- `verificarVencimientosDocumentacion`: ver la skill `modulo-legajos`,
  subsección "Verificación periódica de vencimientos (Cloud Scheduler)".
  Primera función PROGRAMADA del proyecto (Cloud Scheduler vía `onSchedule`,
  las anteriores son triggers `onWrite`/`onCall`) — puede ser la primera vez
  que el proyecto usa Cloud Scheduler; si el deploy o la consola piden
  habilitar esa API o definir una ubicación, es esperable, seguir el prompt.

**Región `southamerica-east1`.** Las 5 funciones anteriores (`syncRoleClaim`
+ las 4 de `gestionUsuarios`) corrían en la región default (`us-central1`,
implícita, nunca declarada). Al agregar `verificarVencimientosDocumentacion`
se alineó TODO el codebase a `southamerica-east1` vía
`setGlobalOptions({ region: 'southamerica-east1' })` — decisión explícita,
`demo` es un proyecto sin riesgo de corte real. Un cambio de región en una
función 2nd gen ya deployada implica delete + recreate (no hay move
in-place); la CLI lo marca explícitamente al correr
`firebase deploy --only functions --project demo` — es esperable, confirmar
el prompt. **Deuda:** alinear también `pf-logistics`/Vantruck cuando ese
frente se aborde — ahí sí es un corte real en producción, coordinar el
momento. Ver la skill `migracion-vantruck`, subsección "Deuda abierta — alinear región de Cloud Functions en `pf-logistics`/Vantruck".

**Orden de deploy obligatorio** (evita ventanas de bloqueo): funciones
primero (`firebase deploy --only functions --project <alias>`), esperar
a que los claims existentes se sincronicen, recién después
`firestore.rules` (`firebase deploy --only firestore:rules --project <alias>`).
Si las reglas se despliegan antes de que los claims existan, todo el
proyecto queda bloqueado hasta que se sincronicen.

**Salvedad para un proyecto nuevo** (la migración de Vantruck): ahí no hay claims
existentes que esperar. Un import de Firestore no dispara triggers, así que
`syncRoleClaim` no corre sobre lo importado: cada claim nace cuando se escribe el
`/users/{uid}` con el `role`. El orden sigue siendo funciones primero, pero lo que hay
que esperar antes de las reglas es que se escriban esos documentos y se sincronicen
sus claims. Para `demo`, la regla de arriba queda igual.

Verificación previa a cualquier deploy real: emulador local
(`firebase emulators:start --only firestore,auth,functions`, requiere
JRE instalado por el emulador de Firestore). Scripts de prueba
reproducibles: `functions/test-emulator.mjs` (sync de claims + reglas
básicas), `functions/test-gestion-usuarios.mjs` (las 4 funciones de
gestión, 12 casos cubriendo la matriz de autorización completa),
`functions/test-asignaciones-rules.mjs` (test mantenido de la categoría
`asignaciones`, su única verificación: la matriz completa del módulo,
4 acciones × 5 roles, con afirmación de setup del `role` en el ID token
por rol e id propio por corrida con precondición antes de cada celda, al
mismo estándar que `test-matriz-permisos-rules.mjs` — setea el Custom
Claim directo vía Admin SDK, no necesita el emulador de `functions`,
alcanza con `--only firestore,auth`), `functions/test-vencimientos-scheduler.mjs`
(siembra legajos con estado desactualizado, dispara
`verificarVencimientosDocumentacion` manualmente vía el endpoint HTTP que
el emulador de Functions expone para scheduled functions —
`POST /{project}/{region}/{nombre}-0`, sufijo asignado por el emulador —
corre dos veces seguidas para confirmar que `legajos` solo se reescribe
cuando cambia y que `vencimientos` se reconstruye entera en cada corrida),
`functions/test-vencimientos-rules.mjs` (lectura para los 4 roles, sin
escritura desde el cliente para ninguno).

### Security Rules (`firestore.rules`)

Reemplaza el modelo anterior (`allow read, write: if request.auth != null`,
sin ninguna restricción real por colección, rol, ni método — toda la
seguridad vivía únicamente en Angular/UI). Matriz rol × módulo × acción
vía función `permitido()`, consumiendo el Custom Claim (`request.auth.token.role`).
Colecciones sin mapeo explícito quedan denegadas por defecto (fail-safe:
cualquier colección nueva debe agregarse a `moduloDe()` explícitamente
antes de usarse en producción, o queda bloqueada).

Categorías especiales:
- `legacySoloLectura`: colecciones legado fuera del alcance de este refactor
  (`facturaCliente`/`facturaChofer`/`facturaProveedor`,
  `facturaOpCliente`/.../`facturaOpProveedor`,
  `facOpLiqCliente`/.../`facOpLiqProveedor`,
  `resumenLiqClientes`/.../`resumenLiqProveedores`), y código muerto
  confirmado sin caller (`tableroDiario`,
  `tarifasChofer`/`tarifasCliente`/`tarifasProveedor` singular). Tratadas
  como solo lectura A PROPÓSITO, ni siquiera `dev` puede escribir — para
  que cualquier escritura remanente falle visiblemente en `demo` y se
  detecte antes de llegar a producción, en vez de heredar permisos
  amplios "por las dudas". Ver deuda abajo.
  ⚠️ **Corregido el 2026-11-10 (auditoría de la matriz de permisos):** este bucket decía
  tener "escritura real confirmada en código vivo". No la tiene: en `src/app` no queda
  ninguna referencia a las 16 colecciones fuera de comentarios y de un título de columna
  (`liq-gral.component.ts`, `tituloFacOpCliente`, que no es un path). El propósito
  declarado —que una escritura remanente falle visible en demo— ya no puede cumplirse
  porque no hay escritura que falle. El bucket se conserva igual: se deploya el día del
  corte sobre los datos de Vantruck y su revisión va a la skill `migracion-vantruck`. Si
  se retoma, el barrido tiene que hacerse sobre **cómo se construyen los paths**, no sobre
  los nombres literales: `DbFirestoreService` los compone.
- `historicoSoloLectura`: `logs` (log viejo) y `papelera` (Papelera legado),
  histórico congelado sin escritores en código desde que se eliminaron
  `LogService` y la Papelera legado. Lectura para `dev`/`admin`/`user`/`demo`
  (los mismos que leían antes); `crear`/`editar`/`eliminar` denegados a todos,
  **`dev` incluido**, para que cualquier escritura remanente falle visible.
  Separado de `legacySoloLectura` porque esa deja leer a cualquier rol
  autenticado y `manager` está denegado en todos los módulos a propósito.
  Los buckets `logs` y `papelera` siguen existiendo para `registroLog` y
  `papeleraEventos`/`objetosEliminados`. Si en la migración hay que limpiar
  esos documentos, se hace por consola, igual que con las otras colecciones
  legadas. Verificado con `functions/test-historico-rules.mjs` contra el
  emulador (100/100, incluida la regresión de las tres colecciones nuevas).
  Desplegado en demo.

⚠️ **`firestore.rules` y lo que demo está ejecutando no son lo mismo.** El deploy de reglas
a demo es manual y lo hace Nico cuando cambian, así que **entre un commit que toca
`firestore.rules` y ese deploy, demo corre reglas más viejas que el archivo**. El archivo es
la fuente de verdad del diseño; qué está corriendo demo en un momento dado lo sabe quien
deployó. No lo des por sincronizado: si una verificación depende de las reglas vivas de demo
y no del emulador, preguntá antes. (Esta nota reemplaza una frase anterior que afirmaba que
demo corre siempre con el archivo actualizado, lo cual describía la práctica como si fuera
un invariante.)
- `_backup_*` (prefijo dinámico de colecciones de migración): solo
  `dev`, ni lectura para el resto.
- `/users/{uid}`: excepción de path (no vive bajo `/Vantruck/datos/`).
  Lectura: `dev`/`admin`, o el propio usuario sobre su propio documento
  (imprescindible para poder loguear). Escritura directa: solo `dev` —
  `admin` opera exclusivamente vía las Cloud Functions de gestión.
- `asignaciones`: categoría propia, desacoplada de `operaciones` (antes
  `moduloDe()` las mapeaba juntas). `dev`/`admin`/`user` tienen las 4
  acciones sin distinción (`r in ['dev','admin','user']`, sin chequeo de
  `accion`); `demo` lee (frente de reglas y matriz, decisión 2.6: el
  tablero es una pantalla de lectura para demo) y sigue sin crear,
  editar ni eliminar; `manager` sin ningún acceso. Un tablero de
  asignaciones es trabajo descartable/editable por naturaleza
  (borrador), perfil de riesgo distinto al de la `Operacion` real ya
  persistida — no debe heredar las restricciones de `operaciones`
  (`user` no tiene `eliminar` ahí). Separado tras un bug real en
  producción: `user` recibía "Missing or insufficient permissions" al
  limpiar un borrador (`asignaciones` heredaba `eliminar=false` de
  `operaciones`) pese a que el gating del cliente (Bloque 7 del frente
  Botones y Permisos) ya lo permitía correctamente — la corrección era
  puramente de reglas. El módulo no está en `matriz-esperada.json` (ni
  en `matrizBase`) porque ningún `ModuloPermiso` lo alcanza, así que
  `test-matriz-permisos-rules.mjs` no lo cubre: su verificación es
  `functions/test-asignaciones-rules.mjs`, con la matriz completa del
  módulo (4 acciones × 5 roles) contra el emulador.
- `desarrollo`: módulo solo para `dev` (todas las acciones:
  `(modulo == 'desarrollo' && r == 'dev')` en `permitido()`), para las
  herramientas de desarrollo de demo. Hoy: `generacionesPrueba` (lotes del
  generador de operaciones). Ver la skill `herramientas-demo`.
- `noOperativo` → 'operaciones': colección anterior de no disponibilidad, **en
  desuso** (ningún código la lee ni la escribe). El mapeo queda hasta migrar sus
  datos a `noDisponibilidades` (→ 'operaciones'); ver "Deuda abierta".
- `informesOp` → módulo propio 'informesOp' (frente Reportes): `dev`/`admin`
  todo; `user` leer + crear (el cierre de una operación crea el par de
  InformeOp); `demo` leer. Antes estaba en 'finanzas' y el cierre fallaba
  por reglas con `user`.
- `resumenesOp` → módulo 'resumenes': `dev`/`admin` todo; `user` crear +
  editar, sin leer ni eliminar (el cierre escribe incrementos con
  `set`+merge, que las reglas evalúan como create o update según exista el
  doc); `demo` leer. `PermisosService.matrizBase` tiene las dos entradas
  por fidelidad. Verificado con `functions/test-cierre-rules.mjs` contra el
  emulador (16/16). Desplegado SOLO en demo. `resumenOpMensual` sigue en
  'finanzas' hasta la migración (la colección vieja existe en Vantruck).
- `comisionesVenta` → módulo 'comisiones' (frente Vendedores): `dev`/`admin`
  todo; `user` crear + editar (el cierre escribe con `set`+merge); `demo`
  leer. `liquidacionesVenta` → 'vendedores' (`dev`/`admin` todo; `demo`
  leer). Ruta del módulo Vendedores: `dev`/`admin`/`demo`.
  `PermisosService.matrizBase` por fidelidad. Verificado con
  `functions/test-vendedores-rules.mjs` contra el emulador (17/17).
  Desplegado SOLO en demo. `informesVenta` → 'operaciones' se conserva hasta
  la migración (la colección vieja existe en Vantruck).
- `movimientosFin` → 'finanzas' (frente Finanzas): `dev`/`admin` todo;
  `demo` leer. `configuracion` → módulo propio 'configuracion' (doc
  `configuracion/empresa`): `dev` todo; `admin` leer + crear + editar;
  `user`/`demo` leer (`PermisosService` + `ModuloPermiso` 'configuracion').
  Índice compuesto `informesLiq (estado, estadoFinanciero)`. Desplegado
  SOLO en demo. `movimientos` y `resumenFinanzas` (módulo viejo, retirado)
  conservan su mapeo a 'finanzas' hasta la migración. En Vantruck existe sólo
  `resumenFinanzas` (117 documentos); `movimientos` no existe (inventario del
  2026-12-21).
- `categoriasComprobante` → 'finanzas' (frente comprobantes y pagos a proveedores
  externos, B2): catálogo de categorías de comprobante, mismo perfil que
  `movimientosFin` (`dev`/`admin` todo; `demo` leer; `user`/`manager` nada). No suma
  celdas a `matriz-esperada.json` ni a `matrizBase`, que van por módulo y ya tienen
  'finanzas': lo único que ata la colección a su módulo es la entrada de `moduloDe()`,
  y eso lo verifica `functions/test-categorias-comprobante-rules.mjs` contra el
  emulador (20/20; sin la entrada, `permission-denied` para los cinco roles, `dev`
  incluido). Desplegado SOLO en demo.
- `proveedoresExternos` → 'finanzas' (mismo frente, B3): la entidad proveedor externo
  (aseguradora, contador, estación de servicio). Mismo perfil y mismo razonamiento que
  `categoriasComprobante`: 0 celdas nuevas en el fixture y en `matrizBase`; la entrada de
  `moduloDe()` la verifica `functions/test-proveedores-externos-rules.mjs` (20/20; sin
  la entrada, `permission-denied` para los cinco roles). Desplegado SOLO en demo.
- `comprobantesExternos` → 'finanzas' (mismo frente, B4a): el comprobante del proveedor
  externo, la deuda que el pago de B5 va a imputar. Mismo perfil y mismo razonamiento:
  0 celdas nuevas en el fixture y en `matrizBase`; la entrada de `moduloDe()` la
  verifica `functions/test-comprobantes-externos-rules.mjs` (20/20; sin la entrada,
  `permission-denied` para los cinco roles, `dev` incluido). Sin índice compuesto: la
  lectura es por rango sobre `periodo`. Desplegado SOLO en demo.
  Las tres colecciones del frente nacen vacías en Vantruck: lo que hay que deployar y
  cargar el día del corte está en la skill `migracion-vantruck`, "Checklist — migración a
  Vantruck: frente comprobantes y pagos a proveedores externos".

## Convenciones

- **Interfaces:** definidas en `src/app/interfaces/`. Usar siempre interfaces tipadas, nunca `any`.
- **Logging:** toda mutación de datos debe quedar registrada con acción (`ALTA`, `EDITAR`, `BAJA`, `RESTAURAR`), nombre de colección e ID del registro. Un solo mecanismo: `LogRegistroService` sobre la colección `registroLog`, con `agregarAlBatch` como una escritura más dentro del mismo batch o transacción atómica del negocio (y `registrarError` en el `catch`). El rol `dev` queda excluido del log. La colección vieja `logs` es histórico congelado, sin escritores: la lee sólo `RegistroComponent`, directo por `DbFirestoreService`. Detalle y cobertura: skill `subsistema-log`.
- **IDs secuenciales:** usar `NumeradorService` al crear operaciones o facturas — nunca generar IDs manualmente.
- **Locale argentino:** fechas en `dd/MM/yyyy`, miles con `.` y decimales con `,`. Hay servicios de formateo para ambos.
- **Fechas:** todo pasa por `shared/utils/fecha.util.ts`. Fecha de negocio = string 'YYYY-MM-DD', operada como string o por partes; nunca `new Date('YYYY-MM-DD')` (medianoche UTC = 21:00 del día anterior en Argentina) ni `toISOString()` para obtenerla (desde las 21:00 da mañana). "Hoy" = `hoyNegocio()` (huso fijo de Argentina, igual en el cliente y en las Cloud Functions). Instantes = ISO UTC completo (`new Date().toISOString()`), mostrados con `instanteLegible`. Detalle en la skill `lazy-loading-y-fechas`, subsección "Fechas".
- **Guía de Finanzas:** la pantalla `finanzas/guia` (`FinanzasGuiaComponent`, texto estático en su plantilla) explica el circuito y el vocabulario del módulo. Cambiar una regla de Finanzas —un umbral, un tramo, una condición de estado, un prefijo de numeración— implica actualizar esa plantilla en el mismo cambio; si no, la guía miente.
- **Formularios:** Reactive Forms (`FormBuilder`). Directivas propias manejan CUIT, solo-letras, solo-números y fechas. **CUIT:** el formato lo valida `ValidarService.cuitFormato` (clave `cuitInvalido`) y el dígito verificador `ValidarService.cuitDigitoVerificador` (clave `cuitDigito`), en los seis formularios de entidad (cliente, chofer, proveedor, vendedor, proveedor externo, comprobante externo). El dígito verificador **se valida sólo con el control `dirty`**: una entidad con un CUIT heredado que no pasa el módulo 11 tiene que seguir siendo editable si nadie toca el CUIT. El cálculo vive una sola vez, en `cuitDeTexto` + `cuitValido` de `shared/utils/datos-empresa.util.ts`; `PerfilesFacturacionComponent.cuitConVerificador` lo usa **siempre, sin la guarda, a propósito** (los perfiles no tienen legado), así que son dos validadores y no uno.
- **Modales:** `ng-bootstrap NgbModal`. Modales reutilizables en `shared/modales/`, específicos dentro del módulo feature.
- **Estilo de código:** respetar el estilo existente en cada archivo que se modifique — nombres de variables, indentación, estructura — sin imponer patrones nuevos salvo que se indique explícitamente.
- **Finales de línea:** LF en todo el repo, definido en `.gitattributes` (`* text=auto eol=lf`; solo `.bat`/`.cmd`/`.ps1` en CRLF) y `.editorconfig` (`end_of_line = lf`). Archivos nuevos en LF. Si una herramienta deja CRLF, Git lo normaliza al commitear.

## Forma de trabajo

- Antes de implementar: explicar qué va a hacer y cómo encaja con lo existente.
- Respuestas concretas, sin relleno.
- Si algo es ambiguo, preguntar antes de asumir.
- No refactorizar funcionalidades existentes salvo que se indique explícitamente.
- Cloud Functions están disponibles (plan Blaze) — evaluar caso por caso si una solución
  nueva conviene en el cliente o en una Cloud Function, sin asumir la vieja limitación del
  plan gratuito.
- Instrucciones para Claude Code: entregar en un único bloque de código (con botón de
  copiar), incluyendo razonamiento y todos los archivos/ediciones BUSCAR-REEMPLAZAR — no
  repartidas en varios bloques separados dentro de la respuesta.
- Acceso a datos de Firebase: lectura en **demo** permitida cuando hace falta para relevar o
  verificar. **Producción (Vantruck): nada, ni lecturas.** Escrituras, migraciones o deploys
  —reglas e índices incluidos—: **en ningún proyecto sin que se pida explícitamente.**
- Documentación (CLAUDE.md, skills, docs/): **no citar números de línea.** Se rompen con
  cada edición y una cita falsa manda a leer el código equivocado. Citar el archivo y el
  nombre del método (o del componente, la función, la sección del template).
- Antes de cambiar qué hace un gesto sobre una operación, ubicarlo en la máquina de
  estados (skill `modulo-operaciones`); no inferir la semántica leyendo el método suelto.

## Contexto adicional

- Desarrollador autodidacta — primer proyecto serio.
- Se planean apps complementarias futuras: depósito, ruteos, app para choferes.

## Patrones establecidos (invariantes del proyecto)

### Servicios por entidad
Cada entidad tiene dos servicios dedicados:
- `XxxService`: maneja estado en memoria (BehaviorSubject), operaciones de escritura
  coordinadas y lógica de negocio específica del dominio
- `XxxFactoryService`: construye y valida objetos tipados a partir de datos del formulario

**El factory NO toca la base de datos ni inyecta otros services: solo construye.** Recibe
los datos ya resueltos (campos de formulario y/o entidades completas) y devuelve el objeto
tipado. Si construir un objeto requiere otras entidades (ej. una Operacion necesita el
Cliente y el Chofer vivos para extraer snapshots), quien llama al factory resuelve esas
entidades y se las pasa ya resueltas.

**Patrón puente (resolución de IDs).** Cuando un `XxxService` necesita construir un objeto
a partir de IDs de otras entidades, actúa de puente: resuelve cada ID contra el getter
síncrono del service correspondiente (ver "Estado en memoria") y le pasa las entidades
resueltas al factory. Ejemplo: `OperacionService.crearOperacionesDesdeAsignacion` resuelve
cliente/chofer/proveedor por ID y delega a `OperacionFactoryService.crearOperacionBase`.
La resolución que falla no aborta la tanda: se recolectan los errores y se devuelven junto
con los objetos creados, para que el componente avise al usuario.

### IDs
Todos los IDs son string (Firebase document ID).
- El campo `idXxx` se asigna en `XxxService` desde `ConIdType.id` al recibir datos de Firestore
- `toFirestore()` excluye `idXxx`, `id` y `type` antes de escribir en Firestore
- Los IDs numéricos legacy tienen comentario TODO en las interfaces no migradas

### Snapshot + ID para registros históricos
Las entidades que son registros históricos (ej. `Operacion`) NO embeben los objetos
relacionados completos. Guardan, por cada entidad relacionada, un snapshot mínimo con el
ID canónico + los campos congelados al momento del alta. Criterio de qué va al snapshot:
- **Datos de exhibición histórica** (razón social, nombre, patente, CUIT al momento del
  alta) — al snapshot, para mostrar sin leer la entidad viva y para preservar la verdad
  histórica aunque la entidad cambie después.
- **Datos de cálculo** (contratación, tipo de tarifa, etc.) — NO se congelan; se resuelven
  por ID contra el `XxxService` vivo en el momento que se necesitan.

### Estado en memoria
- BehaviorSubject en XxxService, nunca en localStorage para datos de colecciones
- `init()` se llama desde HomeComponent al arrancar la app
- **Ningún dato de otro usuario sobrevive en memoria** (frente eje de sesión, bloque 2c).
  Los catálogos que sólo inicia `HomeComponent` (Choferes, Proveedores, Clientes,
  Tarifario, CategoríaDocumentación, Legajos) cortan su suscripción anterior con un
  Subject `reinicio$`, vacían su estado y vuelven a suscribir en cada `init()`: el
  `destroy$` de un servicio root no se dispara nunca, y sin el corte cada recreación de
  `HomeComponent` sumaba listeners. Los que llaman varios componentes contando con que
  sea idempotente (`NoDisponibilidadService.init`, `VendedorService.init`) o que se
  re-cargan por rango o fecha (`OperacionService.cargarOperaciones`,
  `AsignacionService.cargarFecha`) vacían sólo si cambió el uid de la sesión (o si el
  listener murió); el borrador en curso del tablero de asignaciones no se le entrega a
  otro usuario. La red de fondo es la carga completa de `/login` del cierre de sesión.
  Un servicio nuevo con estado en memoria tiene que cumplir lo mismo.
- Los componentes se suscriben directamente al observable del servicio
- **Getter síncrono:** cada XxxService expone un `getXxxActuales()` que devuelve el array
  actual del BehaviorSubject (`.getValue()`), para que otros services resuelvan entidades
  por ID sin suscribirse (ver "Patrón puente").
- **Carga por rango (Operaciones):** las colecciones acotadas por consulta (ej. Operaciones,
  que se traen por rango de fechas, no completas) usan un BehaviorSubject que se REEMPLAZA
  entero en cada carga, no acumula. Al cambiar de rango se cancela la suscripción anterior
  con un Subject dedicado (`cancelarRango$`) + `takeUntil(merge(destroy$, cancelarRango$))`,
  para no dejar streams superpuestos. Difiere del patrón de catálogos completos
  (Clientes/Choferes/Proveedores), que acumulan added/modified/removed.

### Escritura en Firestore
Alta/edición/baja simple (Clientes/Choferes/Proveedores y sus sub-entidades
`vehiculos`/`legajos`, más Legajos como módulo propio — categorías de documentación,
visibilidad, documentación): migradas al mecanismo nuevo (ver la skill
`subsistema-log`). Escrituras de un solo doc: helpers privados `crearConLog()`/
`editarConLog()`/`eliminarConLog()` en el propio `XxxService`. Cascadas (entidad
principal + N relacionadas, ej. chofer + vehículos + legajo): un único
`EscrituraBatch[]`/`commitBatch` por cascada, armado a mano en el método (no vía los
helpers de 1 escritura), con un `agregarAlBatch` por cada escritura real — atomicidad
completa sin perder granularidad de log (Frente 2). **Baja con papelera (Frente
Papelera):** para Cliente/Chofer/Proveedor/Operación es un único
`EscrituraBatch[]`/`commitBatch` por cascada, igual que
alta/edición, con `PapeleraService.prepararBajaEnBatch()` armando el evento +
objetos archivados por referencia (en vez de un objeto compuesto embebido) y
`restaurarXxx()` en el `XxxService` dueño para la restauración — ver la skill
`subsistema-papelera`.

### Operaciones compuestas
Las operaciones que afectan múltiples entidades viven en XxxService, no en el componente:
- `guardarXxxConRelaciones()`: alta/edición de entidad principal + entidades relacionadas
- `eliminarXxxConRelaciones()`: baja en cascada + papelera

### Tablas

Dos componentes de tabla, no uno. `TablaGenericaComponent` es el de los listados CRUD;
`TablaListadoComponent` (`shared/tabla/tabla-listado/`, selector `app-tabla-listado`) es el
camino nuevo, usado por Finanzas y Facturación — ver "Tabla de listado" más abajo.

`TablaGenericaComponent` para los listados CRUD:
- El componente padre define `columnas: ColumnaTabla[]`, arma `filas: any[]`
  con los datos aplanados y `_objeto` como referencia al original,
  y define `acciones: AccionTabla[]` con handlers
- El filtro de visibilidad (visibles/todos) lo maneja el padre
- Los botones del toolbar (alta, descarga, visibilidad) quedan fuera de la tabla
- Celdas: `claseCelda` (badge) y `accionCelda` (enlace que ejecuta una acción, ej. abrir
  la ficha de entidad), los dos opcionales

### Tabla de listado

`TablaListadoComponent` (`shared/tabla/tabla-listado/`, genérico `<T>`), con sus interfaces
en `interfaces/tabla-listado.ts`. Es el camino nuevo y **el lugar donde hoy vive el gating
por permiso de las acciones de fila** en Finanzas y Facturación.

- **No filtra:** el caller le pasa `items` ya filtrado y lo recalcula cuando cambian datos o
  filtros, no con un getter. Ordena internamente por encabezado.
- `ColumnaListado<T>`: `key`, `label`, `valor(item)`, `orden?` (sin ella la columna no es
  ordenable), `tipo` (`'texto'` | `'numero'` | `'moneda'`), `align`, `clase` (estática o por
  fila) y `enlace?(item)`, que muestra la celda como `[routerLink]`.
- `AccionListado<T>`: `id` (identidad de negocio — es lo que emite `(accion)` y lo que lee el
  caller), `label`, `clase`, **`permiso?: 'modulo.accion'`** (misma sintaxis que
  `*appPermiso`), `visible?(item)` y `deshabilitada?(item)`.
- **El componente inyecta `PermisosService`** y resuelve `permiso` en `tienePermiso`,
  filtrando a `accionesPermitidas` en `ngOnChanges` cuando cambia el input `acciones`. Sin
  permiso la acción **no se muestra** (se oculta, no se deshabilita) — mismo criterio que
  `*appPermiso` y que el getter `visible` de los `app-btn-*`. Sin el campo `permiso`, la
  acción siempre se muestra.
- **Permiso y regla de negocio quedan separados:** `permiso` decide si la acción existe;
  `deshabilitada(item)` y el input `bloqueada` deciden si está habilitada. `ejecutar()`
  repite el chequeo antes de emitir.
- A diferencia de los `app-btn-*`, el `(click)` vive en el `<button>` real del componente y
  el caller escucha el `@Output() accion`: **no tiene el bug del listener en el host** (ver
  la skill `botones-y-permisos`).
- Evalúa el permiso una sola vez por cambio de `acciones`, igual que `*appPermiso` en su
  setter.
- Consumidores (28 acciones con `permiso`): `finanzas-cuentas`, `cuenta-entidad`, `listado-movimientos`,
  `finanzas-proveedores-externos`, `finanzas-comprobantes-externos`, `borradores-liq`, `facturacion-emitidos`,
  `facturacion-facturados` y `facturacion-revertidos`.

### Formularios en modo vista
Usar `form.disable()` y `formTipoTarifa.disable()` en ngOnInit cuando
`fromParent.modo === 'vista'`, no clases CSS.

### Migración de datos
Cada módulo tiene su XxxMigrationService con:
- Backup previo via MigrationBackupService
- Transformación de documentos con mapeo viejo→nuevo de IDs
- Verificación final de cantidad de documentos
- Métodos de corrección separados para limpiar campos residuales

### Operatoria compleja atómica (Operaciones en adelante)

Los módulos con operatorias que afectan varias entidades de forma atómica (alta de N ops + tablero) escriben **directo a `DbFirestoreService`** mediante un batch o transacción atómica (`commitBatch` / `commitEnTransaccion`), con el log como una escritura más dentro de ese mismo batch (`LogRegistroService.agregarAlBatch`).

**Distinción clave (cuántas entradas de log deja un gesto, tal como está en el código):**
- *CRUD por entidad y sus cascadas* (Choferes/Clientes/Proveedores con vehículos y legajo, y sus bajas/restauraciones con papelera): **una entrada por escritura real** (un `agregarAlBatch` por cada entidad tocada), todas en el mismo batch — atomicidad sin perder granularidad (skill `subsistema-log`, "Granularidad de LOG preservada" y Frente 2).
- *Operatoria compleja de Operaciones* (`altaDesdeAsignacion`, `bajaOperacion`, `bajaOperacionCerrada`, `cerrarOperacion`, `restaurarOperacion`, `recalcularPorVigencia`): **una entrada por gesto** (la acción principal del usuario), puesta por el coordinador; los movimientos derivados (tablero, InformeOp, resúmenes, comisiones) no loguean por separado y las piezas no loguean. Excepción vigente: `editarOperacion` deja dos entradas, EDITAR de la operación y EDITAR del tablero (las dos las pone el coordinador; el item se arma con `AsignacionService.actualizarItemEnLista`). El cierre en lote no es un gesto con entrada propia: deja un CERRAR por operación cerrada (el de `cerrarOperacion`, con el texto "Cierre de Operación — en lote") y un ERROR por cada falla; el lote en sí no loguea. El recálculo por vigencia, igual: un EDITAR por operación ("Recálculo por vigencia: <tarifa> desde dd/mm/aaaa", con la operación releída como `anterior`, política `unaEntrada` en una cerrada), ninguno por la corrida ni por la tanda.

**Reglas:**
- **Log:** según el caso de arriba. En Operaciones, el log vive en el método coordinador, no en las piezas.
- **Coordinación entre servicios:** el servicio primario (`OperacionService`) inyecta al secundario (`AsignacionService`), nunca al revés. El coordinador decide el CONTENIDO del batch (negocio); `DbFirestoreService` EJECUTA el batch (mecánica Firestore).
- **Pre-generación de id:** para que un documento referencie el id de otro dentro de un batch, se pre-genera el doc id (`generarId`) antes del commit.
- **Punto de entrada único:** el componente llama al coordinador (`altaDesdeAsignacion`), no a los servicios parciales por separado.

> Ya retro-aplicado a los casos compuestos de Choferes/Proveedores (chofer + vehículos + legajo): un único `commitBatch` por cascada desde el Frente 2 (skill `subsistema-log`).

### Ownership por entidad primaria (acciones que encadenan varias entidades)

Cuando un gesto del usuario toca varias entidades, lo administra el servicio de la
**entidad primaria** del gesto — identificada por el sustantivo de la acción ("dar de
baja una OPERACIÓN", "restaurar una OPERACIÓN"), no por el módulo desde donde se
dispara ni por las entidades secundarias que toca.

- **El módulo de origen** (liquidaciones, papelera, tablero-op) es solo el LUGAR del clic;
  no es el dueño de la acción. Dispara y muestra el resultado.
- **El servicio dueño orquesta:** arma las escrituras, las ejecuta atómico (`commitBatch`
  multi-colección donde se pueda), y loguea UNA vez (la acción principal del usuario).
- **Entidades secundarias con su propio servicio:** el dueño las inyecta y les pide su
  parte. Dirección única (primaria → secundaria), nunca en ciclo.
  Ej.: `OperacionService` → `AsignacionService`.
- **Servicios de apoyo de bajo nivel** (papelera, log, db): son tontos respecto al dominio.
  La papelera mueve documentos, NO sabe restaurar una op/chofer/legajo; cada servicio de
  entidad tiene su `restaurarXxx` con sus reglas. Esto evita que un servicio de apoyo se
  vuelva un dios que conoce todos los dominios.
- **Segmentación por GESTO, no por mecánica:** un método coordinador por gesto del usuario
  (`bajaOperacion`, `editarOperacion`, `restaurarOperacion`, `altaDesdeAsignacion`),
  nombrado por la intención, atómico. NO un `procesarXxx(tipo)` genérico con switch.
- **Atomicidad sin Cloud Functions:** meter en un `commitBatch` todo lo posible; lo que no
  entre, secuenciar con orden cuidado (reversible primero, irreversible al final).

#### Coordinadores bajaOperacion / restaurarOperacion (Operaciones)

- **Dos orquestadores de baja, por gesto** (`OperacionService`, ambos con
  `commitEnTransaccion`; la operación, el tablero y los InformeOp se releen
  frescos dentro de la transacción):
  - `bajaOperacion(op, motivo)` — operación ABIERTA, desde tablero-op.
    Rechaza cerradas ("se da de baja desde Liquidación").
  - `bajaOperacionCerrada(idInfOp, motivo)` — operación CERRADA, desde
    InformeOpListado (tacho por InformeOp, permiso `liquidaciones.eliminar`).
- **Reglas** (`validarBaja(op, cicloEsperado)`): sin liquidación ni proforma
  en ningún lado; ciclo igual al esperado. En la cerrada, además: el
  InformeOp y su contraparte existen, son de esa operación, están en
  'activo' y sin `idInfLiq`. Falta la contraparte → inconsistencia, aborta.
- **Piezas encapsuladas** (empujan EscrituraBatch, no commitean, no loguean):
  `OperacionService.agregarEscriturasBaja` (delete op + papelera + item de
  tablero anulado), `AsignacionService.leerTableroEnTransaccion` /
  `agregarEscrituraAnularItem`, `InformeOpService.leerEnTransaccion` /
  `agregarAnulacionInformeOp`, `ResumenOpFactoryService.escriturasSuma(op, -1)`
  (resta en `resumenesOp` con `'fusionar'`, sin lecturas — ver la skill
  `modulo-reportes`). Un único log BAJA por gesto, lo pone el orquestador.
- **InformeOp en la baja de una cerrada: se ANULAN, no se borran.**
  `existeParaOperacion` ignora los anulados, así que la operación restaurada
  se puede volver a cerrar (genera un par nuevo). Con `anulacion` {motivo,
  usuario, fecha, idEventoPapelera} (tipo `Anulacion` compartido en
  interfaces/anulacion.ts; `AnulacionLiq` es alias).
- **Resúmenes:** se revierten solo si `op.resumenProcesado`. Desde el frente
  Reportes, `escriturasSuma(op, -1)` resta el MISMO aporte que sumó el
  cierre, calculado desde la op (NUNCA leyendo el valor interno de
  `increment()`: propiedad minificada del SDK; así estaba antes del frente
  Operaciones y podía no restar nada, en silencio). Si el doc del resumen no
  existía, el merge lo crea en negativo y el Recálculo lo detecta (antes se
  omitía en silencio).
- **restaurarOperacion** (transaccional) deja la op en 'abierta' y NO descarta
  datos cargados por el usuario. Resetea exactamente cuatro cosas, ninguna
  removible: `estado` (`estadoInicial()`), `resumenProcesado: false` (si no,
  `cerrarOperacion` la rechaza para siempre), `informeOpCliente/Chofer: ''`
  (los InformeOp quedaron anulados) y `listaParaCerrar: null` (una operación
  restaurada no puede llegar pre-aprobada al cierre en lote). Aborta si ya existe la op o si el tablero
  no tiene su item. Los InformeOp no se reconstruyen. Contrato completo y
  máquina de estados: skill `modulo-operaciones`.
- **Item de asignación:** nunca se borra, se anula/reactiva
  (`anularItemEnLista`/`reactivarItemEnLista`).
- ~~Fuera de alcance: InformeVenta del cierre (comisiones) quedan sin tocar
  en la baja de una cerrada~~ — RESUELTO en el Frente Vendedores: la baja
  de una cerrada escribe `escriturasBaja` sobre `comisionesVenta`.

#### Coordinadores cerrarOperacion / editarOperacion y el cierre en lote (Operaciones)

Frente cierre en lote (terminado el 2026-11-17; diseño y registro:
`docs/disenos/cierre-en-lote.md`). Detalle de pantallas y contratos: skill `modulo-operaciones`.

- **`cerrarOperacion(op, base, msj?)`** (E1 → E2) **exige la base y recalcula y compara antes de
  escribir.** En orden:
  1. pre-chequeo de InformeOp no anulado (consulta, fuera de la transacción);
  2. `validarCierre` sobre el objeto recibido: ciclo `'abierta'`, sin banderas de proforma ni
     liquidación, sin `resumenProcesado`; `km` y multiplicadores números finitos (0 vale;
     `null`, `undefined` y `''` no); y **recálculo comparado**: `calcularCierre` sobre un
     `structuredClone` tiene que dar el mismo `valoresNuevos` que trae el objeto (no escribe
     lo recalculado);
  3. `armarCierre`, que arma las escrituras sin mutar `op`;
  4. en la transacción: relee la operación y compara contra `base` los campos de
     `CAMPOS_AJENOS_AL_CIERRE` (si alguien la editó en el medio, rechaza en vez de pisar);
     después, las guardas de ciclo y `resumenProcesado`, y el log CERRAR.

  Todo rechazo pasa por `registrarError`. `base` es obligatoria a propósito: un parámetro
  opcional sería una renuncia silenciosa a la protección para un caller futuro. Los tres
  callers y su base:
  - `ModalDetalleOpComponent.cerrarOperacion`: `opOriginal`;
  - `GeneradorOperacionesService.cerrar`: un `structuredClone` tomado antes de tocar km y
    `adExtra`;
  - `CierreLoteService.ejecutar`: la copia fresca del listener, como op y como base.

  `validarCierre` es exactamente `rechazoCierre(op)?.mensaje`: `rechazoCierre` da el mismo
  rechazo con el motivo tipado (`MotivoRechazoCierre`) que usa el lote.
- **`editarOperacion(op, base, msj?)` es transaccional, relee y toma del documento los campos
  que no posee.**
  - Antes de la transacción: `guardaDisponibilidadEdicion`.
  - En la transacción: relee la operación (no existe → rechazo); el ciclo del documento tiene
    que ser el de la copia; compara `base` contra el documento en `CAMPOS_DE_LA_EDICION`
    (edición contra edición: rechaza si difiere); relee el tablero.
  - Escribe la copia con `CAMPOS_TOMADOS_DEL_DOCUMENTO` tomados del releído
    (`tomarDelDocumento`: una operación que pasó a proforma mientras se editaba conserva sus
    banderas) y la marca calculada con `marcaResultante`.
  - Caller único: `ModalDetalleOpComponent.guardarEdicion`, con `opOriginal`.
- **Las listas de campos de `shared/utils/cierre-op.util.ts`. Leer antes de agregar un campo a
  `Operacion`.** La edición reemplaza el documento entero, así que cada campo de primer nivel
  (salvo `idOperacion`, que no se persiste) tiene que estar en **exactamente una** de tres
  listas, según qué hace la edición con él:
  - `CAMPOS_DE_LA_EDICION`: lo escribe desde la copia y lo compara contra la base. Son casi
    todos, también los que el form no muestra (fecha, chofer, tarifas base manuales…), porque
    otros escritores los tocan y la edición los reescribe igual.
  - `CAMPOS_TOMADOS_DEL_DOCUMENTO`: no los administra; los toma del documento releído
    (`estado`, `informeOpCliente/Chofer`, `resumenProcesado`).
  - `CAMPOS_CALCULADOS_EN_LA_EDICION`: ni se copian ni se toman, se calculan (`listaParaCerrar`,
    con `marcaResultante`).

  **El chequeo de tipos `CamposSinClasificar`** hace que el archivo no compile si un campo de
  `Operacion` no está en ninguna de las tres, y el error nombra el campo. **Por qué existe:** un
  campo sin clasificar se escribiría desde una copia posiblemente vieja sin que nadie lo
  compare, que es la pérdida silenciosa de una edición que el frente cerró. Meterlo en
  cualquier lista para que compile es decidir su semántica: elegir la que describe lo que la
  edición hace con él.

  **Hay una cuarta lista que el compilador no pide:** `CAMPOS_AJENOS_AL_CIERRE`, los campos que
  `cerrarOperacion` reescribe sin poseerlos y compara contra la base. El cierre escribe la copia
  entera (deuda "El cierre escribe campos que no posee"), así que un campo nuevo también pasa
  por el cierre. Si otro gesto puede cambiarlo, va en esta lista; si no, se dice por qué en el
  comentario de la lista.

  **Y dos listas más, de otros gestos, que tampoco cubre `CamposSinClasificar`** (clasifica
  para `editarOperacion`): son de escritura parcial, así que un campo que no está en ellas no se
  escribe, que es el default seguro.
  - `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`: lo que escribe la edición de un InformeOp
    (`InformeOpService.armarEscriturasEdicion`). **Si el editor gana un campo, va acá.** Lleva
    `satisfies readonly CampoDeLaEdicion[]`: un campo que este gesto escribe sin compararlo
    contra la base no compila. La comparación sigue siendo `CAMPOS_DE_LA_EDICION` entero.
  - `CAMPOS_DEL_RECALCULO_DE_ABIERTA`: lo que escribe el recálculo por vigencia sobre una
    abierta (las dos referencias, `valoresNuevos` y la marca en `null`). **Si el recálculo de
    una abierta gana un campo, va acá.** Sin comparación contra una base: el cálculo sale de la
    operación releída en la misma transacción.
- **La marca `listaParaCerrar`** (`MarcaListaParaCerrar { usuario: email, instante: ISO }` o
  `null`; ausente se lee como no marcada; nunca `undefined`) es la declaración del usuario de
  que una operación abierta está lista para el cierre en lote.
  - **Es juicio, no factibilidad:** no habilita ni impide cerrar. Decide en qué grupo de la
    revisión cae la operación y alimenta la guarda de marca del lote.
  - **La ponen sólo gestos explícitos,** con el permiso `operaciones.cerrar`:
    - la bandera de la fila de `tablero-op` (`OperacionService.marcarListaParaCerrar`:
      escritura parcial del campo y EDITAR propio);
    - el interruptor del modal de detalle en modo `editar`, que viaja dentro de
      `editarOperacion`.
  - **La borran:**
    - `editarOperacion`, con `marcaResultante`: una marca heredada se borra si `valoresNuevos`
      cambió por algo que no sea sólo `documentacion`;
    - `restaurarOperacion` (su cuarto reset).
  - **Nace `null` en el alta, y el cierre la conserva.**
    - el recálculo por vigencia (`recalcularPorVigencia`), en toda abierta que reescribe,
      cambien o no los números: aprobaba valores calculados con otra tarifa.
  - **Criterio fijado para la alerta futura** "operaciones sin datos de cierre a X días": ciclo
    `'abierta'`, antigüedad por `fecha` y marca ausente o `null`.
- **Cierre en lote.** Se entra desde `tablero-op`, con el botón "Cerrar en lote"
  (`operaciones.cerrar`). Los pasos:
  1. **Selección:** entra en modo selección y preselecciona las abiertas marcadas visibles. El
     tope `CierreLoteService.MAX_OPERACIONES_LOTE` (100) se aplica al tildar.
  2. **Validación:** "Revisar y cerrar (n)" llama a `CierreLoteService.validar`, que no
     escribe: usa las reglas del cierre individual y `armarCierre` en seco.
  3. **Revisión:** `ModalCierreLoteComponent` muestra cuatro grupos. Los avisos nunca
     bloquean; las sin marcar entran sólo con el tilde de su grupo.
  4. **Ejecución:** `CierreLoteService.ejecutar` va **en serie y llama a `cerrarOperacion`
     una vez por operación.** No reimplementa, no rodea ni replica ninguna regla del
     coordinador: si el lote necesita una regla que el coordinador no tiene, falta en el
     coordinador.

  Cada operación termina cerrada, con fallo, omitida o sin procesar. Hay Detener, y tres
  fallas seguidas cortan el lote. No hay bloqueo entre pestañas: la relectura y la base son el
  lock. La justificación del tope de 100 y de que no haya pausa ni bloqueo es la medición de
  contención del bloque 7 de la spec.

#### Coordinador recalcularPorVigencia y la herramienta (Operaciones)

Frente vigencia de tarifas y recálculo (terminado el 2026-11-24; diseño y registro:
`docs/disenos/vigencia-de-tarifas-y-recalculo.md`).

- **`OperacionService.recalcularPorVigencia(idOperacion, idsLinaje, msj)`** alinea una
  operación con el linaje de una tarifa: cada lado en el linaje queda con la versión que rige
  en `op.fecha`. Transacción: relee la operación (y en una cerrada sus dos InformeOp) y decide
  con `prepararRecalculo` sobre lo releído, nunca con el alcance.
  - **Las reglas viven en `prepararRecalculo`** (pública, no lee ni escribe; la usan el
    coordinador y el alcance, como `rechazoCierre` con el lote): ya alineada → `'yaAlineada'`
    sin escribir (en cualquier ciclo: es la idempotencia); liquidada, lado no libre, sin
    versión o con varias en la fecha → excluida; categoría que no coincide por orden y nombre
    en la versión nueva → `'noCalculable'`. El lado que no se recalcula conserva sus valores
    guardados (`componerValores`).
  - **Abierta:** escritura parcial de `CAMPOS_DEL_RECALCULO_DE_ABIERTA`. **Cerrada:** el camino
    de la edición de un InformeOp, armado con lo releído (`EdicionInformeOpService.calcular` +
    `armarEscriturasEdicion` con `unaEntrada`): operación, InformeOp con
    `datosOperacion.tarifaAplicada` re-apuntada, resúmenes, comisiones y el delta del
    `totalContraParte`. `bloqueadoPorContraparte` no excluye.
  - Resultado siempre, y todo rechazo pasa por `registrarError`.
- **La herramienta, `RecalculoVigenciaService`** (molde: `CierreLoteService`; no tiene reglas
  propias): `calcularAlcance` (sin escrituras; rango `fecha >= desde` sin tope, lectura
  agrupada de InformeOp y comisiones) y `ejecutarTanda` (en serie, una llamada al coordinador
  por operación, `TAMANIO_TANDA` = 100, Detener, corte a tres fallas). El panel
  `ModalRecalculoVigenciaComponent` se abre al guardar una versión (si el alcance no da vacío)
  o desde "Operaciones desalineadas" (`tarifas.editar`); "Continuar" **reusa el alcance**
  descontando lo procesado. La medición que fija la tanda está en el punto 4 de la spec.

## Conocimiento por módulo

El detalle de cada módulo y subsistema vive en skills que se cargan cuando corresponde, no en
este archivo. Antes de trabajar sobre un módulo, leer su skill.

| Módulo / tema | Skill |
|---|---|
| Operaciones: al tocar operaciones, tableros, operaciones-editor, carga-asignacion o no-disponibilidad | `modulo-operaciones` |
| Legajos: al tocar legajos, vencimientos o Storage | `modulo-legajos` |
| Liquidación: al tocar liquidaciones o `InformeLiqNuevo` | `modulo-liquidacion` |
| Facturación: al tocar emitidos, facturados, revertidos, vinculación de facturas o el estado de un InformeLiq (máquina de estados) | `modulo-facturacion` |
| Tarifas: al tocar tarifas, tarifas habilitadas o el cálculo de valores | `modulo-tarifas` |
| Reportes: al tocar reportes o `resumenesOp` | `modulo-reportes` |
| Vendedores: al tocar vendedores o comisiones | `modulo-vendedores` |
| Finanzas: al tocar cobros, pagos, cuentas, `movimientosFin`, proveedores externos, comprobantes externos o su informe por categoría | `modulo-finanzas` |
| Log: al escribir cualquier mutación que deba loguearse o tocar el registro | `subsistema-log` |
| Papelera: al tocar bajas, restauraciones o la papelera | `subsistema-papelera` |
| Botones y permisos: al tocar botones de acción, `PermisosService` o visibilidad por rol | `botones-y-permisos` |
| Excel/PDF: al tocar cualquier informe descargable | `exportacion-excel-pdf` |
| Lazy loading y fechas: al tocar routing, módulos, bundle o fechas | `lazy-loading-y-fechas` |
| Ficha de entidad: al tocar la ficha o enlaces a ella | `ficha-entidad` |
| Herramientas de demo: al tocar `/migracion`, la limpieza o el generador | `herramientas-demo` |
| Migración a Vantruck: antes de planificar o ejecutar la migración o un deploy a `pf-logistics` | `migracion-vantruck` |
| Shells con pestañas: al crear o modificar un componente `*-control` con pestañas | `shells-con-pestanas` |

## Deuda abierta

Deuda técnica activa. Actualizar cuando se salda.

- **Región de Cloud Functions en Vantruck** — las funciones de `pf-logistics` siguen en la región default: alinearlas a `southamerica-east1` exige delete + recreate (corte en producción) y agregar `functionsRegion` a `environment.vantruck.ts`. Detalle: skill `migracion-vantruck`.
- **Bucket de Storage de `pf-logistics`** — antes de llevar Legajos a producción hay que confirmar que el bucket existe, tiene CORS y tiene `storage.rules` desplegadas. Detalle: skill `migracion-vantruck`.
- **Corregir la cabeza del linaje** (frente vigencia de tarifas, 0.7) — la guarda de fecha es estricta: una versión nueva rige desde el día siguiente a la cabeza, nunca el mismo día. Si la cabeza se cargó mal, la corrección rige desde mañana y **los días entre el inicio de la cabeza y la corrección conservan los valores equivocados**. Se descartó permitir la fecha igual porque deja a la cabeza con intervalo vacío y dos versiones del mismo linaje vigentes a la vez. Arreglo, si hace falta: un gesto propio de corrección, no relajar la guarda. Detalle: skill `modulo-tarifas`.
- **Cancelar una versión programada** (0.8) — no existe: la baja de una cabeza programada se rechaza. **Devolverle `activo: true` a la anterior no alcanza:** `finConSucesoras` la sigue terminando en la `vigenciaDesde` de la programada, porque la sucesora manda. Es un cambio de modelo, no un gesto. Detalle: skill `modulo-tarifas`.
- **Editar la documentación de una cerrada desincroniza** (contradicción 4 del frente vigencia de tarifas) — el modal de detalle en modo `editar` sobre una cerrada pasa por `editarOperacion`, que reescribe `valoresNuevos` (la documentación entra en el cálculo) **sin tocar InformeOp, `resumenesOp` ni `comisionesVenta`**. El único detector es el aviso `'otroLadoDesfasado'` del recálculo por vigencia, que lo informa y no lo corrige. Detalle: `docs/auditorias/cierre-de-operacion.md`, B1 (nota "Superada").
- **El editor de InformeOp pisa un cambio concurrente de `observacionInforme`** — `InformeOpService.editar` reemplaza entero el InformeOp editado, y la contraparte cuando está `'activo'`, desde la copia que leyó el editor. Si en el medio alguien cambió **sólo** la `observacionInforme` de uno de los dos, la operación no cambia, ninguna guarda lo nota y la nota se pierde. Vive **sólo en el gesto manual**: el recálculo por vigencia arma el InformeOp desde la relectura dentro de su transacción, así que el frente no se apoya en el agujero. Salida, si molesta: escritura parcial del InformeOp, o comparar la observación contra la base. **En `InformeLiqService.editarInformeOp` el agujero es más chico** (frente editarInformeOp, EIL-5): ese caller toma `estado`, `idInfLiq` y `bloqueadoPorContraparte` del InformeOp releído (`tomarDelInformeReleido`, sobre el editado y sobre la contraparte que se reescribe entera), así que lo único que queda expuesto al reemplazo desde la copia son los campos que el editor posee, `observacionInforme` entre ellos. En `InformeOpService.editar` la deuda sigue igual. Diseño: `docs/disenos/editar-informe-op-en-liquidacion.md`.
- **`InformeOpNuevo` no tiene chequeo de clasificación de campos** — `Operacion` tiene `CamposSinClasificar`, que no compila si un campo nuevo queda fuera de las listas de `cierre-op.util.ts`. Su par del lado del InformeOp, `CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO` (frente editarInformeOp, EIL-5: `estado`, `idInfLiq`, `bloqueadoPorContraparte`), sólo lleva `satisfies`, que ataja un nombre mal escrito y **no una omisión**. Un campo nuevo de `InformeOpNuevo` que sea de la máquina de estados y no entre en la lista se escribiría igual desde la copia del editor en `InformeLiqService.editarInformeOp`, porque el armador (`InformeOpService.armarEscriturasEdicion`) reescribe el InformeOp entero. **Al agregar un campo a `InformeOpNuevo`:** si lo escribe otro gesto que no sea el editor, va en esa lista. El arreglo real no es un chequeo de tipos sino la escritura parcial del InformeOp, que es la salida de la entrada anterior (`observacionInforme`): con ella el editor escribiría sólo lo suyo y la lista dejaría de hacer falta.
- **El fixture L3 de las cuentas viola el invariante del saldo** — en `cuentas-finanzas.fixtures.ts`, el informe L3 (`CLIENTE_UNO`, facturado por 200) tiene un ajuste vigente M3 de 50 imputado, y su `valoresFinancieros` no lo refleja (`totalAjustado` 0, saldo 200). Por eso el spec del invariante del Mayor (`cuenta-entidad.util.spec.ts`, `base + Σ impuestos − imputaciones = valoresFinancieros.saldo`) afirma sobre una lista explícita de **diez** informes (`CONSISTENTES`), no sobre todos, con un comentario que dice por qué. **El riesgo es que alguien "arregle" la aserción en vez del dato:** sacar un informe de la lista, o relajar la igualdad, para que pase un fixture inconsistente. El arreglo correcto es el dato: poner `totalAjustado` 50 y saldo 150 en L3, sumar L3 a `CONSISTENTES` (o afirmar sobre todos) y **recapturar la foto de no regresión** (`cuentas-no-regresion.esperado.json`, `npm run capturar:cuentas`), porque el saldo de L3 cambia y con él la cuenta de `CLIENTE_UNO`, revisando el diff renglón por renglón. Trabajo chico, pero mueve la foto: por eso no entró en B7b ni en B8.
- **El alta de una entidad pisa un perfil agregado desde Facturación** — `agregarPerfilFacturacion` (`ClienteService`, `ChoferService`, `ProveedorService`; frente tipos de factura, B5b) es seguro de su lado: relee la entidad en su propia transacción y escribe sólo `perfilesFacturacion` (escritura parcial). El riesgo va en la otra dirección: los tres formularios de alta en modo edición **reemplazan el documento entero** de la entidad (`guardarCliente`, `guardarChoferConVehiculos` y `guardarProveedorConVehiculos` / `guardarProveedor` escriben con `modo: 'reemplazar'`, un `set` sin merge), así que un formulario abierto mientras se agrega un perfil desde la vinculación de una factura pisa ese perfil al guardar, sin aviso. Es la misma familia que las desincronizaciones ya registradas de `InformeOpService.editar` y de `editarOperacion` antes del frente cierre en lote —gestos que reescriben desde una copia posiblemente vieja—, pero **este frente amplió la exposición**: antes el único escritor de `perfilesFacturacion` era el alta, y ahora hay dos pantallas escribiendo el mismo documento. Arreglo: escritura parcial, o comparación contra una base, en los tres altas, que es el patrón que ya aplica `editarOperacion` (base obligatoria, relectura en la transacción). Frente propio: toca los tres formularios.
- **Baja y restauración de operaciones — pendientes chicos** — la guarda "el tablero no tiene el item" de `restaurarOperacion` quedó sin probar (falla cerrada; probablemente aparezca en la migración); ops cerradas con `resumenProcesado` falsy (legado) no restan en la baja pero suman al recerrar (existen, y son casi todas: en producción, 8.376 de las 9.259 operaciones no tienen el campo y 883 lo tienen en `true`, ninguna en `false`, medido el 2026-12-21; se corrige con el Recálculo de `/migracion`); dos títulos distintos para el éxito de la baja y el tacho de `informe-op-listado` sin deshabilitar mientras `guardando`. Detalle: skill `modulo-operaciones`.
- **`timestamp` del tablero al anular o reactivar un item** — el camino nuevo no lo actualiza (el legado, `AsignacionService.reactivarItem`, ya eliminado, sí lo hacía). **Antes de arreglarlo, verificar qué lee ese `timestamp`:** si algo lo usa para invalidar caché, una baja o una restauración son invisibles para ese mecanismo. Detalle: skill `modulo-operaciones`.
- **Preguntas abiertas de baja y restauración** — coherencia en datos entre `op.estado` y los InformeOp; items del tablero sin `idOperacion` coincidente. (Dos preguntas que figuraban acá las contestó la auditoría `docs/auditorias/cierre-de-operacion.md`: `firestore.rules` no impone nada según el estado de la op —no referencia `resource.data` ni `request.resource.data` en ninguna regla—, y `lockLiquidacion` es campo muerto, ver la entrada siguiente.) Detalle: skill `modulo-operaciones`.
- **Cierre de operación — deuda menor fuera del frente cierre en lote**, que quedó sin tocar a propósito (auditoría `docs/auditorias/cierre-de-operacion.md`):
  - `lockLiquidacion` es campo muerto confirmado: está declarado en `Operacion` y no tiene escritores ni lectores de dominio en `src/`, `functions/src` ni `firestore.rules`. Sólo figura en `CAMPOS_DE_LA_EDICION`, que lo copia y lo compara si un documento lo tuviera. No reusarlo para otra cosa.
  - Queda un `console.log` en `ModalDetalleOpComponent.ngOnInit`.
  - El Swal de confirmación de `ModalDetalleOpComponent.cerrarOperacion` dice "Guardar" en el botón.
  - El JSDoc de ese mismo método dice "registro de tarifa eventual best-effort", y el coordinador lo hace atómico.
  - Los `errores` que devuelve `ValoresTarifaService.calcularCierre` se descartan sin registro en `ModalDetalleOpComponent.recalcular` y en `GeneradorOperacionesService.cerrar`.
  - `TableroOpComponent.puedeEditar` y `puedeEliminar` comparan contra la etiqueta de la fila, no contra `estado.ciclo` (`puedeCerrar` ya compara contra el ciclo desde el bloque 4 del frente).
  - **Los dos mensajes de 1.1 quedaron sin decidir.** Sin valores calculables, `validarCierre` rechaza con `MENSAJE_SIN_VALORES` sin los `errores` del recálculo. Las dos `tarifaAplicada*` nulas sin ser eventual salen por el `throw` de `ResumenOpFactoryService` dentro de `armarCierre`, no por una guarda con su motivo. La spec proponía otros textos y no se aplicaron para no cambiar lo que ve el cierre individual (`docs/disenos/cierre-en-lote.md`, 1.1).
- **El rechazo del coordinador no está tipado** (frente cierre en lote, bloque 7) — `cerrarOperacion` devuelve sus rechazos como texto. Por eso el lote no puede distinguir "otra pestaña ya la cerró" de una falla real. Una operación cerrada desde otra pestaña sale como omitida sólo si el listener ya trajo el cierre; si no, la rechaza el coordinador (InformeOp existente o relectura cerrada) y cuenta como fallo. **Consecuencia:** dos lotes sobre selecciones superpuestas pueden cortar por tres fallas seguidas con el texto "red, permisos o contención", que ahí es un diagnóstico equivocado. No se pierde nada (lo cerrado queda cerrado, el resto abierto y sin cambios) y un segundo intento lo resuelve. **Arreglo, si alguna vez molesta:** que `cerrarOperacion` devuelva un motivo distinguible cuando encuentra la operación ya cerrada, y que el lote lo cuente como omisión. No replicar la regla en el lote. Detalle: `docs/disenos/cierre-en-lote.md`, bloque 7.
- **El lote no emite el evento "se cerraron N operaciones"** — se dejó afuera a propósito porque es aditivo y no existe la capa de eventos. **Cuando exista**, el lugar es el final de `CierreLoteService.ejecutar`, con el `ResumenEjecucionLote`: cantidad de cerradas, fallas y omitidas. No va por operación: cada cierre ya deja su CERRAR en `registroLog`. Detalle: `docs/disenos/cierre-en-lote.md`, "Fuera de alcance".
- **El cierre escribe campos que no posee** — `OperacionService.cerrarOperacion` escribe todos los campos de primer nivel de la copia que recibe (km, multiplicadores, documentación, etc.), no sólo los suyos (`estado`, `resumenProcesado`, `informeOpCliente/Chofer`). La dirección de fondo es que los coordinadores escriban sólo lo que poseen y tomen el resto del documento releído; `editarOperacion` ya lo hace (bloque 2 del frente cierre en lote), y la edición de un InformeOp también (frente vigencia de tarifas: escritura parcial de `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`): toma `estado`, `informeOpCliente/Chofer` y `resumenProcesado` del documento releído (`CAMPOS_TOMADOS_DEL_DOCUMENTO`) y compara los que escribe contra la base que le pasa el caller (`CAMPOS_DE_LA_EDICION`, `shared/utils/cierre-op.util.ts`). El cierre no puede todavía porque en modo `cerrar` **es** el guardado del form de `ModalDetalleOpComponent`: lo que el usuario tipea ahí nunca pasa por `editarOperacion`. Arreglo real, frente propio: desacoplar guardar de cerrar en el modal. Mientras tanto la protección es la concurrencia optimista de `cerrarOperacion` (base obligatoria, `CAMPOS_AJENOS_AL_CIERRE`; `docs/disenos/cierre-en-lote.md`, 1.5). **No "arreglar" la asimetría haciendo que el cierre tome esos campos de la relectura:** descartaría lo que el usuario acaba de cargar en el modal.
- **Deuda menor del tablero de asignaciones** — el borrador del tablero se pierde con F5. Detalle: skill `modulo-operaciones`.
- **operaciones-editor / Tarifas** — estilos SCSS de tarifa duplicados sin consolidar, y el patrón `@if` obligatorio para bindear tarifas nullable. Detalle: skill `modulo-operaciones`.
- **Fix de altura del modal limitado a `tablero-op`** — el ajuste que estira `carga-asignacion` dentro del modal vive en `tablero-op.component.scss`: otro caller que abra ese modal tiene que replicarlo. Detalle: skill `modulo-operaciones`.
- **Migración de `noOperativo`** — la colección anterior de no disponibilidad quedó sin lectores: 6 documentos en demo y 74 en producción (23 con `activa: true`, 8 sin `hasta`; los 74 con `idChofer` numérico que resuelve contra `choferes`, medido el 2026-12-21), con la forma y el trabajo de "Datos de la colección anterior" en `docs/disenos/no-disponibilidad.md`. **Va después de la migración de Choferes**: 3 de los 6 de demo tienen `idChofer` numéricos del modelo viejo que sólo resuelven con su mapeo; al revés, se pierden.
- **Mapeo de `noOperativo` en `firestore.rules`** — se saca recién cuando termine esa migración.
- **`manager` sin lectura en lo que abre** (C1 del eje de sesión) — `manager` pasa `canMatch` en seis rutas (`clientes`, `choferes`, `op`, `proveedores`, `liquidacion`, `legajos`), pero `permitido()` no le da `leer` en ningún módulo salvo `legacySoloLectura`: los nueve listeners del arranque le devuelven `permission-denied` y ve la app vacía. La red de sesión inválida no actúa ahí a propósito (Auth y app de acuerdo = matriz, no sesión). Frente diferido de reglas y matriz. Detalle: skill `botones-y-permisos`.
- **Un `signOut` que falla se deshace en el próximo F5** (C6 del eje de sesión) — `cerrarSesion` limpia la sesión de la app antes del `signOut`; si `signOut` lanza, Auth queda autenticado y la reconciliación del próximo arranque reconstruye la sesión. Aceptado: `signOut` es local y muy raro que falle. No se construyó una marca de "cierre pedido".
- **Huecos conocidos en la cobertura del LOGOUT** — un cierre por la red de sesión inválida no escribe LOGOUT (no es un gesto y no hay token con el que escribirlo; el cierre por inactividad sí lo escribe), y el LOGOUT de `cerrarSesion` y el del cierre por inactividad se esperan como mucho 3 s antes de la recarga: sin conexión se pierden (antes, el logout quedaba colgado para siempre). Detalle: skill `subsistema-log`.
- **Listeners fuera de la red de sesión inválida** — si su sesión muere, no avisan. Cumplen el invariante de memoria del bloque 2c, no el de la red. Los usos de `vigilar()` son 14: los 11 del arranque —`ChoferService.init` (×2), `ProveedorService.init`, `ClienteService.init`, `TarifarioService.init` (×3), `CategoriaDocumentacionService.init`, `LegajoService.init`, `NoDisponibilidadService.init` y `OperacionService.cargarOperaciones`— más `CategoriaComprobanteService.init`, `ProveedorExternoService.init` y `ComprobanteExternoService.cargarPeriodos`, que no son del arranque (los abren las pantallas de Finanzas) y nacieron dentro de la red. **Quedan afuera 15** (lista completa al 2026-11-10, auditoría de capas de acceso, más `observarComprobantesAbiertos`, que sumó B6 del frente comprobantes externos con el mismo patrón que los otros listeners de su servicio): `VendedorService.init`, `AsignacionService.cargarFecha`, `AsignacionService.getTableroPorFecha`, `VencimientosComponent.ngOnInit`, `RegistroComponent.consultarRegistro`, los seis de `FinanzasConsultaService` (`observarInformesAbiertos`, `observarComprobantesAbiertos`, `observarMovimientosConSaldo`, `observarMovimientosPorFecha`, `observarCuentaEntidad`, `observarFacturadosPorFechaFactura`), `InformeLiqConsultaService.observarPorEstado`, `InformeLiqService.observarBorradores`, `InformeOpService.observarPorPeriodo` y `observarAnuladosPorPeriodo`, `LiquidacionVentaService.observarPorPeriodos`, `ComisionVentaConsultaService.observarDelMes` y `observarPendientes`, y `ResumenOpConsultaService.observar`. Antes esta entrada nombraba sólo los dos primeros.
- **Preferencias de UI compartidas entre usuarios del mismo navegador** — las cinco claves de `localStorage` de `tablero-op` e `informe-op-listado` ya no se borran en el login: el cliente o chofer filtrado por un usuario le aparece al siguiente. Arreglo: namespacearlas por uid. Cruza con "`OpRow` declara `[key: string]: any`": `op_cols` es el `JSON.parse` sin validar de esa entrada, y se arreglarían en la misma pasada. Detalle: skill `modulo-operaciones`.
- **`/carga` sin propósito claro** — sólo espera 3 s y navega a `/op`. Si el valor es visual, la espera debería justificarse; si no, la pantalla sobra. Dato para la decisión: desde el eje de sesión, `index.html` tiene un spinner de arranque, así que el camino del login tiene ese spinner **y** los 3 s de `/carga`. Frente de UX.
- **La pestaña "Registro" está comentada en `AjustesControlComponent`** — `RegistroComponent` (histórico congelado de `logs`) no tiene entrada en la UI para ningún rol; sólo se llega escribiendo `/ajustes/registro`. Detalle: skill `subsistema-log`; afecta la primera verificación del corte en `migracion-vantruck`.
- **Criterio de acceso de `demo` al módulo Ajustes** — cinco capas en desacuerdo (`canMatch`, rutas hijas, `redirectTo`, sidebar y reglas). Decidido, pendiente de aplicar: Ajustes pasa a `dev`/`admin`, con el costo de `empresa` (F8b). Frente diferido de reglas y matriz. Detalle: skill `botones-y-permisos`.
- **Módulos de `permitido()` sin equivalente en `ModuloReglas`/`matrizBase`** — `historicoSoloLectura`, `desarrollo` y `vencimientos`. Mismo frente diferido. Detalle: skill `botones-y-permisos`.
- **El invariante de rutas no recorre los routings de feature** — `invariante-rutas.spec.ts` (toda ruta con `roles` declara `lee`, y cada módulo de `lee` le da `leer` a cada rol) sólo junta las rutas de `raiz-routing`, `ajustes-routing` y `legajos-routing`. Quedan fuera de la verificación `operaciones`, `choferes`, `clientes`, `proveedores`, `liquidacion`, `nueva-facturacion`, `finanzas-nueva`, `reportes`, `tarifas`, `vendedores` y `desarrollo` (`componentes/`). Hoy ninguno declara `roles` en una ruta hija (heredan el `canMatch` de `raiz-routing`), así que no hay una ruta sin verificar: el agujero es que una ruta hija nueva con `roles` en cualquiera de ellos pasaría sin que el spec la vea. Arreglo: sumarlos al spec. Encontrado en B2 del frente comprobantes y pagos a proveedores externos.
- **Filtro por colección del Registro de actividad incompleto** — `COLECCIONES_REGISTRO_LOG` (`registro-log-consulta.service.ts`) no tiene 9 colecciones que ya escriben en `registroLog`: `users`, `informesOp`, `informesLiq`, `tarifas`, `tarifasEspeciales`, `registrosOpEventuales`, `vendedores`, `liquidacionesVenta` y `configuracion`. Sus entradas se ven sin filtrar, pero no se pueden filtrar por colección. Detalle: skill `subsistema-log`.
- **Cuatro copias de `escapar`** — en `modal-no-disponibilidad`, `operaciones-editor`, `vendedor-historial` y `shared/utils/texto-html.util.ts`: unificar sobre `escaparHtml`/`textoAHtml` del util.
- **Cuatro copias de los selects de dirección** — los selects encadenados de provincia / municipio / localidad contra `DomicilioService` (API Georef) están copiados en línea en `ClienteAltaComponent`, `ChoferesAltaComponent`, `ProveedoresAltaComponent` y `ProveedorExternoAltaComponent` (Finanzas): cada uno con sus listas, sus `select*` y su carga. Unificar en un componente compartido que tolere una dirección parcial o vacía (la del proveedor externo es opcional; las otras tres exigen completitud en su propio `onSubmit`).
- **El editor de líneas de impuesto existe dos veces** — `ImpuestosFacturaComponent` (`shared/impuestos-factura/`, frente tipos de factura, B5b: las líneas de una factura vinculada, con la base del informe y el total del QR como inputs) y el editor en línea de `ComprobanteExternoAltaComponent` (Finanzas), que además administra neto y total tipeado. Se solapan sólo en el editor de líneas: el tipo de impuesto, el detalle, la alícuota según `modoAlicuota` y el importe. No se unificó a propósito para no refactorizar un frente cerrado en medio de otro. Consolidar es barato: apuntar el formulario del comprobante externo al componente nuevo, con su `FormArray` adentro del form y el neto y el total como inputs.
- **Tamaño del texto: cómo quedó el sistema y qué queda fuera** (frente base tipográfica, cerrado el 2026-12-15; reemplaza a "Tamaños de letra copiados por componente") — la copia por componente está saldada: `font-size: 1.3rem` estaba copiado en 42 hojas de `src/app` antes del frente y hoy no está en ninguna, y el mixin `tipografia-formulario` (`shared/estilos/_formulario.scss`) se retiró. **Cómo quedó:** el tamaño del texto es una sola perilla, `--bs-body-font-size` (`1.3rem`, 12,48 px) en el `:root` de `src/styles.scss`, que leen `body` y `#content`. `html { font-size: 60% }` quedó como unidad de **longitud** de toda la app (1rem ≈ 9,6 px: de ahí cuelgan los `rem` de Bootstrap y los de layout de las hojas) y no se normaliza. Las reglas globales que reponen los tamaños de Bootstrap están en `em` y acotadas a `:where(#content, .modal)`. Las hojas de componente escriben tamaños en `em`, sólo para acentos con intención; una regla sobre una familia entera de elementos, o un `:host` con `font-size`, no se escribe: la familia hereda la base. Decisiones, excepciones y por qué: `docs/disenos/base-tipografica.md`. **Lo que queda fuera de la base:** el sidebar y las pantallas fuera de `HomeComponent` (login, `forgot-password`, `/carga`, `/limbo`, `pagenotfound`) siguen heredando del `<h1>` sin cerrar de `index.html` (entrada "Tras Lazy loading + fechas"), y el login y `forgot-password` llevan sus tamaños en `px`. Cerrar ese `<h1>` es el frente que las sumaría a la base.
- ~~**La pantalla de Resumen de Finanzas tiene la fuente muy chica**~~ — RESUELTA en el frente base tipográfica (B2), y no por el camino que proponía esta entrada (incluir el mixin, que se retiró): el cuerpo de la pantalla subió con la base, de 9,6 a 12,48 px, y las tarjetas conservan su proporción en `em` en `finanzas-resumen.component.scss` (`.tarjeta-valor`, `.tarjeta-label`, `.tarjeta-detalle`, `.eje`). Lo que quedó de esa pantalla es de cifras, no de tamaño: ver "Importes sin cifras tabulares".
- **Cifras tabulares: cómo quedó el sistema** (frente UX de escritorio, cerrado el 2026-12-16, UX-2 y UX-3; reemplaza a "Importes sin cifras tabulares") — `font-variant-numeric: tabular-nums` se declara **una sola vez, en `body`** (`src/styles.scss`), y se hereda a toda la app: `#content`, el sidebar, el login y los modales de ng-bootstrap y SweetAlert2. Una segunda regla calca el selector del reboot de Bootstrap (`button, input, optgroup, select, textarea`) con `font-variant-numeric: inherit`, porque los controles de formulario no heredan solos: las hojas del navegador les aplican la abreviada `font`, que resetea la propiedad, y el reboot no la repone. Alcanza a **todo dígito**, no sólo a los importes (fechas, números de operación, hojas de ruta): fue decisión explícita. Las 45 declaraciones de `tabular-nums` en 33 hojas y las 24 de `font-family: "Inter", …` (Inter nunca se cargó) se retiraron. El caso testigo de la entrada vieja señalaba la tabla equivocada: lo que partía eran los tops de Resumen de Finanzas, no las alertas, y era ancho de fuente más un `nowrap` faltante, que UX-6 agregó. **Advertencia, la más importante para el futuro:** "la fuente del sistema ya es tabular" es **falso como afirmación general**. Medido con Segoe UI, sin la propiedad los dígitos ya son tabulares en los pesos 400 y 700, pero no en 300, 500 ni 600, que son justo los de los números con énfasis (el `500` de `.col-numero`, el `600` de las tarjetas de Finanzas, el `500` que el `<h1>` sin cerrar les da al sidebar y a las pantallas fuera de `HomeComponent`). Sacar la declaración global razonando lo contrario rompería esos casos. Detalle y medición: `docs/disenos/ux-numeros-anchos-y-respuesta.md` (UX-2, §6).
- **Layout de escritorio: anchos y scroll** (encontrado en el frente base tipográfica; diseño: `docs/disenos/base-tipografica.md`, §7 y §8). **El ancho mínimo soportado es 1366 px**, el monitor más chico en uso real. Frente de UX y layout, no tipográfico:
  - **El fondo no acompaña al scroll horizontal** — sigue abierto y **salió del frente UX de escritorio hacia el frente de 1024 px.** Hay dos familias de scroll horizontal. Las pantallas con wrapper propio (`tablero-op`, el Mayor, `TablaGenericaComponent`, y ahí entra el aumento de la General con sus 20 columnas) son **estructuralmente inmunes**: el scroll ocurre dentro del wrapper y el shell no se entera. Esa familia queda cerrada, no diferida. Las que scrollean el documento (las de `TablaListadoComponent`) sí pueden romper el fondo, y son exactamente las cuatro tablas de Finanzas del inventario de 1024: el fondo roto y el desborde de 1024 son el mismo problema. Además el arreglo no es de una línea: `min-width: 100%` solo no hace nada, y `width: fit-content` en un contenedor del shell cambia contra qué resuelven los hijos con medidas porcentuales. Y a 1366 no hay nada que mirar, así que no se puede verificar con el método del frente. Detalle: `docs/disenos/ux-numeros-anchos-y-respuesta.md`, §4.
  - **1024 px no está soportado**, con este inventario: las tablas de Cuentas, Cuenta de una entidad, Antigüedad y Movimientos (Finanzas) exceden su contenedor y aparece scroll horizontal —son tablas de nueve y diez columnas de importes que ya no entraban a ese ancho—, y en `tablero-op` los filtros se superponen con el calendario. Hacerlas responsivas es frente propio.
  - ~~**Columnas de texto de `tablero-op`**~~ — RESUELTO en el frente UX de escritorio (UX-4): truncado con elipsis y `title` en todas las celdas de datos, que es el patrón que `TablaGenericaComponent` ya usaba. Las columnas de importe también truncan, porque el importe se arma sin espacio (`mapOp`) y desbordaba sobre la columna vecina. La política del tooltip vive en un solo método, `TableroOpComponent.tituloCelda`.
  - ~~**`.botonera` de `tablero-asignaciones`**~~ — RESUELTO solo con UX-1 del frente UX de escritorio. Nunca fue un problema de ancho fijo: era el texto que no entraba en los 15rem con la fuente anterior. Verificado a 1366.
- **Familia tipográfica: cómo quedó el sistema** (frente UX de escritorio, cerrado el 2026-12-16, UX-1; reemplaza a "Poppins se carga desde la hoja de un componente, por la red, y no llega al login") — la app **no declara familia, a propósito**: gobierna `--bs-body-font-family` de Bootstrap, el stack del sistema (`system-ui`, Segoe UI en Windows). Se retiraron el `@import` de Google Fonts y la familia de `#content` de `home.component.css`. **No hay perilla de familia:** tendría el mismo valor que Bootstrap y se desfasaría en el próximo upgrade. El `<h1>` sin cerrar de `index.html` afecta tamaño y peso pero no familia, así que `#content`, el sidebar y el login resuelven a la misma (medido). Se descartó cargar Poppins como corresponde: la extendía a lugares donde nunca estuvo, y sus dígitos proporcionales dejaban inerte a `tabular-nums`. Una hoja de componente que declare otra familia va contra el frente. **Consecuencia:** como la app no declara familia, la fuente depende de la máquina; lo medido describe Windows con Segoe UI. Detalle: `docs/disenos/ux-numeros-anchos-y-respuesta.md` (UX-1).
- ~~**Marcar "lista para cerrar" no da respuesta inmediata**~~ — RESUELTA en el frente UX de escritorio (UX-5). La demora era el viaje al servidor: `OperacionService.marcarListaParaCerrar` escribe en una **transacción**, y Firestore no aplica compensación de latencia a las transacciones (no le pasa el cambio al listener local hasta que el servidor confirma). Se resolvió con un spinner, la tercera variante de la bandera en `app-btn-agregar` (`ListaParaCerrarCargando`), elegida mientras la fila está en el `Set` `marcando`; no con estado optimista, que afirmaría un resultado que todavía no ocurrió. **No se saca la transacción**: está para que el campo y su log sean atómicos. El `delete` del `Set` `marcando` pasó a un `finally` en `TableroOpComponent.alternarMarca`. Detalle: `docs/disenos/ux-numeros-anchos-y-respuesta.md` (UX-5).
- **`OpRow` declara `[key: string]: any`** (`tablero-op.component.ts`, encontrado en UX-4 del frente UX de escritorio), contra la convención de "nunca `any`". Sostiene el filtro por columna, el ordenamiento y la plantilla de `tablero-op`, así que sacarla es trabajo propio: pide una unión de nombres de columna y validar lo que viene de `localStorage` (`columnasVisibles` sale de un `JSON.parse` sin validar). **Cruza con "Preferencias de UI compartidas entre usuarios del mismo navegador":** se arreglarían en la misma pasada. `TableroOpComponent.tituloCelda` la contiene asignando a `unknown` y convirtiendo explícito.
- **`alternarMarca` rechaza sin avisar si el servicio lanzara** (UX-5 del frente UX de escritorio) — en `TableroOpComponent.alternarMarca`, el `Swal` de error cuelga del `Resultado`, no del `throw`. Con el `finally` de UX-5 la fila ya se libera siempre, así que el botón no queda apagado; lo que falta es el aviso. Misma familia que los errores de `ValoresTarifaService.calcularCierre` que se descartan sin registro en `ModalDetalleOpComponent.recalcular` ("Cierre de operación — deuda menor").
- **Residuos del frente UX de escritorio** — de UX-3: cuatro comentarios de hoja siguen diciendo "dígitos de ancho fijo" sobre reglas que ya no lo declaran (`.col-numero` de `tabla-listado`, `liquidacion-venta-detalle`, `tablero-actividad` y `vendedor-historial`; el de `tabla-listado` además dice "alineadas", que tampoco es suyo: la derecha la pone `alineacion(col)`), y la clase `.col-importe` quedó en las plantillas de seis modales de Finanzas sin ninguna regla detrás. De UX-1: las reglas `body` de `login.component.css` y `forgot-password.component.scss` quedaron en pie e inertes, porque la encapsulación emulada no las deja alcanzar al `<body>` real.
- **Truncar en `TablaListadoComponent` es un frente propio** — `ColumnaListado` no tiene campo de ancho y el layout es automático: sin un concepto de ancho no hay dónde truncar. Llevar ahí el patrón de UX-4 (`tablero-op`) es darle una capacidad al componente, no extender una regla.
- **Gestos que escriben sin estado en vuelo** — la auditoría del frente UX de escritorio encontró tres gestos que escriben y no dan ninguna señal mientras lo hacen, los tres dentro de modales: las dos gestiones de categorías (documentación y comprobantes) y el switch de visibilidad de los listados. Son de la misma familia que la bandera de `tablero-op`, que UX-5 resolvió con un spinner sobre el estado en vuelo que ya existía; estos no tienen ese estado, así que primero hay que crearlo. Que el switch de visibilidad no deje entrada en `registroLog` no es parte de esta deuda: está decidido (skill `subsistema-log`, "Asimetría `activo` / `visible`"). Detalle: `docs/auditorias/ux-numeros-anchos-y-respuesta.md`, §5.
- **`liq-gral` redefine `.invisible`** — `liq-gral.component.scss` declara `.invisible { display: none }`; Bootstrap define `.invisible` como `visibility: hidden !important`. Hoy funciona porque son propiedades distintas y se aplican las dos, pero es una clase del framework tapada por una local: quien use `invisible` en esa pantalla esperando el comportamiento de Bootstrap (que conserva el espacio) se lleva un elemento que desaparece del layout. Arreglo: renombrar la local (o usar `d-none`). Encontrado en B6 del frente base tipográfica.
- **La tabla del Mayor no tiene encabezado fijo** — la tabla del Mayor de `cuenta-entidad.component.html` no tiene encabezado fijo porque está dentro de un `.table-responsive`; para que lo tenga hay que darle altura propia al contenedor. (Las tablas de `TablaListadoComponent` sí lo tienen.)
- **Filtros vs. listener en background (frente futuro)** — en `tablero-op` los datos pueden quedar congelados al volver de background mientras los filtros muestran otro período; las suscripciones a `operaciones$` no manejan errores. Detalle: skill `modulo-operaciones`.
- **Permisos de UI dispersos** — quedan `esRol()` puntuales sin migrar a `PermisosService`, con riesgo de mostrar acciones que las Security Rules rechazan: `esRol('demo')` en los templates de `ChoferesListadoComponent`, `ClientesListadoComponent`, `ProveedoresListadoComponent`, `TableroLegajosComponent` y el `ControlComponent` de Legajos, más `PapeleraComponent.puedeRestaurar` e `InformeOpAnuladosComponent.puedeVerPapelera`. Detalle: skill `botones-y-permisos`.
- **Tarifas tras el cierre** — quedan residuos inertes en datos de demo (`idTarifa`/`tarifaAsignada`, `adExtra: null`) y `tarifa-gral-cliente.ts` sigue vivo por la Liquidación vieja. Detalle: skill `modulo-tarifas`.
- **Migración de Choferes/Vehículos/Legajos** — en producción no hay colección `vehiculos`: los vehículos son el array `vehiculo[]` dentro de cada chofer (148 en 118 choferes; los proveedores no tienen), y la migración los explota en documentos. Cada documento viejo lleva su id numérico (`idChofer`, `idCliente`, `idProveedor`) al lado de su id de Firestore, así que el mapeo sale de la propia colección. El único cruce entre colecciones es `legajos.idChofer` → `choferes.idChofer`, numérico y exacto: 118 cruzan uno a uno y 8 legajos son huérfanos. Ninguna `fechaVto` está en milisegundos (160 `YYYY-MM-DD` y 109 `null`). Medido el 2026-12-21. Detalle: skill `migracion-vantruck`.
- **El ajuste atrapado** — un ajuste imputado sólo se puede quitar anulando el movimiento, y sólo mientras el informe siga en `'facturado'`; un ajuste vigente sobre un informe en cualquier otro estado no se puede quitar por ningún camino existente. La app hoy no lo produce; los ajustes de `'apertura'` de la migración tienen que imputarse sobre informes `'facturado'` o nacen atrapados. Detalle: skill `modulo-finanzas` (y `migracion-vantruck`).
- **Facturación (InformeLiqNuevo)** — `'anulado'` no tiene escritor y hay que rotar las anon keys de Supabase. Detalle: skill `modulo-facturacion`. (La carga manual de facturas sin QR la cerró B6 del frente tipos de factura: `vincularFacturaManual`. El `console.log` del texto del QR en `FacturaQrService.decodificarQRdesdePDF` también se fue en B6: en su lugar, cuando el payload no valida, el modal muestra el texto detectado recortado a 160 caracteres —`textoQrParaDiagnostico`— dentro de su mensaje de error.)
- **`jsQR` devuelve un solo código por imagen** — `FacturaQrService.decodificarQRdesdePDF` le pasa cada página a `jsQR`, que devuelve el **primer** QR que encuentra y nada más. Una factura con dos QR es hoy una moneda al aire: si el primero no es el de AFIP, el otro no existe para la app, y el modal ofrece la carga manual por un QR que sí estaba. Defecto latente, no observado: el caso que lo hizo pensar, la factura A de YPF, tiene un solo QR (se verificó). **Arreglo, si aparece:** `jsQR` devuelve la `location` del código encontrado, así que se puede tapar esa zona del canvas y volver a escanear, en bucle, hasta dar con un payload que `decodificarQrAfip` acepte o hasta que no quede ninguno.
- **Reportes (`resumenesOp`)** — checklist de migración pendiente; `app-filtro-periodo` puede dar 11 meses los días 29–31; un listener por mes y clave. Detalle: skill `modulo-reportes`.
- **Vendedores** — checklist de migración pendiente; pagar una liquidación no genera movimiento financiero y restaurar un cliente no revalida vendedores desactivados. Detalle: skill `modulo-vendedores`.
- **Finanzas** — checklist de migración pendiente (incluida la apertura de saldos); las cuentas se calculan en memoria sin agregado y los generadores de demo no son idempotentes. Detalle: skill `modulo-finanzas`. El checklist del frente comprobantes y pagos a proveedores externos está en la skill `migracion-vantruck`, con la carga ya decidida: dos tandas separadas por el saldo, los pendientes el día del corte y la historia pagada después.
- **Generador y datos de demo** — en eventuales el pago al chofer puede superar el cobro y la limpieza no toca Storage. Detalle: skill `herramientas-demo`.
- **Tras Lazy loading + fechas** — el `<h1>` sin cerrar de `index.html` envuelve toda la app y `src/test.ts` quedó como resto sin uso. Detalle: skill `lazy-loading-y-fechas`.
- **Tras Ficha de entidad** — ng-bootstrap 15 sobre Angular 20 falla en runtime con `hostDirectives` (NG0309) y quedan anonimizadores de prueba sin uso. Detalle: skill `ficha-entidad`.
- **CHANGELOG con huecos** — 18 de los últimos 25 commits (al 2026-11-04) no tienen entrada: el frente no-disponibilidad completo, papelera y restauración, tooling y documentación. Antes de completarlo hay que decidir dos cosas: la granularidad (una entrada por commit o una por frente) y si el archivo aporta hoy algo que no esté ya en las skills y en los mensajes de commit. **Precedente para esa decisión:** el frente cierre en lote (2026-11-17) tiene **una sola entrada para todo el frente** ("Frente cierre de operaciones en lote"), no una por commit. Es la forma que mejor le cupo a un trabajo de ocho bloques. No completa lo viejo ni decide la deuda: sirve de ejemplo concreto para cuando se decida.
- **Nombre de entidad como enlace a la ficha (frente futuro)** — el pedido F7 del cliente, ampliado a ≈ 34 plantillas, con análisis de riesgos y etapas ya hecho. Detalle: skill `ficha-entidad`.
- **La cadena de fórmulas de `ExcelTabularService` no tiene red automática** — ningún spec usa el renderer, y la usa **todo informe tabular de la app**. Descubierto por mutación en el frente compensaciones (B4a): quitarle `celdasAjuste` a la fórmula del Total no hace fallar ningún test. Su única verificación es abrir el archivo descargado y comprobar que la celda del Total recalcula. Escribirle un spec es trabajo propio. Detalle: skill `exportacion-excel-pdf` y `docs/disenos/compensaciones-fuera-de-liquidacion.md` §7.
- **Los dobles en memoria de Firestore tratan mal los `increment`** — lo midió B3a del frente editarInformeOp: `structuredClone(increment(5))` **no lanza**, devuelve el objeto plano `{"_methodName":"increment","Cc":5}`, con el operando en una propiedad minificada del SDK y sin `isEqual`. Un doble que clona antes de mirar lo guarda como si fuera un valor y no incrementa nada, en silencio. Los dos dobles anteriores al frente, cada uno a su manera: `operacion.service.recalculo-vigencia.spec.ts` (`aplicar`), en `'actualizar'`, **saltea** todo valor con `isEqual` (no lo aplica ni lo anota), **no aplica ninguna escritura `'fusionar'`** (resúmenes y comisiones, justo las de `increment`) y en `'reemplazar'`/`'crear'` clona, así que un `increment` anidado quedaría como objeto plano; `informe-liq.service.spec.ts` hace un **merge plano** para todo modo que no sea `'crear'` ni `'eliminar'`: guarda el `increment` como ese objeto plano, las claves con punto como claves literales de primer nivel y trata `'reemplazar'` como merge. En los dos, el campo incrementado conserva en la base el valor de antes. **El riesgo es el verde falso:** un caso que afirme sobre la base que un valor incrementado **no** se movió (el típico "un rechazo no toca el `totalContraParte`") pasa igual aunque el código haya escrito el incremento. Hoy no hay ninguno: el único caso de esos dos specs que mira un `increment` (`totalContraParte` en el recálculo por vigencia) afirma sobre la escritura commiteada, y vincular y desvincular no incrementan. Es la misma trampa que CLAUDE.md registra del lado del código ("NUNCA leyendo el valor interno de `increment()`"), ahora del lado de los tests, y de la misma familia que la entrada anterior. **La salida ya existe:** el doble de `informe-liq.service.editar-informe-op.spec.ts` (`crearDobleDb`) detecta el `FieldValue` antes de clonar, no lo aplica, lo anota en `fieldValuesNoAplicados` y lanza en `'reemplazar'` o `'crear'`, donde Firestore también lo rechazaría; la regla que lo acompaña es afirmar todo `increment` sobre lo commiteado (`isEqual(increment(n))`), nunca sobre la base. Al escribir un spec nuevo que pase por un `increment`, partir de ese doble, no de los otros dos. Detalle: `docs/disenos/editar-informe-op-en-liquidacion.md`, §6, pregunta 2.
- **El invariante del saldo está escrito dos veces en `finanzas.util.ts`** — `saldoDe` y `aplicarImporte` calculan `saldo = total − totalCobrado − totalAjustado` cada uno con su propia fórmula; `aplicarImporte` no llama a `saldoDe`. Las dos copias pueden divergir en silencio, y es el invariante sobre el que descansa todo Finanzas. **La cobertura ya está** (cuatro tests con cobrado y ajustado distintos de cero, agregados al cerrar B5 del frente compensaciones, y cada uno falla con la mutación de su copia); lo que queda es consolidarlas, y recién ahora se puede hacer con red. `aplicarImporte` lo usan todos los caminos de escritura de Finanzas, así que es trabajo propio. Detalle: `docs/disenos/compensaciones-fuera-de-liquidacion.md` §7.
