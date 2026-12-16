# Auditoría — UX de escritorio: cifras tabulares, anchos que se rompen y gestos que no responden

> **Superada en parte (2026-12-16, frente UX de escritorio, `d6474078`–`a6d646ea`):** ya no valen el censo de las 45 declaraciones de `tabular-nums` y las 24 de `"Inter"` (§1a y §1d: se retiraron, y la propiedad se declara una sola vez en `body`), la sección 3 entera (Poppins se retiró y la app no declara familia), el estado de las celdas de `tablero-op` (ahora truncan con `title`) y las celdas Vencido y Facturado de los tops de Resumen de Finanzas (ahora llevan `nowrap`); siguen valiendo el inventario de columnas de ancho fijo (§4), el análisis de qué elemento scrollea en cada pantalla (§2) y la sección 5 de gestos que escriben, salvo lo que dice de la bandera "lista para cerrar", que UX-5 resolvió (tiene spinner mientras escribe, y el `delete` del `Set` `marcando` pasó a un `finally`): de esa sección vale el inventario de los tres gestos sin estado en vuelo (A, B y C), los tres dentro de modales. Estado actual: `docs/disenos/ux-numeros-anchos-y-respuesta.md` y CLAUDE.md ("Deuda abierta").

> **Afirmación equivocada (2026-12-16, no superada por el frente sino errónea desde el relevamiento):** la §5 (gesto C) y la lista de "Inconsistencias" presentan la falta de log del switch de visibilidad de `VisibilidadListadosComponent` como contraria a la convención de `CLAUDE.md`, sin citar la decisión que ya existía: la asimetría `activo` / `visible` de la skill `subsistema-log` (2026-11-03). `activo` loguea porque decide quién se puede asignar; `visible` no, porque es preferencia de presentación de los listados, y la skill cierra explícitamente que no es una regresión. Lo que sí vale del gesto C es que no tiene estado en vuelo.

Fecha: 2026-12-15 · Rama: `refactor` · Commit: `ca5057c1` (Frente base tipográfica — B8:
documentación y cierre)

## Alcance

Relevamiento de arranque del frente de UX de escritorio, sobre las seis deudas que dejó B8 del
frente base tipográfica en `CLAUDE.md` ("Importes sin cifras tabulares", "Layout de escritorio:
anchos y scroll", "Poppins se carga desde la hoja de un componente…", "Marcar 'lista para
cerrar' no da respuesta inmediata", "`liq-gral` redefine `.invisible`" y la parte de
`tablero-op` de la tabla del Mayor). Cinco preguntas, una sección cada una.

**Fuentes de estilo revisadas en todo censo** (cada sección dice cuáles aplican):

1. hojas `.scss` / `.css` de componente bajo `src/app`;
2. `src/styles.scss` (sus únicos `@use`/`@import` activos son `sass:color`; los `@import` de
   Bootstrap SCSS están comentados);
3. el Bootstrap compilado que carga `angular.json` (`node_modules/bootstrap/dist/css/bootstrap.min.css`,
   5.3.7), más `bootstrap-icons.css`;
4. los templates: `class=`, `[ngClass]`, `[class.x]`, `style=`, `[style.x]`, `[ngStyle]`;
5. `styles:` / `styleUrls:` inline en los decoradores `@Component` (16 bloques `styles:`: los
   shells `*-control` de Finanzas, Facturación, Operaciones y Reportes, los `btn-*` y
   `tabla-informe-comprobantes`).

Además: `src/index.html` y `angular.json` (`styles`, `assets` y las cuatro configuraciones).

**Cómo se relevó.** Lectura de código, con cinco subagentes `Explore` y verificación directa de
los datos que deciden (conteo de `tabular-nums`, claves de `localStorage` de `tablero-op`,
encapsulación, el bloque de alertas de Resumen de Finanzas, `alternarMarca` y
`marcarListaParaCerrar`). **Nada se midió en un navegador.** Lo que en este archivo se dice del
comportamiento en ejecución sale de leer el CSS y está marcado como inferencia; la confirmación
va en "Preguntas abiertas".

**Afuera, como pide la instrucción:** todo lo tipográfico (TP-1 a TP-20 de
`docs/disenos/base-tipografica.md`), hacer responsivas las tablas para 1024 px (inventario ya
hecho en §7 de ese diseño), `liq-gral` y `.invisible` (sólo registrado en "Inconsistencias"),
colores y espaciados. Tampoco se opina sobre la semántica de log de `marcarListaParaCerrar`.

## Contradicciones con la documentación vigente

1. **El ancho de las columnas de `tablero-op` no se guarda en `tablero_op_filtros_v2`.** La
   instrucción dice que va "dentro de `tablero_op_filtros_v2`, en el objeto `columnas`". En
   `tablero-op.component.ts` el ancho se guarda en `STORAGE_COL_WIDTH_KEY =
   'tablero_op_colwidth_v1'` (`saveColumnWidths` / `loadColumnWidths`, un
   `Record<string, number>` con sólo las columnas redimensionadas). `STORAGE_FILTROS_KEY =
   'tablero_op_filtros_v2'` guarda `{ filtros, clienteSeleccionado, choferSeleccionado }`, y su
   `filtros.columnas` es el **texto de filtro** por columna de la segunda fila del encabezado
   (`[(ngModel)]="filtros.columnas[c]"`). El resto del dato sí se sostiene: Categoría arranca en
   115 px (`getColWidthPx`, `case 'categoria': case 'observaciones': return 115`) y es
   redimensionable (`startResize` → `onResizeMove`, mínimo 70 px → `onResizeEnd`). Consecuencia
   para la deuda "Preferencias de UI compartidas entre usuarios": las claves de `tablero-op` son
   cuatro, no tres (`tablero_op_filtros_v2`, `tablero_op_range_v1`, `tablero_op_colwidth_v1` y
   `op_cols`).

2. **El login y `forgot-password` no declaran Poppins de forma efectiva, y no caen a Arial.**
   `CLAUDE.md` ("Poppins se carga desde la hoja de un componente…") dice que "declaran Poppins y
   se pintan con el fallback (Arial en Chrome sobre Windows)". La declaración existe
   (`login.component.css` y `forgot-password.component.scss`, regla `html, body { font-family:
   "Poppins", sans-serif }`), pero ningún componente fija `encapsulation` (no hay
   `ViewEncapsulation` en `src/app`), así que la regla se reescribe con el atributo
   `[_ngcontent-…]` y **no alcanza a los `<html>` y `<body>` reales**. Lo que reciben esas
   pantallas es la familia del `body` de Bootstrap, `var(--bs-body-font-family)` =
   `system-ui, -apple-system, "Segoe UI", Roboto, …, Arial, sans-serif`, heredada a través del
   `<h1>` sin cerrar de `index.html`. Por lectura del CSS, en Windows eso resuelve a `system-ui`
   (Segoe UI), no a Arial (inferencia: ver "Preguntas abiertas"). El único Arial explícito es el
   spinner de arranque de `index.html` (`.arranque`) y `#text { font: Arial }` en
   `login.component.css` y `login-header.component.scss`, que es un shorthand inválido (sin
   tamaño) y se descarta.

3. **El importe de cada ítem de las alertas de Resumen de Finanzas ya lleva `nowrap`.** La deuda
   "Importes sin cifras tabulares" dice que en esas tarjetas "una fila parte en dos líneas" y que
   "lo que evita el corte de línea es `white-space: nowrap` en la celda del importe, que es otra
   decisión". En `finanzas-resumen.component.html`, el `@for (i of a.items)` dentro del
   `@for (a of alertas)` pone el importe en `<td class="text-end text-nowrap">`: esa celda ya no
   puede partirse. Lo que puede partir en esa fila es la primera celda (el enlace
   `enlace-entidad` con el nombre y el `div.text-muted.small` con `i.detalle`), que absorbe el
   ancho que deja la del importe, o la línea de encabezado `div.mb-2` ("N entidad(es) · **$ …**"),
   que no tiene `nowrap`. La premisa de la instrucción sí se sostiene: la tabla de ítems es
   `table table-sm align-middle mb-0`, sin `tabla-top`, y queda fuera de la regla
   `.posicion td, .tabla-evolucion td, .tabla-top td` de `finanzas-resumen.component.scss`.

