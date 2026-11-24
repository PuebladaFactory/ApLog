# Diseño — Vigencia de tarifas y recálculo de operaciones existentes

Fecha: 2026-11-18 · Rama: `refactor` · Auditoría: `docs/auditorias/vigencia-de-tarifas-y-recalculo.md`

**Actualizada el 2026-11-18** con las decisiones del chat de diseño sobre las objeciones de la
sección 0 y los puntos que estaban marcados para discutir. No queda ningún punto abierto.

**Frente cerrado el 2026-11-24** (`2545d10`–`807fac8` y el cierre documental): los cuatro
bloques implementados y verificados en demo, la medición del punto 4 hecha (`TAMANIO_TANDA` =
100) y las correcciones del punto 8 aplicadas. Estado vigente: CLAUDE.md y las skills
`modulo-tarifas` y `modulo-operaciones`; esta spec queda como registro.

Las referencias del tipo "A3", "B2" o "C2" son secciones de esa auditoría, y "contradicción N"
es la N de su lista. Los hechos de código que releva no se repiten acá.

**Lectura de demo hecha para esta spec (2026-11-18, sólo lectura):** todos los documentos de
`tarifas` (19) y `tarifasEspeciales` (20), y las referencias de tarifa de las 3648 operaciones.
Resultados en "Lo que la spec resuelve", punto 2.

## 0. Objeciones a la instrucción y cómo quedaron

Puntos donde la instrucción del frente chocaba con el código o consigo misma. Se objetaron en
la primera versión de esta spec y se decidieron en el chat de diseño. Queda el registro: qué se
objetó y qué se decidió.

### 0.1 Decisión 8 contra la regla de alcance — la decisión 8 queda anulada

**Objeción.** La decisión 8 decía que una operación podía quedar aplicada a medias, con un lado
en la versión nueva y el otro en la vieja. La regla de alcance saca la operación entera si
algún lado a recalcular no está libre. Las dos no podían valer a la vez.

**Decisión.** La decisión 8 queda **anulada**.

- "Aplicada a medias" sólo puede darse entre dos lados del mismo linaje: una General que
  alcanza a los dos lados, o una Personalizada, cuyo lado chofer espeja la misma referencia
  (`ValoresTarifaService.calcularAlta`).
- Ahí la regla de alcance saca la operación entera, así que el caso no existe.
- Vale la regla textual, y `aplicadaAMedias` no existe en los tipos.
- La reposición de valores que la decisión 8 citaba como precedente
  (`InformeOpEditorComponent.confirmar`, para la contraparte no `'activo'`) es el precedente
  de 0.5.

### 0.2 "Sin tope superior porque la versión aplicada es la cabeza" — reemplazada

**Objeción.** El rango `fecha >= vigenciaDesde`, sin tope, se justificaba con que la versión
aplicada es la cabeza. Eso vale al crear la versión. Al re-ejecutar (decisión 5) puede haber
una versión posterior, y la aplicada ya tiene fin.

**Decisión.** Reemplaza la formulación de la instrucción: **el recálculo alinea el linaje
desde una fecha, no aplica una versión.**

- A cada lado se le asigna la versión del linaje que corresponde a su `op.fecha`
  (decisión 6).
- Si se corre desde V3 (01/11) cuando ya existe V4 (01/12), una operación del 05/12 que
  apunte a V2 se re-apunta a V4.
- El rango no necesita tope.
- Está escrito en "Alcance funcional" y en el texto del panel (bloque 4), que dice "alinear
  desde dd/mm/aaaa", nunca "aplicar la versión X".

### 0.3 La referencia guardada en el InformeOp — entra en las escrituras de una cerrada

**Objeción.** `InformeOpNuevo.datosOperacion.tarifaAplicada` (`interfaces/informe-op-nuevo.ts`)
es la copia de la referencia de ese lado. Faltaba en la lista de escrituras: sin actualizarla,
el InformeOp mostraría una tarifa distinta de la de su operación.

**Decisión.** Entra en la lista de escrituras de una cerrada. La arma
`EdicionInformeOpService.calcular` (bloque 2 e) en cada InformeOp que reescribe entero.

- **El recálculo es el primer escritor de ese campo** después de la creación del InformeOp
  (`InformeOpFactoryService.crear`).
- El editor manual lo copia sin cambios, porque nunca cambia la referencia.

### 0.4 `bloqueadoPorContraparte` — no es motivo de exclusión

**Objeción.** El InformeOp del cliente puede estar libre para la regla (banderas en falso) y
tener `bloqueadoPorContraparte: true`. Lo pone `InformeLiqService.crearNuevo` cuando el chofer
está en un borrador (C3). La edición manual no deja editarlo: el lápiz de
`InformeOpListadoComponent` exige `!bloqueadoPorContraparte`.

La primera versión proponía excluirlo, y además enumeraba mal los casos.

**Decisión: no es motivo de exclusión.** La regla queda como está escrita, y el caso es el
comportamiento buscado.

**Fundamento:**

- **Por qué la UI bloquea:** porque la edición manual expone `km`, `acompaniante` y
  `acompanianteCant`, que son campos de la operación y alimentan el cálculo de los dos lados.
  Editar el lado cliente con el chofer en un borrador dejaría la operación con un `km` que ya
  no corresponde a los valores congelados del chofer, que son los que están bajo revisión.
- **Por qué el recálculo no tiene ese problema:** no toca ningún campo compartido. Re-apunta la
  referencia de un lado, recalcula ese lado y conserva los valores guardados del otro (0.5).
- **Del lado congelado sólo se mueven las cifras espejo,** que la decisión 9 ya manda mantener
  al día.

**Verificado contra el código (2026-11-18):**

- **`km`, `acompaniante` y `acompanianteCant` son campos de `Operacion`** (`interfaces/operacion.ts`).
  Los escribe el editor manual en `InformeOpEditorComponent.armarOperacionEditada`, y el
  comentario de `confirmar` lo dice: "km y acompañantes son de la op y calcularCierre recalcula
  los DOS lados".
- **El recálculo no tiene ningún camino que los toque:**
  - `ValoresTarifaService.calcularCierre` sólo asigna `op.valoresNuevos`;
  - `armarValoresNuevos` / `calcularLado` sólo leen;
  - el camino de la abierta escribe cuatro campos en parcial (ver "Contratos");
  - el de la cerrada escribe la operación releída con las referencias re-apuntadas y el
    `valoresNuevos` compuesto, y nada más cambia.
- **El InformeOp editado se arma con el releído** (`{ ...informeOp, … }`), así que conserva su
  `bloqueadoPorContraparte`.

**Quiénes producen el caso: dos situaciones.**

1. Una Especial que toca un solo lado.
2. Una General nueva cuando el otro lado referencia otro linaje: un chofer o un proveedor con
   Especial propia.

Una Personalizada no lo produce, porque determina los dos lados.

