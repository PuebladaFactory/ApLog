# Diseño — UX de escritorio: números, anchos y respuesta

> **Estado: frente terminado el 2026-12-16.** UX1 a UX6 aplicados, commiteados y pusheados en
> la rama `refactor` (de `d6474078` a `a6d646ea`). Este documento es el registro del frente:
> qué se decidió, por qué y qué se descartó. El relevamiento del que sale todo es
> `docs/auditorias/ux-numeros-anchos-y-respuesta.md` (commit `40db8519`). El estado vigente vive
> en el código, con sus comentarios: el bloque global de `src/styles.scss`, `tablero-op` y
> `btn-agregar`. Los números de bytes son los del momento de cada bloque.

---

## 1. De dónde sale el frente

Fecha: 2026-12-16 · Rama: `refactor` · Punto de partida: `ca5057c1` (Frente base tipográfica —
B8: documentación y cierre).

B8 del frente base tipográfica dejó en `CLAUDE.md` seis deudas encontradas mirando pantallas.
Ninguna era tipográfica en el sentido de ese frente: ninguna pedía cambiar un tamaño de letra.
Son éstas:

1. las cifras tabulares ("Importes sin cifras tabulares");
2. el fondo que no acompaña al scroll horizontal;
3. las columnas de texto de `tablero-op`;
4. la `.botonera` de ancho fijo de `tablero-asignaciones`;
5. la carga de Poppins por `@import` ("Poppins se carga desde la hoja de un componente, por la
   red, y no llega al login");
6. la respuesta de la bandera ("Marcar 'lista para cerrar' no da respuesta inmediata"), que
   resolvió UX-5.

Las tres del medio son partes de la misma entrada de `CLAUDE.md`, "Layout de escritorio: anchos y
scroll". **"La tabla del Mayor no tiene encabezado fijo" no es una de las seis:** es una entrada
de deuda distinta y anterior. Ni ella ni "`liq-gral` redefine `.invisible`" son de este frente
(§8).

La auditoría respondió cinco preguntas: dónde se muestran importes y qué tiene `tabular-nums`,
qué elemento scrollea en horizontal en cada pantalla, cómo entra Poppins y qué la consume, qué
columnas de ancho fijo tienen texto que puede no entrar, y qué gestos escriben sin dar respuesta.
Las seis decisiones de abajo salen de esas respuestas.

---

## 2. Las decisiones

### UX-1 — La app no declara familia tipográfica, a propósito (UX1, `d6474078`)

**Qué se decidió.** La app deja de declarar familia y queda gobernada por
`--bs-body-font-family` de Bootstrap, que es el stack del sistema (`system-ui`, Segoe UI en
Windows). Se fueron el `@import` de Google Fonts y la familia de `#content` en
`home.component.css`, y la familia de las reglas `body` de `login.component.css` y
`forgot-password.component.scss`, que de todos modos no tenían efecto (ver §5). La decisión
quedó escrita en `src/styles.scss`, al lado de la perilla del tamaño.

**No hay perilla de familia.** Una declaración `font-family: var(--bs-body-font-family)` tendría
el mismo valor que Bootstrap y se desfasaría en el próximo upgrade. `#content` hereda la familia
del `body`: la regla `#content` de `home.component.css` repone las cinco propiedades que rompe
el `<h1>` sin cerrar de `index.html`, y la familia no es una de ellas.

**Por qué.** Poppins alcanzaba mucho menos de lo que suponía la deuda:
- no llegaba al sidebar, ni a los modales de ng-bootstrap, ni a SweetAlert2, ni al login;
- tampoco a las celdas de número, que declaraban Inter, una fuente que tampoco se carga (§5);
- lo único que pintaba era el texto de `#content` que no fuera celda de número.

O sea que la app ya convivía con dos familias en pantalla.

**Qué se descartó: cargar Poppins como corresponde** (archivos locales con `@font-face`, o un
`<link>` en `index.html`). No habría arreglado una carga: habría extendido Poppins a lugares
donde nunca estuvo, con una revisión visual de toda la app. Además habría dejado inerte a UX-2,
porque Poppins tiene dígitos proporcionales y `tabular-nums` no empareja nada con ella.

**Lo que se ganó:**
- se fue la dependencia de red a `fonts.googleapis.com`, que fallaba sin aviso;
- las cifras tabulares pasaron a ser posibles, porque la fuente del sistema en Windows tiene
  dígitos tabulares. Medido después del frente: con `tabular-nums`, iguala el ancho de los dígitos
  en los cinco pesos que usa la app (§6).

**Deliberadamente sin tocar:**
- las 24 declaraciones de `"Inter"`, que van con el mismo tipo de trabajo en UX-3;
- el `'Poppins'` del bloque comentado `/* p { ... */` de `home.component.css`, que es el único
  resto del token en `src`;
- el resto de las reglas `body` del login y de `forgot-password`, igual de inertes, que quedan
  para otro frente.

### UX-2 — Cifras tabulares en toda la app, en una declaración heredada (UX2, `d3de0b5f`)

**Qué se decidió.** `font-variant-numeric: tabular-nums` se declara una sola vez, en `body`, y se
hereda. Así alcanza a `#content`, al sidebar, a las pantallas de login y a los modales de
ng-bootstrap y SweetAlert2, que montan en `body`.

**Alcance: todo dígito, no sólo importes.** También las fechas, los números de operación y las
hojas de ruta. Es una app de gestión, y se prefiere la lectura pareja de columnas al ajuste
óptico del texto corrido.

**La segunda regla, la de los controles de formulario.** `src/styles.scss` calca el selector del
reboot de Bootstrap (`button, input, optgroup, select, textarea`) con
`font-variant-numeric: inherit`. Hace falta porque los controles no heredan solos:
- las hojas del navegador les aplican la abreviada `font`, que resetea `font-variant-numeric` a
  `normal`;
- el reboot de Bootstrap repone familia, tamaño y alto de línea, pero no esa propiedad.

Sin esta regla, los importes de una tabla quedarían tabulares y los del formulario que los edita,
proporcionales.

**La dependencia con UX-1.** Bajo Poppins la propiedad era inerte: esa familia no tiene dígitos
tabulares y el navegador seguía con los proporcionales. UX-1 es lo que habilita a UX-2, y por eso
van en ese orden.

El commit de UX2 suponía que las 45 declaraciones que ya existían, repartidas en 33 hojas,
"probablemente no estaban haciendo nada". La medición de §6 muestra que eso vale sólo para una
parte:
- **Funcionaban** las que caían a la fuente del sistema en un peso intermedio: las `.col-numero`
  con `font-weight: 500` que además declaraban el stack de Inter (`tabla-listado`, Tarifas y
  Vendedores). Ahí la fuente del sistema tiene dígitos proporcionales, y la propiedad los igualaba.
- **No hacían nada** las que caían bajo Poppins, que es el texto de `#content`. Esto es
  inferencia, no medición: que Poppins no tenga dígitos tabulares viene afirmado del frente de
  base tipográfica, y hoy ya no se puede comprobar, porque la app no carga esa familia. Tampoco
  hacían nada las que caían a la fuente del sistema en peso 400, porque ahí la fuente ya es
  tabular por defecto.

Para UX-3 no cambia nada: después de UX-2 las 45 eran redundantes igual, porque `body` ya da el
mismo valor.

**El riesgo que se miró.** Con cifras tabulares el `1` deja de ser angosto y mide lo que el
dígito más ancho: los números quedan en promedio **más anchos**. La revisión manual a 1366 px no
encontró nada que empezara a partirse: ni en el aumento de la tarifa General (la tabla más ancha,
hasta 20 columnas), ni en las cuatro tablas de Finanzas, ni en `tablero-op`.

**Deliberadamente sin tocar:** las 45 declaraciones existentes, que pasaron a ser redundantes
(UX-3), y el `white-space` de las celdas de importe (UX-6).

### UX-3 — Retiro de las 69 declaraciones redundantes (UX3, `5b86b128`)

**Qué se decidió.** Se retiraron 69 declaraciones de 33 hojas:
- 45 de `font-variant-numeric: tabular-nums`, redundantes desde UX-2;
- 24 de `font-family: "Inter", system-ui, sans-serif`, que nunca hicieron nada: Inter no se
  carga en ninguna parte del proyecto, y ese stack cae a `system-ui`, el primer elemento del de
  Bootstrap.

De cada regla salieron sólo esas dos propiedades. Además:
- 9 reglas se borraron enteras porque quedaban vacías;
- `historia-comprobante.component.scss` se borró con su `styleUrl`, porque quedaba vacía;
- se corrigió el JSDoc de `tipo` en `interfaces/tabla-listado.ts`. Atribuía a `col-numero` la
  alineación a la derecha, que la pone `alineacion(col)` por el default `'end'` de `align`, y las
  cifras tabulares, que ahora llegan heredadas de `body`.

**Hecho en dos tiempos.** Primero un censo de solo lectura (UX3-CENSO) y después la aplicación.
El censo tenía que confirmar o romper la hipótesis de que el retiro era un no-op visual, y la
confirmó. Los 26 `!important` (13 por propiedad, en `.col-numero` de Tarifas y Vendedores) eran
decorativos: en toda la app no queda ningún `font-family` ni ninguna variante que caiga sobre un
`td`, un `th` o un `span`, así que no le ganaban a nada.

El único caso que no es un no-op es una máquina **con** Inter instalada. Ahí esas celdas se
pintaban en Inter y se veían distintas del texto que las rodea, y el retiro las unifica: es el
objetivo. En la máquina de desarrollo Inter no está instalada (verificado en `C:\Windows\Fonts`
y en las fuentes del usuario).

**La verificación por bytes.** El censo predijo cuánto tenían que encoger los archivos generados:
3041 bytes en los chunks JS, y `styles.css` sin cambios, porque los estilos de componente se
emiten en el chunk de su componente. El build encogió **3037**.

Los 4 bytes de diferencia quedaron explicados al byte por un comportamiento del compilador que
conviene conocer. **Cuando la hoja de un componente queda vacía, Angular deja de emitir su arreglo
`styles` y emite `encapsulation: 2` (None) en su lugar.** En `historia-comprobante`:
- se fueron los 78 bytes del arreglo;
- entraron los 16 de `encapsulation:2`;
- el neto fue −62, no los −66 de la regla.

El efecto que se esperaba del borrado del archivo ya se había producido al vaciar la hoja, así
que el build posterior al borrado salió idéntico byte a byte. No tiene consecuencia de
comportamiento: no hay estilos que puedan fugarse, y los elementos de esa plantilla pierden el
atributo `_ngcontent`, que ninguna otra hoja podía usar.

### UX-4 — Truncado con tooltip en las celdas de `tablero-op` (UX4, `b27fbf67`)

**El problema.** A 1366 px las categorías largas ("Mini - Utilitario - 500 Kg", "Maxi - Furgon -
1.2 Tn") parten en dos líneas, y con ellas la fila entera. En el tablero de demo, cinco de cada
nueve filas visibles quedaban a doble altura. Lo mismo, menos seguido, con razones sociales
largas y con choferes de nombre descriptivo.

**Qué se decidió.** En el único `td` del `@for` de columnas de `tablero-op.component.html`:
- `text-truncate` pasa a la clase estática y alcanza a todas las columnas de datos;
- el `title` estático y vacío pasa a ser `[title]="tituloCelda(row, c)"`.

`TableroOpComponent.tituloCelda` es puro: devuelve el valor entero como texto, y cadena vacía en
`estado` y `tarifa`, que muestran badges y no texto. Las columnas de selección y de Acciones son
`td` aparte y quedan fuera. Los `th` no se tocaron: entran, y adentro tienen el handle de
redimensionar.

**No es una convención nueva: termina una que ya existía.** `TablaGenericaComponent`, la de los
listados CRUD, ya implementa el patrón completo: `nowrap`, `overflow: hidden` y elipsis, con
`[title]` en cada `td`. `tablero-op` tenía las dos mitades puestas sin terminar: `.text-truncate`
en una sola columna (`observaciones`) y un `title=""` en todos los `td` que nunca mostró nada.
Funciona sin andamiaje porque la tabla es `table-layout: fixed`, con los anchos de
`getColWidthPx`. Alcanza con `.text-truncate` de Bootstrap; no hace falta el `max-width: 0` que
necesita `TablaGenerica` por ser de layout automático.

**Por qué las columnas de importe también truncan.** No es por consistencia. `mapOp` arma el
importe como `` `$${…}` ``, **sin espacio**, así que no tiene punto de corte: no envolvía,
desbordaba, y en una tabla fija desbordar es pisar la columna vecina. Cualquier columna se puede
angostar hasta 70 px, así que el caso es alcanzable. La comparación real era elipsis contra número
derramado sobre la columna de al lado.

**Qué se descartó: ensanchar.** En Vantruck, Observaciones y Hoja de Ruta se llenan casi siempre,
así que el ancho que haría falta no sobra en ningún lado. Y el dato cortado lo conoce el usuario,
que es quien lo cargó: con "Mini - Utilitario - 5…" identifica la categoría, y el valor entero
queda a un hover (el tooltip) y a un clic (la vista de detalle).

**Sin spec:** es presentación y se ve en pantalla. Un spec fijaría un detalle de presentación sin
proteger ninguna regla de negocio.

### UX-5 — Spinner al marcar "lista para cerrar" (UX5, `45ac0dc1`)

**El problema.** Al apretar la bandera de la fila en `tablero-op`, el botón tardaba cerca de un
segundo en mostrar el estado nuevo, y en ese intervalo el usuario no sabía si había pasado algo.

**Por qué tardaba, que es lo que decidió la solución.** `OperacionService.marcarListaParaCerrar`
escribe el campo y su entrada de log en una transacción. Firestore no aplica compensación de
latencia a las transacciones: a diferencia de un `update` suelto, no le pasa el cambio al listener
local hasta que el servidor confirma. El segundo es el viaje de ida y vuelta, no lentitud de la
escritura.

**Qué se descartó (1): sacar la transacción** para ganar el eco local. Está para que el campo y su
log sean atómicos, y eso vale más que un segundo de respuesta.

**Qué se descartó (2): el estado optimista.** Hay un viaje real al servidor, y el spinner lo dice
sin afirmar un resultado que todavía no ocurrió.

**Qué se decidió.** El estado en vuelo ya existía: el `Set` `marcando`, que ya manejaba el
`[disabled]`. Faltaba dibujarlo:
- **`btn-agregar`:** una tercera variante, `'ListaParaCerrarCargando'`. Es de contorno y no de
  relleno, para no adelantar el resultado; al desmarcar eso deja un parpadeo de color de un
  segundo, asumido. La caja del spinner se fija con las variables `--bs-spinner-*`, porque
  `spinner-border-sm` mide ≈ 9,6 px con la raíz al 60 %. Medido en Chrome headless con el
  Bootstrap del proyecto, el botón queda igual que la variante con svg (32,38 × 25,78, mismo
  `top`) y el spinner en 16 × 16: la fila de acciones no se mueve.
- **`tablero-op.component.html`:** el `[name]` pasa de dos estados a tres. El `[attr.title]` no
  se toca: mientras el botón está deshabilitado, el host lleva `pointer-events: none`, no hay
  hover y el tooltip no podría aparecer.
- **`TableroOpComponent.alternarMarca`:** el `delete` del `Set` pasa a un `finally`. Antes estaba
  después del `await`, así que si el servicio lanzaba, la fila quedaba en `marcando` para siempre
  y el botón apagado hasta recargar. Era un bug silencioso, y con el spinner dibujado habría sido
  un spinner girando sin parar: el bloque que vuelve visible un estado es el que tiene que
  cerrarlo.

Contra el doble clic hay tres defensas, ninguna nueva: la guarda del método, el `[disabled]` y el
`pointer-events: none` del host.

### UX-6 — `nowrap` en los importes de los tops de Resumen de Finanzas (UX6, `a6d646ea`)

**Seguro, no corrección.** Las celdas Vencido y Facturado de las tablas "Clientes con más deuda
vencida" y "Choferes y proveedores con pagos más atrasados" (el `@for (c of top)` de
`finanzas-resumen.component.html`) eran `text-end` sin `nowrap` y partían en dos líneas. Desde
UX-1 ya no lo hacen, porque la fuente del sistema es más angosta que Poppins: se comprobó con
capturas de antes y después, con los mismos montos carácter por carácter. Pero se arregló por
holgura, y "$ 16.314.067,00" son quince caracteres de un número que crece todos los años: el
`text-nowrap` lo vuelve estructural. Es una sola plantilla que se dibuja para cobrar y para
pagar, así que las dos ediciones cubren las dos tablas.

**Qué se descartó (1): `nowrap` en el `th` de "Días prom.",** que también partía antes de UX-1.
Un encabezado en dos líneas cuesta la altura del encabezado una vez; un importe partido es un
riesgo de mala lectura en cada fila. Además, `nowrap` en un `th` obliga a la columna a exigir ese
ancho, que es justo el presupuesto que se cuida a 1366.

**Qué se descartó (2): el inventario completo** de importes sin `nowrap` (auditoría, §4,
"Importes que hoy entran porque envuelven"). Después de UX-2 se revisó a mano y no se partió nada,
ni siquiera en la tabla más ancha de la app. Se corrige lo que se vio romperse; el inventario
queda como tal por si alguna vez pasa.

---

## 3. Lo que el frente deja en pie

Condiciona a los frentes siguientes:

- **La familia y las cifras tabulares son decisiones de una sola declaración, alta y heredada.**
  La familia la da `--bs-body-font-family` de Bootstrap, sin declaración propia. Las cifras, la
  regla `body` de `src/styles.scss` más la de los controles de formulario. Una hoja de componente
  que declare otra familia o vuelva a declarar `font-variant-numeric` está yendo contra el
  frente: o repite lo que ya llega, o se aparta de una decisión global.
- **Una fuente que se declare tiene que poder dar dígitos tabulares**, o deja inerte a UX-2. Es la
  razón por la que se descartó Poppins.
- **El patrón de truncado es `text-truncate` (o `nowrap` + `overflow: hidden` + elipsis) con
  `[title]` del valor entero.** Lo usan `TablaGenericaComponent` y, desde UX-4, `tablero-op`. En
  una tabla `table-layout: fixed` alcanza con la clase; en una de layout automático hace falta
  el andamiaje de `TablaGenerica` (`max-width: 0`).
- **La política del tooltip de `tablero-op` vive en un solo método, `tituloCelda`.** Si se quiere
  sólo en algunas columnas, o sólo cuando hay texto escondido, se cambia ahí y no en la plantilla.
- **Un estado en vuelo que se dibuja tiene que liberarse en un `finally`**, no después del
  `await` (UX-5).
- **Vaciar la hoja de un componente cambia lo que emite el compilador** (UX-3): sin estilos, el
  componente pasa a `encapsulation: None`. Una verificación por bytes que borre la última regla
  de una hoja tiene que contar con eso.

---

## 4. Lo que se decidió y no dejó código

- **El fondo que no acompaña al scroll horizontal salió de este frente y va al frente de 1024
  px.** Hay dos familias de scroll horizontal:
  - **Las pantallas con wrapper propio** (`tablero-op`, el Mayor, `TablaGenericaComponent`, y ahí
    entra el aumento de la General con sus 20 columnas) son **estructuralmente inmunes**: el
    scroll ocurre dentro del wrapper y el shell no se entera. Esa familia queda cerrada, no
    diferida.
  - **Las que scrollean el documento** (las de `TablaListadoComponent`) sí pueden romper el
    fondo, y son exactamente las cuatro tablas de Finanzas del inventario de 1024.

  O sea que el fondo roto y el desborde de 1024 son el mismo problema. Además el arreglo no es de
  una línea: `min-width: 100%` solo no hace nada, y `width: fit-content` en un contenedor del
  shell cambia contra qué resuelven los hijos con medidas porcentuales. Y a 1366 no hay nada que
  mirar, así que no se puede verificar con el método de este frente.
- **La `.botonera` de `tablero-asignaciones` se resolvió sola con UX-1.** Nunca fue un problema de
  ancho fijo: era el texto que no entraba en los 15rem. Verificado a 1366.
- **1024 px sigue declarado no soportado**, con el inventario que ya existe
  (`docs/disenos/base-tipografica.md`, §7).
- **Truncar en `TablaListadoComponent` es un frente propio.** `ColumnaListado` no tiene campo de
  ancho y el layout es automático, así que no hay dónde truncar sin darle antes al componente un
  concepto de ancho.
- **La causa de fondo de la columna Categoría.** La etiqueta empaqueta tres datos: clase,
  carrocería y capacidad. Mostrar los dos primeros en la tabla y la capacidad en el detalle haría
  entrar todo sin truncar nada. Es una decisión de producto con el cliente, no de UX, y queda
  anotada sin tocar.

---

## 5. Lo que la auditoría corrigió de la documentación

La auditoría encontró seis contradicciones con `CLAUDE.md` y con la instrucción del relevamiento.
Dos cambiaron decisiones del frente:

- **Las celdas de número no se pintaban en Poppins, sino con un Inter que no se carga.** Las dos
  deudas de fuente partían de que los importes estaban en Poppins ("sin `tabular-nums` cada dígito
  mide distinto en Poppins"). En realidad 24 declaraciones en 18 hojas fijaban
  `"Inter", system-ui, sans-serif` sobre `.col-numero`, `.col-moneda`, sus `input` y
  `.input-numero`, e Inter no se carga en ningún lado: esas celdas resolvían a `system-ui`. Ese
  dato es el que mostró que Poppins alcanzaba mucho menos de lo que se creía (UX-1) y que esas 24
  declaraciones se podían retirar junto con las de `tabular-nums` (UX-3).
- **El caso testigo de "Importes sin cifras tabulares" señalaba la tabla equivocada.** La deuda
  ubicaba el corte en el `@for` de `alertas` de Resumen de Finanzas. La auditoría encontró que la
  celda de importe de ese bucle ya tenía `text-nowrap` y no podía partirse. UX-6 ubicó la tabla
  que partía: la vecina, la de los tops. Y el caso nunca fue de cifras tabulares: era ancho de
  fuente más un `nowrap` faltante.

Las otras cuatro:

- **El login y `forgot-password` no caen a Arial.** Su regla `html, body` con Poppins no alcanza
  a los `<html>` y `<body>` reales, porque la encapsulación emulada la reescribe con el atributo
  `[_ngcontent-…]`. Reciben la familia del `body` de Bootstrap. UX-1 retiró igual la familia de
  esas reglas.
- **El ancho de las columnas de `tablero-op` se guarda en `tablero_op_colwidth_v1`**, no en
  `tablero_op_filtros_v2`. Las claves de `localStorage` de `tablero-op` son cuatro, no tres.
- **`col-numero` de `TablaListadoComponent` está contada dentro de las 45**, no es una más.
- **La bandera de `tablero-op` ya tenía guarda contra el doble clic** y se deshabilitaba durante
  la transacción. Lo que faltaba era el indicador (UX-5).

---

## 6. Cómo se verificó

**No hay spec automatizada que pruebe CSS ni comportamiento de UI, y no corresponde inventarle
una.** La red de este frente es la revisión visual a 1366 px, el ancho mínimo soportado, en
tandas chicas que se pueden mirar. Por eso cada bloque dice qué pantallas hay que mirar:
- en UX-2, el aumento de la General, las cuatro tablas de Finanzas y `tablero-op`;
- en UX-4, `tablero-op` con una columna de importe angostada a mano;
- en UX-6, las capturas de antes y después de los tops de Resumen de Finanzas.

En los seis bloques, `test:ci` dio 1075/1075, la misma cantidad que antes del frente.

**El estimador de transferencia de Angular no sirve a esta escala.** En UX1 marcó +20 bytes en un
bloque que sólo sacaba texto, y en UX2 marcó +180 donde las dos reglas son 106 bytes crudos y 55
con gzip. Para cambios de decenas de bytes de CSS, la comparación útil es la de los archivos
generados.

**La verificación por bytes de UX-3** convirtió un "debería verse igual" en una predicción
falsable. El censo calculó sobre el build anterior cuánto tenían que encoger los chunks: las
declaraciones, más los selectores con su sufijo `[_ngcontent-%COMP%]` y las llaves de las reglas
que quedaban vacías. La aplicación tenía que dar ese número o una diferencia explicada en el
chunk. Dio 3037 contra 3041, y la diferencia se explicó (UX-3).

**El supuesto de UX-2, medido después del frente (UX-DOC-A).** Que la fuente del sistema iguale
el ancho de los dígitos con `tabular-nums` era, hasta ese bloque, un supuesto sin medir. Es
justamente el error que el frente le encontró a Poppins: se daba por hecho algo que la fuente no
hacía.

**Cómo se midió:**
- en Chrome headless, con el `styles.css` generado del build (Bootstrap, la raíz al 60 % y la regla
  `body` de UX-2), sin declarar ninguna familia;
- al tamaño del cuerpo de la app, 12,48 px;
- en la máquina de desarrollo (Windows);
- con dos cadenas donde el `1` pesa, `111.111,11` y `999.999,99`.

Anchos en px:

| Peso | Sin la propiedad: `111.111,11` | Sin la propiedad: `999.999,99` | Con `tabular-nums`: `111.111,11` | Con `tabular-nums`: `999.999,99` |
|---|---|---|---|---|
| 300 | 41,141 | 56,984 | 56,984 | 56,984 |
| 400 | 59,234 | 59,234 | 59,234 | 59,234 |
| 500 | 46,203 | 61,750 | 61,453 | 61,453 |
| 600 | 46,203 | 61,750 | 61,453 | 61,453 |
| 700 | 64,203 | 64,203 | 64,203 | 64,203 |

**Lo que establece:**
- **Con `tabular-nums` los anchos son idénticos en los cinco pesos.** La declaración de UX-2 no es
  inerte, que era el riesgo: si lo fuera, estaría en el mismo caso que las 45 que retiró UX-3.
- **Sin la propiedad, los dígitos son proporcionales en 300, 500 y 600, y ya son tabulares en 400
  y 700.** O sea que en el texto de peso normal la fuente del sistema ya era tabular antes de
  UX-2, y la propiedad ahí no cambia nada. Donde sí cambia es en los pesos intermedios, que son
  justo los de los números con énfasis:
  - el `font-weight: 500` de `.col-numero` en `tabla-listado`, Tarifas y Vendedores;
  - el `600` de las `.tarjeta-valor` de Finanzas;
  - el `500` que el `<h1>` sin cerrar de `index.html` les da al sidebar y a las pantallas fuera de
    `HomeComponent`.

Qué cara de la fuente usa el sistema para cada peso es de esta máquina. En otra versión de Windows
puede cambiar cuáles pesos son tabulares por defecto, pero no lo que hace la propiedad.

**La familia efectiva fuera de `#content`, derivada y medida.** Sale del CSS:
- el `<h1>` sin cerrar de `index.html` afecta tamaño y peso, pero no familia: las reglas de
  Bootstrap para `h1` declaran margen, `font-weight: 500`, `line-height`, color y `font-size`, y
  ninguna declara `font-family`;
- después de UX-1, ningún componente declara familia;
- así que todo resuelve a `--bs-body-font-family`.

Medido en Chrome headless sobre una réplica del shell (`body` > `<h1>` sin cerrar > `app-root` >
`.wrapper` > `#sidebar` y `#content`, más un elemento de login), con el mismo `styles.css`
generado:
- el `font-family` computado de un elemento de `#content`, uno del sidebar y uno del login es el
  mismo stack de Bootstrap (`system-ui, -apple-system, "Segoe UI", …`);
- la familia efectiva es la misma en los tres, Segoe UI: una cadena de prueba en peso 400 mide
  291,484 px con la familia computada, 291,484 con `"Segoe UI"` explícita y 295,734 con Arial.

---

## 7. Deuda nueva y residuos

Registrada por los commits del frente:

- **`OpRow` declara `[key: string]: any`** (`tablero-op.component.ts`), contra la convención de
  "nunca `any`" de `CLAUDE.md`.
  - Es anterior al frente, y sostiene el filtro por columna, el ordenamiento y la plantilla.
  - Sacarla es trabajo propio: pide una unión de nombres de columna y validar lo que viene de
    `localStorage`, porque `columnasVisibles` sale de un `JSON.parse` sin validar.
  - Cruza con la deuda de las claves de `localStorage` de `tablero-op`, que se arreglarían en la
    misma pasada.
  - `tituloCelda` la contiene asignando a `unknown` y convirtiendo explícito.
- **`alternarMarca` rechaza sin avisar si el servicio lanzara.** El `finally` libera la fila, pero
  el `Swal` de error cuelga del `Resultado` y no del `throw`. Es estrictamente mejor que antes:
  antes tampoco avisaba, y además dejaba el botón apagado. Es de la misma familia que la deuda ya
  registrada de los errores que se descartan sin registro en
  `ModalDetalleOpComponent.recalcular`.
- **Residuos de UX-3, registrados para el cierre:**
  - cuatro comentarios de hoja siguen diciendo "dígitos de ancho fijo" sobre reglas que ya no lo
    declaran: `.col-numero` de `tabla-listado`, que además dice "alineadas" y tampoco lo hace, y
    `.col-numero` de `liquidacion-venta-detalle`, `tablero-actividad` y `vendedor-historial`;
  - la clase `.col-importe` quedó en las plantillas de seis modales de Finanzas sin regla detrás.
- **Residuo de UX-1:** el resto de las reglas `body` de `login.component.css` y
  `forgot-password.component.scss`, inertes por la encapsulación, quedó "para otro frente".

---

## 8. Fuera de este frente

Dos deudas vecinas siguen abiertas y no son de este frente. Que ningún commit del frente decida
sobre ellas es correcto, no un hueco:

- **"`liq-gral` redefine `.invisible`".** Quedó afuera desde el arranque: la auditoría la nombra
  en su alcance como "sólo registrado en 'Inconsistencias'", y no se relevó más.
- **"La tabla del Mayor no tiene encabezado fijo".** Nunca entró al frente.