4. **Las celdas de importe de 18 hojas no se pintan con Poppins.** La deuda "Importes sin cifras
   tabulares" parte de que "sin `tabular-nums` cada dígito mide distinto en Poppins", y la de
   Poppins agrega "en Arial los dígitos ya son tabulares por defecto, en Poppins no". Ninguna de
   las dos registra que **24 declaraciones en 18 hojas** fijan `font-family: "Inter", system-ui,
   sans-serif` (13 con `!important`) sobre las clases de número (`.col-numero`, `.col-moneda`,
   sus `input` y `.input-numero`): `tabla-listado`, `tablero-op`, `operaciones-editor`,
   `liquidacion-nueva`, `tabla-resumen`, las diez hojas de Tarifas (`tarifa-aumento`,
   `tarifa-especial-aumento`, `tarifa-especial-form`, `tarifa-especial-viewer`, `tarifa-form`,
   `tarifa-viewer`, `tarifas-especial`, `tarifas-general`, `tarifas-historial`,
   `tarifas-personalizada`) y las tres de Vendedores (`liquidacion-venta-detalle`,
   `tablero-actividad`, `vendedor-historial`). **Inter no se carga en ningún lado** (sin
   `@font-face`, sin `<link>`, sin paquete en `package.json`), así que esas celdas resuelven a
   Inter sólo si está instalada en la máquina y si no a `system-ui`. Es decir: la mayoría de las
   celdas de importe que ya tienen `tabular-nums` **tampoco están en Poppins**.

5. **`col-numero` de `TablaListadoComponent` es una de las 45, no una más.** `CLAUDE.md` dice "45
   declaraciones en 33 hojas, más la clase `col-numero` de `TablaListadoComponent`". La
   declaración de `.col-numero` en `tabla-listado.component.scss` está contada dentro de las 45.
   El número 45 / 33 es exacto (sección 1a).

6. **Matiz, no contradicción: la bandera sí tiene un estado en vuelo.** La deuda "Marcar 'lista
   para cerrar' no da respuesta inmediata" dice que "en ese intervalo el usuario no sabe si pasó
   algo" y, para un estado optimista futuro, "cuidar que el doble clic no dispare dos
   escrituras". Hoy ya hay guarda por fila y el botón se deshabilita mientras dura la
   transacción (sección 5). Lo que no hay es indicador del resultado entre que la transacción
   resuelve y el listener trae el documento.

## Inventario de archivos

| Archivo | Tipo | Rol en esta auditoría |
|---|---|---|
| `src/app/raiz/home/home.component.html` / `.css` | Shell | `div.wrapper` > `nav#sidebar` + `main#content`; fondo; único `@import` de Poppins |
| `src/app/raiz/home/home.component.ts` | Shell | `BREAKPOINT_SIDEBAR` `(min-width: 1600px)`, `esAncho` |
| `src/styles.scss` | Global | `html { font-size: 60% }`, `--bs-body-font-size`, `body.modal-open { overflow: visible !important }` |
| `src/styles.css` | Global (no cargado) | Copia vieja que `angular.json` no referencia |
| `src/index.html` | Global | `<h1>` sin cerrar alrededor de `<app-root>`; `.arranque` en Arial |
| `angular.json` | Build | `styles`: Bootstrap min, bootstrap-icons, `styles.scss`; sin overrides por configuración |
| `src/app/shared/tabla/tabla-listado/*` | Compartido | `.col-numero` (nowrap + tabular + Inter), `thead th` sticky al documento |
| `src/app/shared/tabla/tabla-generica/*` | Compartido | `.tabla-wrapper` con scroll propio; truncado con `title` |
| `src/app/raiz/operaciones/tablero-op/*` | Pantalla | Columnas con ancho en px, `table-layout: fixed`, bandera `alternarMarca` |
| `src/app/servicios/operaciones/operacion.service.ts` | Servicio | `marcarListaParaCerrar` |
| `src/app/raiz/operaciones/tablero-asignaciones/*` | Pantalla | `.botonera` |
| `src/app/raiz/finanzas-nueva/**` | Pantallas y modales | Tarjetas, Mayor, alertas, `.col-importe` |
| `src/app/raiz/liquidacion/**`, `raiz/nueva-facturacion/**`, `raiz/tarifas/**`, `raiz/vendedores/**`, `raiz/reportes/tabla-resumen/*`, `raiz/legajos/**` | Pantallas y modales | Censos de importes, anchos y gestos |
| `src/app/shared/modales/**`, `shared/impuestos-factura/*`, `shared/ficha-entidad/**`, `shared/modales/visibilidad-listados/*` | Compartidos | Importes en modales; gesto de visibilidad |
| `src/app/appLogin/**`, `carga`, `limbo`, `pagenotfound` | Fuera de `HomeComponent` | Familia resuelta antes de montar el shell |

## 1. Dónde se muestran importes y qué tiene hoy `tabular-nums`

Fuentes: las cinco. Resultado por fuente: (1) hojas de componente, 45 declaraciones en 33 `.scss`,
ninguna en `.css`; (2) `styles.scss`, ninguna; (3) Bootstrap compilado, ninguna
(`font-variant-numeric`, `font-feature-settings` y `tnum` dan 0); (4) templates, ningún `style=`
con `font-variant`: los templates sólo encienden las clases que las hojas apuntan; (5) `styles:`
inline, ninguna. La única otra coincidencia de `tabular-nums` en `src` es un comentario en
`interfaces/tabla-listado.ts` (`ColumnaListado.tipo`).

### 1a. Lo que la tiene — 45 declaraciones, 33 hojas

Ninguna está comentada ni repetida en una media query. 13 llevan `!important` (las diez de
Tarifas y las tres de Vendedores). **Ninguna está sobre `:host`, `table`, `tbody` ni un `div`
contenedor.** Los únicos selectores que alcanzan más de un valor son de tabla o de un `span` de
texto: `.mayor td, .mayor th` y `.tramo` (`cuenta-entidad`), y
`.posicion td, .tabla-evolucion td, .tabla-top td` y `.tarjeta-detalle` (`finanzas-resumen`).