**Criterio general del frente,** que reemplaza al de la instrucción anterior ("la herramienta no
escribe donde el gesto manual no deja escribir"). Aquel era demasiado amplio y daba la respuesta
equivocada en este caso:

> **La herramienta no mueve valores que están bajo revisión ni ya liquidados, ni campos de la
> operación compartidos entre los dos lados; sí mantiene al día las cifras de referencia que
> los espejan.**

**Qué cambió en la spec:**

- salió el motivo `'bloqueadoPorContraparte'`;
- la regla del lado que se recalcula queda en banderas en falso más el InformeOp en `'activo'`
  con `idInfLiq: null`;
- se agregó el aviso `'contraparteEnLiquidacion'`, con el estado del InformeLiq.

### 0.5 El lado que no se recalcula — conserva sus valores guardados

**Objeción.** `calcularCierre` arma los dos lados. Un lado que conserva su referencia puede dar
otro número por una entrada viva ajena a la tarifa: la `contratacion` del chofer, un cambio del
motor o el acompañante de una eventual (B1, B2). Escribir lo que devuelve el motor cambiaría en
silencio un lado que la regla no toca.

**Decisión: como estaba escrito.**

- **El lado que no se recalcula conserva su `valoresNuevos.<lado>` guardado.** Lo compone
  `componerValores`, que es la misma reposición que ya hace el editor para la contraparte
  congelada.
- **Si el recálculo en seco de ese lado difiere de lo guardado,** el panel lo muestra como aviso
  (`'otroLadoDesfasado'`) y no lo escribe.
- **Ese aviso va a ser el único detector que la app tenga** de las desincronizaciones
  preexistentes: la contradicción 4 y el cambio de `contratacion` del chofer. El frente decide a
  propósito sólo informarlas. Corregirlas es otro gesto y otro frente.

### 0.6 El input de `vigenciaDesde` — pasa a `admin` en el bloque 4

**Objeción.** En los cuatro forms, el input está detrás de `esDev`, y el código pide no migrarlo:
"Affordance de rol SIN contraparte en permisos … No migrar a PermisosService"
(`TarifaEspecialFormComponent.ngOnInit`). La decisión 2 lo vuelve funcionalidad de `admin`.

**Decisión: como estaba escrito.** El input pasa a `admin` en el bloque 4, no en el 1.
**Implementado (2026-11-19):** se gatea con `PermisosService.puede('tarifas', 'editar')`, el
mismo permiso con el que se versiona, y no con otro `esRol` (la dispersión de `esRol` es deuda
registrada en CLAUDE.md, y el gate que se reemplazó era uno de ésos). Precargado con
`vigenciaPrecargada` = `max(hoy, mínima)`, que nunca cae debajo de la mínima de la guarda.

- Abrirlo antes del panel le daría al admin una retroactividad que no alcanza a ninguna
  operación existente.
- El bloque 1 pone la guarda y el `min`; el control sigue visible sólo para `dev` hasta el
  bloque 4.

### 0.7 La guarda acota la retroactividad — estricta, sin excepciones

**Objeción.** La guarda de la decisión 3 tiene dos consecuencias que la instrucción no
nombraba:

- la retroactividad llega como mucho al día siguiente del inicio de la cabeza;
- corregir el mismo día un valor recién cargado es imposible.

**Decisión: guarda estricta, sin excepciones.**

- **"Corregir la cabeza" queda como deuda,** con su consecuencia: los días entre el inicio de la
  cabeza y la fecha de la corrección conservan los valores equivocados.
- **Se evaluó y se descartó permitir una `vigenciaDesde` igual a la de la cabeza.** Habría
  dejado a la cabeza sin regir nunca, y la siguiente corrida habría realineado sus operaciones.
  Se descarta porque abre un camino para borrar el período de una versión, y eso necesita su
  propia UX.
- **Hoy ese error tampoco tiene arreglo:** `darDeBajaTarifa` sobre la cabeza deja al linaje sin
  versión desde hoy (`darDeBajaEnTransaccion` escribe `fechaActualizacion` = hoy, y sin
  sucesora ese es su fin). El frente no empeora la situación.
- **Dato de demo:** ningún par padre/hijo tiene la misma `vigenciaDesde`. Hasta hoy nadie
  versionó dos veces el mismo día.

### 0.8 La baja de una cabeza programada — se rechaza

**Objeción.** Si la cabeza es una versión con `vigenciaDesde` futura y se da de baja,
`darDeBajaEnTransaccion` le deja el intervalo vacío. La anterior, que tiene sucesora, sigue
terminando en la `vigenciaDesde` de la programada (`finConSucesoras`). El linaje rige hasta esa
fecha y después se queda sin versión: ni "baja desde hoy" ni "cancelar la programada".

**Decisión.**

- **Se rechaza la baja de una cabeza programada,** con el mensaje "tiene una versión programada
  desde dd/mm/aaaa: hay que esperar a que rija" (bloque 1).
- **"Cancelar una versión programada" queda como deuda.** La entrada lleva el dato que impide el
  arreglo obvio:
  - devolverle `activo: true` a la versión anterior **no alcanza**: el vínculo de sucesión
    sobrevive, `finConSucesoras` mira primero la sucesora y la sigue terminando en la
    `vigenciaDesde` de la programada, así que el hueco queda igual;
  - cancelar de verdad exige romper el vínculo, o una marca que `mapaSucesoras` saltee: es
    cambio de modelo.

### 0.9 Los puntos que estaban marcados para discutir

Todos decididos. Detalle en cada punto de "Lo que la spec resuelve":

- **Punto 1, la Especial:** la General vigente a la `vigenciaDesde` de la Especial, con la fecha
  primero en el form.
- **Punto 4, tope:** es tamaño de **tanda**, no límite de la corrida; el número sale de la
  medición.
- **Punto 5, log:** **una entrada por operación**, por política de log en
  `armarEscriturasEdicion`.
- **Contradicción 3:** entra en el cierre como **aclaración**, no como corrección (punto 8).
- **Ubicación de `RecalculoVigenciaService`:** va en `servicios/operaciones/`, para no cerrar un
  ciclo de inyección (punto 7).

## Alcance funcional

Cuando el admin carga una versión nueva de una tarifa (General, Personalizada o Especial),
determina desde cuándo rige. El sistema le muestra qué operaciones existentes quedan
desalineadas con el linaje desde esa fecha, y con su confirmación las alinea: les re-apunta la
referencia de tarifa al lado que corresponde y les recalcula ese lado por el mismo motor que el
alta y el cierre.

- **Alinea, no aplica (0.2):** el recálculo alinea el linaje desde una fecha. Cada lado alcanzado
  queda apuntando a la versión del linaje que rige en su `op.fecha`, que puede ser posterior a la
  versión desde la que se abrió el panel.
- **Re-ejecutable:** lo mismo se puede pedir después, desde la pantalla de la tarifa, para ver y
  corregir lo que haya quedado desalineado.
- **El caso que lo motiva:** el aumento se carga días después de la fecha desde la que rige
  (aprobación del cliente tardía, o quien carga las operaciones tiene rol `user`). Hoy no tiene
  arreglo, porque la referencia se congela antes del alta y una versión nueva no alcanza a
  ninguna operación existente (B2).
- **No es la herramienta de `main` (`98edb35`)**, que aplicaba la tarifa actual del cliente a un
  mes entero sobre el modelo viejo (D2).

### Criterio del frente

> La herramienta no mueve valores que están bajo revisión ni ya liquidados, ni campos de la
> operación compartidos entre los dos lados; sí mantiene al día las cifras de referencia que los
> espejan.

De ahí salen:

- la exigencia de que el lado recalculado esté libre (regla de alcance);
- que el otro lado conserve sus valores (0.5);
- que `bloqueadoPorContraparte` no excluya (0.4);
- que `contraParte.monto` y `totalContraParte` se actualicen en cualquier estado (decisión 9).

### Qué no hace

- No cambia el modelo: la referencia sigue congelada desde el alta. Lo nuevo es un gesto
  deliberado que la mueve (decisión 1).
- No revierte proformas ni liquidaciones: las informa (decisión 7).
- No reimplementa el cálculo: usa `ValoresTarifaService` (decisión 10).
- No corrige desincronizaciones que no vienen de la tarifa: las informa (0.5).
- No toca eventuales: no tienen referencia, así que nunca pertenecen a un linaje. Del
  acompañante, sólo informa (ver "Contratos").
- No le agrega nada al `user`.

## Decisiones cerradas

Del chat de diseño. El razonamiento de las doce primeras está en la instrucción del frente y en
la auditoría; el de las siguientes, en la sección 0 y en "Lo que la spec resuelve".

1. **La referencia congelada se mantiene como modelo.** Se agrega un gesto deliberado para
   corregirla, no una resolución dinámica por fecha.
2. **Funcionalidad de `admin`,** fuera de `/migracion`. Sin permiso nuevo ni pantalla para
   `user`.
3. **Guarda de fecha:** `vigenciaDesde` nueva > `vigenciaDesde` de la cabeza (mínimo un día
   más), en `TarifarioService.versionarEnTransaccion` y como `min` del input. Estricta (0.7).
4. **Tres conceptos:** cabeza del linaje, vigente hoy y vigente a una fecha. Ver "Modelo".
5. **El recálculo es re-ejecutable e idempotente,** desacoplado del gesto que creó la versión.
6. **Qué lados cambian sale de la referencia,** no de un análisis aparte.
7. **La herramienta no revierte proformas ni liquidaciones:** informa.
8. **Anulada.** "Aplicada a medias" sólo puede darse entre dos lados del mismo linaje, y ahí la
   regla de alcance saca la operación entera, así que el caso no existe (0.1).
9. **`totalContraParte` se corrige siempre,** también en un InformeLiq `facturado`. Verificado:
   `InformeLiqFactoryService.recalcularTotal` suma los cuatro totales base y los descuentos, y
   no toca `totalContraParte`; tampoco lo tocan `valoresFinancieros` ni las compensaciones. Al
   revertir, el InformeOp vuelve a `'activo'` con `idInfLiq: null` (JSDoc de
   `InformeLiqService.revertirEmitido`), así que el revertido se excluye solo.
10. **El recálculo no reimplementa el cálculo.**
11. **`listaParaCerrar` a `null`** en toda abierta que el recálculo reescriba.
12. **Previsualizar y confirmar; ejecución en serie** con progreso, Detener y resultado por
    operación (patrón de `docs/disenos/cierre-en-lote.md`).
13. **El recálculo alinea el linaje desde una fecha** (0.2).
14. **`datosOperacion.tarifaAplicada`** se escribe en cada InformeOp que se reescribe (0.3).
15. **`bloqueadoPorContraparte` no excluye,** y vale el criterio del frente (0.4).
16. **El lado no recalculado conserva lo guardado,** y su desfase se informa con
    `'otroLadoDesfasado'` (0.5).
17. **El input de `vigenciaDesde` pasa a `admin` en el bloque 4** (0.6).
18. **Se rechaza la baja de una cabeza programada** (0.8).
19. **La Especial copia de la General vigente a su propia `vigenciaDesde`,** con la fecha primero
    en el form (punto 1).
20. **El tope es tamaño de tanda;** el panel continúa solo (punto 4).
21. **Una entrada de log por operación** (punto 5).
22. **"Duplicar" usa como plantilla la versión que se está viendo** (la vigente hoy o la
    programada, según el botón), porque duplicar es copiar lo que el usuario tiene delante, no
    encadenar (punto 1). Decidido en el bloque 1b.

## Regla de alcance

Textual, de la instrucción:

> Una operación entra si su ciclo es `'abierta'` o `'cerrada'`. Un lado se recalcula si su
> referencia pertenece al linaje que se está aplicando y la versión que corresponde a
> `op.fecha` es distinta de la referenciada. Cada lado que se recalcula tiene que estar libre
> (`estado.proforma` y `estado.liquidacion` en falso para ese lado); si alguno de los que hay
> que recalcular no lo está, la operación queda afuera y se informa, para que el usuario
> revierta y vuelva a correrla. El estado del lado que NO se recalcula no bloquea: si está
> dentro de un InformeLiq, el recálculo le actualiza el espejo `contraParte.monto` y el
> `valores.totalContraParte` de ese InformeLiq.

Precisiones de esta spec:

- **"Pertenece al linaje":** `ref.idTarifa` está en el conjunto de versiones del linaje
  (`linajeDe`, ver "Modelo"). La colección sale de `ref.nivel`: `'especial'` →
  `tarifasEspeciales`; `'general'` / `'personalizada'` → `tarifas`.
- **"La versión que corresponde a `op.fecha`":** `versionDelLinajeEnFecha`. Si devuelve
  ninguna o más de una, la operación queda afuera con su motivo (`'sinVersionEnFecha'`,
  `'linajeAmbiguo'`). No se adivina.
- **Las liquidadas totales** (ciclo `'liquidada'`) con algún lado en el linaje se informan como
  excluidas por `'ladoNoLibre'`, no se ignoran: es lo que el usuario tiene que revertir para
  incluirlas.
- **Lado que se recalcula en una cerrada:** banderas de `proforma` y `liquidacion` en falso, y su
  InformeOp en `'activo'` con `idInfLiq: null`. Si las banderas y el InformeOp no coinciden, el
  motivo es `'inconsistente'`. `bloqueadoPorContraparte` no se mira (0.4).
- **El lado que no se recalcula conserva sus valores guardados** (0.5).
- **Rango:** `op.fecha >= desde`, sin tope (0.2). La consulta es propia, sobre la colección
  (`DbFirestoreService.consultarPorRango('operaciones', 'fecha', desde, '9999-12-31')`), como
  `RecalculoResumenesService.preparar`. **No usa el listener por rango de `OperacionService`.**
  El filtro por linaje se hace en memoria: un `where` sobre `tarifaAplicadaCliente.idTarifa`
  con rango sobre `fecha` pediría un índice compuesto por lado y no ahorra lecturas que
  importen (unas 500 operaciones por mes en demo).

## Modelo: los tres conceptos de la vigencia

Hoy `activo` resuelve dos preguntas distintas: sobre qué versión se encadena la próxima, y qué
se muestra como vigente. Las dos coinciden hasta que se carga una vigencia futura (A2, A4).

| Concepto | Pregunta | Cómo se resuelve | Quién lo usa |
|---|---|---|---|
| **Cabeza del linaje** | ¿Sobre qué versión se encadena la próxima? | La versión con `activo: true`. `versionarEnTransaccion` sigue apagando la anterior en el momento de crear la nueva, así que `activo` pasa a significar exactamente esto | Versionado, unicidad de la General, validadores de nombre único, guarda de fecha |
| **Vigente hoy** | ¿Qué rige hoy? | `vigentesEnFecha(versiones, hoyNegocio())` | Pantallas que muestran "la tarifa actual" |
| **Vigente a una fecha** | ¿Qué regía el día de la operación? | `vigentesEnFecha(versiones, fecha)` (ya existe y está bien) | Motor, elección, cierre en lote, el form de la Especial |

**Una versión programada** es una cabeza con `vigenciaDesde > hoyNegocio()`. Mientras no rige,
la vigente hoy es la anterior del mismo linaje.

### `shared/utils/vigencia-tarifa.util.ts` — agregados (bloque 1)

Puro, sin Angular. Lo existente (`vigentesEnFecha`, `VersionConVigencia`) no cambia de
comportamiento.

```ts
/** Las versiones del linaje de `idTarifa`: hacia atrás por versionAnteriorId hasta la raíz y
 *  hacia adelante por las sucesoras. Con una bifurcación, incluye las dos ramas: la
 *  ambigüedad la reporta versionDelLinajeEnFecha, no se esconde acá. [] si el id no está. */
export function linajeDe<T extends VersionConVigencia>(versiones: T[], idTarifa: string): T[];

/** La cabeza del linaje: activa y sin sucesora. null si el linaje está dado de baja. Si
 *  hubiera más de una (bifurcación), null: el que llama la trata como linaje ambiguo. */
export function cabezaDelLinaje<T extends VersionConVigencia>(linaje: T[]): T | null;

/** La versión del linaje que rige en `fecha`, sin elegir por el caller:
 *  - { tipo: 'una', version }        exactamente una;
 *  - { tipo: 'ninguna' }             fecha anterior a la raíz, o linaje dado de baja antes;
 *  - { tipo: 'varias', versiones }   solapamiento (retrodatado anterior a la guarda, A3). */
export type VersionEnFecha<T> =
  | { tipo: 'una'; version: T }
  | { tipo: 'ninguna' }
  | { tipo: 'varias'; versiones: T[] };
export function versionDelLinajeEnFecha<T extends VersionConVigencia>(linaje: T[], fecha: string): VersionEnFecha<T>;

/** La primera vigenciaDesde que acepta una versión nueva encadenada sobre `cabeza`: el día
 *  siguiente a la suya. Es el `min` del input y la base de la guarda. */
export function minimaVigenciaNueva(cabeza: VersionConVigencia): FechaNegocio;

/** Texto de rechazo de la guarda de la decisión 3, o null si pasa. Lo usan
 *  versionarEnTransaccion (sobre la cabeza releída) y los forms (sobre la de memoria). */
export function rechazoVigenciaNueva(cabeza: VersionConVigencia, vigenciaDesdeNueva: string): string | null;

/** true si la versión todavía no rige (vigenciaDesde > hoy). */
export function esProgramada(version: VersionConVigencia, hoy: FechaNegocio): boolean;
```

**Spec nuevo `vigencia-tarifa.util.spec.ts`** (no existe ninguno, A3):

- `vigentesEnFecha` con los escenarios de A3: el base, el anterior a la raíz, el control
  posterior y el empate;
- `linajeDe` con raíz sin `versionAnteriorId` y con `versionAnteriorId` huérfano;
- `cabezaDelLinaje` con un linaje dado de baja;
- `versionDelLinajeEnFecha` en sus tres casos;
- `minimaVigenciaNueva` y `rechazoVigenciaNueva` en el borde: igual, un día más, anterior;
- el caso de 0.8: una anterior con `activo: true` y sucesora sigue terminando en la sucesora.

### `TarifarioService` — getters (bloque 1)

**La firma obliga a elegir.** Las variantes sin fecha dejan de existir: `fecha` pasa a ser
obligatoria en `getTarifaGeneralVigente`, `getTarifasPersonalizadasVigentes` y
`getTarifasEspecialesVigentes`, y se agregan las de cabeza y las de hoy. Así el compilador
marca cada consumidor y cada uno decide qué concepto quiere. Es el mismo criterio que
`CamposSinClasificar` en `cierre-op.util.ts`.

```ts
getTarifaGeneralVigente(fecha: string): ConIdType<Tarifa> | undefined;               // igual que hoy con fecha
getTarifaGeneralVigenteHoy(): ConIdType<Tarifa> | undefined;                         // = (hoyNegocio())
getTarifaGeneralCabeza(): ConIdType<Tarifa> | undefined;                             // activa (lo que hoy da sin fecha)
getTarifasPersonalizadasVigentes(idDueño: string, fecha: string): ConIdType<Tarifa>[];
getTarifasPersonalizadasCabeza(idDueño: string): ConIdType<Tarifa>[];
getTarifasEspecialesVigentes(idDueño: string, fecha: string): ConIdType<TarifaEspecial>[];
getTarifasEspecialesCabeza(idDueño: string): ConIdType<TarifaEspecial>[];
/** Todas las versiones del linaje de un id, en su colección (bloque 3 la usa). */
getLinaje(idTarifa: string, nivel: NivelTarifa): (ConIdType<Tarifa> | ConIdType<TarifaEspecial>)[];
```

Callers con fecha (`ValoresTarifaService`, `CierreLoteService`, `GeneradorOperacionesService`):
no cambian. Los consumidores sin fecha se reacomodan en el punto 1 de "Lo que la spec resuelve".

### Guarda de fecha (bloque 1)

- **En `TarifarioService.versionarEnTransaccion`**, después de los chequeos que ya hace
  (anterior existe, `activo`), con la anterior releída:
  `rechazoVigenciaNueva(anterior, dataNueva.vigenciaDesde)`. Si rechaza, lanza como los otros
  dos y pasa por `registrarError`. `TarifaGuardadoService.guardarTarifa*` ya muestra el error.
  **Sin excepciones** (0.7).
- **En los cuatro forms:** `[min]` del input igual a `minimaVigenciaNueva(cabeza)` cuando hay
  anterior, y un validador con el mismo texto. Es cortesía: la guarda real es la de la
  transacción.
- **El default "vacío = hoy"** de los factories queda igual. Si la cabeza empezó hoy, la
  transacción rechaza con el texto de la guarda ("la versión vigente empezó el dd/mm/aaaa: la
  nueva puede regir desde el dd/mm/aaaa"). En el bloque 4, con el input visible para `admin`,
  el form lo precarga con `max(hoy, mínima)`.
- **La baja de una cabeza programada se rechaza** en `darDeBajaEnTransaccion`, sobre la releída
  (0.8).

## Contratos

### Tipos — `interfaces/recalculo-vigencia.ts` (bloque 3)

```ts
import { ConId } from './conId';
import { Operacion } from './operacion';
import { RefTarifaAplicada } from './ref-tarifa-aplicada';

export type LadoRecalculo = 'cliente' | 'chofer';

/** Por qué una operación del rango con algún lado en el linaje no se recalcula. Contables,
 *  como MotivoRechazoCierre (el panel agrupa por motivo). */
export type MotivoExclusionRecalculo =
  | 'ladoNoLibre'              // un lado a recalcular está en proforma o liquidado (incluye liquidadas totales)
  | 'inconsistente'            // banderas libres pero InformeOp ausente, no 'activo' o con idInfLiq
  | 'noCalculable'             // el motor no dio valores, o la categoría cambió en la versión nueva (punto 3)
  | 'sinVersionEnFecha'        // el linaje no tiene versión en op.fecha
  | 'linajeAmbiguo';           // más de una versión del linaje rige en op.fecha (retrodatado viejo)

/** Informan, nunca excluyen. */
export type AvisoRecalculo =
  | 'otroLadoDesfasado'        // el lado que no se recalcula daría otro valor: no se escribe (0.5)
  | 'contraparteEnLiquidacion' // se actualiza contraParte.monto y el totalContraParte de un InformeLiq
  | 'comisionLiquidada';       // el lado cliente cambia y la comisión ya se liquidó: genera ajuste (C4)

export interface LadoPlan {
  lado: LadoRecalculo;
  refActual: RefTarifaAplicada;
  refNueva: RefTarifaAplicada;     // misma sección/categoría, idTarifa de la versión para op.fecha
  totalActual: number;             // aCobrar o aPagar guardado
  totalNuevo: number;              // del cálculo en seco
}

/** El InformeLiq de la contraparte cuando está dentro de uno (aviso 'contraparteEnLiquidacion'):
 *  el panel dice en qué estado está el informe cuyo total de referencia se actualiza. */
export interface ContraparteEnLiquidacion {
  idInfLiq: string;
  numeroInterno: string | null;    // InformeLiqNuevo.numeroInterno: null en borrador, se asigna al emitir
  estado: 'borrador' | 'emitido' | 'facturado';
}

export interface OpRecalculable {
  op: ConId<Operacion>;
  lados: LadoPlan[];               // uno o dos, nunca vacío
  avisos: AvisoRecalculo[];
  contraparteEnLiquidacion: ContraparteEnLiquidacion | null;
}

export interface OpExcluida {
  op: ConId<Operacion>;
  motivo: MotivoExclusionRecalculo;
  mensaje: string;
}

export interface AlcanceRecalculo {
  /** El linaje que se alinea y la fecha desde la que se alinea (0.2): la vigenciaDesde de la
   *  versión desde la que se abrió el panel. */
  idsLinaje: string[];
  nombreTarifa: string;
  desde: string;
  abiertas: OpRecalculable[];
  cerradas: OpRecalculable[];
  excluidas: OpExcluida[];
  excluidasPorMotivo: Partial<Record<MotivoExclusionRecalculo, number>>;
  /** Informativo, no entra al recálculo: eventuales con acompañante en el rango cuando el
   *  linaje es la General (B2, su acompañante sale de la General vigente a op.fecha). */
  eventualesConAcompaniante: number;
  leidas: number;                  // operaciones del rango, para el contador del panel
}

export type EstadoRecalculoOp = 'recalculada' | 'fallo' | 'omitida' | 'sinProcesar';
export type MotivoOmisionRecalculo = 'yaAlineada';   // ver la nota debajo del bloque

export interface ResultadoRecalculoOp {
  op: ConId<Operacion>;
  estado: EstadoRecalculoOp;
  motivoOmision?: MotivoOmisionRecalculo;
  mensaje?: string;
}

/** Resultado de UNA tanda (punto 4). `quedan` = cuántas del alcance quedaron fuera de la tanda
 *  por el tamaño: el panel ofrece seguir con ellas. */
export interface ResumenTandaRecalculo {
  resultados: ResultadoRecalculoOp[];
  fin: 'completo' | 'detenido' | 'fallasConsecutivas';
  quedan: number;
}

export interface OpcionesEjecucionRecalculo {
  alAvanzar(i: number, n: number, resultado: ResultadoRecalculoOp): void;
  detener(): boolean;
}
```

**`MotivoOmisionRecalculo` tiene un solo miembro (2026-11-19, bloque 4).** Se diseñó con
`'noEsta'` y `'cambio'`, pero el coordinador devuelve sus rechazos como texto, así que una
operación borrada en el medio o una exclusión nueva no se pueden distinguir de una falla y
cuentan como tal (también para el corte por tres fallas). Es la deuda registrada del lote, "El
rechazo del coordinador no está tipado". Dos miembros sin uso prometían algo que no existe;
cuando se tipen los rechazos, vuelven.

Es el molde de `interfaces/cierre-lote.ts`. No se comparte ningún tipo genérico con él: la
auditoría (D1) ya dejó dicho que los tipos del lote están atados a sus reglas, y unificarlos es
un frente propio. No hay estado "aplicada a medias" (0.1).

### Plan por lado — puro, `shared/utils/recalculo-vigencia.util.ts` (bloque 3)

```ts
/** Los lados de `op` que se recalculan contra `linaje` y su versión nueva, o el motivo de
 *  exclusión. Sólo mira la operación y el linaje: el estado de los InformeOp lo mira el
 *  coordinador. null si ningún lado está en el linaje o si los dos ya están alineados. */
export function planDeLados(
  op: Operacion,
  idsLinaje: Set<string>,
  versionEnFecha: (fecha: string) => VersionEnFecha<{ idTarifa: string }>,
): { lados: LadoRecalculo[]; idNuevo: string } | { excluida: MotivoExclusionRecalculo } | null;

/** La referencia re-apuntada: la misma sección y categoría (por orden y con el mismo nombre),
 *  con el idTarifa y las etiquetas de la versión nueva. null si la versión nueva no la tiene
 *  o si el nombre no coincide (→ 'noCalculable'). */
export function refReapuntada(ref: RefTarifaAplicada, version: Tarifa | TarifaEspecial): RefTarifaAplicada | null;

/** Lado libre según la regla: estado.proforma.<lado> y estado.liquidacion.<lado> en falso. */
export function ladoLibre(op: Operacion, lado: LadoRecalculo): boolean;

/** valoresNuevos con los lados recalculados de `recalculado` y el resto de `guardado` (0.5). */
export function componerValores(guardado: Valores, recalculado: Valores, lados: LadoRecalculo[]): Valores;

/** Texto fijo del log de una operación recalculada (punto 5). */
export function textoLogRecalculo(nombreTarifa: string, desde: string): string;
// "Recálculo por vigencia: <nombre de la tarifa> desde dd/mm/aaaa"
```

- **Re-apuntar sección y categoría:** `RefTarifaAplicada` las identifica por `orden`
  (`seccion: number`, `categoria: number`). `ValoresTarifaService.calcularLado` las busca así:
  `s.orden === ref.seccion`, `c.orden === ref.categoria`.
  - `refReapuntada` busca por el mismo `orden` en la versión nueva, y **además exige que el
    nombre de la categoría coincida** con `ref.nombreCategoria` (y el de la sección con
    `nombreSeccion`, cuando no es `null`).
  - **Por qué el nombre:** una versión nueva que reordene o reemplace categorías haría que el
    mismo `orden` cayera en otra categoría, y el lado se recalcularía con el valor de una
    categoría que no es la suya, sin error.
  - Si no coincide, devuelve `null` (`'noCalculable'`, con el mensaje "la categoría cambió en
    la versión nueva"). **No se resuelve la jerarquía de nuevo.**
- **Tests:**
  - las dos situaciones de 0.4 (Especial de un solo lado; General con el otro lado en otro
    linaje), más una Personalizada que cambia los dos lados;
  - lado no libre, linaje ambiguo, ya alineado;
  - categoría reordenada en la versión nueva;
  - `componerValores` conservando el otro lado.

### Coordinador por operación — `OperacionService.recalcularPorVigencia` (bloque 3)

El gesto es "recalcular una OPERACIÓN", así que el dueño es `OperacionService` (CLAUDE.md,
"Ownership por entidad primaria"). Mismo lugar que `cerrarOperacion`, al que llama el lote.

```ts
/** Alinea una operación con el linaje desde la fecha del alcance. Transacción: relee la
 *  operación (y, si está cerrada, sus dos InformeOp), vuelve a calcular el plan sobre lo
 *  releído —no confía en el alcance, que puede tener minutos— y escribe. Una entrada EDITAR
 *  por operación con `msj` (punto 5). Resultado siempre; todo rechazo pasa por registrarError. */
async recalcularPorVigencia(
  idOperacion: string,
  idsLinaje: string[],
  msj: string,
): Promise<Resultado<'recalculada' | 'yaAlineada'>>;
```

**Dentro de la transacción, en orden:**

1. Relee la operación; si no existe, rechaza.
2. Si el ciclo es `'liquidada'`, o si el plan da `excluida`, rechaza con el motivo. El lote lo
   cuenta como fallo, y el panel lo muestra como "cambió desde la revisión".
3. Si el plan da `null`, devuelve `'yaAlineada'` sin escribir. **Eso es la idempotencia.**
4. Si la operación está cerrada, relee los dos InformeOp: los del lado a recalcular tienen que
   seguir en `'activo'` y sin `idInfLiq`. `bloqueadoPorContraparte` no se mira (0.4).
5. Calcula sobre un clon de lo releído con las referencias re-apuntadas
   (`ValoresTarifaService.calcularCierre`). Si no da valores, rechaza (`'noCalculable'`).
   Después compone con `componerValores`: el lado que no se recalcula queda con lo guardado.

**Escribe, por ciclo:**

- **Abierta** — sólo el documento de la operación, **en escritura parcial**
  (`OperacionFactoryService.agregarEscrituraOperacionParcial`, el molde de
  `marcarListaParaCerrar`):
  - `tarifaAplicadaCliente` y `tarifaAplicadaChofer` re-apuntadas;
  - `valoresNuevos` compuesto;
  - `listaParaCerrar: null`;
  - **más un EDITAR,** con la operación releída como `anterior` explícito (sin lectura extra).

  **No pasa por `editarOperacion`:** reescribiría el documento entero y el tablero, que no
  cambió. La parcial no puede pisar una edición concurrente de km o documentación, y como el
  cálculo sale de lo releído, una edición que entró antes del commit queda incluida. La marca va
  siempre a `null`, cambien o no los números: aprobaba valores calculados con otra tarifa
  (decisión 11).
- **Cerrada** — el camino del bloque 2:
  1. el resultado de la edición lo arma `EdicionInformeOpService.calcular` (bloque 2 e), con lado
     editado = el primero del plan, lados conservados = el que no se recalcula (0.5) y la
     contraparte según su estado releído;
  2. `datosOperacion.tarifaAplicada` re-apuntada en cada InformeOp que se reescribe (0.3);
  3. las escrituras las arma `InformeOpService.armarEscriturasEdicion` con la política de log
     `{ unaEntrada: { anterior: <operación releída> } }` (punto 5): operación, los InformeOp,
     `resumenesOp`, `comisionesVenta`, el delta de `totalContraParte` del bloque 2 (d) y **un**
     EDITAR sobre `operaciones` / `idOperacion`.

  Todo en una sola transacción por operación. `listaParaCerrar` no aplica.

**No pasa por `InformeOpService.editar`:** arma su propia transacción con las piezas. Por eso la
guarda de `bloqueadoPorContraparte` que el bloque 2 (b) pone en `editar`, para el gesto manual,
no lo alcanza. Es a propósito (0.4).

**Concurrencia con el cierre en lote:** sobre una abierta, si el lote la cerró mientras tanto, la
relectura ve `'cerrada'` y recalcula por el camino de la cerrada. Si el recálculo entró primero,
el `cerrarOperacion` del lote la rechaza por 1.5: `tarifaAplicada*` y `valoresNuevos` están en
`CAMPOS_AJENOS_AL_CIERRE`. Ninguna de las dos pisa a la otra.

**Concurrencia con la edición manual de una abierta — rechazo esperado, no un bug.**

- **El caso:** alguien tiene abierto `ModalDetalleOpComponent` en modo `editar` sobre una
  abierta, y el recálculo escribe esa operación mientras tanto.
- **Al guardar:** `OperacionService.editarOperacion` compara la `base` (`opOriginal`, la fila
  tal como estaba al abrir el modal) contra el documento releído en `CAMPOS_DE_LA_EDICION`
  (`camposQueDifieren`). `tarifaAplicadaCliente`, `tarifaAplicadaChofer` y `valoresNuevos` están
  en esa lista, encuentra la diferencia y **rechaza sin escribir**. Verificado leyendo
  `editarOperacion` y `shared/utils/cierre-op.util.ts` (2026-11-18).
- **Lo que ve el usuario,** en el Swal de error de `ModalDetalleOpComponent.guardarEdicion`, con
  los campos en el orden de `CAMPOS_DE_LA_EDICION` y las etiquetas de `ETIQUETA_CAMPO`:

  > Ha ocurrido un error: Error al guardar la edición: La operación N cambió desde que la abriste
  > (tarifa del cliente, valores). Volvé a abrirla para ver los cambios..

  - Si se re-apuntaron los dos lados, la lista es "tarifa del cliente, tarifa del chofer,
    valores".
  - Si se re-apuntó la referencia y los números no cambiaron, sólo aparece la tarifa.
  - El doble punto final es de hoy: `mensajeOperacionCambio` termina en punto y
    `editarOperacion` agrega otro.
- **Es el comportamiento correcto y sale gratis** de la concurrencia optimista del bloque 2 del
  frente cierre en lote. El usuario vuelve a abrir la operación, ve los valores recalculados y
  repite su edición encima.
- **`listaParaCerrar` no interviene:** es un campo calculado y no se compara. El recálculo la
  dejó en `null`, y la edición la vuelve a calcular con `marcaResultante`.
- **El mismo modal en modo `cerrar`:** `cerrarOperacion` compara la base en
  `CAMPOS_AJENOS_AL_CIERRE`, donde están los mismos tres campos. El rechazo es "Error al cerrar
  la operación: La operación N cambió desde que la abriste (…)".
- **Sobre una cerrada no hace falta repetirlo.** Hay dos caminos y los dos quedan cubiertos:
  - **El editor de InformeOp:** queda cubierto por el bloque 2 (a). `InformeOpService.editar`
    compara `operacionVieja` contra la releída en la misma lista, con el mismo mensaje.
  - **El modal de detalle en `editar`** (documentación de una cerrada, contradicción 4): pasa
    por `editarOperacion` y rechaza igual.

### Servicio de la herramienta — `RecalculoVigenciaService` (bloque 3)

`servicios/operaciones/recalculo-vigencia.service.ts`, al lado de `CierreLoteService`, que es su
molde.

- Inyecta `OperacionService` (el coordinador) y `TarifarioService` (para resolver el linaje).
- No puede vivir en `servicios/tarifario/`: `OperacionService` ya depende de
  `ValoresTarifaService`, y la herramienta en tarifario cerraría el ciclo. La dirección
  operaciones → tarifario es la que ya existe.

```ts
/** Tamaño de TANDA, no límite de la corrida (punto 4). Provisional: sale de la medición. */
static readonly TAMANIO_TANDA = 100;
static readonly FALLAS_CONSECUTIVAS_CORTE = 3;

/** Sin escrituras. Lecturas:
 *  - la consulta del rango;
 *  - el plan por operación en memoria;
 *  - para las cerradas con algún lado a recalcular, una lectura agrupada de sus InformeOp
 *    (DbFirestoreService.consultarPorIn, como CierreLoteService.validar);
 *  - una lectura por InformeLiq de contraparte distinto, para el estado del aviso. */
calcularAlcance(idVersion: string, nivel: NivelTarifa): Promise<AlcanceRecalculo>;

/** Una tanda: las primeras TAMANIO_TANDA del alcance, en serie y por fecha ascendente (abiertas
 *  primero, que sólo tocan su documento, después cerradas), una llamada a
 *  OperacionService.recalcularPorVigencia por operación. Corta a FALLAS_CONSECUTIVAS_CORTE.
 *  Detener entre operación y operación. 'yaAlineada' cuenta como omitida y no suma ni
 *  reinicia la cuenta. */
ejecutarTanda(alcance: AlcanceRecalculo, opciones: OpcionesEjecucionRecalculo): Promise<ResumenTandaRecalculo>;
```

**La herramienta no tiene reglas propias:** si necesita una regla que el coordinador no tiene,
falta en el coordinador (el mismo principio que el lote). Las reglas viven en
`OperacionService.prepararRecalculo` (y la de los InformeOp en
`inconsistenciaInformesRecalculo`), que usan el coordinador y `calcularAlcance`. Para seguir
después de una tanda, el panel **reusa el alcance** que ya tiene, sin las operaciones
procesadas, y vuelve a llamar a `ejecutarTanda` (punto 4, cambiado en el bloque 4).

## Lo que la spec resuelve

Los ocho puntos que la instrucción dejó abiertos, todos decididos.

### 1. Pantallas que hoy usan los getters sin fecha

**Regla general:** "lo actual" es la vigente hoy. Si el linaje tiene una programada, se agrega
una marca "Programada desde dd/mm/aaaa" con acceso a verla. Editar o aumentar siempre encadena
sobre la cabeza.

| Consumidor | Hoy | Propuesta |
|---|---|---|
| `TarifasGeneralComponent` (`tarifaVigente`, `onGuardado`, `onAumentoGuardado`) | La activa: se muestra y se versiona sobre ella | Se muestra `getTarifaGeneralVigenteHoy()` y la marca de la programada. "Editar" y "Aumentar" usan `getTarifaGeneralCabeza()` como anterior y precargan sus valores, y el form dice sobre cuál encadena cuando es la programada |
| `TarifasPersonalizadaComponent`, `TarifasEspecialComponent` (listas) | Las activas | Una fila por linaje con cabeza: valores de la vigente hoy y marca de la programada. Un linaje nuevo cuya única versión es futura aparece con la marca "Rige desde dd/mm/aaaa". `tarifaSeleccionada` para versionar es la cabeza |
| `FichaEntidadComponent` (pestaña Tarifas, `ficha-tarifas.util.ts`) | Las activas, con `vigenteDesde` | Vigente hoy, y "Programada desde" en la fila |
| `TableroAsignacionesComponent`, `CargaAsignacionComponent` (categorías de la General) | La activa | La General vigente a la fecha del tablero o de la carga, que es la de las operaciones que se arman ahí. Hoy da lo mismo; con una programada que agrega una categoría, la columna aparece el día que rige |
| `ModalVehiculoComponent` (categorizar un vehículo) | La activa | Vigente hoy. Una categoría que sólo existe en la programada no se ofrece hasta que rija. Categorizar antes dejaría al vehículo sin candidato de tarifa en las operaciones de hoy |
| `TarifaFormComponent.validadorNombreUnico`, `TarifaEspecialFormComponent.validadorNombreUnico` | Las activas | Las cabezas: el nombre identifica al linaje, programadas incluidas. Sin cambio de comportamiento |
| `TarifarioService.crearTarifa` (unicidad de la General) | La activa | `getTarifaGeneralCabeza()`. Sin cambio de comportamiento |
| **`TarifaEspecialFormComponent.general`** (categorías candidatas, `tieneKm` y valores por defecto de `kmDistancia`, que se **copian** a la Especial) | La activa | **La General vigente a la `vigenciaDesde` de la Especial que se está cargando** (decisión 19, ver abajo) |

**"Duplicar" en Personalizada y Especial (decisión 22):** la plantilla es la versión que se está
viendo en el viewer, la vigente hoy o la programada según el botón "Ver la programada". Duplicar
no encadena: crea un linaje nuevo, y lo que se espera copiar es lo que está en pantalla.

**`TarifaEspecialFormComponent`: la General vigente a la fecha de la Especial.**

- **Motivo:**
  - lo que se copia de la General queda en la Especial para siempre (B3);
  - incluye `kmDistancia`, que alimenta el adicional por km;
  - así, un valor por defecto equivocado se vuelve un precio equivocado permanente.
- **Forma: la fecha se pide primero y gobierna los candidatos.**
  - El form se reordena: `vigenciaDesde` va arriba de todo. Vacía, cuenta como hoy, y es
    obligatoria de llenar en este form una vez que el input es visible.
  - Los candidatos (`calcularGruposCandidatos`, `tieneKm`, los valores por defecto de
    `kmDistancia`) salen de `getTarifaGeneralVigente(vigenciaDesde)`.
- **Si la fecha cambia y la General que rige en la fecha nueva es otra:**
  - **sin valores cargados por el usuario:** rearma los candidatos sin preguntar;
  - **con valores cargados:** avisa (qué General regía antes y cuál rige ahora) y pide
    confirmación antes de rearmar, que descarta lo cargado. Si no confirma, la fecha vuelve a la
    anterior.
- **Sin General vigente a esa fecha:** el mismo aviso que hoy da sin General, y el form no se
  arma.
- **Descartada, la alternativa barata** (usar la vigente hoy y avisar si hay una programada):
  seguía copiando los valores de una General que puede no ser la que rige en la fecha de la
  Especial, que es justo el error permanente que se quiere evitar.

### 2. Operaciones que apuntan a una versión con intervalo vacío

**Datos de demo (2026-11-18):**

- **En los linajes:** ningún hijo tiene `vigenciaDesde` anterior ni igual a la de su padre;
  ninguna inactiva tiene `fechaActualizacion < vigenciaDesde`; hay cero bifurcaciones, cero
  versiones con intervalo vacío, cero `vigenciaDesde` futuras y una sola General activa. Hay
  ocho raíces aparentes en `tarifas` y cinco en `tarifasEspeciales`: son linajes distintos,
  incluidos los dados de baja.
- **En las operaciones:** ninguna de las 3648 referencia una versión de intervalo vacío.

**No hace falta un tratamiento especial: la regla ya lo cubre.**

- **Si la versión de `op.fecha` es una sola:** como la referenciada (la vacía) nunca rige, es
  otra, y la operación se re-apunta a la que rige.
- **Si hay dos** (el solapamiento que deja un retrodatado, A3): `'linajeAmbiguo'`, excluida e
  informada, sin adivinar cuál.

**Lo que queda para la migración:** en Vantruck no se sabe. Va al checklist de
`migracion-vantruck` (punto 8) la consulta de A5 sobre `pf-logistics`, que se corre el día del
corte; no ahora.

### 3. Operación no calculable

**Motivo de exclusión `'noCalculable'`, nunca una escritura.** Se detecta en dos lugares:

- **En el alcance:** el cálculo en seco de `calcularAlcance` da `valoresNuevos === null`, o
  `errores` no vacío, o `refReapuntada` devuelve `null` (sección o categoría ausente o
  renombrada en la versión nueva).
- **En el coordinador, de nuevo:** el mismo chequeo sobre lo releído, antes de armar. Así
  `ComisionVentaFactoryService.escriturasEdicion` nunca recibe un `valoresNuevos` nulo.

**La causa más común** de `calcularCierre` en `null` sin error es la versión vieja fuera de
memoria. El listener de `TarifarioService` trae todas las versiones (A1), así que en la práctica
es una versión borrada a mano. Igual se trata como motivo y no como excepción.

### 4. Tope y pausa — el tope es tamaño de tanda

**Decisión: el tope es tamaño de TANDA, no límite de la corrida.**

- **El alcance** se calcula y se muestra entero, sin tope.
- **"Ejecutar"** corre la primera tanda (`TAMANIO_TANDA` = 100, fijado por la medición de abajo).
- **Al terminar una tanda con operaciones pendientes,** el panel no se cierra y ofrece
  "Continuar con las siguientes N". **Reusa el alcance** que ya leyó, descontando las
  operaciones procesadas (`alcanceRestante`: recalculadas, con falla u omitidas; las sin
  procesar de una tanda detenida siguen pendientes), y corre la tanda siguiente sin pedir que se
  vuelva a seleccionar nada. Al lado, **"Recalcular el alcance"** lo vuelve a leer a pedido.
- **Por qué reusar y no recalcular (cambio del bloque 4, 2026-11-19):** la frescura no compra
  nada, porque la autoridad es el coordinador: relee cada operación y rechaza u omite si algo
  cambió, así que un alcance con minutos encima no puede producir una escritura equivocada. Y
  recalcularlo cuesta el rango entero otra vez. **Medido en demo** (lecturas de un alcance de la
  General, una por documento): desde el 19/10/2026, 331 (284 del rango, 36 de InformeOp, 11 de
  comisiones); desde el 01/08/2026, **1.923** (1.454 del rango —incluye 460 liquidadas, porque el
  rango no tiene tope—, 418 de InformeOp, 5 de InformeLiq, 46 de comisiones). Recalcularlo en
  cada tanda llevaba esa aplicación a unas 9.600 lecturas.
- **Motivo:** cinco ejecuciones manuales para un aumento de la General es mal producto. Una
  General retrodatada un mes alcanza unas 500 operaciones (agosto de 2026 en demo: 508).
- **Pausa entre operaciones:** ninguna, salvo que la medición la pida.
- **Dato preliminar, no la medición (2026-11-19, TASA-GBA en demo, 10 operaciones):** por los
  timestamps del Registro, unos 0,19 s por abierta y 0,28 s por cerrada, en serie. A ese ritmo,
  una tanda de 100 cerradas ronda los 30 s, lejos de los dos minutos del criterio. La medición
  que fija `TAMANIO_TANDA` sigue siendo la del escenario de la General (desde el 24/11).

**Costo por operación, con la entrada única de log del punto 5:**

| | Cierre | Recálculo de una cerrada |
|---|---|---|
| Lecturas en la transacción | La operación | La operación y los dos InformeOp |
| Escrituras | Operación, el par de InformeOp, `resumenesOp`, `comisionesVenta` y un log | Las mismas, más el delta del InformeLiq de la contraparte (si está en uno) y **un** log |
| Lecturas fuera de la transacción por el log | Ninguna (CERRAR no está en `ACCIONES_CON_DIFF`) | **Ninguna**: el EDITAR lleva `anterior` explícito, la operación releída |

**Por qué hay que medir de nuevo:** la transacción lee tres documentos en vez de uno, y escribe
algo más que un cierre. La contención sobre `general_AAAA_MM` es la misma que la del cierre, que
ya se midió.

**Medición (bloque 3):**

- En demo, 100 abiertas y 100 cerradas del generador, con fecha posterior a la `vigenciaDesde` de
  la cabeza (la guarda impide retrodatar más atrás, así que las 200 operaciones de marzo no
  sirven), y una versión nueva de la General.
- El tamaño de tanda sale de esa medición. **Criterio:** una tanda tiene que durar como mucho
  unos dos minutos, para que Detener y el progreso sigan siendo útiles.

**Resultado de la medición (2026-11-24, demo, con el panel; `TAMANIO_TANDA = 100` definitivo):**

- **Escenario:** 209 operaciones del generador del 21/11 al 24/11 —120 abiertas y 89 cerradas—
  y una versión de la General desde el 21/11 (`WSBRYDHWz2dQEMxAXPbh`, punto 8). Tiempos sacados
  del `registroLog`: 209 EDITAR "Recálculo por vigencia: General desde 21/11/2026", uno por
  operación, un solo usuario y ningún ERROR.

| Tanda | Operaciones | Duración | Por operación |
|---|---|---|---|
| 1 | 100 abiertas | 20,8 s | abierta: promedio 0,21 s, mediana 0,17 s, máximo 1,16 s |
| 2 (cortada con Detener) | 27: 20 abiertas y 7 cerradas | 5,8 s | abierta 0,18 s; cerrada 0,35 s de promedio |
| 3 ("Continuar") | 82 cerradas | 40,8 s | cerrada: promedio 0,50 s, mediana 0,35 s, p90 1,01 s, máximo 1,19 s |

- **Decide:** 100 por tanda. Una tanda de abiertas tarda unos 20 s; una de cerradas, unos 50 s
  con el promedio medido, y el peor caso (todas al máximo) queda en unos 2 minutos, justo en el
  límite del criterio. **No hace falta pausa entre operaciones:** ninguna falla, y la serie con
  `await` ya es el ritmo que aguantan los documentos compartidos.
- **"Continuar" reusó el alcance:** la tanda 3 procesó exactamente las 82 que quedaban
  (209 − 100 − 27), sin repetir ninguna.
- **El 10 % de cerradas que llega a 1 s no depende del contenido de la operación.** Las 20 con
  comisiones y las 68 sin ellas tienen la misma distribución, y ninguna tenía la contraparte en
  liquidación. La explicación más probable es la **contención sobre el documento compartido**:
  todas las cerradas del mismo mes incrementan el mismo documento general de `resumenesOp`, y a
  0,35–0,50 s por operación son dos o tres escrituras por segundo sobre un mismo documento, por
  encima del límite blando de Firestore. Los reintentos por contención dan picos sueltos sin
  correlación con el contenido. Encaja con los 0,62 s por operación (p50 entre cierres) del
  cierre en lote, que escribe los mismos resúmenes (`docs/disenos/cierre-en-lote.md`,
  "Medición de contención"). Los reintentos no dejan rastro en los datos, así que no está
  probado.
- **Consecuencias:** no subir la tanda por encima de 100, porque el problema empeora con más
  escrituras por segundo sobre el mismo documento. Si los picos alguna vez se vuelven fallas, la
  palanca es el resumen compartido, no el recálculo.
- **Alcance de la medición:** es sobre la conexión de Nico contra demo. Con 100 cerradas el peor
  caso queda en el límite de dos minutos, así que la primera vez que lo corra el usuario real
  conviene mirar el tiempo por operación; bajar a 50 es cambiar una constante
  (`RecalculoVigenciaService.TAMANIO_TANDA`).

### 5. Entradas de log — una por operación

**Decisión: UNA entrada por operación.** EDITAR sobre `operaciones` / `idOperacion`.

- **Texto fijo** (`textoLogRecalculo`): "Recálculo por vigencia: <nombre de la tarifa> desde
  dd/mm/aaaa". Igual en la abierta y en la cerrada, así el Registro muestra una entrada por
  operación recalculada sin importar su estado.
- **Ninguna entrada por la corrida ni por la tanda.**
- **Sin acción nueva:** EDITAR con texto, como el lote con CERRAR.
- **Cada falla:** un ERROR, por `registrarError`.

**Cómo, sin romper la promesa del bloque 2:** un parámetro de política de log en
`InformeOpService.armarEscriturasEdicion`, con el default igual al comportamiento de hoy:

```ts
type PoliticaLogEdicion =
  | 'porPieza'                                   // default: EDITAR de la operación, de cada InformeOp
                                                 // escrito y del InformeLiq de la contraparte (hoy)
  | { unaEntrada: { anterior: Operacion } };     // un solo EDITAR de la operación, con `anterior`
                                                 // explícito (sin getById)
```

La promesa del bloque 2 es sobre el comportamiento del gesto manual, no sobre la firma del
armador. El gesto manual sigue con `'porPieza'`.

**Motivo, que no es volumen del Registro sino costo:**

- Cada EDITAR sin `anterior` explícito se paga con una `getById` fuera de la transacción
  (`ACCIONES_CON_DIFF`, `LogRegistroService.agregarAlBatch`).
- Cuatro entradas por operación serían tres lecturas y tres escrituras extra por operación.
- En una corrida de 500, eso supera lo que escribe el recálculo mismo.
- Con una entrada y `anterior` explícito (`agregarAlBatch` ya lo acepta, como lo usa
  `TarifarioService.versionarEnTransaccion`), el log cuesta una escritura y ninguna lectura.

### 6. Permisos

Confirmado leyendo `firestore.rules` (`moduloDe`, `permitido`): `admin` tiene las cuatro
acciones en todos los módulos que escribe el recálculo.

| Colección | Módulo |
|---|---|
| `operaciones` | `operaciones` |
| `informesOp` | `informesOp` |
| `resumenesOp` | `resumenes` |
| `comisionesVenta` | `comisiones` |
| `informesLiq` | `finanzas` |
| `registroLog` | `logs` (crear) |
| `tarifas`, `tarifasEspeciales` | `tarifas` |

**Sin cambios en `firestore.rules`, `matriz-esperada.json` ni `PermisosService.matrizBase`.**

- **El panel se gatea con `tarifas.editar`,** el mismo permiso que versionar. En
  `PermisosService.matrizBase.tarifas`, sólo `dev` y `admin` tienen `editar`.
- **Brecha aceptada, del mismo tipo que la de la marca del lote:** la UI pide `tarifas.editar`,
  y las reglas evalúan cada escritura por su colección. Un rol con `tarifas.editar` y sin
  `operaciones.editar` no existe hoy.

### 7. Nombres y ubicación

| Pieza | Nombre | Archivo |
|---|---|---|
| Util de vigencia (agregados) | `linajeDe`, `cabezaDelLinaje`, `versionDelLinajeEnFecha`, `minimaVigenciaNueva`, `rechazoVigenciaNueva`, `esProgramada` | `shared/utils/vigencia-tarifa.util.ts` (+ `.spec.ts` nuevo) |
| Util del recálculo | `planDeLados`, `refReapuntada`, `ladoLibre`, `componerValores`, `textoLogRecalculo`, etiquetas de motivos y avisos | `shared/utils/recalculo-vigencia.util.ts` (+ spec) |
| Tipos | Ver "Contratos" | `interfaces/recalculo-vigencia.ts` |
| Tipos de la edición de InformeOp (se mudan del componente) | `ResultadoEdicionInformeOp`, `ResultadoContraparteEdicion`, `EntradaEdicionInformeOp`, `PoliticaLogEdicion` | `interfaces/edicion-informe-op.ts` |
| Cálculo de la edición de InformeOp | `EdicionInformeOpService.calcular` | `servicios/informes-op/edicion-informe-op.service.ts` |
| Coordinador por operación | `OperacionService.recalcularPorVigencia` | `servicios/operaciones/operacion.service.ts` |
| Herramienta | `RecalculoVigenciaService` | **`servicios/operaciones/recalculo-vigencia.service.ts`** |
| Panel | `ModalRecalculoVigenciaComponent` (modal, sin ruta, como el del lote) | `raiz/tarifas/modal-recalculo-vigencia/` |

**Revisión de ubicaciones por ciclos de inyección (2026-11-18):**

- **`RecalculoVigenciaService`:** en `servicios/operaciones/`, al lado de `CierreLoteService`
  (decidido en el chat).
- **Lo único que queda en `tarifario/`** son los getters nuevos de `TarifarioService`. No
  inyectan nada nuevo: siguen con `DbFirestoreService`, `LogRegistroService` y
  `SesionInvalidaService`.
- **`EdicionInformeOpService` (`informes-op/`)** inyecta `ValoresTarifaService`,
  `ValoresOpClienteService` y `ValoresOpChoferService`. Ninguno de esos tres depende de
  Informes ni de Operaciones: `ValoresTarifaService` usa `TarifarioService` y `ChoferService`,
  y `ChoferService` no depende de Operaciones. Sin ciclo.
- **`InformeOpService` suma `InformeLiqFactoryService`** (bloque 2 d), que no inyecta nada. Sin
  ciclo. `InformeLiqService` ya inyecta `InformeOpService`, y esta dirección no se invierte.
- **El modal sigue en `raiz/tarifas/`:** el gesto arranca ahí (al guardar una versión y desde la
  pantalla de la tarifa), y consume un servicio de `servicios/`, que es raíz.

**"Vigencia" y no "tarifa"** en los nombres, porque `RecalculoResumenesService` y
`RecalculoComisionesService` ya existen y recalculan otra cosa.

### 8. Correcciones de documentación que el frente deja para su cierre

**Aplicadas el 2026-11-24, en el cierre del frente.** Además de esta lista, el cierre registró en
CLAUDE.md la deuda del editor de InformeOp que pisa un cambio concurrente de
`observacionInforme` (bloque 2, "Qué cambia"), corrigió la skill `ficha-entidad` (los getters
sin fecha que ya no existen) y la entrada de comparaciones de rol de `botones-y-permisos`, y
puso la nota "Superada" también en esta auditoría del frente.

- **CLAUDE.md:**
  - **"Deuda abierta", entrada "Herramienta de recálculo de tarifas":** sale, porque este frente
    la salda. Su afirmación "`RefTarifaAplicada` queda congelada al cerrar" es falsa
    (contradicción 1): se congela en el alta. El requisito de la marca queda cumplido por la
    decisión 11.
  - **"Coordinadores cerrarOperacion / editarOperacion", párrafo de las listas de
    `cierre-op.util.ts`:** suma `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`, la lista de lo que escribe
    la edición de un InformeOp (escritura parcial, bloque 2), con su regla ("si el editor gana
    un campo, va acá") y que `CamposSinClasificar` no la cubre. La deuda "El cierre escribe
    campos que no posee" puede citar este gesto como el segundo coordinador que ya escribe sólo
    lo suyo.
  - **"Sistema de tarifas":** "elegida antes del alta y congelada" pasa a decir que la mueve sólo
    el recálculo por vigencia. Se agregan los tres conceptos, la guarda de fecha y que el
    recálculo alinea el linaje desde una fecha.
  - **"Deuda abierta", entradas nuevas:**
    - **"Corregir la cabeza del linaje":** con la consecuencia (los días entre el inicio de la
      cabeza y la corrección conservan los valores equivocados) y por qué se descartó la fecha
      igual (0.7).
    - **"Cancelar una versión programada":** con el dato de que devolverle `activo: true` a la
      anterior no alcanza, porque `finConSucesoras` la sigue terminando en la programada. Es
      cambio de modelo (0.8).
    - **Contradicción 4 como defecto:** editar la documentación de una cerrada reescribe
      `valoresNuevos` sin tocar InformeOp, `resumenesOp` ni `comisionesVenta`, y el único
      detector es el aviso `'otroLadoDesfasado'` del recálculo (0.5).
- **Contradicción 3, como aclaración y no como corrección,** en CLAUDE.md ("Sistema de tarifas")
  y en la skill `modulo-tarifas`:
  - "parche" es correcto a nivel del tarifario: la Especial toma un subconjunto de las
    categorías de la General y les cambia el valor;
  - lo que hay que dejar dicho es que no hay derivación en el cálculo y que los aumentos de cada
    tarifa son independientes por diseño;
  - una operación cuya categoría no está en la Especial toma la General si la entidad tiene ese
    nivel habilitado.
- **Skill `migracion-vantruck`:**
  - **"Deuda abierta — herramienta de recálculo de tarifas":** sale, por lo mismo; tiene la
    misma afirmación falsa.
  - **Contradicción 2:** "el modelo nuevo resuelve la tarifa por la fecha de la operación" vale
    sólo para la elección. Desaparece junto con esa sección.
  - **Contradicción 6:** en "Restricción — operaciones abiertas al corte con `valoresNuevos`
    desfasado", "las versiones son append-only" vale para los valores. El documento anterior sí
    cambia (`activo`, `fechaActualizacion`).
  - **Agregado:** la consulta de A5 (raíces, bifurcaciones, retrodatados, versiones de
    intervalo vacío) sobre `pf-logistics` en el checklist del corte (punto 2), y que el
    recálculo existe y es la herramienta para las abiertas desfasadas por una General.
  - **Agregado al checklist del corte — la referencia de los InformeOp:** sobre los datos
    migrados de `pf-logistics`, confirmar que el `datosOperacion.tarifaAplicada` de cada
    InformeOp no anulado coincide con la `tarifaAplicada*` del lado correspondiente de su
    operación (`tarifaAplicadaCliente` para el InformeOp del cliente, `tarifaAplicadaChofer`
    para el de chofer o proveedor). El frente se apoya en eso: desde el bloque 2,
    `EdicionInformeOpService.calcular` toma la referencia de la operación y no del InformeOp
    (0.3). En demo coinciden los 6686 (relevado el 2026-11-19), y el código no tiene ningún
    camino que cambie la referencia de una operación cerrada. **Si en producción alguno
    difiere, hay que entender por qué antes de editarlo o recalcularlo:** cualquiera de los dos
    gestos le reescribiría la referencia del InformeOp con la de la operación.
- **Contradicción 4 — `docs/auditorias/cierre-de-operacion.md`, B1:** dice que con la operación
  cerrada el modal edita "sólo la documentación". Es una auditoría: no se edita el cuerpo, lleva
  una nota "Superada" con la forma de `docs/README.md`. El defecto va a la "Deuda abierta" (arriba).
- **Comentarios de código** (se corrigen en el bloque que toca cada camino):
  - **Contradicción 6, bloque 1:** el JSDoc de `TarifaFactoryService.nuevaVersion` dice "fecha
    de vigencia hoy" y no contempla el override.
  - **Contradicción 7, bloque 1:** `ValoresTarifaService.valoresEventual` dice que "alta,
    cierre y restaurar dan lo mismo aunque la General cambie después".
  - **Bloque 3, el que la re-apunta:** el encabezado de `interfaces/ref-tarifa-aplicada.ts`
    dice que la referencia "NO se vuelve a resolver".
  - **Bloque 2, que agrega la política:** el JSDoc de `armarEscriturasEdicion`.
- **Skill `modulo-tarifas`:**
  - "Motor" y la descripción de la vigencia: los tres conceptos, la guarda, la baja de una
    programada, el recálculo y el criterio del frente;
  - "Deuda abierta": corregir la cabeza y cancelar una programada.
  - **"Deuda abierta", datos de demo:** el 2026-11-18, para probar el bloque 1b, se cargaron dos
    versiones programadas desde el 01/12/2026 sobre Gemez SA, las dos con un aumento del 10 %
    sobre su anterior: la Personalizada "x Km" (`1JVbjTUqlAZE0eBVpzmo`) y la Especial de cliente
    "Gemez" (`r65JjOhA1FvQkQU4NPJS`). Desde el 01/12 los precios de Gemez SA suben en demo:
    cualquier prueba posterior sobre ese cliente da otros números. (La General programada desde
    el 20/11/2026, `Ho1Xfbo2KylWR7aehlYJ`, se cargó el mismo día con los valores idénticos a los
    de su anterior: no cambia nada cuando rige.)
  - **"Deuda abierta", datos de demo (bloque 4):** el 2026-11-19, para probar el panel, se cargó
    con `admin` desde "Aumentar %" una versión de la Personalizada "TASA-GBA" de TASA Logistica SA
    (`oTcp7VcuMBA2wTLjfK4s`, sobre `PqnWDp5r0PzhNcj19pDw`): aumento único del 10 %, redondeo a
    miles, **vigente desde el 20/09/2026**, y se recalcularon con el panel sus 10 operaciones
    alcanzadas (abiertas 3159, 3413, 3421, 3467, 3609; cerradas 3081, 3090, 3091, 3156, 3177),
    en los dos lados. Desde el 20/09 los precios de TASA Logistica están un 10 % arriba en demo,
    con sus InformeOp y resúmenes; la 3159 perdió su marca de "lista para cerrar" (decisión 11).
    Sin vendedores: no tocó comisiones.
  - **"Deuda abierta", datos de demo (medición del punto 4):** el 2026-11-24 se cargó una versión
    de la **General** (`WSBRYDHWz2dQEMxAXPbh`, sobre `Ho1Xfbo2KylWR7aehlYJ`): aumento del **1 %**,
    **vigente desde el 21/11/2026**, y se recalcularon con el panel las **209 operaciones** del
    generador del 21/11 al 24/11 (120 abiertas, 89 cerradas). **Por qué 1 % y no valores
    idénticos, como planeaba la spec:** con valores idénticos los deltas de resúmenes y
    comisiones dan cero y la medición habría dado un piso, no el costo real de la superficie de
    escritura. **Costo asumido:** esas 209 operaciones y sus agregados (InformeOp, `resumenesOp`,
    `comisionesVenta`) quedaron un 1 % más altos en demo desde el 21/11, y toda operación nueva
    de esas fechas con la General toma la versión del 1 %.
- **Skill `modulo-operaciones`:**
  - en la tabla de escritores de la marca, la fila del recálculo ya no está "sin portar";
  - el recálculo por vigencia es el segundo escritor de `tarifaAplicada*` después del alta, y el
    primero de `datosOperacion.tarifaAplicada` de un InformeOp después de su creación (0.3);
  - el camino de la cerrada es transaccional (bloque 2).
- **`docs/disenos/cierre-en-lote.md`, tabla "Escritores de `valoresNuevos` sobre una abierta":**
  la fila de la herramienta de recálculo pasa de "sin portar" a implementada. Es la única
  edición a una spec cerrada, como nota fechada.

## Bloques de implementación

Cada bloque deja el código compilando y pasa los cuatro pasos del hook. Cada uno actualiza en el
mismo bloque los comentarios de código que invalida; la documentación (CLAUDE.md, skills) va al
cierre del frente (punto 8).

### Bloque 1 — Vigencia

**Archivos:**

- `shared/utils/vigencia-tarifa.util.ts` y su `.spec.ts` (nuevo);
- `servicios/tarifario/tarifario.service.ts`: getters, guarda en `versionarEnTransaccion`,
  rechazo de la baja de una programada en `darDeBajaEnTransaccion`;
- `servicios/tarifario/tarifa-factory.service.ts` y `tarifa-especial-factory.service.ts`: sólo
  los JSDoc (contradicción 6);
- `servicios/tarifario/valores-tarifa.service.ts`: sólo el comentario de `valoresEventual`
  (contradicción 7);
- los consumidores del punto 1: `raiz/tarifas/tarifas-general`, `tarifas-personalizada`,
  `tarifas-especial`, `tarifa-form`, `tarifa-aumento`, `tarifa-especial-form`,
  `tarifa-especial-aumento` (el `min` y el validador), `shared/ficha-entidad/` (componente y
  `ficha-tarifas.util.ts`), `raiz/operaciones/tablero-asignaciones`,
  `raiz/operaciones/carga-asignacion` y `raiz/choferes/modal-vehiculo`.

**Granularidad: dos sub-bloques que compilan por separado.**

- **1a — sin cambio de comportamiento.**
  1. El util nuevo y su spec.
  2. Los getters nuevos (`…Cabeza`, `…VigenteHoy`, `getLinaje`).
  3. `fecha` obligatoria.
  4. Cada consumidor sin fecha pasa a `…Cabeza()`, que devuelve exactamente lo de hoy.
  5. Las dos guardas del bloque:
     - la de fecha, con el `min`;
     - el rechazo de la baja de una cabeza programada (0.8). No es un consumidor: es la otra
       guarda del mismo bloque, y las dos se verifican juntas en demo.

  Compila, y el único efecto visible son las dos guardas.
- **1b — un consumidor por vez, de `…Cabeza()` al concepto del punto 1.** Cada cambio es chico y
  se puede revisar solo. El orden va de menor a mayor consecuencia:
  1. validadores de nombre y `crearTarifa` (quedan en cabeza, sin cambio);
  2. ficha;
  3. modal de vehículo;
  4. tablero y carga;
  5. las tres pantallas de Tarifas;
  6. `TarifaEspecialFormComponent`, con la fecha primero y los candidatos que dependen de ella
     (punto 1).

**Qué queda igual:** el cálculo de toda operación (los callers con fecha no cambian), el input
de `vigenciaDesde` sólo para `dev` (0.6), y lo que muestra cada pantalla mientras no haya una
versión programada.

**En el form de la Especial, antes del bloque 4:** el input sigue siendo sólo de `dev`. Para el
`admin`, la fecha es hoy y los candidatos salen de la General vigente hoy, que es lo mismo que
da hoy salvo con una programada.

**Verificación:**

- el spec del util;
- el hook;
- a mano en demo, con `dev` (el único que ve el input en este bloque):
  - cargar una versión con `vigenciaDesde` igual a la de la cabeza → rechazo;
  - cargar una versión con `vigenciaDesde` futura → las pantallas muestran la vigente hoy con
    la marca de la programada;
  - "Editar" ofrece encadenar sobre la programada;
  - la operación nueva de hoy elige la vigente hoy;
  - dar de baja la programada → rechazo;
  - en el form de la Especial, cambiar la fecha a una en la que rige la programada → los
    candidatos se rearman, sin preguntar si no hay valores cargados y con confirmación si los
    hay.

**Hueco de verificación del bloque 1b.** Los tres consumidores de la General
(`ModalVehiculoComponent`, `TableroAsignacionesComponent` y `CargaAsignacionComponent`) quedan
verificados por lectura de código y por el hook, no en pantalla. Motivo: la única salida limpia
en demo es una programada con valores idénticos a los de su anterior (una programada no se puede
cancelar, 0.8), y con valores idénticos las dos versiones tienen las mismas categorías, así que
no hay nada que observar. Ver "una categoría que sólo existe en la programada" exige dejarle a
la General una categoría nueva desde esa fecha: las dos cosas son incompatibles.

**Verificación con fecha puesta:** el 01/12/2026, cuando rijan las dos programadas de Gemez SA
(punto 8, datos de demo), las pantallas Personalizada y Especial y la ficha de Gemez SA tienen
que mostrar la versión nueva como vigente hoy, y la marca "Programada desde" tiene que
desaparecer. Lo mismo con la General el 20/11/2026.

**Pedir autorización antes de cada escritura en demo** que no sea un gesto de la app.

### Bloque 2 — Endurecer el camino de escritura de una operación cerrada

**Archivos:**

- `servicios/informes-op/informe-op.service.ts`;
- `servicios/informes-op/edicion-informe-op.service.ts` (nuevo);
- `interfaces/edicion-informe-op.ts` (nuevo: los tipos salen del componente);
- `shared/modales/informe-op-editor/informe-op-editor.component.ts`;
- `servicios/informes-liq/informe-liq.service.ts` y `informe-liq-factory.service.ts`;
- `raiz/liquidacion/informe-op-listado/` y `shared/modales/informe-liq-nuevo-detalle/`, sólo
  por el import de los tipos.

**(e) primero, porque los demás lo usan — el cálculo fuera del componente.**

- **`EdicionInformeOpService.calcular(entrada): ResultadoEdicionInformeOp | { error: string }`**
  es el cuerpo de `InformeOpEditorComponent.confirmar` desde `calcularCierre` en adelante.
  Recibe `EntradaEdicionInformeOp`:
  - `operacionVieja`;
  - `operacionEditada`, ya con los cambios del form o con las referencias re-apuntadas;
  - `ladoEditado`;
  - `informeEditado`;
  - `contraparte`, el InformeOp con su `estado`, o `null`;
  - `ladosConservados`.
- **Qué hace:**
  1. corre `calcularCierre` sobre un clon;
  2. repone en `valoresNuevos` los lados conservados (`componerValores`). En el camino manual,
     `ladosConservados` es el lado de la contraparte si no está `'activo'`, que es exactamente
     la reposición de hoy;
  3. arma los valores de los InformeOp (`ValoresOpClienteService` / `ValoresOpChoferService`);
  4. arma `datosOperacion` con la `tarifaAplicada` del lado tomada de `operacionEditada` (0.3).
     En el camino manual da lo mismo que hoy, porque la referencia no cambió;
  5. decide `sync` según el estado de la contraparte.
- **El componente** conserva la validación del form y llama al servicio. Con un error, muestra
  el mismo Swal de hoy.
- **Molde: un servicio, no un factory.** Necesita el motor y los servicios de valores, y
  CLAUDE.md prohíbe que un factory inyecte servicios.

**(c) `armarEscriturasEdicion` dentro del `try`.**

- En `InformeOpService.editar`, el armado entra al `try`: una excepción de un factory (por
  ejemplo, `valoresNuevos` nulo en `ResumenOpFactoryService` o `ComisionVentaFactoryService`)
  vuelve como `Resultado` y pasa por `registrarError`.
- `InformeLiqService.editarInformeOp` ya lo tenía adentro y no cambia.

**(d) El delta de `totalContraParte`, en un lugar compartido.**

- **`ResultadoContraparteEdicion` suma dos campos:** `idInfLiq: string | null` y `montoPrevio:
  number`. Los completa quien conoce la contraparte releída: el editor en el camino manual, la
  transacción en el del recálculo.
- **`armarEscriturasEdicion` arma la escritura** cuando `sync === 'soloMonto'`, hay `idInfLiq` y
  el delta no es cero. Usa `InformeLiqFactoryService.escrituraDeltaContraParte(idInfLiq,
  delta)`: `'valores.totalContraParte': increment(delta)`, `'actualizar'`, sin leer el
  InformeLiq.
- **Con la política `'porPieza'`** lleva su EDITAR, con el texto que hoy usa
  `editarInformeOp`. **Con `unaEntrada`,** no lleva ninguno (punto 5).
- **`InformeLiqService.editarInformeOp` pierde su parte 2,** que hacía lo mismo con un valor
  absoluto leído fuera de la transacción, porque ahora la hace el armador que reusa. La parte 1
  (su propio InformeLiq) queda igual.
- **Por qué `increment` y no relectura:** muchas operaciones de una corrida caen en el mismo
  InformeLiq de contraparte. Leerlo en cada transacción las serializaría contra cualquier gesto
  de Liquidación sobre ese informe.
- **Se corrige en cualquier estado del InformeLiq** (decisión 9).

**(f) Política de log en `armarEscriturasEdicion`.**

- Parámetro `politica: PoliticaLogEdicion = 'porPieza'` (punto 5).
  - **Con `'porPieza'`:** los mismos EDITAR de hoy, más el del delta de (d).
  - **Con `unaEntrada`:** un solo EDITAR de la operación, con el `anterior` que recibe.
- **Callers:** `editar` y `editarInformeOp` usan el default; sólo
  `OperacionService.recalcularPorVigencia` (bloque 3) pasa `unaEntrada`.

**(a) Transacción con relectura y control de concurrencia en `InformeOpService.editar`.**

- Pasa de `commitBatch` a `commitEnTransaccion`. **Dentro:**
  - relee la operación y los dos InformeOp (`InformeOpService.leerEnTransaccion`, que ya
    existe);
  - compara `operacionVieja` contra la operación releída en `CAMPOS_DE_LA_EDICION`
    (`camposQueDifieren`, como `editarOperacion`); si difiere, rechaza con
    `mensajeOperacionCambio`;
  - escribe la operación con `CAMPOS_TOMADOS_DEL_DOCUMENTO` tomados de la releída
    (`tomarDelDocumento`). Así un cambio concurrente de `estado` (un borrador nuevo) no se pisa.
- **Cómo quedó implementado (decisión del 2026-11-19): escritura parcial, no `tomarDelDocumento`.**
  Las listas de `cierre-op.util.ts` están clasificadas para `editarOperacion`, y
  `listaParaCerrar` (en `CAMPOS_CALCULADOS_EN_LA_EDICION`) se habría reescrito desde la copia
  del editor; `CamposSinClasificar` no cubre este gesto, así que un campo futuro caería igual.
  `armarEscriturasEdicion` escribe la operación con `'actualizar'` y sólo
  `CAMPOS_DE_LA_EDICION_DE_INFORME_OP` (lista propia en `cierre-op.util.ts`, con
  `satisfies readonly CampoDeLaEdicion[]`: un campo escrito que no se compare no compila). La
  comparación contra la base sigue siendo `CAMPOS_DE_LA_EDICION` entero (lo escrito más lo que
  el cálculo lee). `editarInformeOp`, que usa el mismo armador, también pasa a escritura
  parcial. Los EDITAR toman su `anterior` de lo releído: ningún `getById` en la transacción.
- **El `montoPrevio` del delta sale siempre de una lectura al guardar**
  (`InformeOpService.conContraparteReleida`): en `editar`, de la relectura de la transacción;
  en `editarInformeOp`, de una lectura del InformeOp de la contraparte al guardar. El que
  completa `calcular` con la contraparte que recibe es exacto en el recálculo (le pasan la
  releída) y en los caminos manuales se sobrescribe: un `increment` con un monto viejo
  quedaría mal para siempre.
- **Por qué no alcanza la ventana del editor abierto:** el JSDoc de `editarInformeOp` acepta que
  la ventana de carrera es la del editor abierto. Eso vale para una persona con un modal, no
  para una herramienta que procesa cientos de operaciones en serie.
- **El armado se vuelve a correr en cada intento.** Es puro salvo la lectura de `getById` del
  diff de los logs EDITAR con `'porPieza'`, que queda fuera de la transacción: es informativa,
  el mismo precedente que `editarOperacion`.

**(b) Guardas de estado dentro de `InformeOpService.editar` (el gesto manual)**, sobre lo
releído:

- operación con ciclo `'cerrada'`;
- InformeOp editado en `'activo'`, sin `idInfLiq` y sin `bloqueadoPorContraparte`. Es la misma
  compuerta que el lápiz de `InformeOpListadoComponent`, y tiene sentido para el gesto manual
  porque expone `km` y acompañantes (0.4). El recálculo no pasa por `editar` y no la hereda;
- contraparte: el `sync` del resultado tiene que corresponder a su estado releído (`'completo'`
  ⇔ `'activo'`, `'soloMonto'` ⇔ `'proforma'` / `'liquidado'`, `null` ⇔ `'anulado'`). Si la
  contraparte cambió de estado desde que se armó el resultado, rechaza en vez de escribirla con
  un modo que ya no le corresponde.

**Qué queda igual en el gesto manual:**

- lo que el usuario ve en el editor;
- los valores que se escriben;
- qué InformeOp se escriben y cómo;
- los logs de operación e InformeOp (política `'porPieza'`);
- `editarInformeOp` para un InformeOp dentro de un InformeLiq.

**Qué cambia:**

- **Rechazos nuevos ante una edición concurrente:** antes pisaba en silencio, ahora rechaza con
  el texto de "cambió desde que la abriste".
- **Desde `editar`, el `totalContraParte` del InformeLiq de la contraparte se actualiza.** Antes
  quedaba viejo, y ahora deja una entrada EDITAR más.
- **Una excepción del armado vuelve como error** en vez de escaparse.

**Lo que queda, registrado como deuda (2026-11-19, decidido en el chat del bloque 2):** el
InformeOp editado, y la contraparte cuando está `'activo'`, se siguen reemplazando enteros desde
la copia que leyó el editor. Un cambio concurrente de **sólo** `observacionInforme` se pisa sin
que ninguna guarda lo note (la operación no cambia). Vive únicamente en el gesto manual: el
recálculo del bloque 3 arma el InformeOp desde la relectura dentro de su transacción, así que el
frente no se apoya en el agujero. Salida, si molesta: escritura parcial del InformeOp, o comparar
la observación. En CLAUDE.md → "Deuda abierta".

**Verificación:**

- **Tests de `EdicionInformeOpService.calcular`,** con la entrada que hoy arma el editor en cada
  caso:
  - contraparte `activo`, `proforma`, `liquidado` y `anulado`;
  - lado cliente y lado chofer;
  - con `tarifaBaseManual` y sin ella.

  El resultado tiene que ser igual al que daba el componente.
- **Tests de `armarEscriturasEdicion`:**
  - con y sin la escritura de delta;
  - con `'porPieza'`, los mismos logs de hoy;
  - con `unaEntrada`, uno solo y con `anterior`.
- **A mano en demo:**
  - editar un InformeOp activo con la contraparte activa y con la contraparte en un borrador:
    el `totalContraParte` del borrador cambia;
  - con dos pestañas, editar en una y armar un borrador en la otra: rechazo;
  - un InformeOp en liquidación, por `editarInformeOp`: igual que antes.

### Bloque 3 — Alcance y recálculo

**Archivos:**

- `interfaces/recalculo-vigencia.ts`;
- `shared/utils/recalculo-vigencia.util.ts` y su spec. **El archivo ya existe:** `componerValores`
  se adelantó en la primera entrega del bloque 2, porque lo usa `EdicionInformeOpService.calcular`
  (paso 2 de (e)). Este bloque le suma el resto de las funciones de "Plan por lado". El spec del
  util, con el test de `componerValores` conservando el otro lado, llega con este bloque;
- `servicios/operaciones/operacion.service.ts` (`recalcularPorVigencia`);
- `servicios/operaciones/recalculo-vigencia.service.ts`;
- `interfaces/ref-tarifa-aplicada.ts` (sólo el comentario de encabezado);
- `servicios/database/db-firestore.service.ts`, si `consultarPorRango` no alcanza para un rango
  abierto. Con `'9999-12-31'` alcanza, y no se toca.

**Contenido:** ver "Contratos".

- **Abierta:** escritura parcial y un EDITAR.
- **Cerrada:** las piezas del bloque 2, con lados conservados y política `unaEntrada`.
- **Una transacción por operación.**
- **Ejecución por tandas** de `TAMANIO_TANDA`.

**Qué queda afuera:** la UI. El servicio se puede ejercitar desde un spec con dobles, como
`cierre-lote-ejecucion.service.spec.ts`.

**Verificación:**

- **Specs:**
  - `recalculo-vigencia.util.spec.ts`: los casos de 0.4 y de la decisión 6, y los motivos;
  - spec de `RecalculoVigenciaService.ejecutarTanda` con un `OperacionService` falso: orden,
    tamaño de tanda y `quedan`, corte, Detener, omitidas que no cuentan;
  - spec de `recalcularPorVigencia` sobre el armado:
    - abierta: sólo los cuatro campos y un EDITAR;
    - cerrada: lado conservado intacto, `datosOperacion.tarifaAplicada` re-apuntada, delta de
      contraparte, un solo EDITAR con `anterior`;
    - cliente con `bloqueadoPorContraparte`: se recalcula;
    - idempotencia.
- **Medición del punto 4,** en demo, con autorización para cargar la versión.
- **A mano, con dos pestañas:** igual que la prueba que pide el bloque 2 para el editor de
  InformeOp.
  1. En la primera pestaña, abrir una abierta del alcance en `ModalDetalleOpComponent` (modo
     `editar`) y cambiar algo.
  2. En la segunda, recalcularla.
  3. Guardar en la primera: tiene que rechazar con "cambió desde que la abriste (tarifa del
     cliente, …, valores)", y la operación tiene que quedar con lo que escribió el recálculo.

  Lo mismo con el modal en modo `cerrar`.

### Bloque 4 — UI

**Archivos:**

- `raiz/tarifas/modal-recalculo-vigencia/` (nuevo) y su declaración en `tarifas.module.ts`;
- `raiz/tarifas/tarifas-general`, `tarifas-personalizada` y `tarifas-especial`: las dos
  entradas;
- los cuatro forms: el input de `vigenciaDesde` pasa de `esDev` a `tarifas.editar`
  (`PermisosService`), precargado con `max(hoy, mínima)` (0.6). En el de la Especial ya está
  arriba desde el bloque 1, y la línea "de qué General salen las categorías" se ve para todo el
  que abre el form, no sólo para `dev` (reemplaza la idea, descartada, de volver obligatoria la
  `vigenciaDesde`: lo que hace falta es que se vea de dónde se copia).

**Dos entradas al mismo modal:**

1. **Al guardar una versión nueva:** si `calcularAlcance` no da vacío, el modal se abre solo
   después del Swal de éxito. Si da vacío, no se muestra nada.
2. **Desde la pantalla de la tarifa:** botón "Operaciones desalineadas" en la vista de la tarifa
   (`tarifas.editar`). Por defecto, desde la `vigenciaDesde` de la versión que se está viendo,
   con un selector de las versiones del linaje.

**Texto del panel (0.2):**

- **Título:** "Alinear operaciones con <nombre de la tarifa> desde dd/mm/aaaa".
- **Subtítulo:** "Cada operación queda con la versión de esta tarifa que rige en su fecha".
- **Nunca "aplicar la versión X".** Si el linaje tiene versiones posteriores a la fecha, el
  subtítulo lo dice: "incluye las versiones desde dd/mm".

**Fases del modal:** `revision | ejecutando | resultado`, el molde de `ModalCierreLoteComponent`.

- **En revisión,** tres grupos, cada uno con su contador y su tabla, con el número, la fecha, el
  cliente, el chofer, cada lado (de la tarifa vieja a la nueva) y los montos actual y nuevo:
  1. abiertas a recalcular;
  2. cerradas a recalcular, con los avisos como badges:
     - `'otroLadoDesfasado'`: "el otro lado no coincide con su tarifa: no se toca";
     - `'contraparteEnLiquidacion'`: "se actualiza el total de referencia del informe N
       (borrador / emitido / facturado)";
     - `'comisionLiquidada'`;
  3. excluidas, con el motivo, y en la cabecera el resumen por motivo.

  Además, una línea informativa con las eventuales con acompañante cuando el linaje es la
  General. Cuenta las eventuales del rango con acompañante, en cualquier ciclo, y dice que esas
  operaciones toman el valor del acompañante de la General vigente a su fecha, así que esta
  versión las afecta **si en algún momento se recalculan**: no que estén mal hoy, ni que el
  panel vaya a tocarlas (`textoEventuales`).

  **El badge de `'contraparteEnLiquidacion'` sin número:** `numeroInterno` es `null` en un
  borrador, así que el texto lo nombra como "un borrador de liquidación"; con número, "el
  informe N (emitido / facturado)" (`textoAviso`).
- **Confirmación:** un Swal con la cantidad, el tamaño de la tanda y la suma de las diferencias
  por lado.
- **Ejecución:** progreso de i a N de la tanda, Detener, `beforeunload` y `beforeDismiss`.
- **Resultado de la tanda:** recalculadas, con falla, omitidas y sin procesar. Si quedan
  operaciones, "Continuar con las siguientes N" (reusa el alcance, ver punto 4; no cierra el
  modal), "Recalcular el alcance" y "Terminar". El resumen no se guarda: cada operación dejó su
  EDITAR.
- **La entrada al guardar:** `TarifaGuardadoService.guardarTarifa*` devuelve el id de la versión
  creada; la pantalla espera a que llegue por el listener (`TarifarioService.esperarEnMemoria`),
  calcula el alcance y, si no da vacío (ni recalculables ni excluidas), abre el panel con ese
  alcance. Sale encima del Swal de éxito, que se cierra primero.

**Verificación:** a mano en demo con `admin`.

- **La General:** una versión nueva desde una fecha posterior a la cabeza.
  - abiertas y cerradas en el alcance;
  - una cerrada con el chofer en borrador cuyo lado cliente se recalcula (`bloqueadoPorContraparte`
    no excluye): el `totalContraParte` del borrador se actualiza;
  - una cerrada con la contraparte liquidada en un informe facturado (`contraParte.monto` y
    `totalContraParte` actualizados, aviso con el estado);
  - un alcance más grande que una tanda, para probar "Continuar".

  **Orden del escenario (contraintuitivo, a propósito):** las operaciones de prueba tienen que
  existir **antes** de cargar la versión. Una operación dada de alta después elige su tarifa por
  `op.fecha`, toma esa versión y nace alineada: el panel no la vería. Por eso:
  1. primero, las abiertas, con fecha futura (del 21/11 en adelante: el generador crea abiertas
     con fecha futura y sólo cierra las de fecha pasada);
  2. después, las cerradas, cuando su fecha ya haya pasado (no antes del 24/11 para fechas del
     21/11 al 23/11);
  3. recién entonces, la versión de la General **desde el 21/11** (la guarda exige un día después
     de la cabeza, que rige desde el 20/11), con **valores idénticos** a la cabeza
     (`Ho1Xfbo2KylWR7aehlYJ`), para que no quede ningún precio cambiado en demo.

  Con eso se prueba "Continuar" y se hace la medición del punto 4 que fija `TAMANIO_TANDA`.
- **Una Personalizada:** cambian los dos lados.
- **Una Especial de chofer:** cambia un solo lado, y el cliente conserva sus valores aunque
  difieran (aviso `'otroLadoDesfasado'`).
- **Correr dos veces:** la segunda no escribe nada.
- **El Registro:** una entrada por operación recalculada.
- **Con `user`:** no ve nada nuevo.

## Fuera de alcance

- **Operaciones en proforma, liquidadas y facturadas,** salvo el espejo `contraParte.monto` y el
  `totalContraParte` (decisión 9).
- **Corregir la cabeza del linaje.** La guarda lo prohíbe y se acepta; va a "Deuda abierta" al
  cierre (0.7).
- **Cancelar una versión programada.** Cambio de modelo; va a "Deuda abierta" al cierre (0.8).
- **Corregir desincronizaciones que no vienen de la tarifa** (contradicción 4, `contratacion`
  del chofer). El recálculo sólo las informa (0.5).
- **Tarifas en borrador.** Posible frente futuro.
- **Las eventuales,** salvo el conteo informativo del acompañante.
- **La migración a Vantruck** y cualquier lectura o escritura en `pf-logistics`.
- **Cómo se elige la tarifa al dar de alta una operación.**
- **Que la Especial herede cambios de la General** (B3, y la aclaración de la contradicción 3).
- **Unificar los tipos del lote y del recálculo** en algo genérico.

## Verificación del frente

- **Por bloque:** los cuatro pasos del hook y lo indicado en cada uno.
- **Del frente:**
  - una versión de la General cargada el 03 con vigencia desde el 01 alinea las operaciones del
    01 y el 02, abiertas y cerradas libres, en una o más tandas sin salir del panel;
  - las que no puede alinear las dice con su motivo;
  - una segunda corrida no escribe nada;
  - el Registro tiene una entrada por operación recalculada;
  - el gesto manual de editar un InformeOp se ve igual que antes;
  - `user` no se entera.
