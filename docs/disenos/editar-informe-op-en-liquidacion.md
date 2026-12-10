# Diseño — `editarInformeOp` en transacción, con `estadoFinanciero`

Diseño del frente que migra `InformeLiqService.editarInformeOp` (editar un InformeOp que está
dentro de una liquidación en `'borrador'` o `'emitido'`) a `commitEnTransaccion` y le hace
escribir `estadoFinanciero`. Decisiones numeradas **EIL-1 a EIL-12**; plan de ocho bloques al
final.

Relevamiento previo: `docs/auditorias/editar-informe-op-en-liquidacion.md` (2026-12-09). Este
documento no repite su inventario de lecturas y escrituras (L1–L6, E1–E12): lo cita y decide
sobre él.

Deuda que salda: CLAUDE.md, "Deuda abierta", entrada `InformeLiqService.editarInformeOp`.

---

## 1. El problema

`editarInformeOp` es el último de su familia que escribe desde una lectura previa y sin
transacción: lee el InformeOp y el InformeLiq con `getById`, decide sobre esas lecturas y
commitea con `commitBatch`. Sus hermanos ya no lo hacen: `editarOperacion` pasó a transaccional
en el frente cierre en lote, `InformeOpService.editar` en el de vigencia de tarifas, y
`editarDatos`, en el mismo servicio, relee y guarda dentro de `commitEnTransaccion`.

CLAUDE.md registra dos síntomas de esa causa. Este frente los arregla, y además arregla un
tercero que salió al diseñar las guardas (EIL-5).

### Síntoma 1 — sin transacción

La guarda de estado del InformeLiq se evalúa sobre una lectura previa. Si entre esa lectura y el
commit alguien vincula una factura, la escritura parcial pisa `valoresFinancieros.total` y
`.saldo` con la base recalculada: **un facturado con IVA pierde el IVA del saldo**, queda
`'facturado'` con una `factura.fiscal.base` que no coincide con `valores.total`, y nadie avisa.
La ventana es de milisegundos y requiere dos personas sobre la misma liquidación. Desde TF-6,
vincular cambia `valoresFinancieros.total`, así que el frente tipos de factura agrandó lo que se
pisa.

### Síntoma 2 — no escribe `estadoFinanciero`

El gesto reescribe `valoresFinancieros.total` y `.saldo` (E11) pero no `estadoFinanciero`, a
diferencia de `editarDatos`. Las dos direcciones:

- un total que pasa de algo a 0 queda `'pendiente'` con saldo 0;
- un total que pasa de 0 a algo queda `'cobrado'` con saldo positivo.

**La cadena del síntoma es más larga de lo que dice CLAUDE.md, y corregir esa entrada es un
entregable de este frente** (§7). La entrada dice que el informe `'cobrado'` con saldo "no entra
en `FinanzasConsultaService.observarInformesAbiertos`" y que el `'pendiente'` con saldo 0
"aparece como fantasma en esa lista". Eso vale sólo para un informe en `'facturado'`:

- `observarInformesAbiertos` junta **todos** los `'emitido'`, sin mirar `estadoFinanciero`, más
  los `'facturado'` con `estadoFinanciero in ['pendiente', 'parcial']`. El filtro por
  `estadoFinanciero` es sólo para los facturados.
- `editarInformeOp` sólo corre sobre `'borrador'` y `'emitido'`. Mientras el informe sigue
  emitido, el estado desfasado no cambia su pertenencia a la lista.
- **El estado desfasado recién pesa cuando el informe pasa a `'facturado'`**, por un gesto que
  no lo reescribe: vincular, la carga manual y `facturarSinComprobante` no administran
  `estadoFinanciero` (TF-6), y así queda.

Dos matices calibran el frente:

- **El fantasma no llega a la imputación.** `documentosAbiertosDe`
  (`shared/utils/documentos-imputables.util.ts`), que arma la lista de los modales de registrar
  un cobro o pago, imputar un saldo y registrar un ajuste, filtra `'facturado'` **y**
  `saldo > 0`. El facturado `'pendiente'` con saldo 0 queda sólo en lo que lee la lista de
  abiertos sin filtrar saldo.
- **De los dos, el grave es el otro.** Un facturado `'cobrado'` con saldo positivo no entra en
  la lista de abiertos, así que no se puede cobrar ni pagar, y la app no tiene ningún camino para
  sacarlo de ahí. Los dos los arregla la misma línea (EIL-8), pero el que bloquea trabajo es
  éste.

### Lo que no es riesgo: `increment` dentro de una transacción

No sería el primer `increment` dentro de `commitEnTransaccion`. `InformeOpService.editar` y
`OperacionService.recalcularPorVigencia` ya commitean en transacción **el mismo armador**
(`armarEscriturasEdicion`), incluidos el `increment` en `'actualizar'` sobre `informesLiq` y los
`'fusionar'` con `increment` sobre `resumenesOp` y `comisionesVenta`. `aplicarEscritura` mapea
cada modo igual sobre `WriteBatch` y sobre `Transaction` (auditoría, punto 3). Es precedente, no
estreno: no hay riesgo mecánico que evaluar.

---

## 2. Decisiones

### EIL-1 — El arreglo va en `editarInformeOp`

`editarInformeOp` pasa a `commitEnTransaccion`: relee adentro, evalúa las guardas sobre lo
releído y escribe `estadoFinanciero` junto con el total y el saldo.

