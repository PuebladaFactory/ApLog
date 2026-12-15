# Diseño — Base tipográfica

> **Nota de reconstrucción (2026-12-14).** El original de este archivo y la auditoría
> `docs/auditorias/tipografia.md` se perdieron en un borrado accidental del repo, antes de que
> los commits del frente llegaran a `origin`. Lo que sigue es una reconstrucción.
>
> - **Fiel al original**, transcripto sin cambios: §2, §2.1, §3 (TP-1 a TP-17), §4.1, §7 y §7.1.
> - **Reconstruido desde los reportes de cada bloque**, fiel en contenido aunque no
>   necesariamente en redacción: TP-18, TP-19, la aclaración de TP-1, §6 y §7.2.
> - **Pendiente de re-derivar contra el código**, marcado abajo: §4.2 a §4.6 y §5.
> - **Perdida y no regenerada:** la auditoría. Las referencias de este documento a "la
>   auditoría" y a sus familias numeradas quedan colgadas a propósito; no se inventan. Si un
>   frente futuro necesita ese inventario, se corre `/auditar` con su propio alcance.

---

## 1. El problema y el movimiento del frente

`src/styles.scss` abre con `html { font-size: 60% }`. Con eso `1rem` vale unos 9,6 px y todos
los defaults de Bootstrap quedan encogidos. La consecuencia no es estética sino estructural:
cada componente que quiso leerse normal subió el tamaño en su propia hoja encapsulada, y
`font-size: 1.3rem` terminó repetido en 42 hojas de `src/app` (42 con el partial incluido; 41
hojas con su copia).

**El movimiento del frente:** `html { font-size: 60% }` hace hoy dos trabajos con una sola
perilla —el tamaño del texto y la unidad de longitud de toda la app— y el frente los separa en
dos perillas. La raíz se queda como unidad de longitud y no se normaliza nunca; el tamaño del
texto pasa a `--bs-body-font-size`.

Lo que hace posible ese movimiento, y que no estaba en el planteo original:

- `home.component.css` fija `#content { font-size: var(--bs-body-font-size) }`, con un
  comentario que dice que corta lo que se hereda del `<h1>` sin cerrar de `index.html`. El
  tamaño base de todas las pantallas dentro de `HomeComponent` ya estaba centralizado, y ya era
  una custom property.
- En el CSS compilado de Bootstrap 5.3.7, `--bs-body-font-size: 1rem` se declara una sola vez,
  en `:root`, y su único consumidor es `body`.
- En `angular.json`, el array `styles` de `build` carga Bootstrap primero y `src/styles.scss`
  último, así que una redefinición en `:root` desde `styles.scss` gana por orden de cascada con
  la misma especificidad.
- `rem` se mide siempre contra `html`, así que mover el tamaño de `#content` **no mueve ningún
  `rem` de longitud**: ni los 120 de layout en hojas de componentes, ni los 1096 de Bootstrap,
  ni los ~19 `style=` inline.
- El alcance del mixin `tipografia-formulario` cubría el 21 % de las declaraciones de
  componentes. Consolidar en él dejaba cuatro quintos de los números copiados igual.

---

## 2. Premisas verificadas

Las cinco afirmaciones del chat de diseño se verificaron contra
`node_modules/bootstrap/dist/css/bootstrap.min.css` (cabecera: v5.3.7) y contra el repo.
**Las cinco se sostienen.**

| # | Afirmación | Resultado |
|---|---|---|
| 1 | `--bs-body-font-size` se declara una sola vez, en `:root`, y lo consume únicamente `body` | **Se sostiene.** Una declaración, en `:root,[data-bs-theme=light]`; un único `var(--bs-body-font-size)`, en `body`. Ningún elemento del repo lleva `data-bs-theme`, así que nada vuelve a declarar la variable más abajo del árbol |
| 2 | `.table` no fija `font-size` y `.table-sm` sólo toca padding | **Se sostiene.** `.table` declara variables de color, ancho, margen y borde; `.table-sm>:not(caption)>*>*` sólo `padding:.25rem .25rem` |
| 3 | `.form-label` no fija `font-size` | **Se sostiene.** `.form-label{margin-bottom:.5rem}` |
| 4 | El reboot trae `button, input, optgroup, select, textarea { font-size: inherit }` y lo que rompe la herencia es `.form-control` / `.form-select` | **Se sostiene.** `button,input,optgroup,select,textarea{margin:0;font-family:inherit;font-size:inherit;line-height:inherit}`; `.form-control` y `.form-select` traen `font-size:1rem` literal |
| 5 | `small` y `.small` son `0.875em` | **Se sostiene.** `.small,small{font-size:.875em}` |

### 2.1 Lo que la verificación agregó

Recorrer **todas** las declaraciones de `font-size` del Bootstrap instalado (no sólo las cinco)
encontró tres cosas que el diseño tiene que absorber. Ninguna invalida el movimiento; las tres
cambian cómo se escriben las reglas del bloque global.

**a) Las reglas en `em` alcanzan también lo que está fuera de `#content`.** TP-3 escribe las
reglas globales en `em` para que viajen sobre el tamaño del padre. Fuera de `#content` el padre
es el `<h1>` sin cerrar de `index.html` (24 px desde 1200 px de ancho), y ahí hay material que
esas reglas tocarían:

- el sidebar (`SidebarComponent`, dentro de `HomeComponent` pero fuera de `<main id="content">`):
  13 `<h2>` de sección y un `.btn.btn-secondary`;
- `/carga`: dos `.btn`; `/limbo`: un `<h1>`, un `<h2>` y un `.btn`; `pagenotfound`: un `<h1>` y
  tres `.btn.fs-4`;
- el login (`<h2>`, tres `.btn`), aunque ahí casi todo tiene su propia regla en `px`.

Con `.btn { --bs-btn-font-size: 1em }` sin acotar, un botón de `/carga` pasaría de 9,6 px a
24 px; un `<h2>` del sidebar a `1.55em` sería ≈ 37 px. Eso contradice "este frente no toca las
pantallas fuera de `#content`". **Se resuelve acotando las reglas globales (TP-8).**

**b) Sobrescribir `.btn`, `.form-control` y `.form-select` borra sus variantes `-sm` y `-lg`.**
`.btn-sm` (`--bs-btn-font-size: 0.875rem`), `.form-control-sm` y `.form-select-sm`
(`0.875rem`) tienen la misma especificidad que `.btn`, `.form-control` y `.form-select`, y le
ganan sólo porque Bootstrap las declara después. Una regla nueva sobre `.btn` en
`styles.scss`, que carga último, les gana a las variantes: un `btn btn-sm` quedaría del tamaño
de un `.btn`. Con 97 `btn-sm`, 84 `form-control-sm` y 22 `form-select-sm` en las plantillas,
**rebasar las variantes no es opcional (TP-9)**.

**c) Bootstrap fija en `rem` otros tamaños que la app usa y que TP-3 no nombra:**
`.input-group-text` (`1rem` literal; 13 usos en 7 plantillas), `.dropdown-menu`
(`--bs-dropdown-font-size: 1rem`; 3 plantillas) y `.progress` (`--bs-progress-font-size:
0.75rem`; 2 plantillas). Las variables de `.nav-link` y `.breadcrumb` no tienen valor
declarado, así que esos elementos heredan. Resuelto en TP-12.

> **Corrección (B1b).** Esta lista de tres era **parcial**. El barrido completo del Bootstrap
> instalado tiene **66** declaraciones de `font-size` con valor en `rem`, y quedaban afuera
> trece familias más: `.pagination` (con `-sm` y `-lg`), `.tooltip`, `.popover` (tamaño y
> encabezado), `.toast`, `.accordion-button`, `--bs-navbar-brand-font-size` y
> `--bs-navbar-toggler-font-size`, `legend`, `.col-form-label-sm` y `-lg`, `.valid-tooltip` e
> `.invalid-tooltip`, `.dropdown-header`, `.lead`, `.blockquote` y `.display-1` a `.display-6`.
> Resuelto en TP-18.

**Y un hallazgo sobre los encabezados.** `h1`–`h4` usan RFS: `calc(1.375rem + 1.5vw)` y
siguientes, con un override fijo desde 1200 px. Esas fórmulas están calibradas para una raíz de
16 px; con la raíz en 9,6 px, el término `vw` pesa de más y **los encabezados son más grandes
debajo de 1200 px que arriba**: un `<h1>` mide ≈ 31 px a 1199 px de ancho y salta a 24 px a
1200 px. TP-10 lo elimina.

---

## 3. Decisiones (TP)