| Hoja (bajo `src/app/`) | Selector | Decl. | Dónde cae |
|---|---|---|---|
| `raiz/finanzas-nueva/antiguedad/finanzas-antiguedad.component.scss` | `.tarjeta-valor`, `.tarjeta-pct` | 2 | Valor |
| `raiz/finanzas-nueva/cuenta-entidad/cuenta-entidad.component.scss` | `.tarjeta-valor`; `.tramo`; `.mayor td, .mayor th`; `.col-importe` | 4 | Valor; `span` de texto; todas las celdas del Mayor (fechas y tipos incluidos); `td` |
| `raiz/finanzas-nueva/cuentas/finanzas-cuentas.component.scss` | `.tarjeta-valor` | 1 | Valor |
| `raiz/finanzas-nueva/movimientos/finanzas-movimientos.component.scss` | `.tarjeta-valor` | 1 | Valor |
| `raiz/finanzas-nueva/resumen/finanzas-resumen.component.scss` | `.tarjeta-valor`; `.tarjeta-detalle`; `.posicion td, .tabla-evolucion td, .tabla-top td` | 3 | Valor; texto con importe; celdas acotadas por clase de tabla |
| `raiz/finanzas-nueva/modales/comprobante-externo-alta/…` | `.col-importe` | 1 | `input` |
| `raiz/finanzas-nueva/modales/detalle-movimiento/…` | `.col-importe` | 1 | `td`, `span` |
| `raiz/finanzas-nueva/modales/historia-comprobante/…` | `.col-importe` | 1 | `td` |
| `raiz/finanzas-nueva/modales/imputar-saldo/…` | `.col-importe` | 1 | `div`, `td`, `span` |
| `raiz/finanzas-nueva/modales/registrar-ajuste/…` | `.col-importe` | 1 | `td` |
| `raiz/finanzas-nueva/modales/registrar-movimiento/…` | `.col-importe` | 1 | `td`, `span` |
| `raiz/finanzas-nueva/modales/saldo-sin-imputar/…` | `.col-importe` | 1 | `div`, `b` |
| `raiz/liquidacion/modales/liquidacion-nueva/…` | `.col-moneda` | 1 | Sólo `td` de la tabla de descuentos |
| `raiz/operaciones/operaciones-editor/…` | `.col-moneda` | 1 | `input` |
| `raiz/operaciones/tablero-op/…` | `.col-moneda` | 1 | `td` de `aCobrar` / `aPagar` (vía `[ngClass]`) |
| `raiz/reportes/tabla-resumen/…` | `.col-moneda` | 1 | `td` con `[class.col-moneda]="col.tipo === 'currency'"` |
| `raiz/tarifas/tarifa-aumento/…` | `.col-numero` (!), `.col-numero input` | 2 | `td`, `input` |
| `raiz/tarifas/tarifa-especial-aumento/…` | `.col-numero` (!), `.col-numero input` | 2 | `td`, `input` |
| `raiz/tarifas/tarifa-especial-form/…` | `.tabla-categorias .col-numero` (!), `… .col-numero input`, `.input-numero, input.ng-invalid` | 3 | `td`, `input`; la tercera alcanza **cualquier `input` inválido** del form, también de texto |
| `raiz/tarifas/tarifa-especial-viewer/…` | `.col-numero` (!) | 1 | `td` |
| `raiz/tarifas/tarifa-form/…` | `.tabla-categorias .col-numero` (!), `… .col-numero input`, `.input-numero` | 3 | `td`, `input` |
| `raiz/tarifas/tarifa-viewer/…` | `.col-numero` (!) | 1 | `td` |
| `raiz/tarifas/tarifas-especial/…`, `tarifas-general/…`, `tarifas-historial/…`, `tarifas-personalizada/…` | `.col-numero` (!) | 1 c/u | `td` de deltas |
| `raiz/vendedores/liquidacion-venta-detalle/…`, `tablero-actividad/…`, `vendedor-historial/…` | `.col-numero` (!) | 1 c/u | `th`, `td` (y el `span` del número de operación en `tablero-actividad`) |
| `shared/ficha-entidad/ficha-tarifa-detalle/…` | `.col-numero` | 1 | `td`, `span` |
| `shared/impuestos-factura/…` | `.col-importe` | 1 | Sólo `input` |
| `shared/modales/informe-liq-nuevo-detalle/…` | `.col-moneda` | 1 | `th`/`td` con `[class.col-moneda]="esColumnaMonto(...)"` y `td` de descuentos |
| `shared/tabla/tabla-listado/tabla-listado.component.scss` | `.col-numero` | 1 | `td` (lo agrega `clasesCelda()` para `tipo` `'numero'` y `'moneda'`; `clasesEncabezado()` no lo pone en `th`) |

**Total: 45 declaraciones en 33 hojas.** Las tres hojas de Vendedores llevan un comentario
"Misma definición que el tablero / informes-tabla (deuda: consolidar en un estilo global)".

### 1b. Dónde falta

**Patrón "regla acotada por una clase que otro bloque de la misma pantalla no lleva":**

| Pantalla / componente | Cubierto | Sin cubrir, y por qué |
|---|---|---|
| Resumen de Finanzas (`finanzas-resumen`) | Tablas `.posicion`, `.tabla-evolucion`, `.tabla-top`; `.tarjeta-valor`; `.tarjeta-detalle` | **Confirmado:** la tabla de ítems del `@for (a of alertas)` es `table table-sm align-middle mb-0`, sin ninguna de las tres clases; quedan afuera `i.importe` y el `<b>{{ a.importe }}</b>` de la línea `div.mb-2` |
| Liquidación nueva (modal `liquidacion-nueva`) | `td.col-moneda` de descuentos | La tabla de informes pone `[class.text-end]="esColumnaMonto(...)"` pero no `col-moneda`: todas sus columnas de importe quedan afuera. La barra `.totales` (Subtotal / Ajustes / Total) tampoco |
| Detalle de liquidación (`shared/modales/informe-liq-nuevo-detalle`) | Columnas de monto, descuentos | Barra `.totales` (Subtotal, Ajustes, Total, Contraparte) y la línea "Importe …" de la factura |
| Historia de comprobante (modal) | `td.col-importe` | Encabezado "Total del servicio" / "Saldo actual" (`<b>`) |
| Imputar saldo, Registrar movimiento (modales) | `.col-importe` | El `td colspan` "Saldo total {{ totalSaldos }}"; los `input` de monto con `appMonto` y sólo `text-end` (igual en Registrar ajuste y Saldo sin imputar) |
| Comprobante externo alta (modal) | `input.col-importe` | Línea `.cuadre` "Neto + impuestos: **…**" |
| Impuestos de factura (`shared/impuestos-factura`, dentro de Vincular factura) | `input.col-importe` | Línea `.cuadre` "Base … + impuestos = **…** — total del comprobante **…**" |
| Vendedor historial | `col-numero` | "Emitidas sin pagar: **…**" |
| Tarifa aumento / especial aumento | `col-numero` | Badges de impacto (`span.badge`, porcentaje) |
| Tarifas general / historial | `col-numero` | `span.text-muted.small` "(variación aprox. — cobrar …%, pagar …%)" |
| Reportes (`tabla-resumen`) | `td` con `tipo === 'currency'` | Columnas `tipo: "number"` (Ops, Km, Acomp Ops, Cant Acomp), con sólo `text-center`; la segunda tabla, "Operaciones por nivel de tarifa", entera |
| `tablero-op` | `td.col-moneda` de `aCobrar` / `aPagar` | El resto de lo numérico (fecha, `idOperacion`, patente, hoja de ruta) |

`cuenta-entidad` queda **cubierta entera** (Mayor por `.mayor td, th` y `.col-importe`,
tarjetas, `.tramo` y las pestañas de `TablaListadoComponent`).

**Componentes que muestran importes sin ninguna regla:**

| Componente | Qué muestra | Tipo |
|---|---|---|
| `raiz/liquidacion/informe-op-listado` | Tabla principal: "N — $ …" de Sin Facturar / En Proforma, Total, Contraparte, Ganancia %; tabla anidada: km, km $, acomp $, tarifa $, total, contraparte | Pantalla |
| `raiz/liquidacion/informe-op-anulados` | `td.text-end` con el total | Pantalla |
| `raiz/finanzas-nueva/comprobantes-externos/tabla-informe` (`TablaInformeComprobantes`, estilos inline) | Informe por categoría y mes, con `tfoot` | Pantalla |
| `raiz/tarifas/tarifas-eventual` | "concepto — $ valor" | Pantalla |
| `raiz/tarifas/modal-recalculo-vigencia` | Actual / nuevo (`td.text-end.text-nowrap`) | Modal |
| `raiz/nueva-facturacion/vincular-factura-liq` (hoja vacía) | Importe del QR, total declarado, base | Modal |
| `shared/modales/ajustes-liq` | Tabla de ajustes | Modal |
| `shared/modales/informe-op-detalle` (hoja vacía), `shared/modales/informe-op-editor` | Tarifa base, acompañante, km, total, `valoresEnVivo.total` | Modal |
| `raiz/operaciones/operacion-totales`, `operacion-valor-lado` (dentro de `modal-detalle-op`) | A cobrar / a pagar, componentes del valor | Modal |
| `shared/modales/baja-objeto` | `input.edicion` de sólo lectura con el total | Modal |
| `componentes/generador-cobros`, `generador-circuito`, `recalculo-comisiones`, `recalculo-resumenes` | Importes y cantidades (sólo `/migracion`) | Pantalla |

**Tablas compartidas:** `TablaListadoComponent` cubre `tipo` `'moneda'` y `'numero'` (también días
y cantidades: `diasMasAntiguo`, `diasPromedio`, `dias`, `cantidadFacturados`,
`cantidadOperaciones`); sus columnas de texto con dígitos (Número, N° Informe, Fecha, Período,
CUIT) no. `TablaGenericaComponent` no tiene mecanismo de clase numérica y hoy ningún consumidor
le pasa importes; sí CUIT, celular, Id y `fechaVto`.