Va acá y no en vincular por dos razones. Cubre también las liquidaciones que nunca reciben
factura, y no deja la consistencia de los datos dependiendo de si alguien vinculó un comprobante.
Vincular sigue sin escribir `estadoFinanciero`: está fijado por spec
(`informe-liq.service.spec.ts`, "vincular y desvincular dejan estadoFinanciero igual que antes
del gesto (no lo escriben)"), y ese spec no se toca.

**Cómo sale un rechazo.** Las guardas (EIL-4) y `errorTotalLiq` no lanzan: el callback devuelve
`{ escrituras: [], resultado: <mensaje> }` y el método responde `{ exito: false, mensaje }` con el
texto tal cual, sin el prefijo `Error al guardar la edición:`. `commitEnTransaccion` ya acepta un
array vacío (`editarDatos` lo usa para "Sin cambios"). Así los mensajes de EIL-7 le llegan al
usuario literales, como llegan hoy los rechazos de este gesto. El `catch` queda para las
excepciones reales (lecturas, armador, commit) con el texto de hoy. **Todo rechazo pasa además
por `registrarError`** (`'EDITAR'`, `'informesOp'`, el `idInfOp`), como en
`InformeOpService.editar` y `cerrarOperacion`. Hoy los rechazos de este gesto salen por `return`
sin registro.

### EIL-2 — Las lecturas y su orden

Cuatro documentos, todos con `leerEnTransaccion`, en este orden:

1. **El InformeOp editado** (`resultado.informeEditado.idInfOp`): `infActual`.
2. **El InformeLiq, con el `idInfLiq` de la copia del editor**
   (`resultado.informeEditado.idInfLiq`), **no con el del InformeOp releído.** Es la liquidación
   que el detalle estaba mostrando: el detalle carga sus InformeOp con
   `where('idInfLiq', '==', id)`, así que la copia que recibe el editor apunta a ella. Es lo que
   convierte a G2 en una comparación real: si la liquidación se leyera con
   `infActual.idInfLiq`, la comparación `infActual.idInfLiq === liq.id` sería una tautología,
   porque las dos lecturas de una transacción vienen de la misma foto.
3. **La Operación** (`resultado.operacionVieja.idOperacion`): `actual`.
4. **La contraparte, siempre que haya `contraParte.idInfOp`**: `contraActual`. Hoy se relee sólo
   con `sync === 'soloMonto'`. Leerla siempre habilita G5 y el reemplazo de la bandera de una
   contraparte `'completo'` (EIL-5).

Los dos primeros van en ese orden porque deciden qué mensaje ve el usuario. Con un borrador
eliminado, el InformeOp vuelve a `'activo'` con `idInfLiq` en `null`: evaluar primero el informe
hace saltar G1, que tiene el mensaje útil, y no un "no existe la liquidación \<id\>" con un id que
el usuario no reconoce.

**El orden lecturas-antes-que-escrituras no es un problema a resolver.** `commitEnTransaccion`
aplica las escrituras después de que `armar` devuelve, así que se cumple por construcción. Las
cuatro lecturas van antes del armador, y el armador no lee nada (EIL-3).

### EIL-3 — `anteriores` es obligatorio

`editarInformeOp` le pasa a `armarEscriturasEdicion` la política `'porPieza'` explícita y
`anteriores = { operacion: actual, informeEditado: infActual, contraparte: contraActual }`, para
que el armado no lea nada.

**Ésta es la trampa del frente.** Sin `anteriores`, `LogRegistroService.agregarAlBatch` lee el
documento anterior con `getById`, que **no es transaccional**: es un `getDoc` suelto, no un
`tx.get`. Si la migración entra a la transacción y se olvida de `anteriores`, compila, anda y deja
tres lecturas afuera (L4–L6: operación, informe editado y contraparte, justo las que la
transacción ya releyó) sin que nada avise. No rompe la regla de Firestore de lecturas antes que
escrituras porque no son lecturas de la transacción: sencillamente quedan fuera de la atomicidad.
Y se hacen igual con el rol `dev`, aunque no se escriba log, porque la lectura ocurre antes de
que `construirEntrada` descarte la entrada.

El log del InformeLiq propio ya pasa su `anterior` (armado desde la liquidación releída) y no lee.

Con la contraparte en `null` (`'anulado'` o inexistente), `anteriores.contraparte` es `null`, y
`agregarLogsPorPieza` no escribe log de la contraparte (no hay escritura sobre ella).

### EIL-4 — Las guardas

Cinco guardas sobre lo releído. Se evalúan **en este orden: G1 → G2 → G3 → G4 → G5.**

- **G1 — El InformeOp existe y sigue en `'proforma'` o `'liquidado'`.** Ya existe hoy, ahora
  sobre la relectura.
  - **"No existe el InformeOp" no es una carrera.** Nada en la app elimina un InformeOp: la baja
    de una operación cerrada los anula y los conserva (`agregarAnulacionInformeOp`), y no hay
    ninguna escritura con modo `'eliminar'` sobre `informesOp` en el repo. (La limpieza de demo
    de `/migracion` vacía la colección entera, pero es una herramienta de desarrollo, no un gesto
    que pueda correr con un editor abierto.) Llegar acá es inconsistencia de datos, la misma
    categoría que "no existe el informe de liquidación" (G3). Tiene su propio mensaje, con el id,
    a diferencia de los de concurrencia: es un caso de diagnóstico, no de usuario. El de G1 no
    sirve, porque manda a editar desde el listado un documento que no está.
- **G2 — El InformeOp releído sigue apuntando a la liquidación del ancla**
  (`infActual.idInfLiq === resultado.informeEditado.idInfLiq`). **Guarda nueva.** Caso que
  ataja: revertir el emitido y volver a liquidar el informe en otra liquidación mientras el
  editor está abierto. Sin la guarda, el gesto recalcularía los totales de una liquidación a la
  que el informe ya no pertenece, con un delta calculado sobre una copia vieja.
- **G3 — El InformeLiq existe y sigue en `'borrador'` o `'emitido'`.** Ya existe, ahora sobre la
  relectura: **es la guarda que arregla el síntoma 1.**
  - **"No existe la liquidación" dejó de ser un camino de concurrencia.** El único gesto que
    borra un InformeLiq es `eliminarBorrador`, que en la misma transacción devuelve sus InformeOp
    a `'activo'` con `idInfLiq` en `null`: esa carrera la agarra G1 antes. Que el InformeOp
    apunte a una liquidación que no existe es una inconsistencia de datos. Para ese caso se
    conserva el texto de hoy: `` `No existe el informe de liquidación ${id}.` ``.
- **G4 — La Operación no cambió:** `camposQueDifieren(operacionVieja, actual,
  CAMPOS_DE_LA_EDICION)` vacío. Es R2 de `InformeOpService.rechazoEdicion`, portado.
  - **Es segura dentro de una liquidación.** `InformeLiqService` escribe sobre `operaciones` en
    cuatro lugares (`crearNuevo`, `emitirBorrador`, `eliminarBorrador`, `revertirEmitido`). Los
    cuatro pasan por `agregarEscrituraOperacionParcial` y escriben exclusivamente claves bajo
    `estado.`, y `estado` está en `CAMPOS_TOMADOS_DEL_DOCUMENTO`, no en `CAMPOS_DE_LA_EDICION`.
    Ningún gesto de Liquidación puede hacerla saltar.
  - **Lo que sí la hace saltar, y tiene que hacerlo:** `editarOperacion` desde el modal de
    detalle y el recálculo por vigencia sobre una cerrada, que reescriben `valoresNuevos` y las
    dos `tarifaAplicada*`.
  - **"No existe la operación" (agregado en B3b): inconsistencia, no carrera.** La única baja
    de una operación cerrada (`bajaOperacionCerrada`) exige sus InformeOp `'activo'` y sin
    `idInfLiq`, y los anula en la misma transacción: con el informe dentro de una liquidación no
    se alcanza, y si se alcanzara lo agarraría G1. Se evalúa al empezar G4, con el texto de
    `InformeOpService.editar` más el "No se guardó nada." de sus hermanos (agregado en B5):
    `` `La operación ${etiquetaOp(operacionVieja)} ya no existe. No se guardó nada.` ``.
- **G5 — El modo de escritura de la contraparte sigue correspondiendo a su estado:**
  `'completo'` ⇔ `'activo'`, `'soloMonto'` ⇔ `'proforma'`/`'liquidado'`, nada ⇔ `'anulado'` o
  inexistente. Es la rama de contraparte de `rechazoEdicion`, portada con el mismo mapeo.

**Por qué G2 va antes que G3.** Si el informe se fue a otra liquidación y la del ancla quedó
`'revertido'`, las dos saltarían; el mensaje útil es el de G2 ("pasó a otra liquidación"), no el
de G3 ("pasó a 'revertido'").

`errorTotalLiq` sigue siendo un rechazo de este gesto, después de las guardas, sobre el total
recalculado (EIL-10). No es una guarda de concurrencia y no forma parte de las cinco.

#### Las de `rechazoEdicion` que no se portan

| Guarda | Por qué no |
|---|---|
| R1 — operación en `'cerrada'` | Adentro de un emitido, la operación puede estar `'liquidada'` (los dos lados liquidados) y R1 la rechazaría |
| R4a — InformeOp `'activo'` | Es el complemento exacto de este gesto: rechazaría todos los casos |
| R4b — InformeOp sin `idInfLiq` | Ídem |
| R4c — `!bloqueadoPorContraparte` | Ver abajo |

**R4c: la bandera puede estar en `true` dentro de una liquidación.** Rechazar por ella
estrenaría un rechazo sobre un estado que el gesto hoy tolera, por un motivo que no es de este
gesto. El camino que lo produce:

- La bandera tiene tres escritores, todos en `InformeLiqService` y todos sobre
  `inf.contraParte.idInfOp`, nunca sobre el informe que entra a la liquidación. `crearNuevo` la
  pone en `true` con `modo === 'borrador' && d.tipo !== 'cliente'`; `emitirBorrador` y
  `eliminarBorrador` la apagan.
- `validarInformesParaLiquidar` impide que un informe bloqueado **entre** a una liquidación, pero
  nada impide que quede bloqueado **después**. Los InformeOp de cliente quedan en `'proforma'`
  dentro de un borrador de cliente; después se crea un borrador de chofer sobre las mismas
  operaciones, que les escribe la bandera sin mirar su estado.
- Es la coexistencia que describe la regla de bloqueo de proformas en CLAUDE.md.

### EIL-5 — Los campos del InformeOp que no son del editor se toman de la relectura

**El hallazgo.** `armarEscriturasEdicion` escribe el InformeOp editado con
`agregarEscrituraInformeOpCompleto`: `modo: 'reemplazar'`, y sólo saca `id` e `idInfOp`. Entonces
`estado`, `idInfLiq` y `bloqueadoPorContraparte` salen de la copia del editor.

En `InformeOpService.editar` eso no hace daño, porque R4a, R4b y R4c garantizan que esos tres
campos de la copia coinciden con el documento (`'activo'`, `null`, `false`). Acá esas guardas no
se portan, con razón (EIL-4), y nada ocupa su lugar. Dos casos reales:

- **Emitir el borrador con el editor abierto pasa las cinco guardas.**
  - G1 acepta `'liquidado'`, G2 ve el mismo id y G3 acepta `'emitido'`.
  - G4 no mira `estado`, porque está en `CAMPOS_TOMADOS_DEL_DOCUMENTO`.
  - G5 no se mueve, porque `emitirBorrador` no cambia el estado de la contraparte.

  La escritura devuelve el InformeOp a `'proforma'` adentro de una liquidación `'emitido'`.
  Desde ahí `validarInformesDelEmitido` lanza ("Inconsistencia: …", exige `'liquidado'` con el
  `idInfLiq` correcto), y `revertirEmitido`, que la llama, es el único camino de salida de
  `'emitido'` que no pasa por facturar. **La liquidación queda sin reversión posible y sin
  ningún gesto de la app que lo arregle.** La ventana es el tiempo que el editor está abierto, no
  milisegundos: es más ancha que la del síntoma 1.
- **`bloqueadoPorContraparte`, en las dos direcciones.**
  - Alguien edita el InformeOp de cliente mientras otro crea un borrador de chofer sobre las
    mismas operaciones. La escritura devuelve la bandera a `false` y rompe la regla de bloqueo de
    proformas.
  - `emitirBorrador` o `eliminarBorrador` la apagan con el editor abierto. La escritura la vuelve
    a `true` y el informe queda bloqueado sin nadie que lo desbloquee.

  Con la contraparte en `'completo'` pasa lo mismo sobre su propia bandera, porque también se
  escribe entera: `ResultadoContraparteEdicion.informe` es ahí un `ConId<InformeOpNuevo>`
  completo.

**La decisión.** `estado`, `idInfLiq` y `bloqueadoPorContraparte` se toman del documento releído,
en el InformeOp editado y en la contraparte cuando el sync es `'completo'`. Es la dirección que el
proyecto ya fijó (CLAUDE.md, "El cierre escribe campos que no posee"): los coordinadores escriben
sólo lo que poseen y toman el resto de la relectura, como `editarOperacion` con
`CAMPOS_TOMADOS_DEL_DOCUMENTO`.

No agrega ningún rechazo. Editar una liquidación que pasó a `'emitido'` ya está permitido por G3,
y esos tres campos no son del editor. **Rechazar en vez de corregir queda descartado** por eso
mismo: sería rechazar una edición válida por un campo que la edición no toca.

**Cómo, con tres condiciones:**

1. **Pasa en `editarInformeOp`, antes de llamar al armador.** `armarEscriturasEdicion` no se
   toca, así que `InformeOpService.editar` y el recálculo por vigencia quedan intactos.
2. **La lista va nombrada**, en `shared/utils/cierre-op.util.ts`, al lado de sus hermanas
   (`CAMPOS_TOMADOS_DEL_DOCUMENTO`, `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`):

   ```ts
   /** Los campos del InformeOp que la edición desde una liquidación no posee: son de la
    *  máquina de estados de la liquidación. editarInformeOp los toma del documento releído
    *  antes de armar, porque el armador escribe el InformeOp entero ('reemplazar'). */
   export const CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO = [
     'estado', 'idInfLiq', 'bloqueadoPorContraparte',
   ] as const satisfies readonly (keyof InformeOpNuevo)[];

   /** La copia con los CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO del releído. Pura. */
   export function tomarDelInformeReleido<T extends InformeOpNuevo>(copia: T, releido: InformeOpNuevo): T;
   ```

   El `satisfies` hace que un nombre mal escrito no compile. La función es pura y recorre la
   lista: un campo que se agregue a la lista entra solo, sin tocar a quien la aplica. Es la
   convención del repo: estas listas existen para que el próximo campo tenga dónde clasificarse.
3. **No hay chequeo de omisión.** `CamposSinClasificar` obliga a clasificar cada campo de
   `Operacion`; acá no hay equivalente. **Laguna conocida:** un campo nuevo de `InformeOpNuevo`
   que sea de la máquina de estados y no entre en esta lista se escribiría igual desde la copia.
   Clasificar todo `InformeOpNuevo` es el trabajo de pasar el InformeOp a escritura parcial, que
   es la deuda de `observacionInforme` y está fuera de alcance (EIL-12).

**No se generaliza a `InformeOpService.editar`.** Ahí R4a–c ya fijan esos tres campos iguales al
documento, así que aplicar la lista sería un no-op. Queda dicho para que nadie lo "unifique"
después creyendo que cierra un agujero.

**Efecto lateral, correcto:** el diff del log EDITAR del InformeOp se calcula contra `infActual`
(EIL-3). Con los tres campos tomados del releído, una emisión concurrente ya no aparece en el log
de la edición como un cambio de `'liquidado'` a `'proforma'`.

### EIL-6 — Las guardas viven en un solo método

Un privado `rechazoEdicionEnLiquidacion(resultado, infActual, liq, actual, contraActual): string | null`
en `InformeLiqService`, con los cinco mensajes adentro y nada más. Es el molde de
`InformeOpService.rechazoEdicion` y de `rechazoCierre`.

El motivo: le da a la verificación por mutación **un solo blanco**. Si las guardas quedan
desparramadas entre las lecturas, cada mutación es un lugar distinto del método, y es más fácil
que una quede sin probar.

### EIL-7 — Los mensajes

El estilo de la casa: qué cambió, el dato concreto entre paréntesis, qué hacer. Se agrega "no se
guardó nada", que hoy no está y es lo que el usuario necesita para no quedarse con la duda de si
el recálculo quedó a medias. Textos literales:

```
G1:  El informe de operación salió de la liquidación mientras lo editabas
     (ahora está '<estado>'), así que no se guardó nada. Editalo desde el
     listado de informes.

G2:  El informe de operación pasó a otra liquidación mientras lo editabas,
     así que no se guardó nada. Volvé a abrirlo desde la liquidación nueva.

G3a (la liquidación se facturó — la carrera):
     La liquidación <numeroInterno> se facturó mientras editabas el informe,
     así que no se guardó nada. Para corregir el informe hay que desvincular
     la factura primero.

G3b (cualquier otro estado):
     La liquidación <numeroInterno> pasó a '<estado>' mientras editabas el
     informe, así que no se guardó nada.

G1 (no existe — inconsistencia, EIL-4):
     El informe de operación <idInfOp> ya no existe. No se guardó nada.

G3 (no existe — inconsistencia, EIL-4):
     No existe el informe de liquidación <id>.
```

- **G3a tiene rama propia** porque es el único rechazo con una salida concreta y el único que el
  frente arregla de verdad. El texto de hoy ("está en estado 'facturado' y no se puede editar")
  describe un estado como si fuera permanente y no dice que algo pasó mientras el usuario
  trabajaba.
- **`numeroInterno` es seguro en G3a y G3b.** Las dos se alcanzan sólo con una liquidación que
  ya fue emitida (`'facturado'` y `'revertido'` salen de `'emitido'`; `'anulado'` no tiene
  escritor), y el número se asigna al emitir.
- **G4 reusa `mensajeOperacionCambio` tal cual**, sin tocarlo. Lo comparten tres gestos, y un
  texto por gesto es el principio de la divergencia.
- **G5 se extrae.** El texto de la rama de contraparte de `rechazoEdicion` pasa a
  `cierre-op.util.ts`, al lado de `mensajeOperacionCambio`, que es donde ya viven los mensajes de
  concurrencia, y lo llaman los dos gestos. **El texto no cambia ni un carácter:** el
  comportamiento de `InformeOpService.editar` tiene que quedar idéntico, y eso es verificable
  (`informe-op.service.armar-edicion.spec.ts` afirma el texto completo). Se extrae también el
  mapeo, que es la otra mitad de la regla. Así los dos gestos no pueden divergir en qué cuenta
  como cambio:

  ```ts
  /** El sync con que se tiene que escribir la contraparte según su estado:
   *  'completo' ⇔ 'activo', 'soloMonto' ⇔ 'proforma'/'liquidado', null ⇔ 'anulado' o inexistente. */
  export function syncEsperadoContraparte(contraActual: InformeOpNuevo | null): 'completo' | 'soloMonto' | null;

  /** El rechazo cuando el sync del resultado no es el esperado (texto de rechazoEdicion, sin cambios). */
  export function mensajeContraparteCambio(
    idContraparte: string | undefined,
    syncResultado: 'completo' | 'soloMonto' | null,
    contraActual: InformeOpNuevo | null,
  ): string;
  ```

### EIL-8 — `estadoFinanciero` sólo con la liquidación `'emitido'`

Con la liquidación releída en `'emitido'`, la escritura del InformeLiq propio suma
`estadoFinanciero: estadoFinancieroDe(vf, liq.estadoFinanciero)`, con los dos argumentos, como
`editarDatos`. En `'borrador'` no se escribe.

No es una copia decorativa de `editarDatos`. `InformeLiqFactoryService` crea el documento con
`estadoFinanciero: emitido ? estadoFinancieroDe(valoresFinancieros) : 'pendiente'`: en borrador el
campo es un literal, no una derivación. El invariante es **`estadoFinanciero` es derivado sólo a
partir de `'emitido'`.** Omitirlo en borrador se cura solo: `emitirBorrador` lo deriva al emitir.

Dato de apoyo: el único lector del campo que decide algo es `observarInformesAbiertos`, y sólo
para los `'facturado'`. Ni `firestore.rules` ni `functions/src` lo leen. En borrador no lo lee
nadie.

El segundo argumento conserva un `'incobrable'` con saldo 0. Hoy un emitido no puede tenerlo
(sólo se imputa sobre facturados), pero el gesto no tiene por qué saberlo.

### EIL-9 — Tolerar un documento sin `estadoFinanciero`

Un InformeLiq sin el campo no se rechaza ni se trata aparte: `estadoFinancieroDe(vf, undefined)`
deriva igual, y en borrador el gesto no lo lee.

La reconciliación de documentos viejos sin `estadoFinanciero` es de la migración a Vantruck, no de
este frente. La medición en demo que mencionaba la entrada de deuda ya no sirve: el circuito se
limpió y regeneró el 09/12/2026, así que todo lo que hay en demo lo escribió el código actual.
**Ítem para la skill `migracion-vantruck`** (§7): antes del corte, contar los `informesLiq` sin
`estadoFinanciero` y decidir si se derivan en la carga.

### EIL-10 — Absoluto sobre la relectura, incremento sobre lo no leído

- **El InformeLiq propio se recalcula por valor absoluto sobre el documento releído.** El delta de
  los cuatro totales base y del `totalContraParte` propio es `editado − infActual`, sumado sobre
  `liq.valores` releído, con `recalcularTotal` y `recalcularValoresFinancieros` (que no pisa lo
  imputado). Con eso desaparecen los deltas que hoy se calculan contra lecturas previas a la
  escritura.
- **El InformeLiq de la contraparte sigue por `increment`** (`escrituraDeltaContraParte`, que
  arma el armador). No se lee y no hay motivo para leerlo. El monto previo sale de la contraparte
  releída (`conContraparteReleida`, como hoy).

Que convivan los dos estilos en la misma transacción es correcto: cada uno escribe un documento
distinto. Un InformeLiq es de un solo tipo y la contraparte es el InformeOp del otro lado
(auditoría, punto 2; ver §6, pregunta 1).

### EIL-11 — `cargar()` siempre en el caller

En `InformeLiqNuevoDetalleComponent.editarInformeOp`, hoy `cargar()` corre sólo con éxito. En un
rechazo, el detalle sigue mostrando los datos viejos, y un mensaje que dice "volvé a abrirlo"
manda a mirar una pantalla que no cambió. **Pasa a correr siempre**, después del Swal. Es una
lectura, es idempotente, y en un rechazo por concurrencia es justo lo que hace falta.

**El editor ya está cerrado cuando el guardado falla.** `await modalRef.result` resuelve al
cerrarse el modal y recién después se llama al servicio, así que lo que el usuario tipeó se
pierde. Se asume. Que el editor quede abierto conservando los cambios invierte su contrato ("no
escribe, devuelve el `ResultadoEdicionInformeOp`"), lo comparten dos callers y es un frente de UX
propio. Lo que el mensaje garantiza es que el usuario sepa que no se guardó nada.

**Recargar siempre es seguro en este gesto.** `editarInformeOp` del componente se niega a abrir
el editor si hay cambios sin guardar en el detalle (`hayCambios`: "Guardá o descartá los cambios
del informe antes de editar un informe de operación"). Por eso `cargar()`, que repone desde el
documento los ajustes, las observaciones y las columnas, nunca descarta nada pendiente.

**El gesto de ajustes del mismo componente queda como está (mirado en B4).**
`InformeLiqNuevoDetalleComponent.guardarCambios` (→ `editarDatos`) tiene el mismo
`if (res.exito) await this.cargar()`, y no entra:
- es otro gesto, con sus propias guardas, y sus rechazos llegan por excepción, no con los
  mensajes de concurrencia de EIL-7;
- y sobre todo, **ahí recargar con un rechazo sería destructivo.** Lo que el usuario estaba
  editando (ajustes, observaciones, columnas) sigue en pantalla, en el mismo modal. `cargar()`
  lo pisaría con lo guardado, y un rechazo por total negativo, por ejemplo, le borraría los
  ajustes que tiene que corregir.

Si algún día ese gesto pide recargar ante un rechazo por concurrencia, tiene que distinguir ese
rechazo de los otros y conservar lo tipeado. Es otro diseño, no esta línea.

### EIL-12 — Fuera de alcance

- **La `observacionInforme` pisada por el editor** (deuda vecina). El arreglo natural vive en
  `armarEscriturasEdicion`, que comparten tres callers: deja de ser un frente chico. EIL-5 la
  achica en este caller (§7) pero no la cierra.
- **El fixture L3 de `cuentas-finanzas.fixtures.ts`.** Mueve la foto de no regresión
  (`cuentas-no-regresion.esperado.json`) y pide revisar el diff renglón por renglón, justo en el
  frente donde la foto es la red.
- **`EdicionInformeOpService.calcular`** y todo lo que el editor calcula.
- **Vincular y desvincular facturas.** Siguen sin escribir `estadoFinanciero` (EIL-1).
- **La migración a Vantruck** y la reconciliación de documentos sin `estadoFinanciero` (EIL-9).
- **Que el editor quede abierto conservando lo tipeado** (EIL-11).
- **Clasificar todos los campos de `InformeOpNuevo`** (EIL-5, laguna conocida): es la escritura
  parcial del InformeOp, con la deuda de `observacionInforme`.

---

## 3. El método, de punta a punta

Para que el bloque de la migración no tenga que reconstruirlo de las decisiones:

```
editarInformeOp(resultado, msj)
  commitEnTransaccion(async tx => {
    infActual    ← leer informesOp/{informeEditado.idInfOp}                       (EIL-2.1)
    liq          ← leer informesLiq/{informeEditado.idInfLiq}   ← id de la copia   (EIL-2.2)
    actual       ← leer operaciones/{operacionVieja.idOperacion}                   (EIL-2.3)
    contraActual ← leer informesOp/{informeEditado.contraParte.idInfOp} si hay id  (EIL-2.4)

    rechazo ← rechazoEdicionEnLiquidacion(resultado, infActual, liq, actual, contraActual)  (EIL-4, -6)
    si rechazo: return { escrituras: [], resultado: rechazo }

    editado ← tomarDelInformeReleido(informeEditado, infActual)                    (EIL-5)
    contra  ← sync 'completo'  → informe tomarDelInformeReleido(…, contraActual)
              sync 'soloMonto' → conContraparteReleida(…, contraActual)           (como hoy)
    escrituras ← armarEscriturasEdicion(r', msj, 'porPieza',
                   { operacion: actual, informeEditado: infActual, contraparte: contraActual })  (EIL-3)

    valores ← recalcularTotal(liq.valores + (editado − infActual), liq.descuentos)  (EIL-10)
    si errorTotalLiq(valores.total): return { escrituras: [], resultado: mensaje }
    vf ← recalcularValoresFinancieros(liq.valoresFinancieros, valores.total)
    campos ← los ocho de hoy (valores.*, valoresFinancieros.total, .saldo)
    si liq.estado === 'emitido': campos.estadoFinanciero ← estadoFinancieroDe(vf, liq.estadoFinanciero)  (EIL-8)
    escritura parcial del InformeLiq propio + log EDITAR con anterior = liq releído
    return { escrituras, resultado: null }
  })
  rechazo → registrarError + { exito: false, mensaje: rechazo }                    (EIL-1)
  éxito   → { exito: true, mensaje: 'Informe editado y liquidación recalculada correctamente.' }
  catch   → registrarError + 'Error al guardar la edición: …' (como hoy)
```

Para la contraparte en `'completo'`, los tres campos se toman sobre
`ResultadoContraparteEdicion.informe`, que en ese sync es un `ConId<InformeOpNuevo>` completo
(G5 garantiza que `contraActual` existe y está `'activo'`).

El JSDoc del método se reescribe: hoy dice "Lecturas previas no transaccionales (la ventana de
carrera es la del editor abierto)".

---

## 4. Verificación

Tres niveles. El del medio es el que importa.

### 4.1 Specs

**Hoy ningún spec llama a `editarInformeOp`.** El repo tiene un doble en memoria con
`commitEnTransaccion` y `leerEnTransaccion` falsos (`informe-liq.service.spec.ts`, molde de
`movimiento-fin.service.spec.ts`), así que el gesto se puede probar de punta a punta, no sólo en
lo que se aísle como puro.

**El doble se construye y se valida antes de juzgar nada (B3a).** Antes de escribir uno de cero
se revisan los tres que ya existen: el de `informe-liq.service.spec.ts` (`commitEnTransaccion` y
`leerEnTransaccion` falsos), el de `informe-op.service.armar-edicion.spec.ts` (doble
transaccional con relectura y guardas para `editar`, el gesto hermano) y el de
`operacion.service.recalculo-vigencia.spec.ts` (el único con notación de punto). Si alguno sirve
con un agregado, se usa ése; si hace falta uno nuevo, B3a dice por qué. El doble A lo comparten
los specs de vincular, que mergean objetos enteros: cambiarle la semántica de escritura arriesga
esos specs.

Obstáculos conocidos, los tres resueltos en el doble:

- **Notación de punto.** El doble A mergea plano y no la entiende. Este gesto escribe todo con
  campos punteados (el InformeLiq propio, `contraParte.monto`, la operación): guardaría una clave
  literal `'valores.total'` y el objeto anidado no cambiaría. El doble nuevo toma el aplicador de
  puntos de `operacion.service.recalculo-vigencia.spec.ts`, el único doble del repo que la
  maneja.

**Resultado de B3a: doble nuevo**, en `informe-liq.service.editar-informe-op.spec.ts`. Ninguno
de los tres servía con un agregado. El de `armar-edicion` graba las escrituras sin aplicarlas, y
B3b afirma sobre los documentos resultantes. El de `recalculo-vigencia` saltea los `increment` en
silencio e ignora `'fusionar'`. El doble A mergea plano y stubea `InformeOpService`, que este
gesto necesita real.
- **`increment` y `structuredClone`.** Medido en B3a: un `increment` pasado por
  `structuredClone` **no lanza**. Pierde el prototipo y queda un objeto plano que parece un valor
  y no incrementa nada, en silencio (§6, pregunta 2). **Para las escrituras con `increment` (el
  `totalContraParte` de la contraparte, `resumenesOp`, `comisionesVenta`), las afirmaciones van
  sobre lo commiteado (`isEqual(increment(n))`), no sobre el estado final de la base.**
- **La concurrencia se simula sembrando la base antes de la llamada**, no a mitad de la
  transacción. Alcanza para las cinco guardas y para EIL-5: lo que importa es lo que la
  transacción relee, no el momento.

Además, `getById` es un espía que **no debe llamarse**: es lo que convierte a EIL-3 en una
afirmación.

Casos mínimos:

| Caso | Afirma |
|---|---|
| Éxito sobre un borrador | Totales absolutos sobre el releído; **sin** `estadoFinanciero` en la escritura |
| Éxito sobre un emitido, total a 0 | `estadoFinanciero` `'cobrado'` |
| Éxito sobre un emitido con estado `'cobrado'` y saldo 0, total que sube | `estadoFinanciero` `'pendiente'` (la dirección que importa) |
| G1: informe `'activo'` (borrador eliminado) | Texto G1 con `'activo'`; ninguna escritura aplicada |
| G2: informe en otra liquidación y la del ancla `'revertido'` | Texto **G2**, no G3b (el orden) |
| G3a: liquidación `'facturado'` | Texto G3a con el `numeroInterno` |
| G3b: liquidación `'revertido'` | Texto G3b |
| G1: InformeOp inexistente | Texto de inconsistencia de G1, con el id |
| G3: liquidación inexistente con el informe apuntándole | Texto de inconsistencia de G3 |
| G4: operación con `km` cambiado | `mensajeOperacionCambio` |
| G5: contraparte que pasó de `'activo'` a `'proforma'` | El texto extraído |
| EIL-5: informe `'liquidado'` releído, copia `'proforma'` | La escritura del InformeOp lleva `'liquidado'` |
| EIL-5: bandera `true` releída, copia `false` (y al revés) | La escritura lleva la del releído |
| EIL-5: contraparte `'completo'` con bandera distinta | Ídem sobre la contraparte |
| EIL-3 | `getById` no se llamó |
| Contraparte en `'soloMonto'` | `increment` del delta sobre el InformeLiq de la contraparte, en el array |
| `errorTotalLiq` | Rechazo con su texto, ninguna escritura |
| Todo rechazo | `registrarError` llamado |

### 4.2 Mutación

Como en el frente anterior. Blancos mínimos, cada uno tiene que hacer fallar al menos un caso:

- cada una de las cinco guardas de `rechazoEdicionEnLiquidacion`;
- el orden G2 → G3 (permutarlas tiene que hacer fallar el caso de G2);
- que la liquidación se lea con el id de la copia (cambiarlo por `infActual.idInfLiq` tiene que
  hacer fallar G2);
- la condición `'emitido'` de EIL-8, en las dos direcciones (sacarla y negarla);
- cada uno de los tres campos de `CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO`: sacar uno tiene
  que hacer fallar un spec que afirme sobre el documento escrito;
- `anteriores` (sacarlo tiene que hacer fallar el espía de `getById`);
- el texto extraído de G5: un carácter cambiado tiene que hacer fallar **también**
  `informe-op.service.armar-edicion.spec.ts`, que prueba `InformeOpService.editar`.

**Procedimiento:** restaurar con `cp`, nunca con `mv` (CLAUDE.md, "Verificación por mutación"), y
correr la suite restaurada en verde antes de aplicar la mutación siguiente. Si dos mutaciones
distintas devuelven la misma lista de fallas, `rm -rf .angular/cache` y repetir la tanda.

### 4.3 Prueba manual en demo

Tres pruebas. La segunda está redefinida porque la del prompt de arranque pasa hoy con el bug
puesto: con una liquidación `'emitido'`, la lista de abiertos no mira `estadoFinanciero`.

**Prueba 1 — la carrera de la factura.** Abrir el editor de un InformeOp de una liquidación
`'emitido'`. Desde otra pestaña, vincularle una factura **con IVA**. Guardar el editor.

- Antes: pisa `valoresFinancieros.total` y `.saldo` con la base; el saldo pierde el IVA, sin
  aviso.
- Después: rechaza con G3a, y el detalle se recarga (EIL-11).

**Prueba 2 — el estado financiero, las dos direcciones.** Una sola liquidación `'emitido'` con un
solo InformeOp y total > 0 (nace `'pendiente'`).

- **Edición A, bajar el total a 0.** Leer el documento de `informesLiq`. Antes: saldo 0 con
  `'pendiente'`. Después: `'cobrado'`.
- **Edición B, volver a subirlo.** Leer otra vez. Después del arreglo tiene que volver a
  `'pendiente'`; si queda en `'cobrado'`, el arreglo escribe el campo en una sola dirección. **Es
  la dirección que importa**, y sin la edición A no hay forma de producirla sin emitir una
  liquidación con total 0.
- **El cierre.** Facturar la liquidación (sin comprobante alcanza) y abrir la lista de abiertos de
  Finanzas: con el estado correcto aparece; con un `'cobrado'` heredado no aparece y no hay cómo
  cobrarla.

Un total 0 es aceptable en todo el camino: `errorTotalLiq` sólo rechaza negativos y
`facturarSinComprobante` sólo exige `'emitido'`.

**Prueba 3 — emitir con el editor abierto (EIL-5).** Abrir el editor de un InformeOp de un
**borrador**. Desde otra pestaña, emitir el borrador. Guardar el editor.

- Confirmar que el InformeOp queda `'liquidado'`, no `'proforma'`, y que la liquidación se puede
  revertir después.
- Antes del arreglo, esa reversión falla con "Inconsistencia:".

El invariante que verifican las pruebas 1 y 2 es uno: **después de cualquier edición sobre un
emitido, `estadoFinanciero` es igual a `estadoFinancieroDe(valoresFinancieros)`.**

Las pruebas escriben en demo: se hacen sobre datos del circuito generado, y con el permiso de
siempre para las pasadas manuales del frente.

---

## 5. Plan de bloques

Cada bloque deja el árbol compilando y la suite entera en verde.

### B1 — Extraer la regla de la contraparte (EIL-7, G5)

- **Archivos:** `shared/utils/cierre-op.util.ts` (`syncEsperadoContraparte`,
  `mensajeContraparteCambio`), `servicios/informes-op/informe-op.service.ts` (`rechazoEdicion`
  las llama).
- **Verde:** la suite sin cambios, en particular el caso de
  `informe-op.service.armar-edicion.spec.ts` que afirma el texto completo del rechazo de
  contraparte.
- **Cómo se verifica:** el diff de `rechazoEdicion` es una sustitución sin cambio de
  comportamiento; una mutación de un carácter del texto extraído hace fallar ese spec.
- **Por qué aparte y primero:** si `InformeOpService.editar` regresiona, la causa está en un
  bloque que no hace otra cosa.

### B2 — La lista de campos del InformeOp (EIL-5, aditivo)

- **Archivos:** `shared/utils/cierre-op.util.ts`
  (`CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO`, `tomarDelInformeReleido`) y su spec
  (`cierre-op.util.spec.ts`).
- **Verde:** tests unitarios de `tomarDelInformeReleido`: toma cada uno de los tres campos del
  releído, conserva todo lo demás de la copia, no muta ninguna de las dos.
- **Sin caller todavía:** no cambia ningún comportamiento.

### B3a — El doble en memoria, validado por sí mismo

**Hasta que el doble esté validado, no juzga nada.** Este bloque no toca `editarInformeOp`.

- **Primero, los tres que ya existen** (§4.1). Si alguno sirve con un agregado, se usa ése; si
  hace falta uno nuevo, el registro de avance dice por qué en dos líneas.
- **Sus propios casos:**
  - `'valores.total'` aterriza en `valores.total`, no como clave literal con punto;
  - un campo anidado nuevo no pisa a sus hermanos;
  - **qué pasa exactamente con un `increment`.** Es el caso que contesta la pregunta 2 de §6, y
    el resultado se escribe en esta spec, sea el que sea. De ese resultado depende cómo afirma
    B3b sobre las escrituras con `increment`.
- **Verde:** la suite más los casos del doble.

### B3b — La migración (EIL-1 a EIL-10) con sus specs

- **Archivos:** `servicios/informes-liq/informe-liq.service.ts` (`editarInformeOp`, el privado
  `rechazoEdicionEnLiquidacion`, el JSDoc) y el spec del gesto, sobre el doble de B3a.
- **Verde:** la suite entera más la tabla de §4.1. El spec de vincular ("dejan estadoFinanciero
  igual…") sigue intacto.
- **Cómo se verifica:** los specs, más contar que `errorTotalLiq` siga apareciendo en los cuatro
  orquestadores de `informe-liq.service.ts` (skill `modulo-liquidacion`).

### B4 — El caller (EIL-11)

- **Archivos:** `shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component.ts`
  (`cargar()` fuera del `if (res.exito)`).
- **Verde:** la suite. No hay spec del componente; lo verifica la prueba manual 1 (el detalle se
  recarga después del rechazo).

### B5 — Verificación por mutación

Los blancos de §4.2, uno por uno, con el procedimiento de `cp` y la suite restaurada en verde
entre mutaciones. El resultado (blanco → caso que falló) va al registro de avance. **Una mutación
que no hace fallar nada no se anota como "sin cobertura" y se sigue:** se vuelve a B3b a escribir
el caso que falta, y la tanda se repite.

### B6 — Prueba manual en demo

Las tres pruebas de §4.3, sobre el build de B4.

### B7 — Documentación de cierre

Ver §7. Sin código.

---

## 6. Preguntas abiertas

Las de la auditoría que siguen vivas. Las de `bloqueadoPorContraparte` dentro de una liquidación,
la de los campos de `CAMPOS_DE_LA_EDICION` frente a los gestos de Liquidación y la de los
consumidores de la lista de abiertos se contestaron y están en EIL-4 y §1.

1. **¿Puede la contraparte de un InformeOp estar en el mismo InformeLiq que él?** Por
   construcción no: un InformeLiq es de un solo `tipo` y la contraparte es del otro lado, así que
   el `increment` sobre el InformeLiq de la contraparte y el absoluto sobre el propio caen en
   documentos distintos (EIL-10). No se verificó en datos. Si pasara, el absoluto y el
   `increment` caerían sobre el mismo documento en la misma transacción.
2. ~~**¿Qué hace un `increment` dentro del doble en memoria?**~~ **Contestada en B3a,
   ejecutando (2026-12-10).** `structuredClone(increment(5))` **no lanza**. Devuelve un objeto
   plano (`Object.prototype`) con las propiedades propias de la instancia,
   `{ "_methodName": "increment", "Cc": 5 }`, sin `isEqual`. El operando queda en `Cc`, una
   propiedad **minificada** del SDK. Un doble que clona antes de mirar guarda ese objeto como si
   fuera un valor y no incrementa nada, en silencio: es lo que habría pasado con el doble A.
   - **El doble no puede representarlo con fidelidad.** Sumar el operando exigiría leer `Cc`,
     que es justo lo que CLAUDE.md prohíbe ("NUNCA leyendo el valor interno de `increment()`:
     propiedad minificada del SDK"). Así que el doble de B3a detecta el `FieldValue` **antes** de
     clonar (por `isEqual`), **no lo aplica** (el campo conserva su valor anterior), lo anota en
     `fieldValuesNoAplicados` y lanza si aparece en `'reemplazar'` o `'crear'`.
   - **Regla para B3b:** toda escritura con `increment` (el `totalContraParte` del InformeLiq de
     la contraparte, `resumenesOp`, `comisionesVenta`) se afirma sobre lo commiteado
     (`doble.commits`, con `isEqual(increment(n))`), **nunca sobre la base resultante**: en la
     base esos campos no se mueven. Lo que sí se afirma sobre la base es lo absoluto: el
     InformeLiq propio, el InformeOp y la operación.
3. **El texto de `mensajeOperacionCambio`** no se transcribió en la auditoría. G4 lo reusa tal
   cual, así que no bloquea; los specs de G4 afirman sobre su salida, no sobre una copia del texto.

---

## 7. Documentación a actualizar al cerrar el frente

- **CLAUDE.md, deuda `InformeLiqService.editarInformeOp`:** se retira como saldada. Antes, **se
  corrige su cadena del síntoma 2** si la entrada sobrevive en otra forma: el desfase pesa recién
  cuando el informe pasa a `'facturado'`, porque la lista de abiertos toma todos los emitidos; el
  fantasma no llega a la imputación (`documentosAbiertosDe` filtra `saldo > 0`), y el síntoma
  grave es el `'cobrado'` con saldo positivo (§1).
- **CLAUDE.md, deuda de `observacionInforme`:** una nota que diga que, después de este frente, en
  `editarInformeOp` lo que queda expuesto al reemplazo desde la copia son sólo los campos que el
  editor posee. Los de la máquina de estados (`estado`, `idInfLiq`, `bloqueadoPorContraparte`)
  ya no están en juego en ese caller (EIL-5).
- **CLAUDE.md, "Deuda abierta":** la laguna de EIL-5 (sin chequeo de omisión sobre
  `InformeOpNuevo`) se anota dentro de la entrada de `observacionInforme`, que es su arreglo.
- **Skill `modulo-liquidacion`:** la viñeta de `editarInformeOp` ("recalcula por delta…, un solo
  `commitBatch`… No es transaccional") se reescribe; la regla "`commitBatch` para ediciones (el
  caller ya leyó)" de "Escritura: `commitEnTransaccion`" deja de ser cierta; la nota de que
  ningún test recorre los orquestadores se acota (`editarInformeOp` queda cubierto).
- **Skill `modulo-facturacion`:** en "Máquina de estados del InformeLiq", sale la "Excepción:
  `editarInformeOp`" del párrafo de transacciones y el "NO es transaccional" de la fila de
  `editarDatos`/`editarInformeOp`; la fila suma que `editarInformeOp` deriva `estadoFinanciero`
  en un emitido. La viñeta de TF-6 que apunta a "la deuda de `editarInformeOp`" pasa a apuntar a
  esta spec.
- **Skill `migracion-vantruck`:** el ítem de EIL-9 (contar los `informesLiq` sin
  `estadoFinanciero` antes del corte y decidir si se derivan en la carga).
- **CHANGELOG:** una entrada para el frente.
- **Esta spec:** el registro de avance.

---

## 8. Registro de avance

**Frente cerrado el 2026-12-10.** Suite: 1024 → 1071.

| Bloque | Estado | Commit | Notas |
|---|---|---|---|
| B1 — Extraer la regla de la contraparte | commiteado (2026-12-10) | `efd32999` | `syncEsperadoContraparte` y `mensajeContraparteCambio` en `cierre-op.util.ts`; `InformeOpService.rechazoEdicion` los llama, con el texto idéntico (el spec que lo fija no se tocó). 6 casos. Mutación: invertir el mapeo. 1024 → 1030. Con la spec y la auditoría |
| B2 — La lista de campos del InformeOp | commiteado (2026-12-10) | `e08bf0af` | `CAMPOS_DEL_INFORME_OP_TOMADOS_DEL_DOCUMENTO` y `tomarDelInformeReleido`, aditivo (sin caller hasta B3b). 5 casos, dos mutaciones. 1030 → 1035 |
| B3a — El doble en memoria | commiteado (2026-12-10) | `4a3b56de` | Doble nuevo (§4.1). 11 casos de validación: notación de punto, hermanos, actualizar sobre inexistente (todo o nada), reemplazar, fusionar, increment medido (§6, pregunta 2), sembrado concurrente, getById contado con `agregarAlBatch` real. Mutaciones: clave literal con punto → fallan los dos casos del punto 1; getById sin contar → falla "SIN anterior". 1035 → 1046 |
| B3b — La migración con sus specs | commiteado (2026-12-10) | `115d273e` | `editarInformeOp` en `commitEnTransaccion` con `rechazoEdicionEnLiquidacion`, `anteriores`, `tomarDelInformeReleido` en los dos InformeOp y `estadoFinanciero` en emitido. 24 casos sobre el doble de B3a (guardas con su texto, G2 antes de G3, delta sobre el releído, las dos direcciones de `estadoFinanciero`, borrador sin el campo, EIL-5, `getById` en cero, `increment` sobre commits). Agregado: el caso de la operación inexistente (EIL-4, G4). Sin mutaciones: van a B5. 1046 → 1070 |
| B4 — El caller | commiteado (2026-12-10) | `c2e4fa4c` | `cargar()` siempre en `InformeLiqNuevoDetalleComponent.editarInformeOp`. Sin spec: lo que importa (la pantalla detrás del Swal con el estado nuevo) se ve en la prueba manual 1 de B6. `guardarCambios` mirado y fuera (EIL-11). Suite en 1071 sin cambios |
| B5 — Mutación | commiteado (2026-12-10) | `6e61a137` | 15 mutaciones sobre `editarInformeOp` y `rechazoEdicionEnLiquidacion`; todas mordieron salvo una equivalente. **m03 (leer la liquidación con el id del releído) es equivalente por construcción:** G2 compara el releído contra la copia del editor, no contra `liq.id`, así que siempre que G2 pasa los dos ids coinciden y la lectura es la misma; ningún caso puede matarla. Lo que prueba que G2 no es tautología es m03b (leer con el id del releído **y** comparar contra `liq.idInfLiq`), que falla el caso de G2. **Hallazgo en m01:** sin G1, el caso de G1 lo rechazaba G2 (falla sólo por el texto); se agregó un caso donde G1 es la única red (`'anulado'` con el `idInfLiq` del ancla), que con la mutación escribe. Antes del barrido, "No se guardó nada." en el rechazo de la operación inexistente. 1070 → 1071 |
| B6 — Prueba manual en demo | pasada (2026-12-10) | — | Las tres pruebas de §4.3 pasaron en demo sobre el build de B4, cada una con el resultado "Después" que fija §4.3: la carrera de la factura con IVA, `estadoFinanciero` en las dos direcciones y emitir el borrador con el editor abierto. Sin código |
| B7 — Documentación de cierre | aplicado (2026-12-10) | — | CLAUDE.md: sale la deuda de `editarInformeOp`; nota en la de `observacionInforme`; dos entradas nuevas (los dobles viejos y los `increment`, `InformeOpNuevo` sin chequeo de clasificación). Skills `modulo-liquidacion`, `modulo-facturacion`, `modulo-finanzas` (la corrección de fondo del síntoma 2, §1) y `migracion-vantruck` (EIL-9). JSDoc de `errorTotalLiq`: un orquestador de cuatro con red. CHANGELOG, una entrada. Sin código. **Ajustes al plan de §7:** la laguna de EIL-5 quedó como entrada propia en CLAUDE.md, no dentro de la de `observacionInforme`; el ítem de `migracion-vantruck` se reescribió porque `informesLiq` no existe en `main`, así que en Vantruck los documentos los crea la migración y no hay nada que contar antes del corte |