| # | Decisión |
|---|---|
| **TP-1** | **`html { font-size: 60% }` se queda, como unidad de longitud, y no se normaliza nunca.** No es "se decide después": con 1216 `rem` de longitud colgando de ahí, la mayoría dentro de un CSS compilado que no se puede tocar, no hay nada que decidir. Lleva un comentario en `src/styles.scss` que dice que ese 60 % mide longitudes y no texto, para que nadie lo lea como deuda tipográfica |
| **TP-2** | **El tamaño del texto pasa a `--bs-body-font-size`, redefinido en `:root` de `src/styles.scss`. Valor: `1.3rem`** (12,48 px), el que ya votaron 42 hojas. El cuándo del ajuste lo fija TP-16 |
| **TP-3** | **Lo que Bootstrap no alcanza por esa variable se resuelve con reglas globales en `src/styles.scss`, escritas en `em`** para que viajen sobre la base: `.form-control` y `.form-select` (`font-size: 1rem` literal), `.btn` (su propia `--bs-btn-font-size: 1rem`) y `h1`–`h6` con sus clases `.h1`–`.h6`. Ampliado por TP-9, TP-11, TP-12 y TP-18, acotado por TP-8 |
| **TP-4** | **El mixin `tipografia-formulario` se retira**, junto con las copias de las 42 hojas. No se migra hacia él. Sus seis líneas son, una por una, compensación por la base en 9,6 px: con la base corregida no le queda trabajo. Los dos componentes que hacen `@use` (`ImpuestosFacturaComponent` y `VincularFacturaLiqComponent`) se limpian con él. **Cumplido en B5a:** `_formulario.scss` y la carpeta `shared/estilos/` ya no existen, y nada en `src/` los referencia |
| **TP-5** | **`includePaths` en `angular.json` sale del plan.** De paso evita lo que marcó la auditoría: un error de preprocesador en el target `test` no saltaría, porque ningún spec compila hoy los dos componentes que hacen `@use` |
| **TP-6** | **En las hojas de componentes, `font-size` pasa de `rem` a `em` cuando el valor tiene sentido propio, y se borra cuando es pura compensación por la base vieja.** El criterio operativo es TP-13, corregido por TP-19 |
| **TP-7** | **`FinanzasResumenComponent` es el primer consumidor:** si el mecanismo no le sirve a esa pantalla, el mecanismo está mal. Por eso es el bloque 2, solo |
| **TP-8** | **Las reglas globales de TP-3 se acotan a `:where(#content, .modal)`.** `#content` es el área de pantallas de `HomeComponent`; `.modal` es la ventana de `NgbModal`, que se monta en `body` (ningún `open` del repo pasa `container`) y hereda la base de `body`. Lo que queda afuera —sidebar, login, `/carga`, `/limbo`, `pagenotfound`, y las ventanas de SweetAlert2— no ve ninguna regla nueva (§2.1 a). **`:where()` y no un selector descendiente común:** `:where()` aporta especificidad cero, así que `:where(#content, .modal) .btn` pesa (0,1,0), igual que el `.btn` de Bootstrap (gana por orden), y **sigue perdiendo** contra las reglas de componente (`button[_ngcontent-…]` pesa (0,1,1)). Con `#content .btn` la regla global pesaría (1,1,0) y les ganaría a todas las hojas de componentes, incluidas las islas `:host` que se quieren conservar. **No usar `:is()` para agrupar `h1, .h1`:** `:is()` toma la especificidad del argumento más alto y subiría `h1` a (0,1,0); se escriben como selectores separados de la lista |
| **TP-9** | **Las variantes de tamaño se rebasan a `em`, en el mismo bloque y después de su regla base:** `.btn-sm` / `.btn-group-sm > .btn` a `0.875em` y `.btn-lg` / `.btn-group-lg > .btn` a `1.25em` (vía `--bs-btn-font-size`); `.form-control-sm` y `.form-select-sm` a `0.875em`, `-lg` a `1.25em`; `.input-group-sm > …` y `.input-group-lg > …` (`.btn`, `.form-control`, `.form-select`, `.input-group-text`) a `0.875em` y `1.25em`. Conservan la relación de Bootstrap con su base (87,5 % y 125 %). **No es una preferencia: sin esto las variantes se pierden por cascada** (§2.1 b). Las `-lg` no tienen ningún uso hoy y se rebasan igual: dejarlas en `rem` las haría perder en silencio el día que alguien las use |
| **TP-10** | **Escala de encabezados fija en `em`, sin término `vw` y sin override a partir de 1200 px:** `h1` 1.9em, `h2` 1.55em, `h3` 1.35em, `h4` 1.2em, `h5` 1.1em, `h6` 1em, con las mismas cifras para `.h1`–`.h6`. Fundamento y tabla en §4.1. La regla global se escribe sin `@media`: gana por orden en todos los anchos, también sobre el override de Bootstrap desde 1200 px, porque un `@media` no suma especificidad |
| **TP-11** | **`.fs-1`–`.fs-6` siguen la misma escala, con `!important`**, también acotadas por TP-8. Son utilidades de Bootstrap con `!important` (39 usos) y hoy invierten igual que `h5`/`h6`: un `fs-6` mide 9,6 px, por debajo del cuerpo nuevo. Sin `!important` la regla nueva no les ganaría. Los `.fs-4` de `pagenotfound` quedan afuera por el alcance |
| **TP-12** | **Las otras clases de Bootstrap con tamaño en `rem` que la app usa se rebasan a `em`:** `.input-group-text` a `1em` (13 usos); `.dropdown-menu` con `--bs-dropdown-font-size: 1em`; `.progress, .progress-stacked` con `--bs-progress-font-size: 0.75em`. **Quedan como están:** los tamaños internos de `ngb-datepicker` (`.875rem` y `1rem` en el código de ng-bootstrap, 2 usos), que viven en estilos del propio componente y no se alcanzan sin `::ng-deep`; y SweetAlert2, cuyo `.swal2-popup` trae `font-size: 1rem` literal y está fuera de `#content`. Las dos se miran en la verificación, no se tocan. **Ampliado por TP-18** |
| **TP-13** | **Criterio para TP-6 — qué se borra y qué pasa a `em`.** (1) **Banda de compensación:** un valor entre `1.1rem` y `1.4rem` sobre controles, celdas, botones o texto genérico es compensación y **se borra**. Con la base en 12,48 px, lo borrado pasa a medir 12,48 px (o 10,92 px si el elemento es `-sm`): el cambio es de −1 a +1,9 px. (2) **Sentido propio:** un valor fuera de la banda, o en una familia que no es texto corrido (pestañas, tarjetas, títulos, totales, leyendas, badges), **pasa a `em`**. (3) **Con qué número:** la referencia es el texto vecino. Si el vecino heredaba la base vieja, el valor estaba escrito como proporción del cuerpo y **conserva el número** (`0.85rem` → `0.85em`). Si el vecino estaba compensado, el valor era un tamaño absoluto y **conserva los píxeles** (`1.5rem` → `1.15em`). (4) **El `em` se calcula contra el padre real**, no contra la base. **Corregido por TP-19** |
| **TP-14** | **Las declaraciones que no viajan sobre la base: tres grupos.** Quedan las de `px` fuera de alcance (login) y las de íconos; se borran las muertas y la anomalía; el único `!important` tipográfico de componente se retira |
| **TP-15** | **Las islas `:host` se normalizan, en una tanda propia y última:** se borra la declaración `font-size` del `:host` (las 11 están en la banda) y **se conservan todas sus reglas internas en `em`** |
| **TP-16** | **El valor de TP-2 se ajusta al cerrar el bloque 2 o al final del frente, no en el medio.** Las tandas de borrado de `1.3rem` se verifican por la propiedad "no cambia un pixel" (§7.1), que sólo vale si la base es exactamente `1.3rem`. **RESUELTO (B1):** la revisión visual confirmó 12,48 px como el tamaño correcto. La base queda en `1.3rem` y no se ajusta más |
| **TP-17** | **Las reglas que no llegan a ningún elemento se borran en la tanda idéntica:** `.button { 15px }` de `app.component.css` (clase sin uso) y, en `tablero-asignaciones.component.scss`, `.celeste-fijo`, `.gris-fijo`, `.boton-flecha` con sus `:hover` y el bloque `@media (max-width: 1366px)`. Borrarlas no cambia nada por definición. **Alerta antes de borrar el `@media (max-width: 1366px)`:** 1366 px es el ancho de uno de los monitores reales en uso, y ese bloque parece una compensación escrita para ese ancho. Hay que confirmar **clase por clase contra la plantilla del componente**, no contra un recuento global del repo: las reglas están encapsuladas, así que una clase que existe en otra plantilla no cuenta (`.celeste-fijo`, por ejemplo, está en la plantilla de `BtnEditarComponent`). Si una sola de las tres está viva, el bloque es compensación en uso y no código muerto. **Verificado en B4a:** las cuatro clases están muertas, incluidos los `[ngClass]`, que toman sus clases de `sectionColorClasses` (todas `bg-*`) |
| **TP-18** | **El barrido de Bootstrap se hace completo, y ninguna declaración de `font-size` con valor en `rem` queda sin decidir.** Son 66, incluidas las variables `--bs-*-font-size` y los valores dentro de `@media`; la tabla completa va en §4.6 para que el próximo barrido no tenga que repetirse. **Se rebasa a `em` todo lo que la app pueda usar, se use hoy o no**, por el criterio de TP-9: una clase que queda en `rem` se rompe en silencio el día que alguien la use, y el costo de rebasarla son bytes. El uso se mide y se reporta como dato, nunca como condición. Si una familia queda afuera, el motivo va escrito. **Queda afuera:** un `.toast` montado fuera de `#content` y de `.modal`, porque ahí heredaría el `<h1>` de 24 px y con `em` mediría 21; se resuelve en el frente del `<h1>` |
| **TP-19** | **Una regla que fija el tamaño de una familia entera de elementos no es un acento: va a la base, se borre o no esté en la banda.** Corrige a TP-13, que mandaba todo valor fuera de la banda a `em` conservando los píxeles. Una regla sobre una familia entera (`input, th, td, select, option, button`, `*`, `:host`), o sobre un contenedor cuyo tamaño hereda todo lo que tiene adentro, es una base propia que el componente se escribió encima de la base vieja, no una decisión de diseño sobre un elemento: **se borra** y la familia hereda la base, aunque cambie de píxeles. El "conservar los píxeles" de TP-13 queda para las reglas sobre **una clase con intención** (`.tarjeta-valor`, un total, una leyenda, una pestaña, un badge), que sí son acentos y tienen que mantener su proporción con lo que las rodea. **Por qué hace falta escribirlo:** en `tablero-op`, `input, th, td, select, option, button { 1.5rem }` está fuera de la banda, y TP-13 lo habría convertido a `1.15em` (14,35 px), congelando para siempre el tamaño que hacía que el 90 % de las categorías de vehículo partiera la fila de 41 px en dos (dos líneas a 14,4 px miden ≈ 43 px; a 12,48, ≈ 37). Lo aplicó B2b |