### 1c. Qué alcanzaría una declaración en `#content` y `.modal`

- **Qué hay adentro.** `#content` es `<main id="content">` de `HomeComponent` y envuelve el
  `router-outlet`; todas las rutas de `RaizModule` (`raiz-routing.module.ts`) son hijas de
  `HomeComponent`, así que **toda pantalla de feature** queda adentro. Los modales de
  ng-bootstrap se agregan a `body` (40 archivos usan `NgbModal` y ningún `open()` pasa
  `container`), fuera de `#content`: por eso hace falta `.modal`. **Afuera de las dos quedan** el
  sidebar (hermano de `#content`), los SweetAlert2 (montan en `body` sin clase `.modal`) y las
  pantallas fuera del shell (login, `forgot-password`, `/carga`, `/limbo`, `pagenotfound`).
  `styles.scss` ya usa `:where(#content, .modal)` para las reglas de tamaño.
- **Tipos de contenido numérico que quedarían alcanzados además de los importes:**

| Tipo | Dónde vive |
|---|---|
| Fechas dd/MM/yyyy | Pipe `date` en 12 templates (Legajos, `informe-op-anulados`, Tarifas, `modal-recalculo-vigencia`, modales de informe); helpers `fechaComprobanteLegible` / `fechaLegible` en Finanzas (columnas de texto de `TablaListado` y Mayor); `fecha` de `tablero-op`; `fechaVto` en Vencimientos |
| Números de operación y de documento | `idOperacion` de `tablero-op`; `numeroInterno` (N° Informe) en Facturación y cuenta; número de movimiento; números de comprobante y CAE; número de operación en Vendedores; hoja de ruta |
| Patentes | `tablero-op`, `tablero-asignaciones`, `operaciones-editor`, `operacion-detalle-general`, ficha de vehículos, modales de InformeOp |
| CUIT | ≈ 14 templates: listados CRUD, Cuentas, proveedores externos, modales de Finanzas, cuenta, ficha, modales de informe, `vincular-factura-liq` |
| Km | Reportes, tabla anidada de `informe-op-listado`, inputs de Tarifas y del editor de InformeOp |
| Porcentajes | Deltas e impactos de Tarifas, `.tarjeta-pct` de Antigüedad, Vendedores, modo porcentajes de Reportes, alícuotas, ganancia % |
| Dígitos en texto corrido | Contadores ("N cuenta(s)", "Mostrando N operaciones", "Seleccionadas N / M"), días de umbral, textos de ayuda y alertas, celular / teléfono en listados y fichas |

### 1d. Qué se declara y qué se usa de la fuente para números

- `font-feature-settings`, `font-variant` (fuera de `-numeric`) y `tnum`: **ninguno**, en ninguna
  fuente. `monospace`: sólo `--bs-font-monospace` y la utilidad `.font-monospace` de Bootstrap,
  que ningún template usa.
- **Sí hay un camino abierto, y no está documentado: Inter para las celdas de número**
  (contradicción 4). 24 declaraciones en 18 hojas, junto a `tabular-nums` en casi todas; Inter
  no se carga, así que resuelven a la fuente instalada o a `system-ui`.

## 2. Qué elemento scrollea en horizontal, pantalla por pantalla

Fuentes: (1) hojas de componente, (2) `styles.scss`, (3) Bootstrap compilado, (4) templates
(clases `table-responsive`, `overflow-auto` y `style=` con `overflow`), (5) `styles:` inline (los
shells y `tabla-informe-comprobantes`: ninguno declara `overflow` ni fondo).

### El shell

- Cadena: `<body>` > `<h1>` sin cerrar > `<app-root>` > `app-home` > `div.wrapper` >
  (`nav#sidebar`, `div.fondo-sidebar` opcional, `main#content`).
- **Fondo:** `.wrapper` (`display: flex; width: 100%; background-color: #eaf4f8f6`) y `#content`
  (`background-color: #eaf4f8f6`, más `width: 100%; padding: 20px; min-height: 100vh`), los dos en
  `home.component.css`. `body` tiene el `#fff` de Bootstrap (`--bs-body-bg`) y pinta el lienzo.
  Ninguna pantalla pone fondo en su raíz ni en `:host`; los shells `*-control` sólo pintan sus
  pestañas (`.tab`, `.tab.active`).
- **Overflow:** `#content`, `.wrapper`, `html`, `body` y el `<h1>` no declaran ninguno. Lo único
  global es `body.modal-open { overflow: visible !important }` en `styles.scss`. Sin scroller
  declarado, el que scrollea por defecto es el documento.
- **A 1366 px** `esAncho` es falso (`BREAKPOINT_SIDEBAR` = `(min-width: 1600px)`), `.superpuesto`
  pone `#sidebar` en `position: fixed`, y `#content` es el único hijo en flujo de `.wrapper`.
- **Inferencia del CSS (no medida):** `#content` es ítem flex con `width: 100%` definido; su
  mínimo automático es el menor entre ese ancho especificado y el de su contenido, así que **no
  se ensancha** con el contenido. Un contenido más ancho que no esté dentro de un scroller propio
  desborda `#content` sin agrandarlo, el documento scrollea, y el fondo de `#content` y de
  `.wrapper` termina en el ancho del viewport. Es el síntoma que describe §7 de
  `base-tipografica.md`.

### Pantalla por pantalla

| Pantalla | Elemento que scrollea en horizontal | Elemento con fondo | ¿Mismo? |
|---|---|---|---|
| `tablero-op` (tabla) | `div.table-responsive` con `style="max-height:70vh; overflow:auto"` (scroll en los dos ejes) | `#content` / `.wrapper`; las celdas, `#fff` de Bootstrap | No |
| `tablero-op` (barra de filtros) | Sin scroller propio: `div.row` con tres `col-4`, una con un hijo `style="width:420px"`, otra con input `max-width:200px` y dos selects `width:150px`. Lo que desborde va al documento | `#content` / `.wrapper` | No |
| Cuentas, Antigüedad, Movimientos (Finanzas) | **El documento.** `TablaListadoComponent` no tiene wrapper de scroll; su hoja lo dice en el comentario de `thead th` ("el que scrollea es el documento") | `#content` / `.wrapper` | No |
| Cuenta de una entidad — Comprobantes y Movimientos | El documento (`TablaListadoComponent`) | `#content` / `.wrapper` | No |
| Cuenta de una entidad — Mayor | `div.table-responsive` (Bootstrap, `overflow-x: auto`, sin alto) | Sin fondo propio; detrás, `#content` | No |
| Facturación (emitidos, facturados, revertidos), borradores de Liquidación | El documento (`TablaListadoComponent`) | `#content` / `.wrapper` | No |
| Listados CRUD, Vencimientos, Gestión de usuarios, Vendedores (`TablaGenericaComponent`) | `.tabla-wrapper` (`overflow-x/y: auto; max-height: 78vh`; tabla `width: max-content; min-width: 100%`) | Sin fondo propio; detrás, `#content` | No |
| Tablero de legajos | `.panel-resultados` (`overflow-x: auto`) | Sin fondo propio | No |
| Tarifas, Vendedores, Reportes, Papelera, Registro de actividad, fichas | `.table-responsive` en el template | Sin fondo propio | No |
| Modales | `.modal` (`overflow-x: hidden; overflow-y: auto`) y los `.table-responsive` internos | `.modal-content` | No aplica al fondo de la página |

Otros `overflow` relevados que no son de scroll horizontal de página: `#sidebar` superpuesto
(`overflow-y: auto`), `.modal-super-xl .modal-content` vía `::ng-deep` en `tablero-op` y
`tablero-asignaciones`, `.choferes-scroll-container`, `modal-no-disponibilidad`, los
`overflow: hidden` de `.barra-tramos` / `.segmento` (Antigüedad) y los de truncado. En
`liquidacion-nueva` (×2) e `informe-liq-nuevo-detalle` (tabla interna) la clase
`table-responsive` está puesta **sobre el `<table>`**, no sobre un wrapper. Nadie usa
`overflow-x-auto`.