### Aclaración de TP-1 (B3): no toda longitud es de layout

**Una longitud que existe sólo para contener una línea de texto es una medida tipográfica y
viaja con el texto (`em`); una longitud de layout no (`rem`, y no se toca).** La prueba es qué
pasa si el texto crece: si la caja tiene que crecer con él para no recortarlo, la caja es
tipográfica.

Ejemplo aplicado: `.barra-tramos` de Antigüedad no estructura la pantalla, envuelve la etiqueta
de porcentaje de cada tramo; con `height: 1.6rem` (15,36 px) y el texto a `0.8em` (10 px, ≈ 15 px
de línea) se quedaba sin lugar, así que pasó a `height: 1.6em` (≈ 20 px). El ancho de la barra,
en cambio, es layout y no se tocó.

Candidatos anotados y **no aplicados**, para sus bloques: el `padding: 0.15rem 0.6rem` de
`.tramo` de Cuenta; el cuadrito de leyenda `.muestra` de Resumen (0,75rem × 0,75rem, hoy 7,2 px
junto a texto de 12,48); el `height: 30px` de las celdas de `tabla-resumen` (revisado en B5d: queda en px, ver §4.4 "Finanzas modales, Liquidación, Reportes y Ajustes").
**Quedan en px o `rem` a propósito:** la altura de fila de 41 px de `tablero-op`, porque esa
fila lleva botones y no sólo texto, y el `2rem` de `.custom-day` del calendario de ng-bootstrap,
que sigue en `rem` por TP-12.

---

## 4. Las preguntas del frente

### 4.1 La escala de encabezados (TP-10)

Hoy, con la raíz en 9,6 px y desde 1200 px de ancho: `h1` 24 px, `h2` 19,2, `h3` 16,8, `h4`
14,4, `h5` 12 y `h6` 9,6. Con el cuerpo en 12,48 px, `h5` quedaría por debajo del párrafo y `h6`
casi 3 px más chico. Es una inversión, y resolverla va en el mismo bloque que la base: si no,
el frente deja peor que antes cada pantalla que usa `h5`/`h6` como título de sección o de
tarjeta (Resumen de Finanzas usa 4 `<h5>` y 6 `<h6>`; en toda la app son 28 y 27).

**Criterio:** `h1`–`h3` son los títulos de los shells y de las pantallas y hoy se ven bien en
escritorio: **se conservan sus píxeles de escritorio**. Abajo la escala se comprime para que
cada nivel siga siendo distinguible del siguiente y `h6` no baje del cuerpo. `h6` queda igual al
cuerpo, que es lo que hace Bootstrap en su propio diseño; lo distingue el peso (500).

| Nivel | Hoy ≥ 1200 px | Hoy a 1024 px (RFS) | Propuesto | Con base 12,48 px |
|---|---|---|---|---|
| `h1`, `.h1`, `.fs-1` | 24 | ≈ 28,6 | `1.9em` | 23,7 |
| `h2`, `.h2`, `.fs-2` | 19,2 | ≈ 21,9 | `1.55em` | 19,3 |
| `h3`, `.h3`, `.fs-3` | 16,8 | ≈ 18,6 | `1.35em` | 16,8 |
| `h4`, `.h4`, `.fs-4` | 14,4 | ≈ 15,3 | `1.2em` | 15,0 |
| `h5`, `.h5`, `.fs-5` | 12 | 12 | `1.1em` | 13,7 |
| `h6`, `.h6`, `.fs-6` | 9,6 | 9,6 | `1em` | 12,5 |

Pasos entre niveles: 4,4 / 2,5 / 1,8 / 1,3 / 1,2 px. `h4` sube 0,6 px para dejar lugar a `h5`.

**El `calc(… + vw)` de `h1`–`h4` y su override desde 1200 px se abandonan.** Con `em` fijo el
tamaño es el mismo en todos los anchos y el salto desaparece. **Lo que cambia a menos de
1200 px:** los `h1`–`h4` bajan (un `h1` a 1024 px pasa de ≈ 28,6 a 23,7 px).

**Encabezados con regla propia en su hoja:** `.seccion` (`<h2>`) de
`ComprobanteExternoAltaComponent` y `.grupo-titulo` (`<h5>`) de las islas de cierre en lote y
recálculo le ganan a la regla global por especificidad y siguen mandando. Los del login están
fuera de alcance.

**Consecuencia del `em` que hay que mirar:** un `.btn` o un control dentro de un encabezado
ahora escala con el encabezado.

### 4.2 a 4.6 — PENDIENTE DE RE-DERIVAR

Estas secciones se perdieron y **no se restauran: se re-derivan contra el código actual**, que
ya tiene B1, B1b, B2, B2b, B3 y B4a aplicados. Eso las deja mejor que el original, porque lo que
hoy queda en `src/app` **es exactamente lo que falta hacer**, sin las filas ya resueltas.

- **§4.2 Las variantes de tamaño de los botones (TP-9)** — se puede reconstruir desde TP-9 y
  §2.1 b; es corta.
- **§4.3 Lo que no viaja sobre la base: `px` y `!important` (TP-14)** — re-derivar: censo de
  `font-size` en `px` y de `!important` tipográficos que queden en `src/app`.
- **§4.4 Los valores que se vuelven anomalía (TP-13 + TP-19)** — **la sección que más importa,
  porque es la que gobierna B4b a B7.** Re-derivar: censo de todo `font-size` que quede en
  `src/app`, agrupado por valor y unidad, con la decisión de cada uno según TP-13 y TP-19, y el
  bloque al que va. Las reglas que ya resolvieron B2, B2b, B3 y B4a no vuelven a la tabla.
- **§4.5 Las islas `:host` (TP-15)** — re-derivar: las 11 declaraciones de `:host` con
  `font-size` que queden, con su valor.
- **§4.6 El barrido de Bootstrap (TP-18)** — re-derivar contra
  `node_modules/bootstrap/dist/css/bootstrap.min.css`: las 66 declaraciones de `font-size` con
  valor en `rem`, con la decisión de cada familia y su uso en el repo como dato.

### 4.4 Los valores que se vuelven anomalía — re-derivada por módulo

La tabla original se perdió; cada bloque de B5 la re-deriva para su módulo contra el código
actual, antes de aplicar. Lo que queda en el módulo es exactamente lo que falta hacer.

#### Tarifas (re-derivada en B5b)

**Alcance:** 10 hojas de `src/app/raiz/tarifas/`: `tarifa-form`, `tarifa-aumento`,
`tarifa-especial-form`, `tarifa-especial-aumento`, `tarifa-especial-viewer` y las cinco páginas
(`tarifas-general`, `tarifas-personalizada`, `tarifas-especial`, `tarifas-historial`,
`tarifas-eventual`). `tarifa-viewer` no tiene `font-size` desde B4a. Todos los componentes se
embeben en las páginas, dentro de `#content`, y ninguno de sus hosts tiene un ancestro con
tamaño propio: los px se calculan sobre la base (12,48 px). Fuera del alcance:
`ficha-tarifa-detalle` (es de la ficha; su `.btn { 1em }` ya está en `em`), `operaciones-editor`
(estilos de tarifa duplicados, B5c) y los interruptores de tarifa de las altas (B5a).

`1.1rem` = 10,56 px · `1.2rem` = 11,52 px · `1.25rem` = 12,00 px.

| Hoja | Selector | Valor | px hoy | Qué alcanza | Decisión | px después | Motivo |
|---|---|---|---|---|---|---|---|
| `tarifa-aumento` | `.tabla-categorias th, td` | `1.1rem` | 10,56 | 27 th + 29 td de las dos tablas (categorías y adicionales) | Borrar | 12,48 | Familia de celdas (TP-19) |
| `tarifa-aumento` | `select, option, input` | `1.1rem` | 10,56 | 5 `.form-control` (fecha + 4 porcentajes en `input-group`), 1 checkbox, 1 `form-select-sm`, 4 option, 12 `form-control-sm` en celdas | Borrar | 12,48 los `.form-control` y el checkbox; 10,92 el select y los 12 de celda | Familia de controles (TP-19) |
| `tarifa-especial-aumento` | `.tabla-categorias th, td` | `1.25rem` | 12,00 | 12 th + 11 td | Borrar | 12,48 | Familia de celdas |
| `tarifa-especial-aumento` | `select, option, input` | `1.25rem` | 12,00 | 2 `.form-control` (fecha, %), 1 checkbox, 1 `form-select-sm`, 4 option, 4 `form-control-sm` en celdas | Borrar | 12,48 / 10,92 los `-sm` | Familia de controles |
| `tarifa-especial-form` | `.tabla-categorias th, td` | `1.25rem` | 12,00 | 5 th + 5 td | Borrar | 12,48 | Familia de celdas |
| `tarifa-especial-form` | `.tabla-categorias .col-numero input` | `1.25rem` | 12,00 | 3 `form-control-sm` | Borrar | 10,92 | Banda; sostenía el `-sm` al tamaño normal |
| `tarifa-especial-form` | `.input-numero, input.ng-invalid` | `1.25rem` | 12,00 | 3 `.input-numero` (`.form-control`) y cualquier input mientras es inválido, también los `-sm` de la tabla | Borrar sólo el `font-size`; alineación y cifras tabulares quedan | 12,48 los `.input-numero`; un inválido mide lo que su clase | La clase existe por la alineación; el tamaño es compensación |
| `tarifa-especial-form` | `select, option, input` | `1.25rem` | 12,00 | Fecha y nombre, 2 `form-select` con sus options, el checkbox de la tabla, los 3 `-sm` | Borrar | 12,48 / 10,92 los `-sm` | Familia de controles |
| `tarifa-especial-viewer` | `.tabla-categorias th, td` | `1.25rem` | 12,00 | 6 th + 11 td | Borrar | 12,48 | Familia de celdas; lo iguala a `tarifa-viewer`, ya en 12,48 |
| `tarifa-especial-viewer` | `p` | `1.2rem` | 11,52 | Los 3 `<p>` del encabezado (vigencia, nombre, alcance) | Borrar | 12,48 | Familia; en `tarifa-viewer` los mismos `<p>` no tienen regla y miden 12,48 |
| `tarifa-form` | `.tabla-categorias th, td, input` | `1.2rem` | 11,52 | 14 th + 11 td; 10 `form-control-sm` de la tabla (nombre de la categoría + 9 valores) | Borrar | 12,48 las celdas; 10,92 los inputs | Familia (TP-19) |
| `tarifa-form` | `select, option, input` | `1.25rem` | 12,00 | Fecha y nombre, 2 checkbox, 1 `form-control-sm w-auto` fuera de la tabla; `select` y `option` no existen en la plantilla | Borrar | 12,48 / 10,92 el `-sm` | Familia de controles; la parte `select, option` estaba muerta |
| `tarifa-form` | `.input-numero` | `1.2rem` | 11,52 | 5 `.form-control` | Borrar sólo el `font-size` | 12,48 | Igual que en `tarifa-especial-form` |
| `tarifas-general` | `select, option, th, td` | `1.2rem` | 11,52 | 7 th + 7 td de `.tabla-historial`; `select` y `option` no existen en la plantilla | Borrar | 12,48 | Familia |
| `tarifas-personalizada` | `select, option, th, td` | `1.2rem` | 11,52 | 2 `form-select` (cliente y cliente destino) con sus options, 7 th + 7 td | Borrar | 12,48 | Familia |
| `tarifas-especial` | `select, option, th, td, input` | `1.2rem` | 11,52 | 3 `form-select` con sus options, 6 th + 6 td; `input` no existe en la plantilla | Borrar | 12,48 | Familia; la parte `input` estaba muerta |
| `tarifas-historial` | `select, option, th, td` | `1.2rem` | 11,52 | 2 `form-select`, 13 th + 13 td (dos tablas) | Borrar | 12,48 | Familia |
| `tarifas-eventual` | `select, option, th, td` | `1.2rem` | 11,52 | 2 `form-select`, 4 th + 4 td | Borrar | 12,48 | Familia |

**Longitudes del lado tipográfico (aclaración de TP-1): ninguna.** Revisadas y descartadas: el
`padding` horizontal de `0.4rem` de `.col-numero` (no recorta texto si crece: layout); los
`width` en `%` de las columnas del historial, el `padding: 16px` de `.panel-box` y los
`max-width: 400px` en línea de los selects (layout); `.valor-nuevo { min-width: 15ch }`, que ya
viaja con el texto.

**Dudas resueltas:**

- **`.input-numero`** (`tarifa-form` y `tarifa-especial-form`): ¿acento o compensación? Se
  borra sólo el `font-size`; la alineación a la derecha, las cifras tabulares y la familia
  quedan. Motivo: la misma clase tenía dos valores distintos en dos hojas (`1.2rem` y
  `1.25rem`). Eso es sedimento, no un acento decidido.
- **El `1.1rem` de `tarifa-aumento`**, sobre la tabla más ancha del módulo (27 columnas con
  `nowrap`): ¿compensación o densidad elegida para que la tabla entrara a lo ancho? Se borra,
  por TP-19: es una regla de familia. Si la tabla queda impracticable, la salida es una regla
  deliberada en `em` sobre esa tabla, con su motivo escrito, **nunca restaurar el `rem`**. No se
  agrega por las dudas: primero se mira.

**Revisado a mano en demo (escritorio y 1366 px): no hizo falta corregir nada.** El salto del
viewer al editor (valor en 12,48 en la celda y 10,92 en el input `-sm`) y el ancho de
`tarifa-aumento` a 1366 px quedaron aceptados. Si alguna vez molestan, el par de reglas que los
resuelve a la vez, **sin aplicar**: `.tabla-categorias { font-size: 0.9em }` para bajar la tabla,
y adentro `.form-control-sm { font-size: 1em }` para igualar el valor editable al leído. Las dos
soluciones se pelean entre sí —agrandar los inputs ensancha la tabla—, por eso van juntas o no
van.

**Identificados para otros bloques:** `.tab` y `.tab.active` de `tarifas-control` en `1.5rem`
(pestañas de un shell) van a **B6**. El `:host { 1.2rem }` de `modal-recalculo-vigencia` va a
**B7**, con sus reglas internas ya en `em` conservadas (`.btn`, `.table`, `.badge` y
`.form-select` en `1em`, `.grupo-titulo` en `1.25em`, `.progress` con `height: 1.2em`).

#### Operaciones (re-derivada en B5c)

**Alcance:** cuatro reglas en tres hojas, más una regla muerta: `tablero-asignaciones` (la
regla de familia, `.botonera`, `nav.navbar` y el `nav.navbar .dropdown-menu` muerto),
`operaciones-editor` (la regla de familia y `thead th`) y `carga-asignacion`
(`.categoria-badge`, que B4b no tocó porque no era un `1.3rem` idéntico). Casos de borde,
fuera del alcance:

- **Islas, a B7:** los `:host { 1.2rem }` de `modal-detalle-op`, `modal-cierre-lote` y
  `modal-no-disponibilidad` (y el de `modal-recalculo-vigencia`, en Tarifas), y los
  `:host { 1.3rem }` de `operacion-cabecera`, `operacion-detalle-general`, `operacion-totales` y
  `operacion-valor-lado`, con sus reglas internas en `1em`. Las cuatro `operacion-*` son islas
  propias: su `:host` en `rem` pisa el 11,52 de `modal-detalle-op`, donde se embeben, así que su
  contenido mide hoy 12,48 y no 11,52.
- **`op-control`:** `.tab` y `.tab.active` en `1.5rem`, en los `styles:` del `.ts` → B6.
- **`tablero-op`:** `.indicador-marca i { 16px }` es un ícono y queda (TP-14). `.sort-indicator
  { 1rem }` queda como está: se decidió dejarlo en la revisión visual de B2b.