### Respuesta de la sección

**Quién scrollea es una mezcla; quién lleva el fondo, no.** Hay dos casos:

- **Wrapper propio** (`.table-responsive`, `.tabla-wrapper`, `.panel-resultados`): scrollea el
  wrapper, el fondo que se ve detrás es el de `#content` y no se mueve. El síntoma del fondo
  cortado no aparece ahí.
- **Sin wrapper:** scrollea el documento y el fondo de `#content` y `.wrapper` termina en el
  viewport. Son las pantallas sobre `TablaListadoComponent` y lo que desborde fuera de un
  scroller (la barra de filtros de `tablero-op`, por ejemplo).

El fondo vive **en un solo lugar para todas las pantallas** (`.wrapper` y `#content` de
`HomeComponent`) y ninguna pantalla pone uno propio. **El arreglo del fondo es una regla en el
shell, no una por pantalla.** Que la regla alcance todos los casos depende de la inferencia de
arriba, pendiente de medir (ver "Preguntas abiertas").

## 3. Cómo entra Poppins y qué la consume

Fuentes: las cinco, más `index.html`, `angular.json` y `ngsw-config.json`.

### Cargas de fuentes en todo el proyecto

| Dónde | Qué |
|---|---|
| `src/app/raiz/home/home.component.css` | `@import "https://fonts.googleapis.com/css?family=Poppins:300,400,500,600,700";` — **único camino de Poppins** |
| `src/app/appLogin/login/login.component.css` | `@import "https://use.fontawesome.com/releases/v5.5.0/css/all.css";` (iconos Font Awesome) |
| `src/app/appLogin/forgot-password/forgot-password.component.scss` | El mismo `@import` de Font Awesome |
| `node_modules/bootstrap-icons/font/bootstrap-icons.css` (por `angular.json`) | `@font-face` del font de iconos, con `.woff2` / `.woff` locales en `node_modules` |
| `src/index.html` | Ningún `<link>` de fuentes |
| `angular.json` | `styles`: Bootstrap min, bootstrap-icons, `styles.scss`; `assets`: `favicon.ico`, `src/assets`, pdfjs. Ninguna configuración (`production`, `vantruck`, `demo`, `development`) cambia `styles` ni `assets` |
| `src/styles.scss`, Bootstrap compilado, `styles:` inline, `style=` | Ninguna carga ni `@font-face` de texto |
| `ngsw-config.json` | El grupo `assets` lista patrones woff/woff2/ttf/otf, pero no hay archivos así en el proyecto |

**URL de Poppins:** API v1 de Google Fonts (`/css?family=`), pesos 300, 400, 500, 600 y 700, sin
itálicas, sin parámetro `display`.

**Archivos de fuente locales:** ninguno de texto (`.woff`, `.woff2`, `.ttf`, `.otf`, `.eot`) fuera
de `node_modules`. Todo Poppins viene de red.

### Pesos que se usan

- **Bootstrap compilado:** `body` 400; `h1`–`h6` 500; `b, strong` `bolder`; `dt`, `.alert-link` 700;
  `.badge` 700; `.btn` 400; `.lead` y `.display-*` 300; `th` sin peso propio (el del navegador,
  700). Utilidades `.fw-light` 300 … `.fw-bold` 700, `.fw-bolder` `bolder`. `bolder` sobre 400 o
  500 da 700.
- **Templates:** `<strong>` 67 en 20 archivos; `<b>` ≈ 148 en 45; `<th>` 631 en 65; `.fw-bold` 55
  en 24; `.fw-semibold` 25 en 12; `.fw-normal` 7 en 4; `.fw-medium`, `.fw-light`, `.lead`,
  `.display-*`: 0.
- **Hojas de componente:** 300 (login, `forgot-password`); 400 (`.col-moneda`, `.saldo-texto`,
  `#content`, `tabla-resumen td`); 500 (`.col-numero` en `tabla-listado`, Tarifas y Vendedores;
  `.chofer-card`); 600 (`.tarjeta-valor` de Finanzas, `.segmento`, `.panel-header` de
  `informe-op-listado`, `.badge-aviso` y `.resumen-motivos` de los modales de lote y recálculo,
  `thead th` de `operaciones-editor`, `.tabla-resumen th`); 700 (`.fila-total` de Reportes,
  `th.col-numero` y afines de Vendedores). Hay un `font-weight: solid` (valor inválido) en `#text`
  de `login.component.css` y `login-header.component.scss`.
- Los cinco pesos pedidos (300 a 700) tienen algún uso; ninguna itálica de Poppins se pide.

### Familias declaradas y quién gana

| Ámbito | Familia que resuelve |
|---|---|
| `body` (y todo lo que no está dentro de `#content`) | La de Bootstrap: `system-ui, -apple-system, "Segoe UI", Roboto, …, Arial, sans-serif`. `styles.scss` no declara familia |
| Dentro de `#content` | `'Poppins', sans-serif` (`home.component.css`, regla `#content`) |
| Celdas `.col-numero` / `.col-moneda` dentro de `#content` | `"Inter", system-ui, sans-serif` (contradicción 4) |
| Sidebar (`nav#sidebar`, hermano de `#content`) | Bootstrap, con peso 500 heredado del `<h1>` sin cerrar |
| Modales de ng-bootstrap y SweetAlert2 (montan en `body`) | Bootstrap: **ninguna regla les da Poppins** |
| Spinner de arranque (`index.html`, `.arranque`) | `Arial, Helvetica, sans-serif` |

### Pantallas que se pintan antes de que exista `HomeComponent`

Rutas de `app-routing.module.ts` fuera de `''` → `RaizModule`: `carga`, `login`,
`forgot-password`, `limbo` y `'**'`. `RaizModule` no tiene rutas fuera de `HomeComponent`.

| Ruta | Componente | Familia declarada en su hoja | Familia que resuelve |
|---|---|---|---|
| `/login` | `LoginComponent` (+ `app-login-header`) | `html, body { "Poppins" }` (no alcanza: encapsulación emulada); `#text { font: Arial }` (inválido) | Bootstrap, vía `body` y el `<h1>` |
| `/forgot-password` | `ForgotPasswordComponent` (+ `app-login-header`) | La misma `html, body` | Bootstrap |
| `/carga` | `CargaComponent` | Ninguna | Bootstrap |
| `/limbo` | `LimboComponent` (hoja vacía) | Ninguna | Bootstrap |
| `'**'` | `PagenotfoundComponent` | Ninguna | Bootstrap |

## 4. Columnas de ancho fijo con texto que puede no entrar

Fuentes: (1) hojas de componente; (2) `styles.scss`, sin reglas de tabla, `nowrap` ni elipsis;
(3) Bootstrap compilado, sin `table-layout` y `.btn` sin `white-space` (el texto de los botones
envuelve); (4) templates (`style="width…"`, `[style.width.px]`, `[ngStyle]`; no hay `<col width>`);
(5) `styles:` inline: `tabla-informe-comprobantes` (`th, td { white-space: nowrap }`) y `btn-leer`
(`.boton-alta { width: 15rem }`). Además, las definiciones de columnas en TypeScript. Recordatorio
de unidad: `html { font-size: 60% }`, 1 rem ≈ 9,6 px.

### Tablas con `table-layout: fixed`