- **`modal-objetos-activos`:** su hoja no tiene ningún `font-size` (sólo un `li:hover` con
  color), **pero su plantilla tiene tres `style="font-size: 1.25rem"` en línea** (el label de
  cada ítem, "Sin Datos" y el span de cada inactivo). Este censo miró sólo la hoja y concluyó
  que no había nada que hacer; los `style=` aparecieron en el censo de B5d, que barrió también
  las plantillas. Van a **B5e**, donde los ubicaba el plan: se quitan, de 12,00 a 12,48 px.

Ninguna fila vive dentro de una isla: `operaciones-editor` y `carga-asignacion` se abren como
modales propios, montados en `body`, sin `:host` y con `windowClass: 'modal-super-xl'`, que no
fija tamaño.

| Hoja | Selector | Valor | px hoy | Padre | Qué alcanza | Decisión | px después | Motivo |
|---|---|---|---|---|---|---|---|---|
| `tablero-asignaciones` | `label, input, textarea, .chofer-item, .chofer-ubicado` | `1.25rem` | 12,00 | Absoluto (`rem`) | El label "📅 Fecha" de la barra; el input de fecha (`form-control-sm`); label, textarea e input del modal de edición del ítem (`ng-template`); los ítems colocados `.chofer-ubicado`. `.chofer-item` no existe en la plantilla | Borrar | Label de la barra 12,48; input de fecha 10,92; modal de edición 12,48; `.chofer-ubicado` 12,48 (sus `.small` y `btn-sm` internos: 10,50 → 10,92) | Familia (TP-19) |
| `tablero-asignaciones` | `.botonera` (sólo el `font-size`) | `1.3rem` | 12,48 | Absoluto | Los 8 botones de la barra | Borrar; `width`, `color` y `opacity` quedan | 12,48 (`.btn` en `1em` sobre el `nav` en la base) | Banda; una sola decisión con `nav.navbar` |
| `tablero-asignaciones` | `nav.navbar` | `1rem` | 9,60 | Contenedor | Lo heredan los 4 badges de estado (`fs-6` = `1em`) y las 2 flechas `btn-sm` | Borrar | Badges 12,48; flechas 10,92 | Contenedor (TP-19) |
| `tablero-asignaciones` | `nav.navbar .dropdown-menu` | `0.95rem` | — | — | Ningún elemento: la plantilla no tiene dropdown | Borrar (TP-17) | — | Regla muerta |
| `operaciones-editor` | `label, input, textarea, select, td` | `1.25rem` | 12,00 | Absoluto | 11 td; 8 `label.form-label.small`; 7 `form-control-sm`, 1 textarea `-sm` y 10 `form-select-sm` con sus options, todos dentro de `td` | Borrar | td 12,48; labels 10,92 (`.small` es `0.875em` del td); controles 10,92 | Familia (TP-19) |
| `operaciones-editor` | `thead th` | `1.35rem` | 12,96 | Absoluto | 10 th | Borrar; `font-weight: 600` y el fondo quedan | 12,48 | Familia de encabezados, en la banda |
| `carga-asignacion` | `.categoria-badge` | `1.2rem` | 11,52 | Absoluto | Los badges de categoría de choferes y proveedores, dentro de un `div` en la base | `0.92em`, conservando los píxeles | 11,48 | Badge = acento (TP-13, punto 2); el vecino estaba compensado |

**La botonera de `tablero-asignaciones` es una sola decisión.** Borrar `nav.navbar` y el
`font-size` de `.botonera` juntos deja los ocho botones en 12,48, igual que antes; el
`width: 15rem` y el `padding` de Bootstrap están en `rem`, así que el corte de "No disponibles"
a 1366 px —que viene de que el flex encoge los cuatro botones dentro de un `col-4`— no cambia.
Borrar sólo `.botonera` los habría bajado a 9,60; borrar sólo el `nav` no los movía. Lo que sí
cambia en la barra: los badges de estado (9,60 → 12,48), el label "Fecha" (12,00 → 12,48) y el
input de fecha (12,00 → 10,92).

**Longitudes del lado tipográfico (aclaración de TP-1):** candidatas, sin aplicar: el
`style="min-height: 40px"` en línea del `h4` con el nombre de cada cliente en
`tablero-asignaciones` (aloja dos líneas de un `h4`, ≈ 36 px; este bloque no cambia su tamaño),
y los `max-width: 4.5rem` de `.input-cantidad-acompaniante` (`operacion-detalle-general`) y
`.input-multiplicador` (`operacion-totales`), que viven en islas y van a B7. Descartadas, por
layout: `.chofer-card` (`width: 180px; padding: 8px 12px`), `.caja-cliente`
(`min-height: 50px`), `nav .form-control-sm` (`width: 160px`), `.fecha` (`max-width: 150px`),
los anchos en `%` y `min-width` en px de `operaciones-editor`, y el `width: 15rem` de
`.botonera`.

**Dudas resueltas:**

- **`.categoria-badge`:** ¿acento o compensación? Acento: pasa a `0.92em` (11,48 px). Es un
  badge, y TP-13 punto 2 los nombra entre las familias que no son texto corrido; con la otra
  lectura la categoría quedaba en 9,36 px (el `.badge` de Bootstrap en `0.75em`) en la pantalla
  donde se asignan vehículos.
- **`thead th { 1.35rem }` de `operaciones-editor`:** ¿encabezado apenas más grande a
  propósito? Se borra, por TP-19: es una regla de familia en la banda, y el `font-weight: 600` y
  el fondo siguen distinguiendo el encabezado.
- **`nav.navbar { 1rem }`:** el valor exacto de `1rem` sugería una barra densa a propósito. Se
  borra, por TP-19: es un contenedor. Los badges de estado suben de 9,60 a 12,48 y es una
  mejora: dicen si el tablero está dado de alta y si hay cambios sin guardar.

**Sigue en pie, fuera del frente:** la duplicación de estilos de tarifa de `operaciones-editor`
(deuda de `CLAUDE.md`). Este bloque aplicó TP-13 y TP-19 a lo que había y no la consolidó.

#### Finanzas modales, Liquidación, Reportes y Ajustes (re-derivada en B5d)

**Alcance:** 12 hojas y 2 plantillas. Los seis modales de Finanzas que no cerró B5a
(`detalle-movimiento`, `historia-comprobante`, `imputar-saldo`, `registrar-ajuste`,
`registrar-movimiento`, `saldo-sin-imputar`) y `gestion-categorias-comprobante`;
`liquidacion-nueva` e `informe-liq-nuevo-detalle` (las dos con `*`), `.panel-header` de
`informe-op-listado` y `ajustes-liq` (hoja y `style=`); `tabla-resumen`; `registro` (hoja y
`style=`). **Primer censo que barrió también las plantillas** (`style=` y `[style]`), no sólo
las hojas. Casos de borde, fuera del alcance:

- **Islas, a B7:** `informe-op-detalle` e `informe-op-editor` (`:host { 1.3rem }`). El editor
  se abre desde `informe-liq-nuevo-detalle`, pero en su propia ventana: el `*` del que lo abre
  no le llega.
- **Pestañas, a B6:** `liq-gral`, `ajustes-control` y `reportes-control` (en los `styles:` del
  `.ts`).
- **Cerrados:** `comprobante-externo-alta` y `proveedor-externo-alta` (B5a); las reglas en `em`
  de `informe-op-listado` (`.icono-orden`) e `informe-op-anulados`.
- **Comentarios, no declaraciones (quedan):** `/* font-size: 1.5rem; */` de `.col-moneda` en
  `liquidacion-nueva`, `//font-size: 1.1rem !important;` en `tabla-resumen` y un `<input>` con
  `style="font-size: 1.15rem"` dentro de un comentario HTML de `registro`.
- **`style=` de otros bloques:** el de `tabla-generica` (B5e) y los `btn-close` en `0.65rem` de
  `operacion-detalle-general` (isla e ícono: B7, TP-14).

**Los modales heredan la base, no el `<h1>`.** Ningún `open` del repo pasa `container`, así que
ng-bootstrap monta la ventana en `body`, fuera del `<h1>` sin cerrar de `index.html`, que
envuelve sólo a `<app-root>`. Entre `body` y el modal nada fija tamaño (`myCustomModalClass` no
tiene CSS en el repo). **Un modal abierto desde otro es otra ventana hija de `body`** y no hereda
nada del que lo abrió: el `*` de `liquidacion-nueva` y de `informe-liq-nuevo-detalle` no
alcanzaba a `ajustes-liq`.

`0.85rem` = 8,16 px · `1.05rem` = 10,08 · `1.1rem` = 10,56 · `1.2rem` = 11,52 · `1.25rem` =
12,00 · `1.4rem` = 13,44 · `1.5rem` = 14,40.

| Hoja o plantilla | Selector o elemento | Valor | px hoy | Qué alcanza | Decisión | px después | Motivo |
|---|---|---|---|---|---|---|---|
| `detalle-movimiento`, `imputar-saldo`, `registrar-ajuste`, `saldo-sin-imputar` | `.dato-label` | `0.85rem` | 8,16 | Rótulos de datos (`div`) y, en `registrar-ajuste` y `saldo-sin-imputar`, de campos (`label`) | `0.85em` | 10,61 | Clase con intención fuera de la banda; el dato que rotula heredaba la base: conserva el número |
| `detalle-movimiento`, `historia-comprobante` | `th, td` | `1.2rem` | 11,52 | Las celdas de sus tablas | Borrar | 12,48 | Familia (TP-19) |
| `imputar-saldo` | `th, td, input` | `1.2rem` | 11,52 | Celdas, checkbox y el `form-control-sm` "A imputar" de cada fila | Borrar | Celdas 12,48; `-sm` 10,92; `.small` en td 10,08 → 10,92 | Familia |
| `registrar-ajuste` | `th, td, input, select, textarea` | `1.2rem` | 11,52 | Motivo, fecha, observaciones; celdas, checkbox y `-sm` de la tabla | Borrar | 12,48; `-sm` 10,92 | Familia |
| `registrar-movimiento` | `th, td, input, select, option, textarea` | `1.2rem` | 11,52 | Entidad, fecha, observaciones; Medios (`form-select-sm`, `form-control-sm`, `btn-sm` en td) y Comprobantes | Borrar | 12,48; `-sm` 10,92; `btn-sm` y `.small` en td 10,08 → 10,92 | Familia |
| `saldo-sin-imputar` | `input, select, textarea` | `1.2rem` | 11,52 | Todos los controles (ninguno `-sm`) | Borrar | 12,48 | Familia |
| `gestion-categorias-comprobante` | `th, td, input` | `1.4rem` | 13,44 | Input de alta, celdas, inputs de nombre, `btn-sm` ↑↓ en td (11,76), switch | Borrar | 12,48; `btn-sm` 10,92 | Familia; 1.4 está en la banda. **Misma decisión para `gestion-categorias-documentacion` en B5e** |
| `liquidacion-nueva`, `informe-liq-nuevo-detalle` | `*` | `1.25rem` | 12,00 | Cada elemento del template (detalle abajo) | Borrar | Ver detalle | TP-19, el caso extremo |
| `liquidacion-nueva`, `informe-liq-nuevo-detalle` | `.totales span, .totales b` | `1.5rem` | 14,40 | Los cuatro span de totales, sus `<b>` anidados y, en el detalle, el badge "sin guardar" anidado | `.totales > span { 1.15em }` | 14,35; el `<b>` hereda; el badge 10,76 | Total = acento; vecino compensado (12,00): conserva los px |
| `informe-op-listado` | `.panel-header` | `1.05rem` | 10,08 | "FILTRAR" | `0.81em` | 10,11 | Etiqueta con intención fuera de la banda; el select vecino estuvo en `1.3rem` hasta B4a: conserva los px |
| `ajustes-liq` (hoja) | `.aplicar` (sólo el `font-size`) | `1.25rem` | 12,00 | "Guardar Valores" | Borrar; color y fondo quedan | 12,48 | Banda, botón |
| `ajustes-liq` (`style=`) | `span.input-group-text` "$" | `1.25rem` | 12,00 | El "$" del valor | Quitar el `style=` | 12,48 | Banda; queda igual al input vecino |
| `tabla-resumen` | `.tabla-resumen th` | `1.2rem !important` | 11,52 | Todos los th de las dos tablas | Borrar la declaración; `font-weight: 600` queda | 12,48 | Familia; TP-14 |
| `tabla-resumen` | `.tabla-resumen td` | `1.1rem !important` | 10,56 | Todos los td de las dos tablas | Borrar el `font-size`; `font-weight: 400 !important` queda | 12,48 | Familia (TP-19) |
| `registro` (hoja) | `th, td, input` | `1.4rem` | 13,44 | Las dos tablas, con los `.btn` y el `ngb-datepicker` que heredan del td; los inputs de Id y de búsqueda | Borrar | 12,48 | Familia |
| `registro` (`style=`) | Inputs Desde, Hasta y Cant | `1.2rem` | 11,52 | Los tres | Quitar sólo el `font-size`; `width` queda | 12,48 | Banda |

**El `*` en detalle.** Encapsulado es `*[_ngcontent-…]`, especificidad (0,1,0): gana por orden a
toda regla de Bootstrap o global de esa especificidad o menos (`.btn`, `.form-control`, `-sm`,
`.badge`, `.small`, `h4`, `h6`, el `:where(…)` de B1) y fija el tamaño en cada elemento por
separado, así que ningún `em` interno tenía efecto: todo medía 12,00 parejo, salvo `.totales`,
más específica. No alcanzaba al host (12,48, de `.modal-content`), al interior de `app-spinner`
(su `p` está en `1.7rem`) ni a `ajustes-liq`. Al borrarlo: título `h4` 12,00 → 14,98; badge del
título 11,23; badge de estado del detalle 9,36; `h6`, labels, controles, alertas, celdas y botones
del pie 12,48; `btn-sm` (tramo, "Editar", "Ver PDF"), `<small>` de las alertas y los
checkboxes `.small` de columnas 10,92.

**El `!important` de `tabla-resumen` no hacía trabajo.** Era el único `!important` tipográfico
vivo en una hoja de componente: dos declaraciones en la misma hoja. Los dos `0.9em !important`
de `home.component.css` están dentro de un comentario. No le ganaba a nada: ninguna otra regla
fija tamaño en esas celdas (`getStylesCeldas` sólo pone fondo, no hay `.fs-*` ni regla global
sobre celdas). Tampoco perdía contra nada. Se fue con sus declaraciones.

**Longitudes del lado tipográfico (aclaración de TP-1):**

- **El `height: 30px` de las celdas de `tabla-resumen` queda en px.** En una tabla, el `height`
  de un td es un mínimo: la celda crece y nunca recorta. Una línea a 12,48 (×1,5) más el
  padding de `table-sm` y el borde suma ≈ 24,5 px, y a 10,56 sumaba ≈ 21,6: los 30 px gobiernan
  antes y después, así que las filas no cambian de alto. Marca el ritmo de las filas, no
  contiene la línea.
- **Candidatas que entran y quedan:** los `width: 100px` y `50px` de los inputs de `registro`
  (la fecha ≈ 63 de 83,6 px útiles; el límite por defecto, "100", ≈ 21 de 33,6) y los
  `max-width` de `.meses` (11rem) y `.anio` (8rem) de `liquidacion-nueva`.
- **Descartadas, por layout:** los anchos de columna en `rem` y `%`, el `.campo` de
  `registrar-movimiento`, el `max-width: 32rem` del select de entidad, los `max-height: 45vh`,
  el padding de `.col-moneda`, el `max-width: 250px` de `.panel-superior` y el `2rem` de
  `.custom-day` (TP-12).

**Dudas resueltas:**

- **`.dato-label`:** lectura A, `0.85em` en las cuatro hojas. Es una sola clase con un solo
  número, y 8,16 px quedaba por debajo de `.small`. La lectura B (conservar los px donde el
  vecino es un control compensado: `0.65em`) se descartó.
- **`.totales`:** `1.15em` sobre `.totales > span`, con el `<b>` heredando. El selector de grupo
  no se podía pasar a `em` tal cual: el `<b>` y el badge "sin guardar" están dentro del span y
  los `em` se habrían compuesto (16,50 px). En las dos plantillas, los cuatro span de totales son
  hijos directos de `div.totales`. El badge "sin guardar" cae a su `0.75em` natural (10,76): medía
  14,40 porque el `*` lo barría, no por una decisión.
- **`.panel-header`:** lectura A, `0.81em`.
- **`.tabla-resumen td`:** se borra, por TP-19. Si la tabla queda impracticable a 1366, la salida
  es una regla deliberada en `em` sobre la tabla, con su motivo escrito; no se agrega por las
  dudas.

**Barrido hacia atrás de Tarifas y Operaciones.** El censo de B5c no vio los `style=` de
`modal-objetos-activos` porque miró sólo hojas, y el de B5b pudo tener el mismo punto ciego. En
B5d se barrieron las plantillas de `src/app/raiz/tarifas` y `src/app/raiz/operaciones`, buscando
`font-size` en `style=` y en `[style]` / `[ngStyle]`:

- **Tarifas: nada.** El único binding de estilo es `[style.width.%]` de la barra de progreso de
  `modal-recalculo-vigencia`.