| Archivo | Selector | Ancho | Contenido | Redimensionable | `nowrap` / truncado |
|---|---|---|---|---|---|
| `tablero-op.component.html` (inline en `<table>`) | `th.th-resizable` con `[ngStyle]="getColWidthStyle(c)"`; Acciones `style="width:19.5rem"`; `.col-seleccion` 3rem | px de `getColWidthPx` (tabla abajo) | Estado, fecha, cliente, chofer, categoría, patente, acompañante, tarifa, importes, hoja de ruta, proveedor, observaciones | Sí (`startResize`) | Sin `nowrap`; sólo `observaciones` lleva `text-truncate` |
| `operaciones-editor.component.scss` | `table { table-layout: fixed }`; `.col-chofer` 17 %, `.col-vehiculo` 8 %, `.col-acomp` 5 %, `.col-tarifa-*` 13 %, `.col-hojaRuta` 8 %, `.col-obs` 12 %, `.col-anular` 4 % | % | Selectores e inputs | No | `td, th { white-space: nowrap }`; las clases con elipsis están sólo en los `th` |
| `tablero-legajos.component.scss` | `.panel-resultados table`; `.col-categoria` 80 px; `.col-chofer` 150 px (!); `.col-estado` 80 px | px | Chofer, estado, una columna por categoría | No | Encabezado de categoría con `line-clamp: 2` y `[title]` |
| `tarifa-viewer`, `tarifa-especial-viewer` | `.tabla-mini` `th, td { width: 50% }` | % | Mini tablas de acompañante y distancia | No | — |

### Anchos de `tablero-op` (`getColWidthPx`)

| Columna | Por defecto | Contenido (`mapOp`) |
|---|---|---|
| Cliente | 180 (`default`) | `op.cliente.razonSocial` |
| Chofer | 180 (`default`) | apellido y nombre |
| Proveedor | 120 | `op.proveedor?.razonSocial ?? 'No'` |
| Hoja de Ruta | 100 | `op.hojaRuta` |
| Categoría | 115 | `getCategoria(op)` → nombre de la categoría del vehículo o `'Sin categoría'` |
| Estado | 95 | badge |
| Fecha | 110 | |
| Tarifa, A Cobrar, A Pagar | 120 c/u | badges; `$` + número sin espacio |
| Observaciones | 115 | con `text-truncate` |
| Id operación | 160 | |
| Patente, Acompañante | 90 c/u | |

Mínimo al redimensionar: 70 px. La suma del conjunto visible por defecto (estado, fecha, cliente,
chofer, categoría, a cobrar, a pagar, hoja de ruta, observaciones) es 1135 px, más Acciones
(19,5 rem ≈ 187 px): ≈ 1322 px. Código muerto en el mismo archivo: `case 'acciones': return 260`
(el `th` de Acciones usa el `style` inline) y `getColWidth(col)`, un mapa en rem que ningún
template llama.

### Tablas con ancho definido en TypeScript

- **`TablaGenericaComponent`**: `ColumnaTablaGenerica.width` en px (150 por defecto en
  `ngOnChanges` / `toggleColumna`), aplicado como `[style.width.px]` y `[style.min-width.px]` en
  `th` y `[style.max-width.px]` en `td`. Redimensionable (`onResizeStart`, mínimo 60 px, no
  persiste). Consumidores con anchos chicos para su contenido: CUIT en 90 px en
  `choferes-listado`, `clientes-listado` y `proveedores-listado`; celular en 90 px en
  `choferes-listado`. El resto: `gestion-usuarios` (220 / 260 / 130), `vendedores-listado`
  (CUIT 120, clientes 360), `vencimientos` (180 / 160 / 140 / 100).
- **`TablaListadoComponent`**: `ColumnaListado` **no tiene campo de ancho**; layout automático.
  `ColumnaResumen` y `ColumnaLiq` tampoco.

### Anchos en templates (layout automático: son preferencias)

`informe-op-listado` (tabla principal en %: 3/18/8/14/14/12/14/6/11; tabla anidada en %, de 4 a
12); `cuenta-entidad` Mayor (Fecha 8rem, Tipo 8rem, Ver 4rem); modales de Finanzas (Tipo 11rem,
Importe 10–11rem, "A imputar" / "A ajustar" 10–11rem); `vendedor-alta` (160 / 150 / 90 px);
`tablero-actividad` (acciones 200 px); `vendedor-historial` (acciones 420 px); `cargar-documentos`,
`consulta-legajos`, `gestion-categorias-*`, `visibilidad-listados` en %; herramientas de
`componentes/*` con `max-width`.

### Otros elementos de ancho fijo con texto

| Archivo | Selector | Ancho | Contenido |
|---|---|---|---|
| `tablero-asignaciones.component.scss` | `.botonera` | **15rem (≈ 144 px), confirmado** | Izquierda: "Choferes", "Proveedores", "Clientes", "No disponibles" (cada uno con `*appPermiso`); derecha: "Alta de Op", "💾 Guardar", "⬇ Descargar", "🧹 Limpiar". Hasta cuatro por `col-4`, sin `nowrap`, `flex-shrink: 1` |
| `tablero-asignaciones.component.scss` | `.chofer-card` | 180 px | Nombre o razón social y dominio, centrado, sin `nowrap` |
| `carga-asignacion.component.scss` | `.botonera` | 12rem | Botones |
| `tablero-legajos.component.scss` | `.boton-filtros` | 12rem (+ inline `width:150px`) | Botón |
| `tablero-op`, `choferes-listado`, `clientes-listado` / `proveedores-listado`; `btn-leer` inline | `.boton-alta` | 15rem / 18rem | Botón de alta |
| `informe-op-listado.component.scss` | `.panel-superior` | `max-width` 250 px | Panel |
| `finanzas-resumen.component.scss` | `.mes-elegido` | `min-width` 11rem | Mes |
| `comprobante-externo-alta`, `impuestos-factura` | `.col-importe` | `min-width` 9rem | Inputs de importe |

### Importes que hoy entran porque envuelven

Datos que condicionan: el pipe `formatearValor` con `'$'` devuelve `"$ 1.234,56"` con un
**espacio común** después del signo, que es un punto de corte; `tablero-op` arma `` `$${…}` ``
sin espacio (`mapOp`), así que ahí no hay punto de corte y el valor desbordaría en vez de partir.

**Sin `nowrap`:**

| Lugar | Elemento | Contenedor |
|---|---|---|
| Resumen de Finanzas — Alertas | Línea `div.mb-2` "N entidad(es) · **$ …**" | Tarjeta `col-12 col-xl-4` |
| Resumen de Finanzas — Posición | `td` de `table.posicion` ("− $ …") | `col-12 col-lg-5` |
| Resumen de Finanzas — Posición neta | `.tarjeta-valor` | **`col-12 col-lg-2`** |
| Resumen de Finanzas — Flujo del mes | `.tarjeta-valor`, `.tarjeta-detalle` ("retenciones sufridas $ …", "ajustes a choferes / proveedores $ …") | `col-6 col-lg` (cinco por fila) |
| Resumen de Finanzas — Evolución / Top 5 | `td` de `.tabla-evolucion` y `.tabla-top` | `col-12 col-xl-6` |
| Cuentas, Movimientos, Antigüedad, Cuenta de una entidad | `.tarjeta-valor` | `col-6 col-lg` / `col-12 col-lg` |
| Cuenta de una entidad | `.tramo` ("N días: **$ …**"); Mayor: debe, haber, saldo (`td.col-importe`), `tfoot`, saldo anterior | Badges; tabla automática |
| Modales de Finanzas (detalle-movimiento, historia-comprobante, imputar-saldo, registrar-ajuste, registrar-movimiento, saldo-sin-imputar) | `td.col-importe`, `span.col-importe`, "Saldo total …", totales en `<b>` | `th` de 10–11rem |
| Liquidación — `informe-op-listado` | "N — $ …", Total, Contraparte, Ganancia %; tabla anidada entera | `th` en % |
| `informe-op-anulados` | `td.text-end` | Automática |
| `liquidacion-nueva`, `informe-liq-nuevo-detalle`, `informe-op-detalle`, `informe-op-editor`, `ajustes-liq` | Totales y valores | — |
| `vincular-factura-liq`, `impuestos-factura` | Importe del QR, total declarado, línea de cuadre | — |
| `operacion-totales`, `operacion-valor-lado` | `div` | — |
| Reportes `tabla-resumen` | `td.col-moneda` | Automática |
| Vendedores (`tablero-actividad`, `liquidacion-venta-detalle`, `vendedor-historial`) | `td.col-numero` | Automática |
| Tarifas (listas: general, especial, historial, personalizada) | `td.col-numero` | % |
| `tarifas-eventual` | "concepto — $ valor" | Automática |