- **Operaciones:** sólo los tres `style=` de `modal-objetos-activos` (a B5e) y los dos `btn-close`
  en `0.65rem` de `operacion-detalle-general` (isla e ícono: B7, TP-14). Los `[ngStyle]` de
  `carga-asignacion` y `tablero-asignaciones` (`getEstiloCategoria`) ponen fondo y color, y el
  de `tablero-op` (`getColWidthStyle`) ancho.

### 5. El bloque global — PENDIENTE DE TRANSCRIBIR

Se perdió el texto de la sección, pero **no el código**: el bloque global vive aplicado en
`src/styles.scss`, intacto. Transcribirlo acá tal como quedó, con sus comentarios.

---

## 6. Plan de bloques

Cada bloque deja el build y los tests en verde y se mira aislado.

| # | Bloque | Qué deja | Propiedad | Estado |
|---|---|---|---|---|
| **B1** | Global | `src/styles.scss`: comentario de TP-1, `:root` de TP-2, reglas de TP-3 con su alcance (TP-8), variantes (TP-9), encabezados (TP-10), `.fs-*` (TP-11) y las clases de TP-12 | **Cambia** | Aplicado |
| **B1b** | Global, barrido completo | Las trece familias que faltaban (TP-18), más tooltips y popovers montados en `body` | **Cambia** | Aplicado |
| **B2** | Resumen de Finanzas | `finanzas-resumen.component.scss`: `.tarjeta-label` 0.85em, `.tarjeta-valor` 1.35em, `.tarjeta-detalle` 0.8em, `.eje` 0.8em | **Cambia** | Aplicado |
| **B2b** | tablero-op | Adelantado desde B5c. Borra la regla de familia `1.5rem`, `.col-moneda`, `.pie-seleccion` y el `font-size` de `.boton-alta`. Origen de TP-19 | **Cambia** | Aplicado |
| **B3** | Las otras pantallas de Finanzas con tarjetas | Antigüedad, Cuenta, Cuentas y Movimientos, mismo patrón que B2, más `.barra-tramos` a `1.6em` | **Cambia** | Aplicado |
| **B4a** | `1.3rem` idénticos — listados y tablas | 21 hojas, sólo `1.3rem`, más las reglas muertas de TP-17 | **Idéntica** | Aplicado |
| **B4b** | `1.3rem` idénticos — formularios | La línea `input, tr, td, th, select, .form-check-label` de las cuatro altas de entidad; `proveedor-externo-alta`; `modal-vehiculo` (`input, select` y `#botonCollapse`); `input` de los dos `modal-contacto`; `carga-asignacion` (`input, select, option, label` y `.botonera`); `ajustes-liq` (`input, td, th`); `baja-objeto`; `perfiles-facturacion` (`input, select`) | **Idéntica** | Aplicado |
| **B5a** | Altas y retiro del mixin | `label` `1.15rem`/`1.1rem`, `button`/`.azul` y `.form-check-label` de las altas y modales de contacto; `perfiles-facturacion`; `comprobante-externo-alta`; `@use` + `@include` de `ImpuestosFacturaComponent` y `VincularFacturaLiqComponent`; **se borra `_formulario.scss`**. **Las tres altas no coinciden hoy en el tamaño de los interruptores de tarifa** (`.form-check-label`): `cliente-alta` los tiene en `1.2rem` por una regla propia posterior, y `choferes-alta` y `proveedores-alta` en `1.3rem` (regla aislada en B4b). B5a tiene que unificarlos, y es una decisión de diseño, no una conversión de unidad. **Decidido al aplicar:** los `label` de los formularios (las cuatro altas de entidad, `proveedor-externo-alta`, `comprobante-externo-alta` y los dos modales de contacto), sus `.form-check-label` y los `button` se borran y heredan la base (12,48 px; los `label`, de 11,04 y 10,56). Los interruptores quedan unificados así en 12,48 px: cambia `cliente-alta`, que estaba en 11,52. Si hace falta jerarquía entre label y campo, va en una sola regla global en `em`, no por hoja. `.azul` existe por el color: su `font-size: 1.25rem` era compensación y se borra. `.cuadre` (en `impuestos-factura` y `comprobante-externo-alta`) existe por el borde y el fondo: su `1.2rem` se borra. En `comprobante-externo-alta`, los controles `-sm` de la tabla de impuestos bajan de 12,48 a 10,92 px; `.seccion` (título sobre `h2`) pasa a `1.08em` y `.ayuda` a `0.8em`, conservando los píxeles (TP-13: vecino compensado). `perfiles-facturacion` y `vincular-factura-liq` quedan con la hoja vacía | **Cambia** | Aplicado |
| **B5b** | Tarifas | Las 10 hojas del censo de §4.4 "Tarifas": todas las declaraciones se borran, ninguna pasa a `em`. `.input-numero` conserva alineación y cifras tabulares. `tarifas-eventual` queda con la hoja vacía | **Cambia** | Aplicado |
| **B5c** | Operaciones | Sin `tablero-op`, que salió en B2b. El censo de §4.4 "Operaciones": la regla de familia, `.botonera` y `nav.navbar` de `tablero-asignaciones` (una sola decisión: los botones quedan en 12,48 y los badges de estado suben de 9,60 a 12,48), más el `.dropdown-menu` muerto; la regla de familia y `thead th` de `operaciones-editor`; `.categoria-badge` de `carga-asignacion` a `0.92em` | **Cambia** | Aplicado |
| **B5d** | Finanzas modales, Liquidación, Reportes, Ajustes | Los seis modales de Finanzas; `gestion-categorias-comprobante`; `liquidacion-nueva` e `informe-liq-nuevo-detalle`; `.panel-header`; `tabla-resumen`; `registro`; `ajustes-liq`. El censo de §4.4 "Finanzas modales, Liquidación, Reportes y Ajustes", el primero que barrió también los `style=` de las plantillas: se borran las reglas de familia de los modales de Finanzas, `gestion-categorias-comprobante`, `registro` y `tabla-resumen` (con sus dos `!important`), los dos `*` de Liquidación, `.aplicar` y los `style=` de `ajustes-liq` y `registro`; `.dato-label` pasa a `0.85em`, `.totales > span` a `1.15em` y `.panel-header` a `0.81em` | **Cambia** | Aplicado |
| **B5e** | Legajos y compartidos | `cargar-documentos`, `consulta-legajos`, `gestion-categorias-documentacion` (su `th, td, input { 1.4rem }` se borra: decidido en B5d junto con la misma línea de `gestion-categorias-comprobante`), `tablero-legajos`, `proveedores-listado`, `tablero-actividad`; `TablaGenericaComponent`, `visibilidad-listados`, `tablero-fechas`, `modal-objetos-activos` (su hoja no tiene `font-size`, pero su plantilla tiene tres `style=` en línea en `1.25rem`: se quitan; ver §4.4 "Operaciones"); los `styles:` de `btn-agregar`, `btn-editar` y `btn-leer` | **Cambia** | Pendiente |
| **B6** | Pestañas de los 12 shells y spinner | 14,4 → 14,35 px | **Casi idéntica** | Pendiente |
| **B7** | Islas `:host` | Las 11 declaraciones de `:host` (TP-15). **Restricción de orden (encontrada en B5c):** las cuatro `operacion-*` tienen `:host { 1.3rem }` propio, que hoy pisa el `1.2rem` de `modal-detalle-op`, donde se embeben; si se borran los cuatro `:host` hijos con el del modal todavía en pie, los hijos bajan a 11,52 de forma transitoria. El `:host` de `modal-detalle-op` se borra primero o todo va junto, nunca los hijos solos. **Pregunta abierta para este bloque:** los valores de una operación se editan a 12,48 en `modal-detalle-op`, por su regla interna de isla `.form-control-sm { 1em }`, y a 10,92 en `operaciones-editor` y en los editores de Tarifas. TP-15 conserva las reglas internas de las islas, así que la divergencia sobrevive a B7 salvo que se decida acá | **Cambia** en los cuatro modales de `1.2rem`; idéntica en el resto | Pendiente |
| **B8** | Documentación | Reescribir las dos entradas de `CLAUDE.md`, corregir la skill `lazy-loading-y-fechas`, una sola entrada de `CHANGELOG` | — | Pendiente |

**Dónde puede cerrarse el frente.** Con B1 y B2 el pedido que lo originó está cumplido, y los
estados intermedios nunca son peores que el punto de partida: una hoja que sigue compensando en
`1.2rem` estaba en 11,52 px contra una base de 9,6, y queda en 11,52 contra 12,48 — más cerca,
no más lejos. De B3 en adelante es limpieza con retorno decreciente, y el frente puede cerrarse
en cualquier bloque sin dejar nada a medio hacer.

---

## 7. Verificación

**Es CSS: no hay spec que lo pruebe y no corresponde inventarle uno.** El target `test` ni
siquiera carga Bootstrap (su `styles` es sólo `src/styles.scss`), así que ningún test ve la
cascada real. **La red es la revisión visual**, y por eso la migración va por tandas chicas y
mirables.