**Con `nowrap`:** `.col-numero` de `tabla-listado` (todo `tipo` `'moneda'` y `'numero'`: Cuentas,
Movimientos, Antigüedad, comprobantes externos, Facturación, borradores); `.col-numero` de
`ficha-tarifa-detalle`; todo `th`/`td` de `.tabla-categorias` en `tarifa-viewer`,
`tarifa-aumento`, `tarifa-especial-*` y `tarifa-form`; todo `td` de `.tabla-informe`
(`tabla-informe-comprobantes`, inline); el importe de los ítems de las alertas de Resumen de
Finanzas (`text-nowrap`); `modal-recalculo-vigencia` (`text-nowrap`).

### Truncado con `title` que ya existe

| Dónde | Patrón | `title` |
|---|---|---|
| `TablaGenericaComponent` (`td` en su hoja y su template) | `white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 0` + `[style.max-width.px]="col.width"` | `[title]="fila[col.field]"` en cada `td`, con el valor completo. **Es el único patrón completo y general de la app** |
| `TablaGenericaComponent`, `.th-label` | Elipsis en el encabezado | Ninguno |
| `tablero-op`, `td` | `.text-truncate` sólo en `observaciones` (`[ngClass]`) | `title=""` estático y vacío en todos los `td`: no muestra nada |
| `tablero-legajos`, encabezado de categoría | `-webkit-line-clamp: 2` + elipsis | `[title]="categoria.nombre"` |
| `operaciones-editor` | Elipsis en clases que el template pone sólo en `th` | `[title]` en el input de hoja de ruta, el textarea de observaciones y otros contenedores |
| `finanzas-antiguedad`, `.segmento` | `nowrap` + `overflow: hidden`, sin elipsis | `[title]` con tramo y porcentaje |
| `tablero-asignaciones` | Sin truncado CSS | `[title]="tituloPool(…)"` en `.chofer-card`, `[title]="tituloItem(item)"` en los items |

`ngbTooltip` no se usa en ningún template. `.text-truncate` de Bootstrap, sólo en `tablero-op`.

## 5. Gestos que escriben y no responden

Fuentes: no aplica el censo de estilo; se relevaron templates y componentes de `src/app/raiz/**`
y, cuando un gesto de ahí abre un componente de `shared`, también ese componente.

### La bandera de `tablero-op`

| Punto | Hecho |
|---|---|
| Template | `tablero-op.component.html`, celda de acciones del `@for (row of operacionesVista)`: `<app-btn-agregar [disabled]="!puedeCerrar(row) \|\| marcando.has(row.idOperacion)" [name]="estaMarcada(row) ? 'ListaParaCerrarColor' : 'ListaParaCerrar'" modulo="operaciones" accion="cerrar" [attr.title]="tituloMarca(row)" (click)="alternarMarca(row)">`. Sin permiso, un `span` de sólo lectura con `bi-flag-fill` si está marcada |
| Handler | `TableroOpComponent.alternarMarca(row)`. Sin confirmación previa ni aviso de éxito |
| Guarda contra doble clic | **Sí, por fila y en dos capas**: el handler sale si `!puedeCerrar(row) \|\| this.marcando.has(row.idOperacion)`; después `marcando.add`, `await` del servicio, `marcando.delete`. `marcando` es un `Set<string>`. El template ata `[disabled]` al mismo `Set`. `marcando.delete` no está en un `finally`, pero el servicio no lanza (atrapa todo y devuelve un resultado) |
| Estado en vuelo | El `[disabled]` mientras dura la transacción. Sin spinner; `isLoading` no se toca |
| Escritura | `OperacionService.marcarListaParaCerrar(idOperacion, marcar)` → `db.commitEnTransaccion`. Adentro: relee la operación (`leerOperacionEnTransaccion`; no existe → lanza), rechaza si `estado.ciclo !== 'abierta'`, y si `(actual.listaParaCerrar != null) === marcar` vuelve **sin escribir ni loguear** (éxito, "ya estaba marcada/desmarcada"). Si no, `operacionFactory.agregarEscrituraOperacionParcial(escrituras, id, { listaParaCerrar: marca })` (modo `'actualizar'`, `tx.update` de un solo campo; `marca` = `{ usuario: email ?? 'Desconocido', instante: ISO }` o `null`) |
| EDITAR propio | `logRegistro.agregarAlBatch(escrituras, 'EDITAR', 'operaciones', id, "Operación <etiqueta> marcada/desmarcada como lista para cerrar")`, en el **mismo arreglo de escrituras y la misma transacción**. Orden en el arreglo: primero el campo, después el log. Como no se pasa `anterior`, `agregarAlBatch` lee la operación con `db.getById` **fuera de la transacción**, dentro del armado (se repite en cada reintento), para el diff parcial. Para `dev` no se agrega log |
| Falla a mitad | Es atómica: no hay estado intermedio con el campo escrito y sin log, ni al revés. En el `catch`: `logRegistro.registrarError('EDITAR', 'operaciones', id, …)` (escritura suelta, sin relanzar) y `{ exito: false, mensaje }`. El componente muestra `Swal.fire({ icon: 'error', … })` |
| Cómo se entera la UI | Por el listener: `operaciones$` ← `cargarOperaciones` ← `db.getAllByDateValue` (`collectionData`). Sin actualización optimista. Entre que la transacción resuelve (se borra de `marcando` y el botón se rehabilita) y que llega el snapshot, el botón vuelve a estar habilitado con el ícono anterior; un clic en ese intervalo manda el mismo `marcar` y la transacción lo resuelve como "ya estaba" sin escribir |

### Gestos que cumplen las tres condiciones

| # | Componente y disparador | Handler → servicio | Confirmación previa | Estado en vuelo |
|---|---|---|---|---|
| A | `GestionCategoriasDocumentacionComponent` (`raiz/legajos/gestion-categorias-documentacion`, modal abierto desde `tablero-legajos`): ↑/↓, switch "Activa", `(blur)` del nombre | `moverArriba` / `moverAbajo` (dos `actualizarOrden` en serie), `toggleActiva`, `onBlurNombre` → `CategoriaDocumentacionService.actualizarOrden` / `toggleActiva` / `editarNombreCategoria` → `editarConLog` (`commitBatch`, `'reemplazar'` + EDITAR) | No | **Ninguno.** `[disabled]` sólo por permiso, primero/último y activa. El componente no atrapa el error: queda como rechazo no manejado, sin aviso |
| B | `GestionCategoriasComprobanteComponent` (`raiz/finanzas-nueva/modales/…`, modal): ↑/↓, switch, `(blur)` del nombre | `moverArriba`, `moverAbajo`, `toggleActiva`, `onBlurNombre` → `ejecutar` → `CategoriaComprobanteService.actualizarOrden` / `desactivarCategoria` / `reactivarCategoria` / `editarNombreCategoria` → `escribirConLog` (`commitBatch`, `'actualizar'` + log) | No | **Ninguno** (`ejecutar` sólo agrega `try/catch` y un Swal de error) |
| C | `VisibilidadListadosComponent` (`shared/modales/visibilidad-listados`, modal abierto desde los listados de clientes, choferes y proveedores y desde `tablero-legajos`): switch por fila | `actualizarObjeto(obj)` → `DbFirestoreService.updateConResultado(tipo, id, { visible })` directo, **sin servicio de entidad y sin log** | No | **Ninguno.** Si falla, revierte el clon y muestra un Swal |
| D | `CuentaEntidadComponent`: acción `'cerrar'` de las tablas de comprobantes y comprobantes externos | `onAccionComprobante` / `onAccionComprobanteExterno` → `cerrarDiferencia` → `MovimientoFinService.registrarAjuste` | Sí | `procesando` + spinner, pero esas dos tablas **no reciben `[bloqueada]`** (sólo la de movimientos) y `cerrarDiferencia` no mira `procesando` |
| E | `PapeleraComponent` (`ajustes/papelera`): `<svg (click)="restaurar(e)">` | `restaurar` → `restaurarCliente` / `restaurarChofer` / `restaurarProveedor` / `restaurarOperacion` | Sí | `cargando` + spinner; el `svg` no tiene `[disabled]` ligado a `cargando` y el handler no lo mira |
| F | `GestionUsuariosComponent`: acción `eliminar` de `TablaGenerica` | `eliminarUsuario` → Cloud Function `eliminarUsuario` + `registrarMutacionSuelta` | Sí | **Ninguno alrededor de la llamada**; `isLoading` sólo lo prende `cargarUsuarios()` después del éxito |
| G | `TableroActividadComponent` (Vendedores): "Liquidar" por vendedor | `liquidar(v)` → `LiquidacionVentaService.emitir` | Sí | `cargando` + spinner y el contenido se oculta (`@if (!cargando && tablero)`); el botón no tiene `[disabled]` ligado |
| H | `VendedoresListadoComponent`: acción `eliminar` | `desactivar` → `VendedorService.desactivar` | Sí (texto) | `isLoading` + spinner, prendido recién después del Swal |
| I | `ModalObjetosActivosComponent` (modal abierto desde `tablero-asignaciones` y `carga-asignacion`): checkbox por fila | `toggleActivo` → `ActivacionEntidadService.cambiarActivo` (`commitBatch` + EDITAR) | No | `isLoading` + spinner; el checkbox no tiene `[disabled]` |

Con estado en vuelo completo (bandera, `[bloqueada]` o `[disabled]`, y spinner): `anular` de
Movimientos y de la cuenta (`AccionesMovimientoService.anular`), `anular` de comprobantes
externos, `desactivar` / `reactivar` de proveedores externos, `emitir` / `eliminar` de
borradores, `revertir` de emitidos, `desvincular` de facturados, `pagar` / `revertirPago` /
`anular` de `vendedor-historial` y `cerrar` / `anular` de `modal-no-disponibilidad`. El spinner
compartido (`app-spinner`) es `position: fixed`, de pantalla entera, `z-index: 9999`.

**Sin estado en vuelo de ningún tipo: A, B y C.** Los tres viven dentro de un modal, aunque el
gesto en sí no lo abre ni lo cierra. D, E, F, G, H e I tienen algún estado, pero el control que
dispara el gesto no queda deshabilitado mientras dura.

**Revisados y excluidos** (navegan o abren un modal como parte del gesto): en `tablero-op`,
eliminar (modal de baja), editar / cerrar / ver (`ModalDetalleOp`) y la selección del lote (estado
local; el cierre va por `ModalCierreLote`); en `tablero-asignaciones`, los gestos de tarjeta sólo
mutan el borrador local (las escrituras son botones de la barra); en `informe-op-listado`, editar,
dar de baja y liquidar van por modal; en los listados CRUD, la baja va por el modal de baja; en
Finanzas, ver / imputar / saldo / ajustar y `facturar` abren modal; en Tarifas, `darDeBaja` es un
botón de la vista de detalle; las descargas de borradores y Facturación escriben un log
(REIMPRIMIR) pero tienen `procesando` y `[bloqueada]`.

## Inconsistencias y deuda detectada

- **`liq-gral` redefine `.invisible`** de Bootstrap con `display: none` (`liq-gral.component.scss`).
  Registrado; no se relevó más.
- **Inter declarada y no cargada** en 24 declaraciones de 18 hojas (sección 1d).
- **La regla `html, body` de login y `forgot-password` no alcanza a nada** por la encapsulación
  emulada (contradicción 2). Lo mismo `body pagination-template` y
  `body .ngx-pagination li:last-child` en `login.component.css`.
- **`#text { font: Arial }`** (shorthand inválido) y **`font-weight: solid`** (valor inválido) en
  `login.component.css` y `login-header.component.scss`.
- **`src/styles.css`** existe (64 líneas, con `body.modal-open { overflow: visible !important }`
  duplicado) y `angular.json` no lo carga.
- **Código muerto en `tablero-op`:** `getColWidth(col)` (mapa en rem sin caller en el template) y
  `case 'acciones': return 260` en `getColWidthPx`.
- **`title=""` vacío y estático** en todos los `td` de `tablero-op`.
- **`table-responsive` sobre el `<table>`** en `liquidacion-nueva` (×2) e
  `informe-liq-nuevo-detalle` (tabla interna), donde Bootstrap la espera en un wrapper.
- **`input.ng-invalid` con `tabular-nums`** en `tarifa-especial-form.component.scss`: alcanza a
  cualquier input inválido del form, también los de texto.
- **Regla de número copiada** en tres hojas de Vendedores, con el comentario de deuda "consolidar
  en un estilo global".
- **Estilos de las clases con elipsis de `operaciones-editor`** aplicados sólo a los `th`: los `td`
  no truncan, sólo tienen `nowrap` por la regla genérica.
- **`GestionCategoriasDocumentacionComponent`** no atrapa el error del servicio: un fallo de
  escritura no le muestra nada al usuario.
- **`VisibilidadListadosComponent`** escribe `visible` directo con `DbFirestoreService`, sin servicio
  de entidad y sin log. Contra la convención de `CLAUDE.md` ("toda mutación de datos debe quedar
  registrada").
- **`marcarListaParaCerrar`** hace una lectura `getById` fuera de la transacción para el diff del
  log, repetida en cada reintento. Sólo se describe; la semántica es de otro frente.
- **Ninguna regla da Poppins a modales, SweetAlert2 ni al sidebar.** No figura en la deuda de
  Poppins de `CLAUDE.md`, que sólo nombra login y `forgot-password`.

## Preguntas abiertas

1. **Qué elemento scrollea de verdad a 1366 px, pantalla por pantalla.** La sección 2 sale de
   leer el CSS. Lo que hay que medir en el navegador (devtools, `scrollWidth > clientWidth` sobre
   `document.documentElement` y sobre cada wrapper): si `#content` se queda en el ancho del
   viewport (inferencia: sí, por su `width: 100%` definido) y si los `.table-responsive` de
   `tablero-op` y del Mayor scrollean adentro o empujan al documento. Si alguno empuja, el caso
   "wrapper propio" también muestra el fondo cortado, y la respuesta de la sección 2 (una regla
   en el shell) no cambia, porque el fondo sigue estando en el mismo lugar.
2. **Qué pantallas tienen scroll horizontal a 1366 px.** `base-tipografica.md` §7 ubica el
   desborde de Cuentas, Cuenta de una entidad, Antigüedad y Movimientos en **1024** px y nombra
   sólo `tablero-op` a 1366. La suma del conjunto visible por defecto de `tablero-op` da ≈ 1322 px
   de tabla, más el `padding` de `#content`; no se midió si desborda.
3. **Qué familia resuelve de verdad** en login y `forgot-password` (por CSS, `system-ui` /
   Segoe UI en Windows; `CLAUDE.md` dice Arial y lo dio por verificado en Chrome headless sólo
   para las caras de Poppins dentro de `HomeComponent`), y en las celdas con Inter (depende de si
   Inter está instalada en las máquinas de los usuarios).
4. **Si los dígitos de la fuente que hoy pintan las celdas con Inter ya son tabulares por
   defecto.** Si esas celdas caen a `system-ui` / Segoe UI, el efecto de `tabular-nums` ahí
   depende de esa fuente, no de Poppins. No se verificó.
5. **Qué parte de la fila de las alertas de Resumen de Finanzas es la que parte en dos líneas**
   (contradicción 3): la celda del nombre, la línea de encabezado `div.mb-2` u otra. El importe
   del ítem no puede.
6. **Dónde entraría una declaración "alta" para el sidebar y los SweetAlert2**, que quedan fuera
   de `#content` y de `.modal`. Si el frente decide alcanzarlos, el sidebar hereda hoy del `<h1>`
   sin cerrar (deuda ya registrada).
7. **Contra TP-1 a TP-20:** ninguna pregunta de este relevamiento pidió cambiar un tamaño de letra.
   El único punto vecino es el truncado de `tablero-op`, que §8 de `base-tipografica.md` ya dejó
   como frente propio después de B2b.