**En cada bloque:** el hook de `.claude/settings.json` (forma de `esRol`, `tsc`,
`npm run test:ci` y `npm run build:demo`). Además, **comparar el bundle contra el número
registrado del bloque anterior** — no contra un árbol reconstruido: un cambio de tipografía no
debería mover el bundle más que unos bytes.

> **Nota (2026-12-14).** Reconstruir un árbol viejo de git para comparar builds fue lo que
> causó el borrado accidental del repo. Los números de cada bloque quedan anotados en su
> mensaje de commit y la comparación se hace contra eso.

**Ancho mínimo soportado: 1366 px**, el monitor más chico en uso real. "Escritorio" significa
≥ 1400 px, porque 1366 cae entre los breakpoints de 1200 y 1400. Todo bloque marcado "Cambia" se
mira en escritorio y a 1366; los que no cambian nada, sólo en escritorio.

**1024 px queda como no soportado**, con este inventario:

- las tablas de Cuentas, Cuenta de una entidad, Antigüedad y Movimientos exceden su contenedor
  y aparece scroll horizontal — son tablas de nueve y diez columnas de importes que ya no
  entraban a ese ancho, y el frente las empujó al límite al agrandar los botones de acción (B1)
  y los valores de las tarjetas (B3);
- en `tablero-op`, los filtros se superponen con el calendario;
- **un bug de fondo, previo y barato:** cuando el contenedor scrollea en horizontal, el fondo se
  pinta sólo sobre el ancho visible, así que al correrse a la derecha se termina y la pantalla
  parece rota en vez de scrolleada. Se arregla con `min-width: 100%` o `width: fit-content` en
  el elemento que lleva el fondo, y mejora toda pantalla que scrollee, incluido `tablero-op` a
  1366.

Hacer responsivas esas tablas es frente propio, igual que el bug del fondo y el ancho fijo de
`.botonera` en `tablero-asignaciones`.

### 7.1 La propiedad que hace barata la limpieza

**Borrar un `1.3rem` sobrante cuando la base ya es `1.3rem` no cambia un pixel.** Las tandas de
limpieza que tienen esa propiedad se verifican comprobando que **nada** cambió, que es mucho más
fácil de juzgar que "¿creció bien?": se compara contra una captura tomada antes de la tanda, y
cualquier diferencia es un error.

- **Idénticas:** B4a, B4b; en B7, las siete islas de `1.3rem`. **B6 es casi idéntica**
  (14,4 → 14,35 px).
- **Cambian:** B1, B1b, B2, B2b, B3, B5a a B5e, y en B7 los cuatro modales de `1.2rem`.

**La propiedad tiene tres condiciones, y si una falla la tanda deja de ser idéntica:**

1. La base es `1.3rem` (por eso TP-16).
2. B1 ya está aplicado: lo que queda debajo de la regla borrada es la regla global en `1em`, no
   la de Bootstrap en `1rem`.
3. Lo que queda debajo da la base: el elemento no es `-sm`, su padre no tiene tamaño propio (una
   `.small`, un encabezado, un `*`, una isla) y ninguna otra regla de la misma hoja, más
   general, estaba siendo pisada.

**Si una tanda idéntica muestra una diferencia, la tanda se detiene, la línea que la produjo
pasa a B5 y se sigue.** No se "arregla" la diferencia con otro número.

**Una diferencia predicha no es una diferencia encontrada.** La regla de parada es para la
diferencia que aparece **al mirar**: ahí la línea se va entera a B5 sin tocar, porque el riesgo
es tapar una sorpresa con otro número. Cuando en cambio el análisis **predice** que una parte del
selector no cumple la condición 3, antes de aplicar, corresponde **partir el selector**: la parte
que sí es compensación se borra, y la que no queda aislada en su propia regla y se difiere al
bloque que la trate. En pantalla no cambia un pixel, que es la propiedad que la tanda preserva, y
la regla aislada enuncia la decisión pendiente en vez de esconderla dentro de un selector de
grupo. Caso de origen: `.form-check-label` en `choferes-alta` y `proveedores-alta` (B4b), que
pierde contra `label { 1.15rem }` si se la saca del grupo, y quedó como regla propia camino a
B5a.

### 7.2 Qué mirar en cada bloque

**Criterio general, que vale para todos:** cuando la línea borrada vive en un componente
compartido, la lista enumera a los **consumidores**, no al módulo donde está el archivo. Aplica
a `TablaListadoComponent` (diez consumidores: las tres pestañas de Facturación,
`borradores-liq`, y de Finanzas `finanzas-cuentas`, `cuenta-entidad`, `finanzas-movimientos`,
`finanzas-proveedores-externos`, `finanzas-comprobantes-externos` y Antigüedad), a
`TablaGenericaComponent` y a los botones compartidos, en B5e.

**B1** — alta de cliente; Facturación → Emitidos; listado de Choferes; detalle de una operación
(isla) y Registrar movimiento de Finanzas (modal sin isla, con controles `-sm`); `tablero-op` y
tablero de asignaciones; el sidebar y `/login` o `/limbo`; Resumen de Finanzas; un diálogo de
SweetAlert2. Lo que comprueba: que el sidebar, el login y SweetAlert2 **no cambien** (TP-8); que
un `btn-sm` siga siendo más chico que un `.btn` (TP-9); que los modales hereden la base.

**B2** — Resumen de Finanzas. **B3** — Antigüedad (con la barra de tramos), Cuentas, Cuenta de
una entidad (con el `.saldo-texto` del Mayor) y Movimientos.

**B4a** — Ajustes (Papelera, Registro de actividad, modal de un usuario); Liquidación
(Borradores, InformeOp listado y anulados); Facturación (las tres pestañas); Reportes por
entidad; Vendedores (listado, historial, detalle de una liquidación); los listados de Choferes,
Clientes y Proveedores con el modal de vehículos; el visor de tarifas en General, Personalizada
e Historial; los botones del tablero de Legajos; el tablero de asignaciones (**también a
1366 px**, por el `@media` que se borra); y de Finanzas: Cuentas, Cuenta de una entidad,
Antigüedad, Movimientos, Proveedores externos y Comprobantes externos.

**B4b** — las cuatro altas de entidad, alta de proveedor externo, modal de vehículo, modal de
contacto (clientes y proveedores), carga de asignación, ajustes de una liquidación, baja de un
objeto, perfiles de facturación dentro de una alta.

---

## 8. Fuera de alcance

- **Las pantallas fuera de `#content`** (login, `/carga`, `/limbo`, `pagenotfound`) y el
  sidebar: heredan del `<h1>` sin cerrar de `index.html` y no leen `body`. Cerrar ese `<h1>`
  —deuda ya registrada— se vuelve más atractivo después de este frente, porque entonces pasarían
  a heredar una base sana en vez de 24 px. Frente propio.
- Los cuatro selects de dirección: no son tipografía, son una extracción de componente con
  comportamiento real.
- Colores, espaciados y cualquier otro eje visual.
- La tabla del Mayor sin encabezado fijo.
- El truncado y el `title` de las columnas de `tablero-op` (Categoría, Cliente, Chofer,
  Proveedor, Hoja de Ruta): frente propio. B2b bajó la tabla de 14,4 a 12,48 px y con eso casi
  todas las categorías entran en una línea; queda como mejora, no como urgencia.
- Todo lo del inventario de 1024 px de §7, el ancho fijo de `.botonera` y el bug del fondo.

---

## 9. Bloque de documentación (B8)

- Reescribir, no actualizar, las dos entradas de deuda de `CLAUDE.md` ("Tamaños de letra
  copiados por componente" y "La pantalla de Resumen de Finanzas tiene la fuente muy chica"): el
  número era 42 y no 40, las tarjetas de Resumen ya tenían su propia regla, y el camino que las
  dos entradas proponen —incluir el mixin— es el que este frente descarta.
- Corregir la skill `lazy-loading-y-fechas`: su afirmación de que todo texto sin tamaño propio
  hereda 24 px del `<h1>` sin cerrar ya no vale dentro de las pantallas, porque `#content` corta
  esa herencia desde `home.component.css`. Sigue valiendo para el sidebar y para las pantallas
  fuera de `HomeComponent`, y sólo desde 1200 px de ancho.
- Corregir el comentario de la regla `:where(body) > .tooltip` de `src/styles.scss`: afirma que
  el JS de Bootstrap monta los tooltips como hijos directos de `body`, y el default de
  Bootstrap 5 es `container: false`, que los inserta al lado del elemento que los dispara. La
  regla es código muerto —la app no usa un solo tooltip de Bootstrap, son atributos `title`—,
  pero el comentario no debe quedar como afirmación cierta.
- Registrar la deuda de `"ap-log": "file:"` en `package.json` y el inventario de 1024 px.
- Una sola entrada de `CHANGELOG` para todo el frente, siguiendo el precedente del frente cierre
  en lote.
